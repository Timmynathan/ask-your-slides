import "server-only";
import { randomInt } from "node:crypto";
import type { CitationInfo } from "@/lib/study/format";
import type { adminClient } from "@/lib/supabase/admin";
import { inviteCodeFor, SITE } from "@/lib/invites";

// Share an answer (owner, 1 Dec 2026): a copy of one answer at askyourslides.com/a/<id>, for anyone with
// the link. Made only by the student who got the answer; the page's "Try it free" goes through their
// invite link.

type Db = ReturnType<typeof adminClient>;

const CHARS = "ABCDEFGHJKMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789";
export const newShareId = () => Array.from({ length: 10 }, () => CHARS[randomInt(CHARS.length)]).join("");
export const shareUrl = (id: string) => `${SITE}/a/${id}`;

export interface SharedAnswer {
  id: string;
  question: string | null;
  answer: string;
  citations: CitationInfo[];
  course_title: string | null;
  partner: string | null;
  invite_code: string | null;
}

/** Saves (or finds) the shared copy of the student's own answer. Null: not their answer, or not an answer. */
export async function shareAnswer(db: Db, userId: string, messageId: string): Promise<{ id: string; url: string; question: string | null } | null> {
  const existing = (await db.from("shared_answers").select("id, question").eq("message_id", messageId).eq("user_id", userId).maybeSingle()).data as { id: string; question: string | null } | null;
  if (existing) return { id: existing.id, url: shareUrl(existing.id), question: existing.question };

  const { data: m } = await db.from("messages").select("id, conversation_id, user_id, role, content, citations, created_at").eq("id", messageId).maybeSingle();
  const msg = m as { conversation_id: string; user_id: string; role: string; content: string; citations: CitationInfo[] | null; created_at: string } | null;
  if (!msg || msg.user_id !== userId || msg.role !== "assistant" || !msg.content?.trim()) return null;

  const [{ data: q }, { data: conv }, { data: prof }, code] = await Promise.all([
    db.from("messages").select("content").eq("conversation_id", msg.conversation_id).eq("role", "user").lt("created_at", msg.created_at).order("created_at", { ascending: false }).limit(1).maybeSingle(),
    db.from("conversations").select("course_id, courses(title)").eq("id", msg.conversation_id).maybeSingle(),
    db.from("profiles").select("study_partner").eq("id", userId).maybeSingle(),
    inviteCodeFor(db, userId),
  ]);
  const question = ((q as { content?: string } | null)?.content ?? "").trim().slice(0, 1000) || null;
  const row = {
    message_id: messageId,
    user_id: userId,
    question,
    answer: msg.content,
    citations: msg.citations ?? [],
    course_title: (conv as { courses?: { title?: string } | null } | null)?.courses?.title ?? null,
    partner: (prof as { study_partner?: string | null } | null)?.study_partner ?? null,
    invite_code: code,
  };
  for (let i = 0; i < 5; i++) {
    const id = newShareId();
    const { error } = await db.from("shared_answers").insert({ id, ...row });
    if (!error) return { id, url: shareUrl(id), question };
    if (error.code !== "23505") throw new Error(error.message);
    // Same message shared twice at once: hand back the one that won.
    const again = (await db.from("shared_answers").select("id").eq("message_id", messageId).maybeSingle()).data as { id: string } | null;
    if (again) return { id: again.id, url: shareUrl(again.id), question };
  }
  return null;
}

export async function loadShared(db: Db, id: string): Promise<SharedAnswer | null> {
  if (!/^[A-Za-z0-9]{10}$/.test(id)) return null;
  const { data } = await db.from("shared_answers").select("id, question, answer, citations, course_title, partner, invite_code").eq("id", id).maybeSingle();
  return (data as SharedAnswer | null) ?? null;
}
