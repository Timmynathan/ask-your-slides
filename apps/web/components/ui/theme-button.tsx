"use client";

import { Moon, Sun } from "lucide-react";
import { useSyncExternalStore } from "react";
import { THEME_EVENT, isDark, readTheme, saveTheme } from "@/lib/theme";

function subscribe(cb: () => void) {
  const media = window.matchMedia("(prefers-color-scheme: dark)");
  window.addEventListener(THEME_EVENT, cb);
  window.addEventListener("storage", cb);
  media.addEventListener("change", cb);
  return () => {
    window.removeEventListener(THEME_EVENT, cb);
    window.removeEventListener("storage", cb);
    media.removeEventListener("change", cb);
  };
}

// Dark mode one tap away, in the top bar beside the streak and Upgrade (owner, 30 Nov 2026).
export function ThemeButton() {
  const dark = useSyncExternalStore(subscribe, () => isDark(readTheme()), () => false);
  return (
    <button
      type="button"
      onClick={() => saveTheme(dark ? "light" : "dark")}
      aria-label={dark ? "Switch to light mode" : "Switch to dark mode"}
      title={dark ? "Light mode" : "Dark mode"}
      className="grid h-10 w-10 place-items-center rounded-full bg-sunken text-ink transition hover:bg-black/10 active:scale-95 dark:hover:bg-white/10"
    >
      {dark ? <Sun size={18} absoluteStrokeWidth strokeWidth={1.6} aria-hidden /> : <Moon size={18} absoluteStrokeWidth strokeWidth={1.6} aria-hidden />}
    </button>
  );
}
