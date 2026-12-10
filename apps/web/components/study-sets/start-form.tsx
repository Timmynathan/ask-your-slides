"use client";

// /start: the first-run screen for accounts outside PAU (new version, 10 Dec 2026). One step: name, school
// and course; the course becomes their first study set (POST /api/study-sets).
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Logo } from "@/components/brand/logo";
import { createStudySet } from "./api";

const field =
  "w-full rounded-2xl border border-line-strong bg-card px-5 py-3.5 text-[16px] text-ink outline-none placeholder:text-muted/60 focus:border-brand focus:ring-4 focus:ring-pau-200";

export function StartForm({ initialName }: { initialName: string }) {
  const router = useRouter();
  const [name, setName] = useState(initialName);
  const [school, setSchool] = useState("");
  const [course, setCourse] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const r = await createStudySet({ title: course, school, display_name: name });
    if ("error" in r) {
      setBusy(false);
      return setError(r.error);
    }
    router.replace(`/sets/${r.id}`);
    router.refresh();
  }

  return (
    <div className="flex min-h-dvh flex-col bg-page">
      <header className="px-5 py-5 sm:px-8">
        <Logo />
      </header>
      <main className="flex flex-1 items-center justify-center px-4 pb-16">
        <form onSubmit={submit} className="panel-in w-full max-w-md">
          <h1 className="text-center font-heading text-3xl font-semibold tracking-tight text-ink sm:text-4xl">What are you studying?</h1>
          <p className="mt-2 text-center text-muted">We&apos;ll make a study set for it. Add your slides and notes next, then ask questions about them.</p>
          <div className="mt-8 space-y-3">
            <label className="block">
              <span className="mb-1.5 block text-[14px] font-medium text-ink">Your first name</span>
              <input value={name} onChange={(e) => setName(e.target.value)} maxLength={60} autoComplete="given-name" placeholder="e.g. Tolu" className={field} />
            </label>
            <label className="block">
              <span className="mb-1.5 block text-[14px] font-medium text-ink">School</span>
              <input value={school} onChange={(e) => setSchool(e.target.value)} maxLength={120} autoComplete="organization" placeholder="e.g. University of Lagos" className={field} />
            </label>
            <label className="block">
              <span className="mb-1.5 block text-[14px] font-medium text-ink">Course</span>
              <input value={course} onChange={(e) => setCourse(e.target.value)} maxLength={120} required placeholder="e.g. Organic Chemistry" className={field} />
            </label>
          </div>
          {error && (
            <p className="mt-3 text-[14px] text-rose-700 dark:text-rose-300" role="alert">
              {error}
            </p>
          )}
          <button type="submit" disabled={busy || !course.trim()} className="mt-6 w-full rounded-full bg-brand px-4 py-3.5 text-base font-medium text-brand-ink hover:opacity-90 disabled:opacity-60">
            {busy ? "Creating…" : "Create study set"}
          </button>
        </form>
      </main>
    </div>
  );
}
