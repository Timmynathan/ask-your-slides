// A study set's ready files, numbered F1, F2… in the order they were added (new version, 10 Dec 2026).
// Read as the student (RLS), so only their own files come back. Shared by the chat and the study tools.
import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { SetFile } from "./retrieval";

export async function readyFiles(supabase: SupabaseClient, setId: string): Promise<SetFile[]> {
  const { data } = await supabase.from("study_files").select("id, title, kind, pages, content_hash, paths, status, topic_id").eq("set_id", setId).order("created_at");
  return ((data ?? []) as (Omit<SetFile, "n" | "pages"> & { status: string; pages: number | null })[])
    .filter((f) => f.status === "ready" && f.content_hash)
    .map((f, i) => ({ id: f.id, n: i + 1, title: f.title, kind: f.kind, pages: f.pages ?? 0, content_hash: f.content_hash, paths: f.paths, topic_id: f.topic_id ?? null }));
}
