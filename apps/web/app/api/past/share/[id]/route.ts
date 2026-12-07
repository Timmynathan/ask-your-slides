import { after, NextResponse } from "next/server";
import { PDFDocument } from "pdf-lib";
import { z } from "zod";
import { noteFailure } from "@/lib/alerts";
import { firstName } from "@/lib/agent/student-name";
import { cleanSharedPages } from "@/lib/past/clean-pages";
import { processShare, SHARE_MAX_PAGES } from "@/lib/past/share";
import { adminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { myCourses } from "@/lib/study/my-courses";

// Share a past paper, step 2: reads the uploaded pages, checks them (lib/past/share.ts) and answers with the
// result, usually in under a minute. The student waits on this request with a progress line.
export const maxDuration = 300;

const Body = z.object({ course_id: z.string().uuid(), session: z.string().regex(/^\d{4}\/\d{4}$/), type: z.enum(["exam", "test"]) });

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!z.string().uuid().safeParse(id).success) return NextResponse.json({ error: "Not found." }, { status: 404 });
  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  const parsed = Body.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Bad request." }, { status: 400 });
  const { data: profile } = await supabase.from("profiles").select("level, display_name, programme, email").eq("id", auth.user.id).single();
  const course = (await myCourses(supabase, profile?.level ?? null)).find((c) => c.id === parsed.data.course_id);
  if (!course) return NextResponse.json({ error: "Pick one of your courses." }, { status: 400 });

  const db = adminClient();
  if ((await db.from("past_papers").select("id").eq("id", id).maybeSingle()).data) return NextResponse.json({ error: "Already shared." }, { status: 409 });
  const folder = `${auth.user.id}/share-${id}`;
  const { data: listed } = await db.storage.from("uploads").list(folder, { limit: 100, sortBy: { column: "name", order: "asc" } });
  const paths = (listed ?? []).map((f) => `${folder}/${f.name}`);
  if (!paths.length) return NextResponse.json({ error: "The pages didn't upload. Try again." }, { status: 400 });
  if (paths.length === 1 && paths[0].endsWith(".pdf")) {
    const { data } = await db.storage.from("uploads").download(paths[0]);
    const pages = data ? (await PDFDocument.load(await data.arrayBuffer(), { ignoreEncryption: true }).catch(() => null))?.getPageCount() : null;
    if (!pages) return NextResponse.json({ error: "That PDF couldn't be opened. Try photos of the pages instead." }, { status: 400 });
    if (pages > SHARE_MAX_PAGES) return NextResponse.json({ error: `That PDF has ${pages} pages. Share the paper itself, up to ${SHARE_MAX_PAGES} pages.` }, { status: 400 });
  }
  const { data: row } = await db.from("courses").select("id, code, title, aliases, code_confirmed").eq("id", course.id).single();
  const label = `${profile?.display_name || firstName(profile?.email ?? auth.user.email ?? "") || "A student"} (${profile?.email ?? auth.user.email}, ${profile?.programme ?? "?"} ${profile?.level ?? ""})`;
  try {
    const { report, cost } = await processShare(db, {
      id,
      userId: auth.user.id,
      course: { id: row!.id, code: row!.code, title: row!.title, aliases: (row!.aliases as string[] | null) ?? [], code_confirmed: !!row!.code_confirmed },
      paths,
      session: parsed.data.session,
      type: parsed.data.type,
      studentLabel: label,
    });
    // Cleaned page images for the owner's review (lib/past/clean-pages.ts), after the student has their answer.
    if (report.passed) after(() => cleanSharedPages(db, id).catch((e) => console.error("clean pages failed", id, e)));
    return NextResponse.json({ passed: report.passed, reason: report.studentReason, questions: report.questions, paperId: id, cost });
  } catch (e) {
    await noteFailure(db, "share", e);
    console.error("share failed", e);
    return NextResponse.json({ error: "We couldn't read that paper just now. Try again in a minute." }, { status: 502 });
  }
}
