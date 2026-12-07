"use client";

// /admin updates itself (owner, 1 Dec 2026: "like a live dashboard", no Refresh button) and shows red
// dots for what needs a look: payments waiting for approval and feedback that came in since the Feedback
// tab was last opened. Client-only helpers, shared by the dashboard and the payments page.
import { useCallback, useEffect, useRef, useState } from "react";
import type { AdminAlerts } from "@/lib/admin-shared";

export const LIVE_EVERY_MS = 60_000;
const MAX_WAIT_MS = 5 * 60_000;

/** Calls `run` every `every` ms while the page is in view, and when the owner comes back to the tab (a
 *  hidden tab doesn't poll). Never two at once: the next wait starts only when the last run has finished,
 *  and a failed or slow run doubles the wait (up to 5 minutes), so a struggling database is never piled
 *  on (1 Dec 2026: overlapping 30-second updates filled the database's connections). */
export function useLive(run: () => unknown, every = LIVE_EVERY_MS) {
  const ref = useRef(run);
  useEffect(() => {
    ref.current = run;
  });
  useEffect(() => {
    let wait = every;
    let busy = false;
    let last = Date.now();
    let timer: ReturnType<typeof setTimeout> | undefined;
    let stopped = false;
    const schedule = () => {
      clearTimeout(timer);
      if (!stopped) timer = setTimeout(tick, wait);
    };
    async function tick() {
      if (busy || stopped) return;
      if (document.visibilityState !== "visible") return schedule();
      busy = true;
      last = Date.now();
      const started = Date.now();
      try {
        await ref.current();
        wait = Date.now() - started > 10_000 ? Math.min(wait * 2, MAX_WAIT_MS) : every;
      } catch {
        wait = Math.min(wait * 2, MAX_WAIT_MS);
      } finally {
        busy = false;
        schedule();
      }
    }
    schedule();
    // Back on the tab after a while: catch up now rather than at the next tick.
    const back = () => {
      if (document.visibilityState === "visible" && !busy && Date.now() - last > every) void tick();
    };
    document.addEventListener("visibilitychange", back);
    window.addEventListener("focus", back);
    return () => {
      stopped = true;
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", back);
      window.removeEventListener("focus", back);
    };
  }, [every]);
}

const SEEN_KEY = "ays-admin-feedback-seen";

function readSeen(): string | null {
  try {
    return localStorage.getItem(SEEN_KEY);
  } catch {
    return null;
  }
}

function writeSeen(iso: string) {
  try {
    localStorage.setItem(SEEN_KEY, iso);
  } catch {
    // Private mode: the dot simply stays until the next visit.
  }
}

export interface AlertState {
  pendingPayments: number;
  pendingShares: number;
  /** Feedback newer than the last time the Feedback tab was opened on this device. */
  newFeedback: { general: number; recommend: number; thumbsDown: number; total: number };
  /** Feedback after this time is marked "New" in the lists (set when the Feedback tab clears the dot). */
  newSince: string | null;
  markFeedbackSeen(): void;
}

/** The red dots: polled with the dashboard, and the browser tab's title shows the count, e.g. "(2) Admin". */
export function useAdminAlerts(title: string): AlertState {
  const [alerts, setAlerts] = useState<AdminAlerts | null>(null);
  // First visit on this device: what's already there counts as seen.
  const [seen, setSeen] = useState<string | null>(() => {
    if (typeof window === "undefined") return null;
    const s = readSeen() ?? new Date().toISOString();
    writeSeen(s);
    return s;
  });
  const [newSince, setNewSince] = useState<string | null>(null);

  const load = useCallback(
    () =>
      fetch("/api/admin/alerts", { cache: "no-store", signal: AbortSignal.timeout(20_000) })
        .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
        .then((a: AdminAlerts) => setAlerts(a)),
    [],
  );
  useEffect(() => {
    load().catch(() => {});
  }, [load]);
  useLive(load);

  // Compared as times, not text: the database writes "+00:00", the browser "Z".
  const seenMs = seen ? Date.parse(seen) : null;
  const after = (xs: string[] | undefined) => (seenMs != null ? (xs ?? []).filter((t) => Date.parse(t) > seenMs).length : 0);
  const general = after(alerts?.feedback.general);
  const recommend = after(alerts?.feedback.recommend);
  const thumbsDown = after(alerts?.feedback.thumbsDown);
  const total = general + recommend + thumbsDown;
  const pendingPayments = alerts?.pendingPayments ?? 0;
  const pendingShares = alerts?.pendingShares ?? 0;

  useEffect(() => {
    const count = pendingPayments + pendingShares + total;
    document.title = count ? `(${count}) ${title}` : title;
  }, [pendingPayments, pendingShares, total, title]);

  const markFeedbackSeen = useCallback(() => {
    // The newest feedback time, not the device clock: a clock running fast would hide the next one.
    const all = [...(alerts?.feedback.general ?? []), ...(alerts?.feedback.recommend ?? []), ...(alerts?.feedback.thumbsDown ?? [])];
    const newest = all.length ? Math.max(...all.map((t) => Date.parse(t))) : null;
    if (newest == null || (seenMs != null && newest <= seenMs)) return;
    // Remember where the owner was up to, so this visit can still mark those items "New".
    setNewSince((x) => x ?? seen);
    const s = new Date(newest).toISOString();
    writeSeen(s);
    setSeen(s);
  }, [alerts, seen, seenMs]);

  return { pendingPayments, pendingShares, newFeedback: { general, recommend, thumbsDown, total }, newSince, markFeedbackSeen };
}

/** The small red dot (with a count) beside a button or tab. */
export function dotLabel(n: number): string {
  return n > 9 ? "9+" : String(n);
}
