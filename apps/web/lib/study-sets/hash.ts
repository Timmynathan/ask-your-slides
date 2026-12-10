// The content hash of a study file (new version, 10 Dec 2026): pure, so it can be tested.
import { createHash } from "node:crypto";

/** One document: its own SHA-256. Photos: the SHA-256 of the photos' hashes in order, so the same photos
 *  in the same order match, and a single photo never matches a document with the same bytes. */
export function contentHash(kind: string, fileHashes: string[]): string {
  if (kind !== "photos" && fileHashes.length === 1) return fileHashes[0];
  return createHash("sha256").update(`photos:${fileHashes.join(",")}`).digest("hex");
}
