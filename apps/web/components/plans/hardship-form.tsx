"use client";

import { useState } from "react";

// "Can't afford Finals right now?" (owner, 5 Dec 2026): a quiet link under the payment steps that opens
// one short box. The owner reads each note and approves or declines it (/admin/payments); nothing is
// granted here. `state` is the student's own request, if any.
export type HardshipState = { status: "pending" | "approved" | "declined"; note: string | null } | null;

const REASON_MIN = 10;

export function HardshipForm({ state, full }: { state: HardshipState; full: boolean }) {
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const box = "mt-6 rounded-[22px] bg-card p-6 ring-1 ring-line";
  if (state?.status === "pending" || sent) {
    return (
      <div className={box} aria-live="polite">
        <p className="font-heading text-[18px] text-ink">Request sent</p>
        <p className="mt-1 text-[14.5px] text-muted">{sent ?? "We read every request and will reply here soon. If it's approved, Finals switches on by itself."}</p>
      </div>
    );
  }
  if (state?.status === "declined") {
    return (
      <div className={box}>
        <p className="font-heading text-[18px] text-ink">We couldn&apos;t give you a free place this time</p>
        {state.note && <p className="mt-1 text-[14.5px] text-muted">{state.note}</p>}
      </div>
    );
  }
  if (state?.status === "approved") return null; // they're on Finals: the page says so
  if (full) return null;

  async function send() {
    if (busy) return;
    if (reason.trim().length < REASON_MIN) {
      setError("Tell us a little more (a sentence or two).");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/hardship", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ reason }) });
      const json = (await res.json().catch(() => null)) as { message?: string; error?: string } | null;
      if (res.ok) setSent(json?.message ?? "Request sent.");
      else setError(json?.message ?? json?.error ?? "Something went wrong. Try again.");
    } catch {
      setError("No connection. Try again.");
    }
    setBusy(false);
  }

  if (!open) {
    return (
      <p className="mt-6 text-center text-[14.5px] text-muted">
        Can&apos;t afford Finals right now?{" "}
        <button type="button" onClick={() => setOpen(true)} className="font-medium text-ink underline decoration-[1.5px] underline-offset-[3px] hover:text-brand">
          Tell us
        </button>
      </p>
    );
  }
  return (
    <div className={box}>
      <p className="font-heading text-[18px] text-ink">Can&apos;t afford Finals right now?</p>
      <p className="mt-1 text-[14.5px] text-muted">We have a few free places for students who need them. Tell us a bit about your situation. No proof needed, and only we see it.</p>
      <label htmlFor="hardship-reason" className="sr-only">
        Your situation
      </label>
      <textarea
        id="hardship-reason"
        value={reason}
        onChange={(e) => setReason(e.target.value)}
        maxLength={1000}
        rows={4}
        placeholder="For example: I'm on a partial scholarship and can't cover it this month."
        className="mt-4 w-full resize-y rounded-2xl bg-sunken/70 px-4 py-3 text-[15px] text-ink outline-none ring-pau-200 placeholder:text-muted focus:ring-2"
      />
      {error && (
        <p className="mt-2 text-[13.5px] text-red-700 dark:text-red-400" aria-live="polite">
          {error}
        </p>
      )}
      <div className="mt-4 flex gap-2">
        <button type="button" onClick={send} disabled={busy} className="inline-flex h-11 items-center rounded-full bg-brand px-6 text-[15px] font-medium text-brand-ink transition hover:opacity-90 disabled:opacity-60">
          {busy ? "Sending…" : "Send request"}
        </button>
        <button type="button" onClick={() => setOpen(false)} className="inline-flex h-11 items-center rounded-full px-4 text-[15px] text-muted hover:text-ink">
          Cancel
        </button>
      </div>
    </div>
  );
}
