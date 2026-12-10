// Adding materials to a course from the browser (new version, 10 Dec 2026): shared by the Add materials
// window and the course page. The same browser checks as the live uploads (lib/uploads/documents.ts): a file
// that is too long, too big or an old .doc says so at once. Photos are shrunk first; one document at a time,
// or photos together. The server reads each in the background (lib/study-sets/files.ts).
import { checkDocument, docTitle, withDocType } from "@/lib/uploads/documents";
import { shrinkImage } from "@/lib/ui/shrink-image";

export async function startReading(id: string) {
  const r = await fetch(`/api/study-files/${id}/read`, { method: "POST" }).catch(() => null);
  if (!r?.ok) throw new Error("Uploaded, but reading didn't start. Press Try again.");
}

async function addFiles(setId: string, title: string, blobs: Blob[]): Promise<string> {
  const res = await fetch(`/api/study-sets/${setId}/files`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ title, files: blobs.map((b) => ({ type: b.type || "image/jpeg", size: b.size })) }),
  }).catch(() => null);
  const body = await res?.json().catch(() => ({}));
  if (!res?.ok) throw new Error(body?.error ?? "Couldn't start the upload. Check your connection and try again.");
  await Promise.all(
    (body.uploads as string[]).map(async (url, i) => {
      const put = await fetch(url, { method: "PUT", headers: { "Content-Type": blobs[i].type || "image/jpeg", "x-upsert": "false" }, body: blobs[i] }).catch(() => null);
      if (!put?.ok) throw new Error("The file didn't upload. Check your connection and try again.");
    }),
  );
  await startReading(body.id);
  return body.id as string;
}

/** Upload what the student picked or dropped; `stage` reports progress ("Checking the file…"). Throws with a
 *  message the student can read. Returns the new material's id. */
export async function uploadPicked(setId: string, picked: File[], stage: (s: string) => void = () => {}): Promise<string> {
  if (!picked.length) throw new Error("Add a file or a photo.");
  const photos = picked.filter((f) => f.type.startsWith("image/"));
  const docs = picked.filter((f) => !f.type.startsWith("image/"));
  if (docs.length > 1 || (docs.length && photos.length)) throw new Error("Add one file at a time, or photos together.");
  if (docs.length) {
    const file = docs[0];
    stage("Checking the file…");
    const problem = await checkDocument(file);
    if (problem) throw new Error(problem);
    stage("Uploading…");
    return addFiles(setId, docTitle(file.name), [withDocType(file)]);
  }
  stage("Preparing photos…");
  const blobs = await Promise.all(photos.map((p) => shrinkImage(p)));
  stage("Uploading…");
  const day = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short" }).format(new Date());
  return addFiles(setId, `${photos.length === 1 ? "Photo of notes" : `${photos.length} photos of notes`}, ${day}`, blobs);
}
