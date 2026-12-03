// Which files can be uploaded as a document, and the checks done in the browser before uploading (owner,
// 3 Dec 2026: a file that is too long gets a clear message at once, not a failed upload after the wait).
// Used by the upload dialog and the chat box's +; the server checks again (app/api/uploads, process.ts).
import { MAX_UPLOAD_MB, MAX_UPLOAD_PAGES } from "@/lib/plans/config";
import { countSlides } from "./office";

export type DocKind = "pdf" | "docx" | "pptx";

export const DOC_TYPES: Record<DocKind, string> = {
  pdf: "application/pdf",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
};

/** For a file input's accept=: photos and the three document kinds (extensions too: some phones send no type). */
export const UPLOAD_ACCEPT = `image/*,${Object.values(DOC_TYPES).join(",")},.pdf,.docx,.pptx,.doc,.ppt`;

/** The document kind from the type, or from the name when the phone sends none. */
export function docKind(file: { type: string; name?: string }): DocKind | null {
  for (const [k, t] of Object.entries(DOC_TYPES)) if (file.type === t) return k as DocKind;
  const ext = file.name?.toLowerCase().match(/\.([a-z]+)$/)?.[1];
  return ext === "pdf" || ext === "docx" || ext === "pptx" ? ext : null;
}

/** Old Word/PowerPoint (.doc/.ppt): can't be read, but saving as .docx/.pptx or PDF fixes it. */
export function isOldOffice(file: { type: string; name?: string }): boolean {
  return /\.(doc|ppt)$/i.test(file.name ?? "") || file.type === "application/msword" || file.type === "application/vnd.ms-powerpoint";
}

export function docTitle(name: string): string {
  return name.replace(/\.(pdf|docx|pptx)$/i, "").trim();
}

/** Pages in a PDF, from its "/Type /Page" objects (the server counts exactly with pdf-lib). */
export function countPdfPages(bytes: Uint8Array): number {
  return (new TextDecoder("latin1").decode(bytes).match(/\/Type\s*\/Page(?![s\w])/g) ?? []).length;
}

export const tooManyPages = (n: number, unit: "pages" | "slides") =>
  `This file has ${n} ${unit}, which is too many to read: the most is ${MAX_UPLOAD_PAGES}. Upload just the ${unit === "slides" ? "slides" : "chapters"} you need.`;

/** A message for the student if the file can't be uploaded, else null. */
export async function checkDocument(file: File): Promise<string | null> {
  if (isOldOffice(file)) return "This is an older Word or PowerPoint file. Save it as .docx, .pptx or PDF and upload that.";
  const kind = docKind(file);
  if (!kind) return "Only photos, PDFs, Word (.docx) and PowerPoint (.pptx) files can be uploaded.";
  if (file.size > MAX_UPLOAD_MB * 1024 * 1024) return `This file is ${Math.round(file.size / 1024 / 1024)} MB; the most is ${MAX_UPLOAD_MB} MB. Upload just the part you need.`;
  try {
    const bytes = new Uint8Array(await file.arrayBuffer());
    if (kind === "pdf") {
      // pdf-lib reads the real page count (many PDFs keep their pages in compressed streams the quick count
      // can't see); loaded only when a PDF is picked.
      const n = await import("pdf-lib")
        .then(({ PDFDocument }) => PDFDocument.load(bytes, { ignoreEncryption: true, updateMetadata: false }))
        .then((d) => d.getPageCount())
        .catch(() => countPdfPages(bytes));
      if (n > MAX_UPLOAD_PAGES) return tooManyPages(n, "pages");
    } else if (kind === "pptx") {
      const n = countSlides(bytes);
      if (n > MAX_UPLOAD_PAGES) return tooManyPages(n, "slides");
    }
  } catch {
    // Not readable here: the server checks it again and says why.
  }
  return null;
}

/** The file with its proper type (phones sometimes send Word/PowerPoint files with none). */
export function withDocType(file: File): Blob {
  const kind = docKind(file);
  return kind && file.type !== DOC_TYPES[kind] ? new Blob([file], { type: DOC_TYPES[kind] }) : file;
}
