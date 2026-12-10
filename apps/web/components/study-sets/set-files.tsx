"use client";

// A study set's files (new version, 10 Dec 2026; flag study_uploads). Add one PDF, Word or PowerPoint file,
// or photos (handwritten notes too); each is read in the background and its status updates here.
// Same browser checks as the live uploads (lib/uploads/documents.ts): too long or old .doc says so at once.
import { AlertCircle, Check, FileText, Image as ImageIcon, Loader2, RotateCw, Trash2, Upload } from "lucide-react";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import type { StudyFile } from "@/lib/study-sets/server";
import { checkDocument, docTitle, UPLOAD_ACCEPT, withDocType } from "@/lib/uploads/documents";
import { shrinkImage } from "@/lib/ui/shrink-image";

const POLL_MS = 3000;
/** Uploading or reading for longer than this: cut off (closed tab, server stopped). Offer Try again. */
const STUCK_MS = 10 * 60_000;

function stuck(f: StudyFile, now: number): boolean {
  if (!now) return false; // before the first tick
  if (f.status === "uploading") return now - new Date(f.created_at).getTime() > STUCK_MS;
  if (f.status === "reading") return now - new Date(f.reading_started_at ?? f.created_at).getTime() > STUCK_MS;
  return false;
}

async function addFiles(setId: string, title: string, blobs: Blob[]): Promise<string> {
  const res = await fetch(`/api/study-sets/${setId}/files`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ title, files: blobs.map((b) => ({ type: b.type || "image/jpeg", size: b.size })) }),
  }).catch(() => null);
  const body = await res?.json().catch(() => ({}));
  if (!res?.ok) throw new Error(body?.error ?? "Couldn't start the upload. Check your connection and try again.");
  await Promise.all(
    (body.uploads as string[]).map(async (url, i) => {
      const put = await fetch(url, { method: "PUT", headers: { "Content-Type": blobs[i].type || "image/jpeg", "x-upsert": "false" }, body: blobs[i] }).catch(() => null);
      if (!put?.ok) throw new Error("The file didn't upload. Check your connection and try again.");
    }),
  );
  await startReading(body.id);
  return body.id as string;
}

async function startReading(id: string) {
  const r = await fetch(`/api/study-files/${id}/read`, { method: "POST" }).catch(() => null);
  if (!r?.ok) throw new Error("Uploaded, but reading didn't start. Press Try again.");
}

export function SetFiles({ setId, initialFiles, onFiles, pickSignal = 0 }: {
  setId: string;
  initialFiles: StudyFile[];
  /** The files after each refresh (the workspace's sidebar lists them). */
  onFiles?(files: StudyFile[]): void;
  /** Bumped by "Add files" in the sidebar: opens the file picker. */
  pickSignal?: number;
}) {
  const [files, setFiles] = useState(initialFiles);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);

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
  // "Add files" in the sidebar.
  useEffect(() => {
    if (pickSignal) input.current?.click();
  }, [pickSignal]);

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
  const working = files.some((f) => (f.status === "uploading" || f.status === "reading") && !stuck(f, now));
  useEffect(() => {
    if (!working) return;
    const t = setInterval(refresh, POLL_MS);
    return () => clearInterval(t);
  }, [working, refresh]);

  async function onPick(list: FileList | null) {
    const picked = Array.from(list ?? []);
    if (input.current) input.current.value = "";
    if (!picked.length) return;
    setError(null);
    const photos = picked.filter((f) => f.type.startsWith("image/"));
    const docs = picked.filter((f) => !f.type.startsWith("image/"));
    if (docs.length > 1 || (docs.length && photos.length)) return setError("Add one file at a time, or photos together.");
    try {
      if (docs.length) {
        const file = docs[0];
        setBusy("Checking the file…");
        const problem = await checkDocument(file);
        if (problem) return setError(problem);
        setBusy("Uploading…");
        await addFiles(setId, docTitle(file.name), [withDocType(file)]);
      } else {
        setBusy("Preparing photos…");
        const blobs = await Promise.all(photos.map((p) => shrinkImage(p)));
        setBusy("Uploading…");
        const day = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short" }).format(new Date());
        await addFiles(setId, `${photos.length === 1 ? "Photo" : `${photos.length} photos`}, ${day}`, blobs);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't upload. Try again.");
    } finally {
      setBusy(null);
      await refresh();
      // A new file: the page shows the sample set while it's read.
      router.refresh();
    }
  }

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
        <h2 className="text-[18px] font-medium text-ink">Your files</h2>
        <button
          type="button"
          onClick={() => input.current?.click()}
          disabled={!!busy}
          className="inline-flex items-center gap-2 rounded-full bg-brand px-4 py-2 text-[14px] font-medium text-brand-ink transition hover:opacity-90 disabled:opacity-60"
        >
          {busy ? <Loader2 size={16} className="animate-spin" aria-hidden /> : <Upload size={16} absoluteStrokeWidth strokeWidth={1.75} aria-hidden />}
          {busy ?? "Add files"}
        </button>
        <input ref={input} type="file" accept={UPLOAD_ACCEPT} multiple hidden onChange={(e) => onPick(e.target.files)} />
      </div>
      {error && (
        <p className="mt-3 rounded-xl bg-rose-50 px-4 py-2.5 text-[14px] text-rose-800 dark:bg-rose-950/40 dark:text-rose-200" role="alert">
          {error}
        </p>
      )}

      {files.length === 0 ? (
        <button
          type="button"
          onClick={() => input.current?.click()}
          disabled={!!busy}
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
          {files.map((f) => (
            <FileRow key={f.id} file={f} now={now} onRetry={() => retry(f.id)} onRemove={() => remove(f.id)} />
          ))}
        </ul>
      )}
    </section>
  );
}

function FileRow({ file, now, onRetry, onRemove }: { file: StudyFile; now: number; onRetry(): void; onRemove(): void }) {
  const [confirming, setConfirming] = useState(false);
  const Icon = file.kind === "photos" ? ImageIcon : FileText;
  return (
    <li className="flex items-center gap-3 px-4 py-3">
      <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-sunken text-ink/70">
        <Icon size={17} absoluteStrokeWidth strokeWidth={1.5} aria-hidden />
      </span>
      <div className="min-w-0 flex-1">
        <p className="truncate text-[15px] text-ink">{file.title}</p>
        <Status file={file} now={now} />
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
