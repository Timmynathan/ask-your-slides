// Topics inside a course (new version, 10 Dec 2026; owner chose "AI groups them"). When a material is ready, a
// small model call reads its first pages and the course's topics (each with a line of what it covers) and
// either files it under one of them or names a new topic. If the call fails, the material gets a topic named
// after itself, so nothing is left unsorted. Students can rename topics and move materials (the API routes).
import "server-only";
import { anthropic } from "@ai-sdk/anthropic";
import { generateText, Output } from "ai";
import { z } from "zod";
import { CHAT_MODEL } from "@/lib/agent/run";
import type { adminClient } from "@/lib/supabase/admin";

type Db = ReturnType<typeof adminClient>;

const FIRST_PAGES_CHARS = 2500;
const TOPIC_HINT_CHARS = 300;

const clean = (s: string, n: number) => s.replace(/\[\[[^\]]*\]\]/g, "").replace(/\s+/g, " ").trim().slice(0, n);

/** Text of a read's first pages (its title page and outline usually say what it is). */
async function firstPages(db: Db, hash: string, chars: number): Promise<string> {
  const { data } = await db.from("study_reads").select("page_text").eq("content_hash", hash).maybeSingle();
  const pages = ((data?.page_text ?? []) as { page: number; text: string }[]).slice(0, 4);
  return clean(pages.map((p) => p.text).join(" "), chars);
}

/** A topic name from a file name: "PAU-CSC420_Lecture5_MongoDB_Basics" → "Lecture5 MongoDB Basics". */
export function titleFromFile(name: string): string {
  const t = name.replace(/\.[a-z0-9]{2,5}$/i, "").replace(/[_]+/g, " ").replace(/\s+/g, " ").trim();
  return (t || "New topic").slice(0, 120);
}

/** File a ready material under a topic (once: a material that already has one is left alone). Never throws. */
export async function assignTopic(db: Db, fileId: string): Promise<void> {
  try {
    const { data: file } = await db.from("study_files").select("id, set_id, user_id, title, status, content_hash, topic_id").eq("id", fileId).single();
    if (!file || file.status !== "ready" || file.topic_id || !file.content_hash) return;
    const [{ data: topics }, { data: course }] = await Promise.all([
      db.from("study_topics").select("id, title").eq("set_id", file.set_id).order("sort_order").order("created_at"),
      db.from("study_sets").select("title").eq("id", file.set_id).single(),
    ]);
    const list = (topics ?? []) as { id: string; title: string }[];

    let chosen: { id: string } | { title: string } = { title: titleFromFile(file.title) };
    try {
      // What each topic covers: the first lines of its first material.
      const hints = await Promise.all(
        list.map(async (t) => {
          const { data: first } = await db.from("study_files").select("content_hash").eq("topic_id", t.id).eq("status", "ready").order("created_at").limit(1).maybeSingle();
          return first?.content_hash ? await firstPages(db, first.content_hash, TOPIC_HINT_CHARS) : "";
        }),
      );
      const text = await firstPages(db, file.content_hash, FIRST_PAGES_CHARS);
      const { output } = await generateText({
        model: anthropic(CHAT_MODEL),
        system:
          "You sort a student's course materials into topics (a lecture, a week, a chapter). Put the new material in an existing topic only if it is clearly about the same lecture or unit (for example the slides and the recording or notes of the same lecture). Otherwise make a new topic with a short, clear name (2 to 6 words, like the lecture's own title; keep 'Lecture 3' or 'Week 5' if the material says it). Never a generic name like 'Notes' or 'Misc'.",
        messages: [
          {
            role: "user",
            content: `Course: ${course?.title ?? ""}\n\nExisting topics:\n${list.length ? list.map((t, i) => `${i + 1}. ${t.title}${hints[i] ? ` — ${hints[i]}` : ""}`).join("\n") : "(none yet)"}\n\nNew material: "${file.title}"\nIts first pages: ${text || "(no text)"}\n\nAnswer with the number of the existing topic it belongs to, or 0 and a name for a new topic.`,
          },
        ],
        output: Output.object({ schema: z.object({ existing: z.number().int().min(0), new_title: z.string().max(120).optional() }) }),
        maxOutputTokens: 120,
        providerOptions: { anthropic: { thinking: { type: "disabled" } } },
      });
      if (output.existing > 0 && list[output.existing - 1]) chosen = { id: list[output.existing - 1].id };
      else if (output.new_title?.trim()) chosen = { title: output.new_title.trim().slice(0, 120) };
    } catch (e) {
      console.error("topic sorting failed; using the file name", fileId, e instanceof Error ? e.message : e);
    }

    let topicId: string;
    if ("id" in chosen) topicId = chosen.id;
    else {
      const { data: made, error } = await db
        .from("study_topics")
        .insert({ set_id: file.set_id, user_id: file.user_id, title: chosen.title, sort_order: list.length })
        .select("id")
        .single();
      if (error || !made) throw new Error(error?.message ?? "topic not created");
      topicId = made.id;
    }
    // Only if still unsorted (a student may have moved it meanwhile).
    await db.from("study_files").update({ topic_id: topicId }).eq("id", fileId).is("topic_id", null);
  } catch (e) {
    console.error("assignTopic failed", fileId, e instanceof Error ? e.message : e);
  }
}

/** Ready materials of a course with no topic for over 2 minutes (read through RLS: the student's own). */
export async function unsortedFiles(supabase: import("@supabase/supabase-js").SupabaseClient, setId: string): Promise<string[]> {
  const before = new Date(Date.now() - 2 * 60_000).toISOString();
  const { data } = await supabase.from("study_files").select("id").eq("set_id", setId).eq("status", "ready").is("topic_id", null).lt("updated_at", before).limit(10);
  return ((data ?? []) as { id: string }[]).map((r) => r.id);
}
