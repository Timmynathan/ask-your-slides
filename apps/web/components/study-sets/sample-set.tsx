"use client";

// The sample study set (new version, 10 Dec 2026): shown while the student's first file is being read, so
// they can see (and try) notes, flashcards and a quiz at once. Static content (lib/study-sets/sample.ts).
import { FileText, Layers, ListChecks } from "lucide-react";
import { useState } from "react";
import { Answer } from "@/components/study/answer";
import { SAMPLE_CARDS, SAMPLE_NOTES, SAMPLE_QUIZ, SAMPLE_TITLE } from "@/lib/study-sets/sample";
import { Flashcards, QuizView } from "./study-tools";

type Tab = "notes" | "flashcards" | "quiz";
const TABS: { tab: Tab; label: string; icon: typeof FileText }[] = [
  { tab: "notes", label: "Notes", icon: FileText },
  { tab: "flashcards", label: "Flashcards", icon: Layers },
  { tab: "quiz", label: "Quiz", icon: ListChecks },
];
const noCite = () => {};

export function SampleSet() {
  const [tab, setTab] = useState<Tab>("flashcards");
  return (
    <section className="mt-10 rounded-2xl bg-card p-4 ring-1 ring-line sm:p-5">
      <p className="text-[12.5px] font-medium uppercase tracking-wide text-muted">While your file is being read</p>
      <h2 className="mt-1 text-[18px] font-medium text-ink">Try a sample: {SAMPLE_TITLE}</h2>
      <p className="mt-1 text-[14px] text-muted">This is what you&apos;ll get from your own files: notes, flashcards and a quiz, each pointing to the page it came from.</p>
      <div className="mt-4 flex gap-1.5" role="tablist" aria-label="Sample">
        {TABS.map(({ tab: t, label, icon: Icon }) => (
          <button
            key={t}
            type="button"
            role="tab"
            aria-selected={tab === t}
            onClick={() => setTab(t)}
            className={`inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-[13.5px] transition ${tab === t ? "bg-brand text-brand-ink" : "bg-sunken text-ink hover:bg-pau-100"}`}
          >
            <Icon size={14} aria-hidden /> {label}
          </button>
        ))}
      </div>
      <div className="mt-4">
        {tab === "notes" && <Answer text={SAMPLE_NOTES} citations={[]} fallback={null} topicTitle={null} courseName="" courseId="" sortOrder={0} prefetch={false} onCite={noCite} />}
        {tab === "flashcards" && <Flashcards cards={SAMPLE_CARDS} citations={[]} onCite={noCite} />}
        {tab === "quiz" && <QuizView questions={SAMPLE_QUIZ} citations={[]} onCite={noCite} />}
      </div>
    </section>
  );
}
