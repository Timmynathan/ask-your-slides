// Word and PowerPoint uploads (owner, 3 Dec 2026). Vercel can't turn a .docx/.pptx page into a picture (that
// needs LibreOffice or Office), so the owner chose "text + pictures": each slide's (or page's) text comes
// straight from the file, with the pictures placed on it, a chart's numbers and a slide's speaker notes; the
// reader (lib/uploads/process.ts) then has Claude write out each page, describing the pictures. Pure: tested.
import { unzipSync, strFromU8 } from "fflate";

export type OfficeKind = "docx" | "pptx";
export type OfficeImage = { path: string; bytes: Uint8Array };
export type OfficePage = { page: number; text: string; images: OfficeImage[] };

/** A Word "page" when the file has no page breaks to go by: about one printed page of text. */
export const DOCX_PAGE_CHARS = 3000;

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };
const decode = (s: string) =>
  s.replace(/&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos);/gi, (_, e: string) =>
    e[0] === "#" ? String.fromCodePoint(e[1].toLowerCase() === "x" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10)) : ENTITIES[e.toLowerCase()] ?? _,
  );

/** "../media/image1.png" from "ppt/slides/slide1.xml" → "ppt/media/image1.png". */
function resolve(from: string, target: string): string {
  if (target.startsWith("/")) return target.slice(1);
  const parts = from.split("/").slice(0, -1);
  for (const seg of target.split("/")) {
    if (seg === "..") parts.pop();
    else if (seg !== ".") parts.push(seg);
  }
  return parts.join("/");
}

/** A part's relationships: id → { type (last word, e.g. "image"), target path }. */
function rels(files: Record<string, Uint8Array>, part: string): Map<string, { type: string; path: string; external: boolean }> {
  const dir = part.split("/").slice(0, -1).join("/");
  const name = part.split("/").at(-1)!;
  const xml = files[`${dir ? `${dir}/` : ""}_rels/${name}.rels`];
  const out = new Map<string, { type: string; path: string; external: boolean }>();
  if (!xml) return out;
  for (const m of strFromU8(xml).matchAll(/<Relationship\b([^>]*)\/?>/g)) {
    const attr = (k: string) => m[1].match(new RegExp(`\\b${k}="([^"]*)"`))?.[1] ?? "";
    const external = attr("TargetMode") === "External";
    out.set(attr("Id"), { type: attr("Type").split("/").at(-1) ?? "", path: external ? attr("Target") : resolve(part, decode(attr("Target"))), external });
  }
  return out;
}

/** Text of a DrawingML part (slides, notes, charts): one line per paragraph. */
function drawingText(xml: string): string {
  return xml
    .split(/<\/a:p>/)
    .map((p) => [...p.matchAll(/<a:t(?:\s[^>]*)?>([^<]*)<\/a:t>/g)].map((m) => decode(m[1])).join(""))
    .map((l) => l.trim())
    .filter(Boolean)
    .join("\n");
}

/** A chart's own data (charts drawn in PowerPoint/Word are XML, not pictures): titles, categories and values. */
function chartText(xml: string): string {
  const title = drawingText(xml.match(/<c:title>[\s\S]*?<\/c:title>/)?.[0] ?? "");
  const series = [...xml.matchAll(/<c:ser>([\s\S]*?)<\/c:ser>/g)].map((s) => {
    const name = [...(s[1].match(/<c:tx>[\s\S]*?<\/c:tx>/)?.[0] ?? "").matchAll(/<c:v>([^<]*)<\/c:v>/g)].map((m) => decode(m[1])).join(" ");
    const cats = [...(s[1].match(/<c:cat>[\s\S]*?<\/c:cat>/)?.[0] ?? "").matchAll(/<c:v>([^<]*)<\/c:v>/g)].map((m) => decode(m[1]));
    const vals = [...(s[1].match(/<c:val>[\s\S]*?<\/c:val>/)?.[0] ?? "").matchAll(/<c:v>([^<]*)<\/c:v>/g)].map((m) => decode(m[1]));
    const pairs = vals.map((v, i) => (cats[i] !== undefined ? `${cats[i]}: ${v}` : v));
    return `${name ? `${name}: ` : ""}${pairs.join("; ")}`;
  });
  const body = [title, ...series].filter(Boolean).join("\n");
  return body ? `[Chart data]\n${body}` : "";
}

function pptxPages(files: Record<string, Uint8Array>): OfficePage[] {
  const pres = "ppt/presentation.xml";
  const presRels = rels(files, pres);
  const presXml = files[pres] ? strFromU8(files[pres]) : "";
  // Slide order: the presentation's list (the file names can be out of order after slides are moved).
  let order = [...presXml.matchAll(/<p:sldId\b[^>]*\br:id="([^"]+)"/g)].map((m) => presRels.get(m[1])?.path).filter((p): p is string => !!p && !!files[p]);
  if (!order.length) {
    order = Object.keys(files)
      .filter((f) => /^ppt\/slides\/slide\d+\.xml$/.test(f))
      .sort((a, b) => Number(a.match(/(\d+)\.xml$/)![1]) - Number(b.match(/(\d+)\.xml$/)![1]));
  }
  return order.map((slide, i) => {
    const xml = strFromU8(files[slide]);
    const r = rels(files, slide);
    const parts = [drawingText(xml)];
    const images: OfficeImage[] = [];
    // Pictures in the order they are placed on the slide.
    for (const m of xml.matchAll(/r:(?:embed|link)="([^"]+)"/g)) {
      const rel = r.get(m[1]);
      if (rel?.type === "image" && !rel.external && files[rel.path] && !images.some((x) => x.path === rel.path)) images.push({ path: rel.path, bytes: files[rel.path] });
    }
    for (const rel of r.values()) {
      if (rel.type === "chart" && files[rel.path]) parts.push(chartText(strFromU8(files[rel.path])));
      if (rel.type === "notesSlide" && files[rel.path]) {
        // The notes page repeats the slide number and a picture of the slide: keep only the typed notes.
        const notes = drawingText(strFromU8(files[rel.path]).replace(/<p:sp>(?:(?!<\/p:sp>)[\s\S])*?type="sldNum"[\s\S]*?<\/p:sp>/g, ""));
        if (notes) parts.push(`Speaker notes:\n${notes}`);
      }
    }
    return { page: i + 1, text: parts.filter(Boolean).join("\n\n"), images };
  });
}

function docxPages(files: Record<string, Uint8Array>): OfficePage[] {
  const doc = "word/document.xml";
  if (!files[doc]) return [];
  const r = rels(files, doc);
  const xml = strFromU8(files[doc]);
  const body = xml.slice(Math.max(0, xml.indexOf("<w:body")));
  const pages: { text: string; images: OfficeImage[] }[] = [{ text: "", images: [] }];
  const cur = () => pages[pages.length - 1];
  let breaks = 0;
  const token = /<w:t(?:\s[^>]*)?>([^<]*)<\/w:t>|<w:tab\/>|<w:br\b([^>]*)\/>|<w:lastRenderedPageBreak\/>|<w:pageBreakBefore(?:\s[^>]*)?\/>|<\/w:p>|<\/w:tc>|<\/w:tr>|r:(?:embed|link)="([^"]+)"/g;
  const newPage = () => {
    if (cur().text.trim() || cur().images.length) pages.push({ text: "", images: [] });
  };
  for (const m of body.matchAll(token)) {
    const t = m[0];
    if (m[1] !== undefined) cur().text += decode(m[1]);
    else if (t === "<w:tab/>") cur().text += "\t";
    else if (t.startsWith("<w:br")) {
      if (/w:type="page"/.test(m[2] ?? "")) {
        breaks++;
        newPage();
      } else cur().text += "\n";
    } else if (t === "<w:lastRenderedPageBreak/>" || t.startsWith("<w:pageBreakBefore")) {
      breaks++;
      newPage();
    }
    else if (t === "</w:p>" || t === "</w:tr>") cur().text += "\n";
    else if (t === "</w:tc>") cur().text += " | ";
    else if (m[3]) {
      const rel = r.get(m[3]);
      if (rel?.type === "image" && !rel.external && files[rel.path] && !cur().images.some((x) => x.path === rel.path)) cur().images.push({ path: rel.path, bytes: files[rel.path] });
    }
  }
  let out = pages.map((p) => ({ text: p.text.replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim(), images: p.images })).filter((p) => p.text || p.images.length);
  // No page breaks saved in the file (common for files never opened in Word): cut it into page-sized parts.
  if (breaks === 0 && out.length === 1 && out[0].text.length > DOCX_PAGE_CHARS * 1.5) {
    const { text, images } = out[0];
    const parts: string[] = [];
    let piece = "";
    for (const para of text.split(/\n/)) {
      if (piece && (piece + "\n" + para).length > DOCX_PAGE_CHARS) {
        parts.push(piece);
        piece = "";
      }
      piece = piece ? `${piece}\n${para}` : para;
    }
    if (piece) parts.push(piece);
    out = parts.map((t, i) => ({ text: t, images: i === 0 ? images : [] }));
  }
  return out.map((p, i) => ({ page: i + 1, ...p }));
}

/** The pages (Word) or slides (PowerPoint) of a file, with their pictures. Throws a message for the student. */
export function officePages(bytes: Uint8Array, kind: OfficeKind): OfficePage[] {
  let files: Record<string, Uint8Array>;
  try {
    files = unzipSync(bytes);
  } catch {
    throw new Error(`This file couldn't be opened. Save it again as a .${kind} or a PDF and upload that.`);
  }
  const pages = kind === "pptx" ? pptxPages(files) : docxPages(files);
  if (!pages.length) throw new Error(`This doesn't look like a ${kind === "pptx" ? "PowerPoint" : "Word"} file. Save it as a .${kind} or a PDF and upload that.`);
  return pages;
}

/** Slides in a .pptx, read from the file list only (in the browser, before uploading). */
export function countSlides(bytes: Uint8Array): number {
  let n = 0;
  unzipSync(bytes, {
    filter: (f) => {
      if (/^ppt\/slides\/slide\d+\.xml$/.test(f.name)) n++;
      return false;
    },
  });
  return n;
}
