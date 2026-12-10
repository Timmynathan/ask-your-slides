import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { Suspense } from "react";
import { StartForm } from "@/components/study-sets/start-form";
import { requireUser } from "@/lib/auth/session";
import { studySetsOn } from "@/lib/study-sets/server";

export const metadata: Metadata = { title: "Get started · Ask Your Slides" };

// First run for accounts outside PAU (new version, 10 Dec 2026; flag study_sets): name, school and the course
// they're studying, which becomes their first study set. Accounts that already have a set go to their sets.
async function Loaded() {
  const { supabase, user } = await requireUser();
  if (!(await studySetsOn(user.id))) notFound();
  const [{ data: profile }, { count }] = await Promise.all([
    supabase.from("profiles").select("display_name, onboarded").eq("id", user.id).single(),
    supabase.from("study_sets").select("id", { count: "exact", head: true }),
  ]);
  if (profile?.onboarded && (count ?? 0) > 0) redirect("/dashboard");
  const fromGoogle = (user.user_metadata?.full_name as string | undefined) ?? (user.user_metadata?.name as string | undefined);
  return <StartForm initialName={profile?.display_name ?? fromGoogle?.split(/\s+/)[0] ?? ""} />;
}

export default function StartPage() {
  return (
    <Suspense fallback={<div className="min-h-dvh bg-page" />}>
      <Loaded />
    </Suspense>
  );
}
