// Which files a study set takes (new version, 10 Dec 2026): pure, shared by the server and the tests.
// Same file rules and plan allowance as the live uploads (lib/plans/config.ts).
import { MAX_UPLOAD_MB, MAX_UPLOAD_PHOTOS, UPLOADS_ALLOWED, type PlanId } from "@/lib/plans/config";
import { DOC_TYPES, type DocKind } from "@/lib/uploads/documents";

export const IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp"];
const DOC_KIND = Object.fromEntries(Object.entries(DOC_TYPES).map(([k, t]) => [t, k])) as Record<string, DocKind>;
export const EXT: Record<string, string> = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", [DOC_TYPES.pdf]: "pdf", [DOC_TYPES.docx]: "docx", [DOC_TYPES.pptx]: "pptx" };

export type FileKind = DocKind | "photos";

/** One document on its own, or up to MAX_UPLOAD_PHOTOS photos together. */
export function checkFiles(files: { type: string; size: number }[]): { kind: FileKind } | { error: string } {
  if (files.length === 0) return { error: "Add a file or a photo." };
  if (files.some((f) => !DOC_KIND[f.type] && !IMAGE_TYPES.includes(f.type))) return { error: "Only PDFs, Word (.docx), PowerPoint (.pptx) and photos can be added." };
  const docs = files.filter((f) => DOC_KIND[f.type]);
  if (docs.length > 1 || (docs.length === 1 && files.length > 1)) return { error: "Add one file at a time, or photos together." };
  if (files.length > MAX_UPLOAD_PHOTOS) return { error: `Up to ${MAX_UPLOAD_PHOTOS} photos at a time.` };
  if (files.some((f) => f.size > MAX_UPLOAD_MB * 1024 * 1024)) return { error: `Each file can be up to ${MAX_UPLOAD_MB} MB.` };
  if (files.some((f) => f.size <= 0)) return { error: "That file is empty." };
  return { kind: docs.length ? DOC_KIND[docs[0].type] : "photos" };
}

/** Files an account may keep (failed ones don't count): Free 2. */
export function fileLimitProblem(plan: PlanId, count: number): string | null {
  const allowed = UPLOADS_ALLOWED[plan];
  if (count < allowed) return null;
  return plan === "free" ? `The Free plan includes ${allowed} uploads. Delete one to add another.` : `You've added ${allowed} files, the most an account can hold. Delete one to add another.`;
}

/** May "read" start (again)? A new upload, a failed one, or one cut off mid-read. */
export function canStartReading(status: string, readingStartedAt: string | null, now: number, staleMs: number): boolean {
  if (status === "uploading" || status === "failed") return true;
  if (status !== "reading") return false;
  return !readingStartedAt || now - new Date(readingStartedAt).getTime() > staleMs;
}
