import { NextResponse } from "next/server";
import { z } from "zod";
import { studySetsOn } from "@/lib/study-sets/server";
import { createClient } from "@/lib/supabase/server";

// DELETE /api/study-sets/:id: the student deletes one of their own sets (RLS: only their own).
// New version (10 Dec 2026), flag study_sets; 404 without it.
export async function DELETE(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  if (!(await studySetsOn(auth.user.id)) || !z.uuid().safeParse(id).success) return NextResponse.json({ error: "Not found." }, { status: 404 });
  const { data, error } = await supabase.from("study_sets").delete().eq("id", id).select("id");
  if (error) return NextResponse.json({ error: "Couldn't delete. Try again." }, { status: 500 });
  if (!data?.length) return NextResponse.json({ error: "Not found." }, { status: 404 });
  return NextResponse.json({ ok: true });
}
