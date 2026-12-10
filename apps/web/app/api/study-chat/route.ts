import { createUIMessageStreamResponse, toUIMessageStream, type ModelMessage } from "ai";
import { after, NextResponse } from "next/server";
import { z } from "zod";
import { prefetchQueryEmbedding } from "@/lib/agent/embed";
import { HISTORY_LIMIT, HISTORY_MAX_CHARS } from "@/lib/agent/run";
import { firstName } from "@/lib/agent/student-name";
import { noteFailure } from "@/lib/alerts";
import { admitChatTurn } from "@/lib/plans/gate";
import { runStudyTurn } from "@/lib/study-sets/chat";
import type { SetFile } from "@/lib/study-sets/retrieval";
import { studyChatOn } from "@/lib/study-sets/server";
import { adminClient, must } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";

export const maxDuration = 300;

// POST /api/study-chat (new version, 10 Dec 2026; flag study_chat, 404 without it): one question in a study
// set's chat, answered from the student's own ready files with page citations (lib/study-sets/chat.ts).
// The chat, its set and its files are read as the student (RLS), never taken from the body. The daily
// message limit is the same as the course chat's (admitChatTurn, kind "study": no course, no PAU locks).
const Body = z.object({
  chat_id: z.uuid(),
  message: z
    .union([
      z.string(),
      z.object({ parts: z.array(z.object({ type: z.string(), text: z.string().optional() })) }).transform((m) =>
        m.parts.filter((p) => p.type === "text").map((p) => p.text ?? "").join(""),
      ),
    ])
    .pipe(z.string().trim().min(1, "Type a question first.").max(4000, "That message is too long.")),
  message_id: z.uuid().optional(),
});

export async function POST(request: Request) {
  const startedAt = Date.now();
  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  if (!(await studyChatOn(auth.user.id))) return NextResponse.json({ error: "Not found." }, { status: 404 });
  const parsed = Body.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Bad request." }, { status: 400 });
  const { chat_id: chatId, message, message_id: messageId } = parsed.data;
  prefetchQueryEmbedding(message);

  const { data: chat } = await supabase.from("study_chats").select("id, title, set_id, study_sets(title, school)").eq("id", chatId).maybeSingle();
  if (!chat) return NextResponse.json({ error: "Chat not found." }, { status: 404 });
  const set = chat.study_sets as unknown as { title: string; school: string | null };
  const { data: fileRows } = await supabase
    .from("study_files")
    .select("id, title, kind, pages, content_hash, paths, status")
    .eq("set_id", chat.set_id)
    .order("created_at");
  // Numbered by the order they were added (F1, F2…), counting only files that are ready.
  const files: SetFile[] = ((fileRows ?? []) as (Omit<SetFile, "n"> & { status: string })[])
    .filter((f) => f.status === "ready" && f.content_hash)
    .map((f, i) => ({ id: f.id, n: i + 1, title: f.title, kind: f.kind, pages: f.pages ?? 0, content_hash: f.content_hash, paths: f.paths }));
  if (!files.length) return NextResponse.json({ error: "Add a file to this study set first. Questions are answered from your files." }, { status: 409 });

  const db = adminClient();
  const gate = await admitChatTurn(db, { userId: auth.user.id, courseId: null, premium: false, message, kind: "study" });
  if (!gate.ok) return NextResponse.json(gate.refusal.body, { status: gate.refusal.status });
  const admitted = gate.turn;

  // History: the last HISTORY_LIMIT messages, newest first until HISTORY_MAX_CHARS (as the course chat).
  const recent = must(await db.from("study_messages").select("role, content").eq("chat_id", chatId).order("created_at", { ascending: false }).limit(HISTORY_LIMIT)) as {
    role: "user" | "assistant";
    content: string;
  }[];
  const kept: ModelMessage[] = [];
  let chars = 0;
  for (const m of recent) {
    chars += m.content.length;
    if (kept.length >= 2 && chars > HISTORY_MAX_CHARS) break;
    kept.push({ role: m.role, content: m.content });
  }
  while (kept.length && kept.at(-1)!.role === "assistant") kept.pop();
  const history = kept.reverse();

  const row: { id?: string; chat_id: string; user_id: string; role: "user"; content: string } = { chat_id: chatId, user_id: auth.user.id, role: "user", content: message };
  let saved = await db.from("study_messages").insert(messageId ? { ...row, id: messageId } : row).select("id").single();
  if (saved.error?.code === "23505") saved = await db.from("study_messages").insert(row).select("id").single();
  must(saved);
  if (chat.title === "New chat") await db.from("study_chats").update({ title: message.slice(0, 80) }).eq("id", chatId);

  const { data: profile } = await supabase.from("profiles").select("display_name").eq("id", auth.user.id).single();
  const assistantMessageId = crypto.randomUUID();
  const failed = (e: unknown) => after(() => noteFailure(db, "chat", e));
  const turn = runStudyTurn({
    db,
    userId: auth.user.id,
    chatId,
    set,
    files,
    history,
    message,
    studentName: firstName(profile?.display_name),
    assistantMessageId,
    refund: admitted.refund,
    startedAt,
  });
  const result = await turn.start().catch(async (e) => {
    await admitted.refund();
    failed(e);
    throw e;
  });
  // Finish (and save) the answer even if the student closes the tab mid-stream.
  result.consumeStream();
  return createUIMessageStreamResponse({
    stream: toUIMessageStream({
      stream: result.stream,
      generateMessageId: () => assistantMessageId,
      messageMetadata: ({ part }) =>
        part.type === "finish" ? { ...turn.summary(), remaining: admitted.remaining, plan: admitted.state.plan, truncated: part.finishReason === "length" } : undefined,
      onError: (e) => {
        console.error("study chat stream error", e);
        failed(e);
        return "Something went wrong while answering. Please try again.";
      },
    }),
  });
}
