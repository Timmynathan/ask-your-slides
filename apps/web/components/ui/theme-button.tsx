"use client";

import { Moon, Sun } from "lucide-react";
import { useEffect, useState, useSyncExternalStore } from "react";
import { THEME_EVENT, isDark, readTheme, saveTheme } from "@/lib/theme";

function subscribe(cb: () => void) {
  const media = window.matchMedia("(prefers-color-scheme: dark)");
  window.addEventListener(THEME_EVENT, cb);
  window.addEventListener("storage", cb);
  window.addEventListener(TIP_EVENT, cb);
  window.addEventListener("ays-partner-hint", cb);
  window.addEventListener("ays-menu-tip", cb);
  media.addEventListener("change", cb);
  return () => {
    window.removeEventListener(THEME_EVENT, cb);
    window.removeEventListener("storage", cb);
    window.removeEventListener(TIP_EVENT, cb);
    window.removeEventListener("ays-partner-hint", cb);
    window.removeEventListener("ays-menu-tip", cb);
    media.removeEventListener("change", cb);
  };
}

// "New: dark mode" (owner, 30 Nov 2026): a one-time bubble under the button, per account on this browser.
// Waits until the study-partner hint has been seen (new students get that one first, this one on a later
// visit), never shows with the phone menu tip, and is skipped for anyone already using dark mode.
const TIP_KEY = "ays-dark-tip-seen";
const TIP_EVENT = "ays-dark-tip";
const TIP_DELAY_MS = 2500;
const has = (key: string) => {
  try {
    return !!localStorage.getItem(key);
  } catch {
    return true; // storage blocked: no tip
  }
};
function tipWanted(account: string) {
  const id = account.toLowerCase();
  return !has(`${TIP_KEY}:${id}`) && has(`ays-partner-hint-seen:${id}`) && document.documentElement.dataset.menuTip !== "1" && !isDark(readTheme());
}
function markTipSeen(account: string) {
  try {
    localStorage.setItem(`${TIP_KEY}:${account.toLowerCase()}`, "1");
  } catch {}
  window.dispatchEvent(new Event(TIP_EVENT));
}

// Dark mode one tap away, in the top bar beside the streak and Upgrade (owner, 30 Nov 2026).
export function ThemeButton({ account }: { /** The signed-in account's id, for the one-time tip. */ account: string }) {
  const dark = useSyncExternalStore(subscribe, () => isDark(readTheme()), () => false);
  const wanted = useSyncExternalStore(subscribe, () => tipWanted(account), () => false);
  const [due, setDue] = useState(false);
  useEffect(() => {
    if (!wanted) return;
    const t = setTimeout(() => setDue(true), TIP_DELAY_MS);
    return () => {
      clearTimeout(t);
      setDue(false);
    };
  }, [wanted]);
  const tip = wanted && due;
  return (
    <div className="relative">
      <button
        type="button"
        onClick={() => {
          markTipSeen(account);
          saveTheme(dark ? "light" : "dark");
        }}
        aria-label={dark ? "Switch to light mode" : "Switch to dark mode"}
        title={dark ? "Light mode" : "Dark mode"}
        className={`grid h-10 w-10 place-items-center rounded-full bg-sunken text-ink transition hover:bg-black/10 active:scale-95 dark:hover:bg-white/10 ${tip ? "ring-2 ring-pau-400" : ""}`}
      >
        {dark ? <Sun size={18} absoluteStrokeWidth strokeWidth={1.6} aria-hidden /> : <Moon size={18} absoluteStrokeWidth strokeWidth={1.6} aria-hidden />}
      </button>
      {/* Clicks pass through the bubble (only "Got it" is clickable): it never blocks the page. */}
      {tip && (
        <div role="status" className="pop-in pointer-events-none absolute -left-2 top-12 z-30 w-60 rounded-2xl bg-navy p-3.5 text-left text-[13.5px] leading-snug text-white shadow-xl">
          <span className="absolute -top-1.5 left-5 h-3 w-3 rotate-45 bg-navy" aria-hidden />
          <span className="font-semibold">New: dark mode.</span> Tap the moon to switch. Easier on the eyes for late-night revision.
          <button type="button" onClick={() => markTipSeen(account)} className="pointer-events-auto mt-2 block rounded-full bg-white/15 px-3 py-1 text-[12.5px] font-medium hover:bg-white/25">
            Got it
          </button>
        </div>
      )}
    </div>
  );
}
