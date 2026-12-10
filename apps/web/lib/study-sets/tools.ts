// Study tools (new version, 10 Dec 2026; flag study_tools): notes, flashcards and a quiz from a study set's
// files, made in the background after one click. The model gets every page's read text (trimmed evenly when
// a set is very long) with its key (F1-12) and returns structured output; every page reference is checked
// against the pages it was given, and unknown ones are dropped before saving.
import "server-only";
import { anthropic } from "@ai-sdk/anthropic";
import { generateText, Output } from "ai";
import { z } from "zod";
import { noteFailure } from "@/lib/alerts";
import { CHAT_MODEL } from "@/lib/agent/run";
import type { adminClient } from "@/lib/supabase/admin";
import { pageKey } from "./keys";
import type { SetFile } from "./retrieval";

type Db = ReturnType<typeof adminClient>;

export type ToolKind = "notes" | "flashcards" | "quiz";
export const TOOL_KINDS: ToolKind[] = ["notes", "flashcards", "quiz"];

const USD_PER_MTOK = { input: 0.1, output: 0.5 };
/** About 40,000 tokens of page text at most; longer sets are trimmed evenly per page. */
export const MAX_SOURCE_CHARS = 160_000;
export { STALE_GENERATING_MS } from "./tool-status";

export interface SourcePage {
  key: string;
  file: SetFile;
  page: number;
  text: string;
}

/** A cited page, as the answer view and page viewer need it. */
export interface ToolCitation {
  slide_key: string;
  material_title: string;
  material_kind: "notes";
  slide_number: number;
  file_id: string;
  page: number;
  hash: string;
}

// ── Output shapes (what the model returns; also what is stored, after the page check) ─────────────────────
const Pages = z.array(z.string()).max(12).describe('Keys of the pages this comes from, e.g. ["F1-12"]');
export const NotesSchema = z.object({
  title: z.string().max(300),
  sections: z
    .array(
      z.object({
        heading: z.string().max(300),
        points: z.array(z.object({ text: z.string().max(2000), pages: Pages })).min(1).max(40),
      }),
    )
    .min(1)
    .max(40),
});
export const FlashcardsSchema = z.object({
  cards: z.array(z.object({ front: z.string().max(1000), back: z.string().max(2000), pages: Pages })).min(1).max(40),
});
export const QuizSchema = z.object({
  questions: z
    .array(
      z.object({
        question: z.string().max(1500),
        options: z.array(z.string().max(800)).describe("Exactly 4 options"),
        answer: z.number().int().describe("Index (0-3) of the correct option"),
        explanation: z.string().max(2000),
        pages: Pages,
      }),
    )
    .min(1)
    .max(30),
});
export type Notes = z.infer<typeof NotesSchema>;
export type Flashcards = z.infer<typeof FlashcardsSchema>;
export type Quiz = z.infer<typeof QuizSchema>;

const COMMON = `You make study material for a student from their own course files (slides, notes, handouts, photos of notes). Use only what the pages say: never add facts from elsewhere. Write in plain, clear English for a university student revising for an exam. Each page is given with its key, such as F1-12 (file 1, page 12); give the keys of the pages each item comes from. Skip title, contact, outline and reference pages. Maths in LaTeX between $…$.`;

const ASK: Record<ToolKind, string> = {
  notes: `Write revision notes covering every main idea of these files, in the order they are taught: a short title, then sections with a heading each (one per topic or lecture part) and short points (one idea per point, in your own words, keeping the files' terms, definitions, formulas and list items). Aim for notes a student could revise from in 10 minutes.`,
  flashcards: `Make 12 flashcards on the most important ideas, spread across all the files: a short question or term on the front, a clear answer on the back (one or two sentences, or a short list). Mix definitions, "why" and "how" questions, comparisons and steps.`,
  quiz: `Make an {N}-question multiple-choice quiz, spread across all the files. Each question has 4 options, exactly one correct; the wrong options are plausible (common mix-ups), not silly. Vary the correct option's position. Include questions that test understanding and application, not only recall. Give a one or two sentence explanation of why the answer is right.`,
};

/** Every ready page of the files, trimmed evenly so the total stays under MAX_SOURCE_CHARS. */
export async function sourcePages(db: Db, files: SetFile[]): Promise<SourcePage[]> {
  const reads = await Promise.all(
    files.map(async (file) => {
      const { data } = await db.from("study_reads").select("page_text").eq("content_hash", file.content_hash).single();
      return ((data?.page_text ?? []) as { page: number; text: string }[]).map((p) => ({ key: pageKey(file.n, p.page), file, page: p.page, text: p.text.trim() }));
    }),
  );
  const pages = reads.flat().filter((p) => p.text && !/^\[no text\]$/i.test(p.text));
  const total = pages.reduce((n, p) => n + p.text.length, 0);
  if (total <= MAX_SOURCE_CHARS) return pages;
  const each = Math.max(300, Math.floor(MAX_SOURCE_CHARS / pages.length));
  return pages.map((p) => ({ ...p, text: p.text.length > each ? `${p.text.slice(0, each)}…` : p.text }));
}

export const MAX_CARDS = 20;
export const MAX_QUESTIONS = 10;

/** The options in a random order (models put the right answer in the same place most of the time). */
export function shuffleOptions<Q extends { options: string[]; answer: number }>(q: Q, random: () => number = Math.random): Q {
  const order = q.options.map((_, i) => i);
  for (let i = order.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [order[i], order[j]] = [order[j], order[i]];
  }
  return { ...q, options: order.map((i) => q.options[i]), answer: order.indexOf(q.answer) };
}

/** Only keys of pages the model was given; duplicates removed. */
export function keepKnown(keys: string[], known: Set<string>): string[] {
  return [...new Set(keys.map((k) => k.trim().toUpperCase()).filter((k) => known.has(k)))];
}

/** The model's output with unknown page keys removed, and the cited pages for the viewer. */
export function checkPages<T extends Notes | Flashcards | Quiz>(kind: ToolKind, out: T, pages: SourcePage[], random: () => number = Math.random): { content: T; citations: ToolCitation[] } {
  const byKey = new Map(pages.map((p) => [p.key, p]));
  const known = new Set(byKey.keys());
  const used = new Set<string>();
  const fix = (keys: string[]) => {
    const k = keepKnown(keys, known).slice(0, 4);
    k.forEach((x) => used.add(x));
    return k;
  };
  let content: T;
  if (kind === "notes") {
    const n = out as Notes;
    content = { ...n, sections: n.sections.map((s) => ({ ...s, points: s.points.map((p) => ({ ...p, pages: fix(p.pages) })) })) } as T;
  } else if (kind === "flashcards") {
    const f = out as Flashcards;
    content = { cards: f.cards.slice(0, MAX_CARDS).map((c) => ({ ...c, pages: fix(c.pages) })) } as T;
  } else {
    const q = out as Quiz;
    content = {
      questions: q.questions
        .filter((x) => x.options.length === 4 && Number.isInteger(x.answer) && x.answer >= 0 && x.answer <= 3)
        .slice(0, MAX_QUESTIONS)
        .map((x) => ({ ...shuffleOptions(x, random), pages: fix(x.pages) })),
    } as T;
  }
  const citations = [...used].map((k) => {
    const p = byKey.get(k)!;
    return { slide_key: k, material_title: p.file.title, material_kind: "notes" as const, slide_number: p.page, file_id: p.file.id, page: p.page, hash: p.file.content_hash };
  });
  return { content, citations };
}

/** Notes as Markdown with [[s:KEY]] chips after each point (rendered by the answer view). */
export function notesMarkdown(n: Notes): string {
  return [
    `## ${n.title}`,
    ...n.sections.map((s) => [`### ${s.heading}`, ...s.points.map((p) => `- ${p.text}${p.pages.length ? ` ${p.pages.map((k) => `[[s:${k}]]`).join(" ")}` : ""}`)].join("\n")),
  ].join("\n\n");
}

const SCHEMAS = { notes: NotesSchema, flashcards: FlashcardsSchema, quiz: QuizSchema } as const;

/** quizQuestions: the quiz's length (8; the first-file welcome pack asks for 5). */
export async function makeStudyTool(db: Db, outputId: string, kind: ToolKind, set: { title: string }, files: SetFile[], opts: { quizQuestions?: number } = {}): Promise<void> {
  try {
    const pages = await sourcePages(db, files);
    if (!pages.length) throw new Error("No text in these files yet.");
    const source = pages.map((p) => `<page key="${p.key}" file="${p.file.title}">\n${p.text}\n</page>`).join("\n\n");
    const { output, usage } = await generateText({
      model: anthropic(CHAT_MODEL),
      system: COMMON,
      messages: [{ role: "user", content: `Course: ${set.title}\n\n${source}\n\n${ASK[kind].replace("{N}", String(opts.quizQuestions ?? 8))}` }],
      output: Output.object({ schema: SCHEMAS[kind] as z.ZodType<Notes | Flashcards | Quiz> }),
      maxOutputTokens: kind === "notes" ? 8000 : 5000,
      providerOptions: { anthropic: { thinking: { type: "disabled" } } },
    });
    const { content, citations } = checkPages(kind, output, pages);
    if (kind === "quiz" && opts.quizQuestions) (content as Quiz).questions = (content as Quiz).questions.slice(0, opts.quizQuestions);
    const cost = ((usage.inputTokens ?? 0) * USD_PER_MTOK.input + (usage.outputTokens ?? 0) * USD_PER_MTOK.output) / 1e6;
    await db
      .from("study_outputs")
      .update({
        status: "ready",
        content: { ...content, citations, ...(kind === "notes" ? { markdown: notesMarkdown(content as Notes) } : {}) },
        model: CHAT_MODEL,
        cost_usd: Number(cost.toFixed(6)),
        error: null,
        updated_at: new Date().toISOString(),
      })
      .eq("id", outputId);
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    console.error("makeStudyTool failed", outputId, kind, message);
    await noteFailure(db, "chat", e).catch(() => null);
    await db.from("study_outputs").update({ status: "failed", error: "Couldn't make this. Try again.", updated_at: new Date().toISOString() }).eq("id", outputId);
  }
}
