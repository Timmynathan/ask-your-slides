"use client";

import { Answer } from "@/components/study/answer";
import type { CitationInfo } from "@/lib/study/format";

// The answer on a shared page (/a/…): the same look as in the app. Slide tags can't open the slides here
// (they're the student's course material), so a tap takes the reader to "Try it free" instead.
export function SharedAnswerBody({ text, citations, courseName, partnerName }: { text: string; citations: CitationInfo[]; courseName: string; partnerName: string }) {
  return (
    <Answer
      text={text}
      citations={citations}
      fallback={null}
      topicTitle={null}
      courseName={courseName}
      courseId=""
      sortOrder={1}
      partnerName={partnerName}
      prefetch={false}
      onCite={() => document.getElementById("try")?.scrollIntoView({ behavior: "smooth", block: "center" })}
    />
  );
}
