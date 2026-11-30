import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { EmailsPanel } from "@/components/admin/emails-panel";
import { AdminDashboard } from "@/components/admin/dashboard";
import { isAdminEmail, rangeStart, RANGES, type Overview, type Range } from "@/lib/admin";
import { TABS, type DeviceStats, type RecommendStats, type SignInInfo, type Tab } from "@/lib/admin-shared";
import { requireUser } from "@/lib/auth/session";
import { adminClient } from "@/lib/supabase/admin";
import { FREE_DAILY } from "@/lib/plans/config";
import { planStats } from "@/lib/plans/admin-stats";
import { HEARD_FROM } from "@/lib/heard-from";

export const metadata: Metadata = { title: "Admin · Ask Your Slides", robots: { index: false, follow: false } };

/** The admin numbers, with the owner's and admins' own accounts left out of activity (migration
 *  20261121000003). Until that migration is pushed, the older function (no p_exclude) answers. */
async function loadOverview(db: ReturnType<typeof adminClient>, from: string | null) {
  const exclude = (process.env.ADMIN_EMAILS ?? "").split(",").map((s) => s.trim().toLowerCase()).filter(Boolean);
  const res = await db.rpc("admin_overview", { p_from: from, p_cap: FREE_DAILY, p_exclude: exclude });
  if (!res.error) return res;
  return db.rpc("admin_overview", { p_from: from, p_cap: FREE_DAILY });
}

type Props = { searchParams: Promise<{ range?: string; tab?: string }> };

// Owner-only. Anyone else (signed in or not) gets a plain 404: the page doesn't admit it exists.
// The data comes from public.admin_overview(), callable only with the service role.
async function Loaded({ searchParams }: Props) {
  const { user } = await requireUser();
  if (!isAdminEmail(user.email)) notFound();
  const sp = await searchParams;
  const raw = sp.range;
  const tab: Tab = TABS.some((x) => x.id === sp.tab) ? (sp.tab as Tab) : "overview";
  const range: Range = RANGES.some((r) => r.id === raw) ? (raw as Range) : "30d";
  const db = adminClient();
  const from = rangeStart(range);
  // The overview's own cap count is superseded by limit_events (PRD F12); FREE_DAILY keeps it sensible.
  const [{ data, error }, plans, courses, heardFrom, { data: appFeedbackRows }, devices, recommend] = await Promise.all([
    loadOverview(db, from),
    planStats(db, from),
    db.from("courses").select("code, department").order("sort_order"),
    heardFromCounts(db, from),
    // General feedback from the Feedback button (missing before its migration: then none).
    db.from("app_feedback").select("id, created_at, message, sentiment, features, page, profiles(email)").order("created_at", { ascending: false }).limit(50),
    deviceCounts(db, from),
    recommendStats(db, from),
  ]);
  const signin = await signInInfo(db);
  const appFeedback = ((appFeedbackRows ?? []) as unknown as { id: string; created_at: string; message: string; sentiment: "good" | "bad" | null; features: string[]; page: string | null; profiles: { email: string } | null }[]).map((r) => ({
    id: r.id,
    createdAt: r.created_at,
    message: r.message,
    sentiment: r.sentiment,
    features: r.features,
    page: r.page,
    email: r.profiles?.email ?? "",
  }));
  if (error) throw new Error(`Couldn't load the admin numbers: ${error.message}`);
  const overview = data as Overview;
  overview.students = overview.students.map((st) => ({ ...st, signin: signin.get(st.email.toLowerCase()) }));
  // admin_overview lists every course in sort_order (unique), so its rows line up with this list.
  const departments = (courses.data ?? []) as { code: string; department: string }[];
  const withDepartments = overview.courses.map((c, i) => ({ ...c, department: departments[i]?.code === c.code ? departments[i].department : "Other" }));
  return <AdminDashboard data={overview} courses={withDepartments} plans={plans} heardFrom={heardFrom} devices={devices} recommend={recommend} appFeedback={appFeedback} range={range} tab={tab} email={user.email ?? ""} emails={<EmailsPanel />} />;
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
  let q = db.from("nps_responses").select("user_id, score, reason, created_at, profiles(email, display_name)").order("created_at", { ascending: false }).limit(5000);
  if (from) q = q.gte("created_at", from);
  const { data, error } = await q;
  const rows = (error ? [] : ((data ?? []) as unknown as { user_id: string; score: number; reason: string | null; created_at: string; profiles: { email: string; display_name: string | null } | null }[])).filter(
    (r) => !exclude.has((r.profiles?.email ?? "").toLowerCase()),
  );
  const latest = new Map<string, (typeof rows)[number]>();
  for (const r of rows) if (!latest.has(r.user_id)) latest.set(r.user_id, r); // newest first
  const scores = [...latest.values()].map((r) => r.score);
  const count = (ok: (s: number) => boolean) => scores.filter(ok).length;
  const promoters = count((s) => s >= 9);
  const detractors = count((s) => s <= 6);
  return {
    students: scores.length,
    average: scores.length ? Math.round((10 * scores.reduce((a, b) => a + b, 0)) / scores.length) / 10 : null,
    nps: scores.length ? Math.round((100 * (promoters - detractors)) / scores.length) : null,
    promoters,
    passives: scores.length - promoters - detractors,
    detractors,
    scores: Array.from({ length: 11 }, (_, s) => ({ score: 10 - s, n: count((x) => x === 10 - s) })),
    responses: rows.slice(0, 200).map((r) => ({ score: r.score, reason: r.reason, email: r.profiles?.email ?? "", name: r.profiles?.display_name ?? null, createdAt: r.created_at })),
  };
}

export default function AdminPage(props: Props) {
  return (
    <Suspense fallback={<div className="min-h-dvh bg-page" />}>
      <Loaded {...props} />
    </Suspense>
  );
}
