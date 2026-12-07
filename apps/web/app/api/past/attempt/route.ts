import { anthropic } from "@ai-sdk/anthropic";
import { generateText, Output } from "ai";
import { NextResponse } from "next/server";
import { z } from "zod";
import { CHAT_MODEL } from "@/lib/agent/run";
import { effectiveMarks, paperLabel, stems, type PastQuestion } from "@/lib/past/map";
import { MARKING_INSTRUCTIONS, MarkingOutput, MarkingOutputWithPhotos, PHOTO_MARKING_NOTE, markingPrompt, normaliseScheme, scoreFrom, type SchemePoint } from "@/lib/past/marking";
import type { CitationInfo } from "@/lib/study/format";
import { adminClient, must } from "@/lib/supabase/admin";
import { PAST_QUESTIONS_LIVE } from "@/lib/past/feature";
import { createClient } from "@/lib/supabase/server";
import { admitChatTurn, LIMIT_MESSAGES } from "@/lib/plans/gate";
import { canPractise, pastAccess, pastPlan } from "@/lib/past/access";
import { groundingOf } from "@/lib/past/map";
import { answerNow } from "@/lib/past/answer-now";
import { logLimitEvent, planState } from "@/lib/plans/entitlement";

// POST /api/past/attempt (PRD F10 B)
//   {question_id, answer}         written: marked by CHAT_MODEL against the scheme (counts towards the daily cap)
//   {question_id, answer?, images} written with photos of the answer (handwriting, drawings): the model
//                                  reads them as part of the answer; the photos aren't kept, what it read is
//   {question_id, answer: "B"}    multiple choice: instant, no model call
//   {question_id, reveal: true}   "Show answer": saved as an attempt with no score
// The model answer, scheme and MCQ key are only ever sent from here, after an attempt.

export const maxDuration = 60;

const USD_PER_MTOK = { input: 0.1, output: 0.5 }; // Claude Haiku 5.5, as in lib/agent/run.ts

/** Photos of an answer: up to 3, shrunk in the browser (~300 KB each), as in the chat box. */
export const MAX_ANSWER_PHOTOS = 3;
const Photo = z.string().regex(/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/, "That photo couldn't be read. Try a JPEG or PNG.").max(2_800_000, "That photo is too large.");

const Body = z.union([
  z.object({ question_id: z.string().uuid(), reveal: z.literal(true) }),
  z
    .object({
      question_id: z.string().uuid(),
      answer: z.string().trim().max(8000, "That answer is too long.").default(""),
      images: z.array(Photo).max(MAX_ANSWER_PHOTOS, `Add up to ${MAX_ANSWER_PHOTOS} photos.`).default([]),
    })
    .refine((b) => b.answer.length > 0 || b.images.length > 0, "Write an answer or add a photo first."),
]);

type Full = PastQuestion & {
  course_id: string;
  model_answer: string | null;
  marking_scheme: SchemePoint[] | null;
  answer_key: string | null;
  answer_explanation: string | null;
};

export async function POST(request: Request) {
  const startedAt = Date.now();
  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  if (!PAST_QUESTIONS_LIVE) return NextResponse.json({ error: "Past questions are coming soon." }, { status: 404 });
  const parsed = Body.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Bad request." }, { status: 400 });
  const body = parsed.data;

  // Visible to this student? (RLS: signed in, reviewed paper.) Only then read the answer columns.
  const { data: visible } = await supabase.from("past_questions").select("id").eq("id", body.question_id).maybeSingle();
  if (!visible) return NextResponse.json({ error: "Question not found." }, { status: 404 });

  const db = adminClient();
  const q = must(
    await db
      .from("past_questions")
      .select("id, course_id, paper_id, origin, number, parent_id, section, text, marks, type, options, relevance, repeat_group, sort_order, model_answer, marking_scheme, answer_key, answer_explanation")
      .eq("id", body.question_id)
      .single(),
  ) as Full;
  // Parents and siblings: the stem for context, and marks for parts that print none.
  const family = q.paper_id
    ? (must(await db.from("past_questions").select("id, parent_id, text, marks, number, sort_order").eq("paper_id", q.paper_id)) as PastQuestion[])
    : [q];
  const byId = new Map(family.map((x) => [x.id, x]));
  const max = effectiveMarks(q, byId, family) || 1;
  // Free vs Finals (PRD F12): Free practises its free question(s) per course; everything else is Finals.
  const state = await planState(db, auth.user.id, new Date());
  const access = await pastAccess(db, auth.user.id, q.course_id, await pastPlan(db, q.course_id, state.plan));
  // A student's own shared paper (lib/past/share.ts): theirs to practise on any plan (owner, 7 Dec 2026).
  const ownShare = q.paper_id ? !!(await db.from("past_papers").select("id").eq("id", q.paper_id).eq("uploaded_by", auth.user.id).maybeSingle()).data : false;
  if (!ownShare && !canPractise(access, q.id)) {
    await logLimitEvent(db, { userId: auth.user.id, plan: state.plan, courseId: q.course_id, feature: "past" });
    return NextResponse.json({ error: LIMIT_MESSAGES.past, code: "past", plan: state.plan }, { status: 403 });
  }
  // No answer yet (a shared paper's question): written now, once, and kept for everyone (lib/past/answer-now.ts).
  if (q.origin === "past_paper" && !q.model_answer && !q.answer_key) {
    const now = await answerNow(db, q, stems(q, family));
    if (now) Object.assign(q, now);
  }
  const reveal = {
    grounding: groundingOf(q.relevance),
    model_answer: q.model_answer,
    citations: await citationsFor(q),
    answer_key: q.type === "mcq" ? q.answer_key : null,
    explanation: q.type === "mcq" ? q.answer_explanation : null,
    max,
  };

  // "Show answer"
  if ("reveal" in body) {
    must(await db.from("practice_attempts").insert({ user_id: auth.user.id, question_id: q.id, revealed_only: true }));
    return NextResponse.json({ mode: "revealed", ...reveal });
  }

  // Multiple choice: instant.
  if (q.type === "mcq") {
    const chosen = body.answer.trim().toUpperCase();
    const correct = !!q.answer_key && chosen === q.answer_key.trim().toUpperCase();
    const score = correct ? max : 0;
    must(await db.from("practice_attempts").insert({ user_id: auth.user.id, question_id: q.id, answer: chosen, score, max_score: max, feedback: { correct } }));
    return NextResponse.json({ mode: "mcq", correct, score, ...reveal });
  }

  // Written: one model call, counted like a chat message (daily and premium-course caps, PRD F12).
  const { data: courseRow } = await db.from("courses").select("premium").eq("id", q.course_id).single();
  const gate = await admitChatTurn(db, { userId: auth.user.id, courseId: q.course_id, premium: !!courseRow?.premium, message: "", kind: "marking" });
  if (!gate.ok) return NextResponse.json(gate.refusal.body, { status: gate.refusal.status });

  const scheme = normaliseScheme(q.marking_scheme, max);
  const [{ data: course }, { data: paper }] = await Promise.all([
    db.from("courses").select("code, title").eq("id", q.course_id).single(),
    q.paper_id ? db.from("past_papers").select("session, type").eq("id", q.paper_id).single() : Promise.resolve({ data: null }),
  ]);
  const prompt = markingPrompt({
    course: `${course?.code} ${course?.title}`,
    paper: paper ? paperLabel(paper as never) : "practice question",
    number: q.number,
    marks: max,
    stems: stems(q, family),
    question: q.text,
    scheme,
    modelAnswer: q.model_answer ?? "",
    answer: body.answer || (body.images.length ? "(No typed text: the answer is in the attached photos.)" : ""),
  });
  const photos = body.images;

  let result;
  try {
    const common = { model: anthropic(CHAT_MODEL), maxOutputTokens: photos.length ? 2500 : 1500 };
    result = photos.length
      ? await generateText({
          ...common,
          system: MARKING_INSTRUCTIONS + PHOTO_MARKING_NOTE,
          messages: [
            {
              role: "user",
              content: [
                { type: "text", text: `${prompt}\n\nThe student attached ${photos.length} photo${photos.length === 1 ? "" : "s"} of their answer:` },
                ...photos.map((url) => ({ type: "image" as const, image: url })),
              ],
            },
          ],
          output: Output.object({ schema: MarkingOutputWithPhotos }),
          // A short think (as for marking in chat): without it a correct Venn diagram lost marks for "f in P
          // only" when P was drawn inside Q (test, 1 Dec 2026).
          providerOptions: { anthropic: { thinking: { type: "adaptive" }, effort: "low" } },
        })
      : await generateText({
      ...common,
      system: MARKING_INSTRUCTIONS,
      prompt,
      output: Output.object({ schema: MarkingOutput }),
      providerOptions: { anthropic: { thinking: { type: "disabled" } } },
    });
  } catch (e) {
    await gate.turn.refund();
    console.error("marking failed", e);
    return NextResponse.json({ error: "Couldn't mark that just now. Try again." }, { status: 502 });
  }
  const marking = result.output;
  const read = "read" in marking ? String(marking.read ?? "").trim() : "";
  const score = scoreFrom(scheme, marking.points, max);
  const feedback = {
    good: marking.good,
    missing: marking.missing,
    summary: marking.summary,
    points: scheme.map((p, i) => ({ ...p, awarded: marking.points[i]?.awarded ?? "none" })),
    ...(photos.length ? { photos: photos.length, read } : {}),
  };
  // The photos aren't kept; what was read from them is saved with the answer.
  const saved = photos.length
    ? [body.answer, `[${photos.length} photo${photos.length === 1 ? "" : "s"} of the answer, read as]\n${read}`].filter(Boolean).join("\n\n")
    : body.answer;

  const inTok = result.usage.inputTokens ?? 0;
  const outTok = result.usage.outputTokens ?? 0;
  await Promise.all([
    db.from("practice_attempts").insert({ user_id: auth.user.id, question_id: q.id, answer: saved, score, max_score: max, feedback }).then(must),
    db
      .from("traces")
      .insert({
        kind: "marking",
        course_id: q.course_id,
        user_id: auth.user.id,
        user_message: saved,
        tool_calls: [{ name: "mark", input: { question_id: q.id, number: q.number, max, photos: photos.length } }],
        output_text: JSON.stringify({ score, ...marking }),
        input_tokens: inTok,
        output_tokens: outTok,
        cost_usd: Number(((inTok * USD_PER_MTOK.input + outTok * USD_PER_MTOK.output) / 1e6).toFixed(6)),
        model: CHAT_MODEL,
        latency_ms: Date.now() - startedAt,
      })
      .then(must),
  ]);

  return NextResponse.json({ mode: "marked", score, feedback, remaining: gate.turn.remaining, ...reveal });
}

/** Chip details for the slides a model answer cites (same chips as chat). */
async function citationsFor(q: Full): Promise<CitationInfo[]> {
  const keys = [...new Set([...(q.model_answer ?? "").matchAll(/\[\[s:([A-Za-z0-9-]+)\]\]/g)].map((m) => m[1]))];
  if (!keys.length) return [];
  const rows = must(
    await adminClient()
      .from("slides")
      .select("slide_key, slide_number, materials(title, kind, topics(title))")
      .eq("course_id", q.course_id)
      .in("slide_key", keys),
  ) as unknown as { slide_key: string; slide_number: number; materials: { title: string; kind: string; topics: { title: string } | null } }[];
  return rows.map((r) => ({
    slide_key: r.slide_key,
    slide_number: r.slide_number,
    material_title: r.materials?.title,
    material_kind: r.materials?.kind,
    topic_title: r.materials?.topics?.title ?? null,
  }));
}
