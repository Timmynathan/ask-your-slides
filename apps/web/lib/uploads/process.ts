import "server-only";
import { anthropic } from "@ai-sdk/anthropic";
import { generateText } from "ai";
import { embedDocuments } from "@/lib/agent/embed";
import { noteFailure } from "@/lib/alerts";
import type { adminClient } from "@/lib/supabase/admin";
import { PDFDocument } from "pdf-lib";
import sharp from "sharp";
import { MAX_UPLOAD_PAGES } from "@/lib/plans/config";
import { TOO_MANY_PAGES } from "./documents";
import { officePages, type OfficeKind, type OfficePage } from "./office";
import { chunks, splitPages } from "./pages";

// Reading a student's upload (owner, 20 Nov 2026; Word/PowerPoint and 100 pages, 3 Dec 2026): the photos (or the PDF) go to Claude, which writes
// out every page as text; the pages are split into chunks, embedded and stored for that student's
// chats in that course. Runs after the upload request has answered (next/server after()), so the
// student sees "Reading your pages…" and keeps studying. Cost is stored on the upload row.

type Db = ReturnType<typeof adminClient>;

const READ_MODEL = process.env.CHAT_MODEL || "claude-haiku-5-5";
// Same prices the chat uses (lib/agent/run.ts), per million tokens.
const USD_PER_MTOK = { input: 0.1, output: 0.5 };

export const READ_PAGES_PROMPT = `A university student uploaded these pages to revise from, in their private study app: photos or a scan of a test, past paper, worksheet, their notes or a handout from their course, possibly handwritten. The text you write is only used to search their own pages when they ask questions, so every page must be written out in full.
Write out the text of every page, in order, exactly as written. Do not answer, solve or correct anything.
- Start each page with a line "=== Page N ===".
- Keep question numbers, marks, headings and the student's own answers or working if present.
- Equations in LaTeX between double dollar signs; tables as Markdown tables; describe a diagram in one short line in [brackets].
- Keep each label with what it belongs to: in a timeline, chart or diagram write "1895: Lumière public projection", one pair per line, never all the dates and then all the labels.
- Anything you can't read: [unreadable].
- A page with no text: [no text].`;

/** Word/PowerPoint (lib/uploads/office.ts): the file's own text per page or slide, plus its pictures. */
export const READ_OFFICE_PROMPT = `A university student uploaded this Word or PowerPoint file (their notes or a handout from their course) to revise from, in their private study app; the text you write is only used to search it when they ask questions. These are its pages or slides. For each one you get the text taken from the file, in the file's order, and the pictures placed on it.
Write out every page in order, each starting with its "=== Page N ===" line exactly as given.
- Keep the text as given: only put jumbled text boxes into reading order. Never answer, solve, add or correct anything.
- After the text, for each picture that carries content (a diagram, chart, table, screenshot, equation, worked example, photo of a board or notes), say what it shows in [brackets]: read every label, number and word in it, keeping each label with what it belongs to. Write nothing at all for pictures that are only decoration (logos, icons, backgrounds, borders) or only repeat the text already written. Never point out mistakes, typos or differences between a picture and the text.
- Equations in LaTeX between double dollar signs; tables as Markdown tables.
- Keep "[Chart data]" and "Speaker notes:" sections, tidied into short lines.`;

/** Pages read per call: a 100-page file is read in five parts at once (one call ran out of room and time). */
const PART_PAGES = 20;
const PARTS_AT_ONCE = 5;
/** Pictures sent per Word/PowerPoint file, and per page or slide (each ~1,500 tokens, ~0.015 US cents). */
const MAX_PICTURES = 80;
const PICTURES_PER_PAGE = 6;

type Usage = { inputTokens?: number; outputTokens?: number };
const costOf = (u: Usage) => ((u.inputTokens ?? 0) * USD_PER_MTOK.input + (u.outputTokens ?? 0) * USD_PER_MTOK.output) / 1e6;

async function inParts<T>(items: T[], run: (item: T) => Promise<{ text: string; cost: number }>): Promise<{ text: string; cost: number }> {
  const out: { text: string; cost: number }[] = new Array(items.length);
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(PARTS_AT_ONCE, items.length) }, async () => {
      while (next < items.length) {
        const i = next++;
        out[i] = await run(items[i]);
        // A part that came back without its pages (the reader once declined a course handout): once more.
        if (!/^===\s*Page\s+\d+\s*===/m.test(out[i].text)) {
          const again = await run(items[i]);
          out[i] = { text: again.text, cost: out[i].cost + again.cost };
        }
      }
    }),
  );
  return { text: out.map((o) => o.text).join("\n\n"), cost: out.reduce((s, o) => s + o.cost, 0) };
}

/** A PDF, read in parts of PART_PAGES pages, numbered as in the whole file. */
export async function readPdf(bytes: Uint8Array): Promise<{ text: string; cost: number }> {
  let doc: PDFDocument;
  let total: number;
  try {
    doc = await PDFDocument.load(bytes, { ignoreEncryption: true });
    // A damaged file can load and then fail here (no page tree): the same message.
    total = doc.getPageCount();
  } catch {
    throw new Error("This PDF couldn't be opened. Save it again as a PDF (or print it to PDF) and upload that.");
  }
  if (total > MAX_UPLOAD_PAGES) throw new Error(TOO_MANY_PAGES);
  const starts = Array.from({ length: Math.ceil(total / PART_PAGES) }, (_, i) => i * PART_PAGES);
  return inParts(starts, async (start) => {
    const count = Math.min(PART_PAGES, total - start);
    let data = bytes;
    if (total > PART_PAGES) {
      const part = await PDFDocument.create();
      const pages = await part.copyPages(doc, Array.from({ length: count }, (_, i) => start + i));
      pages.forEach((p) => part.addPage(p));
      data = await part.save();
    }
    const { text, usage } = await generateText({
      model: anthropic(READ_MODEL),
      messages: [{ role: "user", content: [{ type: "file", data, mediaType: "application/pdf" }, { type: "text", text: `${READ_PAGES_PROMPT}${start ? `\n\nThis PDF is one part of a longer file: its first page is page ${start + 1} of the whole file, so number its ${count} pages ${start + 1} to ${start + count} ("=== Page ${start + 1} ===" first).` : ""}` }] }],
      maxOutputTokens: 16_000,
      providerOptions: { anthropic: { thinking: { type: "disabled" } } },
    });
    return { text, cost: costOf(usage) };
  });
}

/** A picture ready for the reader: JPEG, at most 1568 px; null for ones it can't use (tiny icons, EMF/WMF). */
async function picture(bytes: Uint8Array): Promise<Uint8Array | null> {
  if (bytes.length < 4_000) return null;
  try {
    return new Uint8Array(await sharp(bytes).flatten({ background: "#ffffff" }).resize(1568, 1568, { fit: "inside", withoutEnlargement: true }).jpeg({ quality: 80 }).toBuffer());
  } catch {
    return null;
  }
}

/** A Word or PowerPoint file: pages without pictures are kept as the file's text; pages with pictures are
 *  written out by Claude with the pictures described, PART_PAGES pages per call. */
export async function readOffice(bytes: Uint8Array, kind: OfficeKind): Promise<{ text: string; cost: number }> {
  const pages = officePages(bytes, kind);
  if (pages.length > MAX_UPLOAD_PAGES) throw new Error(TOO_MANY_PAGES);
  // A picture on most pages (a logo, the template's background) is decoration: left out.
  const uses = new Map<string, number>();
  for (const p of pages) for (const im of p.images) uses.set(im.path, (uses.get(im.path) ?? 0) + 1);
  const repeated = (path: string) => pages.length >= 4 && (uses.get(path) ?? 0) > Math.max(3, pages.length / 2);
  let budget = MAX_PICTURES;
  const ready: { page: OfficePage; pictures: Uint8Array[] }[] = [];
  for (const page of pages) {
    const pictures: Uint8Array[] = [];
    for (const im of page.images.filter((x) => !repeated(x.path)).slice(0, PICTURES_PER_PAGE)) {
      if (budget <= 0) break;
      const jpeg = await picture(im.bytes);
      if (jpeg) {
        pictures.push(jpeg);
        budget--;
      }
    }
    ready.push({ page, pictures });
  }
  const parts: (typeof ready)[] = [];
  for (let i = 0; i < ready.length; i += PART_PAGES) parts.push(ready.slice(i, i + PART_PAGES));
  const asText = (p: OfficePage) => `=== Page ${p.page} ===\n${p.text || "[no text]"}`;
  return inParts(parts, async (part) => {
    if (!part.some((x) => x.pictures.length)) return { text: part.map((x) => asText(x.page)).join("\n\n"), cost: 0 };
    const content = part.flatMap((x) => [
      { type: "text" as const, text: `${asText(x.page)}${x.pictures.length ? `\n(${x.pictures.length} picture${x.pictures.length === 1 ? "" : "s"} on this ${kind === "pptx" ? "slide" : "page"} follow)` : ""}` },
      ...x.pictures.map((data) => ({ type: "file" as const, data, mediaType: "image/jpeg" })),
    ]);
    const { text, usage } = await generateText({
      model: anthropic(READ_MODEL),
      messages: [{ role: "user", content: [...content, { type: "text", text: READ_OFFICE_PROMPT }] }],
      maxOutputTokens: 16_000,
      providerOptions: { anthropic: { thinking: { type: "disabled" } } },
    });
    return { text, cost: costOf(usage) };
  });
}

export type ReadKind = "pdf" | "docx" | "pptx" | "photos";
export const READ_MODEL_ID = READ_MODEL;

/** Every page of the files as text ("=== Page N ===" sections), and what reading cost. Photos: all in one
 *  call; PDFs and Word/PowerPoint: one file, read in parts. Shared by uploads and study sets. */
export async function readFiles(kind: ReadKind | string, files: { bytes: Uint8Array; type: string }[]): Promise<{ text: string; cost: number }> {
  if (kind === "pdf") return readPdf(files[0].bytes);
  if (kind === "docx" || kind === "pptx") return readOffice(files[0].bytes, kind);
  const { text, usage } = await generateText({
    model: anthropic(READ_MODEL),
    messages: [{ role: "user", content: [...files.map((f) => ({ type: "image" as const, image: f.bytes, mediaType: f.type })), { type: "text" as const, text: READ_PAGES_PROMPT }] }],
    maxOutputTokens: 16_000,
    providerOptions: { anthropic: { thinking: { type: "disabled" } } },
  });
  return { text, cost: costOf(usage) };
}

export async function readUpload(db: Db, uploadId: string): Promise<void> {
  const { data: up } = await db.from("user_uploads").select("id, user_id, course_id, title, kind, files").eq("id", uploadId).single();
  if (!up) return;
  try {
    await db.from("user_uploads").update({ status: "reading", error: null }).eq("id", uploadId);
    const files = await Promise.all(
      (up.files as string[]).map(async (path) => {
        const { data, error } = await db.storage.from("uploads").download(path);
        if (error || !data) throw new Error(`Couldn't open ${path}`);
        return { bytes: new Uint8Array(await data.arrayBuffer()), type: data.type || "image/jpeg" };
      }),
    );
    const { text, cost } = await readFiles(up.kind, files);

    const pages = splitPages(text);
    const pieces = pages.flatMap((p) => chunks(p.text).map((c) => ({ page: p.page, text: c })));
    if (pieces.length === 0) throw new Error("No text could be read from these pages.");
    const vectors = await embedDocuments(pieces.map((p) => `${up.title}, page ${p.page}\n${p.text}`));
    await db.from("user_upload_chunks").delete().eq("upload_id", uploadId);
    const { error: insertError } = await db.from("user_upload_chunks").insert(
      pieces.map((p, i) => ({
        upload_id: uploadId,
        user_id: up.user_id,
        course_id: up.course_id,
        page: p.page,
        chunk_text: p.text,
        embedding: JSON.stringify(vectors[i]),
      })),
    );
    if (insertError) throw new Error(insertError.message);
    await db.from("user_uploads").update({ status: "ready", pages: pages.length, cost_usd: Number(cost.toFixed(5)) }).eq("id", uploadId);
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    console.error("readUpload failed", uploadId, message);
    // The app's own failures go to the owner's alerts; a file the student must fix (too long, can't be opened) doesn't.
    if (!/^(This |No text could be read|Couldn't open)/.test(message)) await noteFailure(db, "upload", e);
    await db.from("user_uploads").update({ status: "failed", error: message.slice(0, 300) }).eq("id", uploadId);
  }
}
