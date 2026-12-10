import { NextResponse } from "next/server";
import { z } from "zod";
import { UPLOADS_BUCKET } from "@/lib/study-sets/files";
import { studyUploadsOn } from "@/lib/study-sets/server";
import { adminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";

// GET /api/study-files/:id/page?n=12 → {title, page, pages, text, url}: one page of the student's own file,
// for the viewer that opens from a citation (new version, 10 Dec 2026). text = what was read from the page;
// url = a 10-minute link to the original (a PDF opens at that page; photos: that photo). Owner only (RLS).
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const sp = new URL(request.url).searchParams;
  const n = Number(sp.get("n"));
  const hash = sp.get("hash");
  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  if (!(await studyUploadsOn(auth.user.id)) || !z.uuid().safeParse(id).success || !Number.isInteger(n) || n < 1) return NextResponse.json({ error: "Not found." }, { status: 404 });
  let { data: file } = await supabase.from("study_files").select("title, kind, paths, pages, content_hash").eq("id", id).maybeSingle();
  // Deleted, then the same file added again: open the student's own copy with the same contents (RLS).
  if (!file && hash && /^[0-9a-f]{64}$/.test(hash)) {
    ({ data: file } = await supabase.from("study_files").select("title, kind, paths, pages, content_hash").eq("content_hash", hash).eq("status", "ready").order("created_at", { ascending: false }).limit(1).maybeSingle());
  }
  if (!file?.content_hash) return NextResponse.json({ error: "This file has been deleted." }, { status: 404 });
  const db = adminClient();
  const { data: read } = await db.from("study_reads").select("page_text").eq("content_hash", file.content_hash).maybeSingle();
  const text = ((read?.page_text ?? []) as { page: number; text: string }[]).find((p) => p.page === n)?.text ?? null;
  const path = file.kind === "photos" ? (file.paths as string[])[n - 1] : (file.paths as string[])[0];
  const signed = path ? await db.storage.from(UPLOADS_BUCKET).createSignedUrl(path, 600) : null;
  const url = signed?.data?.signedUrl ? `${signed.data.signedUrl}${file.kind === "pdf" ? `#page=${n}` : ""}` : null;
  return NextResponse.json({ title: file.title, kind: file.kind, page: n, pages: file.pages, text, url }, { headers: { "Cache-Control": "no-store" } });
}
