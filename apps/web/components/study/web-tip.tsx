"use client";

// "New: Search the web" (owner, 2 Dec 2026): one spotlight on the chat box's globe switch, in the course tour's
// style (laptop-tour.tsx: the page dims, the button is lit, a white card beside it). Shown once per account in
// this browser, after the course tour, to students who didn't see it there: on laptops it is the tour's "web"
// step (laptop-tour.tsx), so this pop-up is for phones (after their tour) and for students who took the tour
// before the switch existed. "Try it" turns the switch on; "Got it" just closes.
import { useCallback, useEffect, useState } from "react";
import { X } from "lucide-react";

const KEY = "ays-web-tip-seen";
const keyFor = (account: string) => `${KEY}:${account.toLowerCase()}`;
const TOUR_DONE = (account: string) => [`ays-laptop-tour-seen:${account.toLowerCase()}`, `ays-study-tour-seen:${account.toLowerCase()}`];

/** The course tour's "web" step shows the same words (laptop-tour.tsx): no pop-up after it. */
export function markWebTipSeen(account: string) {
  try {
    localStorage.setItem(keyFor(account), "1");
  } catch {}
}

export const WEB_TIP = {
  title: "New: Search the web",
  body: "Want more than your slides? Tap this before a question to get an answer that explains the topic from the internet, like ChatGPT would.",
};

function target(): HTMLElement | null {
  const shown = [...document.querySelectorAll<HTMLElement>("[data-web-tip]")].filter((el) => {
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0;
  });
  return shown[0] ?? null;
}

/** `enabled`: no other tour is on screen. */
export function useWebTip(account: string, enabled: boolean) {
  const [show, setShow] = useState(false);
  useEffect(() => {
    if (!enabled) return;
    const t = setTimeout(() => {
      try {
        if (localStorage.getItem(keyFor(account))) return;
        // After the course tour: on a laptop its walk, on a phone its ☰ / Sources steps.
        const laptop = window.matchMedia("(min-width: 48rem)").matches;
        if (!localStorage.getItem(TOUR_DONE(account)[laptop ? 0 : 1])) return;
      } catch {
        return; // storage blocked: no tip rather than one on every visit
      }
      if (target()) setShow(true);
    }, 1200);
    return () => clearTimeout(t);
  }, [account, enabled]);
  const close = useCallback(() => {
    try {
      localStorage.setItem(keyFor(account), "1");
    } catch {}
    setShow(false);
  }, [account]);
  return { show, close };
}

export function WebTip({ show, onClose }: { show: boolean; onClose(): void }) {
  const [rect, setRect] = useState<DOMRect | null>(null);
  useEffect(() => {
    if (!show) return;
    let frame = 0;
    const measure = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => setRect(target()?.getBoundingClientRect() ?? null));
    };
    measure();
    window.addEventListener("resize", measure);
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("resize", measure);
      window.removeEventListener("keydown", onKey);
    };
  }, [show, onClose]);

  if (!show || !rect) return null;
  const button = target();
  const on = button?.getAttribute("aria-pressed") === "true";
  const pad = 6;
  const hole = { top: rect.top - pad, left: rect.left - pad, width: rect.width + pad * 2, height: rect.height + pad * 2 };
  const vw = window.innerWidth;
  const W = Math.min(360, vw - 32);
  // Beside the switch when there's room (laptops), else above it (phones).
  const vh = window.innerHeight;
  // Anchored by its bottom edge, so it never runs off the screen: beside the switch, level with its bottom
  // (laptops), else just above it (phones).
  const pos =
    hole.left + hole.width + 20 + W < vw
      ? { left: hole.left + hole.width + 20, bottom: Math.max(16, vh - hole.top - hole.height) }
      : { left: Math.min(Math.max(16, hole.left + hole.width / 2 - W / 2), vw - W - 16), bottom: vh - hole.top + 18 };

  return (
    <>
      <div aria-hidden className="fixed inset-0 z-[70]" />
      <div
        aria-hidden
        className="pointer-events-none fixed z-[70] rounded-full shadow-[0_0_0_200vmax_rgb(0_0_0/0.45)] transition-all duration-300 ease-out"
        style={{ top: hole.top, left: hole.left, width: hole.width, height: hole.height }}
      >
        <span className="absolute -inset-[5px] rounded-full border-[5px] border-white/75 shadow-[0_0_0_10px_rgb(255_255_255/0.12)]" />
        <span className="tour-ring absolute inset-0 rounded-full" />
      </div>
      <div role="dialog" aria-label={WEB_TIP.title} className="pop-in fixed z-[71] rounded-[28px] bg-card p-6 text-ink shadow-2xl" style={{ ...pos, width: W }}>
        <div className="flex items-start justify-between gap-3">
          <p className="pt-0.5 text-[19px] font-semibold leading-snug">{WEB_TIP.title}</p>
          <button type="button" onClick={onClose} aria-label="Close" title="Close" className="-mr-2 -mt-1 grid h-9 w-9 shrink-0 place-items-center rounded-full text-ink/70 transition hover:bg-sunken hover:text-ink">
            <X size={20} absoluteStrokeWidth strokeWidth={1.5} aria-hidden />
          </button>
        </div>
        <p className="mt-3 text-[15.5px] leading-relaxed text-ink/80">{WEB_TIP.body}</p>
        <div className="mt-6 flex items-center justify-end gap-2">
          {on ? (
            <button type="button" onClick={onClose} autoFocus className="rounded-full bg-brand px-5 py-2.5 text-[15px] font-medium text-brand-ink outline-none transition hover:opacity-90 active:scale-95">
              Got it
            </button>
          ) : (
            <>
              <button type="button" onClick={onClose} className="rounded-full px-4 py-2.5 text-[15px] text-ink/80 transition hover:bg-sunken">
                Not now
              </button>
              <button
                type="button"
                onClick={() => {
                  button?.click();
                  onClose();
                }}
                autoFocus
                className="rounded-full bg-brand px-5 py-2.5 text-[15px] font-medium text-brand-ink outline-none transition hover:opacity-90 active:scale-95"
              >
                Try it
              </button>
            </>
          )}
        </div>
      </div>
    </>
  );
}
