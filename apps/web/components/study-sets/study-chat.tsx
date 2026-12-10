"use client";

// A study set's tutor chat (new version, 10 Dec 2026; flag study_chat): questions answered from the student's
// own files, each point cited to the file and page (server: app/api/study-chat). Answers use the course
// chat's answer view (components/study/answer.tsx); a citation opens that page (PageViewer).
import { useChat } from "@ai-sdk/react";
import { DefaultChatTransport, type UIMessage } from "ai";
import { ArrowUp, ExternalLink, Loader2, Plus, Square, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { Answer } from "@/components/study/answer";
import { PartnerCast } from "@/components/chat/partner-cast";
import { Mascot } from "@/components/mascot/mascot";
import { PartnerPicker } from "@/components/study/partner-picker";
import { Typewriter } from "@/components/ui/typewriter";
import { fill, pick, PARTNERS, type PartnerId } from "@/lib/partners";
import type { CitationInfo } from "@/lib/study/format";

export type Citation = CitationInfo & { file_id: string; page: number };
type Meta = { citations?: Citation[]; remaining?: number; truncated?: boolean };
type Msg = UIMessage<Meta>;

export interface StoredMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  citations: Citation[];
}

const textOf = (m: Msg | undefined) => (m?.parts ?? []).map((p) => (p.type === "text" ? p.text : "")).join("");
function errorText(error: Error): string {
  try {
    const b = JSON.parse(error.message);
    if (b?.error) return String(b.error);
  } catch {
    if (error.message && !error.message.startsWith("{")) return error.message;
  }
  return "Something went wrong. Try again.";
}

const toUi = (rows: StoredMessage[]): Msg[] => rows.map((r) => ({ id: r.id, role: r.role, parts: [{ type: "text", text: r.content }], metadata: { citations: r.citations } }));

export function StudyChat({ setId, setTitle, initialChatId, initialMessages, ready, suggestions = [], partner: initialPartner, studentName = null }: {
  /** The student's study partner (the same four as the course chat): face, greeting and voice. */
  partner: PartnerId;
  studentName?: string | null;
  setId: string;
  setTitle: string;
  initialChatId: string | null;
  initialMessages: StoredMessage[];
  /** Has at least one file ready to answer from. */
  ready: boolean;
  suggestions?: string[];
}) {
  const [chatId, setChatId] = useState(initialChatId);
  const [partner, setPartner] = useState(initialPartner);
  const [picking, setPicking] = useState(false);
  const p = PARTNERS[partner];
  const [input, setInput] = useState("");
  const [left, setLeft] = useState<number | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const [viewing, setViewing] = useState<Citation | null>(null);
  const endRef = useRef<HTMLDivElement>(null);

  const transport = useMemo(
    () =>
      new DefaultChatTransport<Msg>({
        api: "/api/study-chat",
        // The server keeps the history: send only the new message and its chat.
        prepareSendMessagesRequest: ({ messages, body }) => ({ body: { chat_id: body?.chat_id, message: textOf(messages.at(-1)), message_id: messages.at(-1)?.id } }),
      }),
    [],
  );
  const { messages, setMessages, sendMessage, status, stop, error, clearError } = useChat<Msg>({
    transport,
    messages: toUi(initialMessages),
    generateId: () => crypto.randomUUID(),
    onFinish: ({ message }) => {
      if (typeof message.metadata?.remaining === "number") setLeft(message.metadata.remaining);
    },
  });
  const busy = status === "submitted" || status === "streaming";

  useEffect(() => {
    endRef.current?.scrollIntoView({ block: "end", behavior: "smooth" });
  }, [messages.length, status]);

  // The server's refusals (daily limit, no files) come back as JSON errors: show their words.
  const shownError = failure ?? (error ? errorText(error) : null);

  // Every citation seen in this chat, by key (the latest wins), for the page viewer.
  const citations = useMemo(() => {
    const map = new Map<string, Citation>();
    for (const m of messages) for (const c of m.metadata?.citations ?? []) map.set(c.slide_key, c);
    return map;
  }, [messages]);

  async function ensureChat(): Promise<string | null> {
    if (chatId) return chatId;
    const r = await fetch(`/api/study-sets/${setId}/chats`, { method: "POST" }).catch(() => null);
    const b = await r?.json().catch(() => null);
    if (!r?.ok || !b?.id) {
      setFailure(b?.error ?? "Couldn't start a chat. Try again.");
      return null;
    }
    setChatId(b.id);
    return b.id as string;
  }

  async function ask(text: string) {
    const q = text.trim();
    if (!q || busy) return;
    setFailure(null);
    clearError();
    const id = await ensureChat();
    if (!id) return;
    setInput("");
    sendMessage({ text: q }, { body: { chat_id: id } });
  }

  async function newChat() {
    if (busy) return;
    const r = await fetch(`/api/study-sets/${setId}/chats`, { method: "POST" }).catch(() => null);
    const b = await r?.json().catch(() => null);
    if (r?.ok && b?.id) {
      setChatId(b.id);
      setMessages([]);
      setFailure(null);
      clearError();
    }
  }

  return (
    <section className="mt-10">
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-[18px] font-medium text-ink">Ask about your files</h2>
        {messages.length > 0 && (
          <button type="button" onClick={newChat} disabled={busy} className="inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-[13.5px] text-muted hover:bg-sunken hover:text-ink disabled:opacity-50">
            <Plus size={15} aria-hidden /> New chat
          </button>
        )}
      </div>

      <div className="group/chat mt-4 rounded-2xl bg-card ring-1 ring-line">
        <div className="max-h-[65vh] space-y-5 overflow-y-auto px-4 py-5 sm:px-5">
          {messages.length === 0 && (
            <div className="flex flex-col items-center pt-4 text-center">
              <PartnerCast partner={partner} onChangePartner={() => setPicking(true)} />
              <h3 className="mt-3 max-w-full break-words font-heading text-[22px] font-normal leading-[1.2] text-ink">{setTitle}</h3>
              <p className="mx-auto mt-2 max-w-md text-[15px] leading-relaxed text-muted">
                {ready ? <Typewriter key={partner} parts={[fill(pick(p.greetings, setId), studentName)]} delay={250} /> : "Add a file above, then ask me anything about it. I'll show you the page each answer comes from."}
              </p>
              {ready && suggestions.length > 0 && (
                <div className="mt-4 flex flex-wrap justify-center gap-2">
                  {suggestions.map((s) => (
                    <button key={s} type="button" onClick={() => ask(s)} className="rounded-full bg-sunken px-3.5 py-1.5 text-[13.5px] text-ink hover:bg-pau-100">
                      {s}
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
          {messages.map((m) =>
            m.role === "user" ? (
              <div key={m.id} className="flex justify-end">
                <p className="max-w-[85%] whitespace-pre-wrap rounded-2xl bg-sunken px-4 py-2.5 text-[15px] text-ink">{textOf(m)}</p>
              </div>
            ) : (
              <div key={m.id} className="flex gap-3">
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
                    if (c) setViewing(c);
                  }}
                />
                {m.metadata?.truncated && <p className="mt-2 text-[13px] text-muted">This answer was cut short. Ask &ldquo;keep going&rdquo; for the rest.</p>}
                </div>
              </div>
            ),
          )}
          {status === "submitted" && (
            <p className="flex items-center gap-3 text-[14px] text-muted" role="status">
              <Mascot partner={partner} size={28} mood="thinking" />
              <span className="thinking-fade">Thinking…</span>
            </p>
          )}
          {shownError && (
            <p className="rounded-xl bg-rose-50 px-4 py-2.5 text-[14px] text-rose-800 dark:bg-rose-950/40 dark:text-rose-200" role="alert">
              {shownError}
            </p>
          )}
          <div ref={endRef} />
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            ask(input);
          }}
          className="flex items-end gap-2 border-t border-line p-3"
        >
          <textarea
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                ask(input);
              }
            }}
            rows={1}
            maxLength={4000}
            disabled={!ready}
            placeholder={ready ? `Ask about ${setTitle}…` : "Add a file first"}
            aria-label="Your question"
            className="max-h-40 min-h-[44px] flex-1 resize-none rounded-xl bg-sunken px-3.5 py-2.5 text-[15px] text-ink outline-none placeholder:text-muted/60 focus:ring-2 focus:ring-pau-200 disabled:opacity-60"
          />
          {busy ? (
            <button type="button" onClick={stop} aria-label="Stop" className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-ink text-page">
              <Square size={14} fill="currentColor" aria-hidden />
            </button>
          ) : (
            <button type="submit" disabled={!ready || !input.trim()} aria-label="Send" className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-brand text-brand-ink disabled:opacity-40">
              <ArrowUp size={18} aria-hidden />
            </button>
          )}
        </form>
      </div>
      {left !== null && <p className="mt-2 text-right text-[12.5px] text-muted">{left === 0 ? "No questions left today." : `${left} question${left === 1 ? "" : "s"} left today`}</p>}
      {viewing && <PageViewer citation={viewing} onClose={() => setViewing(null)} />}
      {picking && (
        <PartnerPicker
          current={partner}
          onClose={() => setPicking(false)}
          onChanged={(id) => {
            setPartner(id);
            setPicking(false);
          }}
        />
      )}
    </section>
  );
}

export function PageViewer({ citation, onClose }: { citation: Citation; onClose(): void }) {
  const [page, setPage] = useState<{ title: string; page: number; text: string | null; url: string | null } | { error: string } | null>(null);
  useEffect(() => {
    let cancelled = false;
    fetch(`/api/study-files/${citation.file_id}/page?n=${citation.page}`, { cache: "no-store" })
      .then(async (r) => ({ ok: r.ok, b: await r.json().catch(() => null) }))
      .then(({ ok, b }) => !cancelled && setPage(ok && b ? b : { error: b?.error ?? "Couldn't open this page." }))
      .catch(() => !cancelled && setPage({ error: "Couldn't open this page." }));
    return () => {
      cancelled = true;
    };
  }, [citation.file_id, citation.page]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center sm:items-center" role="dialog" aria-modal="true" aria-label={`${citation.material_title}, page ${citation.page}`}>
      <button type="button" aria-label="Close" onClick={onClose} className="absolute inset-0 bg-black/40" />
      <div className="relative flex max-h-[85vh] w-full max-w-2xl flex-col rounded-t-2xl bg-card shadow-2xl sm:rounded-2xl">
        <div className="flex items-start gap-3 border-b border-line px-5 py-4">
          <div className="min-w-0 flex-1">
            <p className="truncate text-[15.5px] font-medium text-ink">{citation.material_title}</p>
            <p className="text-[13px] text-muted">Page {citation.page}</p>
          </div>
          {page && "url" in page && page.url && (
            <a href={page.url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-[13px] text-ink hover:bg-sunken">
              <ExternalLink size={14} aria-hidden /> Open the file
            </a>
          )}
          <button type="button" onClick={onClose} aria-label="Close" className="grid h-8 w-8 place-items-center rounded-full text-muted hover:bg-sunken hover:text-ink">
            <X size={17} aria-hidden />
          </button>
        </div>
        <div className="overflow-y-auto px-5 py-4">
          {!page ? (
            <p className="flex items-center gap-2 text-[14px] text-muted">
              <Loader2 size={15} className="animate-spin" aria-hidden /> Opening…
            </p>
          ) : "error" in page ? (
            <p className="text-[14px] text-muted">{page.error}</p>
          ) : (
            <p className="whitespace-pre-wrap text-[14.5px] leading-relaxed text-ink">{page.text ?? "This page has no text."}</p>
          )}
        </div>
      </div>
    </div>
  );
}
