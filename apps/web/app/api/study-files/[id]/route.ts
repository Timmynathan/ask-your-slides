import { NextResponse } from "next/server";
import { cleanText } from "@/lib/study-sets/rules";
import { z } from "zod";
import { UPLOADS_BUCKET } from "@/lib/study-sets/files";
import { studyUploadsOn } from "@/lib/study-sets/server";
import { adminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";

// DELETE /api/study-files/:id (new version, 10 Dec 2026; flag study_uploads): the student removes one of
// their files: the stored file and its row. The shared read (study_reads, by content hash) stays, so the
// same file added again is ready at once.
export async function DELETE(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  if (!(await studyUploadsOn(auth.user.id)) || !z.uuid().safeParse(id).success) return NextResponse.json({ error: "Not found." }, { status: 404 });
  // RLS: only the owner can see (and so delete) it.
  const { data: file } = await supabase.from("study_files").select("id, paths, topic_id").eq("id", id).maybeSingle();
  if (!file) return NextResponse.json({ error: "Not found." }, { status: 404 });
  const { error } = await supabase.from("study_files").delete().eq("id", id);
  if (error) return NextResponse.json({ error: "Couldn't delete it. Try again." }, { status: 500 });
  const db = adminClient();
  if ((file.paths as string[]).length) await db.storage.from(UPLOADS_BUCKET).remove(file.paths as string[]);
  // Its topic, if now empty, goes too (its chats and tools fall back to the whole course).
  if (file.topic_id) {
    const { count } = await db.from("study_files").select("id", { count: "exact", head: true }).eq("topic_id", file.topic_id);
    if (!count) await db.from("study_topics").delete().eq("id", file.topic_id);
  }
  return NextResponse.json({ ok: true });
}

// PATCH /api/study-files/:id {topic_id} or {new_topic}: move one of the student's materials to another topic of
// the same course, or to a new topic with that name (new version, 10 Dec 2026). Topics with no materials left
// are removed.
export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  if (!(await studyUploadsOn(auth.user.id)) || !z.uuid().safeParse(id).success) return NextResponse.json({ error: "Not found." }, { status: 404 });
  const { data: file } = await supabase.from("study_files").select("id, set_id, topic_id").eq("id", id).maybeSingle();
  if (!file) return NextResponse.json({ error: "Not found." }, { status: 404 });
  const body = await request.json().catch(() => null);
  const db = adminClient();
  let topicId: string;
  if (typeof body?.topic_id === "string" && z.uuid().safeParse(body.topic_id).success) {
    // RLS: the student's own topic, and it must be in this course.
    const { data: topic } = await supabase.from("study_topics").select("id").eq("id", body.topic_id).eq("set_id", file.set_id).maybeSingle();
    if (!topic) return NextResponse.json({ error: "Pick one of this course's topics." }, { status: 400 });
    topicId = topic.id;
  } else {
    const title = cleanText(typeof body?.new_topic === "string" ? body.new_topic : "");
    if (!title || title.length > 120) return NextResponse.json({ error: "Give the new topic a name." }, { status: 400 });
    const { count } = await db.from("study_topics").select("id", { count: "exact", head: true }).eq("set_id", file.set_id);
    const { data: made, error } = await db.from("study_topics").insert({ set_id: file.set_id, user_id: auth.user.id, title, sort_order: count ?? 0 }).select("id").single();
    if (error || !made) return NextResponse.json({ error: "Couldn't make the topic. Try again." }, { status: 500 });
    topicId = made.id;
  }
  const { error } = await db.from("study_files").update({ topic_id: topicId }).eq("id", id);
  if (error) return NextResponse.json({ error: "Couldn't move it. Try again." }, { status: 500 });
  // The topic it left, if now empty, goes (its chats and tools fall back to the whole course).
  if (file.topic_id && file.topic_id !== topicId) {
    const { count } = await db.from("study_files").select("id", { count: "exact", head: true }).eq("topic_id", file.topic_id);
    if (!count) await db.from("study_topics").delete().eq("id", file.topic_id);
  }
  return NextResponse.json({ ok: true, topic_id: topicId });
}
