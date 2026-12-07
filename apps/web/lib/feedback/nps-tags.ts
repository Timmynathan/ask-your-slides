// One-tap reasons after the 0-10 score (owner, 7 Dec 2026). Each band asks its own question; the buttons come from
// the reasons students actually wrote (wrong past questions, price and limits, "lagss", missing courses, questions
// "too simple"; promoters: slides already loaded, clear explanations, practice questions, saving time). The text box
// below them stays, so a student can always say it in their own words. Ids are stored (nps_responses.tags): rename a
// label freely, but never reuse an id for a different meaning.
export type NpsBand = "low" | "mid" | "high";

export function npsBand(score: number): NpsBand {
  return score <= 6 ? "low" : score <= 8 ? "mid" : "high";
}

export const NPS_QUESTION: Record<NpsBand, string> = {
  low: "What let you down?",
  mid: "What would make it a 10?",
  high: "What do you like most?",
};

export const NPS_TAGS: Record<NpsBand, { id: string; label: string }[]> = {
  low: [
    { id: "wrong_answers", label: "Answers were wrong" },
    { id: "slow", label: "Too slow" },
    { id: "missing_course", label: "My course or slides are missing" },
    { id: "questions_easy", label: "Questions too easy" },
    { id: "limits_price", label: "Limits or price" },
    { id: "hard_to_use", label: "Hard to use" },
  ],
  mid: [
    { id: "more_accurate", label: "More accurate answers" },
    { id: "faster", label: "Faster" },
    { id: "more_courses", label: "More of my courses" },
    { id: "better_practice", label: "Better practice questions" },
    { id: "more_free", label: "More free questions" },
    { id: "easier", label: "Easier to use" },
  ],
  high: [
    { id: "slides_loaded", label: "Slides already loaded" },
    { id: "clear_explanations", label: "Clear explanations" },
    { id: "practice_quizzes", label: "Practice questions and quizzes" },
    { id: "past_questions", label: "Past questions" },
    { id: "saves_time", label: "Saves me time" },
  ],
};

/** Every id with its label, for the admin page and the weekly email. */
export const NPS_TAG_LABEL: Record<string, string> = Object.fromEntries(Object.values(NPS_TAGS).flat().map((t) => [t.id, t.label]));
