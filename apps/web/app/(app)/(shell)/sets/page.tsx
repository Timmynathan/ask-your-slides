import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { ContentSkeleton } from "@/components/nav/content-skeleton";
import { SetsHome } from "@/components/study-sets/home";
import { requireUser } from "@/lib/auth/session";
import { isPartnerId } from "@/lib/partners";
import { planState } from "@/lib/plans/entitlement";
import { homeDay, loadHome } from "@/lib/study-sets/home";
import { freePlanLine } from "@/lib/study-sets/plan-text";
import { limitProblem } from "@/lib/study-sets/rules";
import { studySetsOn } from "@/lib/study-sets/server";
import { adminClient } from "@/lib/supabase/admin";

export const metadata: Metadata = { title: "Home · Ask Your Slides" };

// The study sets home (new version, 10 Dec 2026; flag study_sets, 404 without it): accounts outside PAU land
// here (components/study-sets/home.tsx; owner's StudyFetch reference).
async function Loaded() {
  const { supabase, user } = await requireUser();
  if (!(await studySetsOn(user.id))) notFound();
  const db = adminClient();
  const [home, day, state, { data: me }] = await Promise.all([
    loadHome(supabase, db),
    homeDay(db, user.id),
    planState(db, user.id, new Date()),
    supabase.from("profiles").select("display_name, study_partner").eq("id", user.id).single(),
  ]);
  return (
    <SetsHome
      sets={home.sets}
      materials={home.materials}
      activities={home.activities}
      partner={isPartnerId(me?.study_partner) ? me.study_partner : "ada"}
      user={{ id: user.id, email: user.email ?? "", displayName: me?.display_name ?? null }}
      today={day.today}
      streak={day.streak}
      studiedToday={day.studiedToday}
      blocked={limitProblem(state.plan, home.sets.length)}
      planLine={state.plan === "free" ? freePlanLine() : null}
    />
  );
}

export default function StudySetsHomePage() {
  return (
    <Suspense fallback={<ContentSkeleton />}>
      <Loaded />
    </Suspense>
  );
}
