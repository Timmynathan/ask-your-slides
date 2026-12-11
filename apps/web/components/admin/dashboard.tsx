"use client";

// /admin: the pilot at a glance, then the detail behind it, in tabs (owner, 15 Nov 2026):
//   Overview: headline numbers, daily charts, plans, feedback (every thumbs down).
//   Students: every student, newest first, searchable by email and filtered by department.
//   Answers: the latest answers with cost, speed, tools, citations, errors.
//   Courses: every course with its students and questions, grouped by department.
//   Health: error codes, slowest and most expensive answers.
// Read-only. Data: public.admin_overview() via the server. The tab is kept in the URL (?tab=).
import { NPS_TAG_LABEL } from "@/lib/feedback/nps-tags";
import { errorInfo, splitErrors } from "@/lib/admin/error-codes";
import { Activity, AlertTriangle, ChevronDown, Coins, Crown, Download, Gauge, HeartHandshake, MessageSquare, Repeat, Smile, ThumbsDown, ThumbsUp, Timer, Users, Wallet, type LucideIcon } from "lucide-react";
import { featureLabel } from "@/lib/feedback-features";
import Link from "next/link";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Logo } from "@/components/brand/logo";
import { AccountMenu } from "@/components/ui/account-menu";
import { onboardingStage, RANGES, TABS, type Overview, type RecommendStats, type Range, type StageId, type Tab } from "@/lib/admin-shared";
import { BarList, ColumnChart } from "./charts";
import type { AdminSnapshot } from "@/lib/admin/load";
import { dotLabel, useAdminAlerts, useLive } from "@/lib/admin/live";

const tz = "Africa/Lagos";
const dayFmt = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", timeZone: tz });
const timeFmt = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: tz });

const n = (v: number | null | undefined) => (v ?? 0).toLocaleString("en-GB");
const usd = (v: number | null | undefined) => {
  const x = Number(v ?? 0);
  // Two decimals from $1 up ("$4.970" read as four thousand); more only for fractions of a cent.
  return x === 0 ? "$0" : x < 0.01 ? `$${x.toFixed(4)}` : x < 1 ? `$${x.toFixed(3)}` : `$${x.toFixed(2)}`;
};
const secs = (ms: number | null | undefined) => (ms == null ? "—" : `${(ms / 1000).toFixed(1)} s`);
const pct = (a: number, b: number) => (b > 0 ? `${Math.round((100 * a) / b)}%` : "—");
const day = (iso: string) => dayFmt.format(new Date(iso + (iso.length === 10 ? "T12:00:00Z" : "")));
const when = (iso: string | null) => (iso ? timeFmt.format(new Date(iso)) : "—");

const REASON: Record<string, string> = { wrong: "Wrong", not_in_slides: "Not in my slides", too_long: "Too long", other: "Other", "no reason": "No reason given" };
const PARTNER: Record<string, string> = { tobi: "Tobi", ada: "Ada", musa: "Dr. Musa", zara: "Zara" };

/** Show stored answers readably: citation markers as [KEY], the beyond-the-slides box marked. */
function readable(text: string | null) {
  return (text ?? "")
    .replace(/\s*\[\[s:([A-Za-z0-9-]+)\]\]/g, " [$1]")
    .replace(/<general>/g, "\n┌ beyond the slides\n")
    .replace(/<\/general>/g, "\n└\n")
    .replace(/<answer>/g, "\n▸ answer (hidden until opened)\n")
    .replace(/<\/answer>/g, "\n")
    .trim();
}

function downloadCsv(name: string, rows: Record<string, unknown>[]) {
  if (!rows.length) return;
  const cols = Object.keys(rows[0]);
  const cell = (v: unknown) => {
    const s = v == null ? "" : typeof v === "object" ? JSON.stringify(v) : String(v);
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const csv = [cols.join(","), ...rows.map((r) => cols.map((c) => cell(r[c])).join(","))].join("\n");
  const url = URL.createObjectURL(new Blob([csv], { type: "text/csv" }));
  const a = Object.assign(document.createElement("a"), { href: url, download: name });
  a.click();
  URL.revokeObjectURL(url);
}

export type CourseRow = Overview["courses"][number] & { department: string };

const href = (r: Range, x: Tab) => `/admin?range=${r}${x === "overview" ? "" : `&tab=${x}`}`;

/** The small red dot on a button or tab, with a count (owner, 1 Dec 2026). */
function Dot({ n, label }: { n: number; label: string }) {
  if (n <= 0) return null;
  return (
    <span
      role="status"
      aria-label={label}
      className="absolute -right-1.5 -top-1.5 flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-red-600 px-1 text-[10.5px] font-semibold leading-none text-white ring-2 ring-page"
    >
      {dotLabel(n)}
    </span>
  );
}

export function AdminDashboard({ initial, tab: initialTab, email, emails, feedbackCsv = false }: { initial: AdminSnapshot; tab: Tab; email: string; emails: ReactNode; feedbackCsv?: boolean }) {
  const [tab, setTab] = useState<Tab>(initialTab);
  // Live (owner, 1 Dec 2026): the numbers update every minute while the page is open, and a period
  // switch shows at once from memory when it was loaded before.
  const [range, setRange] = useState<Range>(initial.range);
  const [snap, setSnap] = useState<AdminSnapshot>(initial);
  const [loadingRange, setLoadingRange] = useState(false);
  const [tick, setTick] = useState(0);
  const cache = useRef(new Map<Range, AdminSnapshot>([[initial.range, initial]]));
  const rangeRef = useRef(range);
  const load = (r: Range) =>
    fetch(`/api/admin/overview?range=${r}`, { cache: "no-store", signal: AbortSignal.timeout(30_000) })
      .then((res) => (res.ok ? (res.json() as Promise<AdminSnapshot>) : Promise.reject(new Error(String(res.status)))))
      .then((x) => {
        cache.current.set(r, x);
        if (rangeRef.current === r) setSnap(x);
        return x;
      });
  function pickRange(r: Range) {
    if (r === rangeRef.current) return;
    rangeRef.current = r;
    setRange(r);
    window.history.replaceState(null, "", href(r, tab));
    const hit = cache.current.get(r);
    if (hit) setSnap(hit);
    setLoadingRange(!hit);
    load(r)
      .catch(() => {})
      .finally(() => rangeRef.current === r && setLoadingRange(false));
  }
  // Only the period on screen updates; a period seen before shows its last copy at once when picked.
  // (The other periods are no longer loaded in the background: 1 Dec 2026, database load.)
  useLive(() => {
    setTick((x) => x + 1);
    return load(rangeRef.current);
  });
  const alerts = useAdminAlerts("Admin · Ask Your Slides");
  const { markFeedbackSeen } = alerts;
  useEffect(() => {
    if (tab === "feedback" && alerts.newFeedback.total > 0) markFeedbackSeen();
  }, [tab, alerts.newFeedback.total, markFeedbackSeen]);
  const { data, courses, plans, heardFrom, devices, recommend, appFeedback } = snap;
  const inviters = snap.inviters ?? [];
  const t = data.totals;
  // Real students' answers only: a test run's account is deleted afterwards, so its answer has no
  // student (owner, 21 Nov 2026: test runs showed up as errors).
  const studentAnswers = data.recent.filter((r) => r.student);
  const withProblems = studentAnswers.filter((r) => splitErrors(r.errors).problems.length > 0).length;
  function open(x: Tab) {
    setTab(x);
    window.history.replaceState(null, "", href(rangeRef.current, x));
    window.scrollTo({ top: 0 });
  }

  return (
    <div className="min-h-dvh bg-page text-ink">
      <header className="sticky top-0 z-20 border-b border-line/60 bg-page/90 backdrop-blur">
        <div className="mx-auto flex h-16 max-w-[1400px] items-center gap-3 px-4 sm:px-6">
          <Link href="/dashboard" aria-label="My courses" className="shrink-0 whitespace-nowrap">
            <Logo size={24} />
          </Link>
          <span className="hidden rounded-full bg-brand px-2.5 py-0.5 text-[11px] font-semibold uppercase tracking-wider text-brand-ink sm:inline">Admin</span>
          <div className="ml-auto flex items-center gap-2">
            <div className="hidden rounded-full bg-sunken p-1 sm:flex" role="group" aria-label="Period">
              {RANGES.map((r) => (
                <button
                  key={r.id}
                  type="button"
                  onClick={() => pickRange(r.id)}
                  aria-pressed={range === r.id}
                  className={`rounded-full px-3 py-1 text-[13px] transition ${range === r.id ? "bg-card font-medium text-ink shadow-sm" : "text-muted hover:text-ink"}`}
                >
                  {r.label}
                </button>
              ))}
            </div>
            <Link href="/admin/payments" className="relative rounded-full bg-brand px-4 py-2 text-sm font-medium text-brand-ink transition hover:bg-navy-hover">
              Payments
              <Dot n={alerts.pendingPayments} label={`${alerts.pendingPayments} waiting for approval`} />
            </Link>
            <Link href="/admin/past-shares" className="relative rounded-full px-4 py-2 text-sm text-ink ring-1 ring-line-strong transition hover:bg-sunken">
              Shared papers
              <Dot n={alerts.pendingShares} label={`${alerts.pendingShares} shared papers waiting`} />
            </Link>
            <Link href="/admin/promo" className="hidden rounded-full px-4 py-2 text-sm sm:inline-flex text-ink ring-1 ring-line-strong transition hover:bg-sunken">
              Promo codes
            </Link>
            {/* The feedback form's answers as a spreadsheet (FEEDBACK_FORM=1). */}
            {feedbackCsv && (
              <a href="/api/admin/feedback-survey" download className="hidden rounded-full px-4 py-2 text-sm sm:inline-flex text-ink ring-1 ring-line-strong transition hover:bg-sunken">
                Feedback CSV
              </a>
            )}
            <AccountMenu user={{ email, displayName: null }} />
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-[1400px] space-y-8 px-4 pb-24 pt-6 sm:px-6 sm:pt-8">
        {/* Title and tabs: a quiet underline tab bar (owner, 28 Nov 2026: "don't overdo it"). */}
        <div>
          <h1 className="font-heading text-[26px] font-medium tracking-tight text-ink sm:text-[30px]">Admin</h1>
          <p className="mt-0.5 text-[13px] text-muted">
            {loadingRange ? (
              <>Loading {RANGES.find((r) => r.id === range)?.label.toLowerCase()}…</>
            ) : (
              <>
                {RANGES.find((r) => r.id === snap.range)?.label} · from {when(data.from)} ·{" "}
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" aria-hidden />
                  live, updated {when(data.generated_at)} (WAT)
                </span>
              </>
            )}
          </p>
          <div className="mt-5 overflow-x-auto border-b border-line" role="tablist" aria-label="Dashboard sections">
            <div className="flex min-w-max gap-6">
              {TABS.map((x) => (
                <button
                  key={x.id}
                  type="button"
                  role="tab"
                  id={`tab-${x.id}`}
                  aria-selected={tab === x.id}
                  aria-controls={`panel-${x.id}`}
                  onClick={() => open(x.id)}
                  className={`-mb-px whitespace-nowrap border-b-2 pb-2.5 pt-1 text-[14.5px] transition ${tab === x.id ? "border-brand font-medium text-ink" : "border-transparent text-muted hover:text-ink"}`}
                >
                  {x.label}
                  {x.id === "feedback" && alerts.newFeedback.total > 0 && (
                    <span role="status" aria-label={`${alerts.newFeedback.total} new`} className="ml-1.5 inline-flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-red-600 px-1 align-[1px] text-[10.5px] font-semibold leading-none text-white">
                      {dotLabel(alerts.newFeedback.total)}
                    </span>
                  )}
                  {x.id === "health" && withProblems > 0 && <span className="ml-1.5 rounded-full bg-red-50 px-1.5 text-xs text-red-800">{withProblems}</span>}
                </button>
              ))}
            </div>
          </div>
        </div>

        {tab === "overview" && (
          <div role="tabpanel" id="panel-overview" aria-labelledby="tab-overview" className="space-y-14">

        {/* Overview */}
        <section id="overview" className="scroll-mt-24 space-y-6">
          {/* The four numbers that matter most, large (owner, 25 Nov 2026: "important metrics should be super readable"). */}
          <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
            <Hero icon={Users} label="Students signed up" value={n(t.students_signed_up)} sub={`${n(t.new_students)} new in this period · ${n(t.students_onboarded)} onboarded`} />
            <Hero icon={Activity} label="Active students" value={n(t.active_students)} sub="asked a question or practised past questions" />
            <Hero icon={MessageSquare} label="Questions asked" value={n(t.questions)} sub={`${n(t.answers)} answers given`} />
            <Hero icon={Wallet} label="Revenue" value={`₦${n(plans.revenueNaira)}`} sub={`${n(plans.paid)} Finals sold · ${n(plans.pending)} waiting for approval`} tone="brand" />
          </div>

          <div className="grid gap-4 lg:grid-cols-3">
            <MetricGroup title="Students">
              <Tile icon={Repeat} label="Regular students" value={t.regular_students != null ? n(t.regular_students) : "—"} sub="studied on 3+ different days" />
              <Tile icon={Crown} label="On Finals now" value={n(plans.activeFinals.manual + plans.activeFinals.comp + plans.activeFinals.promo)} sub={`${n(plans.activeFinals.manual)} paid · ${n(plans.activeFinals.promo)} promo · ${n(plans.activeFinals.comp)} comp`} />
              <Tile icon={Smile} label="Is it helping? (1–5)" value={t.helping_avg != null ? String(t.helping_avg) : "—"} sub={`${n(t.helping_n)} answers`} tone={t.helping_avg == null ? "plain" : t.helping_avg >= 4 ? "good" : t.helping_avg < 3 ? "bad" : "plain"} />
              <Tile icon={HeartHandshake} label="Recommend score" value={recommend.nps != null ? `${recommend.nps > 0 ? "+" : ""}${recommend.nps}` : "—"} sub={`${n(recommend.students)} students answered`} tone={recommend.nps == null ? "plain" : recommend.nps >= 30 ? "good" : recommend.nps < 0 ? "bad" : "plain"} />
            </MetricGroup>
            <MetricGroup title="Speed and quality">
              <Tile icon={Timer} label="Time to first word" value={secs(t.avg_ttft_ms)} sub="average" tone={(t.avg_ttft_ms ?? 0) > 6000 ? "warn" : "good"} />
              <Tile icon={Gauge} label="Slowest 5% of answers" value={secs(t.p95_latency_ms)} sub="full answer" tone={(t.p95_latency_ms ?? 0) > 30000 ? "warn" : "plain"} />
              <Tile
                icon={AlertTriangle}
                label="Answers with problems"
                value={pct(withProblems, studentAnswers.length)}
                sub={`${n(withProblems)} of the latest ${n(studentAnswers.length)}`}
                tone={studentAnswers.length === 0 ? "plain" : withProblems / studentAnswers.length > 0.05 ? "bad" : "good"}
              />
            </MetricGroup>
            <MetricGroup title="AI cost">
              <Tile icon={Coins} label="Cost in this period" value={usd(t.cost_usd)} sub={`${usd(t.cost_per_answer)} per answer`} />
              <Tile icon={Users} label="Cost per active student" value={usd(t.active_students ? t.cost_usd / t.active_students : 0)} sub="in this period" />
            </MetricGroup>
          </div>

          <div className="grid gap-4 lg:grid-cols-3">
            <Card title="Questions per day">
              <ColumnChart label="Questions per day" points={data.daily.map((d) => ({ x: day(d.day), y: d.questions, tip: `questions · ${day(d.day)}` }))} format={(v) => n(Math.round(v))} />
            </Card>
            <Card title="Active students per day">
              <ColumnChart label="Active students per day" points={data.daily.map((d) => ({ x: day(d.day), y: d.active, tip: `students · ${day(d.day)}` }))} format={(v) => n(Math.round(v))} />
            </Card>
            <Card title="Cost per day (USD)">
              <ColumnChart label="Cost per day" points={data.daily.map((d) => ({ x: day(d.day), y: Number(d.cost_usd), tip: `· ${day(d.day)}` }))} format={usd} />
            </Card>
          </div>

          <div className="grid items-start gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <Card title="Is this helping you study? (1–5)">
              <BarList rows={data.helping.map((h) => ({ label: `${h.score} ${h.score === 1 ? "· not really" : h.score === 5 ? "· a lot" : ""}`, n: h.n }))} />
            </Card>
            <Card title="Study partners chosen">
              <BarList rows={data.partners.map((p) => ({ label: PARTNER[p.partner] ?? p.partner, n: p.n }))} />
            </Card>
            <Card title="Departments">
              <BarList rows={data.departments.map((d) => ({ label: d.department, n: d.n }))} />
            </Card>
            <Card title="How they found us (sign-ups in this period)">
              <BarList rows={heardFrom} />
            </Card>
          </div>

          {/* Invite links (owner, 1 Dec 2026): all time, best first. */}
          <Card title="Top inviters (all time)">
            <Table
              compact
              empty="No one has joined through an invite link yet."
              head={["Student", "Code", "Friends joined", "Friends on Finals", "Their payments"]}
              rows={inviters.map((v) => [v.name ? `${v.name} · ${v.email}` : v.email, v.code, n(v.joined), n(v.paid), `₦${n(v.revenueNaira)}`])}
            />
          </Card>

          <Recommend data={recommend} />

          <div className="space-y-3">
            <p className="text-sm text-muted">
              Devices · {n(devices.students)} students seen in this period (recorded since 23 Nov 2026). A student who uses a phone and a laptop counts in both.
            </p>
            <div className="grid items-start gap-4 sm:grid-cols-2 xl:grid-cols-3">
              <Card title="Kind of device">
                <BarList rows={devices.kinds} />
              </Card>
              <Card title="Operating system">
                <BarList rows={devices.systems} />
              </Card>
              <Card title="Browser">
                <BarList rows={devices.browsers} />
              </Card>
            </div>
          </div>
        </section>

          </div>
        )}

        {tab === "feedback" && (
          <div role="tabpanel" id="panel-feedback" aria-labelledby="tab-feedback" className="space-y-10">
            <RecommendAnswers rows={recommend.responses} newSince={alerts.newSince} />
            <GeneralFeedback rows={appFeedback} newSince={alerts.newSince} />
            <Feedback data={data} newSince={alerts.newSince} />
          </div>
        )}

        {tab === "students" && (
          <div role="tabpanel" id="panel-students" aria-labelledby="tab-students">
            <Students data={data} />
          </div>
        )}

        {tab === "answers" && (
          <div role="tabpanel" id="panel-answers" aria-labelledby="tab-answers">
            <Answers range={range} tick={tick} />
          </div>
        )}

        {tab === "emails" && (
          <div role="tabpanel" id="panel-emails" aria-labelledby="tab-emails">
            {emails}
          </div>
        )}

        {tab === "courses" && (
          <div role="tabpanel" id="panel-courses" aria-labelledby="tab-courses">
            <Courses courses={courses} />
          </div>
        )}

        {tab === "health" && (
          <div role="tabpanel" id="panel-health" aria-labelledby="tab-health">
        {/* Health */}
        <section id="health" className="scroll-mt-24 space-y-4">
          <SectionTitle title="Health" note="Slow or expensive answers, and what went wrong." />
          <div className="grid items-start gap-4 lg:grid-cols-3">
            <Card title="What the server fixed or flagged">
              <BarList rows={data.error_codes.map((e) => ({ label: `${errorInfo(e.code).flag ? "" : errorInfo(e.code).problem ? "Problem: " : "Fixed: "}${errorInfo(e.code).label}`, n: e.n }))} />
              <p className="mt-3 text-xs text-muted">&ldquo;Fixed&rdquo; happened before the student saw the answer. Counts include test runs.</p>
            </Card>
            <Card title="Slowest answers" className="lg:col-span-2">
              <Table
                compact
                head={["When", "Course", "Question", "Total", "First word", "Cost"]}
                rows={data.slowest.map((s) => [when(s.created_at), s.course ?? "—", <Clip key="q" text={s.question} />, secs(s.latency_ms), secs(s.ttft_ms), usd(s.cost_usd)])}
              />
            </Card>
          </div>
          <Card title="Most expensive answers">
            <Table
              compact
              head={["When", "Course", "Question", "Cost", "Tokens in", "Tokens out"]}
              rows={data.costliest.map((s) => [when(s.created_at), s.course ?? "—", <Clip key="q" text={s.question} />, usd(s.cost_usd), n(s.input_tokens), n(s.output_tokens)])}
            />
          </Card>
        </section>

          </div>
        )}
      </main>
    </div>
  );
}

/** Every course, grouped by department (busiest first), with who's asking and what it costs. */
function Courses({ courses }: { courses: CourseRow[] }) {
  const [active, setActive] = useState(false);
  const groups = useMemo(() => {
    const by = new Map<string, CourseRow[]>();
    for (const c of courses) if (!active || c.questions > 0) by.set(c.department, [...(by.get(c.department) ?? []), c]);
    return [...by.entries()]
      .map(([department, rows]) => ({
        department,
        rows: [...rows].sort((a, b) => b.questions - a.questions),
        questions: rows.reduce((s, c) => s + c.questions, 0),
        cost: rows.reduce((s, c) => s + Number(c.cost_usd), 0),
      }))
      .sort((a, b) => b.questions - a.questions || a.department.localeCompare(b.department));
  }, [courses, active]);
  const asked = courses.filter((c) => c.questions > 0).length;
  return (
    <section className="space-y-4">
      <SectionTitle
        title="Courses"
        note={`${asked} of ${courses.length} courses had questions in this period. Students are counted per course, so one student can appear in several.`}
        action={
          <div className="flex gap-1.5">
            <Chip on={!active} onClick={() => setActive(false)}>
              All courses
            </Chip>
            <Chip on={active} onClick={() => setActive(true)}>
              With questions
            </Chip>
          </div>
        }
      />
      {groups.length === 0 && <Empty>No questions in this period.</Empty>}
      {groups.map((g) => (
        <div key={g.department} className="overflow-hidden rounded-xl bg-card ring-1 ring-line">
          <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-line px-4 py-3">
            <h3 className="text-[15px] font-semibold">{g.department}</h3>
            <p className="text-xs tabular-nums text-muted">
              {n(g.questions)} questions · {usd(g.cost)}
            </p>
          </div>
          <Table
            compact
            head={["Course", "Students", "Questions", "Cost", "Up", "Down", "Thumbs up"]}
            rows={g.rows.map((c) => [
              <span key="c" className={c.questions ? "text-ink" : "text-muted"}>
                <span className="font-medium">{c.code.replace(/^([A-Z]+)/, "$1 ")}</span> <span className="text-muted">{c.title}</span>
              </span>,
              n(c.students),
              n(c.questions),
              usd(c.cost_usd),
              n(c.thumbs_up),
              n(c.thumbs_down),
              pct(c.thumbs_up, c.thumbs_up + c.thumbs_down),
            ])}
          />
        </div>
      ))}
    </section>
  );
}

export interface AppFeedbackRow {
  id: string;
  createdAt: string;
  message: string;
  sentiment: "good" | "bad" | null;
  features: string[];
  page: string | null;
  email: string;
}

/** Messages from the Feedback button (owner, 20 Nov 2026), newest first. */
/** The recommend-us card (0-10): who would tell a friend about us. */
function Recommend({ data }: { data: RecommendStats }) {
  const share = (k: number) => (data.students ? `${Math.round((100 * k) / data.students)}%` : "—");
  return (
    <div className="space-y-3">
      <p className="text-sm text-muted">
        Would you recommend us to a friend? (0–10) · {n(data.students)} students answered in this period (asked since 23 Nov 2026). A student who answered twice counts once, with their latest score.
      </p>
      <div className="grid gap-4 lg:grid-cols-3">
        <Card title="Recommend score">
          <p className="text-[32px] font-normal tabular-nums tracking-tight text-ink">{data.nps == null ? "—" : data.nps > 0 ? `+${data.nps}` : String(data.nps)}</p>
          <p className="mt-1 text-xs leading-snug text-muted">
            The share who gave 9–10 minus the share who gave 0–6. Runs from −100 to +100; anything above 0 means more fans than critics. Average score {data.average ?? "—"} of 10.
          </p>
          <dl className="mt-4 space-y-2 text-sm">
            <div className="flex justify-between"><dt className="text-ink">Fans (9 or 10)</dt><dd className="tabular-nums text-muted">{n(data.promoters)} · {share(data.promoters)}</dd></div>
            <div className="flex justify-between"><dt className="text-ink">Neutral (7 or 8)</dt><dd className="tabular-nums text-muted">{n(data.passives)} · {share(data.passives)}</dd></div>
            <div className="flex justify-between"><dt className="text-ink">Critics (0 to 6)</dt><dd className="tabular-nums text-muted">{n(data.detractors)} · {share(data.detractors)}</dd></div>
          </dl>
        </Card>
        <Card title="Students per exact score">
          <BarList rows={data.scores.filter((s) => s.n > 0).map((s) => ({ label: `${s.score} out of 10`, n: s.n }))} />
        </Card>
        <Card title="Latest answers">
          {data.responses.length === 0 ? (
            <p className="text-sm text-muted">Nobody yet.</p>
          ) : (
            <ul className="space-y-3">
              {data.responses.slice(0, 6).map((r, i) => (
                <li key={i} className="flex items-start gap-3 text-sm">
                  <span className="w-12 shrink-0 tabular-nums font-medium text-ink">{r.score}/10</span>
                  <span className="min-w-0">
                    <span className="block truncate text-ink">{r.name ?? r.email}</span>
                    {r.tags.length > 0 && <span className="block text-muted">{r.tags.map((t) => NPS_TAG_LABEL[t] ?? t).join(" · ")}</span>}
                    {r.reason && <span className="block text-muted">{r.reason.length > 120 ? `${r.reason.slice(0, 120)}…` : r.reason}</span>}
                  </span>
                </li>
              ))}
            </ul>
          )}
          {data.responses.length > 6 && <p className="mt-3 text-xs text-muted">Everyone is in the Feedback tab.</p>}
        </Card>
      </div>
      <Card title="Why they scored (one-tap reasons, since 7 Dec 2026)">
        {data.reasons.every((r) => r.free + r.finals === 0) ? (
          <p className="text-sm text-muted">No reasons tapped yet in this period.</p>
        ) : (
          <div className="grid gap-6 md:grid-cols-3">
            {(["low", "mid", "high"] as const).map((band) => (
              <div key={band}>
                <p className="mb-2 text-xs font-medium uppercase tracking-wide text-muted">{band === "low" ? "Critics (0–6): what let them down" : band === "mid" ? "Neutral (7–8): what would make it a 10" : "Fans (9–10): what they like most"}</p>
                <ul className="space-y-1.5 text-sm">
                  {data.reasons
                    .filter((r) => r.band === band)
                    .sort((a, b) => b.free + b.finals - (a.free + a.finals))
                    .map((r) => (
                      <li key={r.id} className="flex items-baseline justify-between gap-3">
                        <span className={r.free + r.finals ? "text-ink" : "text-muted"}>{r.label}</span>
                        <span className="shrink-0 tabular-nums text-muted">
                          <span className="font-medium text-ink">{r.free + r.finals}</span> · Free {r.free} · Finals {r.finals}
                        </span>
                      </li>
                    ))}
                </ul>
              </div>
            ))}
          </div>
        )}
      </Card>
    </div>
  );
}

/** Feedback that came in after the owner last opened the Feedback tab. */
const isNew = (at: string, since: string | null) => !!since && Date.parse(at) > Date.parse(since);
function NewPill() {
  return <span className="rounded-full bg-red-600 px-2 py-0.5 text-[11px] font-semibold text-white">New</span>;
}

function RecommendAnswers({ rows, newSince }: { rows: RecommendStats["responses"]; newSince: string | null }) {
  return (
    <section className="space-y-4">
      <SectionTitle title="Would you recommend us? (0–10)" note="Every answer in this period: who gave it, their exact score and the reason they wrote (if any). Newest first." />
      {rows.length === 0 ? (
        <Empty>Nothing yet.</Empty>
      ) : (
        <ul className="divide-y divide-line overflow-hidden rounded-xl bg-card ring-1 ring-line">
          {rows.map((r) => (
            <li key={`${r.createdAt}-${r.email}`} className="flex items-start gap-4 px-5 py-4">
              <span className="w-14 shrink-0 text-lg tabular-nums text-ink">{r.score}/10</span>
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2 text-xs text-muted">
                  {isNew(r.createdAt, newSince) && <NewPill />}
                  {r.name && <span className="font-medium text-ink">{r.name}</span>}
                  <span>{r.email}</span>
                  <span>· {new Date(r.createdAt).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Africa/Lagos" })}</span>
                </div>
                {r.tags.length > 0 && (
                  <div className="mt-1.5 flex flex-wrap gap-1.5">
                    {r.tags.map((t) => (
                      <span key={t} className="rounded-full bg-sunken px-2.5 py-0.5 text-xs text-ink">{NPS_TAG_LABEL[t] ?? t}</span>
                    ))}
                  </div>
                )}
                <p className={`mt-1 whitespace-pre-wrap text-sm ${r.reason ? "text-ink" : "text-muted"}`}>{r.reason ?? (r.tags.length ? "No words written." : "No reason given.")}</p>
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function GeneralFeedback({ rows, newSince }: { rows: AppFeedbackRow[]; newSince: string | null }) {
  return (
    <section className="space-y-4">
      <SectionTitle title="General feedback" note="From the Feedback button in the app. Newest first; the last 50." />
      {rows.length === 0 ? (
        <Empty>Nothing yet.</Empty>
      ) : (
        <ul className="divide-y divide-line overflow-hidden rounded-xl bg-card ring-1 ring-line">
          {rows.map((r) => (
            <li key={r.id} className="px-5 py-4">
              <div className="flex flex-wrap items-center gap-2 text-xs text-muted">
                {isNew(r.createdAt, newSince) && <NewPill />}
                <span>{new Date(r.createdAt).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Africa/Lagos" })}</span>
                <span>· {r.email}</span>
                {r.page && <span>· {r.page}</span>}
                {r.sentiment && (
                  <span className={`rounded-full px-2 py-0.5 font-medium ${r.sentiment === "good" ? "bg-emerald-50 text-emerald-800" : "bg-red-50 text-red-800"}`}>
                    {r.sentiment === "good" ? "Good" : "Bad"}
                  </span>
                )}
                {r.features.map((f) => (
                  <span key={f} className="rounded-full bg-sunken px-2 py-0.5 text-ink">
                    {featureLabel(f)}
                  </span>
                ))}
              </div>
              <p className="mt-1.5 whitespace-pre-wrap text-sm text-ink">{r.message}</p>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function Feedback({ data, newSince }: { data: Overview; newSince: string | null }) {
  const [reason, setReason] = useState<string | null>(null);
  const items = data.thumbs_down.filter((f) => !reason || (f.reason ?? "no reason") === reason);
  return (
    <section id="feedback" className="scroll-mt-24 space-y-4">
      <SectionTitle title="Answers rated down" note="Every thumbs down on an answer in this period, newest first, with the question and the full answer." />
      <div className="grid gap-4 lg:grid-cols-3">
        <Card title="Why answers got a thumbs down">
          <BarList rows={data.reasons.map((r) => ({ label: REASON[r.reason] ?? r.reason, n: r.n }))} />
        </Card>
        <div className="lg:col-span-2">
          <div className="mb-3 flex flex-wrap gap-1.5">
            <Chip on={!reason} onClick={() => setReason(null)}>
              All ({data.thumbs_down.length})
            </Chip>
            {data.reasons.map((r) => (
              <Chip key={r.reason} on={reason === r.reason} onClick={() => setReason(r.reason)}>
                {REASON[r.reason] ?? r.reason} ({r.n})
              </Chip>
            ))}
          </div>
          {items.length === 0 ? (
            <Empty>No thumbs down in this period.</Empty>
          ) : (
            <ul className="space-y-2">
              {items.map((f) => (
                <li key={`${f.created_at}-${f.student}`}>
                  <details className="group rounded-xl bg-card px-4 py-3 ring-1 ring-line">
                    <summary className="flex cursor-pointer list-none flex-wrap items-baseline gap-x-3 gap-y-1">
                      {isNew(f.created_at, newSince) && <NewPill />}
                      <span className="rounded-full bg-red-50 px-2 py-0.5 text-xs text-red-800">{REASON[f.reason ?? "no reason"] ?? f.reason}</span>
                      <span className="min-w-0 flex-1 truncate text-[15px]">{f.question ?? "(question not logged)"}</span>
                      <span className="text-xs text-muted">
                        {f.course ?? "—"} · {when(f.created_at)}
                      </span>
                    </summary>
                    <div className="mt-3 space-y-2 text-sm">
                      {f.comment && <p className="rounded-xl bg-page px-3 py-2">“{f.comment}”</p>}
                      <p className="text-xs text-muted">
                        {f.student ?? "deleted account"} · {usd(f.cost_usd)} · {secs(f.latency_ms)}
                      </p>
                      <pre className="max-h-96 overflow-auto whitespace-pre-wrap rounded-xl bg-sunken/50 p-3 font-sans text-[13.5px] leading-relaxed">{readable(f.answer)}</pre>
                    </div>
                  </details>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </section>
  );
}

function Answers({ range, tick }: { range: Range; tick: number }) {
  // One page at a time from /api/admin/answers: every student answer in the period, with the
  // filter and search applied to all of them (owner, 21 Nov 2026).
  // Opens on "All" (owner, 28 Nov 2026; was "Needs attention" from 23 Nov).
  const [filter, setFilter] = useState<"attention" | "all" | "down" | "errors" | "slow">("all");
  const [q, setQ] = useState("");
  const [query, setQuery] = useState(""); // the search, once typing pauses
  const [page, setPage] = useState(1);
  const [result, setResult] = useState<{ rows: Overview["recent"]; total: number; pages: number } | null>(null);
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    const t = setTimeout(() => {
      setQuery(q);
      setPage(1);
    }, 350);
    return () => clearTimeout(t);
  }, [q]);
  useEffect(() => {
    let live = true;
    const t = setTimeout(() => {
      setLoading(true);
      fetch(`/api/admin/answers?range=${range}&page=${page}&filter=${filter}&q=${encodeURIComponent(query)}`)
        .then((r) => (r.ok ? r.json() : Promise.reject(new Error())))
        .then((d) => live && setResult(d))
        .catch(() => live && setResult({ rows: [], total: 0, pages: 1 }))
        .finally(() => live && setLoading(false));
    }, 0);
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [range, page, filter, query]);
  // Live: the same page again every minute, quietly (no "Loading…", a failed try keeps what's shown).
  useEffect(() => {
    if (!tick) return;
    fetch(`/api/admin/answers?range=${range}&page=${page}&filter=${filter}&q=${encodeURIComponent(query)}`)
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error())))
      .then((d) => setResult(d))
      .catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tick]);
  const items = result?.rows ?? [];
  return (
    <section id="answers" className="scroll-mt-24 space-y-4">
      <SectionTitle
        title="Answers"
        note={result ? `${n(result.total)} students' answers in this period (test runs hidden). Open one to read it in full.` : "Loading…"}
        action={<DownloadButton onClick={() => downloadCsv("answers.csv", items.map(({ answer, ...r }) => ({ ...r, answer: readable(answer) })))} />}
      />
      <div className="flex flex-wrap items-center gap-1.5">
        {(
          [
            ["all", "All"],
            ["attention", "Needs attention"],
            ["down", "Thumbs down"],
            ["errors", "With problems"],
            ["slow", "Slower than 15 s"],
          ] as const
        ).map(([id, label]) => (
          <Chip
            key={id}
            on={filter === id}
            onClick={() => {
              setFilter(id);
              setPage(1);
            }}
          >
            {label}
          </Chip>
        ))}
        <input
          type="search"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Search questions, courses, students"
          aria-label="Search answers"
          className="ml-auto h-9 w-full rounded-lg bg-card px-3 text-sm ring-1 ring-line outline-none focus:ring-2 focus:ring-pau-200 sm:w-72"
        />
      </div>
      {loading && !items.length ? (
        <Empty>Loading answers…</Empty>
      ) : items.length === 0 ? (
        <Empty>No answers match.</Empty>
      ) : (
        <ul className="space-y-1.5">
          {items.map((r) => (
            <li key={r.id}>
              <details className="rounded-xl bg-card px-4 py-2.5 ring-1 ring-line">
                <summary className="flex cursor-pointer list-none flex-wrap items-baseline gap-x-3 gap-y-1">
                  <span className="grid w-5 place-items-center text-muted" aria-label={r.rating === 1 ? "thumbs up" : r.rating === -1 ? "thumbs down" : "not rated"}>
                    {r.rating === 1 ? <ThumbsUp size={14} absoluteStrokeWidth strokeWidth={1.5} aria-hidden /> : r.rating === -1 ? <ThumbsDown size={14} absoluteStrokeWidth strokeWidth={1.5} className="text-red-700" aria-hidden /> : "·"}
                  </span>
                  <span className="min-w-0 flex-1 truncate text-[15px]">{r.question}</span>
                  {(r.reasons ?? []).map((why) => (
                    <span key={why} className="rounded-full bg-amber-50 px-2 py-0.5 text-xs text-amber-900 dark:bg-amber-950 dark:text-amber-200">
                      {why}
                    </span>
                  ))}
                  {(() => {
                    const { problems, flags, fixes } = splitErrors(r.errors);
                    return flags.length > 0 ? (
                      <span className="rounded-full bg-rose-100 px-2 py-0.5 text-xs font-medium text-rose-900 dark:bg-rose-950 dark:text-rose-200" title="The student may be in distress: read this one">Wellbeing</span>
                    ) : problems.length > 0 ? (
                      <span className="rounded-full bg-red-50 px-2 py-0.5 text-xs text-red-800">{problems.length} problem{problems.length > 1 ? "s" : ""}</span>
                    ) : fixes > 0 ? (
                      <span className="rounded-full bg-sunken px-2 py-0.5 text-xs text-muted" title="Fixed before the student saw the answer">{fixes} fixed</span>
                    ) : null;
                  })()}
                  <span className="text-xs tabular-nums text-muted">
                    {r.course ?? "—"} · {usd(r.cost_usd)} · {secs(r.latency_ms)} · {when(r.created_at)}
                  </span>
                </summary>
                <div className="mt-3 space-y-2 text-sm">
                  <p className="text-xs text-muted">
                    {r.student ?? "deleted account"} · first word {secs(r.ttft_ms)} · {n(r.input_tokens)} in / {n(r.output_tokens)} out tokens · {r.cited} slides cited
                    {r.invalid_citations ? ` · ${r.invalid_citations} invalid citations removed` : ""} · tools: {r.tools.join(", ") || "none"}
                  </p>
                  {r.errors.length > 0 && (
                    <ul className="space-y-1 rounded-xl bg-page px-3 py-2 text-xs">
                      {r.errors.map((e, i) => (
                        <li key={i} className={errorInfo(e.code).problem ? "text-red-800" : errorInfo(e.code).flag ? "text-rose-900 dark:text-rose-200" : "text-muted"}>
                          <span className="font-medium">{errorInfo(e.code).flag ? "" : errorInfo(e.code).problem ? "Problem: " : "Fixed: "}{errorInfo(e.code).label}</span>
                          {e.detail ? <span className="text-muted"> · {e.detail}</span> : null}
                        </li>
                      ))}
                    </ul>
                  )}
                  <pre className="max-h-96 overflow-auto whitespace-pre-wrap rounded-xl bg-sunken/50 p-3 font-sans text-[13.5px] leading-relaxed">{readable(r.answer) || "(no answer text: the turn failed)"}</pre>
                  <ReplayCaseButton row={r} />
                </div>
              </details>
            </li>
          ))}
        </ul>
      )}
      {result && result.pages > 1 && (
        <nav className="flex items-center justify-center gap-2 pt-2" aria-label="Pages of answers">
          <button type="button" disabled={page <= 1 || loading} onClick={() => setPage((p) => p - 1)} className="rounded-full px-4 py-2 text-sm ring-1 ring-line transition hover:bg-sunken disabled:opacity-40">
            Previous
          </button>
          <span className="px-2 text-sm text-muted">
            Page {page} of {result.pages}
          </span>
          <button type="button" disabled={page >= result.pages || loading} onClick={() => setPage((p) => p + 1)} className="rounded-full px-4 py-2 text-sm ring-1 ring-line transition hover:bg-sunken disabled:opacity-40">
            Next
          </button>
        </nav>
      )}
    </section>
  );
}

/** Copies the answer as a replay case (data/evals/replay-cases.json), so a bad answer becomes a check
 *  that proves the fix (owner, 23 Nov 2026). Paste it into that file and fill in must / mustNot. */
function ReplayCaseButton({ row }: { row: Overview["recent"][number] }) {
  const [copied, setCopied] = useState(false);
  if (!row.asked_at) return null;
  const asked = row.asked_at;
  const caseJson = () =>
    JSON.stringify(
    {
      id: Number(String(Date.now()).slice(-6)),
      student: "Student",
      when: asked.slice(0, 16),
      question: row.question,
      what: (row.reasons ?? []).join("; ") || "describe what a good answer does",
      must: [],
      mustNot: [],
    },
    null,
    1,
  );
  return (
    <button
      type="button"
      onClick={() => {
        void navigator.clipboard.writeText(caseJson()).then(() => {
          setCopied(true);
          setTimeout(() => setCopied(false), 2000);
        });
      }}
      className="rounded-full px-3 py-1.5 text-xs ring-1 ring-line transition hover:bg-sunken"
      title="For data/evals/replay-cases.json: the replay check re-asks it on the live site"
    >
      {copied ? "Copied" : "Copy as replay case"}
    </button>
  );
}

// Onboarding stages, in order, each with a colour dot (owner, 27 Nov 2026).
const STAGES: { id: StageId; short: string; dot: string; text: string }[] = [
  { id: "code", short: "No code entered", dot: "bg-amber-500", text: "text-amber-800" },
  { id: "setup", short: "Didn't start setup", dot: "bg-orange-500", text: "text-orange-800" },
  { id: "partner", short: "Stopped at study partner", dot: "bg-rose-500", text: "text-rose-800" },
  { id: "quiet", short: "No question yet", dot: "bg-sky-500", text: "text-sky-800" },
  { id: "active", short: "Active", dot: "bg-emerald-500", text: "text-emerald-800" },
];

function Students({ data }: { data: Overview }) {
  // Its own tab (owner, 21 Nov 2026): newest sign-up first; search by email or name, filter by department.
  // 27 Nov 2026: cards with the full email and where each student stopped, filterable by that stage.
  const [q, setQ] = useState("");
  const [dept, setDept] = useState("");
  const [stage, setStage] = useState<StageId | "">("");
  const all = useMemo(() => data.students.map((s) => ({ ...s, stage: onboardingStage(s) })), [data.students]);
  const departments = useMemo(() => [...new Set(all.map((s) => s.department).filter(Boolean))].sort() as string[], [all]);
  const counts = useMemo(() => Object.fromEntries(STAGES.map((st) => [st.id, all.filter((s) => s.stage.id === st.id).length])), [all]);
  const rows = useMemo(
    () =>
      all
        .filter((s) => (!q.trim() || `${s.email} ${s.name ?? ""}`.toLowerCase().includes(q.trim().toLowerCase())) && (!dept || s.department === dept) && (!stage || s.stage.id === stage))
        .sort((a, b) => b.joined.localeCompare(a.joined)),
    [all, q, dept, stage],
  );
  const csv = rows.map((s) => ({
    name: s.name ?? "",
    email: s.email,
    stage: s.stage.label,
    department: s.department ?? "",
    microsoft: s.signin?.microsoft ? "yes" : "no",
    code_sent: s.signin?.codeSentAt ?? "",
    last_sign_in: s.signin?.lastSignIn ?? "",
    questions_in_period: s.questions,
    questions_all_time: s.questions_all_time,
    cost_usd: s.cost_usd,
    helping: s.helping ?? "",
    partner: s.partner ? PARTNER[s.partner] ?? s.partner : "",
    last_active: s.last_active ?? "",
    joined: s.joined,
  }));

  return (
    <section id="students" className="scroll-mt-24 space-y-4">
      <SectionTitle
        title="Students"
        note={`${n(rows.length)} of ${n(all.length)} students, newest first. Questions and cost are for the selected period; the rest is all-time.`}
        action={<DownloadButton onClick={() => downloadCsv("students.csv", csv)} />}
      />

      {/* Where students are in getting started: tap one to see only those students. */}
      <div className="flex flex-wrap gap-1.5">
        <Chip on={stage === ""} onClick={() => setStage("")}>
          All <span className="ml-1 opacity-60">{n(all.length)}</span>
        </Chip>
        {STAGES.map((st) => (
          <Chip key={st.id} on={stage === st.id} onClick={() => setStage(stage === st.id ? "" : st.id)}>
            <span className={`mr-1.5 inline-block h-2 w-2 rounded-full ${st.dot}`} aria-hidden />
            {st.short} <span className="ml-1 opacity-60">{n(counts[st.id])}</span>
          </Chip>
        ))}
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <input
          type="search"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Search by email or name"
          aria-label="Search students"
          className="h-9 w-full rounded-lg bg-card px-3 text-sm ring-1 ring-line outline-none focus:ring-2 focus:ring-pau-200 sm:w-72"
        />
        {/* Own arrow, inset from the edge (owner, 1 Dec 2026: the browser's arrow touched the outline). */}
        <div className="relative w-full sm:w-60">
        <select
          value={dept}
          onChange={(e) => setDept(e.target.value)}
          aria-label="Filter by department"
          className="h-9 w-full appearance-none rounded-lg bg-card pl-3 pr-9 text-sm ring-1 ring-line outline-none focus:ring-2 focus:ring-pau-200"
        >
          <option value="">All departments</option>
          {departments.map((d) => (
            <option key={d} value={d}>
              {d}
            </option>
          ))}
        </select>
        <ChevronDown size={16} strokeWidth={1.6} className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-muted" aria-hidden />
        </div>
      </div>

      {/* One line per student (owner, 28 Nov 2026: a list again, compact, about 15 on the first screen). */}
      {rows.length === 0 ? (
        <Empty>No students match.</Empty>
      ) : (
        <div className="overflow-x-auto rounded-xl bg-card ring-1 ring-line">
          <table className="w-full min-w-[980px] text-left text-[13.5px]">
            <thead>
              <tr className="whitespace-nowrap border-b border-line bg-tint/60 text-[11.5px] font-semibold uppercase tracking-wider text-muted">
                <th className="px-4 py-2">Name</th>
                <th className="px-4 py-2">Email</th>
                <th className="px-4 py-2">Where they are</th>
                <th className="px-4 py-2">Department</th>
                <th className="px-4 py-2 text-right">Questions</th>
                <th className="px-4 py-2 text-right">All time</th>
                <th className="px-4 py-2 text-right">Cost</th>
                <th className="px-4 py-2">Last active</th>
                <th className="px-4 py-2">Joined</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((s) => {
                const st = STAGES.find((x) => x.id === s.stage.id)!;
                const detail =
                  s.stage.id === "code" && s.signin?.codeSentAt
                    ? `last code sent ${when(s.signin.codeSentAt)}`
                    : s.signin?.lastSignIn
                      ? `last signed in ${when(s.signin.lastSignIn)}`
                      : "";
                return (
                  <tr key={s.email} className="border-t border-line/70 first:border-t-0 hover:bg-tint/50">
                    <td className="max-w-[12rem] truncate px-4 py-2 font-medium text-ink" title={s.name ?? undefined}>
                      {s.name ?? <span className="font-normal text-muted">—</span>}
                    </td>
                    {/* The full email, never cut short; one click selects it to copy. */}
                    <td className="whitespace-nowrap px-4 py-2 text-ink/80">
                      <span className="select-all">{s.email}</span>
                      {s.signin?.microsoft && <span className="ml-2 rounded bg-sunken px-1.5 py-0.5 text-[10.5px] text-muted" title="Has signed in with Microsoft">MS</span>}
                    </td>
                    <td className="whitespace-nowrap px-4 py-2" title={[s.stage.label, detail].filter(Boolean).join(" · ")}>
                      <span className={`inline-flex items-center gap-1.5 ${st.text}`}>
                        <span className={`h-2 w-2 rounded-full ${st.dot}`} aria-hidden />
                        {s.stage.id === "active" ? s.stage.label : st.short}
                      </span>
                    </td>
                    <td className="max-w-[11rem] truncate px-4 py-2 text-muted" title={s.department ?? undefined}>{s.department ?? "—"}</td>
                    <td className="px-4 py-2 text-right tabular-nums">{n(s.questions)}</td>
                    <td className="px-4 py-2 text-right tabular-nums">{n(s.questions_all_time)}</td>
                    <td className="px-4 py-2 text-right tabular-nums">{usd(s.cost_usd)}</td>
                    <td className="whitespace-nowrap px-4 py-2 text-muted">{when(s.last_active)}</td>
                    <td className="whitespace-nowrap px-4 py-2 text-muted">{when(s.joined)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}


/** PRD F12: what Finals is earning, who referred it, and which limits push students to the sheet. */
// ── small pieces ───────────────────────────────────────────

type Tone = "plain" | "good" | "warn" | "bad" | "brand";
const TONE: Record<Tone, { icon: string; value: string }> = {
  plain: { icon: "bg-pau-50 text-brand", value: "text-ink" },
  brand: { icon: "bg-brand text-brand-ink", value: "text-ink" },
  good: { icon: "bg-emerald-50 text-emerald-700", value: "text-ink" },
  warn: { icon: "bg-amber-50 text-amber-700", value: "text-amber-800" },
  bad: { icon: "bg-red-50 text-red-700", value: "text-red-700" },
};

/** A headline number: big, bold, tabular, with an icon. */
function Hero({ icon: Icon, label, value, sub, tone = "plain" }: { icon: LucideIcon; label: string; value: string; sub?: string; tone?: Tone }) {
  return (
    <div className="rounded-xl bg-card p-5 ring-1 ring-line sm:p-6">
      <div className="flex items-center gap-2.5">
        <span className={`grid h-9 w-9 shrink-0 place-items-center rounded-xl ${TONE[tone].icon}`}>
          <Icon size={18} absoluteStrokeWidth strokeWidth={1.75} aria-hidden />
        </span>
        <p className="text-[14px] font-medium text-muted">{label}</p>
      </div>
      <p className={`mt-4 text-[28px] font-semibold leading-none tracking-tight tabular-nums sm:text-[42px] ${TONE[tone].value}`}>{value}</p>
      {sub && <p className="mt-2.5 text-[13px] leading-snug text-muted">{sub}</p>}
    </div>
  );
}

/** A labelled group of smaller numbers, one card. */
function MetricGroup({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="rounded-xl bg-card p-5 ring-1 ring-line">
      <h3 className="mb-1 text-[13px] font-semibold uppercase tracking-wider text-muted">{title}</h3>
      <div className="divide-y divide-line/70">{children}</div>
    </div>
  );
}

function Tile({ icon: Icon, label, value, sub, tone = "plain" }: { icon: LucideIcon; label: string; value: string; sub?: string; tone?: Tone }) {
  return (
    <div className="flex items-center gap-3 py-3">
      <span className={`grid h-8 w-8 shrink-0 place-items-center rounded-lg ${TONE[tone].icon}`}>
        <Icon size={16} absoluteStrokeWidth strokeWidth={1.75} aria-hidden />
      </span>
      <div className="min-w-0 flex-1">
        <p className="text-[14px] text-ink">{label}</p>
        {sub && <p className="text-[12.5px] leading-snug text-muted">{sub}</p>}
      </div>
      <p className={`text-[24px] font-semibold tabular-nums tracking-tight ${TONE[tone].value}`}>{value}</p>
    </div>
  );
}

/** Each step's count, its share of everyone who signed up, and how many stopped at that step. */

function Card({ title, children, className = "" }: { title: string; children: React.ReactNode; className?: string }) {
  return (
    <div className={`rounded-xl bg-card p-5 ring-1 ring-line ${className}`}>
      <h3 className="mb-4 text-[14px] font-semibold text-ink">{title}</h3>
      {children}
    </div>
  );
}

function SectionTitle({ title, note, action }: { title: string; note?: string; action?: React.ReactNode }) {
  return (
    <div className="mb-3 flex flex-wrap items-end justify-between gap-2">
      <div>
        <h2 className="font-heading text-[20px] font-medium tracking-tight text-ink">{title}</h2>
        {note && <p className="mt-0.5 text-[13px] text-muted">{note}</p>}
      </div>
      {action}
    </div>
  );
}

function Table({ head, rows, compact = false, empty = "Nothing yet." }: { head: string[]; rows: React.ReactNode[][]; compact?: boolean; empty?: string }) {
  if (rows.length === 0) return <Empty>{empty}</Empty>;
  return (
    <div className={`overflow-x-auto ${compact ? "" : "rounded-xl bg-card ring-1 ring-line"}`}>
      <table className="w-full text-left text-[13.5px]">
        <thead>
          <tr className="bg-tint/60 text-[11.5px] font-semibold uppercase tracking-wider text-muted">
            {head.map((h, i) => (
              <th key={h} className={`whitespace-nowrap px-4 py-2 ${numericColumn(rows, i) ? "text-right" : ""}`}>
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i} className="border-t border-line/70 hover:bg-tint/50">
              {r.map((c, j) => (
                <td key={j} className={`whitespace-nowrap px-4 py-2 ${j === 0 ? "text-muted" : ""} ${numericColumn(rows, j) ? "text-right tabular-nums" : ""}`}>
                  {c}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** A column of numbers, money or durations: right-aligned so the digits line up. */
function numericColumn(rows: React.ReactNode[][], j: number) {
  const cells = rows.map((r) => r[j]).filter((c) => typeof c === "string" || typeof c === "number");
  return cells.length > 0 && cells.length === rows.length && cells.every((c) => /^[\s$₦—\-+]*[\d.,]+\s*(s|%|k)?$|^—$/.test(String(c)));
}

function Clip({ text }: { text: string }) {
  return (
    <span className="block max-w-[14rem] truncate text-left sm:max-w-[20rem] 2xl:max-w-[28rem]" title={text}>
      {text}
    </span>
  );
}

function Chip({ on, onClick, children }: { on: boolean; onClick(): void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={on}
      className={`inline-flex items-center rounded-full px-3 py-1 text-[13px] transition active:scale-95 ${on ? "bg-navy text-white" : "bg-card text-ink ring-1 ring-line hover:bg-sunken"}`}
    >
      {children}
    </button>
  );
}

function DownloadButton({ onClick }: { onClick(): void }) {
  return (
    <button type="button" onClick={onClick} className="inline-flex items-center gap-1.5 rounded-lg bg-card px-3 py-1.5 text-[13px] text-ink ring-1 ring-line-strong transition hover:bg-sunken active:scale-95">
      <Download size={15} absoluteStrokeWidth strokeWidth={1.5} aria-hidden />
      Download CSV
    </button>
  );
}

function Empty({ children }: { children: React.ReactNode }) {
  return <p className="rounded-xl bg-card px-4 py-6 text-center text-sm text-muted ring-1 ring-line">{children}</p>;
}
