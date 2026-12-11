"use client";

// The feedback form at /feedback (owner, 11 Dec 2026; FEEDBACK_FORM=1): eight questions on one page, the Finals
// one only for students on Finals. Required questions are checked here and again on the server (/api/survey).
// After sending: a thank-you in place of the form.
import { Check, Loader2 } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { SURVEY_OPTIONS, validContact } from "@/lib/feedback/survey";

type Choice = string | null;
const card = "rounded-[22px] bg-card p-5 ring-1 sm:p-6";

export function SurveyForm({ onFinals, done: initiallyDone = false }: { onFinals: boolean; done?: boolean }) {
  const [helped, setHelped] = useState<number | null>(null);
  const [topFeature, setTopFeature] = useState<Choice>(null);
  const [preferredMode, setPreferredMode] = useState<Choice>(null);
  const [wouldUpload, setWouldUpload] = useState<Choice>(null);
  const [finalsWorth, setFinalsWorth] = useState<Choice>(null);
  const [missing, setMissing] = useState("");
  const [nextSemester, setNextSemester] = useState<Choice>(null);
  const [contact, setContact] = useState("");
  const [tried, setTried] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(initiallyDone);

  if (done) return <Thanks />;

  const contactBad = contact.trim() !== "" && !validContact(contact);
  const missingAnswers = {
    helped: helped === null,
    topFeature: !topFeature,
    preferredMode: !preferredMode,
    wouldUpload: !wouldUpload,
    finalsWorth: onFinals && !finalsWorth,
    nextSemester: !nextSemester,
  };
  const incomplete = Object.values(missingAnswers).some(Boolean);
  const flag = (key: keyof typeof missingAnswers) => tried && missingAnswers[key];

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setTried(true);
    setError(null);
    if (incomplete || contactBad) {
      setError(contactBad && !incomplete ? "Enter an email address or a WhatsApp number, or leave it empty." : "Please answer the questions marked in red.");
      const first = document.querySelector("[data-missing='true']");
      first?.scrollIntoView({ behavior: "smooth", block: "center" });
      return;
    }
    setSending(true);
    try {
      const res = await fetch("/api/survey", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          helped,
          topFeature,
          preferredMode,
          wouldUpload,
          finalsWorth: onFinals ? finalsWorth : null,
          missing: missing.trim() || null,
          nextSemester,
          contact: contact.trim() || null,
        }),
      });
      if (res.ok || res.status === 409) {
        setDone(true);
        window.scrollTo({ top: 0 });
        return;
      }
      const body = await res.json().catch(() => ({}));
      setError(body.error ?? "Couldn't send it. Please try again.");
    } catch {
      setError("Couldn't send it. Check your connection and try again.");
    } finally {
      setSending(false);
    }
  };

  let n = 0;
  const num = () => ++n;

  return (
    <form onSubmit={submit} noValidate className="mt-6 space-y-4">
      <Question n={num()} title="So far, has AskYourSlides helped you in your exams?" missing={flag("helped")}>
        <div className="grid grid-cols-5 gap-2 sm:max-w-md" role="radiogroup" aria-label="1 means not at all, 5 means a lot">
          {[1, 2, 3, 4, 5].map((v) => (
            <button
              key={v}
              type="button"
              role="radio"
              aria-checked={helped === v}
              onClick={() => setHelped(v)}
              className={`h-12 rounded-2xl text-[16px] font-medium ring-1 transition active:scale-95 ${helped === v ? "bg-brand text-brand-ink ring-brand" : "text-ink ring-line-strong hover:bg-sunken"}`}
            >
              {v}
            </button>
          ))}
        </div>
        <div className="mt-2 flex justify-between text-[12.5px] text-muted sm:max-w-md">
          <span>1 = Not at all</span>
          <span>5 = A lot</span>
        </div>
      </Question>

      <Question n={num()} title="Which feature helped you most?" missing={flag("topFeature")}>
        <Choices options={SURVEY_OPTIONS.topFeature} value={topFeature} onChange={setTopFeature} name="Which feature helped you most?" pills />
      </Question>

      <Question n={num()} title="If AskYourSlides could work only one way, which would you choose?" missing={flag("preferredMode")}>
        <Choices options={SURVEY_OPTIONS.preferredMode} value={preferredMode} onChange={setPreferredMode} name="Which way would you choose?" />
      </Question>

      <Question n={num()} title="Would you upload slides or past questions to help other students in your course?" missing={flag("wouldUpload")}>
        <Choices options={SURVEY_OPTIONS.wouldUpload} value={wouldUpload} onChange={setWouldUpload} name="Would you upload slides or past questions?" pills />
      </Question>

      {onFinals && (
        <Question n={num()} title="Was the Finals pass worth the price?" missing={flag("finalsWorth")}>
          <Choices options={SURVEY_OPTIONS.finalsWorth} value={finalsWorth} onChange={setFinalsWorth} name="Was the Finals pass worth the price?" pills />
        </Question>
      )}

      <Question n={num()} title="What was missing or frustrating?" optional>
        <textarea
          value={missing}
          onChange={(e) => setMissing(e.target.value)}
          maxLength={2000}
          rows={3}
          placeholder="Tell us in a few words"
          aria-label="What was missing or frustrating?"
          className="w-full resize-none rounded-2xl bg-sunken px-4 py-3 text-[15px] text-ink outline-none placeholder:text-muted focus:ring-2 focus:ring-pau-200"
        />
      </Question>

      <Question n={num()} title="Will you use AskYourSlides next semester?" missing={flag("nextSemester")}>
        <Choices options={SURVEY_OPTIONS.nextSemester} value={nextSemester} onChange={setNextSemester} name="Will you use AskYourSlides next semester?" pills />
      </Question>

      <Question n={num()} title="Your email or WhatsApp number" optional missing={tried && contactBad}>
        <p className="-mt-1 mb-3 text-[14px] leading-relaxed text-muted">So we can ask how your results went and tell you if you win the free pass.</p>
        <input
          type="text"
          inputMode="email"
          autoComplete="email"
          value={contact}
          onChange={(e) => setContact(e.target.value)}
          maxLength={200}
          placeholder="name@example.com or 0801 234 5678"
          aria-label="Your email or WhatsApp number"
          aria-invalid={tried && contactBad}
          className="h-12 w-full rounded-2xl bg-sunken px-4 text-[15px] text-ink outline-none placeholder:text-muted focus:ring-2 focus:ring-pau-200"
        />
        <p className="mt-2.5 text-[13px] leading-relaxed text-muted">Only students who leave an email or WhatsApp number go into the prize draw.</p>
      </Question>

      <div className="flex flex-col-reverse items-stretch gap-3 pt-2 sm:flex-row sm:items-center sm:justify-end">
        {error && (
          <p role="alert" className="text-[14px] text-rose-600 dark:text-rose-400 sm:mr-auto">
            {error}
          </p>
        )}
        <button
          type="submit"
          disabled={sending}
          className="inline-flex h-12 items-center justify-center gap-2 rounded-full bg-brand px-7 text-[15px] font-medium text-brand-ink shadow-sm transition hover:bg-navy-hover active:scale-95 disabled:opacity-60"
        >
          {sending && <Loader2 size={17} className="animate-spin" aria-hidden />}
          Send feedback
        </button>
      </div>
    </form>
  );
}

function Question({ n, title, optional = false, missing = false, children }: { n: number; title: string; optional?: boolean; missing?: boolean; children: React.ReactNode }) {
  return (
    <fieldset data-missing={missing} className={`${card} ${missing ? "ring-rose-400 dark:ring-rose-500" : "ring-line"}`}>
      <legend className="sr-only">{title}</legend>
      <p className="mb-4 flex gap-2.5 text-[16px] font-medium leading-snug text-ink sm:text-[17px]" aria-hidden>
        <span className="text-muted">{n}.</span>
        <span>
          {title}
          {optional ? <span className="ml-1.5 text-[13px] font-normal text-muted">Optional</span> : null}
        </span>
      </p>
      {children}
      {missing && !optional && <p className="mt-3 text-[13px] text-rose-600 dark:text-rose-400">Please pick an answer.</p>}
    </fieldset>
  );
}

function Choices({
  options,
  value,
  onChange,
  name,
  pills = false,
}: {
  options: readonly { id: string; label: string }[];
  value: Choice;
  onChange(id: string): void;
  name: string;
  pills?: boolean;
}) {
  return (
    <div role="radiogroup" aria-label={name} className={pills ? "flex flex-wrap gap-2" : "grid gap-2"}>
      {options.map((o) => {
        const on = value === o.id;
        return (
          <button
            key={o.id}
            type="button"
            role="radio"
            aria-checked={on}
            onClick={() => onChange(o.id)}
            className={
              pills
                ? `rounded-full px-4 py-2.5 text-[14.5px] ring-1 transition active:scale-95 ${on ? "bg-brand text-brand-ink ring-brand" : "text-ink ring-line-strong hover:bg-sunken"}`
                : `flex items-start gap-3 rounded-2xl px-4 py-3.5 text-left text-[15px] leading-snug ring-1 transition ${on ? "bg-brand/5 text-ink ring-2 ring-brand dark:bg-white/5" : "text-ink ring-line-strong hover:bg-sunken"}`
            }
          >
            {!pills && (
              <span className={`mt-0.5 grid h-5 w-5 shrink-0 place-items-center rounded-full ring-1 ${on ? "bg-brand text-brand-ink ring-brand" : "ring-line-strong"}`} aria-hidden>
                {on && <Check size={13} strokeWidth={2.5} />}
              </span>
            )}
            {o.label}
          </button>
        );
      })}
    </div>
  );
}

function Thanks() {
  return (
    <div className={`${card} mt-6 text-center ring-line sm:p-10`}>
      <span className="mx-auto grid h-14 w-14 place-items-center rounded-full bg-aqua text-brand ring-1 ring-aqua-ring" aria-hidden>
        <Check size={26} strokeWidth={2} />
      </span>
      <h2 className="mt-4 font-heading text-[24px] text-ink">Thank you!</h2>
      <p className="mx-auto mt-2 max-w-md text-[15px] leading-relaxed text-muted">
        Your answers help us make AskYourSlides better for every student. If you left your email or WhatsApp number, you&apos;re in the draw for a free Finals pass.
      </p>
      <Link href="/dashboard" className="mt-6 inline-flex rounded-full bg-brand px-6 py-3 text-[15px] font-medium text-brand-ink transition hover:bg-navy-hover">
        Back to my courses
      </Link>
    </div>
  );
}
