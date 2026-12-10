// Searching a study set's files (new version, 10 Dec 2026; flag study_chat). Server only: the caller passes
// the student's own ready files (read through RLS); chunks are found by those files' content hashes.
import "server-only";
import { embedQuery } from "@/lib/agent/embed";
import type { adminClient } from "@/lib/supabase/admin";
import { fileKey, pageKey } from "./keys";

type Db = ReturnType<typeof adminClient>;

/** A ready file in the set, numbered F1, F2… in the order it was added. */
export interface SetFile {
  id: string;
  n: number;
  title: string;
  kind: "pdf" | "docx" | "pptx" | "photos";
  pages: number;
  content_hash: string;
  paths: string[];
  /** Its topic in the course (null while it is being sorted). */
  topic_id?: string | null;
}

export interface PageHit {
  key: string; // "F1-12"
  file: SetFile;
  page: number;
  text: string;
}

export async function searchFiles(db: Db, files: SetFile[], query: string, count = 8): Promise<PageHit[]> {
  if (!files.length || !query.trim()) return [];
  const embedding = await embedQuery(query);
  const byHash = new Map(files.map((f) => [f.content_hash, f]));
  const { data, error } = await db.rpc("match_study_chunks", {
    p_hashes: [...byHash.keys()],
    p_embedding: JSON.stringify(embedding),
    p_query: query,
    p_count: count,
  });
  if (error) throw new Error(`search failed: ${error.message}`);
  // One hit per page (a page can have several chunks): the chunks joined in order of score.
  const hits = new Map<string, PageHit>();
  for (const row of (data ?? []) as { content_hash: string; page: number; chunk_text: string }[]) {
    // Identical files in one set share a hash: cite the first.
    const file = byHash.get(row.content_hash);
    if (!file) continue;
    const key = pageKey(file.n, row.page);
    const hit = hits.get(key);
    if (hit) hit.text += `\n${row.chunk_text}`;
    else hits.set(key, { key, file, page: row.page, text: row.chunk_text });
  }
  return [...hits.values()];
}

/** Whole pages of one file (from its read), at most `max`. */
export async function readPages(db: Db, file: SetFile, from: number, to: number, max = 12): Promise<PageHit[]> {
  const { data, error } = await db.from("study_reads").select("page_text").eq("content_hash", file.content_hash).single();
  if (error || !data) throw new Error(`pages not found for ${fileKey(file.n)}`);
  const lo = Math.max(1, Math.floor(from));
  const hi = Math.min(file.pages, Math.floor(to), lo + max - 1);
  return ((data.page_text ?? []) as { page: number; text: string }[])
    .filter((p) => p.page >= lo && p.page <= hi)
    .map((p) => ({ key: pageKey(file.n, p.page), file, page: p.page, text: p.text }));
}
