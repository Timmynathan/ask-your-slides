"use client";

import { Check, Copy, Gift, Share2 } from "lucide-react";
import { useEffect, useState } from "react";
import type { InviteStats } from "@/lib/invites";
import type { Pass } from "@/lib/plans/gifts";
import { PageFrame } from "./page-frame";

// Invite friends (owner, 1 Dec 2026): the link, Copy / WhatsApp / Share, and two counts. No reward is
// promised yet; the owner will decide one.
export function InviteView({ stats, passes = [], until = "" }: { stats: InviteStats | null; passes?: Pass[]; until?: string }) {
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
      {passes.length > 0 && <GiftPasses passes={passes} until={until} />}
      <p className={`${passes.length > 0 ? "mt-8" : "mt-2"} text-[15px] text-muted`}>Share your link with coursemates. When they sign up through it, they show up here.</p>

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

// Gift passes (owner, 5 Dec 2026, after Spotify's "Give Premium to a friend"): a bold navy panel with one
// row per pass: its own link to copy or send on WhatsApp, or who claimed it.
function GiftPasses({ passes, until }: { passes: Pass[]; until: string }) {
  const left = passes.filter((p) => !p.claimedBy).length;
  return (
    <section className="mt-6 rounded-[22px] bg-brand p-6 text-brand-ink sm:p-8" aria-labelledby="gift-title">
      <p className="flex items-center gap-2 text-[12.5px] font-semibold uppercase tracking-wide opacity-75">
        <Gift size={16} absoluteStrokeWidth strokeWidth={1.6} aria-hidden />
        {left > 0 ? `${left} of ${passes.length} passes left` : "All passes given"}
      </p>
      <h2 id="gift-title" className="mt-3 font-heading text-[28px] leading-[1.15] sm:text-[34px]">
        Give Finals to a friend, free.
      </h2>
      <p className="mt-2 max-w-prose text-[15px] leading-relaxed opacity-85">
        Send a pass to a coursemate who can&apos;t pay right now. They get Finals until {until}: more questions every day, quiz mode and past questions with worked answers.
      </p>
      <ul className="mt-6 space-y-3">
        {passes.map((p) => (
          <PassRow key={p.code} pass={p} />
        ))}
      </ul>
      <p className="mt-4 text-[12.5px] opacity-65">
        Each pass works once, for a PAU student who isn&apos;t on Finals yet. Send each link to one friend: whoever opens it first and signs in gets it.
      </p>
    </section>
  );
}

function PassRow({ pass }: { pass: Pass }) {
  const [copied, setCopied] = useState(false);
  if (pass.claimedBy) {
    return (
      <li className="flex items-center gap-3 rounded-2xl bg-white/10 px-4 py-3.5">
        <Check size={18} strokeWidth={1.8} className="shrink-0" aria-hidden />
        <span className="text-[14.5px]">
          Pass {pass.slot}: <span className="font-medium">{pass.claimedBy}</span> is on Finals
        </span>
      </li>
    );
  }
  async function copy() {
    try {
      await navigator.clipboard.writeText(pass.link);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // The link is on screen to copy by hand.
    }
  }
  return (
    <li className="rounded-2xl bg-white/10 p-3 sm:flex sm:items-center sm:gap-3">
      <div className="flex min-w-0 flex-1 items-center gap-2 px-1">
        <span className="shrink-0 text-[13px] opacity-70">Pass {pass.slot}</span>
        <span className="min-w-0 truncate font-mono text-[14px]" title={pass.link}>
          {pass.link.replace(/^https:\/\//, "")}
        </span>
        <button type="button" onClick={copy} aria-label={`Copy pass ${pass.slot} link`} className="grid h-9 w-9 shrink-0 place-items-center rounded-lg transition hover:bg-white/10 active:scale-90">
          {copied ? <Check size={18} strokeWidth={1.6} aria-hidden /> : <Copy size={18} strokeWidth={1.6} aria-hidden />}
        </button>
      </div>
      <a
        href={`https://wa.me/?text=${encodeURIComponent(pass.message)}`}
        target="_blank"
        rel="noopener noreferrer"
        className="mt-2 flex h-10 items-center justify-center rounded-full bg-aqua px-5 text-[14.5px] font-semibold text-brand ring-1 ring-aqua-ring transition hover:bg-aqua-hover active:scale-[0.98] sm:mt-0"
      >
        Send on WhatsApp
      </a>
    </li>
  );
}
