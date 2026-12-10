"use client";

// "New course" on /sets (new version, 10 Dec 2026). When the plan's limit is reached it says so instead.
import { Plus } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { createStudySet } from "./api";

const field = "min-w-0 flex-1 rounded-xl bg-sunken px-3.5 py-2.5 text-[15px] text-ink outline-none placeholder:text-muted/60 focus:ring-2 focus:ring-pau-200";

export function NewStudySet({ blocked, startOpen = false }: { blocked: string | null; startOpen?: boolean }) {
  const router = useRouter();
  const [open, setOpen] = useState(startOpen && !blocked);
  const [title, setTitle] = useState("");
  const [school, setSchool] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (blocked) return <p className="rounded-xl bg-sunken px-4 py-3 text-[14px] text-muted">{blocked}</p>;

  if (!open) {
    return (
      <button type="button" onClick={() => setOpen(true)} className="inline-flex items-center gap-2 rounded-full bg-brand px-4 py-2.5 text-[14.5px] font-medium text-brand-ink transition hover:opacity-90">
        <Plus size={17} absoluteStrokeWidth strokeWidth={1.75} aria-hidden />
        New course
      </button>
    );
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const r = await createStudySet({ title, school });
    if ("error" in r) {
      setBusy(false);
      return setError(r.error);
    }
    // Straight into the upload window: a course starts with its materials.
    router.push(`/sets/${r.id}?add=1`);
    router.refresh();
  }

  return (
    <form onSubmit={submit} className="rounded-2xl bg-card p-4 ring-1 ring-line">
      <p className="text-[15px] font-medium text-ink">New course</p>
      <div className="mt-3 flex flex-col gap-2 sm:flex-row">
        <input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={120} required autoFocus placeholder="Course, e.g. Organic Chemistry" aria-label="Course" className={field} />
        <input value={school} onChange={(e) => setSchool(e.target.value)} maxLength={120} placeholder="School (optional)" aria-label="School" className={field} />
      </div>
      {error && (
        <p className="mt-2 text-[13.5px] text-rose-700 dark:text-rose-300" role="alert">
          {error}
        </p>
      )}
      <div className="mt-3 flex gap-2">
        <button type="submit" disabled={busy || !title.trim()} className="rounded-full bg-brand px-4 py-2 text-[14px] font-medium text-brand-ink transition hover:opacity-90 disabled:opacity-50">
          {busy ? "Creating…" : "Create"}
        </button>
        <button type="button" onClick={() => setOpen(false)} className="rounded-full px-4 py-2 text-[14px] text-muted hover:bg-sunken hover:text-ink">
          Cancel
        </button>
      </div>
    </form>
  );
}
