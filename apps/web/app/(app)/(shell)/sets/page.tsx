import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { ContentSkeleton } from "@/components/nav/content-skeleton";
import { SetsDashboard, type SetCard } from "@/components/study-sets/sets-dashboard";
import { requireUser } from "@/lib/auth/session";
import { isPartnerId } from "@/lib/partners";
import { planState } from "@/lib/plans/entitlement";
import { freePlanLine } from "@/lib/study-sets/plan-text";
import { limitProblem } from "@/lib/study-sets/rules";
import { studySetsOn } from "@/lib/study-sets/server";
import { adminClient } from "@/lib/supabase/admin";

export const metadata: Metadata = { title: "My study sets · Ask Your Slides" };

// The student's study sets (new version, 10 Dec 2026; flag study_sets, 404 without it), laid out like the
// live dashboard (components/study-sets/sets-dashboard.tsx). Accounts outside PAU land here.
async function Loaded() {
  const { supabase, user } = await requireUser();
  if (!(await studySetsOn(user.id))) notFound();
  const [{ data, error }, state, { data: me }] = await Promise.all([
    supabase.from("study_sets").select("id, title, school, created_at, study_files(count)").order("created_at", { ascending: false }),
    planState(adminClient(), user.id, new Date()),
    supabase.from("profiles").select("display_name, study_partner").eq("id", user.id).single(),
  ]);
  if (error) throw new Error(`Couldn't load your study sets: ${error.message}`);
  const sets: SetCard[] = ((data ?? []) as { id: string; title: string; school: string | null; created_at: string; study_files: { count: number }[] }[]).map((s) => ({
    id: s.id,
    title: s.title,
    school: s.school,
    files: s.study_files?.[0]?.count ?? 0,
    created: s.created_at,
  }));
  return (
    <SetsDashboard
      sets={sets}
      partner={isPartnerId(me?.study_partner) ? me.study_partner : "ada"}
      user={{ id: user.id, email: user.email ?? "", displayName: me?.display_name ?? null }}
      blocked={limitProblem(state.plan, sets.length)}
      planLine={state.plan === "free" ? freePlanLine() : null}
    />
  );
}

export default function StudySetsPage() {
  return (
    <Suspense fallback={<ContentSkeleton />}>
      <Loaded />
    </Suspense>
  );
}
