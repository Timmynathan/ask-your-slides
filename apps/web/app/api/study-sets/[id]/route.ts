import { NextResponse } from "next/server";
import { z } from "zod";
import { cleanText, TITLE_MAX } from "@/lib/study-sets/rules";
import { UPLOADS_BUCKET } from "@/lib/study-sets/files";
import { studySetsOn } from "@/lib/study-sets/server";
import { adminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";

// DELETE /api/study-sets/:id: the student deletes one of their own sets (RLS: only their own).
// New version (10 Dec 2026), flag study_sets; 404 without it.
export async function DELETE(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  if (!(await studySetsOn(auth.user.id)) || !z.uuid().safeParse(id).success) return NextResponse.json({ error: "Not found." }, { status: 404 });
  // The set's stored files go too (their rows go by cascade). Missing table before the files migration: none.
  const { data: files } = await supabase.from("study_files").select("paths").eq("set_id", id);
  const { data, error } = await supabase.from("study_sets").delete().eq("id", id).select("id");
  if (error) return NextResponse.json({ error: "Couldn't delete. Try again." }, { status: 500 });
  if (!data?.length) return NextResponse.json({ error: "Not found." }, { status: 404 });
  const paths = ((files ?? []) as { paths: string[] }[]).flatMap((f) => f.paths);
  if (paths.length) await adminClient().storage.from(UPLOADS_BUCKET).remove(paths).catch(() => null);
  return NextResponse.json({ ok: true });
}

// PATCH /api/study-sets/:id {title}: rename one of the student's courses; an example course becomes a real one.
export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  if (!(await studySetsOn(auth.user.id)) || !z.uuid().safeParse(id).success) return NextResponse.json({ error: "Not found." }, { status: 404 });
  const body = await request.json().catch(() => null);
  const title = cleanText(typeof body?.title === "string" ? body.title : "");
  if (!title || title.length > TITLE_MAX) return NextResponse.json({ error: "Give your course a name." }, { status: 400 });
  // RLS: only the student's own course is found.
  const { data: set } = await supabase.from("study_sets").select("id").eq("id", id).maybeSingle();
  if (!set) return NextResponse.json({ error: "Not found." }, { status: 404 });
  const { error } = await adminClient().from("study_sets").update({ title, placeholder: false, updated_at: new Date().toISOString() }).eq("id", id);
  if (error) return NextResponse.json({ error: "Couldn't rename it. Try again." }, { status: 500 });
  return NextResponse.json({ ok: true });
}
