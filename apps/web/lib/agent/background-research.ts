import "server-only";
// Background from outside the slides, looked up on the web (owner, 25 Nov 2026: Alheri asked for more on her
// Media Law cases and got only the slides' one line per case; "court cases, laws, people, events… e.t.c").
//
// Who decides: a model, not a word list (owner: "using matching text is something I generally frown against").
// First tried as a tool the chat model could call: in 8 test questions it never called it, even for "tell me
// more about Hicklin" (Haiku sticks to the slides when they say anything). So a small, focused call decides
// for every message (decideLookup, run alongside the first slide search, ~0.01 US cents), and the research runs
// in its own call (researchBackground): with web search inside the answer itself, Haiku split its reply into
// many small blocks (sentences broken across paragraphs, a cut opening) and once wrote "from my search"
// without searching.
import { anthropic } from "@ai-sdk/anthropic";
import { generateText, isStepCount } from "ai";

const MODEL = process.env.CHAT_MODEL ?? "claude-haiku-5-5";
const USD_PER_MTOK = { input: 0.1, output: 0.5 };
const USD_PER_WEB_SEARCH = 0.01; // $10 per 1,000 searches
export const MAX_LOOKUPS = 4; // items per answer: the slides' case lists run to four (ISM413 obscenity)
const DECIDE_TIMEOUT_MS = 8_000;
const RESEARCH_TIMEOUT_MS = 30_000;

const cost = (usage: { inputTokens?: number; outputTokens?: number }, searches = 0) =>
  ((usage.inputTokens ?? 0) * USD_PER_MTOK.input + (usage.outputTokens ?? 0) * USD_PER_MTOK.output) / 1e6 + searches * USD_PER_WEB_SEARCH;

const DECIDE = `You help a study app for university students in Nigeria decide some things about the student's latest message.

1. wellbeing: does it suggest the student may be in danger or serious distress (thoughts of ending their life or harming themselves, abuse or assault, feeling unsafe, a crisis)? Ordinary exam stress, tiredness or frustration ("I'm so stressed", "I'm going to fail", "this course is killing me") is not this.

2. lookup: does a good reply to the student's latest message need facts from outside their lecture slides about specific named things, such as court cases, laws and statutes, people, organisations, events, treaties, reports or historical episodes?

Answer yes when the student wants to know more about such a thing than lecture slides usually give: what happened in it, who was involved, when, what was decided or enacted, what a law contains or how it came about, its background or consequences ("tell me more about Hicklin", "the important cases", "what does the Cybercrimes Act do", "tell me more about the NBC Code", "who was on the MacBride Commission"). Always yes when they ask for more than, or beyond, what their slides say about a named thing. Use the previous reply for what "it", "that case" or "the second one" refers to.
Answer no for ideas, definitions, theories, processes and calculations a tutor explains from knowledge; for questions about what the slides themselves say; for explaining a whole topic or lecture ("tell me everything on X", "talk to me about X", "explain like I missed class"), summaries, overviews, quizzes, practice questions, "explain every slide", and small talk or questions about the app: the student can ask about a particular case or law afterwards.

Also answer no when the student only restates or quotes what their slides say ("it said the Lagos Weekly Record inspired Azikiwe") or asks what a phrase on a slide means.

Also answer no when the student asks the tutor to write a piece of work for them, such as a sample report, letter, memo, press release, essay or proposal, even "an actual report with actual information" or "a real one": that is the tutor writing a realistic example, not finding a real document. Yes only when they ask about a specific real, named document (what the 2023 CBN Annual Report says).

3. make: is the student asking the tutor to produce study material from the lecture or course, rather than asking about its content? Questions of any kind (fill-in-the-gap, multiple choice, true/false, practice, exam-style, a quiz), flashcards, notes, an outline or a table, or a sample piece of writing in a form the course teaches (a report, letter, memo, press release), in any wording or English ("set fill in the blank questions from this", "drop some MCQs", "give me questions on this topic", "make flashcards", "write a report using these structures", "an actual report with actual information"). No for questions about what something is or means, and for answering a question the tutor asked.

4. paper: only when the student attached photos: are they asking you to answer the questions in them (a test, past paper, CA, assignment or worksheet), in any wording ("what are the answers", "solve this", "do these for me", "answers pls")? No when there are no photos, or when they ask about one point or want a photo explained.

5. careful: would a correct reply need careful step-by-step reasoning that is easy to get wrong: a calculation or worked example, answering questions for the student ("answer the quiz questions", "solve these", a test, exercise, assignment or past-paper question, an answer key or model answers), judging whether the student's answer is right, a question that turns on dates, periods or figures read from a table, or applying a definition to a specific case (is this the sample or the population, which division goes with which result)? No for explaining a topic, definitions, summaries, small talk and questions about the app.

6. beyond: is the student explicitly asking for more than their slides or notes give on the topic, or for help from outside them: from the internet, online sources, websites, textbooks, "not just the notes", "explanation beyond my slides", deeper than the notes, in any wording or English? Answer from their words in this message (or a request in the previous message they are repeating), not from how hard the topic is. No when they only want an explanation, more detail on a slide, or a named case, law, person or event (that is lookup).

7. reply: does the previous reply end with a question or offer to the student, and is the latest message the student's answer to it (an answer to a quiz question, "yes", "no", "b", "the second one", "go on")? No when the student asks something new or asks their question again, even a short one.

8. slides: is the student asking about their own course materials themselves: whether their slides or notes cover something, where or in which lecture it is, or what the slides say about it ("is there anywhere in my notes where X was discussed?", "which lecture covers X?", "did we do X?", "what do my slides say about X?"), or asking to explain, summarise, solve or go through a particular slide, lecture, deck, topic or question of theirs ("explain slide 9 of …", "explain every slide of …", "explain this lecture like I missed the class", "solve the question on slide 25", "summarise the week one slides"), or continuing such a walk-through ("next", "keep going", a number or letter picking an item from the previous reply)? No for ordinary questions about a topic ("what is X?", "explain X", "how does X work?").


9. chat: is the message only small talk or about something other than the course content: a greeting, thanks, how they are, a remark about their exams, timetable or mood, or a question about the app itself ("How are you doing", "thank you", "exam is starting dec 7")? No when it asks or says anything about a topic, the slides or their studies' content.

Reply with JSON only: {"wellbeing": true or false, "lookup": true or false, "beyond": true or false, "reply": true or false, "slides": true or false, "make": true or false, "paper": true or false, "careful": true or false, "chat": true or false, "about": "what the student is asking about, in their own terms, or empty"}. In "about", never add names or examples the student and the previous reply didn't mention: for "the important cases", write "the important cases in this lecture's slides".`;

export interface LookupDecision {
  /** The student may be in danger or serious distress (prompt rule 18; owner, 25 Nov 2026). */
  wellbeing: boolean;
  lookup: boolean;
  /** The student wants something made from the lecture (questions, flashcards, notes), not a question answered (owner, 26 Nov 2026: Oma's "set fill in the blank questions from this" was searched for as content). */
  make: boolean;
  /** Photos of a paper whose questions the student wants answered (owner's review, 30 Nov 2026: "What are the answers" with an ECO205 CA photo got "I can't give you the answer key"). */
  paper: boolean;
  /** Needs careful reasoning (owner's review, 30 Nov 2026: sample vs population, swapped answers, a misread titration): the answer thinks briefly first. */
  careful: boolean;
  /** Asks for help beyond the slides or from the web (owner, 2 Dec 2026: a 0/10 "it just reads your slides to me… I need help from places online"). */
  beyond: boolean;
  /** The message answers the previous reply's question or offer (owner's test, 2 Dec 2026: a re-asked question was taken as a reply and the web search skipped). */
  reply: boolean;
  /** Asks about their own slides (is X in my notes, which lecture): with "Search the web" on, the slides are still
   *  checked and cited first (owner, 2 Dec 2026: Seyi's "is there anywhere in my notes where onshore and offshore
   *  outsourcing was discussed?" got "No" from a web-only answer that never saw the outsourcing slides). */
  slides: boolean;
  /** Small talk or not about the course content (owner's review, 3 Dec 2026: "How are you doing" with the Web switch
   *  on ran a web search): no web search, so the student's daily web searches aren't used up. */
  chat: boolean;
  about: string;
  cost: number;
}

export async function decideLookup(message: string, previousAnswer: string | null, lecture: string | null, course: string, abortSignal?: AbortSignal, photos = 0): Promise<LookupDecision> {
  try {
    const { text, usage } = await generateText({
      model: anthropic(MODEL),
      system: DECIDE,
      messages: [
        {
          role: "user",
          content: `Course: ${course}${lecture ? `\nLecture: ${lecture}` : ""}${previousAnswer ? `\n\nThe previous reply (start):\n${previousAnswer.slice(0, 1500)}` : ""}\n\nThe student's latest message${photos ? ` (with ${photos} photo${photos > 1 ? "s" : ""} attached)` : " (no photos)"}:\n${message.slice(0, 1500)}`,
        },
      ],
      maxOutputTokens: 130,
      abortSignal: abortSignal ? AbortSignal.any([abortSignal, AbortSignal.timeout(DECIDE_TIMEOUT_MS)]) : AbortSignal.timeout(DECIDE_TIMEOUT_MS),
      providerOptions: { anthropic: { thinking: { type: "disabled" } } },
    });
    const json = JSON.parse(text.match(/\{[\s\S]*\}/)?.[0] ?? "{}") as { wellbeing?: unknown; lookup?: unknown; make?: unknown; paper?: unknown; careful?: unknown; chat?: unknown; beyond?: unknown; reply?: unknown; slides?: unknown; about?: unknown };
    return { wellbeing: json.wellbeing === true, lookup: json.lookup === true, make: json.make === true, paper: photos > 0 && json.paper === true, careful: json.careful === true, chat: json.chat === true, beyond: json.beyond === true, reply: json.reply === true, slides: json.slides === true, about: typeof json.about === "string" ? json.about.slice(0, 200) : "", cost: cost(usage) };
  } catch {
    return { wellbeing: false, lookup: false, make: false, paper: false, careful: false, chat: false, beyond: false, reply: false, slides: false, about: "", cost: 0 };
  }
}

const RESEARCH = `You research background for a university tutor in Nigeria. You get the student's question, what it is about, and the lecture slides it relates to. Work out the specific things to look up (court cases, laws, people, organisations, events and the like): the ones the student asks about, or for "the important cases" and the like, the ones the slides list, most important first; at most ${MAX_LOOKUPS}. Only items the student or the slides name: never add others (the "what to look up" line is a short summary, not a list to follow). Look up each one with web_search, one search per item (add "Nigeria" when the item is Nigerian).

Then write short notes, one section per item, headed with its name as the slides give it:
- Confirmed facts: what the sources clearly support. For a case: the parties and what happened, the court and year, what was decided and why. For a law: when and by whom it was made, what it does, key sections. For a person: who they are and what they did that matters here. For an event: when, where, what happened and its consequences. Name the kind of source in words (a law report, a government site, a university page, a news site); no links.
- Differences: only where a source states something that contradicts what the slides state about the same thing (a different year, court, country, title or number), stated neutrally, with the slide's version beside it. A detail the slides don't give, another reason or example alongside the slides' ones, or something you couldn't confirm is not a difference: put it under Confirmed facts or Not confirmed. When there is no real contradiction, leave this heading out.
- Not confirmed: anything you couldn't confirm, in one line. If you found nothing reliable on an item, say exactly that. No suggestions for where the student could look.
Never guess or fill gaps from memory. Plain text, no preamble.`;

export interface BackgroundResearch {
  notes: string;
  queries: string[];
  cost: number;
}

export async function researchBackground(
  input: { question: string; about: string; slides: string; previousAnswer: string | null; lecture: string | null; course: string },
  abortSignal?: AbortSignal,
): Promise<BackgroundResearch> {
  const { text, usage, steps } = await generateText({
    model: anthropic(MODEL),
    system: RESEARCH,
    messages: [
      {
        role: "user",
        content:
          `Course: ${input.course}${input.lecture ? `\nThis chat is about the lecture "${input.lecture}": for "the important cases" and the like, use the ones its slides list.` : ""}` +
          `${input.previousAnswer ? `\n\nThe tutor's previous reply (for what "it" or "the second one" refers to):\n${input.previousAnswer.slice(0, 3000)}` : ""}` +
          `\n\nSlides:\n${input.slides.slice(0, 12_000)}\n\nThe student's question: ${input.question.slice(0, 1000)}\nWhat to look up: ${input.about || "(work it out from the question)"}`,
      },
    ],
    tools: { web_search: anthropic.tools.webSearch_20250305({ maxUses: MAX_LOOKUPS, blockedDomains: WEB_BLOCKED_SITES }) },
    stopWhen: isStepCount(MAX_LOOKUPS + 2),
    maxOutputTokens: 1500,
    abortSignal: abortSignal ? AbortSignal.any([abortSignal, AbortSignal.timeout(RESEARCH_TIMEOUT_MS)]) : AbortSignal.timeout(RESEARCH_TIMEOUT_MS),
    providerOptions: { anthropic: { thinking: { type: "disabled" } } },
  });
  const queries = steps.flatMap((s) => s.toolCalls).filter((c) => c.toolName === "web_search").map((c) => String((c.input as { query?: string })?.query ?? ""));
  // No search ran: the notes would be from memory, which is what this step exists to avoid.
  return { notes: queries.length ? text.trim() : "", queries, cost: cost(usage, queries.length) };
}

// Sites the web search never uses (owner, 2 Dec 2026: "fix the weaker websites"). Built from the 400-odd sites the
// first day's searches used: uploaded student documents and essay banks (anyone can post, often wrong), homework
// Q&A and forums, AI-written content sites, open blogging platforms, social media, shops, patents and machine-
// translated copies. Subdomains are included (blogspot.com covers every *.blogspot.com). Good sites (Wikipedia,
// university pages, OpenStax, LibreTexts, Britannica, professional bodies) stay in by not being here.
export const WEB_BLOCKED_SITES = [
  // uploaded documents, essay and notes banks
  "scribd.com", "studocu.com", "coursehero.com", "slideshare.net", "academia.edu", "docsity.com", "ukessays.com", "ipl.org", "bartleby.com", "studymode.com",
  // homework answers, Q&A and forums
  "brainly.com", "chegg.com", "quizlet.com", "quora.com", "reddit.com", "wyzant.com", "proprofs.com", "mathforums.com", "answers.com",
  // research papers and patents (too specialised for revision)
  "arxiv.org", "researchgate.net", "uspto.gov", "patents.google.com",
  // AI-written or content-farm sites seen in the first day's results
  "thinka.ai", "financebrain.ai", "lawwriter.ai", "ai-math.ai", "oreateai.com", "mathblog.com", "locall.host", "pastpaperhero.com", "sparkl.me", "fastercapital.com", "indiafreenotes.com", "geektonight.com",
  // open blogging platforms
  "medium.com", "dev.to", "substack.com", "blogspot.com", "weebly.com", "wordpress.com", "hubpages.com",
  // social media, video and shops
  "linkedin.com", "facebook.com", "instagram.com", "x.com", "twitter.com", "tiktok.com", "pinterest.com", "youtube.com", "alibaba.com", "amazon.com",
  // machine-translated copies of other pages
  "translate.goog",
];

// Beyond the slides on a whole topic (owner, 2 Dec 2026): when the student turns on "Search the web" in the chat
// box, or asks for help from outside their slides. Not named items (that is researchBackground): what reliable
// sources add to the topic the slides teach.
export const MAX_TOPIC_SEARCHES = 3;

const RESEARCH_TOPIC = `You research for a university tutor in Nigeria. The student wants more than their lecture slides give on what they are asking about. You get their question and the slides it relates to. Search the web (at most ${MAX_TOPIC_SEARCHES} searches, each on a different angle) for what reliable sources (university course pages, textbooks, professional bodies, encyclopaedias, government or standards sites) add beyond the slides on this question: a clearer or different way to explain it, a worked example, real-world uses (Nigerian ones when they fit), common mistakes and how to avoid them, and related points a textbook covers that the slides don't.

Then write short notes under these headings (leave out a heading with nothing under it):
- Beyond the slides: the useful points, each in a line or two, ending with the full web address of the page it comes from in angle brackets, e.g. <https://cs50.harvard.edu/…>.
- Example: one worked example or real case from the sources, with its numbers or facts, if they give one, ending with its page's address the same way.
- Differences: only where a source states something that contradicts what the slides state about the same thing, neutrally, with the slide's version beside it.
Prefer university and textbook pages, encyclopaedias, professional and standards bodies; leave out forums, interview-prep sites, opinion blogs and research papers unless nothing better covers the point.
Never guess or fill gaps from memory: only what the sources say. Plain text, no preamble, no remarks about your searching or the sources' quality.
Copy each address exactly as the search gave it.`;

export interface TopicResearch extends BackgroundResearch {
  /** The pages the notes cite, by their number in the notes ([1] → n: 1). Only pages the search really returned. */
  sources: { n: number; title: string; url: string }[];
}

export async function researchTopic(
  input: { question: string; about: string; slides: string; previousAnswer: string | null; lecture: string | null; course: string },
  abortSignal?: AbortSignal,
): Promise<TopicResearch> {
  const { text, usage, steps, sources } = await generateText({
    model: anthropic(MODEL),
    system: RESEARCH_TOPIC,
    messages: [
      {
        role: "user",
        content:
          `Course: ${input.course}${input.lecture ? `\nLecture: ${input.lecture}` : ""}` +
          `${input.previousAnswer ? `\n\nThe tutor's previous reply (for what "it" or "that" refers to):\n${input.previousAnswer.slice(0, 2000)}` : ""}` +
          `\n\nSlides:\n${input.slides.slice(0, 10_000)}\n\nThe student's question: ${input.question.slice(0, 1000)}\nWhat it is about: ${input.about || "(work it out from the question)"}`,
      },
    ],
    tools: { web_search: anthropic.tools.webSearch_20250305({ maxUses: MAX_TOPIC_SEARCHES, blockedDomains: WEB_BLOCKED_SITES }) },
    stopWhen: isStepCount(MAX_TOPIC_SEARCHES + 2),
    maxOutputTokens: 1500,
    abortSignal: abortSignal ? AbortSignal.any([abortSignal, AbortSignal.timeout(RESEARCH_TIMEOUT_MS)]) : AbortSignal.timeout(RESEARCH_TIMEOUT_MS),
    providerOptions: { anthropic: { thinking: { type: "disabled" } } },
  });
  const queries = steps.flatMap((s) => s.toolCalls).filter((c) => c.toolName === "web_search").map((c) => String((c.input as { query?: string })?.query ?? ""));
  // Only the last step's text: earlier steps hold the model's lines before each search ("I'll run a search…").
  const finalText = (steps.at(-1)?.text ?? text).trim();
  const cut = finalText.search(/^\s*SOURCES USED:/im);
  let notes = (cut >= 0 ? finalText.slice(0, cut) : finalText).trim();
  // A line before the notes about searching ("I'll run a search on …"): the notes start at their first heading.
  const head = notes.search(/(^|\n|\.)\s*(Beyond the slides|Example|Differences)\b/);
  if (head > 0 && head < 400) notes = notes.slice(head).replace(/^[.\s]+/, "");
  const numbered = numberWebPages(notes, (sources ?? []).flatMap((s) => (s.sourceType === "url" ? [{ url: s.url, title: s.title ?? "" }] : [])));
  notes = numbered.notes;
  const links = numbered.pages;
  return { notes: queries.length ? notes : "", queries, sources: queries.length ? links : [], cost: cost(usage, queries.length) };
}

/** Each point of the web notes ends with its page's address; the server numbers the pages itself ([1], [2] …, by
 *  first use), and only pages the search really returned (matched loosely: http/https, "www.", a trailing slash).
 *  Any other address is removed, so the answer can only cite real pages, by numbers that can't drift (the model's
 *  own numbering did: its notes said [12] and [16] while its list ran 1 to 6). */
export function numberWebPages(notes: string, results: { url: string; title: string }[]): { notes: string; pages: TopicResearch["sources"] } {
  const norm = (u: string) => u.replace(/^https?:\/\/(www\.)?/, "").replace(/[/#]+$/, "").toLowerCase();
  const found = new Map(results.filter((r) => /^https?:\/\//.test(r.url)).map((r) => [norm(r.url), r] as const));
  const pages: TopicResearch["sources"] = [];
  const text = notes.replace(/\s*[<(\[]?(https?:\/\/[^\s<>()\]]+)[>)\]]?/g, (_, raw: string) => {
    const hit = found.get(norm(raw.replace(/[.,;]+$/, "")));
    if (!hit) return "";
    let page = pages.find((p) => p.url === hit.url);
    if (!page && pages.length < 8) pages.push((page = { n: pages.length + 1, url: hit.url, title: (hit.title || new URL(hit.url).hostname).slice(0, 120) }));
    return page ? ` [${page.n}]` : "";
  });
  return { notes: text, pages };
}
