"use client";

// /start: the first-run screen for accounts outside PAU (new version, 10 Dec 2026). Two steps: name, school
// and course (the course becomes their first study set), then their study partner, as in the PAU onboarding
// (the same four mascots and voices). Saved together by POST /api/study-sets.
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Logo } from "@/components/brand/logo";
import { Mascot } from "@/components/mascot/mascot";
import { PARTNERS, PARTNER_IDS, type PartnerId } from "@/lib/partners";
import { createStudySet } from "./api";

const MAX_START_COURSES = 6;

const field =
  "w-full rounded-2xl border border-line-strong bg-card px-5 py-3.5 text-[16px] text-ink outline-none placeholder:text-muted/60 focus:border-brand focus:ring-4 focus:ring-pau-200";

export function StartForm({ initialName }: { initialName: string }) {
  const router = useRouter();
  const [name, setName] = useState(initialName);
  const [school, setSchool] = useState("");
  // The courses they take this semester (owner, 10 Dec 2026: the dashboard is full from the first second).
  const [courses, setCourses] = useState<string[]>([]);
  const [course, setCourse] = useState("");
  const all = [...courses, ...(course.trim() ? [course.trim()] : [])].slice(0, MAX_START_COURSES);
  const addTyped = () => {
    const t = course.trim().replace(/\s+/g, " ");
    if (t && !courses.some((c) => c.toLowerCase() === t.toLowerCase()) && courses.length < MAX_START_COURSES) setCourses((l) => [...l, t]);
    setCourse("");
  };
  const [step, setStep] = useState<"about" | "partner">("about");
  const [partner, setPartner] = useState<PartnerId | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (step === "about") {
      setError(null);
      return setStep("partner");
    }
    if (!partner) return setError("Pick a study partner.");
    setBusy(true);
    setError(null);
    // The first course carries the name and partner; the rest follow. All land on the dashboard as folders.
    const r = await createStudySet({ title: all[0], school, display_name: name, study_partner: partner });
    if ("error" in r) {
      setBusy(false);
      return setError(r.error);
    }
    for (const title of all.slice(1)) await createStudySet({ title, school });
    router.replace("/dashboard");
    router.refresh();
  }

  return (
    <div className="flex min-h-dvh flex-col bg-page">
      <header className="px-5 py-5 sm:px-8">
        <Logo />
      </header>
      <main className="flex flex-1 items-center justify-center px-4 pb-16">
        <form onSubmit={submit} className={`panel-in w-full ${step === "partner" ? "max-w-3xl" : "max-w-md"}`}>
          {step === "partner" ? (
            <>
              <h1 className="text-center font-heading text-3xl font-semibold tracking-tight text-ink sm:text-4xl">Pick your study partner</h1>
              <p className="mt-2 text-center text-muted">They explain things in their own style. You can change them any time.</p>
              <div className="mt-8 grid gap-3 sm:grid-cols-2">
                {PARTNER_IDS.map((id) => {
                  const p = PARTNERS[id];
                  const on = partner === id;
                  return (
                    <button
                      key={id}
                      type="button"
                      onClick={() => setPartner(id)}
                      aria-pressed={on}
                      className={`flex items-center gap-4 rounded-2xl bg-card p-4 text-left ring-1 transition ${on ? "ring-2 ring-brand" : "ring-line hover:ring-line-strong"}`}
                    >
                      <Mascot partner={id} size={64} mood={on ? "happy" : "idle"} animated={on} />
                      <span className="min-w-0">
                        <span className="block text-[16px] font-medium text-ink">{p.name}</span>
                        <span className="block text-[13px] text-muted">{p.role} · {p.bestFor}</span>
                        <span className="mt-1 block text-[13.5px] text-ink/80">{p.tagline}</span>
                      </span>
                    </button>
                  );
                })}
              </div>
            </>
          ) : (
          <>
          <h1 className="text-center font-heading text-3xl font-semibold tracking-tight text-ink sm:text-4xl">What are you studying?</h1>
          <p className="mt-2 text-center text-muted">Each course gets its own folder. Add its slides and notes next, then ask questions about them.</p>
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
              <span className="mb-1.5 block text-[14px] font-medium text-ink">Your courses this semester</span>
              {courses.length > 0 && (
                <span className="mb-2 flex flex-wrap gap-1.5">
                  {courses.map((c) => (
                    <span key={c} className="inline-flex items-center gap-1 rounded-full bg-sunken py-1 pl-3 pr-1.5 text-[14px] text-ink">
                      {c}
                      <button type="button" onClick={() => setCourses((l) => l.filter((x) => x !== c))} aria-label={`Remove ${c}`} className="grid h-5 w-5 place-items-center rounded-full text-muted hover:bg-black/10 hover:text-ink">
                        ×
                      </button>
                    </span>
                  ))}
                </span>
              )}
              <input
                value={course}
                onChange={(e) => setCourse(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === ",") {
                    e.preventDefault();
                    addTyped();
                  }
                }}
                onBlur={addTyped}
                maxLength={120}
                disabled={courses.length >= MAX_START_COURSES}
                placeholder={courses.length ? "Add another (press Enter)" : "e.g. CHM 101, then press Enter"}
                className={field}
              />
              <span className="mt-1.5 block text-[12.5px] text-muted">Up to {MAX_START_COURSES}. You can add more later.</span>
            </label>
          </div>
          </>
          )}
          {error && (
            <p className="mt-3 text-[14px] text-rose-700 dark:text-rose-300" role="alert">
              {error}
            </p>
          )}
          <div className={`mt-6 flex gap-2 ${step === "partner" ? "mx-auto max-w-md" : ""}`}>
            {step === "partner" && (
              <button type="button" onClick={() => setStep("about")} className="rounded-full px-5 py-3.5 text-base text-muted hover:bg-sunken hover:text-ink">
                Back
              </button>
            )}
            <button
              type="submit"
              disabled={busy || all.length === 0 || (step === "partner" && !partner)}
              className="flex-1 rounded-full bg-brand px-4 py-3.5 text-base font-medium text-brand-ink hover:opacity-90 disabled:opacity-60"
            >
              {busy ? "Creating…" : step === "about" ? "Continue" : partner ? `Start with ${PARTNERS[partner].name}` : "Pick a partner"}
            </button>
          </div>
        </form>
      </main>
    </div>
  );
}
