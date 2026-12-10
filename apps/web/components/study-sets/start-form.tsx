"use client";

// /start: the first-run screen for accounts outside PAU (new version, 10 Dec 2026). Two steps: name, school
// and course (the course becomes their first study set), then their study partner, as in the PAU onboarding
// (the same four mascots and voices). Saved together by POST /api/study-sets.
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Logo } from "@/components/brand/logo";
import { Mascot } from "@/components/mascot/mascot";
import { PARTNERS, PARTNER_IDS, type PartnerId } from "@/lib/partners";

const field =
  "w-full rounded-2xl border border-line-strong bg-card px-5 py-3.5 text-[16px] text-ink outline-none placeholder:text-muted/60 focus:border-brand focus:ring-4 focus:ring-pau-200";

export function StartForm({ initialName }: { initialName: string }) {
  const router = useRouter();
  const [name, setName] = useState(initialName);
  const [school, setSchool] = useState("");
  // What they study and their level (owner, 10 Dec 2026): the dashboard starts with three example courses from it.
  const [programme, setProgramme] = useState("");
  const [level, setLevel] = useState<number | "">("");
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
    const r = await fetch("/api/study-sets/start", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ display_name: name, school, programme, level: Number(level), study_partner: partner }),
    }).catch(() => null);
    if (!r?.ok) {
      setBusy(false);
      return setError((await r?.json().catch(() => null))?.error ?? "Couldn't save. Check your connection and try again.");
    }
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
          <p className="mt-2 text-center text-muted">We&apos;ll set up your dashboard. You&apos;ll add your courses and their slides next.</p>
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
              <span className="mb-1.5 block text-[14px] font-medium text-ink">What do you study?</span>
              <input value={programme} onChange={(e) => setProgramme(e.target.value)} maxLength={120} required placeholder="Your degree programme, as on your timetable" className={field} />
            </label>
            <label className="block">
              <span className="mb-1.5 block text-[14px] font-medium text-ink">Level</span>
              <select value={level} onChange={(e) => setLevel(e.target.value ? Number(e.target.value) : "")} required className={field}>
                <option value="">Choose your level</option>
                {[100, 200, 300, 400, 500, 600, 700].map((l) => (
                  <option key={l} value={l}>
                    {l} level
                  </option>
                ))}
              </select>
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
              disabled={busy || !programme.trim() || !level || (step === "partner" && !partner)}
              className="flex-1 rounded-full bg-brand px-4 py-3.5 text-base font-medium text-brand-ink hover:opacity-90 disabled:opacity-60"
            >
              {busy ? "Setting up…" : step === "about" ? "Continue" : partner ? `Start with ${PARTNERS[partner].name}` : "Pick a partner"}
            </button>
          </div>
        </form>
      </main>
    </div>
  );
}
