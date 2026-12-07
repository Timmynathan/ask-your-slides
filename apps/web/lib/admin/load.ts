import "server-only";
import { NPS_TAGS } from "@/lib/feedback/nps-tags";
import { rangeStart, type Overview, type Range } from "@/lib/admin";
import type { DeviceStats, RecommendStats, SignInInfo } from "@/lib/admin-shared";
import { adminClient } from "@/lib/supabase/admin";
import { FREE_DAILY } from "@/lib/plans/config";
import { planStats, type PlanStats } from "@/lib/plans/admin-stats";
import { HEARD_FROM } from "@/lib/heard-from";
import type { AppFeedbackRow, CourseRow } from "@/components/admin/dashboard";

// Everything /admin shows for one period, for the page's first load and for its live updates
// (GET /api/admin/overview, owner, 1 Dec 2026: the dashboard updates itself and switches period
// without reloading the page).

export interface AdminSnapshot {
  range: Range;
  data: Overview;
  courses: CourseRow[];
  plans: PlanStats;
  heardFrom: { label: string; n: number }[];
  devices: DeviceStats;
  recommend: RecommendStats;
  appFeedback: AppFeedbackRow[];
  /** Invite links, all time (owner, 1 Dec 2026): who brought how many students, and how many paid. */
  inviters: Inviter[];
}

export interface Inviter {
  name: string | null;
  email: string;
  code: string;
  joined: number;
  paid: number;
  revenueNaira: number;
}

/** Top inviters, all time. Empty until the invites migration is pushed. */
async function inviterStats(db: ReturnType<typeof adminClient>): Promise<Inviter[]> {
  const [owners, invited, paid] = await Promise.all([
    db.from("profiles").select("id, email, display_name, invite_code").not("invite_code", "is", null).limit(5000),
    db.from("profiles").select("invited_by").not("invited_by", "is", null).eq("onboarded", true).limit(5000),
    db.from("payment_requests").select("referral_code, amount_naira").eq("status", "approved").not("referral_code", "is", null).limit(5000),
  ]);
  if (owners.error || invited.error) return [];
  const joined = new Map<string, number>();
  for (const r of (invited.data ?? []) as { invited_by: string }[]) joined.set(r.invited_by, (joined.get(r.invited_by) ?? 0) + 1);
  const pay = new Map<string, { n: number; naira: number }>();
  for (const r of (paid.data ?? []) as { referral_code: string; amount_naira: number }[]) {
    const x = pay.get(r.referral_code) ?? { n: 0, naira: 0 };
    pay.set(r.referral_code, { n: x.n + 1, naira: x.naira + r.amount_naira });
  }
  return ((owners.data ?? []) as { id: string; email: string; display_name: string | null; invite_code: string }[])
    .map((o) => ({ name: o.display_name, email: o.email, code: o.invite_code, joined: joined.get(o.id) ?? 0, paid: pay.get(o.invite_code)?.n ?? 0, revenueNaira: pay.get(o.invite_code)?.naira ?? 0 }))
    .filter((o) => o.joined > 0 || o.paid > 0)
    .sort((a, b) => b.paid - a.paid || b.joined - a.joined)
    .slice(0, 50);
}

export async function loadAdminSnapshot(range: Range): Promise<AdminSnapshot> {
  const db = adminClient();
  const from = rangeStart(range);
  // The overview's own cap count is superseded by limit_events (PRD F12); FREE_DAILY keeps it sensible.
  const [{ data, error }, plans, courses, heardFrom, { data: appFeedbackRows }, devices, recommend, signin] = await Promise.all([
    loadOverview(db, from),
    planStats(db, from),
    db.from("courses").select("code, department").order("sort_order"),
    heardFromCounts(db, from),
    // General feedback from the Feedback button (missing before its migration: then none).
    db.from("app_feedback").select("id, created_at, message, sentiment, features, page, profiles(email)").order("created_at", { ascending: false }).limit(50),
    deviceCounts(db, from),
    recommendStats(db, from),
    signInInfo(db),
  ]);
  const inviters = await inviterStats(db).catch(() => []);
  if (error) throw new Error(`Couldn't load the admin numbers: ${error.message}`);
  const appFeedback = ((appFeedbackRows ?? []) as unknown as { id: string; created_at: string; message: string; sentiment: "good" | "bad" | null; features: string[]; page: string | null; profiles: { email: string } | null }[]).map((r) => ({
    id: r.id,
    createdAt: r.created_at,
    message: r.message,
    sentiment: r.sentiment,
    features: r.features,
    page: r.page,
    email: r.profiles?.email ?? "",
  }));
  const overview = data as Overview;
  overview.students = overview.students.map((st) => ({ ...st, signin: signin.get(st.email.toLowerCase()) }));
  // The page only counts problems in the latest answers (the Answers tab loads its own): the answer texts
  // were most of the download (~430 KB), so only who asked and the errors are kept.
  overview.recent = overview.recent.map((r) => ({ student: r.student, errors: r.errors }) as Overview["recent"][number]);
  // admin_overview lists every course in sort_order (unique), so its rows line up with this list.
  const departments = (courses.data ?? []) as { code: string; department: string }[];
  const withDepartments = overview.courses.map((c, i) => ({ ...c, department: departments[i]?.code === c.code ? departments[i].department : "Other" }));
  return { range, data: overview, courses: withDepartments, plans, heardFrom, devices, recommend, appFeedback, inviters };
}

/** The admin numbers, with the owner's and admins' own accounts left out of activity (migration
 *  20261121000003). Until that migration is pushed, the older function (no p_exclude) answers. */
async function loadOverview(db: ReturnType<typeof adminClient>, from: string | null) {
  const exclude = (process.env.ADMIN_EMAILS ?? "").split(",").map((s) => s.trim().toLowerCase()).filter(Boolean);
  const res = await db.rpc("admin_overview", { p_from: from, p_cap: FREE_DAILY, p_exclude: exclude });
  if (!res.error) return res;
  return db.rpc("admin_overview", { p_from: from, p_cap: FREE_DAILY });
}

/** Each account's sign-in state (owner, 27 Nov 2026: the Students tab shows where each student stopped):
 *  whether they ever entered the emailed code, when the last one was sent, Microsoft, and their programme. */
async function signInInfo(db: ReturnType<typeof adminClient>): Promise<Map<string, SignInInfo>> {
  const out = new Map<string, SignInInfo>();
  const { data: profiles } = await db.from("profiles").select("email, programme, level").limit(10000);
  const prog = new Map(((profiles ?? []) as { email: string; programme: string | null; level: number | null }[]).map((p) => [p.email.toLowerCase(), p]));
  for (let page = 1; page <= 20; page++) {
    const { data, error } = await db.auth.admin.listUsers({ page, perPage: 1000 });
    if (error) break;
    for (const u of data.users) {
      const email = (u.email ?? "").toLowerCase();
      if (!email) continue;
      const providers = ((u.app_metadata?.providers as string[] | undefined) ?? []);
      out.set(email, {
        confirmed: !!u.email_confirmed_at,
        codeSentAt: (u as { confirmation_sent_at?: string }).confirmation_sent_at ?? null,
        lastSignIn: u.last_sign_in_at ?? null,
        microsoft: providers.includes("azure"),
        programme: prog.get(email)?.programme ?? null,
        level: prog.get(email)?.level ?? null,
      });
    }
    if (data.users.length < 1000) break;
  }
  return out;
}

/** "How did you hear about us?" answers from students who signed up in the period (asked since 20 Nov 2026). */
async function heardFromCounts(db: ReturnType<typeof adminClient>, from: string | null) {
  // No answer (owner, 30 Nov 2026: "Not asked (joined earlier)" kept growing): split into who joined before the
  // question existed, who never finished sign-up (they never reached the question), and who finished without
  // an answer being saved.
  const ASKED_FROM = "2026-11-20T00:00:00+01:00";
  const count = async (id: string | null, opts: { before?: boolean; onboarded?: boolean } = {}) => {
    let q = db.from("profiles").select("id", { count: "exact", head: true });
    q = id ? q.eq("heard_from", id) : q.is("heard_from", null);
    if (from) q = q.gte("created_at", from);
    if (opts.before !== undefined) q = opts.before ? q.lt("created_at", ASKED_FROM) : q.gte("created_at", ASKED_FROM);
    if (opts.onboarded !== undefined) q = q.eq("onboarded", opts.onboarded);
    const { count: n, error } = await q;
    return error ? 0 : n ?? 0;
  };
  const rows = await Promise.all([
    ...HEARD_FROM.map(async (h) => ({ label: h.label, n: await count(h.id) })),
    count(null, { before: false, onboarded: true }).then((n) => ({ label: "Finished sign-up, no answer saved", n })),
    count(null, { before: false, onboarded: false }).then((n) => ({ label: "Didn't finish sign-up", n })),
    count(null, { before: true }).then((n) => ({ label: "Not asked (joined before 20 Nov)", n })),
  ]);
  return rows.filter((r) => r.n > 0);
}

/** Students seen on each kind of device, system and browser in the period (table user_devices, recorded
 *  since 23 Nov 2026). A student on a phone and a laptop counts once in each row. Admins are left out. */
async function deviceCounts(db: ReturnType<typeof adminClient>, from: string | null): Promise<DeviceStats> {
  const exclude = new Set((process.env.ADMIN_EMAILS ?? "").split(",").map((s) => s.trim().toLowerCase()).filter(Boolean));
  let q = db.from("user_devices").select("user_id, kind, os, browser, profiles(email)").limit(5000);
  if (from) q = q.gte("last_seen", from);
  const { data, error } = await q;
  const rows = error ? [] : ((data ?? []) as unknown as { user_id: string; kind: string; os: string; browser: string; profiles: { email: string } | null }[]);
  const kept = rows.filter((r) => !exclude.has((r.profiles?.email ?? "").toLowerCase()));
  const tally = (pick: (r: (typeof kept)[number]) => string) => {
    const by = new Map<string, Set<string>>();
    for (const r of kept) by.set(pick(r), (by.get(pick(r)) ?? new Set()).add(r.user_id));
    return [...by.entries()].map(([label, ids]) => ({ label, n: ids.size })).sort((a, b) => b.n - a.n);
  };
  const KIND: Record<string, string> = { phone: "Phone", tablet: "Tablet", laptop: "Laptop / desktop" };
  return {
    students: new Set(kept.map((r) => r.user_id)).size,
    kinds: tally((r) => KIND[r.kind] ?? r.kind),
    systems: tally((r) => r.os),
    browsers: tally((r) => r.browser),
  };
}

/** The recommend-us card (nps_responses, asked since 23 Nov 2026) in the period. A student who answered
 *  more than once counts once, with their latest score. Admins are left out. */
async function recommendStats(db: ReturnType<typeof adminClient>, from: string | null): Promise<RecommendStats> {
  const exclude = new Set((process.env.ADMIN_EMAILS ?? "").split(",").map((s) => s.trim().toLowerCase()).filter(Boolean));
  // tags since migration 20261207000001; before it's pushed, the same read without them.
  const read = (cols: string) => {
    let q = db.from("nps_responses").select(`${cols}, profiles(email, display_name)`).order("created_at", { ascending: false }).limit(5000);
    if (from) q = q.gte("created_at", from);
    return q;
  };
  let res = await read("user_id, score, reason, tags, created_at");
  if (res.error?.code === "42703" || res.error?.code === "PGRST204") res = await read("user_id, score, reason, created_at");
  const { data, error } = res;
  const rows = (error ? [] : ((data ?? []) as unknown as { user_id: string; score: number; reason: string | null; tags?: string[]; created_at: string; profiles: { email: string; display_name: string | null } | null }[])).filter(
    (r) => !exclude.has((r.profiles?.email ?? "").toLowerCase()),
  );
  const latest = new Map<string, (typeof rows)[number]>();
  for (const r of rows) if (!latest.has(r.user_id)) latest.set(r.user_id, r); // newest first
  const scores = [...latest.values()].map((r) => r.score);
  const count = (ok: (s: number) => boolean) => scores.filter(ok).length;
  const promoters = count((s) => s >= 9);
  const detractors = count((s) => s <= 6);
  // One-tap reasons: each student's latest answer, counted by their plan when they answered.
  const tagged = [...latest.values()].filter((r) => r.tags?.length);
  const finalsAt = new Map<string, { starts_at: string; ends_at: string }[]>();
  if (tagged.length) {
    const { data: ents } = await db.from("entitlements").select("user_id, starts_at, ends_at").in("user_id", [...new Set(tagged.map((r) => r.user_id))]);
    for (const e of (ents ?? []) as { user_id: string; starts_at: string; ends_at: string }[]) finalsAt.set(e.user_id, [...(finalsAt.get(e.user_id) ?? []), e]);
  }
  const reasons = Object.entries(NPS_TAGS).flatMap(([band, list]) =>
    list.map((t) => {
      const who = tagged.filter((r) => r.tags!.includes(t.id));
      const finals = who.filter((r) => (finalsAt.get(r.user_id) ?? []).some((e) => e.starts_at <= r.created_at && r.created_at < e.ends_at)).length;
      return { id: t.id, label: t.label, band: band as "low" | "mid" | "high", free: who.length - finals, finals };
    }),
  );
  return {
    students: scores.length,
    average: scores.length ? Math.round((10 * scores.reduce((a, b) => a + b, 0)) / scores.length) / 10 : null,
    nps: scores.length ? Math.round((100 * (promoters - detractors)) / scores.length) : null,
    promoters,
    passives: scores.length - promoters - detractors,
    detractors,
    scores: Array.from({ length: 11 }, (_, s) => ({ score: 10 - s, n: count((x) => x === 10 - s) })),
    reasons,
    responses: rows.slice(0, 200).map((r) => ({ score: r.score, reason: r.reason, tags: r.tags ?? [], email: r.profiles?.email ?? "", name: r.profiles?.display_name ?? null, createdAt: r.created_at })),
  };
}

