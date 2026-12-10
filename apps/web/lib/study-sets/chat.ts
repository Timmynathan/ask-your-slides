// One turn of a study set's tutor chat (new version, 10 Dec 2026; flag study_chat). Built from the course
// chat's parts (lib/agent): the same model, citation check on the stream (citations.ts), claim support
// check (support.ts) and answer format. Retrieval is over the student's own files (retrieval.ts).
//
// Order: search the files for the question (before the model, so the first answer is grounded) → attach the
// pages that carry a picture (diagrams, charts, handwriting) → stream the answer with three tools
// (search_files, read_pages, look_at_page) → drop citations that weren't retrieved or don't support their
// sentence → save the answer with its citations and cost.
import "server-only";
import { anthropic } from "@ai-sdk/anthropic";
import { stepCountIs, streamText, tool, type ModelMessage, type TextStreamPart, type ToolSet } from "ai";
import { z } from "zod";
import { createCitationFilter } from "@/lib/agent/citations";
import { CHAT_MODEL } from "@/lib/agent/run";
import { partnerContext } from "@/lib/agent/prompt";
import { supportsClaim } from "@/lib/agent/support";
import type { adminClient } from "@/lib/supabase/admin";
import type { CitationInfo } from "@/lib/study/format";
import { PICTURE_ON_PAGE, fileKey, parsePageKey } from "./keys";
import { MAX_PAGE_IMAGES, pageImages, type PageImage } from "./page-images";
import { STUDY_INSTRUCTIONS, setContext } from "./prompt";
import { readPages, searchFiles, type PageHit, type SetFile } from "./retrieval";

type Db = ReturnType<typeof adminClient>;

const USD_PER_MTOK = { input: 0.1, output: 0.5, cacheRead: 0.01, cacheWrite: 0.125 };
const MAX_STEPS = 6;
const MAX_OUTPUT_TOKENS = 4000;
/** Text before a tool call that is this short (or shorter) is the model talking to itself: dropped. */
const NARRATION_MAX = 240;

/** A cited page, as the answer view shows it (chip "Lecture 5 · p. 12") plus the file for the viewer. */
export interface StudyCitation extends CitationInfo {
  file_id: string;
  page: number;
  /** The file's content hash: the page still opens if the file is deleted and added again. */
  hash?: string;
}

export interface StudyTurn {
  db: Db;
  userId: string;
  chatId: string;
  set: { title: string; school: string | null };
  files: SetFile[];
  /** A chat in one topic of the course: its materials first, then the rest of the course (labelled). */
  topic: { id: string; title: string } | null;
  history: ModelMessage[];
  message: string;
  studentName: string | null;
  /** The study partner's voice (lib/partners.ts): how answers are explained, never the rules. */
  partnerVoice: string | null;
  assistantMessageId: string;
  refund(): Promise<void>;
  startedAt: number;
}

export function runStudyTurn(turn: StudyTurn) {
  const { db } = turn;
  const retrieved = new Map<string, PageHit>();
  const cited = new Map<string, StudyCitation>();
  const errors: { code: string; detail: string }[] = [];
  const byN = new Map(turn.files.map((f) => [f.n, f]));
  const remember = (hits: PageHit[]) => hits.forEach((h) => retrieved.set(h.key, h));
  const shown = (hits: PageHit[]) => hits.map((h) => ({ key: h.key, file: h.file.title, page: h.page, text: h.text }));
  let output = "";

  // A topic chat (like the live topic chats): the topic's materials first; the rest of the course only when the
  // topic has too little on it, and those pages are marked so the answer can say where they come from.
  const inTopic = turn.topic ? turn.files.filter((f) => f.topic_id === turn.topic!.id) : turn.files;
  const elsewhere = turn.topic ? turn.files.filter((f) => f.topic_id !== turn.topic!.id) : [];
  async function scopedSearch(query: string): Promise<PageHit[]> {
    const hits = await searchFiles(db, inTopic.length ? inTopic : turn.files, query, 8);
    if (!turn.topic || hits.length >= 3 || !elsewhere.length) return hits;
    return [...hits, ...(await searchFiles(db, elsewhere, query, 5))];
  }
  const topicNote = turn.topic
    ? `This chat is about the topic "${turn.topic.title}" of the course (files ${inTopic.map((f) => `F${f.n}`).join(", ") || "none yet"}). Answer from its pages first. Pages from other topics of the course are marked outside="true": use them only when the topic doesn't cover the question, and say in a few words that it comes from elsewhere in the course.`
    : null;

  const tools: ToolSet = {
    search_files: tool({
      description: "Search the student's files for a topic, term or question. Returns matching pages with their keys.",
      inputSchema: z.object({ query: z.string().min(2).max(300) }),
      execute: async ({ query }) => {
        const hits = await scopedSearch(query);
        remember(hits);
        return hits.length ? { pages: shown(hits) } : { pages: [], note: "Nothing in the files matches. Try other words before saying the files don't cover it." };
      },
    }),
    read_pages: tool({
      description: "Read whole pages of one file, in order: for a lecture overview, the pages around a search hit, or 'explain page 12'. At most 12 pages per call.",
      inputSchema: z.object({ file: z.string().regex(/^F\d{1,3}$/i), from: z.number().int().min(1), to: z.number().int().min(1) }),
      execute: async ({ file, from, to }) => {
        const f = byN.get(Number(file.slice(1)));
        if (!f) return { error: `There is no file ${file}. Files: ${turn.files.map((x) => fileKey(x.n)).join(", ")}.` };
        const pages = await readPages(db, f, from, Math.max(from, to));
        remember(pages);
        return { file: f.title, pages: shown(pages) };
      },
    }),
    look_at_page: tool({
      description: "See pages as they look (diagrams, charts, handwriting, tables). Only pages already returned this turn. PDFs and photos only.",
      inputSchema: z.object({ keys: z.array(z.string()).min(1).max(MAX_PAGE_IMAGES) }),
      execute: async ({ keys }) => {
        const pages = keys.map((k) => retrieved.get(k.toUpperCase())).filter((p): p is PageHit => !!p);
        if (!pages.length) return { ok: false, note: "Find the page first (search_files or read_pages)." };
        const images = await pageImages(db, pages);
        return images.length ? { ok: true, images } : { ok: false, note: "These pages can't be shown as images (Word or PowerPoint): use their text, which describes their pictures." };
      },
      toModelOutput: ({ output: out }) => {
        const r = out as { ok: boolean; images?: PageImage[]; note?: string };
        if (!r.images?.length) return { type: "json", value: { ok: r.ok, note: r.note ?? null } };
        return {
          type: "content",
          value: r.images.flatMap((i) => [
            { type: "text" as const, text: `Page ${i.key}:` },
            { type: "file" as const, mediaType: i.mediaType, data: { type: "data" as const, data: i.data } },
          ]),
        };
      },
    }),
  };

  return {
    async start() {
      // The server's first search: the question itself (plus the last question for short follow-ups).
      const lastAsk = [...turn.history].reverse().find((m) => m.role === "user");
      const query = turn.message.length < 40 && typeof lastAsk?.content === "string" ? `${lastAsk.content.slice(0, 300)}\n${turn.message}` : turn.message;
      const hits = await scopedSearch(query).catch((e) => {
        errors.push({ code: "presearch_failed", detail: e instanceof Error ? e.message : String(e) });
        return [] as PageHit[];
      });
      remember(hits);
      // Pages that carry a picture (from their read text) are sent as they look, up to MAX_PAGE_IMAGES.
      const pictured = hits.filter((h) => PICTURE_ON_PAGE.test(h.text)).slice(0, 2);
      const images = pictured.length ? await pageImages(db, pictured) : [];

      const excerpts = hits.length
        ? hits.map((h) => `<page key="${h.key}" file="${h.file.title}" page="${h.page}"${turn.topic && h.file.topic_id !== turn.topic.id ? ' outside="true"' : ""}>\n${h.text}\n</page>`).join("\n\n")
        : "(No page matched the question.)";
      const userContent = [
        { type: "text" as const, text: `[From the app, not the student: pages from the student's files that match this message]\n${excerpts}` },
        ...images.flatMap((i) => [
          { type: "text" as const, text: `[How page ${i.key} looks]` },
          { type: "file" as const, data: i.data, mediaType: i.mediaType },
        ]),
        { type: "text" as const, text: turn.message },
      ];

      const result = streamText({
        model: anthropic(CHAT_MODEL),
        system: [
          { role: "system", content: STUDY_INSTRUCTIONS, providerOptions: { anthropic: { cacheControl: { type: "ephemeral" } } } },
          { role: "system", content: [setContext(turn.set, turn.files, null), topicNote, partnerContext(turn.partnerVoice, turn.studentName)].filter(Boolean).join("\n\n") },
        ],
        messages: [...turn.history, { role: "user", content: userContent }],
        tools,
        stopWhen: stepCountIs(MAX_STEPS),
        maxOutputTokens: MAX_OUTPUT_TOKENS,
        providerOptions: { anthropic: { thinking: { type: "disabled" } } },
        experimental_transform: citationTransform,
        onError: ({ error }) => {
          errors.push({ code: "model_error", detail: error instanceof Error ? error.message : String(error) });
        },
        onEnd: async (event) => {
          if (event.finishReason === "length") errors.push({ code: "truncated", detail: `stopped at ${event.usage.outputTokens ?? "?"} tokens` });
          await finish(event.usage).catch((e) => console.error("study turn save failed", e));
        },
      });
      return result;
    },
    summary: () => ({ citations: [...cited.values()] }),
  };

  // Citation check on the stream (same filter as the course chat) + narration guard.
  function citationTransform() {
    const filters = new Map<string, ReturnType<typeof createCitationFilter>>();
    const filterFor = (id: string) => {
      let f = filters.get(id);
      if (!f) {
        f = createCitationFilter({
          isAllowed: (k) => retrieved.has(k),
          supports: (k, claim) => supportsClaim(claim, retrieved.get(k)?.text).ok,
          onUnsupported: (k) => errors.push({ code: "citation_unsupported", detail: k }),
          onInvalid: (k) => errors.push({ code: "citation_invalid", detail: k }),
          onCited: (k) => {
            const h = retrieved.get(k)!;
            const outside = !!turn.topic && h.file.topic_id !== turn.topic.id;
            cited.set(k, { slide_key: k, material_title: h.file.title, material_kind: "notes", slide_number: h.page, file_id: h.file.id, page: h.page, hash: h.file.content_hash, ...(outside ? { outside_topic: true } : {}) });
          },
        });
        filters.set(id, f);
      }
      return f;
    };
    type Ctrl = TransformStreamDefaultController<TextStreamPart<ToolSet>>;
    type Held = { start: TextStreamPart<ToolSet>; raw: string; released: boolean };
    const held = new Map<string, Held>();
    const emit = (c: Ctrl, id: string, text: string) => {
      if (!text) return;
      output += text;
      c.enqueue({ type: "text-delta", id, text } as TextStreamPart<ToolSet>);
    };
    const release = (c: Ctrl, id: string, h: Held) => {
      h.released = true;
      c.enqueue(h.start);
      // A block after an earlier one starts on a new paragraph.
      const lead = output.trim() && !output.endsWith("\n") ? "\n\n" : "";
      emit(c, id, filterFor(id).push(lead + h.raw));
    };
    return new TransformStream<TextStreamPart<ToolSet>, TextStreamPart<ToolSet>>({
      transform(part, c) {
        switch (part.type) {
          case "text-start":
            held.set(part.id, { start: part, raw: "", released: false });
            return;
          case "text-delta": {
            const h = held.get(part.id);
            if (!h) return c.enqueue(part);
            if (h.released) return emit(c, part.id, filterFor(part.id).push(part.text));
            h.raw += part.text;
            if (h.raw.length > NARRATION_MAX) release(c, part.id, h);
            return;
          }
          case "text-end": {
            const h = held.get(part.id);
            if (h && !h.released && h.raw.trim()) release(c, part.id, h);
            if (h?.released) {
              emit(c, part.id, filterFor(part.id).flush());
              c.enqueue(part);
            }
            held.delete(part.id);
            return;
          }
          case "tool-input-start":
          case "tool-call":
            // Text still held when a tool call starts was narration ("Let me look at…"): dropped.
            for (const [id, h] of held) {
              if (!h.released) {
                if (h.raw.trim()) errors.push({ code: "narration_dropped", detail: h.raw.slice(0, 200) });
                held.delete(id);
              }
            }
            return c.enqueue(part);
          default:
            return c.enqueue(part);
        }
      },
    });
  }

  async function finish(usage: { inputTokens?: number; outputTokens?: number; inputTokenDetails?: { cacheReadTokens?: number; cacheWriteTokens?: number; noCacheTokens?: number } }) {
    const cacheRead = usage.inputTokenDetails?.cacheReadTokens ?? 0;
    const cacheWrite = usage.inputTokenDetails?.cacheWriteTokens ?? 0;
    const uncached = usage.inputTokenDetails?.noCacheTokens ?? Math.max(0, (usage.inputTokens ?? 0) - cacheRead - cacheWrite);
    const cost = (uncached * USD_PER_MTOK.input + cacheRead * USD_PER_MTOK.cacheRead + cacheWrite * USD_PER_MTOK.cacheWrite + (usage.outputTokens ?? 0) * USD_PER_MTOK.output) / 1e6;
    if (!output.trim()) {
      // Nothing reached the student: not charged, and no empty answer saved.
      await turn.refund();
      console.error("study turn: empty answer", turn.chatId, JSON.stringify(errors).slice(0, 500));
      return;
    }
    const { error } = await db.from("study_messages").insert({
      id: turn.assistantMessageId,
      chat_id: turn.chatId,
      user_id: turn.userId,
      role: "assistant",
      content: output,
      citations: [...cited.values()],
      model: CHAT_MODEL,
      input_tokens: usage.inputTokens ?? null,
      output_tokens: usage.outputTokens ?? null,
      cost_usd: Number(cost.toFixed(6)),
      latency_ms: Date.now() - turn.startedAt,
      errors: errors.length ? errors : null,
    });
    if (error) console.error("study_messages insert failed", error.message);
    await db.from("study_chats").update({ updated_at: new Date().toISOString() }).eq("id", turn.chatId);
  }
}

export { parsePageKey };
