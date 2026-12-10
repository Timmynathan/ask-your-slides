import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { BookOpen } from "lucide-react";
import { PageFrame } from "@/components/account/page-frame";
import { ContentSkeleton } from "@/components/nav/content-skeleton";
import { NewStudySet } from "@/components/study-sets/new-set";
import { requireUser } from "@/lib/auth/session";
import { planState } from "@/lib/plans/entitlement";
import { limitProblem } from "@/lib/study-sets/rules";
import { freePlanLine } from "@/lib/study-sets/plan-text";
import { studySetsOn, type StudySet } from "@/lib/study-sets/server";
import { adminClient } from "@/lib/supabase/admin";

export const metadata: Metadata = { title: "Study sets · Ask Your Slides" };

const day = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "Africa/Lagos" });

// The student's study sets (new version, 10 Dec 2026; flag study_sets, 404 without it).
async function Loaded() {
  const { supabase, user } = await requireUser();
  if (!(await studySetsOn(user.id))) notFound();
  const [{ data, error }, state] = await Promise.all([
    supabase.from("study_sets").select("id, title, school, created_at").order("created_at", { ascending: false }),
    planState(adminClient(), user.id, new Date()),
  ]);
  if (error) throw new Error(`Couldn't load your study sets: ${error.message}`);
  const sets = (data ?? []) as StudySet[];
  const blocked = limitProblem(state.plan, sets.length);
  return (
    <PageFrame title="Study sets">
      <p className="mt-1 text-[15px] text-muted">One set per course: add your slides and notes, then ask questions, make notes, flashcards and quizzes from them.</p>
      {state.plan === "free" && <p className="mt-2 text-[13.5px] text-muted">{freePlanLine()}</p>}
      <div className="mt-6">
        <NewStudySet blocked={blocked} startOpen={sets.length === 0} />
      </div>
      {sets.length > 0 && (
        <ul className="mt-6 grid gap-3 sm:grid-cols-2">
          {sets.map((s) => (
            <li key={s.id}>
              <Link href={`/sets/${s.id}`} className="flex h-full items-start gap-3 rounded-2xl bg-card p-4 ring-1 ring-line transition hover:ring-line-strong">
                <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-sunken text-ink/70">
                  <BookOpen size={19} absoluteStrokeWidth strokeWidth={1.5} aria-hidden />
                </span>
                <span className="min-w-0">
                  <span className="block truncate text-[15.5px] font-medium text-ink">{s.title}</span>
                  <span className="mt-0.5 block truncate text-[13.5px] text-muted">{[s.school, `Created ${day.format(new Date(s.created_at))}`].filter(Boolean).join(" · ")}</span>
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </PageFrame>
  );
}

export default function StudySetsPage() {
  return (
    <Suspense fallback={<ContentSkeleton />}>
      <Loaded />
    </Suspense>
  );
}
