import { NextResponse } from "next/server";
import { feedbackFormOn } from "@/lib/feedback/survey";
import { adminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";

// POST /api/survey/dismiss → { ok } : the X on the dashboard's feedback banner. Counts the close so the banner
// comes back once, 3 days later (lib/feedback/survey.ts surveyBannerDue). Nothing changes after a submission.
export async function POST() {
  if (!feedbackFormOn()) return NextResponse.json({ error: "Not found." }, { status: 404 });
  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) return NextResponse.json({ error: "Sign in first." }, { status: 401 });

  const db = adminClient();
  const now = new Date().toISOString();
  const { data: row } = await db.from("feedback_responses").select("dismiss_count, submitted_at").eq("user_id", auth.user.id).maybeSingle();
  const current = row as { dismiss_count: number; submitted_at: string | null } | null;
  if (current?.submitted_at) return NextResponse.json({ ok: true });
  const { error } = current
    ? await db.from("feedback_responses").update({ dismiss_count: current.dismiss_count + 1, dismissed_at: now }).eq("user_id", auth.user.id).is("submitted_at", null)
    : await db.from("feedback_responses").insert({ user_id: auth.user.id, dismiss_count: 1, dismissed_at: now });
  if (error && error.code !== "23505") return NextResponse.json({ error: "Couldn't save it." }, { status: 500 });
  return NextResponse.json({ ok: true });
}
