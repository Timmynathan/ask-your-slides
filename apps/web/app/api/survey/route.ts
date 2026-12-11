import { NextResponse } from "next/server";
import { feedbackFormOn, SurveyAnswers } from "@/lib/feedback/survey";
import { planState } from "@/lib/plans/entitlement";
import { adminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";

// POST /api/survey {answers} → { ok } : the feedback form at /feedback (lib/feedback/survey.ts), behind
// FEEDBACK_FORM=1. One submission per student: a second one gets 409. The student's programme, level and plan
// are copied in here, never taken from the form. "Was Finals worth it" is required only on Finals (checked
// against the server's plan, and dropped for everyone else).
export async function POST(request: Request) {
  if (!feedbackFormOn()) return NextResponse.json({ error: "Not found." }, { status: 404 });
  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  const parsed = SurveyAnswers.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Please answer the required questions." }, { status: 400 });

  const db = adminClient();
  const now = new Date();
  const [{ data: profile }, state, { data: existing }] = await Promise.all([
    db.from("profiles").select("programme, level").eq("id", auth.user.id).maybeSingle(),
    planState(db, auth.user.id, now),
    db.from("feedback_responses").select("submitted_at").eq("user_id", auth.user.id).maybeSingle(),
  ]);
  if ((existing as { submitted_at: string | null } | null)?.submitted_at) return NextResponse.json({ error: "You've already sent your feedback. Thank you!" }, { status: 409 });

  const a = parsed.data;
  const onFinals = state.plan === "finals";
  if (onFinals && !a.finalsWorth) return NextResponse.json({ error: "Please say whether Finals was worth the price." }, { status: 400 });
  const row = {
    programme: (profile as { programme: string | null } | null)?.programme ?? null,
    level: (profile as { level: number | null } | null)?.level ?? null,
    plan: state.plan,
    helped: a.helped,
    top_feature: a.topFeature,
    preferred_mode: a.preferredMode,
    would_upload: a.wouldUpload,
    finals_worth: onFinals ? a.finalsWorth : null,
    missing: a.missing || null,
    next_semester: a.nextSemester,
    contact: a.contact || null,
    submitted_at: now.toISOString(),
  };

  // The banner may already have made the row (closed once): fill it in, only if not yet submitted.
  if (existing) {
    const { data, error } = await db.from("feedback_responses").update(row).eq("user_id", auth.user.id).is("submitted_at", null).select("id");
    if (error) return NextResponse.json({ error: "Couldn't save it. Please try again." }, { status: 500 });
    if (!data?.length) return NextResponse.json({ error: "You've already sent your feedback. Thank you!" }, { status: 409 });
    return NextResponse.json({ ok: true });
  }
  const { error } = await db.from("feedback_responses").insert({ user_id: auth.user.id, ...row });
  if (error?.code === "23505") return NextResponse.json({ error: "You've already sent your feedback. Thank you!" }, { status: 409 });
  if (error) return NextResponse.json({ error: "Couldn't save it. Please try again." }, { status: 500 });
  return NextResponse.json({ ok: true }, { status: 201 });
}
