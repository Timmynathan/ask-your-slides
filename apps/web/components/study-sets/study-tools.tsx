"use client";

// Study tools on a study set's page (new version, 10 Dec 2026; flag study_tools): notes, flashcards and a
// quiz from the set's files, one click each (server: app/api/study-sets/[id]/tools). Each is made in the
// background; this polls while one is being made. Page references open the same viewer as the chat.
import { Check, ChevronLeft, ChevronRight, FileText, Layers, ListChecks, Loader2, RotateCw, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { Answer } from "@/components/study/answer";
import type { Citation } from "./study-chat";

type Kind = "notes" | "flashcards" | "quiz";
type Card = { front: string; back: string; pages: string[] };
type Question = { question: string; options: string[]; answer: number; explanation: string; pages: string[] };
export interface ToolOutput {
  id: string;
  kind: Kind;
  status: "generating" | "ready" | "failed";
  error: string | null;
  started_at?: string | null;
  content: { citations?: Citation[]; markdown?: string; cards?: Card[]; questions?: Question[] } | null;
}

const TOOLS: { kind: Kind; label: string; make: string; making: string; icon: typeof FileText }[] = [
  { kind: "notes", label: "Notes", make: "Make notes", making: "Writing your notes…", icon: FileText },
  { kind: "flashcards", label: "Flashcards", make: "Make flashcards", making: "Making flashcards…", icon: Layers },
  { kind: "quiz", label: "Quiz", make: "Make a quiz", making: "Writing your quiz…", icon: ListChecks },
];
const POLL_MS = 3000;
const WAIT_MAX_MS = 2 * 60_000;

export function StudyTools({
  setId,
  ready,
  initial,
  expectWelcome = false,
  only,
  onCite,
  onOutputs,
  topicId = null,
}: {
  /** One topic's tools (made from its materials), or null for the whole course. */
  topicId?: string | null;
  setId: string;
  ready: boolean;
  initial: ToolOutput[];
  expectWelcome?: boolean;
  /** Show just this tool, open (the study set workspace: picked from the sidebar). */
  only?: Kind;
  /** A page reference was tapped: open it beside (the workspace's page viewer). */
  onCite(c: Citation): void;
  /** The latest outputs, after each refresh (the sidebar shows which are being made). */
  onOutputs?(outputs: ToolOutput[]): void;
}) {
  const router = useRouter();
  const [outputs, setOutputs] = useState(initial);
  // First file just read (welcome pack on its way): the notes open by themselves when they arrive.
  const [open, setOpen] = useState<Kind | null>(() => only ?? (expectWelcome && initial.some((o) => o.kind === "notes") ? "notes" : null));
  const [waiting, setWaiting] = useState(expectWelcome);
  const [error, setError] = useState<string | null>(null);
  const of = (k: Kind) => outputs.find((o) => o.kind === k) ?? null;

  const refresh = useCallback(async () => {
    const r = await fetch(`/api/study-sets/${setId}/tools${topicId ? `?topic=${topicId}` : ""}`, { cache: "no-store" }).catch(() => null);
    const b = await r?.json().catch(() => null);
    if (r?.ok && Array.isArray(b?.outputs)) {
      setOutputs(b.outputs);
      onOutputs?.(b.outputs);
    }
  }, [setId, onOutputs, topicId]);
  const working = outputs.some((o) => o.status === "generating");
  useEffect(() => {
    if (!working && !waiting) return;
    const t = setInterval(refresh, POLL_MS);
    return () => clearInterval(t);
  }, [working, waiting, refresh]);
  // The welcome pack: stop waiting once notes and quiz are done (or after WAIT_MAX_MS), open the notes, and
  // refresh the page once so the chat gets its suggested questions.
  useEffect(() => {
    if (!waiting) return;
    const t = setTimeout(() => setWaiting(false), WAIT_MAX_MS);
    return () => clearTimeout(t);
  }, [waiting]);
  const notesReady = outputs.some((o) => o.kind === "notes" && o.status === "ready");
  const packDone = outputs.filter((o) => o.status !== "generating").length >= 2;
  useEffect(() => {
    if (!waiting || !packDone) return;
    const t = setTimeout(() => {
      setWaiting(false);
      if (notesReady) setOpen((o) => o ?? "notes");
      router.refresh();
    }, 0);
    return () => clearTimeout(t);
  }, [waiting, packDone, notesReady, router]);

  async function make(kind: Kind) {
    setError(null);
    setOpen(kind);
    setOutputs((list) => [...list.filter((o) => o.kind !== kind), { id: "pending", kind, status: "generating", error: null, content: null }]);
    const r = await fetch(`/api/study-sets/${setId}/tools`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ kind, ...(topicId ? { topic_id: topicId } : {}) }) }).catch(() => null);
    const b = await r?.json().catch(() => null);
    if (!r?.ok) setError(b?.error ?? "Couldn't start. Try again.");
    refresh();
  }

  const current = open ? of(open) : null;
  const cite = (key: string) => {
    const c = current?.content?.citations?.find((x) => x.slide_key === key);
    if (c) onCite(c);
  };

  return (
    <section className={only ? "" : "mt-10"}>
      {!only && <h2 className="text-[18px] font-medium text-ink">Study tools</h2>}
      {waiting && !packDone && (
        <p className="mt-2 flex items-center gap-2 text-[14px] text-muted">
          <Loader2 size={15} className="animate-spin" aria-hidden /> Your file is ready. Making your notes and a 5-question quiz…
        </p>
      )}
      <div className={only ? "hidden" : "mt-4 grid gap-3 sm:grid-cols-3"}>
        {TOOLS.map((t) => {
          const o = of(t.kind);
          const Icon = t.icon;
          return (
            <button
              key={t.kind}
              type="button"
              disabled={!ready}
              onClick={() => (o && o.status !== "failed" ? setOpen(open === t.kind ? null : t.kind) : make(t.kind))}
              aria-expanded={open === t.kind}
              className={`flex items-center gap-3 rounded-2xl bg-card p-4 text-left ring-1 transition disabled:opacity-50 ${open === t.kind ? "ring-brand" : "ring-line hover:ring-line-strong"}`}
            >
              <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-sunken text-ink/70">
                {o?.status === "generating" ? <Loader2 size={18} className="animate-spin" aria-hidden /> : <Icon size={18} absoluteStrokeWidth strokeWidth={1.5} aria-hidden />}
              </span>
              <span className="min-w-0">
                <span className="block text-[15px] font-medium text-ink">{t.label}</span>
                <span className="block text-[13px] text-muted">{!o ? t.make : o.status === "generating" ? t.making : o.status === "failed" ? "Didn't work. Try again" : open === t.kind ? "Hide" : "Open"}</span>
              </span>
            </button>
          );
        })}
      </div>
      {!ready && <p className="mt-2 text-[13.5px] text-muted">Add a file first: notes, flashcards and quizzes are made from your files.</p>}
      {error && (
        <p className="mt-3 rounded-xl bg-rose-50 px-4 py-2.5 text-[14px] text-rose-800 dark:bg-rose-950/40 dark:text-rose-200" role="alert">
          {error}
        </p>
      )}

      {only && !current && (
        <div className="mt-4 rounded-2xl border border-dashed border-line-strong bg-card px-6 py-10 text-center">
          <p className="text-[16px] font-medium text-ink">{TOOLS.find((t) => t.kind === only)!.label} from your files</p>
          <p className="mx-auto mt-1 max-w-sm text-[14px] text-muted">{ready ? "Made from every material in this course, each point linked to its page." : "Add materials first: these are made from them."}</p>
          <button type="button" disabled={!ready} onClick={() => make(only)} className="mt-5 rounded-full bg-brand px-5 py-2.5 text-[14.5px] font-medium text-brand-ink hover:opacity-90 disabled:opacity-50">
            {TOOLS.find((t) => t.kind === only)!.make}
          </button>
        </div>
      )}
      {open && current && (
        <div className="mt-4 rounded-2xl bg-card p-4 ring-1 ring-line sm:p-5">
          {current.status === "generating" ? (
            <p className="flex items-center gap-2 text-[14.5px] text-muted">
              <Loader2 size={16} className="animate-spin" aria-hidden /> {TOOLS.find((t) => t.kind === open)!.making} This takes up to a minute.
            </p>
          ) : current.status === "failed" ? (
            <p className="text-[14.5px] text-muted">{current.error ?? "Couldn't make this."}</p>
          ) : open === "notes" && current.content?.markdown ? (
            <Answer text={current.content.markdown} citations={current.content.citations ?? []} fallback={null} topicTitle={null} courseName="" courseId="" sortOrder={0} prefetch={false} onCite={cite} />
          ) : open === "flashcards" && current.content?.cards ? (
            <Flashcards key={current.id} cards={current.content.cards} citations={current.content.citations ?? []} onCite={cite} />
          ) : open === "quiz" && current.content?.questions ? (
            <QuizView key={current.id} questions={current.content.questions} citations={current.content.citations ?? []} onCite={cite} />
          ) : null}
          {current.status !== "generating" && (
            <div className="mt-5 border-t border-line pt-3">
              <button type="button" onClick={() => make(open)} className="inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-[13.5px] text-muted hover:bg-sunken hover:text-ink">
                <RotateCw size={14} aria-hidden /> Make a new {open === "quiz" ? "quiz" : open}
              </button>
            </div>
          )}
        </div>
      )}
    </section>
  );
}

function PageChips({ keys, citations, onCite }: { keys: string[]; citations: Citation[]; onCite(key: string): void }) {
  const shown = keys.map((k) => citations.find((c) => c.slide_key === k)).filter((c): c is Citation => !!c);
  if (!shown.length) return null;
  return (
    <span className="inline-flex flex-wrap gap-1">
      {shown.map((c) => (
        <button key={c.slide_key} type="button" onClick={() => onCite(c.slide_key)} className="inline-flex max-w-[16rem] items-center rounded-full bg-sunken px-2 py-px text-[11.5px] text-ink/70 hover:bg-pau-100 hover:text-brand">
          <span className="truncate">{c.material_title}</span>
          <span className="shrink-0 whitespace-pre"> · p. {c.page}</span>
        </button>
      ))}
    </span>
  );
}

export function Flashcards({ cards, citations, onCite }: { cards: Card[]; citations: Citation[]; onCite(key: string): void }) {
  const [i, setI] = useState(0);
  const [flipped, setFlipped] = useState(false);
  const card = cards[i];
  const go = (d: number) => {
    setI((x) => Math.min(cards.length - 1, Math.max(0, x + d)));
    setFlipped(false);
  };
  return (
    <div>
      <button
        type="button"
        onClick={() => setFlipped((f) => !f)}
        aria-label={flipped ? "Show the question" : "Show the answer"}
        className={`flex min-h-[180px] w-full flex-col items-center justify-center rounded-2xl px-6 py-8 text-center transition ${flipped ? "bg-pau-50 dark:bg-pau-900/40" : "bg-sunken"}`}
      >
        <span className="text-[12px] font-medium uppercase tracking-wide text-muted">{flipped ? "Answer" : "Question"}</span>
        <span className={`mt-2 text-ink ${flipped ? "text-[15.5px]" : "text-[18px] font-medium"}`}>{flipped ? card.back : card.front}</span>
        {!flipped && <span className="mt-4 text-[12.5px] text-muted">Tap to flip</span>}
      </button>
      <div className="mt-3 flex items-center gap-2">
        <button type="button" onClick={() => go(-1)} disabled={i === 0} aria-label="Previous card" className="grid h-9 w-9 place-items-center rounded-full text-ink hover:bg-sunken disabled:opacity-30">
          <ChevronLeft size={18} aria-hidden />
        </button>
        <span className="text-[13.5px] text-muted">
          {i + 1} of {cards.length}
        </span>
        <button type="button" onClick={() => go(1)} disabled={i === cards.length - 1} aria-label="Next card" className="grid h-9 w-9 place-items-center rounded-full text-ink hover:bg-sunken disabled:opacity-30">
          <ChevronRight size={18} aria-hidden />
        </button>
        <span className="ml-auto">
          <PageChips keys={card.pages} citations={citations} onCite={onCite} />
        </span>
      </div>
    </div>
  );
}

export function QuizView({ questions, citations, onCite }: { questions: Question[]; citations: Citation[]; onCite(key: string): void }) {
  const [picked, setPicked] = useState<(number | null)[]>(() => questions.map(() => null));
  const answered = picked.filter((p) => p !== null).length;
  const score = picked.filter((p, i) => p === questions[i].answer).length;
  return (
    <div className="space-y-6">
      {questions.map((q, i) => {
        const mine = picked[i];
        return (
          <div key={i}>
            <p className="text-[15px] font-medium text-ink">
              {i + 1}. {q.question}
            </p>
            <div className="mt-2 grid gap-1.5">
              {q.options.map((opt, j) => {
                const done = mine !== null;
                const right = j === q.answer;
                const cls = !done
                  ? "bg-sunken hover:bg-pau-100"
                  : right
                    ? "bg-emerald-50 text-emerald-900 ring-1 ring-emerald-300 dark:bg-emerald-950/50 dark:text-emerald-100"
                    : j === mine
                      ? "bg-rose-50 text-rose-900 ring-1 ring-rose-300 dark:bg-rose-950/50 dark:text-rose-100"
                      : "bg-sunken opacity-60";
                return (
                  <button
                    key={j}
                    type="button"
                    disabled={done}
                    onClick={() => setPicked((p) => p.map((x, k) => (k === i ? j : x)))}
                    className={`flex items-center gap-2 rounded-xl px-3.5 py-2.5 text-left text-[14.5px] text-ink transition ${cls}`}
                  >
                    <span className="w-5 shrink-0 font-medium text-muted">{"ABCD"[j]}</span>
                    <span className="flex-1">{opt}</span>
                    {done && right && <Check size={16} aria-label="Correct" />}
                    {done && !right && j === mine && <X size={16} aria-label="Your answer" />}
                  </button>
                );
              })}
            </div>
            {mine !== null && (
              <p className="mt-2 text-[14px] text-ink/80">
                <span className="font-medium">{mine === q.answer ? "Correct. " : `The answer is ${"ABCD"[q.answer]}. `}</span>
                {q.explanation} <PageChips keys={q.pages} citations={citations} onCite={onCite} />
              </p>
            )}
          </div>
        );
      })}
      <div className="flex items-center gap-3 rounded-xl bg-sunken px-4 py-3">
        <p className="text-[14.5px] text-ink">
          {answered < questions.length ? `${answered} of ${questions.length} answered` : `You scored ${score} out of ${questions.length}.`}
        </p>
        {answered > 0 && (
          <button type="button" onClick={() => setPicked(questions.map(() => null))} className="ml-auto rounded-full px-3 py-1.5 text-[13.5px] text-muted hover:bg-card hover:text-ink">
            Start again
          </button>
        )}
      </div>
    </div>
  );
}
