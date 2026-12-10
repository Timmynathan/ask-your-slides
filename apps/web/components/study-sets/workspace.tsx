"use client";

// One study set, laid out like a course on the live site (components/study/workspace.tsx; new version,
// 10 Dec 2026): the app's sidebar holds the set (portal into the shell's course panel, navy, white text) with
// the chat and its earlier chats, the study tools and the files; the middle is the full-height chat (or the
// chosen tool, or the files); a cited page opens full height on the right. Phones: the panel is a drawer and
// the page a bottom sheet.
import { FileText, Layers, ListChecks, Loader2, Menu, type LucideIcon } from "lucide-react";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { ShellNavMini, useShellCourse } from "@/components/nav/app-shell";
import { AccountMenu } from "@/components/ui/account-menu";
import type { PartnerId } from "@/lib/partners";
import type { StudyFile } from "@/lib/study-sets/server";
import { DeleteStudySet } from "./delete-set";
import { SampleSet } from "./sample-set";
import { SetFiles } from "./set-files";
import { PageSide, StudyChat, type Citation, type StoredMessage } from "./study-chat";
import { StudyTools, type ToolOutput } from "./study-tools";
import { AddMaterials, type CourseOption } from "./add-materials";
import { CourseMenu } from "./course-menu";

type View = "chat" | "files" | "notes" | "flashcards" | "quiz";
export interface SetChat {
  id: string;
  title: string;
}

export interface SetWorkspaceProps {
  set: { id: string; title: string; school: string | null; suggestions: string[] };
  files: StudyFile[];
  outputs: ToolOutput[];
  chats: SetChat[];
  initialChat: { id: string; messages: StoredMessage[] } | null;
  partner: PartnerId;
  studentName: string | null;
  user: { email: string; displayName: string | null };
  features: { uploads: boolean; tools: boolean; chat: boolean };
  expectWelcome: boolean;
  /** The first file is still being read: the sample set shows with the files. */
  sample: boolean;
  /** The student's courses, for the switcher and the Add materials window. */
  courses: CourseOption[];
  /** From the link (the home page): the part to open, a question to send, a file to show, Add materials. */
  start?: { view: View | null; ask: string | null; fileId: string | null; add: boolean };
}

const TOOL_ROWS: { view: "notes" | "flashcards" | "quiz"; label: string; icon: LucideIcon }[] = [
  { view: "notes", label: "Notes", icon: FileText },
  { view: "flashcards", label: "Flashcards", icon: Layers },
  { view: "quiz", label: "Quiz", icon: ListChecks },
];

export function SetWorkspace(props: SetWorkspaceProps) {
  const { set, features } = props;
  const [files, setFiles] = useState(props.files);
  const [outputs, setOutputs] = useState(props.outputs);
  const [chats, setChats] = useState(props.chats);
  const ready = files.some((f) => f.status === "ready");
  // Where the student lands: the files until one is ready; the notes when the welcome pack is on its way;
  // otherwise the chat.
  const start = props.start;
  const [view, setView] = useState<View>(() =>
    start?.view && (start.view === "files" || (start.view === "chat" ? features.chat : features.tools))
      ? start.view
      : !ready || !features.chat
        ? "files"
        : props.expectWelcome && features.tools
          ? "notes"
          : "chat",
  );
  const [chat, setChat] = useState<{ id: string | null; messages: StoredMessage[]; n: number }>({ id: props.initialChat?.id ?? null, messages: props.initialChat?.messages ?? [], n: 0 });
  const [partner, setPartner] = useState(props.partner);
  const [page, setPage] = useState<Citation | null>(null);
  const [drawer, setDrawer] = useState(false);
  // The Add materials window (+ Upload, or "Add materials" on the home page).
  const [adding, setAdding] = useState(!!start?.add && features.uploads);
  const [filesRev, setFilesRev] = useState(0);
  // Opened from the home page: drop the link's settings from the address, so a refresh doesn't repeat them.
  // history.replaceState, not router.replace: a new address would reload the page and lose the chosen view.
  useEffect(() => {
    if (start && (start.view || start.ask || start.fileId || start.add)) window.history.replaceState(null, "", `/sets/${set.id}`);
  }, [start, set.id]);
  useEffect(() => {
    const f = start?.fileId ? props.files.find((x) => x.id === start.fileId) : null;
    if (!f) return;
    // Not cancelled when the link is cleared from the address a moment later.
    setTimeout(() => setPage({ slide_key: `F-${f.id.slice(0, 8)}-1`, material_title: f.title, material_kind: "notes", slide_number: 1, file_id: f.id, page: 1 }), 0);
  }, [start?.fileId, props.files]);
  const [loadingChat, setLoadingChat] = useState(false);

  // The shared sidebar: this set is "the open course", and its panel holds the set's menu.
  const shell = useShellCourse();
  const setShellCourse = shell?.setCourse;
  useEffect(() => {
    setShellCourse?.({ id: set.id, title: set.title });
    return () => setShellCourse?.(null);
  }, [setShellCourse, set.id, set.title]);
  const setTucked = shell?.setTucked;
  useEffect(() => {
    setTucked?.(!!page);
    return () => setTucked?.(false);
  }, [setTucked, page]);

  const go = (v: View) => {
    setView(v);
    setDrawer(false);
  };
  const newChat = () => {
    setChat((c) => ({ id: null, messages: [], n: c.n + 1 }));
    go("chat");
  };
  async function openChat(id: string) {
    go("chat");
    if (id === chat.id) return;
    setLoadingChat(true);
    const r = await fetch(`/api/study-chats/${id}/messages`, { cache: "no-store" }).catch(() => null);
    const b = await r?.json().catch(() => null);
    setLoadingChat(false);
    if (r?.ok && Array.isArray(b?.messages)) setChat((c) => ({ id, messages: b.messages, n: c.n + 1 }));
  }
  const onChatStarted = useCallback((c: SetChat) => {
    setChats((list) => [c, ...list.filter((x) => x.id !== c.id)]);
    setChat((cur) => ({ ...cur, id: c.id }));
  }, []);
  const openFile = (f: StudyFile) => {
    setPage({ slide_key: `F-${f.id.slice(0, 8)}-1`, material_title: f.title, material_kind: "notes", slide_number: 1, file_id: f.id, page: 1 });
    setDrawer(false);
  };
  const making = (k: string) => outputs.some((o) => o.kind === k && o.status === "generating");

  // The course's menu in the sidebar panel (components/study-sets/course-menu.tsx; the home page shows it too).
  const router = useRouter();
  const menu = (
    <CourseMenu
      course={{ id: set.id, title: set.title }}
      courses={props.courses}
      files={files}
      chats={chats}
      active={view}
      activeChatId={chat.id}
      features={features}
      making={making}
      onSwitch={(id) => router.push(`/sets/${id}`)}
      onView={(v) => go(v)}
      onNewChat={newChat}
      onOpenChat={openChat}
      onUpload={() => {
        setDrawer(false);
        setAdding(true);
      }}
      onFile={(f) => (f.status === "ready" ? openFile(f) : go("files"))}
    />
  );

  const toolView = view === "notes" || view === "flashcards" || view === "quiz" ? view : null;

  return (
    <div className="flex h-dvh w-full overflow-hidden bg-page text-ink">
      {shell?.slot && createPortal(menu, shell.slot)}

      <div className="flex min-w-0 flex-1 flex-col">
        {/* A quiet top bar, as on a course page: the menu on phones only. */}
        <header className="flex h-14 shrink-0 items-center gap-2 px-3 sm:h-16 sm:px-5 md:hidden">
          <button type="button" onClick={() => setDrawer(true)} aria-label="Open the set's menu" className="grid h-10 w-10 place-items-center rounded-full text-ink transition hover:bg-sunken active:scale-90">
            <Menu size={21} absoluteStrokeWidth strokeWidth={1.5} aria-hidden />
          </button>
          <p className="min-w-0 truncate text-[15px] font-medium">{set.title}</p>
        </header>

        {/* Phones: the set's menu as a drawer, with the app's links on top (like a course's topics). */}
        <div className={`fixed inset-0 z-30 bg-black/20 transition-opacity md:hidden ${drawer ? "opacity-100" : "pointer-events-none opacity-0"}`} onClick={() => setDrawer(false)} aria-hidden />
        <aside className={`fixed inset-y-0 left-0 z-40 flex w-[288px] transform flex-col bg-navy text-white transition-transform duration-200 ease-out md:hidden ${drawer ? "translate-x-0" : "-translate-x-full"}`}>
          <ShellNavMini onNavigate={() => setDrawer(false)} />
          <p className="px-5 pb-1 pt-3 font-heading text-[15px]">{set.title}</p>
          <div className="min-h-0 flex-1">{menu}</div>
          <div className="flex items-center gap-3 border-t border-white/10 px-5 py-3">
            <AccountMenu user={props.user} side />
            <span className="min-w-0 flex-1 truncate text-[13.5px] text-white/70">{props.user.displayName ?? props.user.email}</span>
          </div>
        </aside>

        <main className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden bg-page">
          {view === "chat" && features.chat ? (
            loadingChat ? (
              <p className="flex flex-1 items-center justify-center gap-2 text-[14px] text-muted">
                <Loader2 size={15} className="animate-spin" aria-hidden /> Opening the chat…
              </p>
            ) : (
              <div key={`chat-${chat.n}`} className="panel-in flex min-h-0 flex-1 flex-col">
                <StudyChat
                  setId={set.id}
                  setTitle={set.title}
                  chatId={chat.id}
                  initialMessages={chat.messages}
                  ready={ready}
                  suggestions={set.suggestions}
                  partner={partner}
                  onPartnerChange={setPartner}
                  studentName={props.studentName}
                  onCite={setPage}
                  onChatStarted={onChatStarted}
                  autoAsk={chat.n === 0 ? (start?.ask ?? null) : null}
                />
              </div>
            )
          ) : (
            <div key={view} className="panel-in min-h-0 flex-1 overflow-y-auto">
              <div className="mx-auto w-full max-w-3xl px-4 py-6 lg:px-8 md:py-10">
                <h1 className="font-heading text-[28px] text-ink">{toolView ? TOOL_ROWS.find((t) => t.view === toolView)!.label : set.title}</h1>
                <p className="mt-1 text-[14.5px] text-muted">{toolView ? set.title : (set.school ?? "Your slides and notes for this course")}</p>
                <div className="mt-6">
                  {toolView ? (
                    <StudyTools key={toolView} setId={set.id} ready={ready} initial={outputs} only={toolView} expectWelcome={props.expectWelcome} onCite={setPage} onOutputs={setOutputs} />
                  ) : (
                    <>
                      {features.uploads && <SetFiles setId={set.id} initialFiles={files} onFiles={setFiles} onAdd={() => setAdding(true)} refreshSignal={filesRev} />}
                      {props.sample && features.tools && <SampleSet />}
                      <div className="mt-12 border-t border-line pt-6">
                        <DeleteStudySet id={set.id} title={set.title} />
                      </div>
                    </>
                  )}
                </div>
              </div>
            </div>
          )}
        </main>
      </div>

      {adding && (
        <AddMaterials
          courses={props.courses}
          courseId={set.id}
          onClose={() => setAdding(false)}
          onAdded={(id) => {
            if (id !== set.id) return;
            setFilesRev((n) => n + 1);
            // The menu's materials list: load it again now (SetFiles keeps it current while one is read).
            void fetch(`/api/study-sets/${set.id}/files`, { cache: "no-store" })
              .then((r) => (r.ok ? r.json() : null))
              .then((b) => b?.files && setFiles(b.files))
              .catch(() => {});
          }}
        />
      )}
      {page && <PageSide key={page.file_id} citation={page} onClose={() => setPage(null)} onNavigate={setPage} />}
    </div>
  );
}
