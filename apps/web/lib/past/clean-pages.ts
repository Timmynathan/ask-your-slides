import "server-only";
import { anthropic } from "@ai-sdk/anthropic";
import { generateText, Output } from "ai";
import sharp from "sharp";
import { z } from "zod";
import type { adminClient } from "@/lib/supabase/admin";

// Clean page images for shared past papers (owner, 7 Dec 2026: a student's photo showed their bed; crop it out and
// make it look scanned). The same idea as the ingestion's page cleaning (ingestion/past_ink.py + paper_clean.py),
// in Node because Vercel has no OpenCV or Tesseract:
//   1. a vision pass marks the PRINTED blocks, any handwriting a student added, personal details, answer pages;
//   2. only print inside the blocks is kept (the bed, the desk, fingers go), handwriting and personal details are
//      whited out, coloured pen is removed, the lighting is flattened to a white page;
//   3. cropped to the printed paper, turned level, saved as WebP.
// The result is a PREVIEW (preview.json): students see the pages only after the owner ticks "show the pages" on
// /admin/past-shares, which writes pages.json (what app/api/past/paper/[id] serves). PDFs aren't cleaned here.
// Printed lines the model doesn't box are kept (everything inside the print's outline is); handwriting it doesn't
// box stays, so the owner looks before showing.

type Db = ReturnType<typeof adminClient>;

// Sonnet: Haiku sometimes took a printed heading for handwriting and erased it (first shared paper, 7 Dec 2026).
// About 1.3 US cents a page; papers are shared rarely.
const MODEL = process.env.PAGE_MARK_MODEL || "claude-sonnet-5-5";
const PRICES: Record<string, { input: number; output: number }> = { "claude-sonnet-5-5": { input: 2, output: 10 }, "claude-haiku-5-5": { input: 0.1, output: 0.5 } };
const USD_PER_MTOK = PRICES[MODEL] ?? PRICES["claude-sonnet-5-5"];
const SEND_EDGE = 1568; // the model's image size (as past_ink.py)
const OUT_EDGE = 1600; // as paper_clean.to_webp
const BUCKET = "slides";

const Box = z.array(z.number());
const Marks = z.object({
  blocks: z.array(z.object({ kind: z.enum(["header", "logo", "text", "table", "figure", "equation", "footer"]), box: Box })),
  writing: z.array(Box),
  personal: z.array(Box),
  answer_page: z.boolean(),
});
type Marks = z.infer<typeof Marks>;

// Kept close to PROMPT in ingestion/past_ink.py, plus the handwriting boxes.
const PROMPT = (w: number, h: number) => `This is a photo of one page of a printed university exam paper, taken by a student. A student may have written on it, and the photo may show the table, bed or floor around the sheet.

The image is ${w}×${h} pixels. Give boxes as [x0, y0, x1, y1] in those pixels.

1. blocks: every area of PRINTED content, as tight boxes: the header lines, the logo together with its printed name beside it, each paragraph or question of printed text (one box per paragraph or question part is fine), printed tables (the whole table, borders included), printed figures/diagrams, printed equations, printed page footers. Cover every printed word, including question numbers and marks. Never include anything outside the sheet of paper. Do not include handwriting in the margins.
2. writing: tight boxes around everything a person wrote or drew by hand on the sheet: answers written in table cells or blanks, notes, ticks, circles, underlines, crossings-out. One box per word group is fine. Everything inside a writing box is erased, so a writing box must never cover a printed word: where handwriting runs next to or over print, box only the handwritten strokes, as small boxes, and leave the printed words outside them. Empty if there is none.
3. personal: boxes around anything that identifies a person who wrote on the paper: a handwritten name, matric or student number, ID number, signature, phone number or email. Make these boxes generous. Empty if there is none.
4. answer_page: true only if this page is mainly printed answers, a marking guide or model solutions rather than questions.`;

type Frac = [number, number, number, number];
const toFrac = (b: number[], w: number, h: number): Frac | null => {
  if (b.length !== 4) return null;
  const [x0, y0, x1, y1] = [Math.min(b[0], b[2]) / w, Math.min(b[1], b[3]) / h, Math.max(b[0], b[2]) / w, Math.max(b[1], b[3]) / h].map((v) => Math.min(1, Math.max(0, v)));
  return x1 - x0 > 0.002 && y1 - y0 > 0.002 ? [x0, y0, x1, y1] : null;
};

/** White-page look: divide by the page's own lighting (a local max, blurred), then lift paper to white. */
async function flatten(gray: Uint8Array, w: number, h: number): Promise<Uint8Array> {
  const cell = 12;
  const cw = Math.ceil(w / cell), ch = Math.ceil(h / cell);
  const max = new Uint8Array(cw * ch);
  for (let y = 0; y < h; y++) {
    const row = Math.floor(y / cell) * cw;
    for (let x = 0; x < w; x++) {
      const v = gray[y * w + x], i = row + Math.floor(x / cell);
      if (v > max[i]) max[i] = v;
    }
  }
  const bg = await sharp(Buffer.from(max), { raw: { width: cw, height: ch, channels: 1 } }).blur(2).resize(w, h, { kernel: "cubic" }).extractChannel(0).raw().toBuffer();
  const lut = new Uint8Array(256);
  for (let i = 0; i < 256; i++) lut[i] = Math.round(255 * Math.pow(Math.min(1, Math.max(0, (i - 90) / (225 - 90))), 1.25));
  const out = new Uint8Array(w * h);
  for (let i = 0; i < out.length; i++) out[i] = lut[Math.min(255, Math.round((gray[i] * 255) / Math.max(1, bg[i])))];
  return out;
}

/** The angle (degrees) that lines the print up with the rows: the one whose row profile is sharpest. */
function skew(page: Uint8Array, w: number, h: number): number {
  const xs: number[] = [], ys: number[] = [];
  const step = Math.max(1, Math.round(Math.max(w, h) / 900));
  for (let y = 0; y < h; y += step) for (let x = 0; x < w; x += step) if (page[y * w + x] < 128) {
    xs.push(x);
    ys.push(y);
  }
  if (xs.length < 500) return 0;
  let best = 0, bestScore = -1;
  for (let a = -4; a <= 4.001; a += 0.2) {
    const t = (a * Math.PI) / 180, s = Math.sin(t), c = Math.cos(t);
    const bins = new Map<number, number>();
    for (let i = 0; i < xs.length; i++) {
      const r = Math.round((ys[i] * c - xs[i] * s) / step);
      bins.set(r, (bins.get(r) ?? 0) + 1);
    }
    let score = 0;
    for (const v of bins.values()) score += v * v;
    if (score > bestScore) {
      bestScore = score;
      best = a;
    }
  }
  return Math.abs(best) < 0.3 ? 0 : best;
}

/** One page photo + its marks → a clean greyscale scan (WebP), cropped to the printed paper. */
export async function cleanPage(photo: Buffer, marks: { blocks: Frac[]; tables?: Frac[]; writing: Frac[]; personal: Frac[] }): Promise<Buffer | null> {
  if (!marks.blocks.length) return null;
  const { data: rgb, info } = await sharp(photo).rotate().resize({ width: OUT_EDGE, height: OUT_EDGE, fit: "inside", withoutEnlargement: true }).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const w = info.width, h = info.height;
  const gray = new Uint8Array(w * h);
  for (let i = 0, p = 0; i < gray.length; i++, p += 3) gray[i] = Math.round(0.299 * rgb[p] + 0.587 * rgb[p + 1] + 0.114 * rgb[p + 2]);
  const page = await flatten(gray, w, h);
  const px = (f: Frac, pad: number) => [Math.max(0, Math.floor(f[0] * w) - pad), Math.max(0, Math.floor(f[1] * h) - pad), Math.min(w, Math.ceil(f[2] * w) + pad), Math.min(h, Math.ceil(f[3] * h) + pad)];
  const pad = Math.max(6, Math.round(w / 120));
  // The area of print: everything inside the blocks' outline is kept, not just the boxes, because a line the model
  // didn't box (it happens) must not vanish; outside it (the bed, the desk) everything goes.
  const keep = new Uint8Array(w * h);
  const boxes = marks.blocks.map((b) => px(b, pad));
  const [ax0, ay0, ax1, ay1] = [Math.min(...boxes.map((b) => b[0])), Math.min(...boxes.map((b) => b[1])), Math.max(...boxes.map((b) => b[2])), Math.max(...boxes.map((b) => b[3]))];
  for (let y = ay0; y < ay1; y++) keep.fill(1, y * w + ax0, y * w + ax1);
  // Every dark mark, labelled, with its height: for whole letters below and for telling print from handwriting.
  const dark = new Uint8Array(w * h);
  for (let i = 0; i < dark.length; i++) dark[i] = page[i] < 170 ? 1 : 0;
  const label = new Int32Array(w * h).fill(-1);
  const stack = new Int32Array(w * h);
  const heights: number[] = [], widths: number[] = [], touch: boolean[] = [];
  for (let s = 0; s < dark.length; s++) {
    if (!dark[s] || label[s] >= 0) continue;
    const id = heights.length;
    let top = 0, touches = false, x0 = w, x1 = 0, y0 = h, y1 = 0;
    stack[top++] = s;
    label[s] = id;
    while (top) {
      const i = stack[--top], x = i % w, y = (i - x) / w;
      if (keep[i]) touches = true;
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      if (y < y0) y0 = y;
      if (y > y1) y1 = y;
      for (const j of [i - 1, i + 1, i - w, i + w]) {
        if (j < 0 || j >= dark.length || label[j] >= 0 || !dark[j] || Math.abs((j % w) - x) > 1) continue;
        label[j] = id;
        stack[top++] = j;
      }
    }
    heights.push(y1 - y0 + 1);
    widths.push(x1 - x0 + 1);
    touch.push(touches);
  }
  // Whole letters (as paper_clean.clean_blocks): a letter-sized mark that touches the print area is kept entire, so
  // the area's edge doesn't clip it. Big marks (the bed's pattern, a hand) are never pulled in.
  const maxH = Math.max(40, Math.round(h / 25)), maxW = Math.round(w / 3);
  for (let i = 0; i < label.length; i++) {
    const l = label[i];
    if (l >= 0 && touch[l] && heights[l] <= maxH && widths[l] <= maxW) keep[i] = 1;
  }
  // Big marks that touch no block at all (the shadow along the sheet's edge, a finger, a fold) go.
  const anyBlock = new Uint8Array(w * h);
  for (const [x0, y0, x1, y1] of boxes) for (let y = y0; y < y1; y++) anyBlock.fill(1, y * w + x0, y * w + x1);
  const nearPrint = new Uint8Array(heights.length);
  for (let i = 0; i < label.length; i++) if (anyBlock[i] && label[i] >= 0) nearPrint[label[i]] = 1;
  for (let i = 0; i < label.length; i++) {
    const l = label[i];
    if (l >= 0 && !nearPrint[l] && (heights[l] > maxH || widths[l] > maxW)) keep[i] = 0;
  }
  // A printed letter's height on this page: the typical height of the marks inside the model's text blocks (not
  // tables and figures: students write answers into table cells, in letters as small as print).
  const tableKeys = new Set((marks.tables ?? []).map((t) => t.join()));
  const inBlock = new Uint8Array(w * h);
  for (const [x0, y0, x1, y1] of marks.blocks.filter((b) => !tableKeys.has(b.join())).map((b) => px(b, 0))) for (let y = y0; y < y1; y++) inBlock.fill(1, y * w + x0, y * w + x1);
  // Marks with any part inside a text block (a block's edge can cut through a line of letters).
  const inText = new Uint8Array(heights.length);
  for (let i = 0; i < label.length; i++) if (inBlock[i] && label[i] >= 0) inText[label[i]] = 1;
  const hs = heights.filter((v, l) => inText[l] && v >= 4).sort((a, b) => a - b);
  const letter = hs.length ? hs[Math.floor(hs.length / 2)] : 0;
  // Table rules and printed lines: long straight dark runs. Handwriting boxes over a table keep these.
  const rule = new Uint8Array(w * h);
  const minRun = Math.max(30, Math.round(w / 40));
  for (let y = 0; y < h; y++) for (let x = 0; x < w; ) {
    if (!dark[y * w + x]) { x++; continue; }
    let e = x;
    while (e < w && dark[y * w + e]) e++;
    if (e - x >= minRun) rule.fill(1, y * w + x, y * w + e);
    x = e;
  }
  for (let x = 0; x < w; x++) for (let y = 0; y < h; ) {
    if (!dark[y * w + x]) { y++; continue; }
    let e = y;
    while (e < h && dark[e * w + x]) e++;
    if (e - y >= minRun) for (let k = y; k < e; k++) rule[k * w + x] = 1;
    y = e;
  }
  const out = new Uint8Array(w * h).fill(255);
  for (let i = 0, p = 0; i < out.length; i++, p += 3) {
    if (!keep[i]) continue;
    // Coloured pen (blue, red, green) is never print: the papers are printed in black.
    const chroma = Math.max(rgb[p], rgb[p + 1], rgb[p + 2]) - Math.min(rgb[p], rgb[p + 1], rgb[p + 2]);
    // Paper haze (light grey left by the lighting) goes to white; print stays.
    out[i] = (chroma > 45 && gray[i] > 40) || page[i] > 200 ? 255 : page[i];
  }
  for (const b of marks.writing) {
    const [x0, y0, x1, y1] = px(b, 3);
    // Kept inside a handwriting box: table rules, and printed-letter-sized marks inside a printed text block (the box
    // sometimes reaches over a printed word next to the handwriting; joined-up handwriting is bigger).
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
      const i = y * w + x, l = label[i];
      const print = l >= 0 && inText[l] === 1 && letter > 0 && heights[l] <= letter * 1.6 && widths[l] <= letter * 2.5;
      if (!rule[i] && !print) out[i] = 255;
    }
  }
  for (const b of marks.personal) {
    const [x0, y0, x1, y1] = px(b, pad * 2);
    for (let y = y0; y < y1; y++) out.fill(255, y * w + x0, y * w + x1);
  }
  // Crop to the print, with a white margin, then turn it level.
  let cx0 = w, cy0 = h, cx1 = 0, cy1 = 0;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (out[y * w + x] < 170) {
    if (x < cx0) cx0 = x;
    if (x >= cx1) cx1 = x + 1;
    if (y < cy0) cy0 = y;
    if (y >= cy1) cy1 = y + 1;
  }
  const cw = cx1 - cx0, ch = cy1 - cy0;
  if (cw < 50 || ch < 50) return null;
  const crop = new Uint8Array(cw * ch);
  for (let y = 0; y < ch; y++) crop.set(out.subarray((cy0 + y) * w + cx0, (cy0 + y) * w + cx1), y * cw);
  const angle = skew(crop, cw, ch);
  const margin = Math.round(Math.max(cw, ch) * 0.04);
  let png = await sharp(Buffer.from(crop), { raw: { width: cw, height: ch, channels: 1 } }).png().toBuffer();
  if (angle) png = await sharp(png).rotate(SKEW_SIGN * angle, { background: "#ffffff" }).png().toBuffer();
  return sharp(png)
    .extend({ top: margin, bottom: margin, left: margin, right: margin, background: "#ffffff" })
    .resize({ width: OUT_EDGE, height: OUT_EDGE, fit: "inside", withoutEnlargement: true })
    .greyscale()
    .webp({ quality: 70, effort: 6 })
    .toBuffer();
}

/** skew() measures the tilt in the direction sharp's rotate() takes it out (checked on the first shared paper). */
const SKEW_SIGN = -1;

/** The vision pass for one page photo: boxes as fractions of the (EXIF-turned) photo. */
export async function markPage(photo: Buffer): Promise<{ marks: { blocks: Frac[]; tables: Frac[]; writing: Frac[]; personal: Frac[]; answerPage: boolean }; cost: number }> {
  const { data, info } = await sharp(photo).rotate().resize({ width: SEND_EDGE, height: SEND_EDGE, fit: "inside", withoutEnlargement: true }).jpeg({ quality: 88 }).toBuffer({ resolveWithObject: true });
  const res = await generateText({
    model: anthropic(MODEL),
    messages: [{ role: "user", content: [{ type: "file", data, mediaType: "image/jpeg" }, { type: "text", text: PROMPT(info.width, info.height) }] }],
    maxOutputTokens: 4000,
    output: Output.object({ schema: Marks }),
    providerOptions: { anthropic: { thinking: { type: "disabled" } } },
  });
  const m: Marks = res.output;
  const f = (b: number[]) => toFrac(b, info.width, info.height);
  const cost = ((res.usage.inputTokens ?? 0) * USD_PER_MTOK.input + (res.usage.outputTokens ?? 0) * USD_PER_MTOK.output) / 1e6;
  return {
    marks: {
      blocks: m.blocks.map((b) => f(b.box)).filter((b): b is Frac => !!b),
      tables: m.blocks.filter((b) => b.kind === "table" || b.kind === "figure").map((b) => f(b.box)).filter((b): b is Frac => !!b),
      writing: m.writing.map(f).filter((b): b is Frac => !!b),
      personal: m.personal.map(f).filter((b): b is Frac => !!b),
      answerPage: m.answer_page,
    },
    cost,
  };
}

export interface PagePreview {
  /** Page numbers with a clean image, in order. */
  pages: number[];
  /** What was removed, per page, for the owner. */
  notes: string[];
  cost: number;
  at: string;
}

export const pagesBase = (courseId: string, paperId: string) => `${courseId}/past/${paperId}`;

/** Cleans every photo of a shared paper and saves the preview (not shown to students until approved). */
export async function cleanSharedPages(db: Db, paperId: string): Promise<PagePreview | { skipped: string }> {
  const { data: paper } = await db.from("past_papers").select("id, course_id, share").eq("id", paperId).single();
  const paths: string[] = (paper?.share as { paths?: string[] } | null)?.paths ?? [];
  if (!paper || !paths.length) return { skipped: "no pages" };
  if (paths.some((p) => p.endsWith(".pdf"))) return { skipped: "a PDF: shown as questions only" };
  const base = pagesBase(paper.course_id, paper.id);
  const results = await Promise.all(
    paths.map(async (path, i) => {
      const n = i + 1;
      const { data } = await db.storage.from("uploads").download(path);
      if (!data) return { n, note: `page ${n}: photo missing`, cost: 0 };
      const photo = Buffer.from(await data.arrayBuffer());
      try {
        const { marks, cost } = await markPage(photo);
        if (marks.answerPage) return { n, note: `page ${n}: answers or a marking guide, left out`, cost };
        const webp = await cleanPage(photo, marks);
        if (!webp) return { n, note: `page ${n}: no printed text found, left out`, cost };
        const { error } = await db.storage.from(BUCKET).upload(`${base}/${n}.webp`, webp, { contentType: "image/webp", upsert: true, cacheControl: "3600" });
        if (error) throw error;
        const removed = [marks.writing.length ? `${marks.writing.length} handwriting mark${marks.writing.length === 1 ? "" : "s"}` : "", marks.personal.length ? `${marks.personal.length} personal detail${marks.personal.length === 1 ? "" : "s"}` : ""].filter(Boolean);
        return { n, ok: true, note: removed.length ? `page ${n}: removed ${removed.join(" and ")}` : "", cost };
      } catch (e) {
        console.error("clean page failed", paperId, n, e);
        return { n, note: `page ${n}: couldn't be cleaned`, cost: 0 };
      }
    }),
  );
  const preview: PagePreview = {
    pages: results.filter((r) => "ok" in r && r.ok).map((r) => r.n),
    notes: results.map((r) => r.note).filter(Boolean),
    cost: results.reduce((s, r) => s + r.cost, 0),
    at: new Date().toISOString(),
  };
  await db.storage.from(BUCKET).upload(`${base}/preview.json`, JSON.stringify(preview), { contentType: "application/json", upsert: true });
  return preview;
}

/** Shows the cleaned pages to students (writes pages.json from the preview), or takes them down. */
export async function setPagesShown(db: Db, courseId: string, paperId: string, show: boolean): Promise<number> {
  const base = pagesBase(courseId, paperId);
  if (!show) {
    await db.storage.from(BUCKET).remove([`${base}/pages.json`]);
    return 0;
  }
  const preview = await readPreview(db, courseId, paperId);
  if (!preview?.pages.length) return 0;
  await db.storage.from(BUCKET).upload(`${base}/pages.json`, JSON.stringify({ pages: preview.pages }), { contentType: "application/json", upsert: true });
  return preview.pages.length;
}

export async function readPreview(db: Db, courseId: string, paperId: string): Promise<PagePreview | null> {
  const { data } = await db.storage.from(BUCKET).download(`${pagesBase(courseId, paperId)}/preview.json`);
  return data ? (JSON.parse(await data.text()) as PagePreview) : null;
}

export async function pagesShown(db: Db, courseId: string, paperId: string): Promise<boolean> {
  const { data } = await db.storage.from(BUCKET).download(`${pagesBase(courseId, paperId)}/pages.json`);
  return !!data;
}
