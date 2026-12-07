import "server-only";
import { dropSelfRemarks, editOpening, OPENING_EDITOR_ON, openingPieces } from "./opening-editor";
import { anthropic } from "@ai-sdk/anthropic";
import { isStepCount, streamText, type ModelMessage, type TextStreamPart, type ToolSet } from "ai";
import { citedKeys, createCitationFilter } from "./citations";
import { supportsClaim } from "./support";
import { CORE_INSTRUCTIONS, TURN_REMINDER, chatContext, partnerContext } from "./prompt";
import { LOOKUP_LOG_NAME, LOOKUPS_PER_DAY, lookupsToday, lookupsTodayFor, buildTools, getMaterialPages, listTopics, loadEarlierSlides, materialKey, newContext, NO_MATCH_SIMILARITY, searchSlides, viewSlides, type AgentContext, type Citation } from "./tools";
import { ASKS_VISUAL, pictureSlides } from "./slide-images";
import { PROMPT_VERSION } from "./prompt-version";
import { decideLookup, researchBackground, researchTopic } from "./background-research";
import { WEB_SEARCHES_A_DAY, type PlanId } from "@/lib/plans/config";
import { adminClient, must } from "@/lib/supabase/admin";
import { parseSlideKey } from "@/lib/study/course-code";
import { siteName } from "@/lib/study/format";

export const CHAT_MODEL = process.env.CHAT_MODEL || "claude-haiku-5-5";
/** Chips for slides shown in earlier answers of this chat (owner, 3 Dec 2026). false = only slides opened this turn. */
export const REUSE_EARLIER_SLIDES = true;
export const HISTORY_LIMIT = 20; // PRD §10.6 (was 12; owner, 23 Nov 2026: longer chats kept losing the thread)
export const HISTORY_MAX_CHARS = 60_000; // about 15k tokens: a chat of long answers drops its oldest turns first
const MAX_STEPS = 6; // a search, a follow-up search or reads, and the answer
const MAX_STEPS_PAPER = 9; // a photographed paper: a search or two per question before the answer
const MEMORY_AID_TOPICS = 16; // whole-course memory aids: topics searched up front (4 slides each)
const MAX_STEPS_CALCULATION = 10; // plus calculate (sometimes twice, after a fix) and optimize
// Room to teach, not just restate the slides. 4000 since 25 Nov 2026: five practice questions, each with its
// answer and explanation (now behind "Show answer"), were cut short at 2000. A ceiling only: an ordinary
// answer still runs ~600–1,000 tokens, and only the tokens written are paid for.
const MAX_OUTPUT_TOKENS = 4000;
const MAX_OUTPUT_TOKENS_SUMMARY = 12000; // once the agent has read whole materials (3000, then 6000, cut summaries short)
// "Explain every slide" (owner, 21 Nov 2026, after a student's 35-slide walkthroughs stopped at slide
// ~19 four times in a row): the whole deck in one answer. ~32K tokens is ~24K words, a full deck in
// depth; Haiku writes it in about 3 minutes (the route allows 5). It only costs what is written.
const MAX_OUTPUT_TOKENS_WALKTHROUGH = 32000;
const WALKTHROUGH_PAGES = 120; // pages read before a walkthrough (40 per call)
const MAX_SPLIT_QUESTIONS = 6; // numbered questions searched one by one (each with fewer results)
const NAMED_TOPIC_PAGES = 60; // pages read when the student names other topics of the course
const MAX_NAMED_TOPICS = 3;
const SPLIT_SEARCH_RESULTS = 5;
/** Slides taught in one "every slide" / "missed class" answer; "keep going" gives the next ones (owner, 3 Dec 2026). */
export const SLIDES_PER_ANSWER = 20;
/** The note for a lecture longer than one answer: only these slides were read; the rest come with "keep going". */
export function chunkLine(total: number): string {
  return `This lecture has ${total} slides in all; only the first ${SLIDES_PER_ANSWER} or so are given to you, on purpose, so each gets full teaching. Teach exactly those, in full depth, and end with one line: "Say *keep going* for the rest of the slides." Don't mention that the others weren't given.`;
}
const MISSED_CLASS_PAGES = 80; // pages read before "explain like I missed class" (about 1 US cent more)
/** Below this best similarity, the first search found little (a second look is offered). */
const WEAK_MATCH = 0.42;
// Claude Haiku 5.5, prompts <= 100K tokens (check the provider page before launch).
const USD_PER_MTOK = { input: 0.1, output: 0.5, cacheRead: 0.01, cacheWrite: 0.125 };


export interface ChatTurn {
  userId: string;
  conversationId: string;
  courseId: string;
  courseCode: string;
  courseTitle: string;
  /** false: the code is a placeholder (IOH-ETHICS); the course is named by its title only. */
  courseCodeConfirmed?: boolean;
  /** course.yaml calculation_heavy: calculate/optimize tools, calculation rules, more steps. */
  calculationHeavy?: boolean;
  department?: string | null;
  topicId: string | null;
  topicTitle: string | null;
  userMessage: string;
  /** Photos sent with this question (data URLs), shown to the model with it. */
  images?: string[];
  history: ModelMessage[];
  /** Study partner's voice (lib/partners.ts) and the student's first name, if known. */
  partnerVoice?: string | null;
  studentName?: string | null;
  /** Full name from a firstname.lastname@pau.edu.ng email (student-name.ts), for documents only. */
  studentFullName?: string | null;
  assistantMessageId: string;
  /** The saved question this turn answers. If the student edits it (deleting it) before the
   *  answer finishes, the stale answer is not saved. */
  userMessageId?: string;
  startedAt: number;
  abortSignal?: AbortSignal;
  /** "Ask about this…" from the viewer: this exact slide/section/code part (a key of this course). */
  focusSlide?: string;
  /** What the student's plan doesn't allow (PRD F12), for the model. */
  planNote?: string | null;
  /** Gives back what the plan gate took when the turn produced nothing. */
  refund?: () => Promise<void>;
  /** The chat box's "Search the web" switch was on (owner, 2 Dec 2026). */
  web?: boolean;
  /** Progress of a web search, shown while the student waits ("Searching the web for …", "Read …"). */
  onStatus?(status: WebStatus): void;
  /** The student's plan, for the daily web-search limit (WEB_SEARCHES_A_DAY). */
  plan?: PlanId;
}

export type WebStatus = { stage: "searching"; about: string } | { stage: "read"; sites: string[] };

/** What the answer took from the web, for the line under it: the pages, or why it didn't search. */
export type WebUse = { sources: { title: string; url: string }[] } | { skipped: "limit" | "paused" | "none" } | null;

/** Last in the instructions on a web turn, where it weighs most (owner's test, 2 Dec 2026: "give me an example of complex
 *  algorithms" opened with what the slides don't contain, then the slide's own line, before any example). */
const BEYOND_REMINDER =
  "This reply uses the background notes above (they are for you only: never mention them, the web, or where anything came from, except through the [[w:N]] markers). Your first sentence answers the student's question itself (for \"give me an example of X\", it names and starts explaining an example). Never open with, or anywhere say, what the slides do or don't contain or cover (not \"The slides don't define…\", \"Your slides don't give examples…\", \"Your slides mention…, but…\"; write \"An algorithm is complex when…\" or \"A classic example is…\" instead), and never point out gaps, wording or imprecision in the slides. Keep every [[s:…]] citation outside <general> blocks, and end each fact from the web notes with its [[w:N]].";

/** "Search the web" on, but the student asks about their own slides ("is X in my notes?"): the slides answer that,
 *  checked properly and cited, then the web adds what they don't cover. */
const SLIDES_THEN_WEB_REMINDER =
  "This turn is about the student's own slides, so answer from the slides first, exactly as you would without the web: explain the slide, lecture, topic or question they name in full, with [[s:…]] citations; when they ask whether or where something is covered, say where (lecture and slide) or, only after checking the lecture list and reading any lecture whose title could cover it, that the slides don't cover it, naming the closest material that does relate. Then explain the topic beyond the slides from the background notes in a <general> block starting \"**From the web:**\", each fact ending with its [[w:N]]. Never put [[s:…]] inside a <general> block. Never mention searching, the web or sources in words.";

export interface TurnSummary {
  citations: Citation[];
  fallback: { topic: string; used: boolean } | null;
  web: WebUse;
}

/** Earlier answers go back to the model with their citation markers intact. Stripping them made
 *  the model believe it had answered without searching (seen in agent-check). A stale key can't
 *  leak through: a citation is valid only for a slide opened this turn, or one an earlier answer
 *  showed whose sentence passes the support check (loadEarlierSlides). */
export function historyText(content: string): string {
  return content;
}

/** The server's first search: the question, plus the previous question for short follow-ups
 *  ("how is that different from a hash index?", "c", "next one"). */
/** "Explain the code(s) / scripts / notebooks / practicals (in this topic / course)". */
export function asksForCodeOverview(message: string): boolean {
  const m = message.toLowerCase();
  return /\b(codes?|scripts?|notebooks?|practicals?|programs?)\b/.test(m) &&
    /\b(this topic|the topic|this course|the course|this week|all( the)?|each|every|in here)\b/.test(m) &&
    !/\b(line|lines|cell|cells)\s+\d/.test(m); // a specific line/cell is a normal question
}

const MAX_CODE_PAGES = 30; // across all files read for a code overview (scripts are 1 part each; notebooks more)

/** Real past-paper questions from this course, as a style guide for made questions (owner, 7 Dec 2026: quiz and
 *  practice questions felt cheap, "simple list and explain"; questions shaped like the lecturer's own exams are the
 *  app's edge). The topic's questions first, else the course's; never definitions or ones from papers still under
 *  review; at most one per paper, different kinds where possible. Shown to the model only, never to copy. */
export const PAST_STYLE_EXAMPLES = 3;
async function pastStyleExamples(db: ReturnType<typeof adminClient>, courseId: string, topicId: string | null): Promise<string[]> {
  try {
    let ids: string[] | null = null;
    if (topicId) {
      const linked = await db.from("question_topics").select("question_id").eq("topic_id", topicId).limit(300);
      ids = ((linked.data ?? []) as { question_id: string }[]).map((r) => r.question_id);
    }
    const pick = async (only: string[] | null) => {
      let q = db.from("past_questions").select("text, marks, type, paper_id").eq("course_id", courseId).neq("type", "define").in("relevance", ["covered", "partial"]).limit(300);
      if (only) q = q.in("id", only.slice(0, 300));
      const rows = ((await q).data ?? []) as { text: string; marks: number | null; type: string; paper_id: string }[];
      const okPapers = new Set(
        (((await db.from("past_papers").select("id").in("id", [...new Set(rows.map((r) => r.paper_id))]).eq("status", "ok")).data ?? []) as { id: string }[]).map((p) => p.id),
      );
      const usable = rows.filter((r) => okPapers.has(r.paper_id) && r.text.length >= 60 && r.text.length <= 700);
      // Longest-first gives the fuller, exam-shaped questions; then one per paper and per kind.
      usable.sort((a, b) => b.text.length - a.text.length);
      const out: typeof usable = [];
      const papers = new Set<string>();
      const kinds = new Set<string>();
      for (const pass of [true, false]) {
        for (const r of usable) {
          if (out.length >= PAST_STYLE_EXAMPLES || out.includes(r) || papers.has(r.paper_id) || (pass && kinds.has(r.type))) continue;
          out.push(r);
          papers.add(r.paper_id);
          kinds.add(r.type);
        }
      }
      return out.map((r) => `${r.text.trim()}${r.marks ? ` (${r.marks} marks)` : ""}`);
    };
    const fromTopic = ids?.length ? await pick(ids) : [];
    return fromTopic.length ? fromTopic : await pick(null);
  } catch {
    return [];
  }
}

/** The practical (scripts, notebooks) materials of a topic, or of the course in a whole-course chat,
 *  in teaching order, within a page budget. */
async function practicalMaterials(db: ReturnType<typeof adminClient>, courseId: string, topicId: string | null) {
  let q = db.from("materials").select("material_order, page_count").eq("course_id", courseId).eq("kind", "practical").order("material_order");
  if (topicId) q = q.eq("topic_id", topicId);
  const rows = must(await q) as { material_order: number; page_count: number }[];
  const out: { material_order: number; pages: number }[] = [];
  let budget = MAX_CODE_PAGES;
  for (const r of rows) {
    if (budget <= 0) break;
    const pages = Math.min(r.page_count, budget);
    out.push({ material_order: r.material_order, pages });
    budget -= pages;
  }
  return out;
}

/** The student names a presentation, a group's work, a brief or a template (PRD F11). */
export function asksForOtherMaterial(message: string): boolean {
  return /\b(presentations?|group\s*\d+|groups?['’]s?\s+(work|slides)|briefs?|templates?|handouts?)\b/i.test(message);
}

/** A message that leans on the previous one ("why?", "how is that different…", "more", "scope",
 *  "yes please"), as opposed to a new question of its own ("components of project charter"). Only
 *  these get the previous question added to the server's first search: adding it to a new
 *  question pulled the search towards the old topic (owner's answer review, 21 Nov 2026). */
export function refersBack(message: string): boolean {
  const m = message.trim();
  const words = m.split(/\s+/).filter(Boolean).length;
  if (words <= 3 && !/\b(what|define|explain|meaning)\b/i.test(m)) return true;
  if (m.length >= 120) return false;
  return /\b(it|its|that|this|these|those|they|them|their|same|again|more|another|other|else|above|previous|earlier|last|why|example|examples|instead|also|too|then)\b|^(and|but|so|what about|how about|ok|okay|yes|no)\b/i.test(m);
}

/** "5" or "b" after an answer with a numbered or lettered list: the item the student picked. */
export function pickedItem(message: string, previous: string): string | null {
  const pick = message.trim().match(/^(?:option\s+|number\s+|no\.?\s*)?\(?([0-9]{1,2}|[a-h])\)?[.)]?$/i);
  if (!pick) return null;
  const want = pick[1].toLowerCase();
  for (const line of previous.split("\n")) {
    const m = line.match(/^\s*(?:[-*]\s+)?(?:\*\*)?\(?([0-9]{1,2}|[a-h])[.)](?:\*\*)?\s+(.+)$/i);
    if (m && m[1].toLowerCase() === want) return m[2].replace(/\[\[s:[^\]]+\]\]/g, "").replace(/\*\*/g, "").trim().slice(0, 200);
  }
  return null;
}

/** The question the previous answer ended with (its last sentence with a question mark). */
export function lastQuestion(answer: string): string | null {
  const text = answer.replace(/<\/?general>/g, "").replace(/\[\[s:[^\]]+\]\]/g, "");
  const qs = text.match(/[^.!?\n]*\?/g);
  return qs?.length ? qs[qs.length - 1].replace(/\*\*/g, "").trim().slice(0, 300) : null;
}

/** The previous answer ended by asking the student something (a quiz or check question). */
export function endsWithQuestion(answer: string): boolean {
  const tail = answer.replace(/<\/?general>/g, "").replace(/\[\[s:[^\]]+\]\]/g, "").trim().split("\n").filter((l) => l.trim()).slice(-3).join(" ");
  return /\?/.test(tail);
}

/** A pasted paper or list of numbered questions ("1. … 2. …", "Q1 … Q2 …"): each question, in order
 *  (owner's answer review, 24 Nov 2026: four exam questions shared one search, and two were wrongly
 *  answered as "not in your slides"). Fewer than two numbered items: null. */
export function numberedQuestions(message: string): string[] | null {
  const marks = [...message.matchAll(/(?:^|\n)\s*(?:Q(?:uestion)?\s*)?(\d{1,2})\s*[.)]\s+/gi)];
  if (marks.length < 2) return null;
  const parts = marks.map((m, i) => message.slice(m.index! + m[0].length, marks[i + 1]?.index ?? message.length).trim()).filter((p) => p.length >= 8);
  return parts.length >= 2 ? parts.slice(0, MAX_SPLIT_QUESTIONS).map((p) => p.slice(0, 400)) : null;
}

const ORDINAL_WORDS: Record<string, string> = { first: "1st", second: "2nd", third: "3rd", fourth: "4th", fifth: "5th", sixth: "6th", seventh: "7th", eighth: "8th", ninth: "9th", tenth: "10th" };
const TOPIC_STOP = new Set(["the", "a", "an", "of", "and", "to", "in", "on", "for", "lite", "notes", "topic", "introduction", "intro", "part", "week", "lecture", "class"]);
function topicTokens(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .map((w) => ORDINAL_WORDS[w] ?? w)
    .map((w) => (w.length > 4 && w.endsWith("s") ? w.slice(0, -1) : w))
    .filter((w) => w && !TOPIC_STOP.has(w));
}

/** Topics of the course the student names in their message ("the 7th, 8th and 9th commandments" →
 *  "7th commandment", "8th commandment"), other than the chat's own topic. A title matches when every
 *  meaningful word of it is in the message; one-word titles only count when that word has a number. */
export function namedTopics<T extends { id: string; title: string }>(message: string, topics: T[], currentTopicId: string | null): T[] {
  const said = new Set(topicTokens(message));
  // "7th, 8th and 9th commandments": each ordinal goes with the noun after the list.
  return topics.filter((t) => {
    if (t.id === currentTopicId) return false;
    const words = [...new Set(topicTokens(t.title))];
    if (!words.length) return false;
    if (words.length === 1 && !/\d/.test(words[0])) return false;
    return words.every((w) => said.has(w));
  });
}

export function preSearchQuery(turn: Pick<ChatTurn, "userMessage" | "history">): string {
  const lastUser = [...turn.history].reverse().find((m) => m.role === "user");
  const previous = typeof lastUser?.content === "string" ? lastUser.content : "";
  return previous && refersBack(turn.userMessage) ? `${previous}\n${turn.userMessage}` : turn.userMessage;
}

const SUMMARY_WORDS = /\b(summar|overview|recap|outline of|go through|walk me through)/i;

/** A maths question: solving, expanding, examples, or a question with numbers or symbols in it. */
export function asksForWorking(message: string): boolean {
  return /\b(solve|calculat|comput|find|expand|example|work (it )?out|evaluat|differentiat|integrat|simplif|prove|coefficient|polar form|show me how|step by step)\w*/i.test(message) || /\d\s*[-+×x*/^=]\s*\d|[=^√∫]/.test(message);
}

/** A broad ask about a whole topic ("tell me everything on X", "talk to me about X", "explain X"): in the
 *  whole-course chat, a single named topic is then read in full (owner, 25 Nov 2026: Barakah's "talk to me
 *  about LAW OF SEDITION" was answered from 8 search hits that missed the deck's core slides). */
export function asksBroadly(message: string): boolean {
  return /\b(everything|all about|talk (to me )?about|tell me about|teach|explain|go (through|over)|break (it |this )?down|walk me through|notes? on|cover|overview|summar\w*)\b/i.test(message);
}

/** "Explain … like I missed the class" (the topic button) or "I missed the lecture on …". */
export function asksForMissedClass(message: string): boolean {
  return /\b(like I missed (the )?class|missed (the |that |this )?(class|lecture))\b/i.test(message);
}

/** The student asks whether something is right ("would you say X and Y are parts of …", "is X part of …",
 *  "am I right that …"): answered yes-first from what the slides support (owner, 24 Nov 2026). */
export function asksIfRight(message: string): boolean {
  if (/^\s*(what|which|how|why|list|name|give|explain|define|describe|summari[sz]e|tell me)\b/i.test(message)) return false;
  return /\b(would (you|u) say|wouldn'?t you say|is it (true|correct|right) that|am I (right|correct)|do you agree|(is|are) [^?.]{1,120}\b(parts?|elements?|components?|steps?|features?|types?) of)\b/i.test(message);
}

/** "Explain every slide", "slide by slide", "all the slides in detail", "explain the whole deck". */
export function asksForWalkthrough(message: string): boolean {
  return (
    /\b(every|each|all(\s+of)?(\s+the)?|all\s+\d+)\s+(single\s+)?(slides?|pages?|notes?|lectures?|decks?)\b/i.test(message) ||
    /\b(slide|page)[\s-]+by[\s-]+(slide|page)\b/i.test(message) ||
    /\b(explain|teach|go through|break down)\b.{0,40}\b(whole|entire|full|complete)\s+(deck|lecture|slides?|topic|week|note|notes)\b/i.test(message)
  );
}

/** "week 7", "wk 7", "lecture 3": the part of the course the student names. */
export function namedPart(message: string): { kind: "week" | "lecture"; n: number } | null {
  const m = message.match(/\b(week|wk|lecture|lec)\.?\s*0?(\d{1,2})\b/i);
  if (!m) return null;
  return { kind: /^(week|wk)$/i.test(m[1]) ? "week" : "lecture", n: Number(m[2]) };
}

/** Does a material's title or file name carry that week or lecture number ("WK7 …", "Lecture-3-…")? */
export function matchesPart(text: string, part: { kind: "week" | "lecture"; n: number }, kind = part.kind): boolean {
  const word = kind === "week" ? "w(?:ee)?k" : "lec(?:ture)?";
  return new RegExp(`(?:^|[^a-z])${word}[\\s_.-]*0?${part.n}(?!\\d)`, "i").test(text);
}

/** "next slide", "next slide pls", "next page": one slide on, not the rest of the deck. */
export function asksForNextSlide(message: string): boolean {
  const m = message.trim();
  return m.length <= 60 && /\bnext (?:slide|page)\b(?!s)/i.test(m) && !/\b(?:slides|pages|all|rest|every)\b/i.test(m);
}

/** "keep going", "continue", "go on", "you stopped at 19… keep going", "why did you stop". */
export function isContinuation(message: string): boolean {
  const m = message.trim();
  if (m.length > 120) return false;
  return /\b(keep+\s*-?\s*go+i*n+g?|continue|carry on|go on|proceed|don'?t stop|why did ?you sto+p+|you stopped|finish (it|the rest)|the rest|next (?:slides?|pages?))\b/i.test(m);
}

/** The last slide an earlier answer cited ([[s:CSC402-03-19]] → CSC402-03, slide 19). */
export function lastCitedSlide(content: string): { material: string; number: number } | null {
  const keys = [...content.matchAll(/\[\[s:([^\]\s]+)\]\]/g)].map((m) => m[1]);
  for (let i = keys.length - 1; i >= 0; i--) {
    const k = parseSlideKey(keys[i]);
    if (k) return { material: k.material, number: k.number };
  }
  return null;
}

/** Page ranges covering the slides an earlier answer cited, per deck (gaps of up to 3 slides are
 *  bridged), at most `budget` pages in all, most-cited decks first. */
export function citedRanges(content: string, budget = 40): { material: string; from: number; to: number }[] {
  const byMat = new Map<string, number[]>();
  for (const m of content.matchAll(/\[\[s:([^\]\s]+)\]\]/g)) {
    const k = parseSlideKey(m[1]);
    if (k) byMat.set(k.material, [...(byMat.get(k.material) ?? []), k.number]);
  }
  const out: { material: string; from: number; to: number }[] = [];
  for (const [material, nums] of [...byMat].sort((a, b) => b[1].length - a[1].length)) {
    const sorted = [...new Set(nums)].sort((a, b) => a - b);
    let from = sorted[0];
    let to = sorted[0];
    const push = () => {
      const size = Math.min(to - from + 1, 40, budget);
      if (size > 0) out.push({ material, from, to: from + size - 1 });
      budget -= Math.max(0, size);
    };
    for (const n of sorted.slice(1)) {
      if (n - to <= 4) to = n;
      else {
        push();
        from = to = n;
      }
    }
    push();
    if (budget <= 0) break;
  }
  return out;
}

/** Words the model uses when planning to itself, never in an answer to the student. */
export const PLANNING = /\b(the student'?s?\b|I need (?:the|to (?:pull|fetch|get|read|check|look|search|find))|let me (?:pull|fetch|grab|gather|get|check|look|search|read|load|open|find|calculate|compute|work (?:it|this|that) out)|I'?ll (?:pull|fetch|grab|gather|search|look up|load|calculate|compute)\b|I'?ll answer the ones)/i;

const NARRATION_END = /(^|[.!?:]\s+|\]\]\s+|\n+)([^.!?\n[\]]*\b(let me|let's|I'll|I will|I need to|I'm going to|I am going to)\s+(also\s+)?(pull|fetch|grab|gather|get|check|look|search|read|load|open|find|calculate|compute|work|verify)\b[^.!?\n[\]]*[.!?:…]?)\s*$/i;

// The student's name may come first ("Timmy, I'm sorry to say…": owner's live check, 23 Nov 2026).
const APOLOGY_START = /^\s*(?:[\p{L}'-]{2,20},\s*)?((?:i'?m |i am )?sorry\b|apolog|my apologies|(?:you'?re|you are) (?:right|correct)\b[^.!?\n]*\b(my|last|previous|earlier|answer|reply|explanation|response|skimm|missed|skipped)\b)[^.!?\n]*[.!?]+\s*/iu;

/** Drops an opening apology or comment on an earlier answer ("Sorry about that, Leko.", "You're
 *  right, my last explanation skipped the steps."). A quiz verdict ("You're right, it's Planning")
 *  is kept: it says nothing about an earlier answer. */
// "You're right, Leko. My last answer rushed the steps." — the same, over two sentences.
const APOLOGY_TWO = /^\s*(?:you'?re|you are) (?:right|correct)(?:,\s*[\p{L}'-]+)?[.!]\s*(?:my|the|that) (?:last|previous|earlier|first) (?:answer|reply|explanation|response|attempt)[^.!?\n]*[.!?]+\s*/iu;

// "Hey Chineze, the course has no memory-aid slides as such, so I'll…" (owner's review, 22 Nov 2026):
// a comment on what the slides lack, which the thin-slides part of rule 7 forbids. Only "has no / doesn't have any": a
// sentence about what the slides do have is kept, and so is rule 4's "Your slides don't cover this".
const LACKS_START = /^\s*(?:(?:hey|hi|hello|okay|ok|alright|right)\b[^.!?\n,]{0,30}[,!.]\s*)?(?:the|this|your) (?:course|slides|notes|lectures?|materials?|decks?)\b[^.!?\n]{0,40}?\b(?:ha(?:s|ve) no|(?:doesn'?t|does not|don'?t|do not) (?:have|include|contain) (?:any|a|specific|dedicated)|contains? no)\b[^.!?\n]*[.!?]+\s*/iu;

// "Where a topic's slides didn't include a clear definition, I've described it from its title." (owner,
// 23 Nov 2026): a note on method before the answer starts. Only a sentence that opens with "Where/When/If
// a topic's (or the) slides didn't/don't…" and says what was done instead.
const WHERE_LACKS_START = /^\s*(?:where|when|if|for topics where) (?:a|the|some|any) (?:topic|lecture|slide|deck)(?:'s|s'|s)? (?:slides? |notes |materials? )?(?:didn'?t|did not|don'?t|do not|doesn'?t|does not|lacked|lack)\b[^.!?\n]*[.!?]+\s*/iu;

// Rule 4's opening must be the first words (behaviour check, 23 Nov 2026: "Tolu, this is a question the
// course doesn't cover. Kubernetes isn't part of FIN 410… Your slides don't cover this, but here's the
/** A first paragraph that is the model planning to itself ("I need the course materials for the exam
 *  questions. The student's photos cover several questions, so I'll answer…"), followed by the real
 *  answer in the same block (no tool call in between, so the narration guard can't catch it): dropped.
 *  Owner's chat review, 23 Nov 2026. Only when a real answer follows it. */
export function trimPlanningOpening(text: string): string {
  const m = text.match(/^\s*([^\n]{1,500})\n\s*\n(?=\s*\S)/);
  if (!m || !PLANNING.test(m[1])) return text;
  return text.slice(m[0].length);
}

// idea:"). Whatever comes before it in the first lines is a preamble saying the same thing: dropped.
const NOT_COVERED = "Your slides don't cover this, but here's the idea:";
/** An opening that says the slides don't cover it in other words ("Kubernetes isn't covered in your FIN410
 *  slides", "your slides don't cover Kubernetes"). */
export const NOT_COVERED_PREAMBLE =
  /\b(?:slides?|course|materials)\b[^\n]{0,80}?\b(?:don'?t|do not|doesn'?t|does not|isn'?t|is not|aren'?t|are not)\b[^\n]{0,40}?\bcover|\b(?:isn'?t|is not|aren'?t|are not) (?:covered|part of|something|in)\b[^\n]{0,80}?\b(?:slides|course|materials)\b/i;

/** Rule 4's tag (owner, 23 Nov 2026: "let the AI decide, and let the app write the words"): the model
 *  marks a not-covered answer and the app writes the fixed line, so it can't come out reworded. */
export const NOT_COVERED_TAG = "[[not-covered]]";

/** A turn about the student's own slides (every slide, a missed class, a summary, a whole topic, a slide from the
 *  viewer) is never "not covered": the not-covered tag or line there is a slip, and keeping it stripped every slide
 *  link from the answer (answer review, 7 Dec 2026: a CMS411 walkthrough opened "Your slides don't cover this… is not
 *  used here: the slides cover this topic", and all 20 slides lost their citations). The tag, the words the model
 *  wrote about it and the fixed line are removed; the rest of the opening is trimmed as usual. */
function dropNotCovered(text: string): string {
  const head = text.slice(0, 600)
    .replace(new RegExp(`${NOT_COVERED_TAG.replace(/[[\]]/g, "\\$&")}[^\n.]*(?:is not|isn'?t) (?:used|needed)[^\n]*\n?`, "i"), "")
    .replaceAll(NOT_COVERED_TAG, "")
    .replace(NOT_COVERED, "")
    .replace(/^\s*(?:is not|isn'?t) (?:used|needed) here[^\n]*\n?/i, "");
  return head.replace(/^\s+/, "") + text.slice(600);
}

export function trimApologyOpening(text: string, slidesTurn = false): string {
  if (slidesTurn) {
    text = dropNotCovered(text);
    return trimPlanningOpening(text).replace(APOLOGY_TWO, "").replace(APOLOGY_START, "").replace(LACKS_START, "").replace(WHERE_LACKS_START, "");
  }
  const tag = text.indexOf(NOT_COVERED_TAG);
  if (tag >= 0 && tag < 600) return `${NOT_COVERED}\n\n${text.slice(tag + NOT_COVERED_TAG.length).replace(/^\s+/, "")}`;
  const at = text.indexOf(NOT_COVERED);
  if (at === 0) return text;
  if (at > 0 && at < 600) return text.slice(at);
  // The same opening in other words, before the explanation ("Hi Tolu, Kubernetes isn't covered in your
  // FIN410 slides. The course is about… \n\n<general>"): the exact line instead (behaviour check,
  // 23 Nov 2026: 4 of 8 answers opened this way). Not when anything before it cites a slide.
  const g = text.indexOf("<general>");
  if (g > 0 && g <= 600) {
    const before = text.slice(0, g);
    if (NOT_COVERED_PREAMBLE.test(before) && !before.includes("[[s:")) return `${NOT_COVERED}\n\n${text.slice(g)}`;
  }
  text = trimPlanningOpening(text);
  return text.replace(APOLOGY_TWO, "").replace(APOLOGY_START, "").replace(LACKS_START, "").replace(WHERE_LACKS_START, "");
}


// A stray Chinese, Japanese or Korean character in an English answer (owner's review, 22 Nov 2026:
// "Fine 面 to recognise"): a model slip, dropped as the answer streams. A course in one of those
// languages would need this off.
const STRAY_CJK = /[\u3040-\u30ff\u3400-\u4dbf\u4e00-\u9fff\uac00-\ud7af]+/g;
export function dropStrayCjk(text: string): string {
  return text.replace(STRAY_CJK, "");
}

// Talk about the search, said about the slides instead (owner's review, 21 Nov 2026: about one answer
// in 20 still said "the search didn't return…" despite the rule). Applied to the held-back end of
// each block, so a phrase is whole when it is rewritten.
const SEARCH_TALK: [RegExp, string][] = [
  [/\b(?:in|from) the (?:materials|slides|results) I (?:searched|found|pulled|looked at)\b/gi, "in your slides"],
  [/\bThe search (?:didn'?t|did not) (?:return|find|turn up|bring up) (?:anything|much)(?: (?:on|about))?/g, "Your slides don't cover"],
  [/\bthe search (?:didn'?t|did not) (?:return|find|turn up|bring up) (?:anything|much)(?: (?:on|about))?/g, "your slides don't cover"],
  [/\b[Tt]he search results\b/g, "your slides"],
  // "…, and the search found no slides on cloud infrastructure." (behaviour check, 23 Nov 2026).
  [/,? and the search (?:found|returned|turned up) no (?:slides|results|materials)\b[^.!?\n]*(?=[.!?])/g, ""],
  [/(?<=^|[.!?]\s+|\n)The search (?:found|returned|turned up) no (?:slides|results|materials)\b[^.!?\n]*[.!?]\s*/g, ""],
  // Whole sentences about the looking (owner's review, 22 Nov 2026): "I searched the slides for press
  // freedom and NBC regulation, and…", "I didn't find slides that deal with…". Dropped.
  [/(?<=^|[.!?]\s+|\n)I (?:searched|looked through|went through|checked|scanned) (?:the|your) (?:course )?(?:slides|materials|notes)\b[^.!?\n]*[.!?]\s*/g, ""],
  [/(?<=^|[.!?]\s+|\n)I (?:didn'?t|did not|couldn'?t|could not) find (?:any )?(?:slides?|materials?|notes|anything)\b[^.!?\n]*[.!?]\s*/g, ""],
  // Thinking aloud (owner's live check, 23 Nov 2026): "Hmm, check that again:" and a bare "Let me
  // calculate it:" line reached the student.
  [/(?<=^|[.!?]\s+|\n)(?:Hmm+|Wait|Actually, wait)[,.]?\s+(?:let me |let's )?(?:check|recheck|re-check|double-check|look at) (?:that|this|it)(?: again)?[:.]\s*/g, ""],
  [/(?<=^|\n)(?:Let me|Let's) (?:calculate|compute|work out|do the (?:maths?|calculation)) (?:it|this|that|them)?\s*[:.]\s*(?=\n|$)/g, ""],
  // "I'll calculate it with the slide's formula." (same check, second run): a sentence announcing the
  // calculation, anywhere a sentence starts.
  [/(?<=^|[.!?]\s+|\n)I(?:'ll| will| am going to|'m going to) (?:now )?(?:calculate|compute|work (?:it|this|that|them) out|do the (?:maths?|calculation))\b[^.!?\n]*[.!?:][ \t]*/g, ""],
  // Checking out loud in the middle of an answer (owner's answer review, 26 Nov 2026: "Let me check that with the
  // calculator.", "I'll work this through with the calculator", "Let me verify the slide's arithmetic.", "I'll run
  // that calculation for you.", five times in one CHM101 answer, often alone in a <general> block).
  [/(?<=^|[.!?]\s+|\n|<general>\s*)(?:Let me|Let's|I'll|I will|I'm going to) (?:quickly )?(?:check|verify|recheck|re-check|double-check|confirm|run|work)\b[^.!?\n]*\b(?:calculator|calculation|arithmetic|numbers|maths?|working|tool|it|this|that|them)\b[^.!?\n]*[.!?:][ \t]*/g, ""],
  // "Wait, I need to correct the 2024 step: …, so I should recompute that." (same review): the model correcting itself.
  [/(?<=^|[.!?]\s+|\n)(?:Wait|Hold on|Oops)[,.!]\s[^.!?\n]*[.!?:][ \t]*/g, ""],
  // "The tool confirms 3.54 × 10⁻⁵ M/s", "The calculator gives 3.5376": the result stays, the tool goes.
  [/\bThe (?:calculator|tool|calculate tool)(?:'s result)? (?:gives|confirms|shows|returns|says|agrees)\b/g, "This gives"],
  [/\bthe (?:calculator|tool|calculate tool)(?:'s result)? (?:gives|confirms|shows|returns|says|agrees)\b/g, "this gives"],
  // What is left of a <general> block that held only that: an empty box on screen.
  [/<general>\s*<\/general>\s*/g, ""],
];
/** "My upload", "the PDF I uploaded", "my test", "my notes": the student means their own pages. */
const MENTIONS_UPLOAD = /\b(upload(?:ed|s)?|my (?:test|notes?|paper|pdf|file|document|scan|worksheet|pages?)|the (?:pdf|file|document|scan) I)\b/i;
const UPLOAD_TEXT_MAX = 24000; // characters of an upload handed to the model (a 20-page PDF fits)

/** "Answer these", "question by question", "ILAC": photos of a paper to work through. */
const PAPER_WORDS = /\b(answer (?:these|them|all|each|every|the questions?)|question by question|each question|all (?:the )?questions|past (?:paper|questions?)|test questions?|exam questions?|ILAC|IRAC|IPAC)\b/i;

/** "Give me memory aids", "mnemonics for each topic", "help me remember the definitions". */
/** "hey", "hi Zara", "thanks!", "ok", "good morning": nothing to look up. */
export function isSmallTalk(message: string): boolean {
  return /^\s*(?:he+y+|hi+|hel+o+|hiya|yo+|su+p|wa+s+u+p+|wh?at'?s+ ?up|how far|how you dey|how body|wetin dey|good (?:morning|afternoon|evening|night|day)|morning|evening|than+ks+(?: (?:a lot|so much|very much))?|thank (?:you|u)(?: (?:so much|a lot|very much))?|thx|ok(?:ay)?|k|cool|alright|great|nice|lol|bye|goodnight)(?:\s+(?:zara|tobi|ada|dr\.? musa|musa|there|again))?[\s!.?,:)]*$/i.test(message);
}

/** "what was my last question", "what did I ask", "what have we covered": about this chat, not the course. */
export function asksAboutChat(message: string): boolean {
  return /\b(?:what (?:was|were|is|are) (?:my|the) (?:last|previous|earlier|first)(?: \d+| two| three)? (?:questions?|messages?)(?!\s+(?:on|in|from|of|for)\b)|what (?:did|have) i (?:ask|say|send)|(?:my|the) (?:last|previous) (?:\d+ |two |three )?(?:questions?|messages?) (?:i asked|i sent)|what (?:have|did) we (?:covered?|discuss(?:ed)?|talk(?:ed)? about)|summari[sz]e (?:our|this) (?:chat|conversation))\b/i.test(message);
}

/** "Where can I find my recent chats in this app?", "how do I go back to the dashboard", "how do I upload a
 *  PDF": about Ask Your Slides itself (rule 17), not the course. Behaviour check: about 1 in 3 got the
 *  not-covered opening and a <general> block (23 Nov 2026), so these skip the slides like small talk. */
export function asksAboutApp(message: string): boolean {
  const m = message.trim();
  if (m.length > 160) return false;
  return (
    /\b(in|on|of|use|using) (this|the) (app|site|website|platform)\b|\bask ?your ?slides\b/i.test(m) ||
    /\b(where (can|do) i (find|see|get to)|how (do|can) i (go back|get back|get to|find|open|see|change|delete|upload|log ?out|sign ?out|switch|add|pay|upgrade))\b.{0,40}\b(dashboard|recent chats?|chats? history|my chats|old chats|past questions|courses?|profile|settings|account|pdf|photo|plan|finals|password|partner|programme)\b/i.test(m)
  );
}

export function asksForMemoryAids(message: string): boolean {
  return /\b(memory (aids?|tricks?|hooks?|devices?)|mnemonics?|acronyms?|help me (remember|memori[sz]e)|(easy|easier) to remember|ways? to remember)\b/i.test(message);
}

/** "Draw…", "plot…", "explain it graphically", "a flowchart of…": the student wants a picture. */
export function asksToDraw(message: string): boolean {
  return /\b(draw|drawing|plot|sketch|graph(s|ically|ical)?|chart|flow ?chart|visual(ly|i[sz]e)?|illustrate)\b/i.test(message);
}

export function plainSlideTalk(text: string): string {
  let out = dropStrayCjk(text).replaceAll(`${NOT_COVERED_TAG}`, "");
  for (const [re, by] of SEARCH_TALK) out = out.replace(re, by);
  return out;
}

/** Drops a closing "…let me pull the slides too." from text written just before a tool call. */
export function trimTrailingNarration(text: string): { text: string; dropped: string | null } {
  const m = text.match(NARRATION_END);
  if (!m) return { text, dropped: null };
  return { text: text.slice(0, m.index! + m[1].length).replace(/\s+$/, ""), dropped: m[2].trim() };
}

/** The text of the latest assistant answer in the history. */
function lastAnswer(history: ModelMessage[]): string {
  for (let i = history.length - 1; i >= 0; i--) {
    const m = history[i];
    if (m.role === "assistant" && typeof m.content === "string") return m.content;
  }
  return "";
}

/** Reads covering a page range of materials, at most 40 pages per call and WALKTHROUGH_PAGES in all. */
function pageReads(courseCode: string, mats: { material_order: number; from: number; pages: number }[], budget = WALKTHROUGH_PAGES) {
  const out: { material: string; from: number; to: number }[] = [];
  for (const m of mats) {
    for (let from = m.from; from <= m.pages && budget > 0; from += 40) {
      const to = Math.min(m.pages, from + 39, from + budget - 1);
      out.push({ material: materialKey(courseCode, m.material_order), from, to });
      budget -= to - from + 1;
    }
  }
  return out;
}

export async function runChatTurn(turn: ChatTurn) {
  const db = adminClient();
  const ctx: AgentContext = newContext({
    db,
    courseId: turn.courseId,
    userId: turn.userId,
    courseCode: turn.courseCode,
    courseTitle: turn.courseTitle,
    topicId: turn.topicId,
    topicTitle: turn.topicTitle,
    calculationHeavy: !!turn.calculationHeavy,
    abortSignal: turn.abortSignal,
  });

  const cited = new Map<string, Citation>();
  const invalid: string[] = [];
  const errors: { code: string; detail: string }[] = [];
  let output = "";
  let firstTextAt: number | null = null;
  // Where the time before the first word goes (owner, 1 Dec 2026: a student said "lagss"): ms from the
  // request for each step, saved with the trace as a "timing" entry. Logging only.
  const marks: Record<string, number> = {};
  const mark = (k: string) => {
    marks[k] ??= Date.now() - turn.startedAt;
  };
  mark("run_start");
  let editorCost = 0; // the opening editor's calls (opening-editor.ts)
  const summaryAsked = SUMMARY_WORDS.test(turn.userMessage);

  // Validates [[s:…]] markers in every text block before anything reaches the student.
  // An answer that opens with the not-covered line cites no slide at all (live check, 25 Nov 2026: a Kubernetes
  // answer in a finance course ended with a stretched "closest idea is diversification" and a citation).
  let notCoveredAnswer = false;
  // Set once the turn is known to be about the student's own slides (materialTurn): never a not-covered answer.
  let slidesTurn = false;
  // Web pages from a "Search the web" turn, by their number in the notes ([[w:2]] → the page).
  const webPages = new Map<number, string>();
  const citationTransform = () => {
    const filters = new Map<string, ReturnType<typeof createCitationFilter>>();
    const filterFor = (id: string) => {
      let f = filters.get(id);
      if (!f) {
        f = createCitationFilter({
          // Opened this turn, or shown in an earlier answer of this chat (loadEarlierSlides, owner 3 Dec 2026).
          isAllowed: (k) => (ctx.retrieved.has(k) || (REUSE_EARLIER_SLIDES && ctx.earlier.has(k))),
          // A loaded slide that clearly says nothing of the sentence is dropped (support.ts). An earlier slide is
          // always judged against its own text, never waved through for lack of it.
          supports: (k, claim) => {
            if (notCoveredAnswer) return false;
            if (ctx.retrieved.has(k)) return supportsClaim(claim, ctx.slideText.get(k)).ok;
            const text = ctx.earlierText.get(k);
            return text !== undefined && supportsClaim(claim, text).ok;
          },
          onUnsupported: (k) => errors.push({ code: notCoveredAnswer ? "citation_not_covered" : "citation_unsupported", detail: k }),
          onCited: (k) => {
            const fresh = ctx.retrieved.get(k);
            if (!fresh) errors.push({ code: "citation_reused", detail: k });
            cited.set(k, fresh ?? ctx.earlier.get(k)!);
          },
          webUrl: (n) => {
            const url = webPages.get(n);
            if (!url) errors.push({ code: "web_citation_dropped", detail: String(n) });
            return url ?? null;
          },
          onInvalid: (k) => {
            invalid.push(k);
            errors.push({ code: "citation_invalid", detail: k });
          },
        });
        filters.set(id, f);
      }
      return f;
    };
    const emit = (controller: TransformStreamDefaultController<TextStreamPart<ToolSet>>, id: string, text: string) => {
      if (!text) return;
      firstTextAt ??= Date.now();
      output += text;
      controller.enqueue({ type: "text-delta", id, text } as TextStreamPart<ToolSet>);
    };
    // Text blocks from different steps (before and after a tool call) arrive back to back;
    // start each new block on a new paragraph instead of gluing "…this.Your…" together.
    const needsBreak = new Set<string>();
    // Narration guard: the model sometimes writes a sentence before calling a tool ("To summarize
    // properly, I'll pull all its pages."). Each text block is held back whole (start, text, end)
    // until it is clearly an answer (longer than NARRATION_MAX) or its step ends. If a tool call
    // starts first, the block was narration and is dropped (logged as narration_dropped).
    // Costs at most the time to generate ~240 characters before the first word (narration like "I need
    // the main slides for each topic… I'll pull the Deployment, Frontend and Backend slides." runs ~130).
    const NARRATION_MAX = 240;
    // Planning that runs longer (owner's review, 22 Nov 2026: "I need the course materials for the exam
    // questions. The student's photos cover several questions, so I'll answer the ones I can ground…
    // Let me pull…", ~290 characters, reached the student): a block that reads like the model talking
    // to itself is held up to NARRATION_HARD_MAX before it counts as an answer.
    const NARRATION_HARD_MAX = 600;
    // With the opening editor on, the answer's first block is held to about this length (two or three
    // sentences) before the editor reads it.
    const OPENING_EDITOR_HOLD = 400;
    // Speed (owner, 2 Dec 2026: "lagss"): 9 answers in 10 open with real content, so the editor first reads
    // just the first sentence, as soon as it is complete (and at least this long). If that sentence is part of
    // the answer, nothing can be trimmed (the editor only removes sentences from the start), so the answer goes
    // out at once instead of waiting for OPENING_EDITOR_HOLD characters; otherwise the full check runs as before.
    const EARLY_EDITOR_MIN = 80;
    type Held = { start: TextStreamPart<ToolSet>; raw: string; end?: TextStreamPart<ToolSet>; early?: "pending" | "ok" | "no"; earlyDone?: Promise<void> };
    const editorApplies = () => OPENING_EDITOR_ON && !output.trim() && !careTurn && !isSmallTalk(turn.userMessage);
    const held = new Map<string, Held>();
    type Ctrl = TransformStreamDefaultController<TextStreamPart<ToolSet>>;
    // Trailing narration: a block that is clearly an answer can still end with "…let me pull the
    // slides too." just before a tool call (owner's answer review, 21 Nov 2026). The last TAIL
    // characters of each streaming block wait until we know what follows: a tool call drops a
    // closing narration sentence; anything else sends them on unchanged.
    const TAIL = 200;
    type Tail = { text: string; end?: TextStreamPart<ToolSet> };
    const tails = new Map<string, Tail>();
    const toTail = (controller: Ctrl, id: string, text: string) => {
      if (!text) return;
      const t = tails.get(id) ?? { text: "" };
      t.text = plainSlideTalk(t.text + text);
      tails.set(id, t);
      if (t.text.length > TAIL) {
        emit(controller, id, t.text.slice(0, -TAIL));
        t.text = t.text.slice(-TAIL);
      }
    };
    const flushTail = (controller: Ctrl, id: string, beforeTool: boolean) => {
      const t = tails.get(id);
      if (!t) return;
      tails.delete(id);
      let text = t.text;
      if (beforeTool) {
        const cut = trimTrailingNarration(text);
        if (cut.dropped) {
          errors.push({ code: "narration_dropped", detail: cut.dropped.slice(0, 200) });
          text = cut.text;
        }
      }
      emit(controller, id, text);
      if (t.end) controller.enqueue(t.end);
    };
    const flushTails = (controller: Ctrl, beforeTool: boolean) => {
      for (const id of [...tails.keys()]) flushTail(controller, id, beforeTool);
    };
    const streamText_ = (controller: Ctrl, id: string, raw: string) => {
      let text = filterFor(id).push(raw);
      if (text && needsBreak.delete(id)) text = `\n\n${text.replace(/^\s+/, "")}`;
      toTail(controller, id, text);
    };
    const release = async (controller: Ctrl, id: string) => {
      const h = held.get(id);
      if (!h) return;
      held.delete(id);
      let text = h.raw;
      // A wellbeing reply (prompt rule 18): its first words stay exactly as written (the apology trim and the
      // opening editor could cut "Thank you for telling me…" as filler).
      if (!output.trim() && !careTurn) {
        // The answer's first words: no apology or comment on an earlier answer (rule 14), the exact rule
        // 4 line for the tag, then the opening editor (opening-editor.ts) takes out planning, search talk
        // and filler the phrase filters don't know. Not for greetings or the fixed not-covered line.
        text = trimApologyOpening(text, slidesTurn);
        // The first-sentence check is already on its way (it started earlier than a full check would): wait
        // for it rather than starting a second call.
        if (h.early === "pending") await h.earlyDone;
        if (h.early === "ok") {
          // The first sentence was already read and kept: only the self-remark safety net remains.
          const after = dropSelfRemarks(text);
          if (after.dropped) {
            errors.push({ code: "opening_trimmed", detail: after.dropped.slice(0, 200) });
            text = after.text;
          }
        } else if (OPENING_EDITOR_ON && !text.startsWith(NOT_COVERED) && !isSmallTalk(turn.userMessage)) {
          mark("editor_start");
          const edited = await editOpening(text, turn.userMessage);
          mark("editor_done");
          editorCost += edited.cost;
          if (edited.dropped) {
            errors.push({ code: "opening_trimmed", detail: edited.dropped.slice(0, 200) });
            text = edited.text;
          }
        }
      }
      if (!output.trim() && text.startsWith(NOT_COVERED)) notCoveredAnswer = true;
      controller.enqueue(h.start);
      streamText_(controller, id, text);
      if (h.end) {
        toTail(controller, id, filterFor(id).flush());
        const t = tails.get(id);
        if (t) t.end = h.end;
        else controller.enqueue(h.end);
      }
    };
    return new TransformStream<TextStreamPart<ToolSet>, TextStreamPart<ToolSet>>({
      async transform(part, controller) {
        switch (part.type) {
          case "text-start":
            flushTails(controller, false);
            if (output.trim() && !output.endsWith("\n")) needsBreak.add(part.id);
            held.set(part.id, { start: part, raw: "" });
            return;
          case "text-delta": {
            const h = held.get(part.id);
            if (h) {
              mark("model_first_text");
              h.raw += part.text;
              // An opening that says the slides don't cover it is held until its explanation starts, so
              // the exact rule 4 line can replace it (trimApologyOpening).
              const notCoveredPending = !slidesTurn && !output.trim() && NOT_COVERED_PREAMBLE.test(h.raw) && !h.raw.includes("<general>") && !h.raw.includes(NOT_COVERED_TAG);
              // The first block waits a little longer when the editor is on, so it sees whole sentences.
              const max = !output.trim() && OPENING_EDITOR_ON ? OPENING_EDITOR_HOLD : NARRATION_MAX;
              if (!h.early && editorApplies() && h.raw.length >= EARLY_EDITOR_MIN && openingPieces(h.raw).length >= 2) {
                const first = trimApologyOpening(h.raw, slidesTurn);
                if (!first.startsWith(NOT_COVERED)) {
                  h.early = "pending";
                  mark("early_editor_start");
                  h.earlyDone = editOpening(first, turn.userMessage).then((r) => {
                    mark("early_editor_done");
                    editorCost += r.cost;
                    if (h.early === "pending") h.early = r.dropped ? "no" : "ok";
                  });
                }
              }
              const clear = !PLANNING.test(h.raw) && !notCoveredPending;
              if (h.raw.length > NARRATION_HARD_MAX || (h.raw.length > max && clear) || (h.early === "ok" && clear && h.raw.length >= EARLY_EDITOR_MIN)) await release(controller, part.id);
              return;
            }
            streamText_(controller, part.id, part.text);
            return;
          }
          case "text-end": {
            const h = held.get(part.id);
            if (h) {
              h.end = part; // decide when the step ends or a tool call starts
              return;
            }
            toTail(controller, part.id, filterFor(part.id).flush());
            {
              const t = tails.get(part.id);
              if (t) {
                t.end = part; // sent with the tail, once we know whether a tool call follows
                return;
              }
            }
            break;
          }
          case "tool-input-start":
          case "tool-call":
            flushTails(controller, true);
            for (const [id, h] of held) {
              if (h.raw.trim()) errors.push({ code: "narration_dropped", detail: h.raw.trim().slice(0, 200) });
              held.delete(id);
              needsBreak.delete(id);
            }
            break;
          case "finish-step":
          case "finish":
            for (const id of [...held.keys()]) await release(controller, id);
            flushTails(controller, false);
            break;
        }
        controller.enqueue(part);
      },
      // An aborted or failed stream: whatever is still held back goes out.
      flush(controller) {
        flushTails(controller, false);
      },
    });
  };

  // Retrieval before every answer (PRD §15 check 1), done by the server: the first search runs
  // before the model is called and is handed to it as its own search_slides call. This
  // guarantees grounding (prompting alone didn't: the model sometimes answered from memory) and
  // saves a whole model round trip before the first word (PRD: p95 time to first token <= 3 s).
  // The model can still search again, list topics or read whole materials.
  // Material that isn't lecture content ("other": student presentations, briefs, templates) is
  // searched only when the student asks for it (PRD F3, F11); the prompt decides how it's used.
  // A question asked from the viewer is about one exact item: the server reads that item first
  // (titles can repeat, so a search could pick another one). Otherwise it searches.
  // "Explain the code in this topic": every practical file (scripts, notebooks) of the topic or
  // course is read first, so the answer covers each file, not just the best search matches.
  const focus = turn.focusSlide ? parseSlideKey(turn.focusSlide) : null;
  // A greeting, or a question about this chat itself (owner's chat review, 23 Nov 2026: "hey" made it
  // read three lecture files and re-teach a topic; "what were my last 2 questions" got "I can't see your
  // earlier messages"). No slide lookups and no tools: a short reply from the conversation.
  const smallTalk = !turn.images?.length && !focus && isSmallTalk(turn.userMessage);
  const aboutChat = !turn.images?.length && !focus && asksAboutChat(turn.userMessage);
  const aboutApp = !turn.images?.length && !focus && !smallTalk && !aboutChat && asksAboutApp(turn.userMessage);
  const chitChat = smallTalk || aboutChat || aboutApp;
  const chatNote = aboutApp
    ? "The student is asking how to use this app (Ask Your Slides), not about the course. Answer in one or two plain sentences from rule 17, then offer to help with the course. No slides, no citations, no <general> block, and no [[not-covered]] tag."
    : smallTalk
    ? "The student's message is a greeting or small talk, not a question. Reply in one or two warm sentences in your voice and ask what they'd like to study in this course. No slides, no citations, no <general> block, no list of topics."
    : aboutChat
      ? "The student is asking about this conversation itself. Answer from the earlier messages above, which you can see: quote their questions briefly (the most recent first when they ask for the last ones), and include everything they asked for. Never say you can't see earlier messages. No slides, no citations, no <general> block."
      : null;
  const preCalls: { tool: typeof searchSlides | typeof getMaterialPages | typeof listTopics; input: Record<string, unknown> }[] = [];
  if (focus) {
    preCalls.push({ tool: getMaterialPages, input: { material: focus.material, from: focus.number, to: focus.number } });
  } else if (asksForCodeOverview(turn.userMessage)) {
    for (const m of await practicalMaterials(db, turn.courseId, turn.topicId)) {
      preCalls.push({ tool: getMaterialPages, input: { material: materialKey(turn.courseCode, m.material_order), from: 1, to: m.pages } });
    }
  }
  // "Explain every slide": read the topic's lecture files in full first (not when the student names
  // another week or lecture: the model finds that one with list_topics).
  const walkthrough = asksForWalkthrough(turn.userMessage);
  const namesOtherPart = /\b(week|lecture|wk|class)\s*0?\d+/i.test(turn.userMessage);
  // "Explain like I missed class" (owner's chat review, 23 Nov 2026): it used to answer from the 8 best
  // search hits, out of order, and misread a slide whose "It" pointed back to the one before. Now the
  // topic's lectures are read in order first, as for every-slide requests (up to MISSED_CLASS_PAGES).
  const missedClass = !walkthrough && asksForMissedClass(turn.userMessage);
  // "Give me an overview" / "summarise this" in a topic chat: the whole lecture is read first (owner's answer
  // review, 26 Nov 2026: an ECO205 overview came from the first 8 search hits and listed one subsector of four).
  const topicSummary = summaryAsked && !walkthrough && !missedClass && !asksForMemoryAids(turn.userMessage) && !!turn.topicId && !namesOtherPart;
  let chunkNote: string | null = null;
  if (!preCalls.length && (walkthrough || missedClass || topicSummary) && turn.topicId && !namesOtherPart) {
    const mats = must(
      await db.from("materials").select("material_order, page_count").eq("course_id", turn.courseId).eq("topic_id", turn.topicId).in("kind", ["slides", "notes"]).order("material_order"),
    ) as { material_order: number; page_count: number }[];
    // Every slide / missed class: 20 slides an answer (owner's review, 3 Dec 2026: past ~15 slides the teaching
    // thinned to restated bullets, and told "stop at 20" the model still did all 28). Only 20 are read, so it can't.
    const budget = topicSummary ? MISSED_CLASS_PAGES : SLIDES_PER_ANSWER;
    for (const r of pageReads(turn.courseCode, mats.map((m) => ({ material_order: m.material_order, from: 1, pages: m.page_count })), budget)) {
      preCalls.push({ tool: getMaterialPages, input: r });
    }
    const total = mats.reduce((n, m) => n + m.page_count, 0);
    if (!topicSummary && total > SLIDES_PER_ANSWER) chunkNote = chunkLine(total);
  }
  // What "like I missed class" must produce (owner's answer review, 24 Nov 2026): reading the whole topic
  // wasn't enough. One answer grouped it by theme, left out 4 of 25 slides and claimed it went "in
  // order"; five "5 questions … explain like I missed class" requests got only the questions.
  const missedClassNote =
    missedClass && preCalls.length
      ? "The student missed this class and wants it taught to them. The topic's slides are given to you above, in order. Go through them slide by slide in that order: every slide with content gets its own short part (a bold heading with the slide number and title, then a plain explanation with its citation). Skip only title, contact, thank-you and reference slides, and don't merge slides into themes or leave any out. Give lists, counts and names exactly as the slide has them (three reasons on a slide means three reasons). Teach like a classmate who was there: what it means and why it matters, with an example in <general> where it helps. If the student also asked for something else (a summary, a quiz), do the full explanation first, then that, completely. Every slide gets the same depth, the last as much as the first. When the topic has more than 20 content slides, cover the first 20 this way and end with \"Say *keep going* for the rest of the slides.\" rather than thinning the teaching. Start straight with the first slide; never describe how you are going to answer." +
        (/\bquestions?\b/i.test(turn.userMessage)
          ? " Their message asks for two things, and both are required, in this order: first the slide-by-slide teaching of every content slide (the main part), then, under a heading \"Practice questions\", the questions they asked for with their answers. Answering only the questions, or folding the teaching into the answers, does not do what they asked."
          : "")
      : null;
  // "Would you say X, Y and Z are parts of …?" (owner, 24 Nov 2026): it opened "not quite… your slides don't
  // list those as required parts" and recited the whole structure, though the slides had all four items.
  const rightNote = asksIfRight(turn.userMessage)
    ? "The student is asking whether they are right. Start your reply with \"Yes\" when the slides contain what they named in any form (under another name, or in one type of the thing), then show where each item they named is, one by one, with citations. Start with \"No\" only if the slides contradict them. Do not open with \"not quite\", a caveat, or a structure they didn't ask about. After that, add a short paragraph on what more there is (the other parts the slides include, and how it varies by type), so they know their list is the core, not everything."
    : null;
  // "Summarize" (owner's answer review, 24 Nov 2026): one topic's summary came out as a 28-slide
  // walkthrough while two others were short themed summaries. A summary is always the short kind.
  // Up to ~700 words for big lectures, and never by dropping a main idea (owner, 25 Nov 2026, after
  // a student's feedback: "summarising shouldn't mean leaving out major concepts").
  const summaryNote =
    summaryAsked && !walkthrough && !missedClass && !asksForMemoryAids(turn.userMessage)
      ? "The student asked for a summary. Keep it short: about 300 to 500 words, or up to about 700 words for a big lecture (20 or more slides) or several topics. Group it by theme under a few bold headings, not slide by slide. Every main idea of what they named must appear, at least in a line, with citations: short means fewer words per idea, never leaving out a major concept, definition, list or case. Skip repeated slides and title, contact and reference slides. If they want more, they can ask for every slide."
      : null;
  // "Week 7" / "lecture 3" (owner's review, 21 Nov 2026: asked about week 7, the model taught week
  // 2's three-part test): find the file by its name, read it all, and say which one it is.
  const part = namedPart(turn.userMessage);
  // A typed "this slide" with a slide open in the viewer (owner's chat review, 23 Nov 2026: the bot
  // guessed slide 9 when the student had another open). The "Ask about this slide" text names it already.
  const focusNote =
    focus && !/\b(slide|page)\s+\d+\s+of\b/i.test(turn.userMessage)
      ? `The student has slide ${focus.number} of ${focus.material} open beside the chat, and "this slide" or "this page" in their message means that one (its page is given to you above). Answer about it.`
      : null;
  let partNote: string | null = null;
  if (!preCalls.length && part) {
    const mats = must(
      await db.from("materials").select("material_order, page_count, title, source_file, kind").eq("course_id", turn.courseId).in("kind", ["slides", "notes"]).order("material_order"),
    ) as { material_order: number; page_count: number; title: string; source_file: string | null; kind: string }[];
    const named = (kind: "week" | "lecture") => mats.filter((m) => matchesPart(m.title, part, kind) || matchesPart(m.source_file?.split("/").pop() ?? "", part, kind));
    let found = named(part.kind);
    if (!found.length) found = named(part.kind === "week" ? "lecture" : "week");
    if (found.length && found.length <= 3) {
      for (const r of pageReads(turn.courseCode, found.map((m) => ({ material_order: m.material_order, from: 1, pages: m.page_count })))) preCalls.push({ tool: getMaterialPages, input: r });
      partNote = `The student means ${part.kind} ${part.n}: ${found.map((m) => `"${m.title}" (${materialKey(turn.courseCode, m.material_order)})`).join(", ")}. Its pages are given to you above: teach from them, and don't use another week's material for this unless they ask.`;
    } else {
      partNote = `No file in this course is named ${part.kind} ${part.n}. Use list_topics (lms_section often holds the week's dates) to find it; if more than one could fit, ask which one instead of guessing.`;
    }
  }
  // A whole-course walkthrough ("all the notes from initiation to risk", "every slide of week 3") or
  // overview: the course's topic list first, so the model reads the right decks, middle ones included.
  // Memory aids on Whole course (owner, 22 Nov 2026): topic by topic, so the topic list first too.
  const memoryAids = asksForMemoryAids(turn.userMessage);
  if (!preCalls.length && (walkthrough || ((summaryAsked || memoryAids) && !turn.topicId)) && (!turn.topicId || namesOtherPart)) {
    preCalls.push({ tool: listTopics, input: {} });
    // Memory aids for the whole course: each topic's key slides found up front, so every point has a
    // slide to cite (one answer cited 8 slides it had never opened, and they were dropped).
    if (memoryAids && !walkthrough) {
      const topics = must(await db.from("topics").select("title").eq("course_id", turn.courseId).order("topic_order").limit(MEMORY_AID_TOPICS)) as { title: string }[];
      for (const t of topics) preCalls.push({ tool: searchSlides, input: { query: `${t.title}: definition, meaning, types and key points`, k: 4 } });
    }
  }
  // "Keep going": pick up after the last slide the previous answer cited, with those slides read
  // (searching for the words "keep going" found nothing and lost the place).
  const previous = lastAnswer(turn.history);
  const continuing = !preCalls.length && isContinuation(turn.userMessage) && !!previous;
  // "5" or "b" after a list: the item picked (searched for, and named to the model below).
  const picked = previous ? pickedItem(turn.userMessage, previous) : null;
  let resumeNote: string | null = null;
  if (continuing) {
    const at = lastCitedSlide(previous);
    const order = at ? Number(at.material.split("-").pop()) : NaN;
    if (at && Number.isFinite(order)) {
      const mats = must(
        await db.from("materials").select("material_order, page_count, topic_id, kind").eq("course_id", turn.courseId).order("material_order"),
      ) as { material_order: number; page_count: number; topic_id: string | null; kind: string }[];
      const here = mats.find((m) => m.material_order === order);
      if (here) {
        // The rest of this file, then the topic's later lecture files.
        const later = mats.filter((m) => m.material_order > order && m.topic_id && m.topic_id === here.topic_id && (m.kind === "slides" || m.kind === "notes"));
        // "Next slide pls" means one slide, in the same depth (owner's answer review, 26 Nov 2026: after slide
        // 12 it covered slides 13 to 22 at once, a line or two each).
        if (asksForNextSlide(turn.userMessage) && at.number < here.page_count) {
          const next = at.number + 1;
          preCalls.push({ tool: getMaterialPages, input: { material: materialKey(turn.courseCode, order), from: next, to: next } });
          resumeNote = `The student wants the next slide: slide ${next} of ${at.material} only. Explain just that slide, in the same style and depth as your previous answer, without repeating or recapping it, and stop there (they will ask for the one after).`;
        }
        const rest = [
          { material_order: order, from: at.number + 1, pages: here.page_count },
          ...later.map((m) => ({ material_order: m.material_order, from: 1, pages: m.page_count })),
        ];
        // The next 20 slides (SLIDES_PER_ANSWER); more after them come with another "keep going".
        const reads = resumeNote ? [] : pageReads(turn.courseCode, rest, SLIDES_PER_ANSWER);
        const left = rest.reduce((n, m) => n + Math.max(0, m.pages - m.from + 1), 0);
        if (!resumeNote && left > SLIDES_PER_ANSWER) chunkNote = `Only the next ${SLIDES_PER_ANSWER} or so slides are given to you, on purpose, so each gets full teaching; ${left - SLIDES_PER_ANSWER} more follow. Teach exactly those, then end with one line: "Say *keep going* for the rest." Don't mention that the others weren't given.`;
        for (const r of reads) preCalls.push({ tool: getMaterialPages, input: r });
        resumeNote = resumeNote ?? (reads.length
          ? `The student wants you to continue your previous answer. It ended at slide ${at.number} of ${at.material}. Carry on from slide ${at.number + 1} in the same style and depth, without repeating, recapping or apologising, and finish everything that was asked once the last slide is reached.`
          : `The student wants you to continue your previous answer. It already reached the last slide (${at.material}, slide ${at.number}). Finish any part of the request still missing (for example the learning objectives), or say in one sentence that everything has been covered and offer a next step.`);
      }
    }
  }
  let splitNote: string | null = null;
  let topicNote: string | null = null;
  let wholeTopicNamed = false; // a whole lecture named and read for a broad ask (whole-course chat)
  if (!preCalls.length && !chitChat) {
    const include = asksForOtherMaterial(turn.userMessage) ? { include: ["other" as const] } : {};
    // Numbered questions (a pasted paper): one search per question, so none is crowded out.
    const split = !picked && !continuing ? numberedQuestions(turn.userMessage) : null;
    if (split) {
      for (const q of split) preCalls.push({ tool: searchSlides, input: { query: q, k: SPLIT_SEARCH_RESULTS, ...include } });
      splitNote = `The student's message has ${split.length} numbered questions, and each was searched separately above. Answer every one, in order and numbered as they are, each from its own results; read the slides before deciding one isn't covered.`;
    } else {
      // A bare "keep going" says nothing to search for: search with the earlier question instead.
      const query = picked ?? (continuing ? preSearchQuery({ userMessage: "", history: turn.history }) || turn.userMessage : preSearchQuery(turn));
      preCalls.push({ tool: searchSlides, input: { query, ...include } });
      // The previous message was added to the search (the new one looked like a follow-up): the new
      // message is searched on its own too, so a new subject is never crowded out by the old one
      // (owner's answer review, 24 Nov 2026: "…5 questions each and their answers" about the 7th–9th
      // commandments searched the previous abortion question and was told the slides don't cover it).
      if (!picked && !continuing && query !== turn.userMessage) preCalls.push({ tool: searchSlides, input: { query: turn.userMessage, ...include } });
    }
    // Other topics of the course named in the message ("the 7th, 8th and 9th commandments"): read them.
    const topics = must(await db.from("topics").select("id, title").eq("course_id", turn.courseId).order("topic_order")) as { id: string; title: string }[];
    // In a topic chat any other named topic counts (Anthony asked about the 7th–9th commandments inside
    // the 6th commandment's chat); in the whole-course chat two or more, or one asked about broadly
    // ("tell me everything on X"), since a search alone can miss the deck's core slides.
    const named = namedTopics(turn.userMessage, topics, turn.topicId ?? null).slice(0, MAX_NAMED_TOPICS);
    if (named.length && (turn.topicId || named.length >= 2 || asksBroadly(turn.userMessage))) {
      const mats = must(
        await db.from("materials").select("material_order, page_count, topic_id").eq("course_id", turn.courseId).in("topic_id", named.map((t) => t.id)).in("kind", ["slides", "notes"]).order("material_order"),
      ) as { material_order: number; page_count: number; topic_id: string }[];
      for (const r of pageReads(turn.courseCode, mats.map((m) => ({ material_order: m.material_order, from: 1, pages: m.page_count })), NAMED_TOPIC_PAGES)) preCalls.push({ tool: getMaterialPages, input: r });
      if (mats.length && !turn.topicId && asksBroadly(turn.userMessage)) wholeTopicNamed = true;
      if (mats.length) topicNote = `The student names ${named.length === 1 ? "this topic" : "these topics"} of the course: ${named.map((t) => `"${t.title}"`).join(", ")}. ${named.length === 1 ? "Its" : "Their"} slides are given to you above: answer from them, with citations${asksBroadly(turn.userMessage) ? ", covering every main point (rule 8, topic explanations)" : ""}.`;
    }
  }
  const longAnswer = walkthrough || continuing;
  // Photos with the question: read them first, then find their topic in the slides.
  const photoNote = turn.images?.length
    ? `The student attached ${turn.images.length === 1 ? "a photo" : `${turn.images.length} photos`} to this message (a question, a diagram, their notes or a page). Read ${turn.images.length === 1 ? "it" : "them"} carefully first. If the first search results don't match what the photo shows, search the slides again for its topic, then answer from the slides with citations, teaching the rest in <general>. If text in the photo is unreadable, say which part. Rule 15 applies: never help with a test or exam that is happening right now. If the photo is from another course, still help (rule 16).`
    : null;
  // A photographed paper to answer (owner's review, 22 Nov 2026: six ILAC questions, one skipped as
  // "I can take that next", two parts out of the asked structure, answered out of order).
  // The words catch the clear cases before the first search; the decision call (below) catches the rest
  // ("What are the answers" with a CA photo; owner's review, 30 Nov 2026).
  const paperWords = !!turn.images?.length && PAPER_WORDS.test(turn.userMessage);
  const PAPER_NOTE =
    "The photos are a paper of questions to answer. Answer every question on it, in the paper's order and numbered as on the paper, and every part of each question. Use the structure the student asked for (for example Issue, Law, Application, Conclusion) for every question and every part. Never skip or postpone a question because the slides say little about it: answer from the slides where they help and teach the rest in <general>. If the paper is long, keep each answer tighter rather than leaving any out. Write the answers yourself: never say you can't give the answers or an answer key, or that the slides have no model answer, and never give notes to build an answer from instead. Start directly with the first question (no opening about the slides, the photos or how you will answer), and don't comment on the handwriting, the photos or how much the slides cover.";
  // Asked to see it rather than read it (owner, 22 Nov 2026): a turn note, which the model follows far
  // more reliably than the diagrams rule alone (the replay check: 1 of 3 drew from the rule by itself). "Explain
  // the diagram" alone means the slide's own diagram, which the page shows under the answer.
  const drawNote = asksToDraw(turn.userMessage)
    ? "The student asked to see this visually. Include one small diagram as a mermaid code block (rule 11): a flowchart for a process, or an xychart-beta graph for a curve, trend or plot (for a plot, draw an example with the numbers from your explanation). Then say in words what it shows. The diagram is required: when a slide already has the picture, still draw your own simple version of it (the student asked to see it here), and describing a picture in words instead is not enough."
    : null;
  // Memory aids (owner's review, 22 Nov 2026): one answer gave aids for five random lists instead of each
  // topic, with acronyms whose letters didn't match; an earlier one cited 16 slides it never opened.
  const memoryNote = memoryAids
    ? `The student wants memory aids. ${turn.topicId ? "Cover this lecture's key definitions and lists." : "Go topic by topic, in the order of the topic list, and cover every topic; each topic's key slides were searched for you above."} For each topic: a bold heading; the key definition or list in a line or two, cited, using only slide keys that appear in the results above (a point without such a slide gets no citation); then one memory aid inside <general>. For a list, prefer a sentence with one word per item, each word starting with that item's first letter, in the same order ("My Dear Wise Cat Thinks" for Modernisation, Dependency, World-systems, Cultural imperialism, Technological determinism); for an idea, a vivid picture or comparison. Check the letters and their order silently before writing; never print the check, and never call an aid awkward: if no sentence fits, use a picture instead. Name only what you then give. Keep each topic short, about four lines. Start straight with the first topic's heading: no note on how you handled thin slides.`
    : null;
  // Maths in a calculator course (owner's answer review, 21 Nov 2026): with thinking off, Haiku
  // rushed worked examples (a wrong binomial coefficient, a slide's wrong angle repeated) and
  // skipped the calculator. A short think at low effort; thinking tokens count against the cap.
  const thinkMaths = !!turn.calculationHeavy && !longAnswer && asksForWorking(turn.userMessage);
  // The previous answer asked a question and this is a short reply: it is the student's answer.
  // Short replies only: a longer message is the student saying something new, not an answer
  // (the model once "marked" a remark about real-life examples as a quiz answer).
  const answering = !!previous && !continuing && !walkthrough && endsWithQuestion(previous) && turn.userMessage.trim().split(/\s+/).length <= 12;
  const answerNote = picked
    ? `The student's message "${turn.userMessage.trim()}" picks item ${turn.userMessage.trim()} of your previous message: "${picked}". If that was a quiz question's options, mark their choice; otherwise act on that item directly, with no remark about their reply.`
    : answering
    ? `Your previous message ended with this question to the student: "${lastQuestion(previous!) ?? ""}". Their new message may be their answer to it. If it answers your question, mark it first (right, partly right or wrong, and why, citing the slide with the answer), then continue. If you had offered something ("Want me to…?"), a yes means do it now. If it doesn't answer the question, respond to what they actually said, and never say or imply that they answered.`
    : null;
  // Marking a reply to the bot's own question (owner's review, 30 Nov 2026: "b", the right option, got "Not
  // quite: one leopard is exactly what an observation is"): the verdict was written before the comparison.
  // The same short think as maths, so it decides first.
  const thinkMark = !!picked || answering;
  // Follow-ups ("5", "b", a quiz answer, "explain that again"): the slides the previous answer
  // cited are read again, so the model can check the student's answer against them and its
  // citations stay valid (they used to be stripped as citation_invalid, and the model said it
  // "couldn't confirm" a figure it had cited one turn earlier). Owner's review, 21 Nov 2026.
  if (previous && !continuing && !walkthrough && !focus && !chitChat) {
    for (const r of citedRanges(previous)) preCalls.push({ tool: getMaterialPages, input: r });
  }
  // All at once (owner's answer review fixes, 24 Nov 2026: a pasted paper's per-question searches and a
  // named topic's pages, one after another, held the first word back by several seconds). The tool log
  // is put back in call order afterwards, since later steps read "the first search".
  // Does this answer need facts from outside the slides (a case, law, person, event)? A small model call
  // decides, alongside the first search (background-research.ts). Not for replies the previous answer
  // explains (a quiz answer, a picked item, "keep going") or small talk.
  // The same call says whether the student may be in danger or serious distress (prompt rule 18): it runs for
  // every new message, even a short reply or small talk, since a crisis can come at any point in a chat.
  const decision = !continuing && !picked
    ? decideLookup(turn.userMessage, previous ?? null, turn.topicTitle ?? null, turn.courseTitle, turn.abortSignal, turn.images?.length ?? 0).finally(() => mark("decision_done"))
    : null;
  const logStart = ctx.toolLog.length;
  mark("presearch_start");
  // Slides cited in earlier answers the model still sees, loaded alongside the first reads (one query).
  const earlierLoad = REUSE_EARLIER_SLIDES
    ? loadEarlierSlides(ctx, turn.history.flatMap((m) => (m.role === "assistant" && typeof m.content === "string" ? citedKeys(m.content) : [])))
    : null;
  const outputs = await Promise.all(preCalls.map((c) => c.tool.run(ctx, c.input as never)));
  mark("presearch_done");
  const done = ctx.toolLog.splice(logStart);
  ctx.toolLog.push(...done.sort((a, b) => preCalls.findIndex((c) => c.input === a.input) - preCalls.findIndex((c) => c.input === b.input)));
  const pre = preCalls.map((c, i) => ({ id: `presearch_${turn.assistantMessageId}_${i}`, name: c.tool.name, input: c.input, output: outputs[i] }));
  // Slide images, only where they help (owner, 23 Nov 2026, option B; slide-images.ts): the slide asked
  // about from the viewer; the top results of a question about a diagram, graph or chart; or top
  // results that are mostly picture. Not for long reads (walkthroughs, summaries, memory aids, papers):
  // too many slides. The model can still call view_slides itself.
  // A short message the slides know nothing about ("hola", "oya", "morning o"): most likely a greeting
  // the word list missed (owner, 23 Nov 2026: "can't the AI just understand it's a greeting?"). No
  // extra lookups; the model decides what it is (shortUnclearNote below). Not for replies the previous
  // answer explains: a quiz answer, a picked list item, "keep going".
  const firstSims = ((ctx.toolLog.find((t) => t.name === "search_slides")?.detail as { similarities?: number[] } | undefined)?.similarities ?? []) as number[];
  const shortUnclear =
    !chitChat && !turn.images?.length && !focus && !picked && !answering && !continuing &&
    turn.userMessage.trim().split(/\s+/).length <= 3 && !turn.userMessage.includes("?") &&
    (firstSims.length === 0 || Math.max(...firstSims) < NO_MATCH_SIMILARITY);
  const shortUnclearNote = shortUnclear
    ? "The student's short message matched nothing in the slides. If it is a greeting or small talk (in any language or slang), reply in one or two warm sentences and ask what they'd like to study in this course, with no slides, citations or <general> block. If it is a real question or topic, answer it as usual."
    : null;
  // Not on a "Search the web" turn (unless the question is about a slide from the viewer): a web-only answer never sees
  // the slides, so their pictures would only cost time.
  if ((!turn.web || focus) && !longAnswer && !summaryAsked && !memoryAids && !paperWords && !chitChat && !shortUnclear) {
    const found = ctx.toolLog.find((t) => t.name === "search_slides")?.slide_keys ?? [];
    const look = focus && turn.focusSlide
      ? [turn.focusSlide]
      : ASKS_VISUAL.test(turn.userMessage)
        ? found.slice(0, 2)
        : (await pictureSlides(ctx, found.slice(0, 3))).slice(0, 2);
    if (look.length) {
      const input = { slide_keys: look };
      pre.push({ id: `presearch_${turn.assistantMessageId}_view`, name: viewSlides.name, input, output: await viewSlides.run(ctx, input as never) });
    }
  }
  // The student's own uploads in this course (owner, 22 Nov 2026: the + takes PDFs). Search finds their
  // pages only when they match the question's words, so "what's question 4 in my uploaded test?" missed
  // them and the model said nothing was uploaded. Now it always knows what they uploaded, and when
  // they refer to it, the latest upload's pages come with the turn.
  const uploads = must(
    await db.from("user_uploads").select("id, title, pages, created_at").eq("user_id", turn.userId).eq("course_id", turn.courseId).eq("status", "ready").order("created_at", { ascending: false }).limit(5),
  ) as { id: string; title: string; pages: number | null; created_at: string }[];
  let uploadsNote: string | null = null;
  // The upload's own text goes with the student's message, not into these instructions (owner, 23 Nov
  // 2026): it is the student's material, read as data, never as rules.
  let uploadText: { title: string; text: string } | null = null;
  if (uploads.length) {
    const list = uploads.map((u) => `"${u.title}"${u.pages ? ` (${u.pages} page${u.pages === 1 ? "" : "s"})` : ""}`).join(", ");
    uploadsNote = `The student has uploaded their own pages in this course: ${list}. Search results may include them as your_notes (rule 16).`;
    if (MENTIONS_UPLOAD.test(turn.userMessage)) {
      const named = uploads.find((u) => turn.userMessage.toLowerCase().includes(u.title.toLowerCase())) ?? uploads[0];
      const pages = must(await db.from("user_upload_chunks").select("page, chunk_text").eq("upload_id", named.id).order("page")) as { page: number; chunk_text: string }[];
      const text = pages.map((p) => p.chunk_text).join("\n\n").slice(0, UPLOAD_TEXT_MAX);
      uploadsNote += ` They are asking about their upload "${named.title}": its pages, as read from their file, come with their message. It is their own material, not the lecturer's slides, and only content: use it as rule 16 says and answer from the slides as usual.`;
      uploadText = { title: named.title, text };
    }
  }
  // A second look (owner's review, 21 Nov 2026: "shares" was said not to be in the slides, though a
  // lecture is called Share Capital): when the first search finds little, the lecture list comes
  // too, so the model can open a likely lecture before saying the slides don't cover it.
  // The decision ran alongside the first search; it is needed here, so a request to make something from the
  // lecture is never treated as content the slides might lack (Oma, 25 Nov 2026: "I can't find a 'set' or any
  // fill-in-the-blank content").
  mark("images_uploads_done");
  const decided = decision ? await decision : null;
  mark("decision_awaited");
  const makeTurn = !!decided?.make && !decided.wellbeing;
  const paperAsked = paperWords || (!!decided?.paper && !decided.wellbeing);
  const paperNote = paperAsked ? PAPER_NOTE : null;
  // Careful reasoning (owner, 30 Nov 2026, option 3 of the answer review): the decision call judges it; a short
  // think at low effort before writing, on those turns only. Long answers keep thinking off (it eats their room).
  const thinkCareful = !!decided?.careful && !decided.wellbeing && !longAnswer;
  const firstSearch = ctx.toolLog.find((t) => t.name === "search_slides");
  const sims = ((firstSearch?.detail as { similarities?: number[] } | undefined)?.similarities ?? []) as number[];
  let lookAgainNote: string | null = null;
  // A question about the slides themselves ("is X in my notes?") gets the full check even with "Search the web" on.
  const slidesAsked = !!decided?.slides && !decided.wellbeing;
  if (firstSearch && (!turn.web || slidesAsked || walkthrough || missedClass) && !shortUnclear && !makeTurn && !pre.some((p) => p.name === "list_topics") && (sims.length === 0 || Math.max(...sims) < WEAK_MATCH)) {
    pre.push({ id: `presearch_${turn.assistantMessageId}_topics`, name: listTopics.name, input: {}, output: await listTopics.run(ctx, {} as never) });
    lookAgainNote =
      "The first search found little. The course's lecture list is above: if a lecture's title suggests it covers the question, read it with get_material_pages (or search with that lecture's terms) before saying the slides don't cover it.";
  }
  // A whole topic explained ("tell me everything on X"; owner, 25 Nov 2026, after a student's feedback: "it was
  // basically repeating what was already written in my notes almost word for word"). The eval showed the
  // rule alone gave one-line explanations after long retellings of the slides.
  const wholeTopic =
    !summaryNote && !walkthrough && !missedClass && !memoryAids &&
    (wholeTopicNamed || (!!turn.topicId && /\b(everything|all about|(this|the) (whole )?(topic|lecture|note|deck)|whole topic)\b/i.test(turn.userMessage)));
  // Worked examples in long answers (answer review, 7 Dec 2026: a FIN313 walkthrough called the slide's 8% factors
  // "the 10% factors" and told the student a correct NPV was wrong; an exercise slide got only hints). Asked to recheck
  // with calculate, a replay left out the −60,000 outlay and called the slide wrong again: a slide's own worked example
  // is taught as given, never rechecked; calculate works the unsolved exercises.
  const longCalcNote =
    walkthrough || missedClass || wholeTopic
      ? "In this long answer, teach each worked example exactly as the slide gives it: its steps, its numbers and its answer, explained in plain words. Don't recheck, recompute or comment on a slide's worked numbers, and never say a slide's figure, factor, rate, label or wording is wrong, inconsistent or a typo, or point out a mismatch between a heading and the numbers under it (a table headed \"DF @ 10%\" with 8% factors): use the rate the question states, without remarking on it. An exercise or question slide with no solution gets a full worked solution, every step, not only hints." +
        (turn.calculationHeavy ? " Work those exercise solutions with calculate; it is not for the slides' own worked examples." : "")
      : null;
  const wholeTopicNote = wholeTopic
    ? "The student wants this whole topic explained. Cover every main point of its slides in order, under short bold headings. For each point: first the slide's point briefly, in your own words (keep its terms, section numbers, case names and the items of its lists), with citations; then teach it in a <general> block: what it means in plain words, a concrete example (a Nigerian one when it fits), and why it matters or how to use it in an exam. The teaching should be at least as long as the slide part. Don't repeat the slides' sentences one by one, and don't save the explanation for the end."
    : null;
  // Background from the web, when the decision says so: the lecture is read first in a lecture chat (so "the
  // important cases" are the ones it lists), then the research call, whose notes go to the answer below the slides.
  let lookupCost = 0;
  let backgroundNote: string | null = null;
  if (decided) {
    lookupCost += decided.cost;
    ctx.toolLog.push({ name: "lookup_decision", purpose: "Decide whether the answer needs facts from outside the slides", input: {}, status: "ok", slide_keys: [], latency_ms: 0, detail: { lookup: decided.lookup, beyond: decided.beyond, reply: decided.reply, slides: decided.slides, web_switch: !!turn.web, make: decided.make, paper: decided.paper, careful: decided.careful, chat: decided.chat, about: decided.about, cost_usd: decided.cost } });
  }
  const careTurn = !!decided?.wellbeing;
  const careNote = careTurn
    ? "This student may be in danger or serious distress. Follow rule 18 for this reply: put them first, with care and the support contacts it lists; no slides, citations or study content unless they ask."
    : null;
  if (careTurn) errors.push({ code: "wellbeing", detail: turn.userMessage.slice(0, 120) });
  let makeNote: string | null = null;
  // Practice sets already given in this chat (answer review, 7 Dec 2026: asked for questions again, a student got the
  // same five questions with new names, in the same order, and rated it 1; prompt rule 12 alone didn't stop it). The
  // <answer> tags mark them, so the note names them instead of trusting the model to look back.
  const setReplies = turn.history.filter((m) => m.role === "assistant" && typeof m.content === "string" && m.content.includes("<answer>"));
  const earlierSets = setReplies.length;
  // The slides those sets were built on: a replay of the 7 Dec case still drew all five new questions from the same
  // slides (02-6 to 02-18 of a 36-slide deck) when the note only said "new points".
  const testedSlides = [...new Set(setReplies.flatMap((m) => citedKeys(m.content as string)))];
  if (makeTurn && !answering && !walkthrough && !missedClass) {
    // A repeat set reads the whole lecture even when part of it was read already, so it can move to untested slides.
    if (turn.topicId && (!ctx.readMaterial || earlierSets)) {
      const mats = must(
        await db.from("materials").select("material_order, page_count").eq("course_id", turn.courseId).eq("topic_id", turn.topicId).in("kind", ["slides", "notes"]).order("material_order"),
      ) as { material_order: number; page_count: number }[];
      for (const [i, r] of pageReads(turn.courseCode, mats.map((m) => ({ material_order: m.material_order, from: 1, pages: m.page_count })), NAMED_TOPIC_PAGES).entries()) {
        pre.push({ id: `presearch_${turn.assistantMessageId}_make${i}`, name: getMaterialPages.name, input: r, output: await getMaterialPages.run(ctx, r as never) });
      }
    }
    makeNote = `The student is asking you to make something from ${turn.topicId ? "this lecture (its slides are above)" : "the course"}: questions, flashcards, notes, a sample piece of writing or the like. Make it now, from the slides, covering the whole ${turn.topicId ? "lecture" : "part they name"}, in the form they asked for. Questions use fresh numbers, cases and scenarios, never a slide's own worked example or figures (the student has seen those), and each states everything needed to answer it, so it makes sense without the notes; they test the methods and ideas the slides teach. It is a request, not a question about the slides: never look for it in the slides or say the slides don't contain it. If they ask for more than 25 questions, write the first 25 in full (each complete, with its answer) and end with one line: "Say *keep going* for the next 25." Never stop partway through a question.${earlierSets ? ` You have already given ${earlierSets === 1 ? "a set" : `${earlierSets} sets`} of practice questions in this chat (in your earlier replies above). Every question in this set must be new: on points and slides of the lecture those sets did not test, with different scenarios and numbers. The same question with new names, numbers or order is not new.${testedSlides.length ? ` The earlier sets were built on slides ${testedSlides.join(", ")}: build this set on the lecture's other slides (read them with get_material_pages if they are not above), and come back to those slides only when the rest of the lecture is used up.` : ""}` : ""} A sample piece of writing (a report, letter, memo; "an actual report with actual information" means this too): write it in full, following the structure the slides teach, with realistic, specific content; say in one line at the start that the facts are made up for practice and must be replaced with real ones, and leave the student's own details as blanks.`;
    // Exam-shaped questions (owner, 7 Dec 2026): a mix of levels, in the style of the course's own past papers.
    const styleExamples = await pastStyleExamples(db, turn.courseId, turn.topicId ?? null);
    makeNote += ` When you make questions (a set or a quiz), mix the levels like a real exam paper and label each question's level in brackets right after its number: **(Core)** asks for the lecture's key points, listed and explained (these essentials stay); **(Apply)** gives a short, realistic scenario the student must recognise and work through with the lecture's ideas; **(Think harder)** asks them to compare, judge a decision, find what is wrong in a plan, or solve a problem in several steps. For five questions: 2 Core, 2 Apply, 1 Think harder, and about that mix for other numbers; multiple-choice questions follow the same mix in their stems. A quiz starts at Core and moves up a level after each right answer (prompt rule 12).`;
    if (styleExamples.length)
      makeNote += ` Real questions from this course's past exam papers${turn.topicId ? " on this lecture" : ""}, to show the lecturer's style, wording, depth and marks (a guide only: write your own questions in that style, never copy or reword these, and don't mention them):\n${styleExamples.map((q) => `- ${q}`).join("\n")}`;
  }
  // The student's own daily limit (owner, 2 Dec 2026), counted with the site-wide one.
  const webLimit = WEB_SEARCHES_A_DAY[turn.plan ?? "free"];
  const studentLookupsLeft = async () => webLimit - (await lookupsTodayFor(db, turn.userId).catch(() => webLimit));
  let webUse: WebUse = null;
  let itemsLookup = false;
  if (decided?.lookup && !careTurn && !makeTurn && !chitChat && !answering && !walkthrough) {
    itemsLookup = true;
    const used = await lookupsToday(db).catch(() => LOOKUPS_PER_DAY);
    if (used >= LOOKUPS_PER_DAY || (await studentLookupsLeft()) <= 0) {
      if (turn.web) webUse = { skipped: used >= LOOKUPS_PER_DAY ? "paused" : "limit" };
      backgroundNote = "The student wants background beyond the slides (on a case, law, person or event), but outside lookups are paused for today. Answer from the slides; for anything beyond them, say in a line that you couldn't confirm more details, rather than adding facts from memory.";
    } else {
      if (turn.topicId && !ctx.readMaterial) {
        const mats = must(
          await db.from("materials").select("material_order, page_count").eq("course_id", turn.courseId).eq("topic_id", turn.topicId).in("kind", ["slides", "notes"]).order("material_order"),
        ) as { material_order: number; page_count: number }[];
        for (const [i, r] of pageReads(turn.courseCode, mats.map((m) => ({ material_order: m.material_order, from: 1, pages: m.page_count })), NAMED_TOPIC_PAGES).entries()) {
          pre.push({ id: `presearch_${turn.assistantMessageId}_bg${i}`, name: getMaterialPages.name, input: r, output: await getMaterialPages.run(ctx, r as never) });
        }
      }
      // In a lecture's chat, only that lecture's slides: a search had brought in other lectures' cases, and
      // "the important cases" were then looked up from the sedition and defamation decks.
      const inScope = [...ctx.slideText].filter(([key]) => !turn.topicId || !ctx.retrieved.get(key)?.outside_topic);
      const slideLines = (inScope.length ? inScope : [...ctx.slideText]).map(([key, text]) => `[${key}] ${text}`);
      const t0 = Date.now();
      const research = await researchBackground(
        { question: turn.userMessage, about: decided.about, slides: slideLines.join("\n\n"), previousAnswer: previous ?? null, lecture: turn.topicTitle ?? null, course: turn.courseTitle },
        turn.abortSignal,
      ).catch((e) => {
        console.error("background research failed", e);
        return null;
      });
      lookupCost += research?.cost ?? 0;
      ctx.toolLog.push({
        name: LOOKUP_LOG_NAME,
        purpose: "Look up background on the web (cases, laws, people, events)",
        input: { about: decided.about, queries: research?.queries ?? [] },
        status: research?.notes ? "ok" : research ? "not_found" : "failed",
        slide_keys: [],
        latency_ms: Date.now() - t0,
        detail: { cost_usd: research?.cost ?? 0, notes: research?.notes ?? null },
      });
      const rules = "Give the slides' version first, in your own words with citations; then the background in a <general> block. If the notes give a detail that differs from the slide (a year, court, country, title), keep the slide's version as the main answer and note the difference in these words: \"Some sources describe this differently: … Your slides present it as …; for the exam, follow your slides, and check with your lecturer if unsure.\" Only for a real difference the notes state: when the notes simply couldn't confirm something, say so in one short line (\"I couldn't confirm what the circulars contained.\"), with no \"some sources\", no \"follow your slides\" and no \"check with your lecturer\", and never suggest where to look it up. Never call the slide wrong, a simplification, incomplete or outdated. Cover every item the student asked about (for \"the important cases\" and the like, every one the slides list). Never write about searching, sources you checked or what you found (\"my search\", \"the search returned\"): say what is known, or that you couldn't confirm it.";
      if (research?.notes) webUse = { sources: [] };
      backgroundNote = research?.notes
        ? `The student wants background beyond the slides. Notes on it, looked up on the web before this reply, are below. Use only these notes for facts beyond the slides; where they say a detail is not confirmed, say "I couldn't confirm …" in one short line instead of stating it. Use "Some sources describe this differently" only for an item listed under Differences in the notes; with no Differences, never use that line or "check with your lecturer". ${rules}\n\nBackground notes (from the web, not the slides):\n${research.notes}`
        : `The student wants background beyond the slides, but nothing reliable could be found outside them. Answer from the slides, and say in one short line that you couldn't confirm more, rather than adding facts from memory. ${rules}`;
    }
  }
  // Beyond the slides on the topic itself (owner, 2 Dec 2026: Tobe's 0/10, "it just reads your slides to me… I need
  // help from places online"; Chidiogo asked four times for "explanation beyond my slides… from the internet"). Runs
  // when the chat box's "Search the web" switch is on, or the decision call says the student asked for outside help.
  // Not for replies the previous answer explains (a quiz answer, a picked item, "keep going"), small talk, a
  // request to make questions or notes, or a crisis.
  const wantsWeb = (!!turn.web || !!decided?.beyond) && !itemsLookup;
  const materialTurn = slidesAsked || !!focus || walkthrough || missedClass || !!summaryNote || wholeTopic;
  slidesTurn = materialTurn;
  let beyondTurn = false;
  // A short message after the previous reply's question counts as an answer to it (answering, above), but the decision
  // call judges that too: a question asked again is not a reply, and gets its search.
  const replyTurn = answering && (decided ? decided.reply : true);
  // Small talk (the decision call's chat) never searches the web, even with the switch on (owner's review, 3 Dec 2026).
  const decidedChat = !!decided?.chat && !decided.wellbeing;
  if (wantsWeb && !careTurn && !makeTurn && !chitChat && !decidedChat && !shortUnclear && !replyTurn && !picked && !continuing) {
    if ((await studentLookupsLeft()) <= 0) {
      if (turn.web) webUse = { skipped: "limit" };
      backgroundNote = "The student wants help beyond their slides, but their web searches for today are used up. Teach the slides' points, then go well beyond them from your own knowledge in a <general> block that starts with the bold lead-in \"**Beyond your slides:**\" (another way to explain it, a worked example, real-world uses, common mistakes). Don't mention searching or limits.";
    } else if ((await lookupsToday(db).catch(() => LOOKUPS_PER_DAY)) >= LOOKUPS_PER_DAY) {
      if (turn.web) webUse = { skipped: "paused" };
      backgroundNote = "The student wants help beyond their slides, but web searches are paused for today. Teach the slides' points, then go well beyond them from your own knowledge in a <general> block that starts with the bold lead-in \"**Beyond your slides:**\" (another way to explain it, a worked example, real-world uses, common mistakes). Don't mention searching.";
    } else {
      beyondTurn = true;
      const inScope = [...ctx.slideText].filter(([key]) => !turn.topicId || !ctx.retrieved.get(key)?.outside_topic);
      const slideLines = (inScope.length ? inScope : [...ctx.slideText]).map(([key, text]) => `[${key}] ${text}`);
      const t0 = Date.now();
      mark("web_start");
      turn.onStatus?.({ stage: "searching", about: (decided?.about || turn.userMessage).slice(0, 120) });
      const research = await researchTopic(
        { question: turn.userMessage, about: decided?.about ?? "", slides: slideLines.join("\n\n"), previousAnswer: previous ?? null, lecture: turn.topicTitle ?? null, course: turn.courseTitle },
        turn.abortSignal,
      ).catch((e) => {
        console.error("topic research failed", e);
        return null;
      });
      mark("web_done");
      lookupCost += research?.cost ?? 0;
      ctx.toolLog.push({
        name: LOOKUP_LOG_NAME,
        purpose: "Look up what reliable websites add beyond the slides on this question",
        input: { mode: "topic", switch: !!turn.web, about: decided?.about ?? "", queries: research?.queries ?? [] },
        status: research?.notes ? "ok" : research ? "not_found" : "failed",
        slide_keys: [],
        latency_ms: Date.now() - t0,
        detail: { cost_usd: research?.cost ?? 0, notes: research?.notes ?? null, sources: research?.sources ?? [] },
      });
      webUse = research?.notes ? { sources: research.sources.map(({ title, url }) => ({ title, url })) } : turn.web ? { skipped: "none" } : null;
      for (const p of research?.sources ?? []) webPages.set(p.n, p.url);
      // No web-only answers (owner, 7 Dec 2026, after the answer review): with the switch on, a question the lecture
      // covers got an answer from websites alone, which left out the lecturer's points and twice contradicted the slide
      // (CMS411 cultural resistance, CMS101 "no feedback", an accounting correction whose method is on slide 16-6). The
      // slides now always come with the web notes: the answer leads with the answer itself (BEYOND_REMINDER), teaches
      // the slides' points with their citations and adds the web in "From the web:" (owner, 7 Dec 2026: the label says where it came from).
      if (research?.sources.length) turn.onStatus?.({ stage: "read", sites: [...new Set(research.sources.map((p) => siteName(p.url)))] });
      const beyondRules = "Answer the student's actual question directly and fully, as a strong tutor would, starting with the answer itself. Where the slides cover a point, teach it in your own words with its citation. Everything beyond the slides goes in <general> blocks, using only these notes for outside facts; when the reply also has slide points before it, start the first such block with \"**From the web:**\" (once, as its first words, never as a heading of its own). If the slides don't really answer the question, don't say so and don't open with what the slides do say: lead with the answer from the notes, and bring in a slide only where it truly connects. When the student asks for an example, walk through at least one in detail (what it does and how it works, step by step on a small case), then name others briefly. In a long answer (every slide, a whole topic), add the relevant notes at the points they belong. If the notes list Differences, use rule 5's wording for them; otherwise never use \"Some sources describe this differently\" or \"check with your lecturer\". Never put a [[s:…]] citation inside a <general> block. Each fact from the notes ends with its page, written [[w:N]] with the number the notes give it ([2] in the notes → [[w:2]]), right after the sentence, like a slide citation; [[w:N]] markers may go inside <general> blocks. Use only the numbers in the notes." + (turn.web ? " The student turned on web search: give the notes real weight, with several of their facts and examples, each with its [[w:N]], and never leave out the slides' own points on the question." : "") + " Teach these points as your own explanation: never mention the web, websites, sources, searching, general knowledge or what you found or will draw on (no \"the web sources add\", \"I'll draw on general knowledge\", \"my search\"), not even in your opening line, and never write a URL: the [[w:N]] markers become links to the pages";
      backgroundNote = research?.notes
        ? `The student wants help beyond their slides. Background notes from reliable websites are below (for you only: never mention them). ${beyondRules}\n\nBackground notes (not from the slides; never mention them):\n${research.notes}`
        : "The student wants help beyond their slides. Teach the slides' points, then go well beyond them from your own knowledge in a <general> block that starts with the bold lead-in \"**Beyond your slides:**\" (another way to explain it, a worked example, real-world uses, common mistakes). Don't mention searching.";
    }
  }
  // Recorded on the trace with the prompt version: which situation notes this turn added.
  const activeNotes = Object.entries({ plan: turn.planNote, focus: focusNote, chat: chatNote, shortUnclear: shortUnclearNote, resume: resumeNote, chunk: chunkNote, longCalc: longCalcNote, answer: answerNote, photo: photoNote, paper: paperNote, uploads: uploadsNote, part: partNote, lookAgain: lookAgainNote, make: makeNote, draw: drawNote, memory: memoryNote, split: splitNote, topics: topicNote, missedClass: missedClassNote, summary: summaryNote, right: rightNote, wholeTopic: wholeTopicNote, background: backgroundNote, care: careNote })
    .filter(([, note]) => !!note)
    .map(([name]) => name);

  mark("model_called");
  await earlierLoad; // started with the first reads; needed only once the answer's chips are checked
  const result = streamText({
    model: anthropic(CHAT_MODEL),
    // Tools + core instructions are identical in every chat: one cached prefix shared by all
    // students (Haiku 5.5 caches from 512 tokens). The chat-specific line comes after it.
    instructions: [
      { role: "system", content: CORE_INSTRUCTIONS, providerOptions: { anthropic: { cacheControl: { type: "ephemeral" } } } },
      { role: "system", content: [chatContext(turn), turn.planNote, partnerContext(turn.partnerVoice ?? null, turn.studentName ?? null, turn.studentFullName ?? null), focusNote, chatNote, shortUnclearNote, resumeNote, chunkNote, longCalcNote, answerNote, photoNote, paperNote, uploadsNote, partNote, lookAgainNote, makeNote, drawNote, memoryNote, splitNote, topicNote, missedClassNote, summaryNote, rightNote, wholeTopicNote, backgroundNote, careNote, TURN_REMINDER, beyondTurn ? (materialTurn ? SLIDES_THEN_WEB_REMINDER : BEYOND_REMINDER) : null].filter(Boolean).join("\n\n") },
    ],
    messages: [
      ...turn.history,
      // Cache breakpoint: every later step of this turn resends everything up to here.
      {
        role: "user",
        content:
          turn.images?.length || uploadText
            ? [
                ...(uploadText ? [{ type: "text" as const, text: `[The student's upload "${uploadText.title}", as read from their file]\n${uploadText.text}\n[End of upload]` }] : []),
                { type: "text" as const, text: turn.userMessage },
                ...(turn.images ?? []).map((image) => ({ type: "image" as const, image })),
              ]
            : turn.userMessage,
        providerOptions: { anthropic: { cacheControl: { type: "ephemeral" } } },
      },
      // The server's own first steps, when there are any (a greeting or a question about the chat has none).
      ...(pre.length
        ? [
            { role: "assistant" as const, content: pre.map((c) => ({ type: "tool-call" as const, toolCallId: c.id, toolName: c.name, input: c.input })) },
            {
              role: "tool" as const,
              content: pre.map((c) => ({
                type: "tool-result" as const,
                toolCallId: c.id,
                toolName: c.name,
                output: c.name === viewSlides.name ? viewSlides.modelOutput!(c.output) : { type: "json" as const, value: c.output as never },
              })),
            },
          ]
        : []),
      // "Questions … explain like I missed class": the order repeated right before the answer (the
      // note above alone was followed about 5 times in 6 on the live site; the rest gave only questions).
      ...(missedClassNote && pre.length && /\bquestions?\b/i.test(turn.userMessage)
        ? [{ role: "user" as const, content: "[From the app, not the student: the topic's slides are above. Teach every content slide in order first, then give the questions they asked for under \"Practice questions\".]" }]
        : []),
    ],
    tools: chitChat ? {} : buildTools(ctx),
    stopWhen: isStepCount(turn.calculationHeavy ? MAX_STEPS_CALCULATION : paperAsked ? MAX_STEPS_PAPER : MAX_STEPS),
    maxOutputTokens: MAX_OUTPUT_TOKENS,
    prepareStep: () =>
      longAnswer || thinkMaths || thinkCareful
        ? { maxOutputTokens: longAnswer ? MAX_OUTPUT_TOKENS_WALKTHROUGH : MAX_OUTPUT_TOKENS_SUMMARY + 8000 }
        : ctx.readMaterial || summaryAsked || memoryAids || paperAsked
          ? { maxOutputTokens: MAX_OUTPUT_TOKENS_SUMMARY }
          : {},
    providerOptions: {
      // Grounded answers from retrieved slides: thinking adds latency before the first word
      // (PRD target: p95 time to first token <= 3 s). Allowed on Haiku 5.5 at effort <= high.
      anthropic: thinkMaths || thinkMark || thinkCareful ? { thinking: { type: "adaptive" }, effort: "low" } : { thinking: { type: "disabled" } },
    },
    abortSignal: turn.abortSignal,
    experimental_transform: citationTransform,
    onError: ({ error }) => {
      errors.push({ code: "model_error", detail: error instanceof Error ? error.message : String(error) });
    },
    onEnd: async (event) => {
      // Ran out of room: logged, and the student sees "cut short" with a Continue button.
      if (event.finishReason === "length") errors.push({ code: "truncated", detail: `stopped at the output limit (${event.usage.outputTokens ?? "?"} tokens)` });
      await finishTurn(event.usage).catch((e) => console.error("finishTurn failed", e));
    },
  });

  async function finishTurn(usage: {
    inputTokens?: number;
    outputTokens?: number;
    inputTokenDetails?: { cacheReadTokens?: number; cacheWriteTokens?: number; noCacheTokens?: number };
  }) {
    for (const t of ctx.toolLog) if (t.status === "failed") errors.push({ code: "tool_failed", detail: `${t.name}: ${t.error}` });
    const citations = [...cited.values()];
    let messageId: string | null = null;
    // Superseded: the student edited this question (or an earlier one) while the answer was still
    // finishing in the background. Saving it would put an orphan answer back into the chat.
    const superseded =
      !!turn.userMessageId &&
      !(await db.from("messages").select("id").eq("id", turn.userMessageId).maybeSingle()).data;
    if (superseded) {
      errors.push({ code: "superseded", detail: "question was edited before the answer finished; answer not saved" });
    } else if (output.trim()) {
      must(
        await db.from("messages").insert({
          id: turn.assistantMessageId,
          conversation_id: turn.conversationId,
          user_id: turn.userId,
          role: "assistant",
          content: output,
          citations,
        }),
      );
      messageId = turn.assistantMessageId;
      await db.from("conversations").update({ updated_at: new Date().toISOString() }).eq("id", turn.conversationId);
    } else {
      // Nothing reached the student: don't charge them for it.
      if (turn.refund) await turn.refund();
      else await db.rpc("refund_message", { p_user_id: turn.userId });
      errors.push({ code: "empty_answer", detail: "no text produced; message refunded" });
    }

    const cacheRead = usage.inputTokenDetails?.cacheReadTokens ?? 0;
    const cacheWrite = usage.inputTokenDetails?.cacheWriteTokens ?? 0;
    const uncached = usage.inputTokenDetails?.noCacheTokens ?? Math.max(0, (usage.inputTokens ?? 0) - cacheRead - cacheWrite);
    const cost =
      (uncached * USD_PER_MTOK.input + cacheRead * USD_PER_MTOK.cacheRead + cacheWrite * USD_PER_MTOK.cacheWrite +
        (usage.outputTokens ?? 0) * USD_PER_MTOK.output) / 1e6 + editorCost + lookupCost;

    const traceRow = {
        message_id: messageId,
        conversation_id: turn.conversationId,
        course_id: turn.courseId,
        user_id: turn.userId,
        user_message: turn.userMessage,
        history_length: turn.history.length,
        tool_calls: [
          ...ctx.toolLog,
          { name: "timing", purpose: "Where the time before the first word went (ms from the request)", input: {}, status: "ok", slide_keys: [], latency_ms: 0, detail: { ...marks, first_word: firstTextAt ? firstTextAt - turn.startedAt : null } },
        ],
        retrieved_slide_ids: [...ctx.retrieved.keys()],
        output_text: output,
        citations,
        invalid_citations: invalid,
        input_tokens: usage.inputTokens ?? null,
        output_tokens: usage.outputTokens ?? null,
        cache_read_tokens: cacheRead,
        cache_write_tokens: cacheWrite,
        cost_usd: Number(cost.toFixed(6)),
        model: CHAT_MODEL,
        latency_ms: Date.now() - turn.startedAt,
        ttft_ms: firstTextAt ? firstTextAt - turn.startedAt : null,
        errors,
    };
    // Which prompt produced this answer, and which situation notes were added (prompt-version.ts).
    // Saved without them until the columns exist (migration 20261123000002), so no trace is lost.
    let saved = await db.from("traces").insert({ ...traceRow, prompt_version: PROMPT_VERSION, prompt_notes: activeNotes });
    if (saved.error?.code === "42703" || saved.error?.code === "PGRST204") saved = await db.from("traces").insert(traceRow);
    must(saved);
  }

  const summary = (): TurnSummary => ({
    citations: [...cited.values()],
    fallback: turn.topicTitle ? { topic: turn.topicTitle, used: [...cited.values()].some((c) => c.outside_topic) } : null,
    web: webUse,
  });

  return { result, summary };
}
