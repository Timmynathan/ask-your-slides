import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { after } from "next/server";
import { adminClient } from "@/lib/supabase/admin";
import { assignTopic, unsortedFiles } from "@/lib/study-sets/topics";
import { Suspense } from "react";
import { CourseSkeleton } from "@/components/nav/content-skeleton";
import type { StoredMessage } from "@/components/study-sets/study-chat";
import type { ToolOutput } from "@/components/study-sets/study-tools";
import { SetWorkspace } from "@/components/study-sets/workspace";
import { firstName } from "@/lib/agent/student-name";
import { requireUser } from "@/lib/auth/session";
import { isPartnerId, type PartnerId } from "@/lib/partners";
import { STALE_READING_MS } from "@/lib/study-sets/files";
import { STUDY_FILE_COLUMNS, studyChatOn, studySetsOn, studyToolsOn, studyUploadsOn, type StudyFile } from "@/lib/study-sets/server";
import { expectingWelcome, firstFileReading, latestTools } from "@/lib/study-sets/tool-status";

export const metadata: Metadata = { title: "Course · Ask Your Slides" };

// One study set (new version, 10 Dec 2026; flag study_sets), laid out like a course on the live site
// (components/study-sets/workspace.tsx): the set's menu in the sidebar, the chat (flag study_chat), study
// tools (flag study_tools) and files (flag study_uploads). Everything is loaded here in one go.
type Search = { view?: string; chat?: string; file?: string; ask?: string; add?: string; topic?: string };

async function Loaded({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Search> }) {
  const [{ id }, sp] = await Promise.all([params, searchParams]);
  const { supabase, user } = await requireUser();
  if (!(await studySetsOn(user.id)) || !/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const [{ data: set }, uploads, chatOn, toolsOn, { data: me }, { data: courseRows }] = await Promise.all([
    supabase.from("study_sets").select("id, title, school, welcome_started_at, suggestions").eq("id", id).maybeSingle(),
    studyUploadsOn(user.id),
    studyChatOn(user.id),
    studyToolsOn(user.id),
    supabase.from("profiles").select("display_name, study_partner").eq("id", user.id).single(),
    // The student's courses (oldest first, so each keeps its cover colour), for the switcher and Add materials.
    supabase.from("study_sets").select("id, title").order("created_at"),
  ]);
  if (!set) notFound();

  const [{ data: fileRows }, { data: toolRows }, { data: chatRows }, { data: topicRows }] = await Promise.all([
    uploads ? supabase.from("study_files").select(STUDY_FILE_COLUMNS).eq("set_id", id).order("created_at") : Promise.resolve({ data: null }),
    toolsOn ? supabase.from("study_outputs").select("id, kind, status, content, error, started_at").eq("set_id", id).is("topic_id", null).order("created_at", { ascending: false }).limit(30) : Promise.resolve({ data: null }),
    chatOn ? supabase.from("study_chats").select("id, title, topic_id").eq("set_id", id).order("updated_at", { ascending: false }).limit(80) : Promise.resolve({ data: null }),
    supabase.from("study_topics").select("id, title").eq("set_id", id).order("sort_order").order("created_at"),
  ]);
  const files = (fileRows ?? []) as StudyFile[];
  const outputs = latestTools((toolRows ?? []) as ToolOutput[]);
  // Chats that were started (a new chat keeps "New chat" until its first question).
  const chats = ((chatRows ?? []) as { id: string; title: string; topic_id: string | null }[]).filter((c) => c.title !== "New chat");
  // The latest chat opens with its messages, as a course page reopens the student's chat.
  // A chat asked for by the link (Recent activities), else the latest; a question from the home box starts a new one.
  const opened = sp.ask ? null : (chats.find((c) => c.id === sp.chat) ?? chats[0] ?? null);
  let initialChat: { id: string; messages: StoredMessage[]; topic_id: string | null } | null = null;
  if (opened) {
    const { data: rows } = await supabase.from("study_messages").select("id, role, content, citations").eq("chat_id", opened.id).order("created_at");
    initialChat = { id: opened.id, messages: (rows ?? []) as StoredMessage[], topic_id: opened.topic_id ?? null };
  }
  const VIEWS = ["chat", "files", "notes", "flashcards", "quiz"] as const;
  const view = sp.ask || sp.chat ? "chat" : (VIEWS.find((v) => v === sp.view) ?? null);
  const ready = files.some((f) => f.status === "ready");
  // Materials that never got a topic (added before topics existed, or a sort that failed): sort them now, in
  // the background. Only ones ready for a while, so a sort that is still running isn't started twice.
  const unsorted = await unsortedFiles(supabase, id);
  if (unsorted.length) after(async () => {
    const db = adminClient();
    for (const f of unsorted) await assignTopic(db, f);
  });
  const partner: PartnerId = isPartnerId(me?.study_partner) ? me.study_partner : "ada";

  return (
    <SetWorkspace
      set={{ id: set.id, title: set.title, school: set.school, suggestions: (set.suggestions as string[] | null) ?? [] }}
      files={files}
      topics={(topicRows ?? []) as { id: string; title: string }[]}
      courses={(courseRows ?? []) as { id: string; title: string }[]}
      outputs={outputs}
      chats={chats}
      initialChat={initialChat}
      partner={partner}
      studentName={firstName(me?.display_name)}
      user={{ email: user.email ?? "", displayName: me?.display_name ?? null }}
      features={{ uploads, tools: toolsOn, chat: chatOn }}
      expectWelcome={toolsOn && expectingWelcome({ ready, tools: outputs.length, welcomeStartedAt: set.welcome_started_at })}
      sample={firstFileReading(files, STALE_READING_MS)}
      start={{ view, topic: (topicRows ?? []).some((t) => t.id === sp.topic) ? sp.topic! : null, ask: sp.ask?.slice(0, 4000) ?? null, fileId: files.find((f) => f.id === sp.file && f.status === "ready")?.id ?? null, add: sp.add === "1" }}
    />
  );
}

export default function StudySetPage(props: { params: Promise<{ id: string }>; searchParams: Promise<Search> }) {
  return (
    <Suspense fallback={<CourseSkeleton />}>
      <Loaded {...props} />
    </Suspense>
  );
}
