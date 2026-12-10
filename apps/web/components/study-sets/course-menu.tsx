"use client";

// A course's menu in the app's sidebar panel (new version, 10 Dec 2026; owner's StudyFetch reference): the
// course's cover and name (click to switch course), Dashboard, Chat (with its earlier chats), Practice &
// activities, Upload, then the course's materials. The same menu on the home page (/dashboard, for the course
// picked there) and inside a course (/sets/…); each page says what its rows do.
import { ChevronRight, Folder, House, Image as ImageIcon, Layers, ListChecks, Loader2, MessageCircle, NotebookText, Plus, FileText, type LucideIcon } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import type { StudyFile } from "@/lib/study-sets/server";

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
const kindName = (f: StudyFile) => (f.kind === "pdf" ? "PDF" : f.kind === "pptx" ? "PowerPoint" : f.kind === "docx" ? "Word" : "Photos");

export function CourseMenu({
  course,
  courses,
  files,
  chats = [],
  active,
  activeChatId = null,
  features,
  making = () => false,
  onSwitch,
  onView,
  onNewChat,
  onOpenChat,
  onUpload,
  onFile,
}: {
  course: { id: string; title: string };
  /** Every course, oldest first (the order sets each cover's colour). */
  courses: { id: string; title: string }[];
  files: StudyFile[];
  chats?: { id: string; title: string }[];
  active: MenuView | null;
  activeChatId?: string | null;
  features: { uploads: boolean; tools: boolean; chat: boolean };
  making?(kind: string): boolean;
  onSwitch(courseId: string): void;
  onView(view: Exclude<MenuView, "dashboard" | "chat">): void;
  onNewChat(): void;
  onOpenChat?(id: string): void;
  onUpload(): void;
  onFile(file: StudyFile): void;
}) {
  const [switching, setSwitching] = useState(false);
  const [practiceOpen, setPracticeOpen] = useState(true);
  const coverOf = (id: string) => COVERS[Math.max(0, courses.findIndex((c) => c.id === id)) % COVERS.length];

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
        {features.chat && (
          <li>
            <button type="button" onClick={onNewChat} aria-current={active === "chat" && !activeChatId ? "location" : undefined} className={row(active === "chat" && !activeChatId)}>
              <MessageCircle {...icon} /> Chat
            </button>
            {active === "chat" && chats.length > 0 && onOpenChat && (
              <ul className="mb-1 mt-0.5 space-y-0.5 pl-8">
                {chats.slice(0, 12).map((c) => (
                  <li key={c.id}>
                    <button type="button" onClick={() => onOpenChat(c.id)} aria-current={activeChatId === c.id ? "location" : undefined} className={`${row(activeChatId === c.id)} py-1.5 text-[13.5px]`}>
                      <span className="line-clamp-1 min-w-0">{c.title}</span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </li>
        )}
        {features.tools && (
          <li>
            <button type="button" onClick={() => setPracticeOpen((o) => !o)} aria-expanded={practiceOpen} className={row(false)}>
              <ListChecks {...icon} />
              <span className="flex-1">Practice &amp; activities</span>
              <ChevronRight size={16} className={`shrink-0 text-white/60 transition-transform ${practiceOpen ? "rotate-90" : ""}`} aria-hidden />
            </button>
            {practiceOpen && (
              <ul className="mt-0.5 space-y-0.5 pl-8">
                {TOOLS.map(({ view: v, label, icon: Icon }) => (
                  <li key={v}>
                    <button type="button" onClick={() => onView(v)} aria-current={active === v ? "location" : undefined} className={`${row(active === v)} py-2 text-[14px]`}>
                      {making(v) ? <Loader2 size={16} className="shrink-0 animate-spin" aria-hidden /> : <Icon size={16} absoluteStrokeWidth strokeWidth={1.5} className="shrink-0" aria-hidden />}
                      {label}
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </li>
        )}
      </ul>

      {features.uploads && (
        <button type="button" onClick={onUpload} className="mx-1 mt-4 flex h-10 items-center justify-center gap-2 rounded-full bg-white/12 text-[14.5px] font-medium text-white transition hover:bg-white/20">
          <Plus size={17} absoluteStrokeWidth strokeWidth={1.75} aria-hidden /> Upload
        </button>
      )}

      <div className="mx-3 mb-1 mt-6 flex items-baseline justify-between">
        <span className="text-[15px] text-white/65">Materials</span>
        <button type="button" onClick={() => onView("files")} aria-current={active === "files" ? "location" : undefined} className={`text-[13px] hover:text-white ${active === "files" ? "text-white" : "text-white/55"}`}>
          View all
        </button>
      </div>
      {files.length === 0 ? (
        <p className="px-3 text-[13.5px] text-white/50">Nothing yet. Upload your slides or notes.</p>
      ) : (
        <ul className="space-y-0.5">
          {files.map((f) => (
            <li key={f.id}>
              <button type="button" onClick={() => onFile(f)} className={row(false)} title={`${kindName(f)}: ${f.title}`}>
                {f.status === "uploading" || f.status === "reading" ? (
                  <Loader2 size={18} className="shrink-0 animate-spin" aria-hidden />
                ) : f.kind === "photos" ? (
                  <ImageIcon {...icon} />
                ) : (
                  <NotebookText {...icon} />
                )}
                <span className="line-clamp-1 min-w-0">{f.title}</span>
                {(f.status === "uploading" || f.status === "reading") && <span className="ml-auto shrink-0 text-[12px] text-white/50">Reading…</span>}
              </button>
            </li>
          ))}
        </ul>
      )}
    </nav>
  );
}
