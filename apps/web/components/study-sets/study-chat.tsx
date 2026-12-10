"use client";

// A study set's tutor chat (new version, 10 Dec 2026; flag study_chat), laid out like the course chat
// (components/study/chat-panel.tsx): full height, the study partner's cast and greeting when empty, answers
// beside the partner's face, the rounded chat box at the bottom. Questions are answered from the student's
// own files with page citations (server: app/api/study-chat); a citation opens the page beside the chat.
import { useChat } from "@ai-sdk/react";
import { DefaultChatTransport, type UIMessage } from "ai";
import { ArrowUp, ChevronLeft, ChevronRight, ExternalLink, Loader2, Square, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { PartnerCast } from "@/components/chat/partner-cast";
import { Mascot } from "@/components/mascot/mascot";
import { Answer } from "@/components/study/answer";
import { PartnerPicker } from "@/components/study/partner-picker";
import { Typewriter } from "@/components/ui/typewriter";
import { fill, pick, PARTNERS, type PartnerId } from "@/lib/partners";
import type { CitationInfo } from "@/lib/study/format";

export type Citation = CitationInfo & { file_id: string; page: number; hash?: string };
type Meta = { citations?: Citation[]; remaining?: number; truncated?: boolean };
type Msg = UIMessage<Meta>;

export interface StoredMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  citations: Citation[];
}

const textOf = (m: Msg | undefined) => (m?.parts ?? []).map((p) => (p.type === "text" ? p.text : "")).join("");
const toUi = (rows: StoredMessage[]): Msg[] => rows.map((r) => ({ id: r.id, role: r.role, parts: [{ type: "text", text: r.content }], metadata: { citations: r.citations } }));

function errorText(error: Error): string {
  try {
    const b = JSON.parse(error.message);
    if (b?.error) return String(b.error);
  } catch {
    if (error.message && !error.message.startsWith("{")) return error.message;
  }
  return "Something went wrong. Try again.";
}

export function StudyChat({
  setId,
  setTitle,
  chatId: initialChatId,
  initialMessages,
  ready,
  suggestions = [],
  partner,
  onPartnerChange,
  studentName = null,
  onCite,
  onChatStarted,
  autoAsk = null,
  topicId = null,
}: {
  /** A chat in one topic of the course (its materials first), or null for the whole course. */
  topicId?: string | null;
  setId: string;
  setTitle: string;
  /** The chat to show (null: a new one, made when the first question is sent). */
  chatId: string | null;
  initialMessages: StoredMessage[];
  /** Has at least one file ready to answer from. */
  ready: boolean;
  suggestions?: string[];
  /** The student's study partner (the same four as the course chat): face, greeting and voice. */
  partner: PartnerId;
  onPartnerChange(id: PartnerId): void;
  studentName?: string | null;
  /** A citation was tapped: open that page beside the chat. */
  onCite(c: Citation): void;
  /** The first question of a new chat: the chat now exists (for the sidebar's list). */
  onChatStarted?(chat: { id: string; title: string; topic_id: string | null }): void;
  /** A question typed on the home page: sent once when the chat opens. */
  autoAsk?: string | null;
}) {
  const [chatId, setChatId] = useState(initialChatId);
  const [input, setInput] = useState("");
  const [left, setLeft] = useState<number | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const [picking, setPicking] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);
  const p = PARTNERS[partner];

  const transport = useMemo(
    () =>
      new DefaultChatTransport<Msg>({
        api: "/api/study-chat",
        // The server keeps the history: send only the new message and its chat.
        prepareSendMessagesRequest: ({ messages, body }) => ({ body: { chat_id: body?.chat_id, message: textOf(messages.at(-1)), message_id: messages.at(-1)?.id } }),
      }),
    [],
  );
  const { messages, sendMessage, status, stop, error, clearError } = useChat<Msg>({
    transport,
    messages: toUi(initialMessages),
    generateId: () => crypto.randomUUID(),
    onFinish: ({ message }) => {
      if (typeof message.metadata?.remaining === "number") setLeft(message.metadata.remaining);
    },
  });
  const busy = status === "submitted" || status === "streaming";
  const last = messages.at(-1);
  const waitingForWords = status === "submitted" || (status === "streaming" && (last?.role !== "assistant" || !textOf(last).trim()));
  const shownError = failure ?? (error ? errorText(error) : null);

  // Follow the answer as it streams.
  useEffect(() => {
    const el = scrollRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [messages, status]);

  // Every citation seen in this chat, by key (the latest wins).
  const citations = useMemo(() => {
    const map = new Map<string, Citation>();
    for (const m of messages) for (const c of m.metadata?.citations ?? []) map.set(c.slide_key, c);
    return map;
  }, [messages]);

  async function ensureChat(first: string): Promise<string | null> {
    if (chatId) return chatId;
    const r = await fetch(`/api/study-sets/${setId}/chats`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(topicId ? { topic_id: topicId } : {}) }).catch(() => null);
    const b = await r?.json().catch(() => null);
    if (!r?.ok || !b?.id) {
      setFailure(b?.error ?? "Couldn't start a chat. Try again.");
      return null;
    }
    setChatId(b.id);
    onChatStarted?.({ id: b.id, title: first.slice(0, 80), topic_id: topicId });
    return b.id as string;
  }

  async function ask(text: string) {
    const q = text.trim();
    if (!q || busy || !ready) return;
    setFailure(null);
    clearError();
    const id = await ensureChat(q);
    if (!id) return;
    setInput("");
    sendMessage({ text: q }, { body: { chat_id: id } });
  }

  // The home page's question: sent once, as soon as the chat is on screen.
  const asked = useRef(false);
  useEffect(() => {
    if (!autoAsk || asked.current || !ready) return;
    asked.current = true;
    // Not cancelled when the link's question is cleared from the address a moment later.
    setTimeout(() => void ask(autoAsk), 0);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, on mount
  }, [autoAsk, ready]);

  return (
    <div className="group/chat flex min-h-0 flex-1 flex-col">
      <div ref={scrollRef} className="min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto w-full max-w-3xl px-4 py-6 lg:px-8">
          {messages.length === 0 && (
            <div className="flex flex-col items-center pt-[8vh] text-center">
              <PartnerCast partner={partner} onChangePartner={() => setPicking(true)} />
              <h2 className="mt-4 max-w-full break-words font-heading text-[22px] font-normal leading-[1.2] text-[#191919] dark:text-ink sm:text-[24px]">{setTitle}</h2>
              <p className="pop-in mx-auto mt-2 max-w-md text-[15px] leading-relaxed text-muted">
                {ready ? (
                  <Typewriter key={partner} parts={[fill(pick(p.greetings, setId), studentName)]} delay={250} />
                ) : (
                  "Add your slides or notes, then ask me anything about them. I'll show you the page each answer comes from."
                )}
              </p>
              {ready && suggestions.length > 0 && (
                <div className="mt-8 flex flex-wrap justify-center gap-2">
                  {suggestions.map((s) => (
                    <button
                      key={s}
                      type="button"
                      onClick={() => ask(s)}
                      disabled={busy}
                      className="rounded-full bg-sunken/70 px-4 py-2 text-sm text-ink transition hover:bg-sunken active:scale-95 disabled:opacity-50"
                    >
                      {s}
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}

          <ol className="space-y-6">
            {messages.map((m) =>
              m.role === "user" ? (
                <li key={m.id} className="flex justify-end">
                  <p className="max-w-[85%] whitespace-pre-wrap rounded-[22px] bg-sunken px-4 py-2.5 text-[15px] text-ink">{textOf(m)}</p>
                </li>
              ) : waitingForWords && m.id === last?.id ? null : (
                <li key={m.id} className="flex gap-3">
                  <Mascot partner={partner} size={28} animated={false} className="mt-0.5 hidden sm:block" />
                  <div className="min-w-0 flex-1">
                    <Answer
                      text={textOf(m)}
                      citations={m.metadata?.citations ?? []}
                      fallback={null}
                      topicTitle={null}
                      courseName={setTitle}
                      courseId=""
                      sortOrder={0}
                      prefetch={false}
                      partnerName={p.name}
                      onCite={(key) => {
                        const c = citations.get(key);
                        if (c) onCite(c);
                      }}
                    />
                    {m.metadata?.truncated && <p className="mt-2 text-[13px] text-muted">This answer was cut short. Ask &ldquo;keep going&rdquo; for the rest.</p>}
                  </div>
                </li>
              ),
            )}
          </ol>

          {waitingForWords && (
            <p className="mt-6 flex items-center gap-3 text-sm text-muted" role="status">
              <Mascot partner={partner} size={28} mood="thinking" />
              <span className="thinking-fade">Thinking…</span>
            </p>
          )}
          {shownError && (
            <p className="mt-6 rounded-xl bg-rose-50 px-4 py-2.5 text-[14px] text-rose-800 dark:bg-rose-950/40 dark:text-rose-200" role="alert">
              {shownError}
            </p>
          )}
        </div>
      </div>

      <div className="shrink-0 bg-page px-4 pb-4 pt-2">
        <form
          className="mx-auto w-full max-w-3xl lg:px-4"
          onSubmit={(e) => {
            e.preventDefault();
            ask(input);
          }}
        >
          <div className="flex items-end gap-1.5 rounded-[28px] bg-sunken/70 py-2 pl-4 pr-2 transition focus-within:bg-sunken focus-within:ring-2 focus-within:ring-pau-200">
            <textarea
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                  e.preventDefault();
                  ask(input);
                }
              }}
              rows={1}
              maxLength={4000}
              disabled={!ready}
              placeholder={ready ? `Ask about ${setTitle}…` : "Add a file first"}
              aria-label="Your question"
              className="max-h-48 min-h-[28px] flex-1 resize-none self-center bg-transparent py-1.5 text-[15px] outline-none [field-sizing:content] placeholder:text-muted disabled:opacity-60"
            />
            {busy ? (
              <button type="button" onClick={() => stop()} aria-label="Stop" className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-ink text-page transition active:scale-90">
                <Square size={12} fill="currentColor" aria-hidden />
              </button>
            ) : (
              <button type="submit" disabled={!ready || !input.trim()} aria-label="Send" className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-brand text-brand-ink transition active:scale-90 disabled:opacity-40">
                <ArrowUp size={18} absoluteStrokeWidth strokeWidth={1.75} aria-hidden />
              </button>
            )}
          </div>
          <p className="mt-1.5 text-center text-[12px] text-muted">
            {left !== null ? (left === 0 ? "No questions left today. " : `${left} question${left === 1 ? "" : "s"} left today. `) : ""}Answers come from your materials: check the page they point to.
          </p>
        </form>
      </div>

      {picking && (
        <PartnerPicker
          current={partner}
          onClose={() => setPicking(false)}
          onChanged={(id) => {
            onPartnerChange(id);
            setPicking(false);
          }}
        />
      )}
    </div>
  );
}

// ── The cited page, beside the chat (like the course page's slide viewer) ──────────────────────────────
type PageData = { title: string; kind: string; page: number; pages: number | null; text: string | null; url: string | null };

/** The page of a cited file, full height on the right (tablets up) or as a sheet (phones). PDFs open at that
 *  page in the browser's own viewer; photos show the photo; Word and PowerPoint show the page's text. */
export function PageSide({ citation, onClose, onNavigate }: { citation: Citation; onClose(): void; onNavigate(c: Citation): void }) {
  const [data, setData] = useState<PageData | { error: string } | null>(null);
  const [asText, setAsText] = useState(false);
  // Browsers without a built-in PDF viewer (most phones, Android Chrome above all) can't show a PDF inside the
  // page: they get the page's text, and "Open the file" for the original.
  const [pdfViewer, setPdfViewer] = useState(true);
  useEffect(() => {
    const t = setTimeout(() => setPdfViewer((navigator as Navigator & { pdfViewerEnabled?: boolean }).pdfViewerEnabled !== false), 0);
    return () => clearTimeout(t);
  }, []);
  useEffect(() => {
    let cancelled = false;
    fetch(`/api/study-files/${citation.file_id}/page?n=${citation.page}${citation.hash ? `&hash=${citation.hash}` : ""}`, { cache: "no-store" })
      .then(async (r) => ({ ok: r.ok, b: await r.json().catch(() => null) }))
      .then(({ ok, b }) => !cancelled && setData(ok && b ? b : { error: b?.error ?? "Couldn't open this page." }))
      .catch(() => !cancelled && setData({ error: "Couldn't open this page." }));
    return () => {
      cancelled = true;
    };
  }, [citation.file_id, citation.page, citation.hash]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const page = data && "page" in data ? data : null;
  const go = (n: number) => onNavigate({ ...citation, page: n, slide_key: `${citation.slide_key.replace(/-\d+$/, "")}-${n}`, slide_number: n });
  const canShowPage = !!page?.url && (page.kind === "photos" || (page.kind === "pdf" && pdfViewer));
  const showText = asText || !canShowPage;

  return (
    <>
      <div className="fixed inset-0 z-40 bg-black/30 md:hidden" onClick={onClose} aria-hidden />
      <aside
        className="fixed inset-x-0 bottom-0 z-50 flex h-[85dvh] flex-col rounded-t-2xl bg-card shadow-2xl md:static md:z-auto md:h-dvh md:w-[min(46vw,720px)] md:shrink-0 md:rounded-none md:border-l md:border-line md:shadow-none"
        aria-label={`${citation.material_title}, page ${citation.page}`}
      >
        <div className="flex h-14 shrink-0 items-center gap-1 border-b border-line px-3 sm:h-16 sm:px-4">
          <div className="min-w-0 flex-1">
            <p className="truncate text-[14.5px] font-medium text-ink">{citation.material_title}</p>
            <p className="text-[12.5px] text-muted">
              Page {citation.page}
              {page?.pages ? ` of ${page.pages}` : ""}
            </p>
          </div>
          <button type="button" onClick={() => go(citation.page - 1)} disabled={citation.page <= 1} aria-label="Previous page" className="grid h-9 w-9 place-items-center rounded-full text-ink hover:bg-sunken disabled:opacity-30">
            <ChevronLeft size={18} aria-hidden />
          </button>
          <button type="button" onClick={() => go(citation.page + 1)} disabled={!!page?.pages && citation.page >= page.pages} aria-label="Next page" className="grid h-9 w-9 place-items-center rounded-full text-ink hover:bg-sunken disabled:opacity-30">
            <ChevronRight size={18} aria-hidden />
          </button>
          {canShowPage && (
            <button type="button" onClick={() => setAsText((t) => !t)} className="rounded-full px-3 py-1.5 text-[12.5px] text-muted hover:bg-sunken hover:text-ink">
              {asText ? "Show page" : "Show text"}
            </button>
          )}
          {page?.url && (
            <a href={page.url} target="_blank" rel="noopener noreferrer" aria-label="Open the file" title="Open the file" className="grid h-9 w-9 place-items-center rounded-full text-ink hover:bg-sunken">
              <ExternalLink size={16} aria-hidden />
            </a>
          )}
          <button type="button" onClick={onClose} aria-label="Close" className="grid h-9 w-9 place-items-center rounded-full text-muted hover:bg-sunken hover:text-ink">
            <X size={18} aria-hidden />
          </button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto bg-page">
          {!data ? (
            <p className="flex items-center gap-2 p-5 text-[14px] text-muted">
              <Loader2 size={15} className="animate-spin" aria-hidden /> Opening…
            </p>
          ) : "error" in data ? (
            <p className="p-5 text-[14px] text-muted">{data.error}</p>
          ) : showText ? (
            <p className="whitespace-pre-wrap p-5 text-[14.5px] leading-relaxed text-ink">{data.text ?? "This page has no text."}</p>
          ) : data.kind === "pdf" ? (
            <iframe key={data.url} src={data.url!} title={`${data.title}, page ${data.page}`} className="h-full w-full border-0" />
          ) : (
            // eslint-disable-next-line @next/next/no-img-element -- the student's own photo (signed link)
            <img src={data.url!} alt={`${data.title}, photo ${data.page}`} className="mx-auto max-h-full w-auto object-contain p-3" />
          )}
        </div>
      </aside>
    </>
  );
}
