"use client";

import { Check, Copy, Share2 } from "lucide-react";
import { useEffect, useState } from "react";
import type { InviteStats } from "@/lib/invites";
import type { Gift as GiftLink } from "@/lib/plans/gifts";
import { GIFT_BODY, GIFT_BUTTON, GiftBanner, GiftStrip } from "@/components/plans/gift-banner";
import { PageFrame } from "./page-frame";

// Invite friends (owner, 1 Dec 2026; restyled 5 Dec 2026 to match the gift pop-up: gradient banner,
// dark body, lavender buttons). Students who paid see their gift link first, then their invite link and
// counts; everyone else sees the invite card with the banner on top.
export function InviteView({ stats, gift = null, until = "" }: { stats: InviteStats | null; gift?: GiftLink | null; until?: string }) {
  // Whether the phone has a Share sheet: read after the first paint, so server and browser render the same.
  const [canShare, setCanShare] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => setCanShare("share" in navigator), 0);
    return () => clearTimeout(t);
  }, []);
  return (
    <PageFrame title="Invite friends">
      {gift && <GiftPanel gift={gift} until={until} />}
      {stats ? (
        <InviteCard stats={stats} canShare={canShare} banner={!gift} />
      ) : (
        !gift && <p className="mt-6 rounded-[22px] bg-card p-6 text-muted ring-1 ring-line">Invite links are being set up. Check back soon.</p>
      )}
    </PageFrame>
  );
}

// The student's plain invite link and counts, in the gift pop-up's style. With `banner` (students without a
// gift link) it opens with the gradient banner; under the gift panel it's a quieter dark card.
function InviteCard({ stats, canShare, banner }: { stats: InviteStats; canShare: boolean; banner: boolean }) {
  const [copied, setCopied] = useState(false);
  async function copy() {
    try {
      await navigator.clipboard.writeText(stats.link);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Older browsers: the link is on screen to copy by hand.
    }
  }
  async function share() {
    try {
      await navigator.share({ title: "AskYourSlides", text: stats.message });
    } catch {
      // Cancelled, or not supported: nothing to do.
    }
  }
  return (
    <section className="mt-6 overflow-hidden rounded-[24px] shadow-[0_14px_40px_-16px_rgba(11,13,31,0.5)]" aria-labelledby="invite-title">
      {banner && <GiftBanner height={120} />}
      <div className={`${GIFT_BODY} px-6 pb-8 pt-7 text-center sm:px-10`}>
        {banner ? (
          <h2 id="invite-title" className="text-[30px] font-extrabold leading-[1.1] tracking-tight sm:text-[36px]">
            Invite your coursemates.
          </h2>
        ) : (
          <h2 id="invite-title" className="text-[12.5px] font-semibold uppercase tracking-[0.12em] text-[#a9a4ff]">
            Your invite link
          </h2>
        )}
        <p className={`mx-auto max-w-md leading-relaxed text-white/80 ${banner ? "mt-3 text-[15.5px]" : "mt-2 text-[14.5px]"}`}>
          Share your link with coursemates. When they sign up through it, they show up here.
        </p>
        <div className="mx-auto mt-6 max-w-md">
          <div className="flex min-w-0 items-center gap-2 rounded-full bg-white/10 py-1.5 pl-5 pr-1.5 ring-1 ring-white/15">
            <span className="min-w-0 flex-1 truncate text-left font-mono text-[14.5px] text-white/90" title={stats.link}>
              {stats.link.replace(/^https:\/\//, "")}
            </span>
            <button type="button" onClick={copy} aria-label="Copy your link" className="grid h-9 w-9 shrink-0 place-items-center rounded-full text-white transition hover:bg-white/10 active:scale-90">
              {copied ? <Check size={18} strokeWidth={1.6} aria-hidden /> : <Copy size={18} strokeWidth={1.6} aria-hidden />}
            </button>
          </div>
          <p className="mt-2 h-5 text-[12.5px] text-white/55" aria-live="polite">
            {copied ? "Copied." : `Your code: ${stats.code}`}
          </p>
          <div className="mt-1 flex gap-2">
            <a
              href={`https://wa.me/?text=${encodeURIComponent(stats.message)}`}
              target="_blank"
              rel="noopener noreferrer"
              className={banner ? `${GIFT_BUTTON} flex-1` : "flex h-12 flex-1 items-center justify-center rounded-full text-[14.5px] font-bold uppercase tracking-[0.06em] text-[#a9a4ff] ring-1 ring-[#a9a4ff]/60 transition hover:bg-[#a9a4ff]/10 active:scale-[0.98]"}
            >
              Send on WhatsApp
            </a>
            {canShare && (
              <button type="button" onClick={share} aria-label="Share your link" className="grid h-12 w-12 shrink-0 place-items-center rounded-full text-white ring-1 ring-white/25 transition hover:bg-white/10 active:scale-95">
                <Share2 size={18} strokeWidth={1.6} aria-hidden />
              </button>
            )}
          </div>
        </div>
        {/* Friends who joined (owner, 5 Dec 2026: the "on Finals" count was dropped). Students with a gift
            link see their 0/2 on the gift card instead. */}
        {banner && (
          <>
            <div className="mx-auto mt-7 max-w-md rounded-2xl bg-white/[0.06] px-4 py-4">
              <p className="text-[30px] font-extrabold tabular-nums leading-none">{stats.joined}</p>
              <p className="mt-1.5 text-[13px] text-white/65">{stats.joined === 1 ? "Friend joined" : "Friends joined"}</p>
            </div>
            <p className="mx-auto mt-4 max-w-md text-[12.5px] text-white/50">A friend counts once they sign up through your link and finish setting up.</p>
          </>
        )}
      </div>
      <GiftStrip />
    </section>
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
        {/* Friends joined, out of the link's 2 places (owner, 5 Dec 2026). */}
        <div className="mx-auto mt-6 max-w-md rounded-2xl bg-white/[0.06] px-5 py-4">
          <div className="flex items-baseline justify-between">
            <span className="text-[13px] text-white/65">Friends joined</span>
            <span className="text-[22px] font-extrabold tabular-nums">
              {gift.friends.length}/{gift.max}
            </span>
          </div>
          <div className="mt-3 flex gap-1.5" aria-hidden>
            {Array.from({ length: gift.max }, (_, i) => (
              <span key={i} className={`h-1.5 flex-1 rounded-full ${i < gift.friends.length ? "bg-[#a9a4ff]" : "bg-white/15"}`} />
            ))}
          </div>
          {gift.friends.length > 0 && (
            <ul className="mt-3 flex flex-wrap justify-center gap-2">
              {gift.friends.map((name, i) => (
                <li key={i} className="inline-flex items-center gap-1.5 rounded-full bg-white/[0.08] px-3 py-1 text-[13.5px]">
                  <Check size={15} strokeWidth={1.9} className="text-[#a9a4ff]" aria-hidden />
                  <span className="font-semibold">{name}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
        <p className="mx-auto mt-5 max-w-md text-[12.5px] text-white/55" aria-live="polite">
          {copied ? "Copied." : left === 0 ? "Both places are used. Thank you for sharing." : left === 1 ? "The first friend to open it and sign in gets Finals." : `The first ${left} friends to open it and sign in get Finals.`}
        </p>
      </div>
      <GiftStrip />
    </section>
  );
}
