import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { ContentSkeleton } from "@/components/nav/content-skeleton";
import { AllCourses } from "@/components/study-sets/all-courses";
import { requireUser } from "@/lib/auth/session";
import { planState } from "@/lib/plans/entitlement";
import { loadHome } from "@/lib/study-sets/home";
import { freePlanLine } from "@/lib/study-sets/plan-text";
import { limitProblem } from "@/lib/study-sets/rules";
import { studySetsOn } from "@/lib/study-sets/server";
import { adminClient } from "@/lib/supabase/admin";

export const metadata: Metadata = { title: "My courses · Ask Your Slides" };

// My courses (new version, 10 Dec 2026; owner: the rail's folder, as on StudyFetch): every course the student
// made, most recently studied first, and New course. Flag study_sets, 404 without it.
async function Loaded() {
  const { supabase, user } = await requireUser();
  if (!(await studySetsOn(user.id))) notFound();
  const db = adminClient();
  const [home, state] = await Promise.all([loadHome(supabase, db), planState(db, user.id, new Date())]);
  return <AllCourses courses={home.sets} blocked={limitProblem(state.plan, home.sets.length)} planLine={state.plan === "free" ? freePlanLine() : null} />;
}

export default function MyCoursesPage() {
  return (
    <Suspense fallback={<ContentSkeleton />}>
      <Loaded />
    </Suspense>
  );
}
