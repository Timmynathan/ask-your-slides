import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { Logo } from "@/components/brand/logo";
import { SharedAnswerBody } from "@/components/share/shared-answer";
import { partnerOrDefault } from "@/lib/partners";
import { loadShared } from "@/lib/share";
import { plainAnswer } from "@/lib/study/format";
import { adminClient } from "@/lib/supabase/admin";

// askyourslides.com/a/<id>: one answer a student chose to share (owner, 1 Dec 2026). Open to anyone with
// the link, kept out of search engines. "Try it free" goes through the sharer's invite link, so a friend
// who signs up from here counts as their invite.

type Props = { params: Promise<{ id: string }> };

const short = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s);

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const shared = await loadShared(adminClient(), (await params).id);
  if (!shared) return { title: "AskYourSlides", robots: { index: false, follow: false } };
  const title = short(shared.question ?? "An answer from AskYourSlides", 90);
  const description = short(plainAnswer(shared.answer).replace(/\s+/g, " ").replace(/[#*_`>$]/g, ""), 160);
  return {
    title: `${title} · AskYourSlides`,
    description,
    robots: { index: false, follow: false },
    openGraph: { title, description, siteName: "AskYourSlides", type: "article" },
  };
}

export default function SharedAnswerPage(props: Props) {
  return (
    <Suspense fallback={<div className="min-h-dvh bg-page" />}>
      <Loaded {...props} />
    </Suspense>
  );
}

async function Loaded({ params }: Props) {
  const db = adminClient();
  const shared = await loadShared(db, (await params).id);
  if (!shared) notFound();
  void db.rpc("count_share_view", { p_id: shared.id }).then(() => {}, () => {});
  const tryHref = shared.invite_code ? `/i/${shared.invite_code}` : "/sign-up";
  const course = shared.course_title ?? "their course";
  return (
    <div className="min-h-dvh bg-page text-ink">
      <header className="border-b border-line">
        <div className="mx-auto flex h-16 max-w-3xl items-center justify-between gap-3 px-4 sm:px-6">
          <Link href={tryHref} aria-label="AskYourSlides">
            <Logo size={24} />
          </Link>
          <Link href={tryHref} className="rounded-full bg-brand px-4 py-2 text-sm font-medium text-brand-ink transition hover:bg-navy-hover">
            Try it free
          </Link>
        </div>
      </header>
      <main className="mx-auto max-w-3xl px-4 pb-24 pt-8 sm:px-6">
        <p className="text-[13px] text-muted">A PAU student shared this answer from {course}</p>
        {shared.question && <h1 className="mt-2 whitespace-pre-wrap font-heading text-[24px] leading-snug sm:text-[28px]">{short(shared.question, 600)}</h1>}
        <article className="mt-6 rounded-[22px] bg-card p-5 ring-1 ring-line sm:p-7">
          <SharedAnswerBody text={shared.answer} citations={shared.citations} courseName={course} partnerName={partnerOrDefault(shared.partner).name} />
        </article>
        <section id="try" className="mt-8 rounded-[22px] bg-brand p-6 text-brand-ink sm:p-8">
          <h2 className="font-heading text-[22px] sm:text-[26px]">Ask your own questions from your PAU lecture slides</h2>
          <p className="mt-2 text-[15px] opacity-85">
            Answers come from your course&apos;s own slides and past questions, with the exact slide for each point. Sign up with your PAU email.
          </p>
          <Link href={tryHref} className="mt-5 inline-flex h-11 items-center rounded-full bg-aqua px-6 text-[15px] font-semibold text-brand ring-1 ring-aqua-ring transition hover:bg-aqua-hover">
            Try it free
          </Link>
        </section>
        <p className="mt-6 text-[12.5px] text-muted">Slide references point to the student&apos;s course slides, which open inside the app. Answers can contain mistakes.</p>
      </main>
    </div>
  );
}
