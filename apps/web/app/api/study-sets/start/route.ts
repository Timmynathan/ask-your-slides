import { NextResponse } from "next/server";
import { z } from "zod";
import { PARTNER_IDS, type PartnerId } from "@/lib/partners";
import { exampleCourses } from "@/lib/study-sets/examples";
import { cleanText } from "@/lib/study-sets/rules";
import { studySetsOn } from "@/lib/study-sets/server";
import { adminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";

// POST /api/study-sets/start {display_name?, school?, programme, level, study_partner} (new version, 10 Dec 2026;
// flag study_sets): the first-run screen. Saves the profile and makes three example course folders (greyed out on
// the dashboard until renamed). Once only: an account that already has courses just gets the profile saved.
const Body = z
  .object({
    display_name: z.string().max(120).nullable().optional(),
    school: z.string().max(240).nullable().optional(),
    programme: z.string().max(240),
    level: z.number().int().min(100).max(900),
    study_partner: z.enum(PARTNER_IDS as [PartnerId, ...PartnerId[]]),
  })
  .strict();

export async function POST(request: Request) {
  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  if (!(await studySetsOn(auth.user.id))) return NextResponse.json({ error: "Not found." }, { status: 404 });
  const parsed = Body.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Tell us what you study and your level." }, { status: 400 });
  const programme = cleanText(parsed.data.programme);
  const school = cleanText(parsed.data.school)?.slice(0, 120) ?? null;
  const name = cleanText(parsed.data.display_name)?.slice(0, 60) ?? null;
  if (!programme || programme.length > 120) return NextResponse.json({ error: "Tell us what you study." }, { status: 400 });

  const db = adminClient();
  const profile: Record<string, unknown> = { onboarded: true, study_partner: parsed.data.study_partner, study_programme: programme, study_level: parsed.data.level };
  if (name) profile.display_name = name;
  const { error: profileError } = await db.from("profiles").update(profile).eq("id", auth.user.id);
  if (profileError) return NextResponse.json({ error: "Couldn't save. Try again." }, { status: 500 });

  const { count } = await db.from("study_sets").select("id", { count: "exact", head: true }).eq("user_id", auth.user.id);
  if (!count) {
    const titles = await exampleCourses(programme, parsed.data.level, school);
    await db.from("study_sets").insert(titles.map((title) => ({ user_id: auth.user!.id, title, school, placeholder: true })));
  }
  return NextResponse.json({ ok: true });
}
