// What the Free plan includes for study sets (new version, 10 Dec 2026), from lib/plans/config.ts so the
// wording always matches what the server enforces.
import { FREE_DAILY, FREE_FIRST_DAY, FREE_STUDY_SETS, UPLOADS_ALLOWED } from "@/lib/plans/config";

export function freePlanLine(): string {
  const n: number = FREE_STUDY_SETS;
  const sets = `${n} course${n === 1 ? "" : "s"}`;
  return `Free plan: ${sets}, ${UPLOADS_ALLOWED.free} materials and ${FREE_DAILY} questions a day (${FREE_FIRST_DAY} on your first day). Notes, flashcards and quizzes count as a question each.`;
}
