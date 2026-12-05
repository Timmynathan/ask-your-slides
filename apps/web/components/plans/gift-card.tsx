import { Gift } from "lucide-react";
import Link from "next/link";
import { GIFT_BODY, GIFT_BUTTON, GiftBanner, GiftStrip } from "./gift-banner";

// "Your special link is ready" (owner, 5 Dec 2026, after Spotify's "Give 3 months of Premium to a friend"
// email): a gradient banner, a dark body with a bold centred headline, a lavender pill button and a thin
// gradient strip at the bottom. For students who paid for Finals, on the dashboard; the link is on /invite.
export function GiftCard({ left, total, until }: { left: number; total: number; until: string }) {
  if (left <= 0) {
    return (
      <div className="flex items-center gap-3 rounded-3xl bg-sunken/70 px-6 py-5">
        <Gift size={22} absoluteStrokeWidth strokeWidth={1.5} className="shrink-0 text-brand dark:text-white" aria-hidden />
        <div className="min-w-0">
          <p className="font-heading text-[18px] text-ink">{total === 2 ? "Both friends are on Finals" : "Your friends are on Finals"}</p>
          <p className="text-[13px] text-muted">
            Thank you for sharing.{" "}
            <Link href="/invite" className="font-medium text-ink underline decoration-[1.5px] underline-offset-[3px]">
              See who
            </Link>
          </p>
        </div>
      </div>
    );
  }
  return (
    <div className="overflow-hidden rounded-3xl shadow-[0_10px_30px_-12px_rgba(11,13,31,0.45)]">
      <GiftBanner height={96} />
      <div className={`${GIFT_BODY} px-6 pb-6 pt-5 text-center`}>
        <h2 className="text-[25px] font-extrabold leading-[1.12] tracking-tight">Your special link is ready.</h2>
        <p className="mt-3 text-[14px] leading-relaxed text-white/80">
          Share it with friends who haven&apos;t tried Finals before, and they get Finals free until {until}.
        </p>
        <Link href="/invite" className={`${GIFT_BUTTON} mt-5`}>
          Share your link
        </Link>
        <p className="mt-3 text-[12px] text-white/55">{left === total ? `Works for ${total} friends.` : `Works for ${left} more ${left === 1 ? "friend" : "friends"}.`}</p>
      </div>
      <GiftStrip />
    </div>
  );
}
