"use client";

import { useSyncExternalStore } from "react";
import { THEME_EVENT, readTheme, saveTheme, type ThemeChoice } from "@/lib/theme";

const OPTIONS: { id: ThemeChoice; label: string }[] = [
  { id: "light", label: "Light" },
  { id: "dark", label: "Dark" },
  { id: "system", label: "Match my device" },
];

function subscribe(cb: () => void) {
  window.addEventListener(THEME_EVENT, cb);
  window.addEventListener("storage", cb);
  return () => {
    window.removeEventListener(THEME_EVENT, cb);
    window.removeEventListener("storage", cb);
  };
}

// Settings → Appearance (owner, 30 Nov 2026): light by default; saved on this device.
export function Appearance({ className }: { className: string }) {
  const choice = useSyncExternalStore(subscribe, readTheme, () => "light" as ThemeChoice);
  return (
    <section className={className}>
      <h2 className="text-[13px] font-medium uppercase tracking-wide text-muted">Appearance</h2>
      <p className="mt-2 text-[13.5px] text-muted">Dark mode is easier on the eyes at night. Saved on this device.</p>
      <div role="radiogroup" aria-label="Appearance" className="mt-3 flex flex-wrap gap-2">
        {OPTIONS.map((o) => (
          <button
            key={o.id}
            type="button"
            role="radio"
            aria-checked={choice === o.id}
            onClick={() => saveTheme(o.id)}
            className={`rounded-full px-4 py-2 text-[14.5px] ring-1 transition ${choice === o.id ? "bg-brand font-medium text-brand-ink ring-brand" : "text-ink ring-line-strong hover:bg-sunken"}`}
          >
            {o.label}
          </button>
        ))}
      </div>
    </section>
  );
}
