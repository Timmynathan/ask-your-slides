"use client";

// The dashboard of an account outside PAU (new version, 10 Dec 2026; owner chose "the live dashboard's shape,
// for everyone"): the study partner's greeting, a one-line question box (ask about a course at once), My courses
// as cards like the live course cards (each opens the course's topics), "Add your first course" when there are
// none, and a small Continue row of recent chats and study tools.
import { ArrowUp, CalendarDays, ChevronDown, FileText, Flame, Layers, ListChecks, MessageCircle, Plus } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { CourseIcon } from "@/components/dashboard/course-icon";
import { PartnerGreeting } from "@/components/dashboard/partner-greeting";
import { ShellMenuButton } from "@/components/nav/app-shell";
import { PartnerSwitch } from "@/components/study/partner-switch";
import { AccountMenu } from "@/components/ui/account-menu";
import { ThemeButton } from "@/components/ui/theme-button";
import { UpgradeButton } from "@/components/plans/upgrade-dialog";
import type { PartnerId } from "@/lib/partners";
import type { HomeActivity, HomeSet } from "@/lib/study-sets/home";
import { NewStudySet } from "./new-set";

const PROMPTS = ["Explain the hardest idea in my notes", "Quiz me on this course", "What should I revise first?", "Summarise my latest lecture"];

export function SetsHome({ sets, activities, partner: initialPartner, user, today, streak, blocked, onPaidPlan }: {
  sets: HomeSet[];
  activities: HomeActivity[];
  partner: PartnerId;
  user: { id: string; email: string; displayName: string | null };
  /** "Thu, Dec 10", in Lagos time (from the server, so both render the same). */
  today: string;
  streak: number;
  blocked: string | null;
  /** On Finals (no Upgrade button). */
  onPaidPlan: boolean;
}) {
  const router = useRouter();
  const [partner, setPartner] = useState(initialPartner);
  const [pickingPartner, setPickingPartner] = useState(false);
  const [setId, setSetId] = useState<string | null>(sets[0]?.id ?? null);
  const [picking, setPicking] = useState(false);
  const [adding, setAdding] = useState(false);
  const [text, setText] = useState("");
  const [hint, setHint] = useState(0);
  const pickRef = useRef<HTMLDivElement>(null);
  const current = sets.find((s) => s.id === setId) ?? null;
  const latest = activities[0] ? sets.find((s) => s.id === activities[0].setId) ?? null : null;

  // The box's suggestion changes every few seconds, like a nudge.
  useEffect(() => {
    const t = setInterval(() => setHint((h) => (h + 1) % PROMPTS.length), 4000);
    return () => clearInterval(t);
  }, []);
  useEffect(() => {
    if (!picking) return;
    const close = (e: PointerEvent) => !pickRef.current?.contains(e.target as Node) && setPicking(false);
    window.addEventListener("pointerdown", close);
    return () => window.removeEventListener("pointerdown", close);
  }, [picking]);

  const ask = () => {
    const q = text.trim();
    if (!q || !current) return;
    router.push(`/sets/${current.id}?ask=${encodeURIComponent(q)}`);
  };

  return (
    <div className="min-h-dvh bg-page">
      <header className="sticky top-0 z-20 flex h-16 items-center gap-2 bg-page/90 px-3 backdrop-blur sm:px-6">
        <ShellMenuButton className="-ml-1.5" />
        <span className="flex items-center gap-2.5 rounded-2xl bg-sunken px-3 py-1.5">
          <CalendarDays size={17} absoluteStrokeWidth strokeWidth={1.5} className="text-ink/70" aria-hidden />
          <span className="text-[13.5px] text-ink">{today}</span>
        </span>
        <div className="ml-auto flex items-center gap-1 sm:gap-2">
          <span className="inline-flex h-10 items-center gap-1.5 rounded-full bg-sunken px-3 text-[14px] font-semibold text-ink" title={streak > 0 ? `${streak} day streak` : "Ask a question today to start a streak"}>
            <Flame size={16} absoluteStrokeWidth strokeWidth={1.7} className={streak > 0 ? "text-orange-500" : ""} aria-hidden /> {streak}
            <span className="hidden sm:inline"> {streak === 1 ? "day" : "days"}</span>
          </span>
          {/* Upgrade, as on the live dashboard (owner, 10 Dec 2026): Free students only. */}
          {!onPaidPlan && (
            <UpgradeButton className="inline-flex h-10 items-center gap-1.5 rounded-full bg-aqua px-3 text-[14px] font-semibold text-brand shadow-sm ring-1 ring-aqua-ring transition hover:bg-aqua-hover active:scale-95 dark:text-white sm:px-3.5">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                <path d="M13 3 5 13.5h6L10 21l8-10.5h-6L13 3Z" />
              </svg>
              Upgrade
            </UpgradeButton>
          )}
          <ThemeButton account={user.id} />
          <PartnerSwitch partner={partner} onChanged={setPartner} open={pickingPartner} onOpenChange={setPickingPartner} account={user.id} />
          <div className="md:hidden">
            <AccountMenu user={user} />
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-[1280px] px-4 pb-16 pt-4 sm:px-6 sm:pt-6">
        <PartnerGreeting
          partner={partner}
          name={user.displayName}
          lastStudied={latest ? { course: latest.title, courseHref: `/sets/${latest.id}`, chatHref: activities[0].href } : null}
        />

        {/* Ask at once: one line, about the course picked on its left. */}
        {sets.length > 0 && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              ask();
            }}
            className="mb-8 flex items-center gap-2 rounded-[28px] bg-sunken/70 p-2 transition focus-within:bg-sunken focus-within:ring-2 focus-within:ring-pau-200"
          >
            <div ref={pickRef} className="relative shrink-0">
              <button type="button" onClick={() => setPicking((p) => !p)} aria-expanded={picking} aria-label="Course to ask about" className="flex h-10 max-w-[14rem] items-center gap-2 rounded-full bg-card px-3.5 text-[14px] font-medium text-ink shadow-sm ring-1 ring-line">
                <span className="truncate">{current?.title}</span>
                <ChevronDown size={15} className="shrink-0 text-muted" aria-hidden />
              </button>
              {picking && (
                <ul className="absolute left-0 top-full z-30 mt-1 max-h-72 w-64 overflow-y-auto rounded-2xl bg-card p-1.5 shadow-xl ring-1 ring-line">
                  {sets.map((s) => (
                    <li key={s.id}>
                      <button
                        type="button"
                        onClick={() => {
                          setSetId(s.id);
                          setPicking(false);
                        }}
                        className={`w-full truncate rounded-xl px-3 py-2 text-left text-[14px] ${s.id === setId ? "bg-sunken font-medium" : "hover:bg-sunken"}`}
                      >
                        {s.title}
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
            <input
              value={text}
              onChange={(e) => setText(e.target.value)}
              maxLength={4000}
              placeholder={PROMPTS[hint]}
              aria-label="Your question"
              className="min-w-0 flex-1 bg-transparent px-1 text-[15px] text-ink outline-none placeholder:text-muted"
            />
            <button type="submit" disabled={!text.trim()} aria-label="Ask" className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-brand text-brand-ink transition active:scale-90 disabled:opacity-40">
              <ArrowUp size={18} absoluteStrokeWidth strokeWidth={1.75} aria-hidden />
            </button>
          </form>
        )}

        {/* My courses: like the live dashboard's course cards. */}
        <div className="mb-6 flex flex-wrap items-end gap-3">
          <div>
            <h1 className="font-heading text-[24px] font-medium tracking-tight text-ink sm:text-[26px]">My courses</h1>
            <p className="mt-1 text-sm text-muted">
              {sets.length ? `${sets.length} ${sets.length === 1 ? "course" : "courses"} · your slides and notes, sorted into topics` : "Add a course and its slides or notes to start"}
            </p>
          </div>
          {sets.length > 0 && !adding && (
            <button
              type="button"
              onClick={() => setAdding(true)}
              className="ml-auto inline-flex items-center gap-1.5 rounded-full bg-brand py-2.5 pl-3.5 pr-4 text-[15px] font-medium text-brand-ink shadow-sm transition hover:bg-navy-hover active:scale-95"
            >
              <Plus size={16} absoluteStrokeWidth strokeWidth={1.8} aria-hidden /> Add a course
            </button>
          )}
        </div>

        {(adding || sets.length === 0) && (
          <div className="mb-6">
            {sets.length === 0 && !adding ? (
              <button
                type="button"
                onClick={() => setAdding(true)}
                className="flex w-full flex-col items-center rounded-[22px] border-2 border-dashed border-line-strong bg-card px-6 py-12 text-center transition hover:border-brand"
              >
                <span className="grid h-14 w-14 place-items-center rounded-2xl bg-sunken text-ink">
                  <Plus size={26} aria-hidden />
                </span>
                <span className="mt-4 font-heading text-[22px] text-ink">Add your first course</span>
                <span className="mt-1 max-w-sm text-[14.5px] text-muted">Name it, then upload its slides or notes. They&apos;re sorted into topics, and you can start asking right away.</span>
              </button>
            ) : (
              <NewStudySet blocked={blocked} startOpen />
            )}
          </div>
        )}

        {sets.length > 0 && (
          <ul className="grid grid-cols-2 gap-3 xl:grid-cols-3" aria-label="Courses">
            {sets.map((s) => (
              <li key={s.id} className="group relative flex min-h-[150px] flex-col rounded-[22px] bg-navy p-4 text-white transition hover:bg-navy-hover hover:shadow-lg has-[a:active]:scale-[0.985] sm:min-h-[170px] sm:p-5">
                <Link href={`/sets/${s.id}`} className="absolute inset-0 z-0 rounded-[22px] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand" aria-label={`Open ${s.title}`} />
                <CourseIcon title={s.title} size={26} className="mt-0.5" light />
                <div className="mt-auto">
                  <h2 className="line-clamp-2 text-[15px] leading-snug text-white sm:text-[17px]" title={s.title}>
                    {s.title}
                  </h2>
                  <p className="mt-1 truncate text-[12.5px] text-white/70 sm:text-[13px]">
                    {s.topics} {s.topics === 1 ? "topic" : "topics"} · {s.files} {s.files === 1 ? "material" : "materials"} · {s.when}
                  </p>
                </div>
              </li>
            ))}
          </ul>
        )}

        {/* Continue where you left off: a few recent chats and study tools. */}
        {activities.length > 0 && (
          <section className="mt-12">
            <h2 className="font-heading text-[20px] text-ink">Continue where you left off</h2>
            <ul className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
              {activities.slice(0, 4).map((a) => {
                const Icon = a.kind === "notes" ? FileText : a.kind === "flashcards" ? Layers : a.kind === "quiz" ? ListChecks : MessageCircle;
                const course = sets.find((s) => s.id === a.setId)?.title ?? "";
                return (
                  <li key={a.key}>
                    <Link href={a.href} className="flex items-center gap-3 rounded-2xl bg-card p-3 ring-1 ring-line transition hover:ring-line-strong">
                      <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-sunken text-ink/75">
                        <Icon size={18} absoluteStrokeWidth strokeWidth={1.5} aria-hidden />
                      </span>
                      <span className="min-w-0">
                        <span className="block truncate text-[14px] text-ink">{a.title}</span>
                        <span className="block truncate text-[12.5px] text-muted">{course}</span>
                      </span>
                    </Link>
                  </li>
                );
              })}
            </ul>
          </section>
        )}

      </main>
    </div>
  );
}
