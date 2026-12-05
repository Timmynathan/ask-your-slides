import { Gift } from "lucide-react";
import Link from "next/link";

// "Give Finals to a friend" (owner, 5 Dec 2026, after Spotify's "Give 3 months of Premium to a friend"):
// one bold card for students who paid for Finals, on the dashboard. Navy with an aqua button, no
// gradients (the app's minimal style). The passes themselves are on /invite.
export function GiftCard({ left, total, until }: { left: number; total: number; until: string }) {
  if (left <= 0) {
    return (
      <div className="flex items-center gap-3 rounded-3xl bg-sunken/70 px-6 py-5">
        <Gift size={22} absoluteStrokeWidth strokeWidth={1.5} className="shrink-0 text-brand dark:text-white" aria-hidden />
        <div className="min-w-0">
          <p className="font-heading text-[18px] text-ink">You gave all your passes</p>
          <p className="text-[13px] text-muted">
            Thank you for sharing Finals.{" "}
            <Link href="/invite" className="font-medium text-ink underline decoration-[1.5px] underline-offset-[3px]">
              See who
            </Link>
          </p>
        </div>
      </div>
    );
  }
  return (
    <div className="rounded-3xl bg-brand p-6 text-brand-ink">
      <p className="flex items-center gap-2 text-[12.5px] font-semibold uppercase tracking-wide opacity-75">
        <Gift size={16} absoluteStrokeWidth strokeWidth={1.6} aria-hidden />
        {left === total ? `${total} gift passes` : `${left} of ${total} passes left`}
      </p>
      <h2 className="mt-3 font-heading text-[26px] leading-[1.15]">Give Finals to a friend, free.</h2>
      <p className="mt-2 text-[14px] leading-relaxed opacity-85">
        Know someone who can&apos;t pay right now? Send them a pass and they get everything you have, until {until}.
      </p>
      <Link
        href="/invite"
        className="mt-5 flex h-11 w-full items-center justify-center rounded-full bg-aqua text-[15px] font-semibold text-brand ring-1 ring-aqua-ring transition hover:bg-aqua-hover active:scale-[0.98]"
      >
        Give Finals
      </Link>
      <p className="mt-3 text-center text-[12px] opacity-65">For PAU students not on Finals yet. Each pass works once.</p>
    </div>
  );
}
