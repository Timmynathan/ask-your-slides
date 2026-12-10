import { NextResponse } from "next/server";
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
  const { data: file } = await supabase.from("study_files").select("id, paths").eq("id", id).maybeSingle();
  if (!file) return NextResponse.json({ error: "Not found." }, { status: 404 });
  const { error } = await supabase.from("study_files").delete().eq("id", id);
  if (error) return NextResponse.json({ error: "Couldn't delete it. Try again." }, { status: 500 });
  if ((file.paths as string[]).length) await adminClient().storage.from(UPLOADS_BUCKET).remove(file.paths as string[]);
  return NextResponse.json({ ok: true });
}
