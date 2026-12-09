"use client";

// /admin/flags: each flag's default for everyone, plus per-student settings (server: /api/admin/flags).
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";

export interface FlagView {
  key: string;
  description: string;
  default_on: boolean;
  site_wide: boolean;
  students: { email: string; enabled: boolean }[];
}

async function send(body: object): Promise<string | null> {
  const r = await fetch("/api/admin/flags", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }).catch(() => null);
  if (r?.ok) return null;
  const b = await r?.json().catch(() => null);
  return b?.error ?? "Couldn't save. Try again.";
}

export function FeatureFlags({ flags }: { flags: FlagView[] }) {
  return (
    <ul className="mt-6 space-y-3">
      {flags.map((f) => (
        <Flag key={f.key} flag={f} />
      ))}
    </ul>
  );
}

function Flag({ flag }: { flag: FlagView }) {
  const router = useRouter();
  const [, startTransition] = useTransition();
  const [email, setEmail] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function run(body: object) {
    setBusy(true);
    setError(null);
    const err = await send(body);
    setBusy(false);
    if (err) return setError(err);
    setEmail("");
    startTransition(() => router.refresh());
  }

  return (
    <li className="rounded-2xl bg-card p-4 ring-1 ring-line">
      <div className="flex items-start gap-3">
        <div className="min-w-0 flex-1">
          <p className="font-mono text-[14px] font-medium">{flag.key}</p>
          <p className="mt-0.5 text-[13.5px] text-muted">{flag.description}</p>
        </div>
        <button
          type="button"
          role="switch"
          aria-checked={flag.default_on}
          aria-label={`${flag.key} on for everyone`}
          disabled={busy}
          onClick={() => run({ action: "default", key: flag.key, on: !flag.default_on })}
          className={`shrink-0 rounded-full px-3 py-1.5 text-[13px] font-medium transition disabled:opacity-50 ${flag.default_on ? "bg-brand text-brand-ink" : "bg-sunken text-muted hover:text-ink"}`}
        >
          {flag.default_on ? "On for everyone" : "Off for everyone"}
        </button>
      </div>

      {!flag.site_wide && (
        <div className="mt-3 border-t border-line pt-3">
          {flag.students.length > 0 && (
            <ul className="mb-2 flex flex-wrap gap-2">
              {flag.students.map((s) => (
                <li key={s.email} className="flex items-center gap-1.5 rounded-full bg-sunken px-3 py-1 text-[13px]">
                  <span>{s.email}</span>
                  <span className={s.enabled ? "text-emerald-700 dark:text-emerald-300" : "text-rose-700 dark:text-rose-300"}>{s.enabled ? "on" : "off"}</span>
                  <button type="button" disabled={busy} onClick={() => run({ action: "student", key: flag.key, email: s.email, on: null })} className="text-ink/50 hover:text-ink" aria-label={`Remove ${s.email}`}>
                    ×
                  </button>
                </li>
              ))}
            </ul>
          )}
          <form
            className="flex flex-wrap gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              if (email.trim()) run({ action: "student", key: flag.key, email, on: true });
            }}
          >
            <input
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="Student email"
              className="min-w-0 flex-1 rounded-xl bg-sunken px-3 py-2 text-[14px] outline-none focus:ring-2 focus:ring-pau-200"
            />
            <button type="submit" disabled={busy || !email.trim()} className="rounded-full bg-brand px-4 py-2 text-[13.5px] font-medium text-brand-ink transition hover:opacity-90 disabled:opacity-50">
              Turn on for them
            </button>
          </form>
        </div>
      )}
      {error && <p className="mt-2 text-[13px] text-rose-700 dark:text-rose-300" role="alert">{error}</p>}
    </li>
  );
}
