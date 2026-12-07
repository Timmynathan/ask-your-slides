import { prefetchQueryEmbedding } from "@/lib/agent/embed";
import { createUIMessageStream, createUIMessageStreamResponse, toUIMessageStream, type ModelMessage } from "ai";
import { after, NextResponse } from "next/server";
import { z } from "zod";
import { HISTORY_LIMIT, HISTORY_MAX_CHARS, historyText, runChatTurn } from "@/lib/agent/run";
import { readPhotos } from "@/lib/uploads/read-photos";
import { noteFailure } from "@/lib/alerts";
import { isPartnerId, PARTNERS } from "@/lib/partners";
import { adminClient, must } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { SLIDE_KEY_RE } from "@/lib/study/course-code";
import { admitChatTurn, LIMIT_MESSAGES } from "@/lib/plans/gate";
import { firstName, nameFromEmail } from "@/lib/agent/student-name";

// A safety ceiling, not a typical wait: Vercel stops a request that runs past it. Real times (traces, 21 Nov–5 Dec
// 2026): first words ~4 s; normal answers ~7 s, summaries ~33 s, a whole deck slide by slide ~1 min (slowest 89 s;
// decks stop at 40 slides with "keep going"). A 32,000-token answer (MAX_OUTPUT_TOKENS_WALKTHROUGH in
// lib/agent/run.ts) could take ~3 min, so the ceiling stays at 5 min.
export const maxDuration = 300;

/** How much of a chat's first request is kept once it has fallen out of the history. */
const FIRST_REQUEST_CHARS = 1500;

/** Photos per question, and the largest one accepted (base64 characters, ~2 MB of image). */
export const MAX_CHAT_IMAGES = 3;
const MAX_IMAGE_CHARS = 2_800_000;

export const DAILY_LIMIT_MESSAGE = LIMIT_MESSAGES.daily_cap;

const Body = z.object({
  conversation_id: z.string().uuid(),
  // Plain text, or the last UI message from useChat.
  message: z.union([
    z.string(),
    z.object({ parts: z.array(z.object({ type: z.string(), text: z.string().optional() })) }).transform((m) =>
      m.parts.filter((p) => p.type === "text").map((p) => p.text ?? "").join(""),
    ),
  ]).pipe(z.string().trim().min(1, "Type a question first.").max(4000, "That message is too long.")),
  // The question's id as the chat shows it, so it can be edited later under the same id.
  message_id: z.string().uuid().optional(),
  // True when the student edited an earlier question: that question and everything after it is
  // replaced by this one.
  edit: z.boolean().optional(),
  // "Ask about this…" from the viewer: the exact slide/section/code part the question is about.
  focus_slide: z.string().regex(SLIDE_KEY_RE).optional(),
  // Photos from the chat box's + (owner, 21 Nov 2026): a test question, a diagram, notes. Shrunk in
  // the browser to ~1600 px JPEG; sent to the model with this question only, not stored.
  // The chat box's "Search the web" switch (owner, 2 Dec 2026): look beyond the slides on the web for this question.
  web: z.boolean().optional(),
  images: z.array(z.string().regex(/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/).max(MAX_IMAGE_CHARS)).max(MAX_CHAT_IMAGES).optional(),
});

const EDIT_GONE_MESSAGE = "That question can't be edited any more. Refresh the page and try again.";

export async function POST(request: Request) {
  const startedAt = Date.now();
  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) return NextResponse.json({ error: "Sign in first." }, { status: 401 });

  const parsed = Body.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Bad request." }, { status: 400 });
  }
  const { conversation_id: conversationId, message, message_id: messageId, edit, focus_slide: focusSlide, images = [], web = false } = parsed.data;
  // The first slide search usually searches the question itself: start its embedding now, while the
  // checks below run (lib/agent/embed.ts).
  prefetchQueryEmbedding(message);
  if (edit && !messageId) return NextResponse.json({ error: EDIT_GONE_MESSAGE }, { status: 400 });

  // Read as the student: RLS returns the conversation only if it is theirs. Course and topic come
  // from this row, never from the request body.
  const { data: convo } = await supabase
    .from("conversations")
    .select("id, title, course_id, topic_id, courses(code, code_confirmed, calculation_heavy, premium, title, department), topics(title)")
    .eq("id", conversationId)
    .maybeSingle();
  if (!convo) return NextResponse.json({ error: "Conversation not found." }, { status: 404 });
  const course = convo.courses as unknown as { code: string; code_confirmed: boolean; calculation_heavy: boolean; premium: boolean; title: string; department: string };
  const topic = convo.topics as unknown as { title: string } | null;

  // Editing: the question must be one of the student's own, in this chat (RLS + the filters).
  let editFrom: { created_at: string } | null = null;
  if (edit) {
    const { data: original } = await supabase
      .from("messages")
      .select("created_at")
      .eq("id", messageId!)
      .eq("conversation_id", conversationId)
      .eq("role", "user")
      .maybeSingle();
    if (!original) return NextResponse.json({ error: EDIT_GONE_MESSAGE }, { status: 409 });
    editFrom = original;
  }

  const { data: profile } = await supabase.from("profiles").select("display_name, study_partner").eq("id", auth.user.id).single();
  const partner = isPartnerId(profile?.study_partner) ? PARTNERS[profile.study_partner] : null;

  const db = adminClient();

  // Plan limits (PRD F12), on the server: quiz/summary locks, daily and premium-course caps.
  const gate = await admitChatTurn(db, { userId: auth.user.id, courseId: convo.course_id, premium: course.premium, message });
  if (!gate.ok) {
    // A brand-new chat whose first question was refused (a limit, or quiz on Free) would sit in the
    // chat list as an empty "New chat" (owner, 22 Nov 2026): it goes, and the page drops it too.
    let chatRemoved = false;
    if (convo.title === "New chat") {
      const { count } = await db.from("messages").select("id", { count: "exact", head: true }).eq("conversation_id", convo.id);
      if (count === 0) {
        const { error } = await db.from("conversations").delete().eq("id", convo.id).eq("user_id", auth.user.id);
        chatRemoved = !error;
      }
    }
    return NextResponse.json({ ...gate.refusal.body, ...(chatRemoved ? { chat_removed: true } : {}) }, { status: gate.refusal.status });
  }
  const admitted = gate.turn;

  let editsFirstQuestion = false;
  if (editFrom) {
    // Like ChatGPT/Claude: the edited question and every message after it go; the chat continues
    // from the new wording. Ratings on the removed answers go with them (on delete cascade).
    const { count } = await db
      .from("messages")
      .select("id", { count: "exact", head: true })
      .eq("conversation_id", conversationId)
      .lt("created_at", editFrom.created_at);
    editsFirstQuestion = count === 0;
    must(await db.from("messages").delete().eq("conversation_id", conversationId).gte("created_at", editFrom.created_at));
  }

  // History (PRD §10.6): the last HISTORY_LIMIT messages, newest kept first until HISTORY_MAX_CHARS.
  // A question sent with photos carries the text read from them (photo_text), so follow-ups still have
  // the paper. Falls back to no photo_text until the column exists (migration 20261123000001).
  const historyQuery = (cols: string) =>
    db.from("messages").select(cols).eq("conversation_id", conversationId).order("created_at", { ascending: false }).limit(HISTORY_LIMIT);
  let historyRows = await historyQuery("role, content, photo_text");
  if (historyRows.error?.code === "42703") historyRows = await historyQuery("role, content");
  const recent = must(historyRows) as unknown as { role: "user" | "assistant"; content: string; photo_text?: string | null }[];
  const kept: ModelMessage[] = [];
  let chars = 0;
  for (const m of recent) {
    const content =
      m.role === "assistant"
        ? historyText(m.content)
        : m.photo_text
          ? `${m.content}\n\n[Text read from the photos sent with this message]\n${m.photo_text}`
          : m.content;
    chars += content.length;
    if (kept.length >= 2 && chars > HISTORY_MAX_CHARS) break;
    kept.push({ role: m.role, content });
  }
  // Start on a question, not on an answer whose question was cut.
  while (kept.length && kept.at(-1)!.role === "assistant") kept.pop();
  const history: ModelMessage[] = kept.reverse();
  // The chat's first request stays in view when the memory limit has dropped it (answer review, 7 Dec 2026: a student
  // asked to wait for 33 textbook photos and then teach them all; by "that's all 33" the photo text had pushed that
  // first message out, and the bot said there was no earlier request). Its words only, not its photo text.
  if (recent.length >= HISTORY_LIMIT || kept.length < recent.length) {
    const first = await db.from("messages").select("content").eq("conversation_id", conversationId).eq("role", "user").order("created_at", { ascending: true }).limit(1).maybeSingle();
    const opening = (first.data as { content: string } | null)?.content?.trim();
    const head = history[0];
    if (opening && head?.role === "user" && typeof head.content === "string" && !head.content.startsWith(opening)) {
      const shown = opening.length > FIRST_REQUEST_CHARS ? `${opening.slice(0, FIRST_REQUEST_CHARS)}…` : opening;
      head.content = `[The student's first message in this chat, earlier than the messages below: "${shown}"]\n\n${head.content}`;
    }
  }

  const row: { id?: string; conversation_id: string; user_id: string; role: "user"; content: string } = {
    conversation_id: conversationId,
    user_id: auth.user.id,
    role: "user",
    // The photos aren't kept: the saved question says they were there.
    content: images.length ? `${message}\n\n(${images.length} photo${images.length === 1 ? "" : "s"} attached)` : message,
  };
  let saved = await db.from("messages").insert(messageId ? { ...row, id: messageId } : row).select("id").single();
  // The id is already taken (never by this chat's live questions): save under a fresh id instead.
  if (saved.error?.code === "23505") saved = await db.from("messages").insert(row).select("id").single();
  const userMessageId = (must(saved) as { id: string }).id;
  if (convo.title === "New chat" || editsFirstQuestion) {
    await db.from("conversations").update({ title: message.slice(0, 80) }).eq("id", conversationId);
  }

  const assistantMessageId = crypto.randomUUID();
  const turn = (onStatus?: Parameters<typeof runChatTurn>[0]["onStatus"]) => runChatTurn({
    onStatus,
    userId: auth.user.id,
    conversationId,
    courseId: convo.course_id,
    courseCode: course.code,
    courseTitle: course.title,
    courseCodeConfirmed: course.code_confirmed,
    calculationHeavy: course.calculation_heavy,
    department: course.department,
    topicId: convo.topic_id,
    topicTitle: topic?.title ?? null,
    userMessage: message,
    images,
    history,
    partnerVoice: partner?.voice ?? null,
    studentName: firstName(profile?.display_name),
    studentFullName: nameFromEmail(auth.user.email),
    assistantMessageId,
    userMessageId,
    startedAt,
    // Only a key of this chat's course (the conversation row decides the course, never the body).
    focusSlide: focusSlide?.startsWith(`${course.code}-`) ? focusSlide : undefined,
    planNote: admitted.planNote,
    refund: admitted.refund,
    web,
    plan: admitted.state.plan,
  });

  // Photos aren't kept, but their text is (chat memory, owner 23 Nov 2026): read once, after the
  // response, and saved on the question so the next turns can still see the paper.
  if (images.length) {
    after(async () => {
      try {
        const { text, cost } = await readPhotos(images);
        if (!text) return;
        const { error } = await db.from("messages").update({ photo_text: text }).eq("id", userMessageId);
        if (error) console.error("photo_text save failed", error.message);
        else console.log(`photo_text saved: ${images.length} photo(s), ${text.length} chars, $${cost.toFixed(5)}`);
      } catch (e) {
        console.error("photo read failed", e);
      }
    });
  }

  // Failures go to the owner's alerts (lib/alerts.ts): logged for the hourly check, and out-of-credit at once.
  const failed = (e: unknown) => after(() => noteFailure(db, "chat", e));

  type Turn = Awaited<ReturnType<typeof runChatTurn>>;
  const answerStream = ({ result, summary }: Turn) =>
    toUIMessageStream({
      stream: result.stream,
      generateMessageId: () => assistantMessageId,
      messageMetadata: ({ part }) =>
        part.type === "finish"
          ? { ...summary(), remaining: admitted.remaining, plan: admitted.state.plan, truncated: part.finishReason === "length" }
          : undefined,
      // The real cause goes to the server log (Vercel); the student sees a plain message.
      onError: (e) => {
        console.error("chat stream error", e);
        failed(e);
        return "Something went wrong while answering. Please try again.";
      },
    });

  // "Search the web" on (owner, 2 Dec 2026: "it needs to feel like I'm actually searching the web"): the response
  // starts at once and the search's progress ("Searching the web for …", "Read …") goes out while it runs, as
  // transient data the chat shows in place of "Thinking…". The answer follows in the same stream.
  if (web) {
    return createUIMessageStreamResponse({
      stream: createUIMessageStream({
        execute: async ({ writer }) => {
          const t = await turn((status) => writer.write({ type: "data-web-status", data: status, transient: true }));
          t.result.consumeStream(); // finish (and save) the answer even if the tab closes
          writer.merge(answerStream(t));
        },
        onError: (e) => {
          console.error("chat stream error", e);
          failed(e);
          return "Something went wrong while answering. Please try again.";
        },
      }),
    });
  }

  const t = await turn().catch((e) => {
    failed(e);
    throw e;
  });
  // Finish (and save) the answer even if the student closes the tab mid-stream.
  t.result.consumeStream();
  return createUIMessageStreamResponse({ stream: answerStream(t) });
}
