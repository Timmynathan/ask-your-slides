"use client";

import { Check, Copy } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import type { Gift as GiftLink } from "@/lib/plans/gifts";
import type { Referral } from "@/lib/plans/referral";
import { GIFT_BODY, GIFT_BUTTON, GiftBanner, GiftStrip } from "@/components/plans/gift-banner";
import { PageFrame } from "./page-frame";

// Invite friends (owner, 1 Dec 2026; 5 Dec 2026: in the gift pop-up's style). Students who paid see their
// gift link (2 friends get Finals free); Free students see "Invite 5, get Finals" with their invite link.
// /invite sends everyone else to the dashboard.
export function InviteView({ gift = null, referral = null, until }: { gift?: GiftLink | null; referral?: Referral | null; until: string }) {
  return (
    <PageFrame title="Invite friends">
      {gift ? <GiftPanel gift={gift} until={until} /> : referral ? <ReferralPanel referral={referral} until={until} /> : null}
    </PageFrame>
  );
}

// Invite 5, get Finals (owner, 5 Dec 2026): the Free student's invite link, a 0/5 tracker of friends who
// joined, and "Claim your Finals" once there are enough.
export function ReferralPanel({ referral, until }: { referral: Referral; until: string }) {
  const router = useRouter();
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ ok: boolean; text: string } | null>(null);
  const joined = referral.friends.length;
  const ready = joined >= referral.goal;
  async function copy() {
    try {
      await navigator.clipboard.writeText(referral.link);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // The link is on screen to copy by hand.
    }
  }
  async function claim() {
    if (busy) return;
    setBusy(true);
    try {
      const res = await fetch("/api/referral/claim", { method: "POST" });
      const json = (await res.json().catch(() => null)) as { message?: string; error?: string } | null;
      setResult({ ok: res.ok, text: json?.message ?? json?.error ?? "Something went wrong. Try again." });
      if (res.ok) router.push("/dashboard");
    } catch {
      setResult({ ok: false, text: "No connection. Try again." });
    }
    setBusy(false);
  }
  return (
    <section className="mt-6 overflow-hidden rounded-[24px] shadow-[0_14px_40px_-16px_rgba(11,13,31,0.5)]" aria-labelledby="referral-title">
      <GiftBanner height={120} />
      <div className={`${GIFT_BODY} px-6 pb-8 pt-7 text-center sm:px-10`}>
        <h2 id="referral-title" className="text-[30px] font-extrabold leading-[1.1] tracking-tight sm:text-[36px]">
          {ready ? "You did it." : "Get Finals free."}
        </h2>
        <p className="mx-auto mt-3 max-w-md text-[15.5px] leading-relaxed text-white/80">
          {ready
            ? `${referral.goal} coursemates joined with your link. Claim your Finals, free until ${until}.`
            : `Invite ${referral.goal} coursemates to AskYourSlides. When ${referral.goal} of them sign up with your link, you get Finals free until ${until}.`}
        </p>
        <div className="mx-auto mt-7 max-w-md">
          {ready ? (
            <button type="button" onClick={claim} disabled={busy} className={`${GIFT_BUTTON} disabled:opacity-60`}>
              {busy ? "Claiming…" : "Claim your Finals"}
            </button>
          ) : (
            <>
              <div className="flex min-w-0 items-center gap-2 rounded-full bg-white/10 py-1.5 pl-5 pr-1.5 ring-1 ring-white/15">
                <span className="min-w-0 flex-1 truncate text-left font-mono text-[14.5px] text-white/90" title={referral.link}>
                  {referral.link.replace(/^https:\/\//, "")}
                </span>
                <button type="button" onClick={copy} aria-label="Copy your invite link" className="grid h-9 w-9 shrink-0 place-items-center rounded-full text-white transition hover:bg-white/10 active:scale-90">
                  {copied ? <Check size={18} strokeWidth={1.6} aria-hidden /> : <Copy size={18} strokeWidth={1.6} aria-hidden />}
                </button>
              </div>
              <a href={`https://wa.me/?text=${encodeURIComponent(referral.message)}`} target="_blank" rel="noopener noreferrer" className={`${GIFT_BUTTON} mt-3`}>
                Send on WhatsApp
              </a>
            </>
          )}
          {result && <p className={`mt-3 text-[14px] ${result.ok ? "text-white" : "text-[#ffb4b4]"}`} aria-live="polite">{result.text}</p>}
        </div>
        <Tracker joined={joined} goal={referral.goal} friends={referral.friends} />
        <p className="mx-auto mt-5 max-w-md text-[12.5px] text-white/55" aria-live="polite">
          {copied ? "Copied." : "A friend counts once they sign up with their PAU email through your link and finish setting up."}
        </p>
      </div>
      <GiftStrip />
    </section>
  );
}

/** "Friends joined 2/5": bars that fill, and the friends' first names. */
function Tracker({ joined, goal, friends }: { joined: number; goal: number; friends: string[] }) {
  return (
    <div className="mx-auto mt-6 max-w-md rounded-2xl bg-white/[0.06] px-5 py-4">
      <div className="flex items-baseline justify-between">
        <span className="text-[13px] text-white/65">Friends joined</span>
        <span className="text-[22px] font-extrabold tabular-nums">
          {Math.min(joined, goal)}/{goal}
        </span>
      </div>
      <div className="mt-3 flex gap-1.5" aria-hidden>
        {Array.from({ length: goal }, (_, i) => (
          <span key={i} className={`h-1.5 flex-1 rounded-full ${i < joined ? "bg-[#a9a4ff]" : "bg-white/15"}`} />
        ))}
      </div>
      {friends.length > 0 && (
        <ul className="mt-3 flex flex-wrap justify-center gap-2">
          {friends.map((name, i) => (
            <li key={i} className="inline-flex items-center gap-1.5 rounded-full bg-white/[0.08] px-3 py-1 text-[13.5px]">
              <Check size={15} strokeWidth={1.9} className="text-[#a9a4ff]" aria-hidden />
              <span className="font-semibold">{name}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

// The gift link (owner, 5 Dec 2026, after Spotify's "Give Premium to a friend" email): a gradient banner,
// a dark body with a bold centred headline, the student's one special link (copy or send on WhatsApp),
// the friends who claimed it, and a thin gradient strip at the bottom.
export function GiftPanel({ gift, until }: { gift: GiftLink; until: string }) {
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
        <Tracker joined={gift.friends.length} goal={gift.max} friends={gift.friends} />
        <p className="mx-auto mt-5 max-w-md text-[12.5px] text-white/55" aria-live="polite">
          {copied ? "Copied." : left === 0 ? "Both places are used. Thank you for sharing." : left === 1 ? "The first friend to open it and sign in gets Finals." : `The first ${left} friends to open it and sign in get Finals.`}
        </p>
      </div>
      <GiftStrip />
    </section>
  );
}
