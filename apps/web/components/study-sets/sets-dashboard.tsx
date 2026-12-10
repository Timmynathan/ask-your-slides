"use client";

// The study sets page, laid out like the live dashboard (components/dashboard/dashboard.tsx; new version,
// 10 Dec 2026): the top bar, the study partner's greeting, "My study sets" with "New study set" on the right,
// and each set as a navy card, like a course.
import Link from "next/link";
import { useState } from "react";
import { LogoMark, Logo } from "@/components/brand/logo";
import { CourseIcon } from "@/components/dashboard/course-icon";
import { PartnerGreeting } from "@/components/dashboard/partner-greeting";
import { ShellMenuButton } from "@/components/nav/app-shell";
import { AccountMenu } from "@/components/ui/account-menu";
import { ThemeButton } from "@/components/ui/theme-button";
import type { PartnerId } from "@/lib/partners";
import { NewStudySet } from "./new-set";

export interface SetCard {
  id: string;
  title: string;
  school: string | null;
  files: number;
  created: string;
}

export function SetsDashboard({ sets, partner, user, blocked, planLine }: {
  sets: SetCard[];
  partner: PartnerId;
  user: { id: string; email: string; displayName: string | null };
  /** Why another set can't be made (the plan's limit), or null. */
  blocked: string | null;
  /** What the Free plan includes, or null on Finals. */
  planLine: string | null;
}) {
  const [adding, setAdding] = useState(sets.length === 0 && !blocked);
  return (
    <div>
      <header className="sticky top-0 z-20 flex h-16 items-center gap-1 bg-page/90 px-3 backdrop-blur sm:gap-4 sm:px-6">
        <ShellMenuButton className="-ml-1.5" />
        <Link href="/" className="mr-1 shrink-0 rounded-full sm:mr-4 md:hidden" aria-label="Ask Your Slides home">
          <span className="sm:hidden">
            <LogoMark size={26} />
          </span>
          <span className="hidden sm:inline">
            <Logo size={26} />
          </span>
        </Link>
        <div className="ml-auto flex items-center gap-1 sm:gap-3">
          <ThemeButton account={user.id} />
          <div className="md:hidden">
            <AccountMenu user={user} />
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-[1280px] px-4 pb-16 pt-4 sm:px-6 sm:pt-6">
        <PartnerGreeting partner={partner} name={user.displayName} lastStudied={null} />

        <div className="mb-6 flex flex-wrap items-end gap-3">
          <div>
            <h1 className="font-heading text-[24px] font-medium tracking-tight text-ink sm:text-[26px]">My study sets</h1>
            <p className="mt-1 text-sm text-muted">One set per course: your slides and notes, a tutor, notes, flashcards and quizzes.</p>
          </div>
          {!adding && (
            <button
              type="button"
              onClick={() => setAdding(true)}
              className="ml-auto inline-flex items-center gap-1.5 rounded-full bg-brand py-2.5 pl-3.5 pr-4 text-[15px] font-medium text-brand-ink shadow-sm transition hover:bg-navy-hover active:scale-95"
            >
              <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden>
                <path d="M8 3v10M3 8h10" />
              </svg>
              New study set
            </button>
          )}
        </div>

        {adding && (
          <div className="mb-6">
            <NewStudySet blocked={blocked} startOpen />
          </div>
        )}

        {sets.length > 0 && (
          <ul className="grid grid-cols-2 gap-3 xl:grid-cols-3" aria-label="Study sets">
            {sets.map((s) => (
              <li key={s.id} className="group relative flex min-h-[150px] flex-col rounded-[22px] bg-navy p-4 text-white transition hover:bg-navy-hover hover:shadow-lg has-[a:active]:scale-[0.985] sm:min-h-[170px] sm:p-5">
                <Link href={`/sets/${s.id}`} className="absolute inset-0 z-0 rounded-[22px] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand" aria-label={`Open ${s.title}`} />
                <CourseIcon title={s.title} size={26} className="mt-0.5" light />
                <div className="mt-auto">
                  <h2 className="line-clamp-2 text-[15px] leading-snug text-white sm:text-[17px]" title={s.title}>
                    {s.title}
                  </h2>
                  <p className="mt-1 truncate text-[12.5px] text-white/70 sm:text-[13px]">
                    {[s.school, `${s.files} file${s.files === 1 ? "" : "s"}`].filter(Boolean).join(" · ")}
                  </p>
                </div>
              </li>
            ))}
          </ul>
        )}
        {planLine && <p className="mt-6 text-[13.5px] text-muted">{planLine}</p>}
      </main>
    </div>
  );
}
