"use client";

// The study sets home (new version, 10 Dec 2026; owner's StudyFetch reference): a quiet top bar (today and the
// streak), the study partner with "How can I help you learn?", a question box tied to a study set (picker on
// its tab), tiles for what the app can do, then Recent study sets, Recent materials and Recent activities.
// Only real features are shown: each tile opens that part of a set.
import { ArrowUp, BookOpen, CalendarDays, ChevronDown, FilePlus2, FileText, Flame, Image as ImageIcon, Layers, ListChecks, MessageCircle, Plus, type LucideIcon } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useShellCourse } from "@/components/nav/app-shell";
import type { StudyFile, StudyTopic } from "@/lib/study-sets/server";
import { AddMaterials } from "./add-materials";
import { CourseMenu } from "./course-menu";
import { Mascot } from "@/components/mascot/mascot";
import { PartnerSwitch } from "@/components/study/partner-switch";
import { ShellMenuButton } from "@/components/nav/app-shell";
import { AccountMenu } from "@/components/ui/account-menu";
import { ThemeButton } from "@/components/ui/theme-button";
import type { PartnerId } from "@/lib/partners";
import type { HomeActivity, HomeMaterial, HomeSet } from "@/lib/study-sets/home";
import { NewStudySet } from "./new-set";

// Book covers, by the set's place in the list (static class names so Tailwind keeps them).
const COVERS = ["bg-[#f5a46c]", "bg-[#8fb8f0]", "bg-[#9ad3a6]", "bg-[#c6a7f0]", "bg-[#f2cf63]", "bg-[#f19fb5]", "bg-[#7fcfd3]"];
const TINTS = ["bg-[#e7f0ff]", "bg-[#e8f6ec]", "bg-[#fdeee2]", "bg-[#f1eaff]", "bg-[#fff4cf]", "bg-[#e3f5f6]"];
const PROMPTS = ["Explain the hardest idea in my notes", "Quiz me on this course", "What should I revise first?", "Summarise my latest file"];

export function SetsHome({ sets, materials, activities, partner: initialPartner, user, today, streak, blocked, planLine, courses, features }: {
  sets: HomeSet[];
  materials: HomeMaterial[];
  activities: HomeActivity[];
  partner: PartnerId;
  user: { id: string; email: string; displayName: string | null };
  /** "Thu, Dec 10", in Lagos time (from the server, so both render the same). */
  today: string;
  streak: number;
  blocked: string | null;
  planLine: string | null;
  /** Every course, oldest first (cover colours), for the sidebar menu and Add materials. */
  courses: { id: string; title: string }[];
  features: { uploads: boolean; tools: boolean; chat: boolean };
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

  // The sidebar's course menu (as inside a course), for the course picked in the question box.
  const shell = useShellCourse();
  const setShellCourse = shell?.setCourse;
  useEffect(() => {
    if (!current) return;
    setShellCourse?.({ id: current.id, title: current.title });
    return () => setShellCourse?.(null);
  }, [setShellCourse, current]);
  const [menuFiles, setMenuFiles] = useState<{ id: string | null; files: StudyFile[]; topics: StudyTopic[] }>({ id: null, files: [], topics: [] });
  const [uploading, setUploading] = useState(false);
  const loadFiles = useCallback(async (id: string) => {
    const [f, t] = await Promise.all([
      fetch(`/api/study-sets/${id}/files`, { cache: "no-store" }).then((r) => (r.ok ? r.json() : null)).catch(() => null),
      fetch(`/api/study-sets/${id}/topics`, { cache: "no-store" }).then((r) => (r.ok ? r.json() : null)).catch(() => null),
    ]);
    if (Array.isArray(f?.files)) setMenuFiles({ id, files: f.files, topics: Array.isArray(t?.topics) ? t.topics : [] });
  }, []);
  useEffect(() => {
    if (!current || !features.uploads) return;
    const t = setTimeout(() => void loadFiles(current.id), 0);
    return () => clearTimeout(t);
  }, [current, features.uploads, loadFiles]);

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

  const open = (query: string) => (current ? router.push(`/sets/${current.id}${query}`) : setAdding(true));
  const ask = (q: string) => {
    const t = q.trim();
    if (!t) return;
    open(`?ask=${encodeURIComponent(t)}`);
  };

  const tiles: { label: [string, string]; icon: LucideIcon; tint: string; onClick(): void }[] = [
    { label: ["Ask your", "tutor"], icon: MessageCircle, tint: TINTS[0], onClick: () => open("?view=chat") },
    { label: ["Make", "notes"], icon: FileText, tint: TINTS[1], onClick: () => open("?view=notes") },
    { label: ["Create", "flashcards"], icon: Layers, tint: TINTS[2], onClick: () => open("?view=flashcards") },
    { label: ["Take", "a quiz"], icon: ListChecks, tint: TINTS[3], onClick: () => open("?view=quiz") },
    { label: ["Add", "materials"], icon: FilePlus2, tint: TINTS[4], onClick: () => (current ? setUploading(true) : setAdding(true)) },
    { label: ["New", "course"], icon: Plus, tint: TINTS[5], onClick: () => setAdding(true) },
  ];

  return (
    <div className="min-h-dvh bg-page">
      {shell?.slot &&
        current &&
        createPortal(
          <CourseMenu
            course={{ id: current.id, title: current.title }}
            courses={courses}
            files={menuFiles.id === current.id ? menuFiles.files : []}
            topics={menuFiles.id === current.id ? menuFiles.topics : []}
            scope={null}
            active="dashboard"
            features={features}
            onSwitch={(id) => setSetId(id)}
            onOverview={() => router.push(`/sets/${current.id}?view=files`)}
            onScope={(t) => router.push(`/sets/${current.id}?view=chat${t ? `&topic=${t}` : ""}`)}
            onTopicMaterials={(t) => router.push(`/sets/${current.id}?view=files&topic=${t}`)}
            onTool={(v) => router.push(`/sets/${current.id}?view=${v}`)}
            onUpload={() => setUploading(true)}
          />,
          shell.slot,
        )}
      {uploading && current && (
        <AddMaterials courses={courses} courseId={current.id} onClose={() => setUploading(false)} onAdded={(id) => id === current.id && void loadFiles(id)} />
      )}
      <header className="sticky top-0 z-20 flex h-16 items-center gap-2 bg-page/90 px-3 backdrop-blur sm:px-6">
        <ShellMenuButton className="-ml-1.5" />
        <span className="flex items-center gap-2.5 rounded-2xl bg-sunken px-3 py-1.5">
          <CalendarDays size={17} absoluteStrokeWidth strokeWidth={1.5} className="text-ink/70" aria-hidden />
          <span className="leading-tight">
            <span className="block text-[13.5px] text-ink">{today}</span>
            <span className="block text-[11.5px] text-muted">{streak > 0 ? `${streak} day streak` : "Ask a question to start a streak"}</span>
          </span>
        </span>
        <div className="ml-auto flex items-center gap-1 sm:gap-2">
          <span className="inline-flex h-10 items-center gap-1.5 rounded-full bg-sunken px-3 text-[14px] font-semibold text-ink" title={`${streak} day streak`}>
            <Flame size={16} absoluteStrokeWidth strokeWidth={1.7} aria-hidden /> {streak} day{streak === 1 ? "" : "s"}
          </span>
          <ThemeButton account={user.id} />
          <PartnerSwitch partner={partner} onChanged={setPartner} open={pickingPartner} onOpenChange={setPickingPartner} account={user.id} />
          <div className="md:hidden">
            <AccountMenu user={user} />
          </div>
        </div>
      </header>

      <div className="mx-auto max-w-[1120px] px-4 pb-20 sm:px-6">
      <main className="min-w-0">
        {/* The partner and the question. */}
        <section className="flex flex-col items-center pt-10 sm:pt-16">
          <div className="flex items-center gap-3 sm:gap-4">
            <Mascot partner={partner} size={56} mood="happy" />
            <h1 className="font-heading text-[30px] font-normal tracking-tight text-ink sm:text-[44px]">How can I help you learn?</h1>
          </div>

          <div className="mt-8 w-full max-w-[740px]">
            <div className="flex items-end justify-between px-1">
              <div ref={pickRef} className="relative">
                <button
                  type="button"
                  onClick={() => (sets.length ? setPicking((p) => !p) : setAdding(true))}
                  aria-expanded={picking}
                  className="flex items-center gap-2 rounded-t-2xl bg-sunken px-4 pb-2.5 pt-2.5 text-[14.5px] font-medium text-ink"
                >
                  <span className={`h-4 w-3 rounded-[3px] ${COVERS[(current?.cover ?? 0) % COVERS.length]}`} aria-hidden />
                  {current ? current.title : "New course"}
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
                    <li>
                      <button type="button" onClick={() => { setPicking(false); setAdding(true); }} className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-[14px] text-muted hover:bg-sunken hover:text-ink">
                        <Plus size={15} aria-hidden /> New course
                      </button>
                    </li>
                  </ul>
                )}
              </div>
            </div>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                ask(text);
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
                      ask(text);
                    }
                  }}
                  rows={2}
                  maxLength={4000}
                  placeholder={current ? PROMPTS[hint] : "Create a course, then ask anything about your materials"}
                  aria-label="Your question"
                  className="w-full resize-none bg-transparent px-1 text-[15.5px] text-ink outline-none [field-sizing:content] placeholder:text-muted"
                />
                <div className="mt-1 flex items-center gap-2">
                  <button type="button" onClick={() => (current ? setUploading(true) : setAdding(true))} aria-label="Add materials" title="Add materials to this course" className="grid h-9 w-9 place-items-center rounded-full text-ink/70 transition hover:bg-sunken hover:text-ink">
                    <Plus size={19} absoluteStrokeWidth strokeWidth={1.5} aria-hidden />
                  </button>
                  <span className="truncate text-[12.5px] text-muted">{current ? `Answers come from your materials in ${current.title}` : ""}</span>
                  <button type="submit" disabled={!text.trim()} aria-label="Ask" className="ml-auto grid h-9 w-9 place-items-center rounded-full bg-brand text-brand-ink transition active:scale-90 disabled:opacity-40">
                    <ArrowUp size={18} absoluteStrokeWidth strokeWidth={1.75} aria-hidden />
                  </button>
                </div>
              </div>
            </form>
          </div>

          {/* Quick actions (owner, 10 Dec 2026, as on StudyFetch): what the app can do, one tap each. */}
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

        {adding && (
          <div className="mx-auto mt-8 max-w-[740px]">
            <NewStudySet blocked={blocked} startOpen />
          </div>
        )}

        {/* Recent study sets: a blank set first, then the sets, most recently studied first. */}
        <section className="mt-16">
          <div className="flex items-center justify-between">
            <h2 className="font-heading text-[26px] text-ink">Recent courses</h2>
            <button type="button" onClick={() => setAdding(true)} className="inline-flex items-center gap-1.5 rounded-full bg-sunken px-4 py-2 text-[14px] text-ink transition hover:bg-black/10 dark:hover:bg-white/10">
              <Plus size={16} aria-hidden /> New
            </button>
          </div>
          <ul className="mt-5 flex gap-5 overflow-x-auto pb-2">
            <li className="w-40 shrink-0">
              <button type="button" onClick={() => setAdding(true)} className="grid h-52 w-full place-items-center rounded-2xl bg-sunken transition hover:bg-black/10 dark:hover:bg-white/10" aria-label="New course">
                <span className="grid h-12 w-12 place-items-center rounded-full bg-card shadow-sm">
                  <Plus size={20} aria-hidden />
                </span>
              </button>
              <p className="mt-2.5 text-[14.5px] font-medium text-ink">Blank course</p>
              <p className="text-[13px] text-muted">Start from scratch</p>
            </li>
            {sets.map((s) => (
              <li key={s.id} className="w-40 shrink-0">
                <Link href={`/sets/${s.id}`} className="group block">
                  <span className={`relative block h-52 rounded-2xl ${COVERS[s.cover % COVERS.length]} shadow-sm transition group-hover:-translate-y-0.5 group-hover:shadow-md`}>
                    <span className="absolute inset-y-3 right-0 w-2 rounded-l-md bg-white/70" aria-hidden />
                    <BookOpen size={20} absoluteStrokeWidth strokeWidth={1.5} className="absolute left-3 top-3 text-black/45" aria-hidden />
                  </span>
                  <span className="mt-2.5 block truncate text-[14.5px] font-medium text-ink">{s.title}</span>
                  <span className="block truncate text-[13px] text-muted">
                    {s.files} file{s.files === 1 ? "" : "s"} · {s.when}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </section>

        {materials.length > 0 && (
          <section className="mt-14">
            <h2 className="font-heading text-[26px] text-ink">Recent materials</h2>
            <ul className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
              {materials.slice(0, 10).map((m) => (
                <li key={m.id}>
                  <Link href={`/sets/${m.setId}?file=${m.id}`} className="block rounded-2xl bg-card p-2 ring-1 ring-line transition hover:ring-line-strong">
                    <span className="block h-32 overflow-hidden rounded-xl bg-sunken px-3 pt-3">
                      <span className="block h-full overflow-hidden rounded-t-lg bg-white px-2.5 pt-2.5 text-[9px] leading-[1.35] text-[#333] shadow-sm dark:bg-[#f4f4f4]">{m.preview || m.title}</span>
                    </span>
                    <span className="flex items-center gap-2 px-1.5 pb-1 pt-2.5">
                      {m.kind === "photos" ? <ImageIcon size={14} className="shrink-0 text-muted" aria-hidden /> : <FileText size={14} className="shrink-0 text-muted" aria-hidden />}
                      <span className="truncate text-[13.5px] text-ink">{m.title}</span>
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        )}

        {activities.length > 0 && (
          <section className="mt-14">
            <h2 className="font-heading text-[26px] text-ink">Recent activities</h2>
            <ul className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
              {activities.map((a) => {
                const Icon = a.kind === "notes" ? FileText : a.kind === "flashcards" ? Layers : a.kind === "quiz" ? ListChecks : MessageCircle;
                const tint = a.kind === "notes" ? TINTS[1] : a.kind === "flashcards" ? TINTS[2] : a.kind === "quiz" ? TINTS[3] : TINTS[0];
                return (
                  <li key={a.key}>
                    <Link href={a.href} className="block rounded-2xl bg-card p-2 ring-1 ring-line transition hover:ring-line-strong">
                      <span className={`block h-32 overflow-hidden rounded-xl px-3 pt-3 dark:bg-white/5 ${tint}`}>
                        <span className="block font-heading text-[13px] leading-snug text-ink">{a.title}</span>
                        <span className="mt-1.5 line-clamp-4 block text-[11px] leading-snug text-ink/70">{a.preview}</span>
                      </span>
                      <span className="flex items-center gap-2 px-1.5 pb-1 pt-2.5">
                        <Icon size={14} className="shrink-0 text-muted" aria-hidden />
                        <span className="truncate text-[13.5px] text-ink">{a.kind === "chat" ? a.title : a.kind === "notes" ? "Notes" : a.kind === "flashcards" ? "Flashcards" : "Quiz"}</span>
                      </span>
                    </Link>
                  </li>
                );
              })}
            </ul>
          </section>
        )}

        {planLine && <p className="mt-14 text-center text-[13px] text-muted">{planLine}</p>}
      </main>
      </div>
    </div>
  );
}
