import { NextResponse } from "next/server";
import { z } from "zod";
import { studyChatOn } from "@/lib/study-sets/server";
import { adminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";

// POST /api/study-sets/:id/chats → {id}: a new chat in the student's own set (new version, 10 Dec 2026;
// flag study_chat). The page creates one when the first question is sent, and on "New chat".
export async function POST(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  if (!(await studyChatOn(auth.user.id)) || !z.uuid().safeParse(id).success) return NextResponse.json({ error: "Not found." }, { status: 404 });
  const { data: set } = await supabase.from("study_sets").select("id").eq("id", id).maybeSingle();
  if (!set) return NextResponse.json({ error: "Not found." }, { status: 404 });
  const { data, error } = await adminClient().from("study_chats").insert({ set_id: id, user_id: auth.user.id }).select("id").single();
  if (error || !data) return NextResponse.json({ error: "Couldn't start a chat. Try again." }, { status: 500 });
  return NextResponse.json({ id: data.id }, { status: 201 });
}
