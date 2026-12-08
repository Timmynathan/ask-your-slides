import "server-only";
import { createHash } from "node:crypto";
import { anthropic } from "@ai-sdk/anthropic";
import { generateText, Output } from "ai";
import sharp from "sharp";
import { z } from "zod";
import { embedDocuments } from "@/lib/agent/embed";
import { matchSlides } from "@/lib/agent/retrieval";
import { sendAlert } from "@/lib/alerts";
import { must, type adminClient } from "@/lib/supabase/admin";

// Share a past paper (owner, 7 Dec 2026). A student shares an original exam or test paper for one of their courses
// to help their coursemates. This reads it (Claude, live, like the ingestion's transcription prompt in
// ingestion/past_papers.py), checks it as an AI reviewer would, and stores it:
//   passed   → status 'pending': the uploader practises it at once; everyone else only after the owner approves
//              it on /admin/past-shares (status 'ok').
//   failed   → status 'rejected', with the reason shown to the student. Kept only as a record.
// Answers are written the first time a question is opened (lib/past/answer-now.ts), as for any question
// without one. The page photos stay in private storage, for the owner's review only.

type Db = ReturnType<typeof adminClient>;

export const SHARE_MODEL = process.env.CHAT_MODEL || "claude-haiku-5-5";
export const SHARES_A_DAY = 5;
export const SHARE_MAX_PAGES = 15;
/** Same prices as the chat (lib/agent/run.ts), per million tokens. */
const USD_PER_MTOK = { input: 0.1, output: 0.5 };
/** A question counts as "on this course's slides" when the search finds a slide at least this close. */
const SLIDE_MATCH = 0.4;
/** Share of a paper's questions already in one of the course's papers that makes it a copy. */
const DUPLICATE_SHARE = 0.6;

const QuestionType = z.enum(["define", "explain", "compare", "calculate", "code", "case_study", "mcq", "essay"]);
export const Extraction = z.object({
  document: z.object({
    kind: z.enum(["question_paper", "marking_guide_or_answers", "student_answer_script", "notes_or_slides", "other"]),
    readable: z.enum(["clear", "partly", "unreadable"]),
    summary: z.string(),
  }),
  paper: z.object({
    code_on_paper: z.string().nullable(),
    title_on_paper: z.string().nullable(),
    session_on_paper: z.string().nullable(),
    type: z.enum(["exam", "test", "quiz", "assignment", "other"]).nullable(),
    total_marks: z.number().nullable(),
    duration: z.string().nullable(),
    instructions: z.string().nullable(),
  }),
  questions: z.array(
    z.object({
      number: z.string(),
      parent: z.string().nullable(),
      section: z.string().nullable(),
      text: z.string(),
      marks: z.number().nullable(),
      type: QuestionType,
      options: z.array(z.object({ label: z.string(), text: z.string() })),
      confidence: z.enum(["high", "medium", "low"]),
    }),
  ),
  page_notes: z.array(z.string()),
});
export type Extraction = z.infer<typeof Extraction>;

export const SHARE_PROMPT = (course: { code: string; title: string; aliases: string[] }) => `A student at Pan-Atlantic University (PAU) shared these page(s), saying they are an original past exam or test paper for the course ${course.code} ${course.title}${course.aliases.length ? ` (older codes: ${course.aliases.join(", ")})` : ""}. You are transcribing it so other students can practise with it, and telling the reviewer what it really is.

First, document:
- kind: question_paper (the printed questions set for an exam, test, quiz or assignment; still a question paper when a student has written answers, ticks or notes on it), marking_guide_or_answers (a marking scheme or model answers), student_answer_script (an answer booklet or sheet that is mostly a student's own writing, not the printed question paper), notes_or_slides (lecture notes, slides, a handout, a textbook page), other.
- readable: clear, partly (some questions can't be read), unreadable.
- summary: one plain sentence saying what it is (e.g. "A 2024/25 first-semester exam paper for ACC 404 Financial Management, 3 pages").

Then transcribe the paper. Rules:
- One entry per question and per part. Use "Q1", "Q2" for questions and "Q1a", "Q1b" for parts, whatever style the paper uses. Sub-parts (i), (ii) get their own entry ("Q1a(i)") only when each has its own printed marks; otherwise keep them in the part's text as a list.
- parent: the number of the enclosing entry ("Q1" for "Q1a"), null for top-level questions. section: the section letter, else null.
- text: the entry's own words, verbatim. Don't correct, reword or summarise. A question with parts: its text is only its stem (the scenario, table or instruction before the parts), or "". Tables as Markdown tables; code in fenced code blocks; diagrams as "[Diagram: …]" with every label and value. A word you can't read: "[unreadable]".
- marks: exactly as printed for that entry, else null. Never invent marks.
- type: define, explain, compare, calculate, code, case_study, mcq (put the choices in options with the paper's labels; never answer it), essay. options is [] unless mcq.
- confidence: high (all clearly legible), medium (a few words inferred), low (significant parts uncertain).
- paper: code_on_paper, title_on_paper, session_on_paper (e.g. "2024/2025"), type, total_marks, duration and instructions (the rubric, e.g. "Answer Question ONE and any other three"), as printed, else null.
- Leave out any answers, marking guide or a student's handwriting: never put them in a question's text. Note them in page_notes, with anything else that affected reading (cut-off edges, blur).
If the pages are not a question paper, still fill document honestly and return the questions you can see (or none).`;

export interface ShareCourse {
  id: string;
  code: string;
  title: string;
  aliases: string[];
  code_confirmed: boolean;
}

export interface ShareReport {
  passed: boolean;
  /** The reviewer's verdict for the owner, e.g. "This is the correct past paper for ACC404 Financial Management. Go ahead." */
  verdict: string;
  /** What the student sees when it fails. */
  studentReason: string | null;
  facts: string[];
  summary: string;
  printed: { code: string | null; title: string | null; session: string | null; type: string | null };
  questions: number;
  onSlides: number;
  duplicateOf: string | null;
  pageNotes: string[];
}

const normCode = (s: string | null | undefined) => (s ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "");
const words = (s: string) => new Set(s.toLowerCase().replace(/&/g, " and ").split(/[^a-z0-9]+/).filter((w) => w.length > 2 && !["and", "the", "for", "introduction", "principles"].includes(w)));
/** How alike two titles are: shared words over all words (0-1). "Strategic Financial Management" against
 *  "Financial Management" is 0.67: close, but another course (the ACC404 papers that were FIN 401, 7 Dec 2026). */
export function titleOverlap(printed: string | null, course: string): number {
  if (!printed) return 0;
  const a = words(printed.replace(/\b(I{1,3}|IV|V|1|2|3)\b/g, (m) => ` num${m}`));
  const b = words(course.replace(/\b(I{1,3}|IV|V|1|2|3)\b/g, (m) => ` num${m}`));
  if (!a.size || !b.size) return 0;
  let both = 0;
  for (const w of b) if (a.has(w)) both++;
  return both / new Set([...a, ...b]).size;
}
/** Same course by title: renumbered courses keep their title. */
const SAME_TITLE = 0.85;
/** Clearly another course by title, even with this course's code (PAU reuses codes: ACC401 "Corporate Reporting and Ethics"). */
const OTHER_TITLE = 0.34;
const normText = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim().slice(0, 120);

/** The AI reviewer's decision, from what was read and checked (no model call). */
export function review(course: ShareCourse, x: Extraction, onSlides: number, duplicateOf: string | null): ShareReport {
  const name = `${course.code} ${course.title}`;
  const printed = { code: x.paper.code_on_paper, title: x.paper.title_on_paper, session: x.paper.session_on_paper, type: x.paper.type };
  const qs = x.questions.filter((q) => q.text.trim() || q.parent === null);
  const asked = qs.length;
  const known = [course.code, ...course.aliases].map(normCode);
  const codeMatch = !!printed.code && known.includes(normCode(printed.code));
  const overlap = titleOverlap(printed.title, course.title);
  const titleMatch = overlap >= SAME_TITLE;
  const titleOther = !!printed.title && overlap < OTHER_TITLE;
  const coverage = asked ? onSlides / asked : 0;
  const facts = [
    `Printed on the paper: ${[printed.code, printed.title].filter(Boolean).join(" · ") || "no course code or title"}${printed.session ? ` · ${printed.session}` : ""}${printed.type ? ` ${printed.type}` : ""}`,
    `${asked} question${asked === 1 ? "" : "s"} read${x.document.readable === "clear" ? " clearly" : x.document.readable === "partly" ? " (some parts hard to read)" : ""}; ${onSlides} of them match this course's slides`,
    duplicateOf ? `Most questions are already in our ${duplicateOf}` : "Not a copy of a paper we already have",
  ];
  const fail = (verdict: string, studentReason: string): ShareReport => ({ passed: false, verdict, studentReason, facts, summary: x.document.summary, printed, questions: asked, onSlides, duplicateOf, pageNotes: x.page_notes });
  if (x.document.kind !== "question_paper") {
    const what = { marking_guide_or_answers: "a marking guide or answers", student_answer_script: "someone's answer script", notes_or_slides: "notes or slides", other: "not an exam or test paper" }[x.document.kind];
    return fail(`Not a question paper: it looks like ${what}.`, `This looks like ${what}, not the question paper itself. Share the paper with the printed questions.`);
  }
  if (x.document.readable === "unreadable" || asked === 0) return fail("Couldn't read any questions.", "We couldn't read the questions. Retake the photos in good light, flat and close, and try again.");
  if (printed.code && !codeMatch && !titleMatch) {
    return fail(`Prints ${printed.code}${printed.title ? ` ${printed.title}` : ""}: another course, not ${name}.`, `This paper prints ${printed.code}${printed.title ? ` (${printed.title})` : ""}, not ${course.code} ${course.title}. Share it under the course it belongs to.`);
  }
  if (codeMatch && titleOther) {
    return fail(`Prints ${printed.code} but the title "${printed.title}": PAU may have used this code for another course.`, `This paper has the code ${printed.code} but the title "${printed.title}", which isn't ${course.title}. It may be another course that used the same code.`);
  }
  if (!printed.code && printed.title && !titleMatch) {
    return fail(`Prints "${printed.title}": probably not ${name}.`, `This paper is titled "${printed.title}", which isn't ${course.title}. Share it under the course it belongs to.`);
  }
  if (duplicateOf) return fail(`We already have this paper (${duplicateOf}).`, `Thanks! We already have this paper (${duplicateOf}).`);
  if (x.document.readable === "partly" && qs.filter((q) => q.confidence === "low").length > asked / 2) {
    return fail("Too much of it is hard to read.", "Some pages are too hard to read. Retake them in good light, flat and close, and try again.");
  }
  if (!printed.code && !printed.title && coverage < 0.5) {
    return fail(`Prints no course code or title, and only ${onSlides} of ${asked} questions match the slides: can't confirm it's ${name}.`, `We couldn't confirm this paper is for ${course.code}: it doesn't print the course, and most questions don't match its slides.`);
  }
  const why = codeMatch ? `It prints ${printed.code}${printed.title ? ` ${printed.title}` : ""}` : titleMatch ? `It prints the course title${printed.code ? ` (code ${printed.code}, probably renumbered)` : ""}` : "It prints no course code or title, but its questions match this course's slides";
  return { passed: true, verdict: `This is the correct past paper for ${name}. Go ahead. (${why}.)`, studentReason: null, facts, summary: x.document.summary, printed, questions: asked, onSlides, duplicateOf, pageNotes: x.page_notes };
}

/** The pages as the model reads them: photos shrunk to 1,600 px (enough for print), PDFs as they are. */
async function pageParts(db: Db, paths: string[]): Promise<{ parts: ({ type: "image"; image: Buffer; mediaType: string } | { type: "file"; data: Buffer; mediaType: string })[]; hash: string }> {
  const hash = createHash("sha256");
  const parts = [];
  for (const p of paths) {
    const { data, error } = await db.storage.from("uploads").download(p);
    if (error || !data) throw new Error(`couldn't read ${p}`);
    const buf = Buffer.from(await data.arrayBuffer());
    hash.update(buf);
    if (p.endsWith(".pdf")) parts.push({ type: "file" as const, data: buf, mediaType: "application/pdf" });
    else parts.push({ type: "image" as const, image: await sharp(buf).rotate().resize({ width: 1600, height: 1600, fit: "inside", withoutEnlargement: true }).jpeg({ quality: 82 }).toBuffer(), mediaType: "image/jpeg" });
  }
  return { parts, hash: hash.digest("hex") };
}

const SESSION = /^(\d{4})\s*[/\-–]\s*(\d{2,4})$/;
function sessionOf(printed: string | null, fallback: string): string {
  const m = printed?.trim().match(SESSION);
  if (!m) return fallback;
  const end = m[2].length === 2 ? `${m[1].slice(0, 2)}${m[2]}` : m[2];
  return Number(end) === Number(m[1]) + 1 ? `${m[1]}/${end}` : fallback;
}

/** For each question, the index of the entry it belongs to (null for top-level). A part points at the nearest
 *  earlier entry with its parent's number, preferring the same section, so two sections' "Q1"s stay apart. */
export function parentIndexes(qs: { number: string; parent: string | null; section: string | null }[]): (number | null)[] {
  return qs.map((q, i) => {
    if (!q.parent) return null;
    let any: number | null = null;
    for (let j = i - 1; j >= 0; j--) {
      if (qs[j].number !== q.parent) continue;
      if (qs[j].section === q.section) return j;
      any ??= j;
    }
    return any;
  });
}

/** Reads, checks and stores one shared paper. Returns the stored paper's id and the report. */
export async function processShare(
  db: Db,
  args: { id: string; userId: string; course: ShareCourse; paths: string[]; session: string; type: "exam" | "test"; studentLabel: string },
): Promise<{ paperId: string; report: ShareReport; cost: number }> {
  const { parts, hash } = await pageParts(db, args.paths);
  const read = await generateText({
    model: anthropic(SHARE_MODEL),
    maxOutputTokens: 16000,
    messages: [{ role: "user", content: [...parts, { type: "text", text: SHARE_PROMPT(args.course) }] }],
    output: Output.object({ schema: Extraction }),
    providerOptions: { anthropic: { thinking: { type: "disabled" } } },
  });
  const x = read.output;
  let cost = ((read.usage.inputTokens ?? 0) * USD_PER_MTOK.input + (read.usage.outputTokens ?? 0) * USD_PER_MTOK.output) / 1e6;

  // Each question with its stem, as searched and embedded. A question with parts may have no words of its own:
  // it gets no embedding (Voyage refuses empty text; the MCM215 share that failed on 8 Dec 2026).
  const parents = parentIndexes(x.questions);
  const full = (i: number) => {
    const stems: string[] = [];
    let p = parents[i];
    for (let guard = 0; p !== null && guard < 4; guard++, p = parents[p]) if (x.questions[p].text.trim()) stems.unshift(x.questions[p].text);
    return [...stems, x.questions[i].text].join("\n").trim().slice(0, 3000);
  };
  const texts = x.questions.map((_, i) => full(i));
  const filled = texts.map((t, i) => ({ t, i })).filter(({ t }) => t);
  const embedded = filled.length ? await embedDocuments(filled.map(({ t }) => t)) : [];
  const vectors: (number[] | null)[] = texts.map(() => null);
  filled.forEach(({ i }, k) => (vectors[i] = embedded[k]));

  // On this course's slides? (the same search the chat uses)
  let onSlides = 0;
  const leaves = x.questions.map((q, i) => ({ q, i })).filter(({ q, i }) => q.text.trim() && vectors[i]);
  await Promise.all(
    leaves.map(async ({ i }) => {
      const hits = await matchSlides(db, { courseId: args.course.id, embedding: vectors[i]!, query: texts[i].slice(0, 500), k: 3 }).catch(() => []);
      if (hits.some((h) => (h.similarity ?? 0) >= SLIDE_MATCH)) onSlides++;
    }),
  );

  // A copy of a paper we have (any status but rejected)?
  let duplicateOf: string | null = null;
  const theirs = new Set(x.questions.filter((q) => q.text.trim().length > 30).map((q) => normText(q.text)));
  if (theirs.size) {
    const existing = must(
      await db.from("past_questions").select("text, past_papers!inner(session, type, status)").eq("course_id", args.course.id).neq("past_papers.status", "rejected").limit(3000),
    ) as unknown as { text: string; past_papers: { session: string; type: string } }[];
    const hits = new Map<string, number>();
    for (const e of existing) if (theirs.has(normText(e.text))) hits.set(`${e.past_papers.session} ${e.past_papers.type}`, (hits.get(`${e.past_papers.session} ${e.past_papers.type}`) ?? 0) + 1);
    const [best] = [...hits].sort((a, b) => b[1] - a[1]);
    if (best && best[1] / theirs.size >= DUPLICATE_SHARE) duplicateOf = best[0].replace(/^(\d{4})\/\d{2}(\d{2})/, "$1/$2");
  }

  const report = review(args.course, x, onSlides, duplicateOf);
  const type = x.paper.type === "exam" || x.paper.type === "test" || x.paper.type === "quiz" || x.paper.type === "assignment" ? x.paper.type : args.type;
  must(
    await db.from("past_papers").insert({
      id: args.id,
      course_id: args.course.id,
      session: sessionOf(x.paper.session_on_paper, args.session),
      type,
      code_on_paper: x.paper.code_on_paper,
      instructions: x.paper.instructions,
      total_marks: x.paper.total_marks,
      duration: x.paper.duration,
      pages: args.paths.length,
      scanned: true,
      source_file: `shares/${args.id}`,
      file_hash: hash,
      status: report.passed ? "pending" : "rejected",
      uploaded_by: args.userId,
      extraction_model: SHARE_MODEL,
      share: { report, paths: args.paths, cost, student: args.studentLabel, at: new Date().toISOString() },
    }),
  );

  if (report.passed) {
    // Questions in order, parents first so parts can point at them. One id per entry, not per number: Sections A
    // and B can both have a "Q1" (the MCM215 share whose questions failed to save, 8 Dec 2026).
    const ids = x.questions.map(() => crypto.randomUUID());
    const saved = await db.from("past_questions").insert(
      x.questions.map((q, i) => ({
        id: ids[i],
        course_id: args.course.id,
        paper_id: args.id,
        origin: "past_paper",
        number: q.number,
        parent_id: parents[i] === null ? null : ids[parents[i]!],
        section: q.section,
        text: q.text,
        marks: q.marks,
        type: q.type,
        options: q.type === "mcq" ? q.options : null,
        extraction_confidence: q.confidence,
        embedding: vectors[i] ? JSON.stringify(vectors[i]) : null,
        sort_order: i,
      })),
    );
    if (saved.error) {
      // No paper without its questions: the student is told to try again, and a retry starts clean.
      await db.from("past_papers").delete().eq("id", args.id);
      throw new Error(`DB: ${saved.error.message} (${saved.error.code})`);
    }
    await sendAlert(db, {
      kind: "paper",
      subject: `Shared past paper: ${args.course.code} (${report.questions} questions)`,
      lines: [`${args.studentLabel} shared a past paper for ${args.course.code} ${args.course.title}.`, "", `AI review: ${report.verdict}`, ...report.facts.map((f) => `· ${f}`), "", "Only they can see it until you approve it."],
      link: { label: "Review it", path: "/admin/past-shares" },
      dedupeKey: `paper-${args.id}`,
    }).catch(() => false);
  }
  cost = Number(cost.toFixed(6));
  return { paperId: args.id, report, cost };
}
