// The end-of-semester feedback form (owner, 11 Dec 2026): a banner on the dashboard opens /feedback, eight
// questions, one submission per student (table feedback_responses). Shared by the page, the API and the CSV.
import { z } from "zod";

/** Off unless FEEDBACK_FORM=1 is set on the server. Off: no banner, /feedback is a 404, the API refuses. */
export const feedbackFormOn = () => process.env.FEEDBACK_FORM === "1";

/** After the banner is closed without answering, it shows once more this long after. */
export const SURVEY_REMIND_MS = 3 * 24 * 60 * 60 * 1000;

export const SURVEY_OPTIONS = {
  topFeature: [
    { id: "questions", label: "Asking questions" },
    { id: "summaries", label: "Summaries" },
    { id: "quiz", label: "Quiz" },
    { id: "past", label: "Past questions" },
    { id: "explain", label: "Explaining slides" },
  ],
  preferredMode: [
    { id: "loaded", label: "The course slides are already on the app for me." },
    { id: "upload", label: "I upload my own slides, notes and handouts, for a more personalized study experience." },
  ],
  wouldUpload: [
    { id: "free", label: "Yes, for free" },
    { id: "finals", label: "Yes, for a free Finals pass" },
    { id: "cash", label: "Yes, for cash" },
    { id: "no", label: "No" },
  ],
  finalsWorth: [
    { id: "yes", label: "Yes" },
    { id: "not_sure", label: "Not sure" },
    { id: "no", label: "No" },
  ],
  nextSemester: [
    { id: "yes", label: "Yes" },
    { id: "maybe", label: "Maybe" },
    { id: "no", label: "No" },
  ],
} as const;

const ids = <T extends readonly { id: string }[]>(list: T) => list.map((o) => o.id) as [T[number]["id"], ...T[number]["id"][]];

/** An email address, or a phone number (7 to 15 digits; spaces, dashes, brackets and a leading + allowed). */
export function validContact(value: string): boolean {
  const v = value.trim();
  if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v)) return true;
  if (!/^\+?[\d\s\-()]+$/.test(v)) return false;
  const digits = v.replace(/\D/g, "").length;
  return digits >= 7 && digits <= 15;
}

export const SurveyAnswers = z.object({
  helped: z.number().int().min(1).max(5),
  topFeature: z.enum(ids(SURVEY_OPTIONS.topFeature)),
  preferredMode: z.enum(ids(SURVEY_OPTIONS.preferredMode)),
  wouldUpload: z.enum(ids(SURVEY_OPTIONS.wouldUpload)),
  finalsWorth: z.enum(ids(SURVEY_OPTIONS.finalsWorth)).nullish(),
  missing: z.string().trim().max(2000).nullish(),
  nextSemester: z.enum(ids(SURVEY_OPTIONS.nextSemester)),
  contact: z
    .string()
    .trim()
    .max(200)
    .nullish()
    .refine((c) => !c || validContact(c), "Enter an email address or a WhatsApp number."),
});
export type SurveyAnswers = z.infer<typeof SurveyAnswers>;

export type SurveyRow = { submitted_at: string | null; dismiss_count: number; dismissed_at: string | null };

/** Whether the dashboard shows the banner: never after submitting; after one close, again 3 days later; after
 *  two closes, never. */
export function surveyBannerDue(row: SurveyRow | null, now: Date): boolean {
  if (!row) return true;
  if (row.submitted_at) return false;
  if (row.dismiss_count <= 0) return true;
  if (row.dismiss_count >= 2 || !row.dismissed_at) return false;
  return now.getTime() - new Date(row.dismissed_at).getTime() >= SURVEY_REMIND_MS;
}

export const CSV_COLUMNS = [
  "submitted_at",
  "user_id",
  "email",
  "programme",
  "level",
  "plan",
  "helped",
  "top_feature",
  "preferred_mode",
  "would_upload",
  "finals_worth",
  "missing",
  "next_semester",
  "contact",
  "prize_draw",
] as const;

/** One CSV cell: quoted when needed; a leading = + - @ is prefixed with ' so spreadsheets don't run it as a formula. */
export function csvCell(value: unknown): string {
  if (value === null || value === undefined) return "";
  let s = String(value);
  // Plain numbers and phone numbers (+234 801 …) are left alone.
  if (/^[=+\-@\t\r]/.test(s) && !/^-?\d+(\.\d+)?$/.test(s) && !/^\+[\d\s\-()]+$/.test(s)) s = `'${s}`;
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/** The CSV for the admin export: a header, then one line per submitted answer (labels, not ids). */
export function surveyCsv(rows: Record<string, unknown>[]): string {
  const label = (list: readonly { id: string; label: string }[], id: unknown) => list.find((o) => o.id === id)?.label ?? (id as string | null);
  const lines = rows.map((r) =>
    [
      r.submitted_at,
      r.user_id,
      r.email,
      r.programme,
      r.level,
      r.plan,
      r.helped,
      label(SURVEY_OPTIONS.topFeature, r.top_feature),
      label(SURVEY_OPTIONS.preferredMode, r.preferred_mode),
      label(SURVEY_OPTIONS.wouldUpload, r.would_upload),
      label(SURVEY_OPTIONS.finalsWorth, r.finals_worth),
      r.missing,
      label(SURVEY_OPTIONS.nextSemester, r.next_semester),
      r.contact,
      r.contact ? "yes" : "no",
    ]
      .map(csvCell)
      .join(","),
  );
  return [CSV_COLUMNS.join(","), ...lines].join("\r\n") + "\r\n";
}
