"use client";

import { Check, Copy, Share2 } from "lucide-react";
import { useState } from "react";
import type { InviteStats } from "@/lib/invites";
import { PageFrame } from "./page-frame";

// Invite friends (owner, 1 Dec 2026): the link, Copy / WhatsApp / Share, and two counts. No reward is
// promised yet; the owner will decide one.
export function InviteView({ stats }: { stats: InviteStats | null }) {
  const [copied, setCopied] = useState(false);
  const card = "mt-4 rounded-[22px] bg-card p-6 ring-1 ring-line";
  if (!stats) {
    return (
      <PageFrame title="Invite friends">
        <p className={`${card} mt-6 text-muted`}>Invite links are being set up. Check back soon.</p>
      </PageFrame>
    );
  }
  async function copy() {
    try {
      await navigator.clipboard.writeText(stats!.link);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Older browsers: the link is on screen to copy by hand.
    }
  }
  async function share() {
    try {
      await navigator.share({ title: "AskYourSlides", text: stats!.message });
    } catch {
      // Cancelled, or not supported: nothing to do.
    }
  }
  const canShare = typeof navigator !== "undefined" && "share" in navigator;
  const btn = "inline-flex h-11 items-center justify-center gap-2 rounded-full px-5 text-[14.5px] font-medium transition active:scale-[0.98]";
  return (
    <PageFrame title="Invite friends">
      <p className="mt-2 text-[15px] text-muted">Share your link with coursemates. When they sign up through it, they show up here.</p>

      <section className={`${card} mt-6`}>
        <h2 className="text-[13px] font-medium uppercase tracking-wide text-muted">Your link</h2>
        <div className="mt-3 flex items-center gap-2 rounded-xl bg-sunken px-4 py-3">
          <span className="min-w-0 flex-1 truncate font-mono text-[14.5px] text-ink" title={stats.link}>
            {stats.link.replace(/^https:\/\//, "")}
          </span>
          <button type="button" onClick={copy} aria-label="Copy your link" className="grid h-9 w-9 shrink-0 place-items-center rounded-lg text-ink transition hover:bg-card active:scale-90">
            {copied ? <Check size={18} strokeWidth={1.6} aria-hidden /> : <Copy size={18} strokeWidth={1.6} aria-hidden />}
          </button>
        </div>
        <p className="mt-2 h-5 text-[13px] text-muted" aria-live="polite">
          {copied ? "Copied." : `Your code: ${stats.code}`}
        </p>
        <div className="mt-3 flex flex-wrap gap-2">
          <a
            href={`https://wa.me/?text=${encodeURIComponent(stats.message)}`}
            target="_blank"
            rel="noopener noreferrer"
            className={`${btn} bg-brand text-brand-ink hover:bg-navy-hover`}
          >
            Send on WhatsApp
          </a>
          {canShare && (
            <button type="button" onClick={share} className={`${btn} text-ink ring-1 ring-line-strong hover:bg-sunken`}>
              <Share2 size={17} strokeWidth={1.6} aria-hidden />
              Share
            </button>
          )}
        </div>
      </section>

      <section className={card}>
        <h2 className="text-[13px] font-medium uppercase tracking-wide text-muted">Your invites</h2>
        <dl className="mt-3 grid grid-cols-2 gap-4">
          <div>
            <dt className="text-[14px] text-muted">Friends who joined</dt>
            <dd className="font-heading text-[32px] tabular-nums text-ink">{stats.joined}</dd>
          </div>
          <div>
            <dt className="text-[14px] text-muted">Friends on Finals</dt>
            <dd className="font-heading text-[32px] tabular-nums text-ink">{stats.paid}</dd>
          </div>
        </dl>
        <p className="mt-3 text-[13px] text-muted">
          A friend counts once they sign up through your link and finish setting up. Friends can also type your code on the payment page.
        </p>
      </section>
    </PageFrame>
  );
}
