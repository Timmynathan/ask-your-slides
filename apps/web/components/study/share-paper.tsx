"use client";

// Share a past paper (owner, 7 Dec 2026): the student helps us get the original PAU paper for a course. Separate
// from the chat's + (which reads anything for the student alone): this one is checked as a real past paper of this
// course, opens for its sharer at once, and reaches everyone else once the owner approves it.
// Server: app/api/past/share (signed upload URLs) and app/api/past/share/[id] (read and check, lib/past/share.ts).
import { useEffect, useRef, useState } from "react";
import { FileText, ImagePlus, X } from "lucide-react";
import { shrinkImage } from "@/lib/ui/shrink-image";
import type { CourseItem } from "@/lib/study/types";
import { courseName } from "@/lib/study/course-code";

const MAX_PAGES = 15;
// The sessions a past paper could be from, newest first.
const SESSIONS = Array.from({ length: 6 }, (_, i) => `${2025 - i}/${2026 - i}`);
const STEPS = ["Uploading your pages…", "Reading your paper…", "Checking it's from this course…"];

type Phase = { kind: "pick" } | { kind: "working"; step: number } | { kind: "passed"; paperId: string; questions: number } | { kind: "failed"; reason: string };

export function SharePaperDialog({ course, onClose, onOpenPaper, reward = false }: { course: CourseItem; onClose(): void; onOpenPaper(paperId: string): void; reward?: boolean }) {
  const [files, setFiles] = useState<File[]>([]);
  const [session, setSession] = useState(SESSIONS[0]);
  const [type, setType] = useState<"exam" | "test">("exam");
  const [phase, setPhase] = useState<Phase>({ kind: "pick" });
  const [error, setError] = useState<string | null>(null);
  const boxRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const working = phase.kind === "working";
  useEffect(() => {
    boxRef.current?.focus();
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && !working && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose, working]);

  const pick = (list: FileList | null) => {
    setError(null);
    const chosen = [...(list ?? [])];
    const pdf = chosen.find((f) => f.type === "application/pdf");
    if (pdf) return setFiles([pdf]);
    const photos = [...files.filter((f) => f.type !== "application/pdf"), ...chosen.filter((f) => f.type.startsWith("image/"))];
    if (photos.length > MAX_PAGES) setError(`Up to ${MAX_PAGES} pages.`);
    setFiles(photos.slice(0, MAX_PAGES));
  };

  async function share() {
    if (!files.length || working) return;
    setError(null);
    setPhase({ kind: "working", step: 0 });
    try {
      const blobs: Blob[] = await Promise.all(files.map((f) => (f.type === "application/pdf" ? Promise.resolve(f) : shrinkImage(f))));
      const start = await fetch("/api/past/share", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ course_id: course.id, files: blobs.map((b) => ({ type: b.type || "image/jpeg", size: b.size })) }),
      });
      const started = await start.json().catch(() => ({}));
      if (!start.ok) throw new Error(started.error ?? "Couldn't start the upload.");
      await Promise.all(
        (started.uploads as string[]).map(async (url, i) => {
          const put = await fetch(url, { method: "PUT", headers: { "Content-Type": blobs[i].type || "image/jpeg", "x-upsert": "false" }, body: blobs[i] });
          if (!put.ok) throw new Error("The pages didn't upload. Check your connection and try again.");
        }),
      );
      setPhase({ kind: "working", step: 1 });
      // The read takes most of the minute; the line moves on to the check part-way through.
      const later = setTimeout(() => setPhase((p) => (p.kind === "working" ? { kind: "working", step: 2 } : p)), 15000);
      const res = await fetch(`/api/past/share/${started.id}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ course_id: course.id, session, type }) });
      clearTimeout(later);
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error ?? "We couldn't read that paper just now. Try again in a minute.");
      setPhase(body.passed ? { kind: "passed", paperId: body.paperId, questions: body.questions } : { kind: "failed", reason: body.reason ?? "We couldn't confirm this paper." });
    } catch (e) {
      setPhase({ kind: "pick" });
      setError(e instanceof Error ? e.message : "Something went wrong. Try again.");
    }
  }

  return (
    <div className="fixed inset-0 z-[90] grid place-items-center bg-black/40 px-4 py-6" role="dialog" aria-modal="true" aria-label="Share a past paper" onClick={() => !working && onClose()}>
      <div ref={boxRef} tabIndex={-1} className="pop-in relative max-h-full w-full max-w-[520px] overflow-y-auto rounded-[28px] bg-card p-6 text-ink shadow-2xl outline-none ring-1 ring-line sm:p-7" onClick={(e) => e.stopPropagation()}>
        {!working && (
          <button type="button" onClick={onClose} aria-label="Close" className="absolute right-4 top-4 grid h-9 w-9 place-items-center rounded-full text-ink/60 transition hover:bg-sunken hover:text-ink">
            <X size={20} absoluteStrokeWidth strokeWidth={1.5} aria-hidden />
          </button>
        )}

        {phase.kind === "passed" ? (
          <div className="text-center">
            <h2 className="font-heading text-[22px] font-semibold">Thank you!</h2>
            <p className="mx-auto mt-2 max-w-sm text-[15px] text-muted">
              Your paper is ready for you now: {phase.questions} question{phase.questions === 1 ? "" : "s"}, with answers when you open them. Your coursemates will see it once we&apos;ve checked it{reward ? ", and you'll get Finals free then, usually within a day" : ""}.
            </p>
            <button type="button" onClick={() => onOpenPaper(phase.paperId)} className="mt-6 rounded-full bg-brand px-6 py-3 text-[15px] font-medium text-brand-ink transition hover:opacity-90">
              Practise it now
            </button>
          </div>
        ) : phase.kind === "failed" ? (
          <div className="text-center">
            <h2 className="font-heading text-[22px] font-semibold">We couldn&apos;t add this one</h2>
            <p className="mx-auto mt-2 max-w-sm text-[15px] text-ink/85">{phase.reason}</p>
            <p className="mx-auto mt-3 max-w-sm text-[13.5px] text-muted">You can still ask about it in the chat: tap + in the chat box to add your photos.</p>
            <div className="mt-6 flex justify-center gap-2">
              <button type="button" onClick={onClose} className="rounded-full px-5 py-2.5 text-[14px] text-muted transition hover:bg-sunken hover:text-ink">
                Close
              </button>
              <button type="button" onClick={() => { setFiles([]); setPhase({ kind: "pick" }); }} className="rounded-full bg-brand px-5 py-2.5 text-[14px] font-medium text-brand-ink transition hover:opacity-90">
                Try another paper
              </button>
            </div>
          </div>
        ) : (
          <>
            <h2 className="pr-8 font-heading text-[21px] font-semibold leading-snug">Share an original past paper</h2>
            <p className="mt-2 text-[14.5px] text-muted">
              Help your coursemates: share the real {courseName(course)} exam or test paper, as it was handed out. We check it&apos;s from this course, you can practise it straight away, and everyone else gets it once we&apos;ve reviewed it.
            </p>
            {reward && (
              <p className="mt-3 rounded-xl bg-sunken px-4 py-3 text-[14px] text-ink">
                We don&apos;t have a past paper for this course yet. Share the first one and <strong className="font-semibold">get Finals free</strong> once we&apos;ve checked it.
              </p>
            )}

            <button
              type="button"
              disabled={working}
              onClick={() => inputRef.current?.click()}
              className="mt-5 flex w-full flex-col items-center gap-2 rounded-2xl border border-dashed border-line-strong px-4 py-6 text-center transition hover:bg-sunken disabled:opacity-60"
            >
              <ImagePlus size={24} absoluteStrokeWidth strokeWidth={1.5} className="text-ink/70" aria-hidden />
              <span className="text-[15px] font-medium">{files.length ? "Add more pages" : "Add photos of the pages, or a PDF"}</span>
              <span className="text-[12.5px] text-muted">Every page, flat and in good light · up to {MAX_PAGES} pages</span>
            </button>
            <input ref={inputRef} type="file" accept="image/jpeg,image/png,image/webp,application/pdf" multiple className="hidden" onChange={(e) => { pick(e.target.files); e.target.value = ""; }} />
            {files.length > 0 && (
              <ul className="mt-3 flex flex-wrap gap-2">
                {files.map((f, i) => (
                  <li key={`${f.name}-${i}`} className="flex items-center gap-1.5 rounded-full bg-sunken px-3 py-1 text-[13px]">
                    <FileText size={14} absoluteStrokeWidth strokeWidth={1.5} aria-hidden />
                    <span className="max-w-[140px] truncate">{f.type === "application/pdf" ? f.name : `Page ${i + 1}`}</span>
                    {!working && (
                      <button type="button" aria-label={`Remove ${f.name}`} onClick={() => setFiles(files.filter((_, j) => j !== i))} className="text-ink/50 hover:text-ink">
                        <X size={13} aria-hidden />
                      </button>
                    )}
                  </li>
                ))}
              </ul>
            )}

            <div className="mt-4 grid grid-cols-2 gap-3">
              <label className="text-[13px] text-muted">
                Year
                <select id="share-session" value={session} disabled={working} onChange={(e) => setSession(e.target.value)} className="mt-1 w-full rounded-xl bg-sunken px-3 py-2.5 text-[15px] text-ink outline-none focus:ring-2 focus:ring-pau-200">
                  {SESSIONS.map((s) => (
                    <option key={s} value={s}>
                      {s}
                    </option>
                  ))}
                </select>
              </label>
              <label className="text-[13px] text-muted">
                Exam or test
                <select id="share-type" value={type} disabled={working} onChange={(e) => setType(e.target.value as "exam" | "test")} className="mt-1 w-full rounded-xl bg-sunken px-3 py-2.5 text-[15px] text-ink outline-none focus:ring-2 focus:ring-pau-200">
                  <option value="exam">Exam</option>
                  <option value="test">Test (CA)</option>
                </select>
              </label>
            </div>
            <p className="mt-2 text-[12px] text-muted">If the paper prints its year or type, we use that.</p>

            {error && <p className="mt-3 text-[14px] text-rose-700 dark:text-rose-300" role="alert">{error}</p>}
            <div className="mt-5 flex items-center justify-end gap-3">
              {working && <span className="text-[14px] text-muted" aria-live="polite">{STEPS[phase.step]}</span>}
              <button type="button" onClick={share} disabled={!files.length || working} className="rounded-full bg-brand px-6 py-3 text-[15px] font-medium text-brand-ink transition hover:opacity-90 disabled:opacity-50">
                {working ? "Sharing…" : "Share paper"}
              </button>
            </div>
            <p className="mt-4 text-[12px] leading-relaxed text-muted">Only the questions are shown to others, never your photos. Just want help with a paper? Use + in the chat box instead.</p>
          </>
        )}
      </div>
    </div>
  );
}
