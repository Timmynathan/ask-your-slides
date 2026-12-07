import { NextResponse } from "next/server";
import { z } from "zod";
import { MAX_UPLOAD_MB } from "@/lib/plans/config";
import { SHARE_MAX_PAGES, SHARES_A_DAY } from "@/lib/past/share";
import { adminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { myCourses } from "@/lib/study/my-courses";
import { lagosDayStart } from "@/lib/agent/tools";

// Share a past paper, step 1 (owner, 7 Dec 2026; lib/past/share.ts): checks the course is the student's and today's
// allowance, then returns one signed upload URL per file (photos, or one PDF). The browser uploads straight to
// private storage, then calls POST /api/past/share/<id> to read and check it.
const EXT: Record<string, string> = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "application/pdf": "pdf" };
const Body = z.object({
  course_id: z.string().uuid(),
  files: z.array(z.object({ type: z.string(), size: z.number().int().positive() })).min(1, "Add the paper's photos or a PDF."),
});

export async function POST(request: Request) {
  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  const parsed = Body.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Bad request." }, { status: 400 });
  const { course_id: courseId, files } = parsed.data;
  const pdfs = files.filter((f) => f.type === "application/pdf");
  if (pdfs.length > 1 || (pdfs.length === 1 && files.length > 1)) return NextResponse.json({ error: "Share one PDF on its own, or photos together." }, { status: 400 });
  if (files.some((f) => !EXT[f.type])) return NextResponse.json({ error: "Share photos (JPEG or PNG) or a PDF." }, { status: 400 });
  if (files.length > SHARE_MAX_PAGES) return NextResponse.json({ error: `Up to ${SHARE_MAX_PAGES} pages.` }, { status: 400 });
  if (files.some((f) => f.size > MAX_UPLOAD_MB * 1024 * 1024)) return NextResponse.json({ error: `Each file can be up to ${MAX_UPLOAD_MB} MB.` }, { status: 400 });
  const { data: profile } = await supabase.from("profiles").select("level").eq("id", auth.user.id).single();
  if (!(await myCourses(supabase, profile?.level ?? null)).some((c) => c.id === courseId)) return NextResponse.json({ error: "Pick one of your courses." }, { status: 400 });
  const db = adminClient();
  const { count } = await db.from("past_papers").select("id", { count: "exact", head: true }).eq("uploaded_by", auth.user.id).gte("created_at", lagosDayStart());
  if ((count ?? 0) >= SHARES_A_DAY) return NextResponse.json({ error: `You can share up to ${SHARES_A_DAY} papers a day. Thank you! Try again tomorrow.` }, { status: 429 });
  const id = crypto.randomUUID();
  const paths = files.map((f, i) => `${auth.user!.id}/share-${id}/${String(i + 1).padStart(2, "0")}.${EXT[f.type]}`);
  const urls = await Promise.all(paths.map((p) => db.storage.from("uploads").createSignedUploadUrl(p)));
  if (urls.some((u) => u.error || !u.data)) return NextResponse.json({ error: "Couldn't start the upload. Try again." }, { status: 500 });
  return NextResponse.json({ id, uploads: urls.map((u) => u.data!.signedUrl) }, { status: 201 });
}
