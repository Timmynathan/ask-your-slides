import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { FileUp } from "lucide-react";
import { PageFrame } from "@/components/account/page-frame";
import { ContentSkeleton } from "@/components/nav/content-skeleton";
import { DeleteStudySet } from "@/components/study-sets/delete-set";
import { requireUser } from "@/lib/auth/session";
import { firstName } from "@/lib/agent/student-name";
import { isPartnerId, type PartnerId } from "@/lib/partners";
import { SetFiles } from "@/components/study-sets/set-files";
import { StudyChat, type StoredMessage } from "@/components/study-sets/study-chat";
import { StudyTools, type ToolOutput } from "@/components/study-sets/study-tools";
import { expectingWelcome, firstFileReading, latestTools } from "@/lib/study-sets/tool-status";
import { STALE_READING_MS } from "@/lib/study-sets/files";
import { SampleSet } from "@/components/study-sets/sample-set";
import { STUDY_FILE_COLUMNS, studyChatOn, studySetsOn, studyToolsOn, studyUploadsOn, type StudyFile, type StudySet } from "@/lib/study-sets/server";

export const metadata: Metadata = { title: "Study set · Ask Your Slides" };

// One study set (new version, 10 Dec 2026; flag study_sets): its files (flag study_uploads) and, in the
// next steps, the tutor chat and the study tools.
async function Loaded({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { supabase, user } = await requireUser();
  if (!(await studySetsOn(user.id)) || !/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const { data } = await supabase.from("study_sets").select("id, title, school, created_at, welcome_started_at, suggestions").eq("id", id).maybeSingle();
  if (!data) notFound();
  const set = data as StudySet & { welcome_started_at: string | null; suggestions: string[] | null };
  const [uploads, chatOn, toolsOn] = await Promise.all([studyUploadsOn(user.id), studyChatOn(user.id), studyToolsOn(user.id)]);
  const { data: files } = uploads ? await supabase.from("study_files").select(STUDY_FILE_COLUMNS).eq("set_id", id).order("created_at") : { data: null };
  // The tutor chat (flag study_chat): the latest chat of this set and its messages.
  let chat: { id: string; messages: StoredMessage[] } | null = null;
  if (chatOn) {
    const { data: latest } = await supabase.from("study_chats").select("id").eq("set_id", id).order("updated_at", { ascending: false }).limit(1).maybeSingle();
    if (latest) {
      const { data: rows } = await supabase.from("study_messages").select("id, role, content, citations").eq("chat_id", latest.id).order("created_at");
      chat = { id: latest.id, messages: (rows ?? []) as StoredMessage[] };
    }
  }
  const ready = ((files ?? []) as StudyFile[]).some((f) => f.status === "ready");
  // The study partner (chosen at /start, or at the PAU onboarding): face, greeting and voice in the chat.
  const { data: me } = await supabase.from("profiles").select("display_name, study_partner").eq("id", user.id).single();
  const partner: PartnerId = isPartnerId(me?.study_partner) ? me.study_partner : "ada";
  // Study tools (flag study_tools): the latest notes, flashcards and quiz.
  let outputs: ToolOutput[] = [];
  if (toolsOn) {
    const { data: rows } = await supabase.from("study_outputs").select("id, kind, status, content, error, started_at").eq("set_id", id).order("created_at", { ascending: false }).limit(30);
    const all = (rows ?? []) as ToolOutput[];
    outputs = latestTools(all);
  }
  return (
    <PageFrame title={set.title}>
      <p className="mt-1 text-[15px] text-muted">
        {set.school ? `${set.school} · ` : ""}
        <Link href="/sets" className="underline-offset-2 hover:text-ink hover:underline">
          All study sets
        </Link>
      </p>
      {uploads ? (
        <SetFiles setId={set.id} initialFiles={(files ?? []) as StudyFile[]} />
      ) : (
        <section className="mt-8 rounded-2xl border border-dashed border-line-strong bg-card px-6 py-10 text-center">
          <span className="mx-auto grid h-12 w-12 place-items-center rounded-2xl bg-sunken text-ink/70">
            <FileUp size={22} absoluteStrokeWidth strokeWidth={1.5} aria-hidden />
          </span>
          <h2 className="mt-4 text-[18px] font-medium text-ink">Add your files</h2>
          <p className="mx-auto mt-1 max-w-sm text-[14.5px] text-muted">Slides, PDFs, Word documents and photos of your notes. Uploading is coming in the next update.</p>
        </section>
      )}
      {toolsOn && uploads && firstFileReading((files ?? []) as StudyFile[], STALE_READING_MS) && <SampleSet />}
      {toolsOn && uploads && <StudyTools key={ready ? "ready" : "waiting"} setId={set.id} ready={ready} initial={outputs} expectWelcome={expectingWelcome({ ready, tools: outputs.length, welcomeStartedAt: set.welcome_started_at })} />}
      {chatOn && uploads && <StudyChat key={chat?.id ?? "new"} setId={set.id} setTitle={set.title} initialChatId={chat?.id ?? null} initialMessages={chat?.messages ?? []} ready={ready} suggestions={set.suggestions ?? []} partner={partner} studentName={firstName(me?.display_name)} />}
      <div className="mt-10 border-t border-line pt-6">
        <DeleteStudySet id={set.id} title={set.title} />
      </div>
    </PageFrame>
  );
}

export default function StudySetPage(props: { params: Promise<{ id: string }> }) {
  return (
    <Suspense fallback={<ContentSkeleton />}>
      <Loaded {...props} />
    </Suspense>
  );
}
