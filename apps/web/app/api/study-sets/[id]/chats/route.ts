import { NextResponse } from "next/server";
import { z } from "zod";
import { studyChatOn } from "@/lib/study-sets/server";
import { adminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";

// POST /api/study-sets/:id/chats → {id}: a new chat in the student's own set (new version, 10 Dec 2026;
// flag study_chat). The page creates one when the first question is sent, and on "New chat".
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  if (!(await studyChatOn(auth.user.id)) || !z.uuid().safeParse(id).success) return NextResponse.json({ error: "Not found." }, { status: 404 });
  const { data: set } = await supabase.from("study_sets").select("id").eq("id", id).maybeSingle();
  if (!set) return NextResponse.json({ error: "Not found." }, { status: 404 });
  // A chat in one topic of the course ({topic_id}), or the whole course (none).
  const body = await request.json().catch(() => null);
  let topicId: string | null = null;
  if (typeof body?.topic_id === "string" && z.uuid().safeParse(body.topic_id).success) {
    const { data: topic } = await supabase.from("study_topics").select("id").eq("id", body.topic_id).eq("set_id", id).maybeSingle();
    if (!topic) return NextResponse.json({ error: "Not found." }, { status: 404 });
    topicId = topic.id;
  }
  const { data, error } = await adminClient().from("study_chats").insert({ set_id: id, user_id: auth.user.id, topic_id: topicId }).select("id").single();
  if (error || !data) return NextResponse.json({ error: "Couldn't start a chat. Try again." }, { status: 500 });
  return NextResponse.json({ id: data.id }, { status: 201 });
}
