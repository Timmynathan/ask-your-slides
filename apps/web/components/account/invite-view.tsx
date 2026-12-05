"use client";

import { Check, Copy, Share2 } from "lucide-react";
import { useEffect, useState } from "react";
import type { InviteStats } from "@/lib/invites";
import type { Gift as GiftLink } from "@/lib/plans/gifts";
import { GIFT_BODY, GIFT_BUTTON, GiftBanner, GiftStrip } from "@/components/plans/gift-banner";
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

// The gift link (owner, 5 Dec 2026, after Spotify's "Give Premium to a friend" email): a gradient banner,
// a dark body with a bold centred headline, the student's one special link (copy or send on WhatsApp),
// the friends who claimed it, and a thin gradient strip at the bottom.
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
    <section className="mt-6 overflow-hidden rounded-[24px] shadow-[0_14px_40px_-16px_rgba(11,13,31,0.5)]" aria-labelledby="gift-title">
      <GiftBanner height={120} />
      <div className={`${GIFT_BODY} px-6 pb-8 pt-7 text-center sm:px-10`}>
        <h2 id="gift-title" className="text-[30px] font-extrabold leading-[1.1] tracking-tight sm:text-[36px]">
          Your special link is ready.
        </h2>
        <p className="mx-auto mt-3 max-w-md text-[15.5px] leading-relaxed text-white/80">
          Share it with friends who haven&apos;t tried Finals before, and they get Finals free until {until}.
        </p>
        {left > 0 && (
          <div className="mx-auto mt-7 max-w-md">
            <div className="flex min-w-0 items-center gap-2 rounded-full bg-white/10 py-1.5 pl-5 pr-1.5 ring-1 ring-white/15">
              <span className="min-w-0 flex-1 truncate text-left font-mono text-[14.5px] text-white/90" title={gift.link}>
                {gift.link.replace(/^https:\/\//, "")}
              </span>
              <button type="button" onClick={copy} aria-label="Copy your special link" className="grid h-9 w-9 shrink-0 place-items-center rounded-full text-white transition hover:bg-white/10 active:scale-90">
                {copied ? <Check size={18} strokeWidth={1.6} aria-hidden /> : <Copy size={18} strokeWidth={1.6} aria-hidden />}
              </button>
            </div>
            <a href={`https://wa.me/?text=${encodeURIComponent(gift.message)}`} target="_blank" rel="noopener noreferrer" className={`${GIFT_BUTTON} mt-3`}>
              Send on WhatsApp
            </a>
          </div>
        )}
        {gift.friends.length > 0 && (
          <ul className="mx-auto mt-4 max-w-md space-y-2">
            {gift.friends.map((name, i) => (
              <li key={i} className="flex items-center justify-center gap-2.5 rounded-full bg-white/[0.06] px-4 py-2.5 text-[14.5px]">
                <Check size={17} strokeWidth={1.8} className="shrink-0 text-[#a9a4ff]" aria-hidden />
                <span>
                  <span className="font-semibold">{name}</span> is on Finals
                </span>
              </li>
            ))}
          </ul>
        )}
        <p className="mx-auto mt-5 max-w-md text-[12.5px] text-white/55" aria-live="polite">
          {copied ? "Copied." : left === 0 ? "Both friends are on Finals. Thank you for sharing." : `Works for ${left} ${left === gift.max ? "" : "more "}${left === 1 ? "friend" : "friends"}: the first to open it and sign in get Finals.`}
        </p>
      </div>
      <GiftStrip />
    </section>
  );
}
