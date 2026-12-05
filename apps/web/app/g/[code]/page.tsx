import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { Logo } from "@/components/brand/logo";
import { ClaimGift } from "@/components/plans/claim-gift";
import { PAST_QUESTIONS_LIVE } from "@/lib/past/feature";
import { FINALS_DAILY, GIFTS_ON, PLAN_END_DATE, TIME_ZONE } from "@/lib/plans/config";
import { planState } from "@/lib/plans/entitlement";
import { cleanGiftCode, giftInfo } from "@/lib/plans/gifts";
import { adminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";

// askyourslides.com/g/<code>: a gift link from a student who paid for Finals (owner, 5 Dec 2026). Open to
// anyone with the link (kept out of search engines). Signed out: sign up or sign in, then come back here
// to claim. Signed in: one button. The claim itself is decided by the database (/api/gift/claim).

type Props = { params: Promise<{ code: string }> };

export const metadata: Metadata = {
  title: "Finals, free for you · AskYourSlides",
  description: "A friend gave you Finals on AskYourSlides: answers from your own PAU lecture slides and past questions.",
  robots: { index: false, follow: false },
  openGraph: { title: "A friend gave you Finals on AskYourSlides", description: "Answers from your own PAU lecture slides and past questions. Claim it with your PAU email.", siteName: "AskYourSlides" },
};

export default function GiftPage(props: Props) {
  return (
    <Suspense fallback={<div className="min-h-dvh bg-page" />}>
      <Loaded {...props} />
    </Suspense>
  );
}

async function Loaded({ params }: Props) {
  const code = cleanGiftCode((await params).code);
  const db = adminClient();
  const info = code && GIFTS_ON ? await giftInfo(db, code).catch(() => null) : null;
  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getUser();
  const now = new Date();
  const ended = now >= PLAN_END_DATE;
  const onFinals = auth.user ? (await planState(db, auth.user.id, now).catch(() => null))?.plan === "finals" : false;
  const until = PLAN_END_DATE.toLocaleDateString("en-GB", { day: "numeric", month: "long", timeZone: TIME_ZONE });
  const here = `/g/${code ?? ""}`;

  const perks = [
    `${FINALS_DAILY} questions a day on every course`,
    "Answers from your own lecture slides, with the exact slide",
    PAST_QUESTIONS_LIVE ? "Past questions with worked answers" : null,
    "Quiz mode and unlimited summaries",
  ].filter(Boolean) as string[];

  // Why this link can't be claimed (null: it can).
  const blocked = !info
    ? "This link doesn't work. Check you copied all of it."
    : info.left <= 0
      ? `${info.giver}'s link has already been used by 2 friends.`
      : info.inactive || ended
        ? "This link can't be used any more."
        : null;

  return (
    <div className="min-h-dvh bg-page text-ink">
      <header className="mx-auto flex h-16 max-w-3xl items-center px-4 sm:px-6">
        <Link href="/" aria-label="AskYourSlides">
          <Logo size={24} />
        </Link>
      </header>
      <main className="mx-auto max-w-lg px-4 pb-20 pt-4 sm:px-6">
        <section className="overflow-hidden rounded-[28px] bg-brand text-brand-ink">
          {/* The ticket top: who it's from, with a perforated edge. */}
          <div className="relative px-7 pb-7 pt-8 sm:px-9">
            <p className="text-[12.5px] font-semibold uppercase tracking-wide opacity-75">{info ? `A gift from ${info.giver}` : "A gift for you"}</p>
            <h1 className="mt-3 font-heading text-[34px] leading-[1.1] sm:text-[40px]">You&apos;ve been given Finals, free.</h1>
            <p className="mt-3 text-[15px] leading-relaxed opacity-85">Free until {until}, for your exams. Nothing to pay.</p>
          </div>
          <div className="relative border-t border-dashed border-white/25">
            <span aria-hidden className="absolute -left-3 -top-3 h-6 w-6 rounded-full bg-page" />
            <span aria-hidden className="absolute -right-3 -top-3 h-6 w-6 rounded-full bg-page" />
          </div>
          <div className="px-7 pb-8 pt-6 sm:px-9">
            <ul className="space-y-2.5 text-[15px]">
              {perks.map((p) => (
                <li key={p} className="flex gap-3">
                  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className="mt-0.5 shrink-0" aria-hidden>
                    <path d="M5 12.5l4.5 4.5L19 7.5" />
                  </svg>
                  {p}
                </li>
              ))}
            </ul>
            <div className="mt-7">
              {blocked ? (
                <>
                  <p className="text-[15px]">{blocked}</p>
                  <Link href={auth.user ? "/dashboard" : "/sign-up"} className="mt-5 flex h-12 w-full items-center justify-center rounded-full bg-aqua text-[15.5px] font-semibold text-brand ring-1 ring-aqua-ring transition hover:bg-aqua-hover">
                    {auth.user ? "Go to my courses" : "Try AskYourSlides free"}
                  </Link>
                </>
              ) : onFinals ? (
                <>
                  <p className="text-[15px]">You&apos;re already on Finals, so leave this for a friend who isn&apos;t.</p>
                  <Link href="/dashboard" className="mt-5 flex h-12 w-full items-center justify-center rounded-full bg-aqua text-[15.5px] font-semibold text-brand ring-1 ring-aqua-ring transition hover:bg-aqua-hover">
                    Go to my courses
                  </Link>
                </>
              ) : auth.user ? (
                <ClaimGift code={code!} />
              ) : (
                <>
                  <Link href={`/sign-up?next=${encodeURIComponent(here)}`} className="flex h-12 w-full items-center justify-center rounded-full bg-aqua text-[15.5px] font-semibold text-brand ring-1 ring-aqua-ring transition hover:bg-aqua-hover">
                    Claim with your PAU email
                  </Link>
                  <p className="mt-4 text-center text-[14px] opacity-85">
                    Already have an account?{" "}
                    <Link href={`/sign-in?next=${encodeURIComponent(here)}`} className="font-medium underline decoration-[1.5px] underline-offset-[3px]">
                      Sign in
                    </Link>
                  </p>
                </>
              )}
            </div>
          </div>
        </section>
        <p className="mt-5 text-center text-[12.5px] text-muted">For PAU students who haven&apos;t had Finals before. One gift per student.</p>
      </main>
    </div>
  );
}
