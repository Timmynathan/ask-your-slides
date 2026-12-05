"use client";

import Link from "next/link";
import { useState } from "react";

// The "Claim Finals" button on a gift link page (owner, 5 Dec 2026). The server decides; on success the
// student goes to their courses, where the "You're on Finals" pop-up greets them.
export function ClaimGift({ code }: { code: string }) {
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ ok: boolean; text: string } | null>(null);

  async function claim() {
    if (busy) return;
    setBusy(true);
    try {
      const res = await fetch("/api/gift/claim", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ code }) });
      const json = (await res.json().catch(() => null)) as { message?: string; error?: string } | null;
      setResult({ ok: res.ok, text: json?.message ?? json?.error ?? "Something went wrong. Try again." });
    } catch {
      setResult({ ok: false, text: "No connection. Try again." });
    }
    setBusy(false);
  }

  if (result?.ok) {
    return (
      <div aria-live="polite">
        <p className="text-[15px]">{result.text}</p>
        <Link href="/dashboard" className="mt-5 flex h-12 w-full items-center justify-center rounded-full bg-aqua text-[15.5px] font-semibold text-brand ring-1 ring-aqua-ring transition hover:bg-aqua-hover">
          Start studying
        </Link>
      </div>
    );
  }
  return (
    <div>
      <button
        type="button"
        onClick={claim}
        disabled={busy}
        className="flex h-12 w-full items-center justify-center rounded-full bg-aqua text-[15.5px] font-semibold text-brand ring-1 ring-aqua-ring transition hover:bg-aqua-hover active:scale-[0.98] disabled:opacity-60"
      >
        {busy ? "Claiming…" : "Claim Finals"}
      </button>
      {result && (
        <p className="mt-3 text-[14px] opacity-90" aria-live="polite">
          {result.text}
        </p>
      )}
    </div>
  );
}
