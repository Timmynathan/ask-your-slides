import { NextResponse } from "next/server";
import { z } from "zod";
import { studyChatOn } from "@/lib/study-sets/server";
import { createClient } from "@/lib/supabase/server";

// GET /api/study-chats/:id/messages → {messages}: one of the student's own study set chats (RLS), opened from
// the set's sidebar (new version, 10 Dec 2026; flag study_chat).
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  if (!(await studyChatOn(auth.user.id)) || !z.uuid().safeParse(id).success) return NextResponse.json({ error: "Not found." }, { status: 404 });
  const { data: chat } = await supabase.from("study_chats").select("id").eq("id", id).maybeSingle();
  if (!chat) return NextResponse.json({ error: "Chat not found." }, { status: 404 });
  const { data } = await supabase.from("study_messages").select("id, role, content, citations").eq("chat_id", id).order("created_at");
  return NextResponse.json({ messages: data ?? [] }, { headers: { "Cache-Control": "no-store" } });
}
