import "server-only";
import { sendEmail } from "@/lib/email/send";
import { SITE } from "@/lib/email/templates";
import type { adminClient } from "@/lib/supabase/admin";

// Email alerts to the owner (owner, 3 Dec 2026: "alerts for feedback as well"), to ALERT_EMAIL (default
// hello@askyourslides.com). Resend's plan also carries the students' sign-in codes, so alerts are few:
//   payment   at once, one per payment request (they are rare and need an approval)
//   feedback  one roundup an hour, only when there is something new (general feedback, a "recommend us"
//             reason, a thumbs-down with a reason or comment), sent by the hourly job (/api/cron/emails)
//   failing   at most one an hour, when 5+ chat or upload failures were logged in the last hour
//   credit    at once, at most every six hours, when Anthropic says the credit balance is too low
//   paper     at once, one per shared past paper that passed the AI review (PAPER_ALERTS_ON)
// The API key can't read the credit balance, so "credit" fires on the first failure, not before:
// auto-reload in the Anthropic console is what keeps the app up.

type Db = ReturnType<typeof adminClient>;
export type AlertKind = "payment" | "feedback" | "failing" | "credit" | "paper";

export const ALERT_EMAIL = process.env.ALERT_EMAIL || "hello@askyourslides.com";
/** Off (owner, 3 Dec 2026): alerts share Resend's 100-a-day free limit with the sign-in codes, and students send
 *  payments on WhatsApp anyway. Failures are still logged (app_errors) for the admin page; nothing is emailed. */
export const ALERT_EMAILS_ON = false;
/** Shared past papers (owner, 7 Dec 2026: "I would approve it for everyone else to see"): rare, and each waits on
 *  the owner, so they're emailed even while the other alerts are off. */
export const PAPER_ALERTS_ON = true;
/** Failures in an hour that make a "failing" alert. */
export const FAILURES_AN_HOUR = 5;

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

/** Sends one alert. With a dedupe key, a second alert with the same key is skipped (and so is the alert
 *  if the log table isn't there yet, so a repeating one can never flood the inbox). */
export async function sendAlert(db: Db, a: { kind: AlertKind; subject: string; lines: string[]; link?: { label: string; path: string }; dedupeKey?: string }): Promise<boolean> {
  if (!ALERT_EMAILS_ON && !(a.kind === "paper" && PAPER_ALERTS_ON)) return false;
  const subject = `AskYourSlides: ${a.subject}`;
  const { error } = await db.from("admin_alerts").insert({ kind: a.kind, subject: a.subject.slice(0, 300), dedupe_key: a.dedupeKey ?? null });
  if (error && (error.code === "23505" || a.dedupeKey)) return false; // already sent, or no log to dedupe with
  const url = a.link ? `${SITE}${a.link.path}` : null;
  const text = [...a.lines, ...(url ? ["", `${a.link!.label}: ${url}`] : [])].join("\n");
  const html = `<div style="font-family:Arial,sans-serif;font-size:15px;line-height:1.5;color:#111">${a.lines.map((l) => (l ? `<p style="margin:0 0 8px">${esc(l)}</p>` : "<br>")).join("")}${url ? `<p style="margin:16px 0 0"><a href="${url}" style="color:#0b1f4d">${esc(a.link!.label)}</a></p>` : ""}</div>`;
  const sent = await sendEmail(ALERT_EMAIL, { subject, html, text }, `alert-${a.kind}`);
  if (sent.error) console.error("alert email failed", a.kind, sent.error);
  return !sent.error;
}

/** Anthropic's own words when the account is out of credit. */
export function isCreditError(e: unknown): boolean {
  const m = e instanceof Error ? `${e.message} ${(e as { responseBody?: string }).responseBody ?? ""}` : String(e);
  return /credit balance is too low|purchase credits|billing/i.test(m);
}

/** Logs a failure for the hourly check; an out-of-credit failure alerts at once (every six hours at most). */
export async function noteFailure(db: Db, area: string, e: unknown): Promise<void> {
  const message = (e instanceof Error ? e.message : String(e)).slice(0, 500);
  try {
    await db.from("app_errors").insert({ area, message });
    if (isCreditError(e)) {
      const now = new Date();
      const block = `${now.toISOString().slice(0, 10)}-${Math.floor(now.getUTCHours() / 6)}`;
      await sendAlert(db, {
        kind: "credit",
        subject: "Anthropic credit has run out, students can't get answers",
        lines: [
          "Anthropic refused a request because the credit balance is too low. Until it is topped up, chats, uploads and web searches fail.",
          "Top up (or turn on auto-reload) at console.anthropic.com, under Billing.",
          "",
          `Seen in: ${area}. Message: ${message.slice(0, 200)}`,
        ],
        dedupeKey: `credit:${block}`,
      });
    }
  } catch (err) {
    console.error("noteFailure failed", err);
  }
}

/** The hourly check (called by /api/cron/emails): a "failing" alert when failures pile up, and the
 *  feedback roundup. Never throws. */
export async function hourlyAlerts(db: Db, now = new Date()): Promise<{ failing: boolean; feedback: number }> {
  let failing = false;
  let feedback = 0;
  try {
    const hourAgo = new Date(now.getTime() - 3600_000).toISOString();
    const { data: errs } = await db.from("app_errors").select("area, message").gte("created_at", hourAgo).limit(500);
    if ((errs?.length ?? 0) >= FAILURES_AN_HOUR) {
      const byArea = new Map<string, number>();
      for (const e of errs!) byArea.set(e.area, (byArea.get(e.area) ?? 0) + 1);
      const samples = [...new Set(errs!.map((e) => e.message))].slice(0, 3);
      failing = await sendAlert(db, {
        kind: "failing",
        subject: `${errs!.length} failures in the last hour`,
        lines: [
          `In the last hour: ${[...byArea].map(([a, n]) => `${n} in ${a}`).join(", ")}.`,
          "Examples:",
          ...samples.map((s) => `- ${s.slice(0, 200)}`),
        ],
        link: { label: "Open the admin page", path: "/admin" },
        dedupeKey: `failing:${now.toISOString().slice(0, 13)}`,
      });
    }
  } catch (e) {
    console.error("failing check failed", e);
  }
  try {
    feedback = await feedbackRoundup(db, now);
  } catch (e) {
    console.error("feedback roundup failed", e);
  }
  return { failing, feedback };
}

type Who = { email: string | null; display_name: string | null; programme: string | null; level: number | null } | null;
const who = (p: Who) => (p ? `${p.display_name || p.email?.split("@")[0] || "A student"} (${[p.programme?.replace(/-/g, " "), p.level ? `${p.level} level` : null].filter(Boolean).join(", ") || "no programme"})` : "A student");

/** Feedback since the last roundup (at most the last day), in one email; nothing new, no email. */
async function feedbackRoundup(db: Db, now: Date): Promise<number> {
  const { data: last } = await db.from("admin_alerts").select("created_at").eq("kind", "feedback").order("created_at", { ascending: false }).limit(1).maybeSingle();
  const dayAgo = new Date(now.getTime() - 86_400_000).toISOString();
  const since = last?.created_at && last.created_at > dayAgo ? last.created_at : new Date(now.getTime() - 3600_000).toISOString();
  const admins = new Set((process.env.ADMIN_EMAILS ?? "").split(",").map((s) => s.trim().toLowerCase()).filter(Boolean));
  const profile = "profiles(email, display_name, programme, level)";
  const [general, nps, down] = await Promise.all([
    db.from("app_feedback").select(`message, page, created_at, ${profile}`).gte("created_at", since).order("created_at"),
    db.from("nps_responses").select(`score, reason, created_at, ${profile}`).gte("created_at", since).not("reason", "is", null).order("created_at"),
    db.from("feedback").select(`reason, comment, created_at, ${profile}`).eq("rating", -1).gte("created_at", since).order("created_at"),
  ]);
  const mine = (r: { profiles: unknown }) => !admins.has(((r.profiles as Who)?.email ?? "").toLowerCase());
  const items: string[] = [];
  for (const r of (general.data ?? []).filter(mine)) items.push(`Feedback from ${who(r.profiles as unknown as Who)}: "${String(r.message).slice(0, 400)}"`);
  for (const r of (nps.data ?? []).filter(mine)) items.push(`Rated us ${r.score}/10, ${who(r.profiles as unknown as Who)}: "${String(r.reason).slice(0, 400)}"`);
  for (const r of (down.data ?? []).filter(mine)) {
    if (!r.reason && !r.comment) continue;
    const why = { wrong: "wrong", not_in_slides: "not in my slides", too_long: "too long", other: "other" }[String(r.reason)] ?? "";
    items.push(`Thumbs down${why ? ` (${why})` : ""}, ${who(r.profiles as unknown as Who)}${r.comment ? `: "${String(r.comment).slice(0, 300)}"` : ""}`);
  }
  if (!items.length) return 0;
  await sendAlert(db, {
    kind: "feedback",
    subject: items.length === 1 ? "new feedback" : `${items.length} new pieces of feedback`,
    lines: items.flatMap((i) => [i, ""]),
    link: { label: "Open feedback on the admin page", path: "/admin" },
  });
  return items.length;
}
