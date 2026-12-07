"use client";

// Shared past papers waiting for the owner (owner, 7 Dec 2026): the AI reviewer's report, the pages and the
// questions as read, with Approve (everyone on the course sees it) and Hide. app/admin/past-shares/page.tsx.
import { useRouter } from "next/navigation";
import { useState } from "react";

export interface SharedPaper {
  id: string;
  status: "pending" | "ok" | "rejected";
  course: string;
  session: string;
  type: string;
  createdAt: string;
  student: string;
  report: { passed: boolean; verdict: string; facts: string[]; summary: string; pageNotes: string[] } | null;
  pages: string[];
  questions: { number: string; text: string; marks: number | null }[];
  decided: { action: string; at: string; reward?: string } | null;
  /** Phase 2: what approving means for the sharer. */
  reward: string | null;
  /** Cleaned page images (lib/past/clean-pages.ts): what students would see; `shown` once they do. */
  cleaned: { pages: string[]; notes: string[]; shown: boolean } | null;
  isPdf: boolean;
}

export function PastShares({ papers }: { papers: SharedPaper[] }) {
  if (!papers.length) return <p className="mt-8 text-sm text-muted">No shared papers yet.</p>;
  return (
    <ul className="mt-6 space-y-5">
      {papers.map((p) => (
        <Shared key={p.id} paper={p} />
      ))}
    </ul>
  );
}

function Shared({ paper: p }: { paper: SharedPaper }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [showPages, setShowPages] = useState(true);
  async function act(action: "approve" | "hide" | "clean" | "pages", extra: Record<string, unknown> = {}) {
    setBusy(true);
    if (action === "clean") setMsg("Cleaning the pages… (about 20 seconds)");
    const res = await fetch("/api/admin/past-shares", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id: p.id, action, ...extra }) });
    const body = await res.json().catch(() => ({}));
    setMsg(body.message ?? body.error ?? "Done.");
    setBusy(false);
    router.refresh();
  }
  const tone = p.status === "pending" ? "bg-amber-100 text-amber-900 dark:bg-amber-900/40 dark:text-amber-100" : p.status === "ok" ? "bg-emerald-100 text-emerald-900 dark:bg-emerald-900/40 dark:text-emerald-100" : "bg-sunken text-muted";
  return (
    <li className="rounded-2xl bg-card p-5 ring-1 ring-line">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="text-[17px] font-medium">{p.course}</h2>
        <span className={`rounded-full px-2.5 py-0.5 text-xs ${tone}`}>{p.status === "pending" ? "Waiting for you" : p.status === "ok" ? "Approved" : p.report?.passed ? "Hidden" : "Failed the AI check"}</span>
        <span className="text-sm text-muted">
          {p.session} {p.type} · shared by {p.student} · {new Date(p.createdAt).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Africa/Lagos" })}
        </span>
      </div>
      {p.report && (
        <div className="mt-3 rounded-xl bg-sunken/60 px-4 py-3">
          <p className="text-[15px]">
            <span className="text-muted">AI review: </span>
            <strong className="font-medium">{p.report.verdict}</strong>
          </p>
          <p className="mt-1 text-sm text-muted">{p.report.summary}</p>
          <ul className="mt-2 space-y-0.5 text-sm">
            {p.report.facts.map((f, i) => (
              <li key={i}>· {f}</li>
            ))}
            {p.report.pageNotes.map((n, i) => (
              <li key={`n${i}`} className="text-muted">
                · Note from the reader: {n}
              </li>
            ))}
          </ul>
        </div>
      )}
      {p.pages.length > 0 && (
        <div className="mt-3 flex gap-2 overflow-x-auto pb-1">
          {p.pages.map((url, i) =>
            url.includes(".pdf") ? (
              <a key={i} href={url} target="_blank" rel="noreferrer" className="shrink-0 rounded-lg bg-sunken px-3 py-2 text-sm text-brand underline">
                Open the PDF
              </a>
            ) : (
              <a key={i} href={url} target="_blank" rel="noreferrer" className="shrink-0">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={url} alt={`Page ${i + 1}`} className="h-40 rounded-lg ring-1 ring-line" />
              </a>
            ),
          )}
        </div>
      )}
      {!p.isPdf && p.status !== "rejected" && (
        <div className="mt-4">
          <p className="text-sm font-medium">
            Cleaned pages <span className="font-normal text-muted">{p.cleaned?.shown ? "· students see these" : "· what students would see"}</span>
          </p>
          {p.cleaned?.pages.length ? (
            <div className="mt-2 flex gap-2 overflow-x-auto pb-1">
              {p.cleaned.pages.map((url, i) => (
                <a key={i} href={url} target="_blank" rel="noreferrer" className="shrink-0">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={url} alt={`Cleaned page ${i + 1}`} className="h-56 rounded-lg bg-white ring-1 ring-line" />
                </a>
              ))}
            </div>
          ) : (
            <p className="mt-1 text-sm text-muted">{p.cleaned ? "No page could be cleaned." : "Not cleaned yet (it starts when the paper passes the AI check)."}</p>
          )}
          {p.cleaned?.notes.length ? <p className="mt-1 text-[13px] text-muted">{p.cleaned.notes.join(" · ")}</p> : null}
          <div className="mt-2 flex flex-wrap gap-2">
            <button type="button" disabled={busy} onClick={() => act("clean")} className="rounded-full px-3.5 py-1.5 text-[13px] text-ink ring-1 ring-line-strong transition hover:bg-sunken disabled:opacity-50">
              {p.cleaned ? "Clean again" : "Clean the pages"}
            </button>
            {p.status === "ok" && !!p.cleaned?.pages.length && (
              <button type="button" disabled={busy} onClick={() => act("pages", { show: !p.cleaned!.shown })} className="rounded-full px-3.5 py-1.5 text-[13px] text-ink ring-1 ring-line-strong transition hover:bg-sunken disabled:opacity-50">
                {p.cleaned.shown ? "Take the pages down" : "Show the pages to students"}
              </button>
            )}
          </div>
        </div>
      )}
      {p.questions.length > 0 && (
        <details className="mt-3 text-sm">
          <summary className="cursor-pointer text-muted">{p.questions.length} questions as read</summary>
          <ol className="mt-2 space-y-1.5">
            {p.questions.map((q) => (
              <li key={q.number}>
                <span className="font-medium">{q.number}</span>
                {q.marks != null && <span className="text-muted"> ({q.marks} marks)</span>} {q.text.slice(0, 300)}
                {q.text.length > 300 ? "…" : ""}
              </li>
            ))}
          </ol>
        </details>
      )}
      {p.reward && <p className="mt-3 text-sm text-ink">{p.reward}</p>}
      {p.decided?.reward === "finals" && <p className="mt-3 text-sm text-emerald-700 dark:text-emerald-300">Approved: the sharer got Finals free.</p>}
      <div className="mt-4 flex flex-wrap items-center gap-2">
        {p.status !== "ok" && p.questions.length > 0 && (
          <button type="button" disabled={busy} onClick={() => act("approve", { showPages: showPages && !!p.cleaned?.pages.length })} className="rounded-full bg-brand px-5 py-2 text-sm font-medium text-brand-ink transition hover:opacity-90 disabled:opacity-50">
            Approve for everyone
          </button>
        )}
        {p.status !== "ok" && p.questions.length > 0 && !!p.cleaned?.pages.length && (
          <label className="flex items-center gap-2 text-sm text-ink">
            <input type="checkbox" checked={showPages} onChange={(e) => setShowPages(e.target.checked)} className="h-4 w-4 accent-brand" />
            with the cleaned pages
          </label>
        )}
        {p.status !== "rejected" && (
          <button type="button" disabled={busy} onClick={() => act("hide")} className="rounded-full px-5 py-2 text-sm text-ink ring-1 ring-line-strong transition hover:bg-sunken disabled:opacity-50">
            Hide
          </button>
        )}
        {msg && <span className="text-sm text-muted">{msg}</span>}
      </div>
    </li>
  );
}
