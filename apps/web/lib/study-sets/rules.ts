// Study sets (new version, 10 Dec 2026): the pure rules, shared by the server and the tests.
import { FINALS_STUDY_SETS, FREE_STUDY_SETS, type PlanId } from "@/lib/plans/config";
import { isPauEmail } from "@/lib/auth/email";

export const TITLE_MAX = 120;
export const SCHOOL_MAX = 120;

/** How many study sets this plan may hold at once. */
export function studySetLimit(plan: PlanId): number {
  return plan === "free" ? FREE_STUDY_SETS : FINALS_STUDY_SETS;
}

/** The message when the limit is reached, or null when another set is allowed. */
export function limitProblem(plan: PlanId, count: number): string | null {
  const limit = studySetLimit(plan);
  if (count < limit) return null;
  return plan === "free"
    ? `The Free plan includes ${limit} course${limit === 1 ? "" : "s"}. Delete one to start a new one.`
    : `You have ${limit} courses, the most an account can hold. Delete one to start a new one.`;
}

/** Trim and collapse spaces; empty becomes null. */
export function cleanText(raw: string | null | undefined): string | null {
  const t = (raw ?? "").replace(/\s+/g, " ").trim();
  return t || null;
}

/** Accounts outside PAU use study sets instead of the PAU programme picker (while study_sets is on). */
export function isOpenAccount(email: string | null | undefined): boolean {
  return !isPauEmail(email ?? "");
}
