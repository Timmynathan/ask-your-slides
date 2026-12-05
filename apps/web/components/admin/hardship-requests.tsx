"use client";

// /admin/payments: "Can't afford Finals?" requests (owner, 5 Dec 2026). Approve gives Finals until the
// plan's end date while places are left; Decline can carry a note the student sees on /pay.
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import type { HardshipRow } from "@/lib/plans/hardship";

const when = (iso: string | null) =>
  iso ? new Date(iso).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Africa/Lagos" }) : "";

export function HardshipRequests({ pending, recent, taken, places }: { pending: HardshipRow[]; recent: HardshipRow[]; taken: number; places: number }) {
  return (
    <section className="mt-12" aria-labelledby="hardship-title">
      <h2 id="hardship-title" className="text-lg font-semibold">
        Can&apos;t afford Finals <span className="text-muted">({pending.length} waiting · {taken} of {places} places used)</span>
      </h2>
      {pending.length === 0 ? (
        <p className="mt-3 rounded-2xl bg-card p-6 text-muted ring-1 ring-line">Nothing waiting.</p>
      ) : (
        <ul className="mt-3 space-y-3">
          {pending.map((r) => (
            <Row key={r.id} r={r} full={taken >= places} />
          ))}
        </ul>
      )}
      {recent.length > 0 && (
        <ul className="mt-4 divide-y divide-line rounded-2xl bg-card text-sm ring-1 ring-line">
          {recent.map((r) => (
            <li key={r.id} className="flex flex-wrap items-baseline gap-x-4 gap-y-1 px-4 py-3">
              <span>{r.email}</span>
              <span className={r.status === "approved" ? "text-emerald-700" : "text-red-700"}>{r.status}</span>
              <span className="text-muted">{when(r.decided_at)}</span>
              {r.note && <span className="w-full text-[12px] text-muted">{r.note}</span>}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function Row({ r, full }: { r: HardshipRow; full: boolean }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [declining, setDeclining] = useState(false);
  const [note, setNote] = useState("");
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [, startTransition] = useTransition();

  async function decide(action: "approve" | "decline") {
    if (busy) return;
    if (action === "approve" && !confirm(`Give ${r.email} Finals for free?`)) return;
    setBusy(true);
    setMessage(null);
    try {
      const res = await fetch("/api/admin/hardship", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id: r.id, action, note: action === "decline" ? note : undefined }) });
      const json = (await res.json().catch(() => null)) as { message?: string; error?: string } | null;
      setMessage({ ok: res.ok, text: json?.message ?? json?.error ?? `Failed (${res.status})` });
      if (res.ok) startTransition(() => router.refresh());
      else setBusy(false);
    } catch {
      setMessage({ ok: false, text: "Network error. Try again." });
      setBusy(false);
    }
  }

  return (
    <li className="rounded-2xl bg-card p-5 ring-1 ring-line">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0 flex-1">
          <p className="text-sm">
            <span className="font-medium">{r.email}</span> <span className="text-muted">· {when(r.created_at)}</span>
          </p>
          <p className="mt-2 whitespace-pre-wrap text-[14.5px] text-ink">{r.reason}</p>
        </div>
        {!declining && (
          <div className="flex gap-2">
            <button type="button" disabled={busy || full} onClick={() => decide("approve")} title={full ? "All places are used" : undefined} className="rounded-full bg-brand px-5 py-2 text-sm font-medium text-brand-ink transition hover:opacity-90 disabled:opacity-50">
              Approve
            </button>
            <button type="button" disabled={busy} onClick={() => setDeclining(true)} className="rounded-full px-5 py-2 text-sm text-ink ring-1 ring-line-strong transition hover:bg-sunken disabled:opacity-50">
              Decline
            </button>
          </div>
        )}
      </div>
      {declining && (
        <div className="mt-4 flex flex-wrap items-center gap-2">
          <label htmlFor={`hnote-${r.id}`} className="sr-only">
            Note for the student (optional)
          </label>
          <input
            id={`hnote-${r.id}`}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            maxLength={500}
            placeholder="Note for the student (optional)"
            className="min-w-0 flex-1 rounded-full bg-sunken/70 px-4 py-2 text-sm outline-none ring-pau-200 focus:ring-2"
          />
          <button type="button" disabled={busy} onClick={() => decide("decline")} className="rounded-full bg-red-700 px-5 py-2 text-sm font-medium text-white disabled:opacity-50">
            Decline request
          </button>
          <button type="button" disabled={busy} onClick={() => setDeclining(false)} className="rounded-full px-4 py-2 text-sm text-muted hover:text-ink">
            Cancel
          </button>
        </div>
      )}
      {message && <p className={`mt-3 text-sm ${message.ok ? "text-emerald-700" : "text-red-700"}`}>{message.text}</p>}
    </li>
  );
}
