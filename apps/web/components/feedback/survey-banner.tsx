"use client";

// The feedback form's banner at the top of the dashboard (owner, 11 Dec 2026; FEEDBACK_FORM=1). Only on the
// dashboard, never in a chat, so it never covers a question being typed or an answer being read. The X hides it
// and is counted: it comes back once, 3 days later (lib/feedback/survey.ts surveyBannerDue).
import { MessageSquareHeart, X } from "lucide-react";
import Link from "next/link";
import { useState } from "react";

export function SurveyBanner() {
  const [hidden, setHidden] = useState(false);
  if (hidden) return null;
  const close = () => {
    setHidden(true);
    void fetch("/api/survey/dismiss", { method: "POST" }).catch(() => {});
  };
  return (
    <section aria-label="Feedback" className="relative mb-6 flex flex-col gap-4 rounded-[22px] bg-aqua p-5 pr-12 ring-1 ring-aqua-ring sm:flex-row sm:items-center sm:gap-5 sm:pr-14">
      <span className="hidden h-11 w-11 shrink-0 place-items-center rounded-full bg-card text-brand sm:grid" aria-hidden>
        <MessageSquareHeart size={21} absoluteStrokeWidth strokeWidth={1.6} />
      </span>
      <div className="min-w-0 flex-1">
        <p className="font-heading text-[17px] font-medium leading-snug text-ink sm:text-[18px]">Help us improve AskYourSlides. It takes 1–2 minutes.</p>
        <p className="mt-1 text-[14px] leading-relaxed text-ink/75">Finish it and you could win a free Finals pass for next semester.</p>
      </div>
      <Link
        href="/feedback"
        className="inline-flex shrink-0 items-center justify-center self-start rounded-full bg-brand px-5 py-2.5 text-[14.5px] font-medium text-brand-ink shadow-sm transition hover:bg-navy-hover active:scale-95 sm:self-center"
      >
        Give feedback
      </Link>
      <button
        type="button"
        onClick={close}
        aria-label="Close"
        className="absolute right-2.5 top-2.5 grid h-9 w-9 place-items-center rounded-full text-ink/60 transition hover:bg-black/5 hover:text-ink dark:hover:bg-white/10"
      >
        <X size={19} absoluteStrokeWidth strokeWidth={1.5} aria-hidden />
      </button>
    </section>
  );
}
