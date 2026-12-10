"use client";

// A course's menu in the app's sidebar panel (new version, 10 Dec 2026; owner's StudyFetch reference, and the
// live site's course → topics → chats). The course's cover and name (click to switch course), Dashboard,
// Overview (the course's topics), Whole course (a chat across everything, with its chats), the course's
// Topics (each opens its chat; the open one shows its materials and chats), Practice & activities for what is
// open (a topic or the whole course), and Upload. Used on the home page and inside a course.
import { ChevronRight, FileText, Folder, House, Layers, LayoutGrid, Library, ListChecks, Loader2, MessageCircle, NotebookText, Plus, type LucideIcon } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import type { StudyFile, StudyTopic } from "@/lib/study-sets/server";

export type MenuView = "dashboard" | "files" | "chat" | "notes" | "flashcards" | "quiz";
export const COVERS = ["bg-[#f5a46c]", "bg-[#8fb8f0]", "bg-[#9ad3a6]", "bg-[#c6a7f0]", "bg-[#f2cf63]", "bg-[#f19fb5]", "bg-[#7fcfd3]"];
const TOOLS: { view: "notes" | "flashcards" | "quiz"; label: string; icon: LucideIcon }[] = [
  { view: "notes", label: "Notes", icon: FileText },
  { view: "flashcards", label: "Flashcards", icon: Layers },
  { view: "quiz", label: "Quiz", icon: ListChecks },
];
const icon = { size: 18, absoluteStrokeWidth: true, strokeWidth: 1.5, className: "shrink-0", "aria-hidden": true } as const;
const row = (active: boolean) =>
  `flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left text-[15px] leading-snug transition-colors ${active ? "bg-white/12 text-white" : "text-white/80 hover:bg-white/8 hover:text-white"}`;
const subRow = (active: boolean) => `${row(active)} py-1.5 text-[13.5px]`;

export function CourseMenu({
  course,
  courses,
  topics,
  files,
  chats = [],
  scope,
  active,
  activeChatId = null,
  features,
  making = () => false,
  onSwitch,
  onOverview,
  onScope,
  onTopicMaterials,
  onTool,
  onOpenChat,
  onUpload,
}: {
  course: { id: string; title: string };
  /** Every course, oldest first (the order sets each cover's colour). */
  courses: { id: string; title: string }[];
  topics: StudyTopic[];
  files: StudyFile[];
  chats?: { id: string; title: string; topic_id: string | null }[];
  /** What is open: a topic's id, or null for the whole course. */
  scope: string | null;
  active: MenuView | null;
  activeChatId?: string | null;
  features: { uploads: boolean; tools: boolean; chat: boolean };
  making?(kind: string): boolean;
  onSwitch(courseId: string): void;
  onOverview(): void;
  /** Open a chat in this topic (or the whole course): a new one. */
  onScope(topicId: string | null): void;
  onTopicMaterials(topicId: string): void;
  onTool(view: "notes" | "flashcards" | "quiz"): void;
  onOpenChat?(id: string): void;
  onUpload(): void;
}) {
  const [switching, setSwitching] = useState(false);
  const [practiceOpen, setPracticeOpen] = useState(true);
  const coverOf = (id: string) => COVERS[Math.max(0, courses.findIndex((c) => c.id === id)) % COVERS.length];
  const sorting = files.filter((f) => !f.topic_id && f.status !== "failed");
  const scopeTitle = scope ? topics.find((t) => t.id === scope)?.title ?? "this topic" : "the whole course";
  const chatsOf = (topicId: string | null) => chats.filter((c) => (c.topic_id ?? null) === topicId);
  const chatList = (topicId: string | null) =>
    onOpenChat &&
    chatsOf(topicId)
      .slice(0, 8)
      .map((c) => (
        <li key={c.id}>
          <button type="button" onClick={() => onOpenChat(c.id)} aria-current={activeChatId === c.id ? "location" : undefined} className={subRow(activeChatId === c.id)}>
            <MessageCircle size={14} absoluteStrokeWidth strokeWidth={1.5} className="shrink-0 opacity-70" aria-hidden />
            <span className="line-clamp-1 min-w-0">{c.title}</span>
          </button>
        </li>
      ));

  return (
    <nav className="flex h-full flex-col overflow-y-auto px-2 pb-3" aria-label={course.title}>
      {/* The course's name and cover: the panel's header (the shell's open/close button sits at its right). */}
      <div className="relative pr-11">
        <button
          type="button"
          onClick={() => setSwitching((s) => !s)}
          aria-expanded={switching}
          title="Switch course"
          className="flex h-9 w-full items-center gap-2.5 rounded-xl px-2.5 text-left text-[16px] font-medium text-white transition hover:bg-white/8"
        >
          <span className={`h-6 w-[18px] shrink-0 rounded-[4px] shadow-sm ${coverOf(course.id)}`} aria-hidden />
          <span className="line-clamp-1 min-w-0 flex-1">{course.title}</span>
        </button>
        {switching && (
          <ul className="absolute inset-x-0 top-full z-30 mt-1 max-h-72 overflow-y-auto rounded-xl bg-card p-1.5 text-ink shadow-xl ring-1 ring-line">
            {courses.map((c) => (
              <li key={c.id}>
                <button
                  type="button"
                  onClick={() => {
                    setSwitching(false);
                    if (c.id !== course.id) onSwitch(c.id);
                  }}
                  className={`flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-[14px] ${c.id === course.id ? "bg-sunken font-medium" : "hover:bg-sunken"}`}
                >
                  <span className={`h-4 w-3 shrink-0 rounded-[3px] ${coverOf(c.id)}`} aria-hidden />
                  <span className="truncate">{c.title}</span>
                </button>
              </li>
            ))}
            <li>
              <Link href="/sets/all" className="flex items-center gap-2.5 rounded-lg px-3 py-2 text-[14px] text-muted hover:bg-sunken hover:text-ink">
                <Folder size={14} aria-hidden /> All courses
              </Link>
            </li>
          </ul>
        )}
      </div>

      <ul className="mt-5 space-y-0.5">
        <li>
          <Link href="/dashboard" aria-current={active === "dashboard" ? "page" : undefined} className={row(active === "dashboard")}>
            <House {...icon} /> Dashboard
          </Link>
        </li>
        <li>
          <button type="button" onClick={onOverview} aria-current={active === "files" && !scope ? "location" : undefined} className={row(active === "files" && !scope)}>
            <LayoutGrid {...icon} /> Overview
          </button>
        </li>
        {features.chat && (
          <li>
            <button type="button" onClick={() => onScope(null)} aria-current={active === "chat" && !scope && !activeChatId ? "location" : undefined} className={row(active === "chat" && !scope && !activeChatId)}>
              <Library {...icon} /> Whole course
            </button>
            {!scope && active === "chat" && chatsOf(null).length > 0 && <ul className="mb-1 mt-0.5 space-y-0.5 pl-8">{chatList(null)}</ul>}
          </li>
        )}
      </ul>

      <p className="mx-3 mb-1 mt-5 text-[13px] text-white/55">Topics</p>
      {topics.length === 0 && sorting.length === 0 ? (
        <p className="px-3 text-[13.5px] text-white/50">Upload your slides or notes: they&apos;re sorted into topics for you.</p>
      ) : (
        <ul className="space-y-0.5">
          {topics.map((t) => {
            const open = scope === t.id;
            const count = files.filter((f) => f.topic_id === t.id).length;
            return (
              <li key={t.id}>
                <button type="button" onClick={() => onScope(t.id)} aria-current={open && active === "chat" && !activeChatId ? "location" : undefined} className={row(open && active === "chat" && !activeChatId)} title={t.title}>
                  <NotebookText {...icon} />
                  <span className="line-clamp-2 min-w-0">{t.title}</span>
                </button>
                {open && (
                  <ul className="mb-1 mt-0.5 space-y-0.5 pl-8">
                    <li>
                      <button type="button" onClick={() => onTopicMaterials(t.id)} aria-current={active === "files" ? "location" : undefined} className={subRow(active === "files")}>
                        <FileText size={14} absoluteStrokeWidth strokeWidth={1.5} className="shrink-0 opacity-70" aria-hidden />
                        Materials ({count})
                      </button>
                    </li>
                    {chatList(t.id)}
                  </ul>
                )}
              </li>
            );
          })}
          {sorting.map((f) => (
            <li key={f.id} className={`${row(false)} cursor-default text-white/55 hover:bg-transparent`}>
              <Loader2 size={16} className="shrink-0 animate-spin" aria-hidden />
              <span className="line-clamp-1 min-w-0">{f.title}</span>
              <span className="ml-auto shrink-0 text-[11.5px]">{f.status === "ready" ? "Sorting…" : "Reading…"}</span>
            </li>
          ))}
        </ul>
      )}

      {features.tools && (
        <div className="mt-4">
          <button type="button" onClick={() => setPracticeOpen((o) => !o)} aria-expanded={practiceOpen} className={row(false)}>
            <ListChecks {...icon} />
            <span className="min-w-0 flex-1">
              Practice &amp; activities
              <span className="block truncate text-[12px] text-white/50">for {scopeTitle}</span>
            </span>
            <ChevronRight size={16} className={`shrink-0 text-white/60 transition-transform ${practiceOpen ? "rotate-90" : ""}`} aria-hidden />
          </button>
          {practiceOpen && (
            <ul className="mt-0.5 space-y-0.5 pl-8">
              {TOOLS.map(({ view: v, label, icon: Icon }) => (
                <li key={v}>
                  <button type="button" onClick={() => onTool(v)} aria-current={active === v ? "location" : undefined} className={`${row(active === v)} py-2 text-[14px]`}>
                    {making(v) ? <Loader2 size={16} className="shrink-0 animate-spin" aria-hidden /> : <Icon size={16} absoluteStrokeWidth strokeWidth={1.5} className="shrink-0" aria-hidden />}
                    {label}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {features.uploads && (
        <button type="button" onClick={onUpload} className="mx-1 mt-4 flex h-10 shrink-0 items-center justify-center gap-2 rounded-full bg-white/12 text-[14.5px] font-medium text-white transition hover:bg-white/20">
          <Plus size={17} absoluteStrokeWidth strokeWidth={1.75} aria-hidden /> Upload
        </button>
      )}
    </nav>
  );
}
