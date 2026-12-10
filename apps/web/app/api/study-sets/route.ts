import { NextResponse } from "next/server";
import { z } from "zod";
import { planState } from "@/lib/plans/entitlement";
import { PARTNER_IDS, type PartnerId } from "@/lib/partners";
import { cleanText, limitProblem, SCHOOL_MAX, TITLE_MAX } from "@/lib/study-sets/rules";
import { studySetsOn } from "@/lib/study-sets/server";
import { adminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";

// POST /api/study-sets {title, school?, display_name?} → {id}. New version (10 Dec 2026), flag study_sets:
// without it this route doesn't exist (404). The plan's limit is checked here (Free: 1 set), so creating
// runs with the service role; reads, renames and deletes run as the student (RLS).
// display_name comes from the first-run screen (/start), which also marks the account onboarded.
const Body = z
  .object({
    title: z.string().max(TITLE_MAX * 2),
    school: z.string().max(SCHOOL_MAX * 2).nullable().optional(),
    display_name: z.string().max(120).nullable().optional(),
    // The study partner picked on the first-run screen (/start).
    study_partner: z.enum(PARTNER_IDS as [PartnerId, ...PartnerId[]]).optional(),
  })
  .strict();

export async function POST(request: Request) {
  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  if (!(await studySetsOn(auth.user.id))) return NextResponse.json({ error: "Not found." }, { status: 404 });

  const parsed = Body.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Give your study set a name." }, { status: 400 });
  const title = cleanText(parsed.data.title);
  const school = cleanText(parsed.data.school);
  const name = cleanText(parsed.data.display_name);
  if (!title) return NextResponse.json({ error: "Give your study set a name." }, { status: 400 });
  if (title.length > TITLE_MAX) return NextResponse.json({ error: `Keep the name under ${TITLE_MAX} characters.` }, { status: 400 });
  if (school && school.length > SCHOOL_MAX) return NextResponse.json({ error: `Keep the school under ${SCHOOL_MAX} characters.` }, { status: 400 });
  if (name && name.length > 60) return NextResponse.json({ error: "Keep your name under 60 characters." }, { status: 400 });

  const db = adminClient();
  const [{ count, error: countError }, state] = await Promise.all([
    db.from("study_sets").select("id", { count: "exact", head: true }).eq("user_id", auth.user.id),
    planState(db, auth.user.id, new Date()),
  ]);
  if (countError) return NextResponse.json({ error: "Couldn't save. Try again." }, { status: 500 });
  const problem = limitProblem(state.plan, count ?? 0);
  if (problem) return NextResponse.json({ error: problem, limit: true }, { status: 403 });

  const { data: set, error } = await db.from("study_sets").insert({ user_id: auth.user.id, title, school }).select("id").single();
  if (error || !set) return NextResponse.json({ error: "Couldn't save. Try again." }, { status: 500 });

  // First run: the account is set up once it has a set (and the name, when given).
  const profile: Record<string, unknown> = { onboarded: true };
  if (name) profile.display_name = name;
  if (parsed.data.study_partner) profile.study_partner = parsed.data.study_partner;
  await db.from("profiles").update(profile).eq("id", auth.user.id);

  return NextResponse.json({ id: set.id });
}
