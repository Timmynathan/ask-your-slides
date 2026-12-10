import { NextResponse } from "next/server";
import { z } from "zod";
import { planState } from "@/lib/plans/entitlement";
import { checkFiles, EXT, fileLimitProblem } from "@/lib/study-sets/file-rules";
import { UPLOADS_BUCKET } from "@/lib/study-sets/files";
import { cleanText } from "@/lib/study-sets/rules";
import { STUDY_FILE_COLUMNS, studyUploadsOn } from "@/lib/study-sets/server";
import { adminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";

// A study set's files (new version, 10 Dec 2026; flag study_uploads, 404 without it).
// GET → {files}: the set's files and their reading status (the page polls this while one is reading).
// POST {title, files: [{type, size}]} → {id, uploads}: checks the set is the student's, the file rules and
//   the plan allowance (Free: 2), creates the row and returns one signed upload URL per file. The browser
//   puts the files straight into private storage, then calls /api/study-files/:id/read.

type Params = { params: Promise<{ id: string }> };

async function context(params: Params["params"]) {
  const { id } = await params;
  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) return { error: NextResponse.json({ error: "Sign in first." }, { status: 401 }) };
  if (!(await studyUploadsOn(auth.user.id)) || !z.uuid().safeParse(id).success) return { error: NextResponse.json({ error: "Not found." }, { status: 404 }) };
  // RLS: only the student's own set is visible.
  const { data: set } = await supabase.from("study_sets").select("id").eq("id", id).maybeSingle();
  if (!set) return { error: NextResponse.json({ error: "Not found." }, { status: 404 }) };
  return { supabase, user: auth.user, setId: id };
}

export async function GET(_request: Request, { params }: Params) {
  const c = await context(params);
  if ("error" in c) return c.error;
  const { data, error } = await c.supabase.from("study_files").select(STUDY_FILE_COLUMNS).eq("set_id", c.setId).order("created_at");
  if (error) return NextResponse.json({ error: "Couldn't load the files." }, { status: 500 });
  return NextResponse.json({ files: data ?? [] }, { headers: { "Cache-Control": "no-store" } });
}

const Body = z
  .object({
    title: z.string().max(400),
    files: z.array(z.object({ type: z.string().max(200), size: z.number().int() })).max(50),
  })
  .strict();

export async function POST(request: Request, { params }: Params) {
  const c = await context(params);
  if ("error" in c) return c.error;
  const parsed = Body.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Add a file or a photo." }, { status: 400 });
  const check = checkFiles(parsed.data.files);
  if ("error" in check) return NextResponse.json({ error: check.error }, { status: 400 });
  const title = cleanText(parsed.data.title)?.slice(0, 200) || (check.kind === "photos" ? "Photos" : "Untitled file");

  const db = adminClient();
  const [state, { count, error: countError }] = await Promise.all([
    planState(db, c.user.id, new Date()),
    db.from("study_files").select("id", { count: "exact", head: true }).eq("user_id", c.user.id).neq("status", "failed"),
  ]);
  if (countError) return NextResponse.json({ error: "Couldn't start the upload. Try again." }, { status: 500 });
  const problem = fileLimitProblem(state.plan, count ?? 0);
  if (problem) return NextResponse.json({ error: problem, limit: true }, { status: 403 });

  const id = crypto.randomUUID();
  const paths = parsed.data.files.map((f, i) => `${c.user.id}/sets/${id}/${String(i + 1).padStart(2, "0")}.${EXT[f.type]}`);
  const bytes = parsed.data.files.reduce((n, f) => n + f.size, 0);
  const { error } = await db.from("study_files").insert({ id, set_id: c.setId, user_id: c.user.id, title, kind: check.kind, paths, bytes });
  if (error) return NextResponse.json({ error: "Couldn't start the upload. Try again." }, { status: 500 });
  const urls = await Promise.all(paths.map((p) => db.storage.from(UPLOADS_BUCKET).createSignedUploadUrl(p)));
  if (urls.some((u) => u.error || !u.data)) {
    await db.from("study_files").delete().eq("id", id);
    return NextResponse.json({ error: "Couldn't start the upload. Try again." }, { status: 500 });
  }
  return NextResponse.json({ id, uploads: urls.map((u) => u.data!.signedUrl) }, { status: 201 });
}
