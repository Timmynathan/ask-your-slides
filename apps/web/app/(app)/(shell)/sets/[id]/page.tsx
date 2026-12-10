import type { Metadata } from "next";
import { notFound } from "next/navigation";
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

export const metadata: Metadata = { title: "Study set · Ask Your Slides" };

// One study set (new version, 10 Dec 2026; flag study_sets), laid out like a course on the live site
// (components/study-sets/workspace.tsx): the set's menu in the sidebar, the chat (flag study_chat), study
// tools (flag study_tools) and files (flag study_uploads). Everything is loaded here in one go.
async function Loaded({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { supabase, user } = await requireUser();
  if (!(await studySetsOn(user.id)) || !/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const [{ data: set }, uploads, chatOn, toolsOn, { data: me }] = await Promise.all([
    supabase.from("study_sets").select("id, title, school, welcome_started_at, suggestions").eq("id", id).maybeSingle(),
    studyUploadsOn(user.id),
    studyChatOn(user.id),
    studyToolsOn(user.id),
    supabase.from("profiles").select("display_name, study_partner").eq("id", user.id).single(),
  ]);
  if (!set) notFound();

  const [{ data: fileRows }, { data: toolRows }, { data: chatRows }] = await Promise.all([
    uploads ? supabase.from("study_files").select(STUDY_FILE_COLUMNS).eq("set_id", id).order("created_at") : Promise.resolve({ data: null }),
    toolsOn ? supabase.from("study_outputs").select("id, kind, status, content, error, started_at").eq("set_id", id).order("created_at", { ascending: false }).limit(30) : Promise.resolve({ data: null }),
    chatOn ? supabase.from("study_chats").select("id, title").eq("set_id", id).order("updated_at", { ascending: false }).limit(50) : Promise.resolve({ data: null }),
  ]);
  const files = (fileRows ?? []) as StudyFile[];
  const outputs = latestTools((toolRows ?? []) as ToolOutput[]);
  // Chats that were started (a new chat keeps "New chat" until its first question).
  const chats = ((chatRows ?? []) as { id: string; title: string }[]).filter((c) => c.title !== "New chat");
  // The latest chat opens with its messages, as a course page reopens the student's chat.
  let initialChat: { id: string; messages: StoredMessage[] } | null = null;
  if (chats[0]) {
    const { data: rows } = await supabase.from("study_messages").select("id, role, content, citations").eq("chat_id", chats[0].id).order("created_at");
    initialChat = { id: chats[0].id, messages: (rows ?? []) as StoredMessage[] };
  }
  const ready = files.some((f) => f.status === "ready");
  const partner: PartnerId = isPartnerId(me?.study_partner) ? me.study_partner : "ada";

  return (
    <SetWorkspace
      set={{ id: set.id, title: set.title, school: set.school, suggestions: (set.suggestions as string[] | null) ?? [] }}
      files={files}
      outputs={outputs}
      chats={chats}
      initialChat={initialChat}
      partner={partner}
      studentName={firstName(me?.display_name)}
      user={{ email: user.email ?? "", displayName: me?.display_name ?? null }}
      features={{ uploads, tools: toolsOn, chat: chatOn }}
      expectWelcome={toolsOn && expectingWelcome({ ready, tools: outputs.length, welcomeStartedAt: set.welcome_started_at })}
      sample={firstFileReading(files, STALE_READING_MS)}
    />
  );
}

export default function StudySetPage(props: { params: Promise<{ id: string }> }) {
  return (
    <Suspense fallback={<CourseSkeleton />}>
      <Loaded {...props} />
    </Suspense>
  );
}
