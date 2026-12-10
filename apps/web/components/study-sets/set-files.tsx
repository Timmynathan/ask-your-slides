"use client";

// A course's materials (new version, 10 Dec 2026; flag study_uploads). Add one PDF, Word or PowerPoint file,
// or photos (handwritten notes too); each is read in the background and its status updates here.
// Same browser checks as the live uploads (lib/uploads/documents.ts): too long or old .doc says so at once.
import { AlertCircle, Check, FileText, Image as ImageIcon, Loader2, RotateCw, Trash2, Upload } from "lucide-react";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import type { StudyFile, StudyTopic } from "@/lib/study-sets/server";
import { startReading } from "./upload-client";

const POLL_MS = 3000;
/** Uploading or reading for longer than this: cut off (closed tab, server stopped). Offer Try again. */
const STUCK_MS = 10 * 60_000;

function stuck(f: StudyFile, now: number): boolean {
  if (!now) return false; // before the first tick
  if (f.status === "uploading") return now - new Date(f.created_at).getTime() > STUCK_MS;
  if (f.status === "reading") return now - new Date(f.reading_started_at ?? f.created_at).getTime() > STUCK_MS;
  return false;
}

export function SetFiles({ setId, initialFiles, onFiles, onAdd, refreshSignal = 0, topics = [], onlyTopic = null, heading = "Materials" }: {
  /** The course's topics: each material can be moved to another (or a new) one. */
  topics?: StudyTopic[];
  /** Show only this topic's materials. */
  onlyTopic?: string | null;
  heading?: string;
  setId: string;
  initialFiles: StudyFile[];
  /** The files after each refresh (the workspace's sidebar lists them). */
  onFiles?(files: StudyFile[]): void;
  /** Opens the Add materials window. */
  onAdd(): void;
  /** Bumped after the Add materials window uploads something: load the list again. */
  refreshSignal?: number;
}) {
  const [files, setFiles] = useState(initialFiles);
  const [error, setError] = useState<string | null>(null);

  const router = useRouter();
  const refresh = useCallback(async () => {
    const r = await fetch(`/api/study-sets/${setId}/files`, { cache: "no-store" }).catch(() => null);
    const b = await r?.json().catch(() => null);
    if (!r?.ok || !Array.isArray(b?.files)) return;
    const next = b.files as StudyFile[];
    onFiles?.(next);
    // A file just became ready: refresh the page so the chat below can use it.
    setFiles((prev) => {
      const readyBefore = new Set(prev.filter((f) => f.status === "ready").map((f) => f.id));
      if (next.some((f) => f.status === "ready" && !readyBefore.has(f.id))) setTimeout(() => router.refresh(), 0);
      return next;
    });
  }, [setId, router, onFiles]);
  // Something was added in the Add materials window.
  useEffect(() => {
    if (!refreshSignal) return;
    const t = setTimeout(refresh, 0);
    return () => clearTimeout(t);
  }, [refreshSignal, refresh]);

  // While a file is uploading or being read, check again every few seconds.
  // The clock for "stuck" (kept in state: render stays pure), ticking every 30 s.
  const [now, setNow] = useState(0);
  useEffect(() => {
    const tick = () => setNow(Date.now());
    const first = setTimeout(tick, 0);
    const t = setInterval(tick, 30_000);
    return () => {
      clearTimeout(first);
      clearInterval(t);
    };
  }, []);
  // Also while a ready material is being sorted into a topic (a moment after it's read).
  const working = files.some((f) => ((f.status === "uploading" || f.status === "reading") && !stuck(f, now)) || (f.status === "ready" && !f.topic_id));
  useEffect(() => {
    if (!working) return;
    const t = setInterval(refresh, POLL_MS);
    return () => clearInterval(t);
  }, [working, refresh]);

  async function move(id: string, target: { topic_id: string } | { new_topic: string }) {
    setError(null);
    const r = await fetch(`/api/study-files/${id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(target) }).catch(() => null);
    if (!r?.ok) setError((await r?.json().catch(() => null))?.error ?? "Couldn't move it. Try again.");
    refresh();
  }

  const shown = onlyTopic ? files.filter((f) => f.topic_id === onlyTopic) : files;

  async function retry(id: string) {
    setError(null);
    try {
      await startReading(id);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't try again.");
    }
    refresh();
  }

  async function remove(id: string) {
    setError(null);
    const r = await fetch(`/api/study-files/${id}`, { method: "DELETE" }).catch(() => null);
    if (!r?.ok) setError("Couldn't delete it. Try again.");
    refresh();
  }

  return (
    <section>
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-[18px] font-medium text-ink">{heading}</h2>
        <button
          type="button"
          onClick={onAdd}
          className="inline-flex items-center gap-2 rounded-full bg-brand px-4 py-2 text-[14px] font-medium text-brand-ink transition hover:opacity-90"
        >
          <Upload size={16} absoluteStrokeWidth strokeWidth={1.75} aria-hidden />
          Add materials
        </button>
      </div>
      {error && (
        <p className="mt-3 rounded-xl bg-rose-50 px-4 py-2.5 text-[14px] text-rose-800 dark:bg-rose-950/40 dark:text-rose-200" role="alert">
          {error}
        </p>
      )}

      {shown.length === 0 ? (
        <button
          type="button"
          onClick={onAdd}
          className="mt-4 block w-full rounded-2xl border border-dashed border-line-strong bg-card px-6 py-10 text-center transition hover:border-brand"
        >
          <span className="mx-auto grid h-12 w-12 place-items-center rounded-2xl bg-sunken text-ink/70">
            <Upload size={22} absoluteStrokeWidth strokeWidth={1.5} aria-hidden />
          </span>
          <span className="mt-4 block text-[16px] font-medium text-ink">Add your slides and notes</span>
          <span className="mx-auto mt-1 block max-w-sm text-[14px] text-muted">A PDF, Word or PowerPoint file (up to 100 pages), or photos of your notes, handwritten too.</span>
        </button>
      ) : (
        <ul className="mt-4 divide-y divide-line rounded-2xl bg-card ring-1 ring-line">
          {shown.map((f) => (
            <FileRow key={f.id} file={f} now={now} topics={topics} onMove={(t) => move(f.id, t)} onRetry={() => retry(f.id)} onRemove={() => remove(f.id)} />
          ))}
        </ul>
      )}
    </section>
  );
}

function FileRow({ file, now, topics, onMove, onRetry, onRemove }: {
  file: StudyFile;
  now: number;
  topics: StudyTopic[];
  onMove(target: { topic_id: string } | { new_topic: string }): void;
  onRetry(): void;
  onRemove(): void;
}) {
  const [confirming, setConfirming] = useState(false);
  const [naming, setNaming] = useState<string | null>(null);
  const Icon = file.kind === "photos" ? ImageIcon : FileText;
  return (
    <li className="flex items-center gap-3 px-4 py-3">
      <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-sunken text-ink/70">
        <Icon size={17} absoluteStrokeWidth strokeWidth={1.5} aria-hidden />
      </span>
      <div className="min-w-0 flex-1">
        <p className="truncate text-[15px] text-ink">{file.title}</p>
        <Status file={file} now={now} />
        {/* Its topic: sorted by the AI, changeable here (or into a new topic). */}
        {file.status === "ready" && topics.length > 0 && (
          naming !== null ? (
            <form
              className="mt-1.5 flex items-center gap-1.5"
              onSubmit={(e) => {
                e.preventDefault();
                if (naming.trim()) onMove({ new_topic: naming.trim() });
                setNaming(null);
              }}
            >
              <input autoFocus value={naming} onChange={(e) => setNaming(e.target.value)} maxLength={120} placeholder="New topic name" aria-label="New topic name" className="min-w-0 flex-1 rounded-lg bg-sunken px-2.5 py-1 text-[13px] outline-none focus:ring-2 focus:ring-pau-200" />
              <button type="submit" className="rounded-full bg-brand px-3 py-1 text-[12.5px] font-medium text-brand-ink">Move</button>
              <button type="button" onClick={() => setNaming(null)} className="rounded-full px-2 py-1 text-[12.5px] text-muted hover:bg-sunken">Cancel</button>
            </form>
          ) : (
            <label className="mt-1 flex items-center gap-1.5 text-[12.5px] text-muted">
              Topic
              <select
                value={file.topic_id ?? ""}
                onChange={(e) => (e.target.value === "__new" ? setNaming("") : e.target.value && onMove({ topic_id: e.target.value }))}
                className="max-w-[16rem] truncate rounded-md bg-transparent py-0.5 text-[12.5px] text-ink underline decoration-dotted underline-offset-2 outline-none hover:bg-sunken"
              >
                {!file.topic_id && <option value="">Sorting…</option>}
                {topics.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.title}
                  </option>
                ))}
                <option value="__new">New topic…</option>
              </select>
            </label>
          )
        )}
      </div>
      {(file.status === "failed" || stuck(file, now)) && (
        <button type="button" onClick={onRetry} className="inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-[13px] text-ink hover:bg-sunken">
          <RotateCw size={14} aria-hidden /> Try again
        </button>
      )}
      {confirming ? (
        <span className="flex items-center gap-1">
          <button type="button" onClick={onRemove} className="rounded-full bg-rose-600 px-3 py-1.5 text-[13px] font-medium text-white hover:bg-rose-700">
            Delete
          </button>
          <button type="button" onClick={() => setConfirming(false)} className="rounded-full px-2.5 py-1.5 text-[13px] text-muted hover:bg-sunken">
            Cancel
          </button>
        </span>
      ) : (
        <button type="button" onClick={() => setConfirming(true)} aria-label={`Delete ${file.title}`} className="grid h-8 w-8 place-items-center rounded-full text-muted hover:bg-sunken hover:text-rose-700">
          <Trash2 size={16} absoluteStrokeWidth strokeWidth={1.5} aria-hidden />
        </button>
      )}
    </li>
  );
}

function Status({ file, now }: { file: StudyFile; now: number }) {
  if (file.status === "ready") {
    return (
      <p className="flex items-center gap-1.5 text-[13px] text-emerald-700 dark:text-emerald-300">
        <Check size={14} aria-hidden /> Ready{file.pages ? ` · ${file.pages} page${file.pages === 1 ? "" : "s"}` : ""}
      </p>
    );
  }
  if (file.status === "failed" || stuck(file, now)) {
    return (
      <p className="flex items-start gap-1.5 text-[13px] text-rose-700 dark:text-rose-300">
        <AlertCircle size={14} className="mt-0.5 shrink-0" aria-hidden /> {file.status === "failed" ? (file.error ?? "Couldn't read this file.") : "This stopped before it finished."}
      </p>
    );
  }
  return (
    <p className="flex items-center gap-1.5 text-[13px] text-muted">
      <Loader2 size={14} className="animate-spin" aria-hidden /> {file.status === "uploading" ? "Uploading…" : "Reading your file… this takes about a minute."}
    </p>
  );
}
