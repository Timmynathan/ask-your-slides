// First experience (new version, 10 Dec 2026): when a study set's first file is ready, the server makes, once,
// notes, a 5-question quiz (study tools) and 3 suggested questions for the chat. Not charged to the student
// (onboarding; ~0.4 US cents a set). Only while study_tools is on for the set's owner; claimed with
// study_sets.welcome_started_at so it never runs twice.
import "server-only";
import { anthropic } from "@ai-sdk/anthropic";
import { generateText, Output } from "ai";
import { z } from "zod";
import { CHAT_MODEL } from "@/lib/agent/run";
import { isOn } from "@/lib/flags";
import type { adminClient } from "@/lib/supabase/admin";
import type { SetFile } from "./retrieval";
import { makeStudyTool, sourcePages } from "./tools";

type Db = ReturnType<typeof adminClient>;

export const WELCOME_QUIZ_QUESTIONS = 5;
const SUGGESTION_SOURCE_CHARS = 30_000;

/** The set's ready files with the service role (the caller has already checked the owner). */
async function setFiles(db: Db, setId: string): Promise<SetFile[]> {
  const { data } = await db.from("study_files").select("id, title, kind, pages, content_hash, paths, status").eq("set_id", setId).order("created_at");
  return ((data ?? []) as (Omit<SetFile, "n" | "pages"> & { status: string; pages: number | null })[])
    .filter((f) => f.status === "ready" && f.content_hash)
    .map((f, i) => ({ id: f.id, n: i + 1, title: f.title, kind: f.kind, pages: f.pages ?? 0, content_hash: f.content_hash, paths: f.paths }));
}

/** Three short questions a student could ask about these pages, in their words. */
export async function suggestQuestions(db: Db, files: SetFile[]): Promise<string[]> {
  const pages = await sourcePages(db, files);
  let text = "";
  for (const p of pages) {
    if (text.length > SUGGESTION_SOURCE_CHARS) break;
    text += `\n\n${p.text.slice(0, 1500)}`;
  }
  const { output } = await generateText({
    model: anthropic(CHAT_MODEL),
    system:
      "You suggest questions a university student might ask a tutor about their course file. Each is short (under 70 characters), in plain student language, specific to the main ideas of these pages (not to a single detail), and answerable from them. Mix: one 'explain', one 'difference/compare' or 'why', one 'how/example'.",
    messages: [{ role: "user", content: `${text.trim()}\n\nSuggest 3 questions.` }],
    output: Output.object({ schema: z.object({ questions: z.array(z.string().max(200)).min(1).max(6) }) }),
    maxOutputTokens: 400,
    providerOptions: { anthropic: { thinking: { type: "disabled" } } },
  });
  return output.questions.map((q) => q.trim()).filter((q) => q.length > 5 && q.length <= 120).slice(0, 3);
}

/** After a file becomes ready: the welcome pack, once per set. Never throws. */
export async function maybeWelcomePack(db: Db, fileId: string): Promise<void> {
  try {
    const { data: file } = await db.from("study_files").select("set_id, user_id, status").eq("id", fileId).single();
    if (!file || file.status !== "ready") return;
    if (!(await isOn("study_tools", file.user_id))) return;
    // Claim it: only the first ready file of a set gets here.
    const { data: claimed } = await db
      .from("study_sets")
      .update({ welcome_started_at: new Date().toISOString() })
      .eq("id", file.set_id)
      .is("welcome_started_at", null)
      .select("id, title")
      .maybeSingle();
    if (!claimed) return;
    const files = await setFiles(db, file.set_id);
    if (!files.length) return;
    const hashes = files.map((f) => f.content_hash);
    const { data: rows } = await db
      .from("study_outputs")
      .insert([
        { set_id: file.set_id, user_id: file.user_id, kind: "notes", source_hashes: hashes },
        { set_id: file.set_id, user_id: file.user_id, kind: "quiz", source_hashes: hashes },
      ])
      .select("id, kind");
    const id = (k: string) => rows?.find((r) => r.kind === k)?.id;
    await Promise.all([
      id("notes") ? makeStudyTool(db, id("notes")!, "notes", claimed, files) : null,
      id("quiz") ? makeStudyTool(db, id("quiz")!, "quiz", claimed, files, { quizQuestions: WELCOME_QUIZ_QUESTIONS }) : null,
      suggestQuestions(db, files)
        .then((q) => (q.length ? db.from("study_sets").update({ suggestions: q }).eq("id", file.set_id) : null))
        .catch((e) => console.error("suggestions failed", file.set_id, e instanceof Error ? e.message : e)),
    ]);
  } catch (e) {
    console.error("welcome pack failed", fileId, e instanceof Error ? e.message : e);
  }
}
