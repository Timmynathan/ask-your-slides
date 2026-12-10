"use client";

// The dashboard of an account outside PAU (new version, 10 Dec 2026; owner chose "both"): the study partner with
// "How can I help you learn?" and a question box tied to a course (its tab picks the course), Quick actions for
// that course, then My courses as cards like the live course cards (courses named at sign-up are there from the
// first second; one with no slides yet says "Add slides"), and a small Continue row.
import { ArrowUp, CalendarDays, ChevronDown, FilePlus2, FileText, Flame, Layers, ListChecks, MessageCircle, Pencil, Plus, type LucideIcon } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { CourseIcon } from "@/components/dashboard/course-icon";
import { Mascot } from "@/components/mascot/mascot";
import { ShellMenuButton } from "@/components/nav/app-shell";
import { UpgradeButton } from "@/components/plans/upgrade-dialog";
import { PartnerSwitch } from "@/components/study/partner-switch";
import { AccountMenu } from "@/components/ui/account-menu";
import { ThemeButton } from "@/components/ui/theme-button";
import type { PartnerId } from "@/lib/partners";
import type { HomeActivity, HomeSet } from "@/lib/study-sets/home";
import { COVERS } from "./course-menu";
import { NewStudySet } from "./new-set";

const TINTS = ["bg-[#e7f0ff]", "bg-[#e8f6ec]", "bg-[#fdeee2]", "bg-[#f1eaff]", "bg-[#fff4cf]", "bg-[#e3f5f6]"];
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
  // The course the box and Quick actions are about: the most recently studied one with slides, else the first.
  const [setId, setSetId] = useState<string | null>((sets.find((s) => s.files > 0) ?? sets.find((s) => !s.placeholder) ?? sets[0])?.id ?? null);
  // An example course being renamed to a real one (then its upload window opens).
  const [renaming, setRenaming] = useState<HomeSet | null>(null);
  const [picking, setPicking] = useState(false);
  const [adding, setAdding] = useState(false);
  const [text, setText] = useState("");
  const [hint, setHint] = useState(0);
  const pickRef = useRef<HTMLDivElement>(null);
  const current = sets.find((s) => s.id === setId) ?? null;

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

  // A course with no slides yet goes to its upload window first.
  const open = (query: string) =>
    !current ? setAdding(true) : current.placeholder ? setRenaming(current) : router.push(`/sets/${current.id}${current.files > 0 ? query : "?add=1"}`);
  const ask = () => {
    const q = text.trim();
    if (q) open(`?ask=${encodeURIComponent(q)}`);
  };
  const tiles: { label: [string, string]; icon: LucideIcon; tint: string; onClick(): void }[] = [
    { label: ["Ask your", "tutor"], icon: MessageCircle, tint: TINTS[0], onClick: () => open("?view=chat") },
    { label: ["Make", "notes"], icon: FileText, tint: TINTS[1], onClick: () => open("?view=notes") },
    { label: ["Create", "flashcards"], icon: Layers, tint: TINTS[2], onClick: () => open("?view=flashcards") },
    { label: ["Take", "a quiz"], icon: ListChecks, tint: TINTS[3], onClick: () => open("?view=quiz") },
    { label: ["Add", "slides"], icon: FilePlus2, tint: TINTS[4], onClick: () => (!current ? setAdding(true) : current.placeholder ? setRenaming(current) : router.push(`/sets/${current.id}?add=1`)) },
    { label: ["Add a", "course"], icon: Plus, tint: TINTS[5], onClick: () => setAdding(true) },
  ];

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

      <main className="mx-auto max-w-[1120px] px-4 pb-20 sm:px-6">
        {/* The partner and the question. */}
        <section className="flex flex-col items-center pt-8 sm:pt-14">
          <div className="flex items-center gap-3 sm:gap-4">
            <Mascot partner={partner} size={56} mood="happy" />
            <h1 className="font-heading text-[30px] font-normal tracking-tight text-ink sm:text-[44px]">How can I help you learn?</h1>
          </div>

          <div className="mt-8 w-full max-w-[740px]">
            <div ref={pickRef} className="relative w-fit">
              <button
                type="button"
                onClick={() => (sets.length ? setPicking((p) => !p) : setAdding(true))}
                aria-expanded={picking}
                className="flex items-center gap-2 rounded-t-2xl bg-sunken px-4 pb-2.5 pt-2.5 text-[14.5px] font-medium text-ink"
              >
                <span className={`h-4 w-3 rounded-[3px] ${COVERS[(current?.cover ?? 0) % COVERS.length]}`} aria-hidden />
                {current ? current.title : "Add a course"}
                {sets.length > 0 && <ChevronDown size={15} className="text-muted" aria-hidden />}
              </button>
              {picking && (
                <ul className="absolute left-0 top-full z-30 mt-1 max-h-72 w-72 overflow-y-auto rounded-2xl bg-card p-1.5 shadow-xl ring-1 ring-line">
                  {sets.map((s) => (
                    <li key={s.id}>
                      <button
                        type="button"
                        onClick={() => {
                          setSetId(s.id);
                          setPicking(false);
                        }}
                        className={`flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-[14px] ${s.id === setId ? "bg-sunken font-medium" : "hover:bg-sunken"}`}
                      >
                        <span className={`h-4 w-3 shrink-0 rounded-[3px] ${COVERS[s.cover % COVERS.length]}`} aria-hidden />
                        <span className="truncate">{s.title}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                ask();
              }}
              className="rounded-[22px] rounded-tl-none bg-sunken p-2"
            >
              <div className="rounded-[18px] bg-card p-3 shadow-sm ring-1 ring-line">
                <textarea
                  value={text}
                  onChange={(e) => setText(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                      e.preventDefault();
                      ask();
                    }
                  }}
                  rows={2}
                  maxLength={4000}
                  placeholder={!current ? "Add a course, then ask anything about its slides" : current.placeholder ? "Rename an example course below to yours, add its slides, then ask anything" : current.files > 0 ? PROMPTS[hint] : `Add slides to ${current.title} first, then ask anything`}
                  aria-label="Your question"
                  className="w-full resize-none bg-transparent px-1 text-[15.5px] text-ink outline-none [field-sizing:content] placeholder:text-muted"
                />
                <div className="mt-1 flex items-center gap-2">
                  <button type="button" onClick={tiles[4].onClick} aria-label="Add slides" title="Add slides to this course" className="grid h-9 w-9 place-items-center rounded-full text-ink/70 transition hover:bg-sunken hover:text-ink">
                    <Plus size={19} absoluteStrokeWidth strokeWidth={1.5} aria-hidden />
                  </button>
                  <span className="truncate text-[12.5px] text-muted">{current && !current.placeholder ? `Answers come from your slides in ${current.title}` : ""}</span>
                  <button type="submit" disabled={!text.trim()} aria-label="Ask" className="ml-auto grid h-9 w-9 place-items-center rounded-full bg-brand text-brand-ink transition active:scale-90 disabled:opacity-40">
                    <ArrowUp size={18} absoluteStrokeWidth strokeWidth={1.75} aria-hidden />
                  </button>
                </div>
              </div>
            </form>
          </div>

          <h2 className="mt-10 w-full font-heading text-[24px] text-ink">Quick actions</h2>
          <ul className="mt-3 grid w-full grid-cols-2 gap-3 sm:grid-cols-3">
            {tiles.map((t) => (
              <li key={t.label.join(" ")}>
                <button type="button" onClick={t.onClick} className="flex w-full items-center gap-3 rounded-2xl bg-card p-2.5 text-left ring-1 ring-line transition hover:ring-line-strong active:scale-[0.98]">
                  <span className={`grid h-12 w-12 shrink-0 place-items-center rounded-xl text-ink/80 dark:bg-white/10 ${t.tint}`}>
                    <t.icon size={21} absoluteStrokeWidth strokeWidth={1.5} aria-hidden />
                  </span>
                  <span className="text-[14px] leading-tight text-ink">
                    {t.label[0]}
                    <br />
                    {t.label[1]}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </section>

        {/* My courses: like the live dashboard's course cards. */}
        <section className="mt-14">
          <div className="mb-5 flex flex-wrap items-end gap-3">
            <div>
              <h2 className="font-heading text-[24px] font-medium tracking-tight text-ink sm:text-[26px]">My courses</h2>
              <p className="mt-1 text-sm text-muted">Each course holds its slides and notes, sorted into topics.</p>
            </div>
            {!adding && (
              <button
                type="button"
                onClick={() => setAdding(true)}
                className="ml-auto inline-flex items-center gap-1.5 rounded-full bg-brand py-2.5 pl-3.5 pr-4 text-[15px] font-medium text-brand-ink shadow-sm transition hover:bg-navy-hover active:scale-95"
              >
                <Plus size={16} absoluteStrokeWidth strokeWidth={1.8} aria-hidden /> Add a course
              </button>
            )}
          </div>
          {adding && (
            <div className="mb-5">
              <NewStudySet blocked={blocked} startOpen />
            </div>
          )}
          <ul className="grid grid-cols-2 gap-3 xl:grid-cols-3" aria-label="Courses">
            {sets.map((s) =>
              s.placeholder ? (
                // An example course from sign-up: greyed out, with a pencil to make it the student's real course.
                <li key={s.id}>
                  <button
                    type="button"
                    onClick={() => setRenaming(s)}
                    aria-label={`Example course ${s.title}: rename it to one of your courses`}
                    className="group flex h-full min-h-[150px] w-full flex-col rounded-[22px] border-2 border-dashed border-line-strong bg-sunken/60 p-4 text-left transition hover:border-brand sm:min-h-[170px] sm:p-5"
                  >
                    <span className="flex items-start justify-between">
                      <CourseIcon title={s.title} size={26} className="mt-0.5 opacity-40" />
                      <span className="grid h-9 w-9 place-items-center rounded-full bg-card text-ink shadow-sm ring-1 ring-line transition group-hover:bg-brand group-hover:text-brand-ink">
                        <Pencil size={15} aria-hidden />
                      </span>
                    </span>
                    <span className="mt-auto">
                      <span className="line-clamp-2 text-[15px] leading-snug text-ink/45 sm:text-[17px]">{s.title}</span>
                      <span className="mt-1 block text-[12.5px] text-muted sm:text-[13px]">Example · tap to rename to your course</span>
                    </span>
                  </button>
                </li>
              ) : (
              <li key={s.id} className="group relative flex min-h-[150px] flex-col rounded-[22px] bg-navy p-4 text-white transition hover:bg-navy-hover hover:shadow-lg has-[a:active]:scale-[0.985] sm:min-h-[170px] sm:p-5">
                <Link href={s.files > 0 ? `/sets/${s.id}` : `/sets/${s.id}?add=1`} className="absolute inset-0 z-0 rounded-[22px] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand" aria-label={s.files > 0 ? `Open ${s.title}` : `Add slides to ${s.title}`} />
                <CourseIcon title={s.title} size={26} className="mt-0.5" light />
                <div className="mt-auto">
                  <h3 className="line-clamp-2 text-[15px] leading-snug text-white sm:text-[17px]" title={s.title}>
                    {s.title}
                  </h3>
                  {s.files > 0 ? (
                    <p className="mt-1 truncate text-[12.5px] text-white/70 sm:text-[13px]">
                      {s.topics} {s.topics === 1 ? "topic" : "topics"} · {s.files} {s.files === 1 ? "material" : "materials"} · {s.when}
                    </p>
                  ) : (
                    <p className="mt-2 inline-flex items-center gap-1.5 rounded-full bg-white/15 px-2.5 py-1 text-[12.5px] font-medium text-white">
                      <Plus size={13} aria-hidden /> Add slides
                    </p>
                  )}
                </div>
              </li>
              ),
            )}
            {sets.length === 0 && (
              <li>
                <button type="button" onClick={() => setAdding(true)} className="flex min-h-[150px] w-full flex-col items-center justify-center rounded-[22px] border-2 border-dashed border-line-strong bg-card p-4 text-center transition hover:border-brand sm:min-h-[170px]">
                  <Plus size={22} aria-hidden />
                  <span className="mt-2 text-[15px] font-medium text-ink">Add a course</span>
                </button>
              </li>
            )}
          </ul>
        </section>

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
      {renaming && <RenameExample course={renaming} onClose={() => setRenaming(null)} onDone={(id) => router.push(`/sets/${id}?add=1`)} />}
    </div>
  );
}

/** Rename an example course to a real one; then its upload window opens. */
function RenameExample({ course, onClose, onDone }: { course: HomeSet; onClose(): void; onDone(id: string): void }) {
  const [title, setTitle] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!title.trim()) return;
    setBusy(true);
    const r = await fetch(`/api/study-sets/${course.id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ title }) }).catch(() => null);
    if (!r?.ok) {
      setBusy(false);
      return setError((await r?.json().catch(() => null))?.error ?? "Couldn't save. Try again.");
    }
    onDone(course.id);
  }
  return (
    <div className="fixed inset-0 z-[70] flex items-start justify-center bg-black/40 px-3 pt-24" onClick={onClose}>
      <form role="dialog" aria-modal="true" aria-label="Name your course" onSubmit={save} onClick={(e) => e.stopPropagation()} className="pop-in w-full max-w-md rounded-[24px] bg-page p-6 shadow-2xl ring-1 ring-line">
        <h2 className="font-heading text-[22px] text-ink">Which course is this?</h2>
        <p className="mt-1 text-[14px] text-muted">
          Replace the example <span className="text-ink">{course.title}</span> with one of your courses. Then add its slides.
        </p>
        <input
          autoFocus
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          maxLength={120}
          placeholder="e.g. CSC 401: Compiler Construction"
          aria-label="Course name"
          className="mt-4 w-full rounded-2xl border border-line-strong bg-card px-4 py-3 text-[15px] text-ink outline-none focus:border-brand focus:ring-4 focus:ring-pau-200"
        />
        {error && (
          <p className="mt-2 text-[13.5px] text-rose-700 dark:text-rose-300" role="alert">
            {error}
          </p>
        )}
        <div className="mt-5 flex gap-2">
          <button type="button" onClick={onClose} className="rounded-full px-4 py-2.5 text-[14.5px] text-muted hover:bg-sunken hover:text-ink">
            Cancel
          </button>
          <button type="submit" disabled={busy || !title.trim()} className="flex-1 rounded-full bg-brand px-4 py-2.5 text-[14.5px] font-medium text-brand-ink hover:opacity-90 disabled:opacity-50">
            {busy ? "Saving…" : "Save and add slides"}
          </button>
        </div>
      </form>
    </div>
  );
}
