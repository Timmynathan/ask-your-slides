import { after, NextResponse } from "next/server";
import { z } from "zod";
import { canStartReading } from "@/lib/study-sets/file-rules";
import { readStudyFile, STALE_READING_MS } from "@/lib/study-sets/files";
import { studyUploadsOn } from "@/lib/study-sets/server";
import { maybeWelcomePack } from "@/lib/study-sets/welcome";
import { assignTopic } from "@/lib/study-sets/topics";
import { adminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";

export const maxDuration = 300;

// POST /api/study-files/:id/read (new version, 10 Dec 2026; flag study_uploads). The browser has put the
// file in storage: read it after the response, so the student isn't kept waiting. Also "Try again" for a
// failed file, or one cut off mid-read. Only the owner's own file; a read already running is left alone.
export async function POST(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  if (!(await studyUploadsOn(auth.user.id)) || !z.uuid().safeParse(id).success) return NextResponse.json({ error: "Not found." }, { status: 404 });
  const { data: file } = await supabase.from("study_files").select("id, status, reading_started_at").eq("id", id).maybeSingle();
  if (!file) return NextResponse.json({ error: "Not found." }, { status: 404 });
  if (!canStartReading(file.status, file.reading_started_at, Date.now(), STALE_READING_MS)) return NextResponse.json({ ok: true, status: file.status });

  // Claim it (only if nobody else did in between), then read in the background.
  const db = adminClient();
  let claim = db.from("study_files").update({ status: "reading", error: null, reading_started_at: new Date().toISOString(), updated_at: new Date().toISOString() }).eq("id", id).eq("status", file.status);
  if (file.reading_started_at) claim = claim.eq("reading_started_at", file.reading_started_at);
  const { data: claimed } = await claim.select("id");
  if (!claimed?.length) return NextResponse.json({ ok: true, status: "reading" });
  after(async () => {
    await readStudyFile(db, id);
    // Into a topic of its course (AI grouping, lib/study-sets/topics.ts), then, for the course's first file,
    // the welcome pack.
    await assignTopic(db, id);
    // The set's first ready file: notes, a 5-question quiz and 3 suggested questions, once (welcome.ts).
    await maybeWelcomePack(db, id);
  });
  return NextResponse.json({ ok: true, status: "reading" }, { status: 202 });
}
