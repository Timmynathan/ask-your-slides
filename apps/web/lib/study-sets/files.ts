// Reading a study set's file (new version, 10 Dec 2026; flag study_uploads). Runs after the request has
// answered (next/server after()), so the student sees "Reading…" and can keep going.
//
// Identical files are read once: the server hashes the bytes it stored (never a hash the browser sends,
// so nobody can claim someone else's file), and a hash that was read before is reused: no AI cost, ready
// at once. Reads and their chunks live in study_reads / study_read_chunks, keyed by that hash.
import "server-only";
import { createHash } from "node:crypto";
import { embedDocuments } from "@/lib/agent/embed";
import { noteFailure } from "@/lib/alerts";
import type { adminClient } from "@/lib/supabase/admin";
import { chunks, splitPages } from "@/lib/uploads/pages";
import { READ_MODEL_ID, readFiles } from "@/lib/uploads/process";
import { contentHash } from "./hash";

type Db = ReturnType<typeof adminClient>;

/** A file still "reading" after this long was cut off (the server stopped): it may be read again. */
export const STALE_READING_MS = 10 * 60_000;

export const UPLOADS_BUCKET = "uploads";

/** Messages the student can act on (the file itself); anything else is the app's own failure. */
const STUDENT_FIXABLE = /^(This |No text could be read|Couldn't open)/;

export async function readStudyFile(db: Db, fileId: string): Promise<void> {
  const { data: file } = await db.from("study_files").select("id, kind, paths").eq("id", fileId).single();
  if (!file) return;
  try {
    const files = await Promise.all(
      (file.paths as string[]).map(async (path) => {
        const { data, error } = await db.storage.from(UPLOADS_BUCKET).download(path);
        if (error || !data) throw new Error("Couldn't open the uploaded file. Upload it again.");
        return { bytes: new Uint8Array(await data.arrayBuffer()), type: data.type || "image/jpeg" };
      }),
    );
    const hash = contentHash(file.kind, files.map((f) => createHash("sha256").update(f.bytes).digest("hex")));
    const bytes = files.reduce((n, f) => n + f.bytes.length, 0);

    // Read before (this file, by anyone): reuse it.
    const { data: known } = await db.from("study_reads").select("pages").eq("content_hash", hash).maybeSingle();
    if (known) {
      await db.from("study_files").update({ status: "ready", content_hash: hash, bytes, pages: known.pages, reused: true, cost_usd: 0, error: null, updated_at: new Date().toISOString() }).eq("id", fileId);
      return;
    }

    const { text, cost } = await readFiles(file.kind, files);
    const pages = splitPages(text);
    const pieces = pages.flatMap((p) => chunks(p.text).map((c) => ({ page: p.page, text: c })));
    if (pieces.length === 0) throw new Error("No text could be read from this file.");
    const vectors = await embedDocuments(pieces.map((p) => `Page ${p.page}\n${p.text}`));

    // Two identical uploads at once: the first to save wins; the other just uses it.
    const { data: saved, error: readError } = await db
      .from("study_reads")
      .upsert({ content_hash: hash, kind: file.kind, pages: pages.length, page_text: pages, read_model: READ_MODEL_ID, cost_usd: Number(cost.toFixed(5)) }, { onConflict: "content_hash", ignoreDuplicates: true })
      .select("content_hash");
    if (readError) throw new Error(readError.message);
    if (saved?.length) {
      const { error } = await db.from("study_read_chunks").insert(pieces.map((p, i) => ({ content_hash: hash, page: p.page, chunk_text: p.text, embedding: JSON.stringify(vectors[i]) })));
      if (error) {
        await db.from("study_reads").delete().eq("content_hash", hash);
        throw new Error(error.message);
      }
    }
    await db.from("study_files").update({ status: "ready", content_hash: hash, bytes, pages: pages.length, reused: !saved?.length, cost_usd: Number(cost.toFixed(5)), error: null, updated_at: new Date().toISOString() }).eq("id", fileId);
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    console.error("readStudyFile failed", fileId, message);
    if (!STUDENT_FIXABLE.test(message)) await noteFailure(db, "upload", e).catch(() => null);
    await db.from("study_files").update({ status: "failed", error: STUDENT_FIXABLE.test(message) ? message.slice(0, 300) : "Something went wrong reading this file. Try again.", updated_at: new Date().toISOString() }).eq("id", fileId);
  }
}
