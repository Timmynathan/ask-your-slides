"use client";

import { Check, Copy, Gift, Share2 } from "lucide-react";
import { useEffect, useState } from "react";
import type { InviteStats } from "@/lib/invites";
import type { Gift as GiftLink } from "@/lib/plans/gifts";
import { PageFrame } from "./page-frame";

// Invite friends (owner, 1 Dec 2026): the link, Copy / WhatsApp / Share, and two counts. No reward is
// promised yet; the owner will decide one.
export function InviteView({ stats, gift = null, until = "" }: { stats: InviteStats | null; gift?: GiftLink | null; until?: string }) {
  const [copied, setCopied] = useState(false);
  // Whether the phone has a Share sheet: read after the first paint, so server and browser render the same.
  const [canShare, setCanShare] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => setCanShare("share" in navigator), 0);
    return () => clearTimeout(t);
  }, []);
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
  const btn = "inline-flex h-11 items-center justify-center gap-2 rounded-full px-5 text-[14.5px] font-medium transition active:scale-[0.98]";
  return (
    <PageFrame title="Invite friends">
      {gift && <GiftPanel gift={gift} until={until} />}
      <p className={`${gift ? "mt-8" : "mt-2"} text-[15px] text-muted`}>Share your link with coursemates. When they sign up through it, they show up here.</p>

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

// The gift link (owner, 5 Dec 2026, after Spotify's "Give Premium to a friend"): a bold navy panel with
// the student's one special link (copy or send on WhatsApp) and the friends who claimed it.
function GiftPanel({ gift, until }: { gift: GiftLink; until: string }) {
  const [copied, setCopied] = useState(false);
  const left = Math.max(0, gift.max - gift.friends.length);
  async function copy() {
    try {
      await navigator.clipboard.writeText(gift.link);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // The link is on screen to copy by hand.
    }
  }
  return (
    <section className="mt-6 rounded-[22px] bg-brand p-6 text-brand-ink sm:p-8" aria-labelledby="gift-title">
      <p className="flex items-center gap-2 text-[12.5px] font-semibold uppercase tracking-wide opacity-75">
        <Gift size={16} absoluteStrokeWidth strokeWidth={1.6} aria-hidden />
        Give Finals
      </p>
      <h2 id="gift-title" className="mt-3 font-heading text-[28px] leading-[1.15] sm:text-[34px]">
        Your special link is ready.
      </h2>
      <p className="mt-2 max-w-prose text-[15px] leading-relaxed opacity-85">
        Share it with friends who haven&apos;t tried Finals before, and they get Finals free until {until}.
      </p>
      {left > 0 ? (
        <div className="mt-6 rounded-2xl bg-white/10 p-3">
          <div className="flex min-w-0 items-center gap-2 pl-2">
            <span className="min-w-0 truncate font-mono text-[14.5px]" title={gift.link}>
              {gift.link.replace(/^https:\/\//, "")}
            </span>
            <button type="button" onClick={copy} aria-label="Copy your special link" className="grid h-9 w-9 shrink-0 place-items-center rounded-lg transition hover:bg-white/10 active:scale-90">
              {copied ? <Check size={18} strokeWidth={1.6} aria-hidden /> : <Copy size={18} strokeWidth={1.6} aria-hidden />}
            </button>
          </div>
          <a
            href={`https://wa.me/?text=${encodeURIComponent(gift.message)}`}
            target="_blank"
            rel="noopener noreferrer"
            className="mt-2 flex h-11 items-center justify-center rounded-full bg-aqua px-5 text-[15px] font-semibold text-brand ring-1 ring-aqua-ring transition hover:bg-aqua-hover active:scale-[0.98]"
          >
            Send on WhatsApp
          </a>
        </div>
      ) : null}
      {gift.friends.length > 0 && (
        <ul className="mt-3 space-y-2">
          {gift.friends.map((name, i) => (
            <li key={i} className="flex items-center gap-3 rounded-2xl bg-white/10 px-4 py-3">
              <Check size={18} strokeWidth={1.8} className="shrink-0" aria-hidden />
              <span className="text-[14.5px]">
                <span className="font-medium">{name}</span> is on Finals
              </span>
            </li>
          ))}
        </ul>
      )}
      <p className="mt-4 text-[12.5px] opacity-65" aria-live="polite">
        {copied ? "Copied." : left === 0 ? "Both friends are on Finals. Thank you for sharing." : `Works for ${left} ${left === gift.max ? "" : "more "}${left === 1 ? "friend" : "friends"}: the first to open it and sign in get Finals.`}
      </p>
    </section>
  );
}
