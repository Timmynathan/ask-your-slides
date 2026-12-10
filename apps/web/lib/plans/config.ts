// Plans and payments (PRD F12). EVERY number, price and date of the plans lives here: the server
// enforces them, and the pricing page and landing page read them. Change a value here only.
//
// Dates are instants with the Lagos offset (+01:00, no daylight saving in Nigeria).

export const TIME_ZONE = "Africa/Lagos";

// ── Free (forever) ─────────────────────────────────────────────
/** Messages on the account's first Lagos day. */
export const FREE_FIRST_DAY = 20;
/** Messages a day after that (owner, 22 Nov 2026: 10, was 5). */
export const FREE_DAILY = 10;
/** Premium courses (a small per-course allowance on Free) are off (owner, 22 Nov 2026: students want to
 *  study their heaviest courses most, so every course is open within the daily limit). The course.yaml
 *  `premium` flags stay in the data; set this to true to bring the per-course limit back. */
export const PREMIUM_COURSES_ON = false;
/** Questions per premium course on the first day (inside the daily cap). */
export const PREMIUM_FREE_FIRST_DAY = 8;
/** Questions per premium course a day after that (inside the daily cap). */
export const PREMIUM_FREE_DAILY = 2;
/** Summaries in total, ever, in any course. */
export const FREE_SUMMARIES = 1;
/** Past questions are Finals only (owner, 14 Nov 2026): Free gets none, not even the questions or the
 *  original papers. Kept as a number so a free allowance can come back by changing it here. */
export const FREE_PRACTICE_PER_COURSE = 0;
/** Programmes whose past questions are open to everyone, Free included (owner, 15 Nov 2026): so few
 *  papers that they aren't worth selling. Questions, model answers, marking and the original papers.
 *  Remove a programme here once it has enough papers. */
export const FREE_PAST_PROGRAMMES: readonly string[] = ["mass-communication", "mechanical-engineering"];

// ── Study sets (new version, flag study_sets, 10 Dec 2026) ─────
/** Courses a Free account can have at once (owner, 10 Dec 2026: courses named at sign-up fill the dashboard;
 *  was 1). Materials stay at UPLOADS_ALLOWED.free. */
export const FREE_STUDY_SETS = 6;
/** Finals: a generous cap, only to stop runaway creation. */
export const FINALS_STUDY_SETS = 50;

// ── Finals (one-time payment) ───────────────────────────────────
/** Messages a day. Unlimited summaries, quiz mode. */
export const FINALS_DAILY = 100;
/** Naira, before PRICE_CHANGE_DATE. */
export const FINALS_PRICE_EARLY = 3_000;
/** Naira, from PRICE_CHANGE_DATE. */
export const FINALS_PRICE = 5_000;
/** The early price ends here: 27 Nov 2026, 23:59 Lagos (₦5,000 from 23:59:00). Moved from 22 Nov by the owner (22 Nov 2026). */
export const PRICE_CHANGE_DATE = new Date("2026-11-27T23:59:00+01:00");
/** First exam day of the semester (owner, 22 Nov 2026: PAU exams start 7 Dec): the dashboard's countdown. */
export const EXAMS_START = new Date("2026-12-07T00:00:00+01:00");
/** Finals ends here. The first semester ends 17 Dec 2026; the owner gives access for all of December
 *  (3 Dec 2026: students asked why it stopped on 23 Dec, the old placeholder). Plans granted with 23 Dec
 *  were moved to this date the same day. A new payment structure for next semester comes later. */
export const PLAN_END_DATE = new Date("2026-12-31T23:59:00+01:00");

// ── Paying (manual bank transfer, PRD F12) ──────────────────────
// Where students transfer and send the receipt (shown on /pay). Not secret. An env var with the
// same name overrides each one; set one to "" to show "Payments open soon" instead.
export const BANK_NAME = "Zenith Bank";
export const BANK_ACCOUNT_NUMBER = "2271256144";
export const BANK_ACCOUNT_NAME = "Ilesanmi Oluwatimilehin";
/** International format, digits only (wa.me). */
export const WHATSAPP_NUMBER = "2348132265016";
/** Pending payment requests a student can make in one Lagos day. */
export const MAX_PENDING_REQUESTS_A_DAY = 3;

// ── Promo codes (course reps) ───────────────────────────────────
/** Days of Finals a promo code gives, unless the admin picks another length when generating. */
export const PROMO_DAYS = 7;
/** Most codes generated at once in /admin/promo. */
export const PROMO_MAX_BATCH = 50;

// ── Gift links and hardship places (owner, 5 Dec 2026) ─────────
/** Gift links are on. Off hides the cards and links, and claims stop. */
export const GIFTS_ON = true;
/** Friends one gift link works for. Each student who paid for Finals has one link; a friend who has never
 *  had Finals gets it until PLAN_END_DATE. Free, promo, gifted and hardship students get no link. */
export const GIFT_PASSES = 2;
/** A student who has just paid sees the gift pop-up only after using Finals for this many days (owner,
 *  5 Dec 2026: "not right after paying"). Everyone who paid before GIFT_POPUP_NEW_FROM sees it at once. */
export const GIFT_POPUP_AFTER_DAYS = 3;
export const GIFT_POPUP_NEW_FROM = new Date("2026-12-06T00:00:00+01:00");
/** Invite 5, get Finals (owner, 5 Dec 2026): a Free student whose invite link brings this many new students
 *  (signed up and set up) claims Finals until PLAN_END_DATE, once. Off hides it and stops claims. */
export const REFERRALS_ON = true;
export const REFERRAL_GOAL = 5;
/** "Can't afford Finals?" places the owner can approve in all (owner, 5 Dec 2026: 20). */
export const HARDSHIP_PLACES = 20;

export type PlanId = "free" | "finals";

export const PLAN_NAMES: Record<PlanId, string> = { free: "Free", finals: "Finals" };

// ── Own uploads (owner, 20 Nov 2026): photos of tests/notes or a PDF, read into the student's chats ──
/** How many uploads a student can have at once, per plan. */
export const UPLOADS_ALLOWED: Record<PlanId, number> = { free: 2, finals: 30 };
/** Photos per upload (a whole test). */
export const MAX_UPLOAD_PHOTOS = 10;
/** Pages (or slides) read from one PDF, Word or PowerPoint file; longer files are refused with a message
 *  before uploading. 20 until 3 Dec 2026, when all 8 failed uploads were PDFs of 21–392 pages (owner: 100). */
export const MAX_UPLOAD_PAGES = 100;
/** One file, in MB (photos are shrunk on the phone first, so this mostly limits documents). Matches the
 *  "uploads" bucket's file_size_limit (migration 20261203000001). */
export const MAX_UPLOAD_MB = 30;
/** Web searches a student can run a day (owner, 2 Dec 2026: the chat box's "Search the web" switch, and
 *  questions asking for help beyond the slides). Each costs ~2–5 US cents; the site-wide cap is
 *  LOOKUPS_PER_DAY in lib/agent/tools.ts. Finals lowered 15 → 10 (owner, 3 Dec 2026: credit lasts ~3–4 days at $5–7 a day). */
export const WEB_SEARCHES_A_DAY: Record<PlanId, number> = { free: 3, finals: 10 };
