import { ContentSkeleton } from "@/components/nav/content-skeleton";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { PageFrame } from "@/components/account/page-frame";
import { SurveyForm } from "@/components/feedback/survey-form";
import { requireUser } from "@/lib/auth/session";
import { feedbackFormOn } from "@/lib/feedback/survey";
import { planState } from "@/lib/plans/entitlement";
import { adminClient } from "@/lib/supabase/admin";

export const metadata: Metadata = { title: "Feedback · Ask Your Slides" };

// The feedback form (owner, 11 Dec 2026), opened from the dashboard banner. Off (404) unless FEEDBACK_FORM=1.
// A student who already sent it sees the thank-you.
async function Loaded() {
  if (!feedbackFormOn()) notFound();
  const { user } = await requireUser();
  const db = adminClient();
  const [state, { data: row }] = await Promise.all([
    planState(db, user.id, new Date()),
    db.from("feedback_responses").select("submitted_at").eq("user_id", user.id).maybeSingle(),
  ]);
  return (
    <PageFrame title="Help us improve AskYourSlides">
      <p className="mt-2 text-[15px] leading-relaxed text-muted">
        It takes 1–2 minutes. Finish it and you could win a free Finals pass for next semester.
      </p>
      <SurveyForm onFinals={state.plan === "finals"} done={!!(row as { submitted_at: string | null } | null)?.submitted_at} />
    </PageFrame>
  );
}

export default function FeedbackPage() {
  return (
    <Suspense fallback={<ContentSkeleton />}>
      <Loaded />
    </Suspense>
  );
}
