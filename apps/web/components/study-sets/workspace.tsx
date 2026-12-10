"use client";

// One course (new version, 10 Dec 2026), laid out like a course on the live site (components/study/workspace.tsx):
// course → topics → chats. The sidebar panel holds the course's menu (course-menu.tsx); the middle shows what is
// open: the course's overview (its topics), a topic's materials, a chat (in a topic, or across the whole course),
// or a study tool for the topic or course; a cited page opens on the right. A path line at the top says where
// you are (Course › Topic). Phones: the menu is a drawer and the page a bottom sheet.
import { ChevronRight, FileText, Layers, ListChecks, Loader2, Menu, MessageCircle, NotebookText, Pencil, type LucideIcon } from "lucide-react";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { ShellNavMini, useShellCourse } from "@/components/nav/app-shell";
import { AccountMenu } from "@/components/ui/account-menu";
import type { PartnerId } from "@/lib/partners";
import type { StudyFile, StudyTopic } from "@/lib/study-sets/server";
import { AddMaterials, type CourseOption } from "./add-materials";
import { CourseMenu } from "./course-menu";
import { DeleteStudySet } from "./delete-set";
import { SampleSet } from "./sample-set";
import { SetFiles } from "./set-files";
import { PageSide, StudyChat, type Citation, type StoredMessage } from "./study-chat";
import { StudyTools, type ToolOutput } from "./study-tools";

type View = "chat" | "files" | "notes" | "flashcards" | "quiz";
export interface SetChat {
  id: string;
  title: string;
  topic_id: string | null;
}

export interface SetWorkspaceProps {
  set: { id: string; title: string; school: string | null; suggestions: string[] };
  files: StudyFile[];
  topics: StudyTopic[];
  outputs: ToolOutput[];
  chats: SetChat[];
  initialChat: { id: string; messages: StoredMessage[]; topic_id: string | null } | null;
  partner: PartnerId;
  studentName: string | null;
  user: { email: string; displayName: string | null };
  features: { uploads: boolean; tools: boolean; chat: boolean };
  expectWelcome: boolean;
  /** The first file is still being read: the sample set shows with the files. */
  sample: boolean;
  /** The student's courses, for the switcher and the Add materials window. */
  courses: CourseOption[];
  /** From the link (the home page): the part to open, a topic, a question to send, a file to show, Add materials. */
  start?: { view: View | null; topic: string | null; ask: string | null; fileId: string | null; add: boolean };
}

const TOOL_ROWS: { view: "notes" | "flashcards" | "quiz"; label: string; icon: LucideIcon }[] = [
  { view: "notes", label: "Notes", icon: FileText },
  { view: "flashcards", label: "Flashcards", icon: Layers },
  { view: "quiz", label: "Quiz", icon: ListChecks },
];
const POLL_MS = 3000;

export function SetWorkspace(props: SetWorkspaceProps) {
  const { set, features } = props;
  const router = useRouter();
  const [files, setFiles] = useState(props.files);
  const [topics, setTopics] = useState(props.topics);
  const [outputs, setOutputs] = useState(props.outputs);
  const [chats, setChats] = useState(props.chats);
  const ready = files.some((f) => f.status === "ready");
  const start = props.start;

  // What is open: a topic (its id) or the whole course (null), and which part of it.
  const [scope, setScope] = useState<string | null>(() => start?.topic ?? (start?.ask ? null : props.initialChat?.topic_id ?? null));
  const [view, setView] = useState<View>(() =>
    start?.view && (start.view === "files" || (start.view === "chat" ? features.chat : features.tools))
      ? start.view
      : !ready || !features.chat
        ? "files"
        : props.expectWelcome && features.tools
          ? "notes"
          : "chat",
  );
  const [chat, setChat] = useState<{ id: string | null; messages: StoredMessage[]; n: number }>(() =>
    start?.ask || (start?.topic && props.initialChat?.topic_id !== start.topic) ? { id: null, messages: [], n: 0 } : { id: props.initialChat?.id ?? null, messages: props.initialChat?.messages ?? [], n: 0 },
  );
  const [partner, setPartner] = useState(props.partner);
  const [page, setPage] = useState<Citation | null>(null);
  const [drawer, setDrawer] = useState(false);
  const [adding, setAdding] = useState(!!start?.add && features.uploads);
  const [filesRev, setFilesRev] = useState(0);
  const [loadingChat, setLoadingChat] = useState(false);
  const topic = scope ? topics.find((t) => t.id === scope) ?? null : null;

  // Opened from the home page: drop the link's settings from the address, so a refresh doesn't repeat them.
  // history.replaceState, not router.replace: a new address would reload the page and lose what was chosen.
  useEffect(() => {
    if (start && (start.view || start.topic || start.ask || start.fileId || start.add)) window.history.replaceState(null, "", `/sets/${set.id}`);
  }, [start, set.id]);
  useEffect(() => {
    const f = start?.fileId ? props.files.find((x) => x.id === start.fileId) : null;
    if (!f) return;
    // Not cancelled when the link is cleared from the address a moment later.
    setTimeout(() => setPage({ slide_key: `F-${f.id.slice(0, 8)}-1`, material_title: f.title, material_kind: "notes", slide_number: 1, file_id: f.id, page: 1 }), 0);
  }, [start?.fileId, props.files]);

  // New materials are sorted into topics a moment after they're read: keep the files and topics current.
  const reload = useCallback(async () => {
    const [f, t] = await Promise.all([
      fetch(`/api/study-sets/${set.id}/files`, { cache: "no-store" }).then((r) => (r.ok ? r.json() : null)).catch(() => null),
      fetch(`/api/study-sets/${set.id}/topics`, { cache: "no-store" }).then((r) => (r.ok ? r.json() : null)).catch(() => null),
    ]);
    if (Array.isArray(f?.files)) setFiles(f.files);
    if (Array.isArray(t?.topics)) setTopics(t.topics);
  }, [set.id]);
  const unknownTopic = files.some((f) => f.topic_id && !topics.some((t) => t.id === f.topic_id));
  const sorting = files.some((f) => (f.status === "ready" && !f.topic_id) || f.status === "uploading" || f.status === "reading");
  useEffect(() => {
    if (!unknownTopic) return;
    const t = setTimeout(() => void reload(), 0);
    return () => clearTimeout(t);
  }, [unknownTopic, reload]);
  useEffect(() => {
    if (!sorting) return;
    const t = setInterval(() => void reload(), POLL_MS);
    return () => clearInterval(t);
  }, [sorting, reload]);

  // The shared sidebar: this course is "the open course", and its panel holds the course's menu.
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

  const go = (v: View, nextScope: string | null = scope) => {
    setScope(nextScope);
    setView(v);
    setDrawer(false);
  };
  /** A new chat in a topic (or the whole course). */
  const openScope = (topicId: string | null) => {
    setChat((c) => ({ id: null, messages: [], n: c.n + 1 }));
    go(features.chat && ready ? "chat" : "files", topicId);
  };
  async function openChat(id: string) {
    const c = chats.find((x) => x.id === id);
    go("chat", c?.topic_id ?? null);
    if (id === chat.id) return;
    setLoadingChat(true);
    const r = await fetch(`/api/study-chats/${id}/messages`, { cache: "no-store" }).catch(() => null);
    const b = await r?.json().catch(() => null);
    setLoadingChat(false);
    if (r?.ok && Array.isArray(b?.messages)) setChat((cur) => ({ id, messages: b.messages, n: cur.n + 1 }));
  }
  const onChatStarted = useCallback((c: SetChat) => {
    setChats((list) => [c, ...list.filter((x) => x.id !== c.id)]);
    setChat((cur) => ({ ...cur, id: c.id }));
  }, []);
  const making = (k: string) => outputs.some((o) => o.kind === k && o.status === "generating");

  const menu = (
    <CourseMenu
      course={{ id: set.id, title: set.title }}
      courses={props.courses}
      topics={topics}
      files={files}
      chats={chats}
      scope={scope}
      active={view}
      activeChatId={view === "chat" ? chat.id : null}
      features={features}
      onSwitch={(id) => router.push(`/sets/${id}`)}
      onScope={openScope}
      onTopicMaterials={(id) => go("files", id)}
      onOpenChat={openChat}
      onUpload={() => {
        setDrawer(false);
        setAdding(true);
      }}
    />
  );

  const toolView = view === "notes" || view === "flashcards" || view === "quiz" ? view : null;
  const scopeName = topic?.title ?? set.title;

  return (
    <div className="flex h-dvh w-full overflow-hidden bg-page text-ink">
      {shell?.slot && createPortal(menu, shell.slot)}

      <div className="flex min-w-0 flex-1 flex-col">
        {/* Where you are: Course › Topic › part. Phones: the menu button too. */}
        <header className="flex h-14 shrink-0 items-center gap-1.5 px-3 text-[14px] sm:h-16 sm:px-5 md:pl-14">
          <button type="button" onClick={() => setDrawer(true)} aria-label="Open the course menu" className="grid h-10 w-10 place-items-center rounded-full text-ink transition hover:bg-sunken active:scale-90 md:hidden">
            <Menu size={21} absoluteStrokeWidth strokeWidth={1.5} aria-hidden />
          </button>
          <nav aria-label="You are here" className="flex min-w-0 items-center gap-1.5 text-muted">
            <button type="button" onClick={() => go("files", null)} className="truncate rounded-md px-1.5 py-1 hover:bg-sunken hover:text-ink">
              {set.title}
            </button>
            {topic && (
              <>
                <ChevronRight size={14} className="shrink-0" aria-hidden />
                <button type="button" onClick={() => go("files", topic.id)} className="truncate rounded-md px-1.5 py-1 hover:bg-sunken hover:text-ink">
                  {topic.title}
                </button>
              </>
            )}
            <ChevronRight size={14} className="shrink-0" aria-hidden />
            <span className="shrink-0 px-1.5 text-ink">{view === "chat" ? (topic ? "Chat" : "Whole course chat") : view === "files" ? (topic ? "Materials" : "Overview") : TOOL_ROWS.find((t) => t.view === view)!.label}</span>
          </nav>
        </header>

        {/* Phones: the course's menu as a drawer, with the app's links on top. */}
        <div className={`fixed inset-0 z-30 bg-black/20 transition-opacity md:hidden ${drawer ? "opacity-100" : "pointer-events-none opacity-0"}`} onClick={() => setDrawer(false)} aria-hidden />
        <aside className={`fixed inset-y-0 left-0 z-40 flex w-[288px] transform flex-col bg-navy pt-3 text-white transition-transform duration-200 ease-out md:hidden ${drawer ? "translate-x-0" : "-translate-x-full"}`}>
          <ShellNavMini onNavigate={() => setDrawer(false)} />
          <div className="min-h-0 flex-1 pt-3">{menu}</div>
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
              <div key={`chat-${scope ?? "course"}-${chat.n}`} className="panel-in flex min-h-0 flex-1 flex-col">
                <StudyChat
                  setId={set.id}
                  setTitle={scopeName}
                  chatId={chat.id}
                  initialMessages={chat.messages}
                  ready={ready}
                  suggestions={topic ? [] : set.suggestions}
                  partner={partner}
                  onPartnerChange={setPartner}
                  studentName={props.studentName}
                  onCite={setPage}
                  onChatStarted={onChatStarted}
                  autoAsk={chat.n === 0 ? (start?.ask ?? null) : null}
                  topicId={scope}
                />
              </div>
            )
          ) : (
            <div key={`${view}-${scope ?? "course"}`} className="panel-in min-h-0 flex-1 overflow-y-auto">
              <div className="mx-auto w-full max-w-4xl px-4 pb-10 pt-2 lg:px-8">
                {toolView ? (
                  <>
                    <h1 className="font-heading text-[28px] text-ink">{TOOL_ROWS.find((t) => t.view === toolView)!.label}</h1>
                    <p className="mt-1 text-[14.5px] text-muted">{topic ? `${topic.title}, from its materials` : `${set.title}, from all its materials`}</p>
                    <div className="mt-6">
                      <StudyTools
                        key={`${toolView}-${scope ?? "course"}`}
                        setId={set.id}
                        ready={topic ? files.some((f) => f.topic_id === topic.id && f.status === "ready") : ready}
                        initial={topic ? [] : outputs}
                        only={toolView}
                        expectWelcome={!topic && props.expectWelcome}
                        onCite={setPage}
                        onOutputs={topic ? undefined : setOutputs}
                        topicId={scope}
                      />
                    </div>
                  </>
                ) : topic ? (
                  <TopicPage
                    setId={set.id}
                    topic={topic}
                    files={files}
                    topics={topics}
                    features={features}
                    filesRev={filesRev}
                    onFiles={setFiles}
                    onRenamed={(title) => setTopics((list) => list.map((t) => (t.id === topic.id ? { ...t, title } : t)))}
                    onChat={() => openScope(topic.id)}
                    onTool={(v) => go(v)}
                    onAdd={() => setAdding(true)}
                  />
                ) : (
                  <>
                    <h1 className="font-heading text-[28px] text-ink">{set.title}</h1>
                    <p className="mt-1 text-[14.5px] text-muted">
                      {set.school ? `${set.school} · ` : ""}
                      {topics.length} topic{topics.length === 1 ? "" : "s"}
                    </p>
                    {/* For the whole course: a chat across every topic, and notes, flashcards and a quiz from everything. */}
                    {ready && (
                      <div className="mt-5 flex flex-wrap gap-2">
                        {features.chat && (
                          <button type="button" onClick={() => openScope(null)} className="inline-flex items-center gap-2 rounded-full bg-brand px-4 py-2 text-[14px] font-medium text-brand-ink hover:opacity-90">
                            <MessageCircle size={16} aria-hidden /> Chat about the whole course
                          </button>
                        )}
                        {features.tools &&
                          TOOL_ROWS.map(({ view: v, label, icon: Icon }) => (
                            <button key={v} type="button" onClick={() => go(v, null)} className="inline-flex items-center gap-2 rounded-full bg-sunken px-4 py-2 text-[14px] text-ink hover:bg-pau-100">
                              {making(v) ? <Loader2 size={16} className="animate-spin" aria-hidden /> : <Icon size={16} aria-hidden />} {label}
                            </button>
                          ))}
                      </div>
                    )}
                    {topics.length > 0 && (
                      <ul className="mt-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                        {topics.map((t) => {
                          const list = files.filter((f) => f.topic_id === t.id);
                          return (
                            <li key={t.id} className="flex flex-col rounded-2xl bg-card p-4 ring-1 ring-line">
                              <button type="button" onClick={() => go("files", t.id)} className="flex items-start gap-2.5 text-left">
                                <NotebookText size={18} absoluteStrokeWidth strokeWidth={1.5} className="mt-0.5 shrink-0 text-ink/70" aria-hidden />
                                <span className="line-clamp-2 text-[15.5px] font-medium text-ink hover:underline">{t.title}</span>
                              </button>
                              <ul className="mt-2 space-y-0.5 pl-7 text-[13px] text-muted">
                                {list.slice(0, 3).map((f) => (
                                  <li key={f.id} className="truncate">
                                    {f.title}
                                  </li>
                                ))}
                                {list.length > 3 && <li>and {list.length - 3} more</li>}
                              </ul>
                              <div className="mt-auto flex gap-1.5 pt-3">
                                {features.chat && (
                                  <button type="button" onClick={() => openScope(t.id)} className="inline-flex items-center gap-1.5 rounded-full bg-sunken px-3 py-1.5 text-[13px] text-ink hover:bg-pau-100">
                                    <MessageCircle size={14} aria-hidden /> Chat
                                  </button>
                                )}
                                {features.tools && (
                                  <button type="button" onClick={() => go("notes", t.id)} className="inline-flex items-center gap-1.5 rounded-full bg-sunken px-3 py-1.5 text-[13px] text-ink hover:bg-pau-100">
                                    <FileText size={14} aria-hidden /> Notes
                                  </button>
                                )}
                              </div>
                            </li>
                          );
                        })}
                      </ul>
                    )}
                    <div className="mt-10">
                      {features.uploads && <SetFiles setId={set.id} initialFiles={files} onFiles={setFiles} onAdd={() => setAdding(true)} refreshSignal={filesRev} topics={topics} heading="All materials" />}
                    </div>
                    {props.sample && features.tools && <SampleSet />}
                    <div className="mt-12 border-t border-line pt-6">
                      <DeleteStudySet id={set.id} title={set.title} />
                    </div>
                  </>
                )}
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
            void reload();
          }}
        />
      )}
      {page && <PageSide key={page.file_id} citation={page} onClose={() => setPage(null)} onNavigate={setPage} />}
    </div>
  );
}

/** A topic: its name (rename in place), its materials, and what to do with them. */
function TopicPage({ setId, topic, files, topics, features, filesRev, onFiles, onRenamed, onChat, onTool, onAdd }: {
  setId: string;
  topic: StudyTopic;
  files: StudyFile[];
  topics: StudyTopic[];
  features: { uploads: boolean; tools: boolean; chat: boolean };
  filesRev: number;
  onFiles(files: StudyFile[]): void;
  onRenamed(title: string): void;
  onChat(): void;
  onTool(v: "notes" | "flashcards" | "quiz"): void;
  onAdd(): void;
}) {
  const [renaming, setRenaming] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const count = files.filter((f) => f.topic_id === topic.id).length;
  async function rename(e: React.FormEvent) {
    e.preventDefault();
    const title = (renaming ?? "").trim();
    if (!title || title === topic.title) return setRenaming(null);
    const r = await fetch(`/api/study-topics/${topic.id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ title }) }).catch(() => null);
    if (!r?.ok) return setError((await r?.json().catch(() => null))?.error ?? "Couldn't rename it. Try again.");
    setError(null);
    setRenaming(null);
    onRenamed(title);
  }
  return (
    <>
      {renaming !== null ? (
        <form onSubmit={rename} className="flex flex-wrap items-center gap-2">
          <input autoFocus value={renaming} onChange={(e) => setRenaming(e.target.value)} maxLength={120} aria-label="Topic name" className="min-w-0 flex-1 rounded-xl bg-sunken px-3 py-2 font-heading text-[24px] text-ink outline-none focus:ring-2 focus:ring-pau-200" />
          <button type="submit" className="rounded-full bg-brand px-4 py-2 text-[14px] font-medium text-brand-ink">
            Save
          </button>
          <button type="button" onClick={() => setRenaming(null)} className="rounded-full px-3 py-2 text-[14px] text-muted hover:bg-sunken">
            Cancel
          </button>
        </form>
      ) : (
        <div className="flex items-center gap-2">
          <h1 className="font-heading text-[28px] text-ink">{topic.title}</h1>
          <button type="button" onClick={() => setRenaming(topic.title)} aria-label="Rename this topic" title="Rename" className="grid h-9 w-9 place-items-center rounded-full text-muted hover:bg-sunken hover:text-ink">
            <Pencil size={16} aria-hidden />
          </button>
        </div>
      )}
      {error && (
        <p className="mt-2 text-[13.5px] text-rose-700 dark:text-rose-300" role="alert">
          {error}
        </p>
      )}
      <p className="mt-1 text-[14.5px] text-muted">
        {count} material{count === 1 ? "" : "s"} · sorted into this topic for you; move any of them below.
      </p>
      <div className="mt-5 flex flex-wrap gap-2">
        {features.chat && (
          <button type="button" onClick={onChat} className="inline-flex items-center gap-2 rounded-full bg-brand px-4 py-2 text-[14px] font-medium text-brand-ink hover:opacity-90">
            <MessageCircle size={16} aria-hidden /> Chat about this topic
          </button>
        )}
        {features.tools &&
          TOOL_ROWS.map(({ view, label, icon: Icon }) => (
            <button key={view} type="button" onClick={() => onTool(view)} className="inline-flex items-center gap-2 rounded-full bg-sunken px-4 py-2 text-[14px] text-ink hover:bg-pau-100">
              <Icon size={16} aria-hidden /> {label}
            </button>
          ))}
      </div>
      <div className="mt-8">{features.uploads && <SetFiles setId={setId} initialFiles={files} onFiles={onFiles} onAdd={onAdd} refreshSignal={filesRev} topics={topics} onlyTopic={topic.id} heading="Materials in this topic" />}</div>
    </>
  );
}
