import { NextResponse } from "next/server";
import { z } from "zod";
import { cleanText } from "@/lib/study-sets/rules";
import { studyUploadsOn } from "@/lib/study-sets/server";
import { createClient } from "@/lib/supabase/server";

// PATCH /api/study-topics/:id {title}: the student renames one of their topics (new version, 10 Dec 2026; RLS:
// only their own; flag study_uploads).
export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  if (!(await studyUploadsOn(auth.user.id)) || !z.uuid().safeParse(id).success) return NextResponse.json({ error: "Not found." }, { status: 404 });
  const body = await request.json().catch(() => null);
  const title = cleanText(typeof body?.title === "string" ? body.title : "");
  if (!title || title.length > 120) return NextResponse.json({ error: "Give the topic a name (up to 120 characters)." }, { status: 400 });
  const { data, error } = await supabase.from("study_topics").update({ title }).eq("id", id).select("id");
  if (error) return NextResponse.json({ error: "Couldn't rename it. Try again." }, { status: 500 });
  if (!data?.length) return NextResponse.json({ error: "Not found." }, { status: 404 });
  return NextResponse.json({ ok: true });
}
