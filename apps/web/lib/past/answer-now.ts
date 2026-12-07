import "server-only";
import { anthropic } from "@ai-sdk/anthropic";
import { generateText, Output } from "ai";
import { z } from "zod";
import { embedDocuments } from "@/lib/agent/embed";
import { matchSlides } from "@/lib/agent/retrieval";
import { NO_MATCH_SIMILARITY } from "@/lib/agent/tools";
import { must, type adminClient } from "@/lib/supabase/admin";

// A model answer written the first time a question without one is opened (owner, 7 Dec 2026: shared papers give
// their uploader answers straight away, and paying for every question up front would waste most of it). The same
// instructions and checks as the batch answers (ingestion/past_analysis.py, design v2): slides found by the chat's
// search, cited [[s:…]]; anything else in <general>; relevance decides the "from your slides" label.

type Db = ReturnType<typeof adminClient>;

const MODEL = process.env.PAST_ANSWER_MODEL || process.env.CHAT_MODEL || "claude-haiku-5-5";
const USD_PER_MTOK = { input: 0.1, output: 0.5 };
const SLIDES_PER_QUESTION = 8;
const SLIDE_CHARS = 1400;

// Kept in step with INSTRUCTIONS in ingestion/past_analysis.py.
const INSTRUCTIONS = `You prepare exam practice for students at Pan-Atlantic University (PAU). You get one past exam question, the course's topics, and the lecture slides from this year's course that a search found for the question. Return:

1. topics: the order numbers of the 1–3 course topics the question examines, most relevant first. Use the slides' topics as evidence, but judge by what the question asks.

2. relevance: do the slides given here actually teach what this question needs? Judge the content, not shared words.
   - covered: the slides teach what is needed for full marks.
   - partial: they teach some of it; a student would need more.
   - not_covered: they don't teach it, or no slides were given.
   relevance_note: one short sentence saying why.

3. model_answer: one strong answer a student could write in the exam, in Markdown.
   - Size it to the marks: about one developed point per 2 marks (6 marks ≈ 3 developed points, 10 marks ≈ 5), following the command word (define, describe, explain, compare, calculate, sketch…). Use short headings or a numbered list when the question has several parts (i, ii, …).
   - Calculations: numbered steps ("Step 1", "Step 2", …), each with the formula used, the numbers put in and the result, then the final answer in bold with its unit. Code or SQL: a code block. "Draw/sketch": describe the diagram clearly or give a simple text diagram, with every label the question asks for.
   - Citations: every sentence that comes from the slides ends with [[s:SLIDE_KEY]], using only keys of the slides given here, exactly as written.
   - Anything not from the slides (standard knowledge needed for full marks, worked numbers, an example) goes inside a <general> block on its own lines:
     <general>
     ...
     </general>
   - When relevance is not_covered, the whole answer goes in one <general> block (a correct, exam-standard answer from general knowledge).
   - Write it as the answer itself. Never mention searching, "the slides provided", or what was found.

4. marking_scheme: the points an examiner would award, each with its marks, adding up exactly to the question's marks.

5. answer_key and explanation: for a multiple-choice question, the label of the correct option and one sentence explaining it (with a [[s:SLIDE_KEY]] citation if a slide supports it). null for every other type; for those, model_answer carries the answer.`;

const Analysis = z.object({
  topics: z.array(z.number().int()),
  relevance: z.enum(["covered", "partial", "not_covered"]),
  relevance_note: z.string(),
  model_answer: z.string(),
  marking_scheme: z.array(z.object({ point: z.string(), marks: z.number() })),
  answer_key: z.string().nullable(),
  explanation: z.string().nullable(),
});

export interface NowQuestion {
  id: string;
  course_id: string;
  paper_id: string | null;
  number: string;
  text: string;
  marks: number | null;
  type: string;
  options: { label: string; text: string }[] | null;
}

/** Writes and saves the answer; returns the saved columns (or null if it couldn't). */
export async function answerNow(
  db: Db,
  q: NowQuestion,
  stems: string[],
): Promise<{ model_answer: string; marking_scheme: { point: string; marks: number }[]; answer_key: string | null; answer_explanation: string | null; relevance: string; cost: number } | null> {
  const [{ data: course }, { data: paper }, topicsRes] = await Promise.all([
    db.from("courses").select("code, title").eq("id", q.course_id).single(),
    q.paper_id ? db.from("past_papers").select("session, type").eq("id", q.paper_id).single() : Promise.resolve({ data: null }),
    db.from("topics").select("id, topic_order, title").eq("course_id", q.course_id).order("topic_order"),
  ]);
  const topics = (topicsRes.data ?? []) as { id: string; topic_order: number; title: string }[];
  const query = [...stems, q.text].join("\n").slice(0, 4000);
  const [embedding] = await embedDocuments([query]);
  const hits = (await matchSlides(db, { courseId: q.course_id, embedding, query: query.slice(0, 500), k: SLIDES_PER_QUESTION }).catch(() => [])).filter((h) => (h.similarity ?? 0) >= NO_MATCH_SIMILARITY);
  const slides = hits
    .map((s) => `<slide key="${s.slide_key}" topic="${s.topic_title ?? "course-level"}" material="${s.material_title}" kind="${s.material_kind}">\n${(s.chunk_text ?? "").slice(0, SLIDE_CHARS)}\n</slide>`)
    .join("\n\n");
  const prompt = [
    `Course: ${course?.code} ${course?.title}`,
    `Course topics:\n${topics.map((t) => `${t.topic_order}. ${t.title}`).join("\n")}`,
    `Slides:\n${slides || "(no slides matched)"}`,
    `Paper: ${paper ? `${paper.session} ${paper.type}` : "past paper"} · ${q.number} · ${q.marks != null ? `${q.marks} marks` : "marks not printed"} · type: ${q.type}`,
    stems.length ? `Context (the question's stem):\n${stems.join("\n\n")}` : "",
    `Question:\n${q.text}`,
    q.options?.length ? `Options:\n${q.options.map((o) => `${o.label}. ${o.text}`).join("\n")}` : "",
  ]
    .filter(Boolean)
    .join("\n\n");
  let out;
  try {
    out = await generateText({
      model: anthropic(MODEL),
      system: INSTRUCTIONS,
      prompt,
      maxOutputTokens: 4000,
      output: Output.object({ schema: Analysis }),
      providerOptions: { anthropic: { thinking: { type: "disabled" } } },
    });
  } catch (e) {
    console.error("answer-now failed", e);
    return null;
  }
  const a = out.output;
  const cost = ((out.usage.inputTokens ?? 0) * USD_PER_MTOK.input + (out.usage.outputTokens ?? 0) * USD_PER_MTOK.output) / 1e6;
  // The batch checks (past_analysis.py check_analysis): citations only to slides given; covered needs a citation.
  const allowed = new Set(hits.map((h) => h.slide_key));
  let answer = a.model_answer.replace(/\[\[s:([^\]]+)\]\]/g, (m, k: string) => (allowed.has(k) ? m : "")).trim();
  let relevance: string = hits.length ? a.relevance : "not_covered";
  if (relevance === "covered" && !/\[\[s:/.test(answer)) relevance = "partial";
  if (relevance === "not_covered" && !answer.includes("<general>")) answer = `<general>\n${answer}\n</general>`;
  const key = q.type === "mcq" ? a.answer_key : null;
  const saved = {
    model_answer: answer,
    marking_scheme: a.marking_scheme.filter((p) => p.point),
    answer_key: key,
    answer_explanation: q.type === "mcq" ? a.explanation : null,
    relevance,
  };
  must(await db.from("past_questions").update({ ...saved, embedding: JSON.stringify(embedding) }).eq("id", q.id));
  const byOrder = new Map(topics.map((t) => [t.topic_order, t.id]));
  const topicIds = [...new Set(a.topics.map((o) => byOrder.get(o)).filter((x): x is string => !!x))].slice(0, 3);
  if (topicIds.length) await db.from("question_topics").upsert(topicIds.map((t) => ({ question_id: q.id, topic_id: t })), { ignoreDuplicates: true });
  if (hits.length) await db.from("question_slides").upsert(hits.map((h, i) => ({ question_id: q.id, slide_id: h.slide_id, rank: i + 1 })), { ignoreDuplicates: true });
  return { ...saved, cost };
}
