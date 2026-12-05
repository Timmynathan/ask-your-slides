"use client";

// "Your special link is ready" as a pop-up (owner, 5 Dec 2026: "rather a pop-up than taking real estate
// on the dashboard"). Shown once per device for each link, a moment after the dashboard opens, only to
// students who paid and still have friends left on their link; never on the same visit as the "You're on
// Finals" pop-up: if that one hasn't been seen on this device yet, it shows first and this waits for the
// next visit. The link stays on /invite afterwards.
import { Check, Copy, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { GIFT_BODY, GIFT_BUTTON, GiftBanner, GiftStrip } from "./gift-banner";

const key = (code: string) => `ays:gift-popup:${code}`;

/** The pop-up's words: the gift link by default; Invite 5, get Finals for Free students (owner, 5 Dec 2026). */
export interface PopupText {
  title: string;
  body: string;
  foot: string;
}
const DELAY_MS = 1200;

export function GiftPopup({
  code,
  link,
  message,
  left,
  total,
  until,
  welcomeId = null,
  text = null,
}: {
  code: string;
  link: string;
  message: string;
  left: number;
  total: number;
  until: string;
  /** The "You're on Finals" pop-up's id while it can still show (state.welcome). */
  welcomeId?: string | null;
  /** Other words (Invite 5, get Finals); the gift link's own when left out. */
  text?: PopupText | null;
}) {
  const [open, setOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const dialog = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let seen = false;
    let welcomePending = false;
    try {
      seen = localStorage.getItem(key(code)) !== null;
      // Same key as components/plans/finals-welcome.tsx: set once the student closes that pop-up.
      welcomePending = !!welcomeId && localStorage.getItem(`ays:finals-welcome:${welcomeId}`) === null;
    } catch {}
    if (seen || welcomePending || left <= 0) return;
    const t = setTimeout(() => setOpen(true), DELAY_MS);
    return () => clearTimeout(t);
  }, [code, left, welcomeId]);

  useEffect(() => {
    if (!open) return;
    dialog.current?.focus({ preventScroll: true });
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && close();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  function close() {
    try {
      localStorage.setItem(key(code), new Date().toISOString());
    } catch {}
    setOpen(false);
  }

  async function copy() {
    try {
      await navigator.clipboard.writeText(link);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // The link is on screen to copy by hand.
    }
  }

  if (!open) return null;
  return createPortal(
    <div className="welcome-backdrop fixed inset-0 z-50 flex items-end justify-center bg-black/55 sm:items-center sm:px-4" onClick={close}>
      <div
        ref={dialog}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-labelledby="gift-popup-title"
        onClick={(e) => e.stopPropagation()}
        className="welcome-card relative max-h-[92dvh] w-full max-w-md overflow-y-auto rounded-t-[28px] shadow-2xl outline-none sm:rounded-[28px]"
      >
        <div className="relative">
          <GiftBanner height={124} />
          <button type="button" onClick={close} aria-label="Close" className="absolute right-3 top-3 grid h-9 w-9 place-items-center rounded-full bg-[#0b0b1f]/15 text-[#0b0b1f] transition hover:bg-[#0b0b1f]/25">
            <X size={18} strokeWidth={1.8} aria-hidden />
          </button>
        </div>
        <div className={`${GIFT_BODY} px-7 pb-7 pt-7 text-center`}>
          <h2 id="gift-popup-title" className="text-[30px] font-extrabold leading-[1.1] tracking-tight">
            {text?.title ?? "Your special link is ready."}
          </h2>
          <p className="mx-auto mt-3 max-w-sm text-[15.5px] leading-relaxed text-white/80">
            {text?.body ?? `Share it with friends who haven't tried Finals before, and they get Finals free until ${until}.`}
          </p>
          <div className="mt-6 flex min-w-0 items-center gap-2 rounded-full bg-white/10 py-1.5 pl-5 pr-1.5 ring-1 ring-white/15">
            <span className="min-w-0 flex-1 truncate text-left font-mono text-[14.5px] text-white/90" title={link}>
              {link.replace(/^https:\/\//, "")}
            </span>
            <button type="button" onClick={copy} aria-label="Copy your special link" className="grid h-9 w-9 shrink-0 place-items-center rounded-full text-white transition hover:bg-white/10 active:scale-90">
              {copied ? <Check size={18} strokeWidth={1.6} aria-hidden /> : <Copy size={18} strokeWidth={1.6} aria-hidden />}
            </button>
          </div>
          <a href={`https://wa.me/?text=${encodeURIComponent(message)}`} target="_blank" rel="noopener noreferrer" onClick={close} className={`${GIFT_BUTTON} mt-3`}>
            Send on WhatsApp
          </a>
          <button type="button" onClick={close} className="mt-3 h-10 w-full rounded-full text-[14.5px] text-white/70 transition hover:text-white">
            Maybe later
          </button>
          <p className="mt-2 text-[12px] text-white/50" aria-live="polite">
            {copied ? "Copied." : (text?.foot ?? `${left === total ? `Works for ${total} friends.` : `Works for ${left} more ${left === 1 ? "friend" : "friends"}.`} It's always under Invite friends.`)}
          </p>
        </div>
        <GiftStrip />
      </div>
    </div>,
    document.body,
  );
}
