// Shared by the /admin server page and the dashboard component (no secrets here).
export type Range = "7d" | "30d" | "90d" | "all";
export const RANGES: { id: Range; label: string }[] = [
  { id: "7d", label: "7 days" },
  { id: "30d", label: "30 days" },
  { id: "90d", label: "90 days" },
  { id: "all", label: "All time" },
];

export function rangeStart(range: Range): string | null {
  const days = { "7d": 7, "30d": 30, "90d": 90, all: 0 }[range];
  return days ? new Date(Date.now() - days * 86_400_000).toISOString() : null;
}

/** Shape of public.admin_overview() (supabase/migrations/…_admin_overview.sql). */
export interface Overview {
  generated_at: string;
  from: string;
  totals: {
    students_signed_up: number; students_onboarded: number; new_students: number; active_students: number;
    questions: number; answers: number; answers_with_errors: number; cost_usd: number; cost_per_answer: number | null;
    avg_ttft_ms: number | null; p95_latency_ms: number | null; thumbs_up: number; thumbs_down: number;
    helping_avg: number | null; helping_n: number; returning_3plus: number; cap_hits: number;
    /** Studied on 3+ different days in the period (missing until migration 20261121000003). */
    regular_students?: number;
  };
  daily: { day: string; questions: number; active: number; answers: number; cost_usd: number; avg_ttft_ms: number | null; thumbs_up: number; thumbs_down: number }[];
  reasons: { reason: string; n: number }[];
  thumbs_down: { created_at: string; reason: string | null; comment: string | null; course: string | null; student: string | null; question: string | null; answer: string | null; cost_usd: number | null; latency_ms: number | null }[];
  courses: { code: string; title: string; students: number; questions: number; cost_usd: number; thumbs_up: number; thumbs_down: number }[];
  partners: { partner: string; n: number }[];
  departments: { department: string; n: number }[];
  helping: { score: number; n: number }[];
  recent: {
    id: string; created_at: string; course: string | null; student: string | null; question: string; answer: string | null;
    cost_usd: number | null; ttft_ms: number | null; latency_ms: number | null; input_tokens: number | null; output_tokens: number | null;
    tools: string[]; cited: number; invalid_citations: number; errors: { code: string; detail?: string }[]; rating: 1 | -1 | null;
    /** Why it needs a look (lib/admin/attention.ts), and when the question was asked: /admin Answers only. */
    reasons?: string[]; asked_at?: string | null;
  }[];
  slowest: { created_at: string; course: string | null; question: string; latency_ms: number; ttft_ms: number | null; cost_usd: number | null }[];
  costliest: { created_at: string; course: string | null; question: string; cost_usd: number; input_tokens: number | null; output_tokens: number | null }[];
  error_codes: { code: string; n: number }[];
  students: {
    email: string; name: string | null; department: string | null; partner: string | null; joined: string; onboarded: boolean;
    questions: number; questions_all_time: number; cost_usd: number; last_active: string | null; thumbs_up: number; thumbs_down: number; helping: number | null;
    /** From the sign-in records (app/admin/page.tsx signInInfo), for the onboarding stage. */
    signin?: SignInInfo;
  }[];
}

export interface SignInInfo {
  confirmed: boolean;
  codeSentAt: string | null;
  lastSignIn: string | null;
  microsoft: boolean;
  programme: string | null;
  level: number | null;
}

export type StageId = "code" | "setup" | "partner" | "quiet" | "active";
/** Where a student is in getting started (owner, 27 Nov 2026: one specific line per student on /admin). */
export function onboardingStage(s: { onboarded: boolean; questions_all_time: number; signin?: SignInInfo }): { id: StageId; label: string } {
  const si = s.signin;
  if (si && !si.confirmed) return { id: "code", label: "Never entered the sign-up code" };
  if (!s.onboarded && !si?.programme) return { id: "setup", label: "Entered the code, didn't start setup" };
  if (!s.onboarded) return { id: "partner", label: "Picked a course, stopped before the study partner" };
  if (s.questions_all_time === 0) return { id: "quiet", label: "Set up, hasn't asked a question yet" };
  return { id: "active", label: `Active · ${s.questions_all_time.toLocaleString("en-GB")} question${s.questions_all_time === 1 ? "" : "s"}` };
}

/** The /admin tabs (?tab=); Overview is the default. */
/** Students per kind of device, system and browser in the period (app/admin/page.tsx deviceCounts). */
export interface DeviceStats {
  students: number;
  kinds: { label: string; n: number }[];
  systems: { label: string; n: number }[];
  browsers: { label: string; n: number }[];
}

/** The recommend-us card (0-10) in the period (app/admin/page.tsx recommendStats). Each student's latest score counts once. */
export interface RecommendStats {
  students: number;
  average: number | null;
  /** % who gave 9-10 minus % who gave 0-6, from -100 to 100. */
  nps: number | null;
  promoters: number;
  passives: number;
  detractors: number;
  scores: { score: number; n: number }[];
  /** Every answer in the period, newest first (up to 200): who, the exact score, and their reason if any. */
  responses: { score: number; reason: string | null; tags: string[]; email: string; name: string | null; createdAt: string }[];
  /** The one-tap reasons (lib/feedback/nps-tags.ts, since 7 Dec 2026): how many students tapped each, by plan at the time. */
  reasons: { id: string; label: string; band: "low" | "mid" | "high"; free: number; finals: number }[];
}

export const TABS = [
  { id: "overview", label: "Overview" },
  { id: "students", label: "Students" },
  { id: "answers", label: "Answers" },
  { id: "feedback", label: "Feedback" },
  { id: "courses", label: "Courses" },
  { id: "health", label: "Health" },
  { id: "emails", label: "Emails" },
] as const;
export type Tab = (typeof TABS)[number]["id"];

/** GET /api/admin/alerts: the red dots on /admin. Feedback times are from the last 30 days, newest first. */
export interface AdminAlerts {
  pendingPayments: number;
  /** Shared past papers waiting for the owner (7 Dec 2026). */
  pendingShares?: number;
  feedback: { general: string[]; recommend: string[]; thumbsDown: string[] };
}
