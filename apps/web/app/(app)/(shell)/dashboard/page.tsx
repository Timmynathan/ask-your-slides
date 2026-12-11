import { ContentSkeleton } from "@/components/nav/content-skeleton";
import { firstMaterial } from "@/lib/study/material-kind";
import type { MaterialItem } from "@/lib/study/types";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { Dashboard, type DashboardCourse } from "@/components/dashboard/dashboard";
import { requireUser } from "@/lib/auth/session";
import { isPartnerId } from "@/lib/partners";
import { countMain, courseName, LIMITED_MAIN_MATERIALS, shownCode } from "@/lib/study/course-code";
import { courseHref } from "@/lib/study/course-link";
import { planState } from "@/lib/plans/entitlement";
import { giftFor, giftPopupDue, giftUntil } from "@/lib/plans/gifts";
import { GiftPopup } from "@/components/plans/gift-popup";
import { referralClaimed, referralFor } from "@/lib/plans/referral";
import { FinalsWelcome } from "@/components/plans/finals-welcome";
import { EXAMS_START, FINALS_DAILY, FREE_PAST_PROGRAMMES, GIFTS_ON, REFERRALS_ON } from "@/lib/plans/config";
import { finalsPrice, lagosDay, limitsFor } from "@/lib/plans/limits";
import { currentStreak } from "@/lib/study/streak";
import { adminClient } from "@/lib/supabase/admin";
import { feedbackFormOn, surveyBannerDue, type SurveyRow } from "@/lib/feedback/survey";

export const metadata: Metadata = { title: "My courses · Ask Your Slides" };

// Dates are formatted here, in Lagos time, so server and browser render the same text.
const day = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", timeZone: "Africa/Lagos" });

async function Loaded() {
  const { supabase, user } = await requireUser();
  const [{ data: allCourses }, { data: profile, error: profileError }, { data: chats }, { data: enrolments }, { data: removals }] = await Promise.all([
    supabase.from("courses").select("id, code, code_confirmed, programme, level, title, department, sort_order, elective, premium, materials(kind)").order("sort_order"),
    supabase.from("profiles").select("display_name, onboarded, study_partner, programme, level").eq("id", user.id).single(),
    supabase.from("conversations").select("id, course_id, title, topic_id, updated_at").order("updated_at", { ascending: false }).limit(500),
    // Extra courses the student added (retakes, extras). Missing before the migration: then none.
    supabase.from("course_enrollments").select("course_id"),
    // Own-level courses the student removed (carryovers). Missing before the migration: then none.
    supabase.from("course_removals").select("course_id"),
  ]);
  const removed = new Set(((removals ?? []) as { course_id: string }[]).map((r) => r.course_id));
  const added = new Set(((enrolments ?? []) as { course_id: string }[]).map((r) => r.course_id));
  // A failed read is an error, not "new student": never bounce an onboarded student back to Welcome.
  if (profileError) throw new Error(`Couldn't load your profile: ${profileError.message}`);
  if (!profile?.onboarded || !isPartnerId(profile.study_partner) || !profile.programme) redirect("/welcome");
  // RLS returns only the student's programme + level's courses (PRD F11), plus the courses they added.
  const courses = allCourses ?? [];

  // PRD F12: free questions left today on premium courses (Free students only).
  const db = adminClient();
  const now = new Date();
  const state = await planState(db, user.id, now);
  const today = lagosDay(now);
  const [{ data: daily }, { data: perCourse }] = await Promise.all([
    db.from("usage_daily").select("message_count").eq("user_id", user.id).eq("day", today).maybeSingle(),
    db.from("usage_course_daily").select("course_id, message_count").eq("user_id", user.id).eq("day", today),
  ]);
  const usedToday = (daily as { message_count: number } | null)?.message_count ?? 0;
  const usedIn = new Map(((perCourse ?? []) as { course_id: string; message_count: number }[]).map((r) => [r.course_id, r.message_count]));
  const premiumLeft = (courseId: string, premium: boolean): number | null => {
    const l = limitsFor(state.plan, { createdAt: state.createdAt, now, premium });
    if (l.course === null) return null;
    return Math.max(0, Math.min(l.daily - usedToday, l.course - (usedIn.get(courseId) ?? 0)));
  };

  const chatRows = (chats ?? []) as { id: string; course_id: string; title: string; topic_id: string | null; updated_at: string }[];
  const list: DashboardCourse[] = (courses ?? [])
    .map((c) => {
      const mine = chatRows.filter((ch) => ch.course_id === c.id); // newest first
      // An added course from another level: tagged with its level, listed after the student's own.
      const extraLevel = added.has(c.id as string) && c.level !== profile.level ? (c.level as number) : null;
      return {
        id: c.id as string,
        code: c.code as string,
        href: courseHref(c as { code: string; programme: string }, (allCourses ?? []) as { code: string; programme: string }[]),
        title: c.title as string,
        department: c.department as string,
        elective: !!c.elective,
        sortOrder: (c.sort_order as number) + (extraLevel === null ? 0 : 1_000_000 + (900 - extraLevel) * 1000),
        extraLevel,
        shownCode: shownCode(c as { code: string; code_confirmed: boolean }),
        materials: (c.materials as { kind: string }[]).length,
        limited: countMain(c.materials as { kind: string }[]) < LIMITED_MAIN_MATERIALS,
        premiumLeft: premiumLeft(c.id as string, !!c.premium),
        chats: mine.length,
        lastStudiedAt: mine[0]?.updated_at ?? null,
        lastStudied: mine[0] ? day.format(new Date(mine[0].updated_at)) : null,
      };
    })
    .filter((c) => c.materials > 0) // a course with no material yet has nothing to study
    .filter((c) => c.extraLevel !== null || !removed.has(c.id)); // removed from My courses

  // The dashboard's second speech bubble (owner, 22 Nov 2026): the course of the last chat, and a link
  // straight back into that chat.
  const lastChat = chatRows.find((ch) => list.some((c) => c.id === ch.course_id)) ?? null;
  let lastStudied: { course: string; courseHref: string; chatHref: string } | null = null;
  if (lastChat) {
    const c = (courses ?? []).find((x) => x.id === lastChat.course_id)!;
    const { data: t } = lastChat.topic_id ? await supabase.from("topics").select("topic_order").eq("id", lastChat.topic_id).maybeSingle() : { data: null };
    const all = (allCourses ?? []) as { code: string; programme: string }[];
    const extra: Record<string, string> = t ? { topic: String((t as { topic_order: number }).topic_order) } : {};
    lastStudied = {
      // The code ("CSC 402") keeps the message short enough for one line on laptops (owner, 22 Nov 2026).
      course: courseName(c as { code: string; code_confirmed: boolean; title: string }),
      courseHref: courseHref(c as { code: string; programme: string }, all),
      chatHref: courseHref(c as { code: string; programme: string }, all, { ...extra, chat: lastChat.id }),
    };
  }

  // Recent lectures (owner, 22 Nov 2026): the lectures the student was last in, newest first, each with
  // its first slide as a picture (signed, expiring URL) and a link back to exactly where they were: the
  // chat they had open, or a new chat on that lecture if they hadn't asked anything yet. Visits come
  // from topic_visits (a lecture counts once it's opened); chats cover the time before that table.
  const { data: visitRows } = await supabase.from("topic_visits").select("topic_id, chat_id, visited_at, topics(course_id)").order("visited_at", { ascending: false }).limit(40);
  const latest = new Map<string, { topic_id: string; course_id: string; chat_id: string | null; at: string }>();
  const note = (e: { topic_id: string; course_id: string; chat_id: string | null; at: string }) => {
    const cur = latest.get(e.topic_id);
    if (!cur || e.at > cur.at) latest.set(e.topic_id, e);
  };
  for (const v of (visitRows ?? []) as unknown as { topic_id: string; chat_id: string | null; visited_at: string; topics: { course_id: string } | null }[])
    if (v.topics) note({ topic_id: v.topic_id, course_id: v.topics.course_id, chat_id: v.chat_id, at: v.visited_at });
  for (const ch of chatRows) if (ch.topic_id) note({ topic_id: ch.topic_id, course_id: ch.course_id, chat_id: ch.id, at: ch.updated_at });
  const recentPlaces = [...latest.values()].filter((e) => list.some((c) => c.id === e.course_id)).sort((a, b) => b.at.localeCompare(a.at)).slice(0, 8);
  const recentLectures = await recentLectureCards(supabase, db, recentPlaces, (courses ?? []) as CourseRow[], (allCourses ?? []) as { code: string; programme: string }[]);

  // Study streak: Lagos days in a row with a question asked, ending today (or yesterday, if today has
  // none yet). The same days as the leaderboard (lib/study/streak.ts).
  const { data: asked } = await db.from("usage_daily").select("day").eq("user_id", user.id).gt("message_count", 0).order("day", { ascending: false }).limit(400);
  const days = new Set(((asked ?? []) as { day: string }[]).map((r) => r.day));
  const streak = currentStreak(days, now);

  // The gift link for students who paid (owner, 5 Dec 2026): made the first time, then counted.
  const gift = GIFTS_ON && state.source === "manual" ? await giftFor(db, user.id).catch(() => null) : null;
  // Invite 5, get Finals for Free students who haven't used it (owner, 5 Dec 2026).
  const referral = REFERRALS_ON && state.plan === "free" && !(await referralClaimed(db, user.id).catch(() => true)) ? await referralFor(db, user.id).catch(() => null) : null;

  // The feedback form's banner (owner, 11 Dec 2026), only with FEEDBACK_FORM=1: never after submitting, once more
  // 3 days after a close. Before the table exists the query fails quietly and the banner stays hidden.
  const survey = feedbackFormOn()
    ? await db.from("feedback_responses").select("submitted_at, dismiss_count, dismissed_at").eq("user_id", user.id).maybeSingle().then(({ data, error }) => (error ? false : surveyBannerDue(data as SurveyRow | null, now)), () => false)
    : false;

  return (
    <>
      <Dashboard
        surveyBanner={survey}
        lastStudied={lastStudied}
        recentLectures={recentLectures}
        streak={{ days: streak, today: days.has(today) }}
        examsInDays={Math.max(0, Math.ceil((EXAMS_START.getTime() - now.getTime()) / 86_400_000))}
        price={state.plan === "free" ? finalsPrice(now) : null}
        freePast={FREE_PAST_PROGRAMMES.includes(profile.programme as string)}
        courses={list}
        partner={profile.study_partner}
        onFinals={state.plan !== "free"}
        canInvite={!!gift || !!referral}
        user={{ id: user.id, email: user.email ?? "", displayName: profile.display_name ?? null }}
      />
      {state.welcome && <FinalsWelcome id={state.welcome.id} endsAt={state.welcome.endsAt} daily={FINALS_DAILY} trial={state.welcome.trial} kind={state.welcome.kind} />}
      {/* Invite 5, get Finals for Free students (owner, 5 Dec 2026): the same pop-up, once per device. */}
      {referral && (
        <GiftPopup
          code={`invite5-${referral.code}`}
          link={referral.link}
          message={referral.message}
          left={Math.max(0, referral.goal - referral.friends.length)}
          total={referral.goal}
          until={giftUntil()}
          text={{
            title: "Get Finals free.",
            body: `Invite ${referral.goal} coursemates to AskYourSlides. When ${referral.goal} of them sign up with your link, you get Finals free until ${giftUntil()}.`,
            foot: `${Math.min(referral.friends.length, referral.goal)}/${referral.goal} friends joined so far. It's always under Invite friends.`,
          }}
        />
      )}
      {/* The gift link pop-up (owner, 5 Dec 2026): waits until the Finals welcome has been seen on this device. */}
      {gift && giftPopupDue(state.since, now) && <GiftPopup code={gift.code} link={gift.link} message={gift.message} left={Math.max(0, gift.max - gift.friends.length)} total={gift.max} until={giftUntil()} welcomeId={state.welcome?.id ?? null} />}
    </>
  );
}

type CourseRow = { id: string; code: string; programme: string; title: string };

async function recentLectureCards(
  supabase: Awaited<ReturnType<typeof requireUser>>["supabase"],
  db: ReturnType<typeof adminClient>,
  chats: { topic_id: string; course_id: string; chat_id: string | null }[],
  courses: CourseRow[],
  all: { code: string; programme: string }[],
) {
  if (chats.length === 0) return [];
  const topicIds = chats.map((c) => c.topic_id);
  const [{ data: topics }, { data: mats }] = await Promise.all([
    supabase.from("topics").select("id, topic_order, title").in("id", topicIds),
    supabase.from("materials").select("id, course_id, topic_id, material_order, kind, title, page_count").in("topic_id", topicIds),
  ]);
  // The lecture's picture and icon come from the file that opens first (lib/study/material-kind.ts):
  // slides, else notes, else a reading or practical (owner, 23 Nov 2026: reading-only lectures showed
  // a plain book and no picture).
  const cards = chats.flatMap((ch) => {
    const t = ((topics ?? []) as { id: string; topic_order: number; title: string }[]).find((x) => x.id === ch.topic_id);
    const c = courses.find((x) => x.id === ch.course_id);
    if (!t || !c) return [];
    const first = firstMaterial((mats ?? []) as MaterialItem[], t.id);
    const order = first?.material_order;
    return [{
      id: ch.topic_id,
      title: t.title,
      course: c.title,
      href: courseHref(c, all, ch.chat_id ? { topic: String(t.topic_order), chat: ch.chat_id } : { topic: String(t.topic_order) }),
      courseId: c.id,
      kind: first?.kind ?? "slides",
      slideKey: order === undefined ? null : `${c.code}-${String(order).padStart(2, "0")}-1`,
    }];
  });
  const keys = cards.flatMap((c) => (c.slideKey ? [c.slideKey] : []));
  const { data: slides } = keys.length ? await supabase.from("slides").select("course_id, slide_key, image_path").in("slide_key", keys) : { data: [] };
  const paths = ((slides ?? []) as { course_id: string; slide_key: string; image_path: string | null }[]).filter((s) => s.image_path);
  const { data: signed } = paths.length ? await db.storage.from("slides").createSignedUrls(paths.map((s) => s.image_path!), 60 * 60) : { data: [] };
  return cards.map(({ slideKey, courseId, ...card }) => {
    const row = paths.find((s) => s.slide_key === slideKey && s.course_id === courseId);
    const url = row ? signed?.find((x) => x.path === row.image_path && !x.error)?.signedUrl ?? null : null;
    return { ...card, image: url };
  });
}

export default function DashboardPage() {
  return (
    <Suspense fallback={<ContentSkeleton />}>
      <Loaded />
    </Suspense>
  );
}
