import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { Suspense } from "react";
import { Workspace } from "@/components/study/workspace";
import { CourseSkeleton } from "@/components/nav/content-skeleton";
import { requireUser } from "@/lib/auth/session";
import { isPartnerId } from "@/lib/partners";
import { PAST_QUESTIONS_LIVE } from "@/lib/past/feature";
import { paperLabel, type PaperType } from "@/lib/past/map";
import { resolveCourse } from "@/lib/study/course-link";
import { planState, usageNow } from "@/lib/plans/entitlement";
import { FinalsWelcome } from "@/components/plans/finals-welcome";
import { FINALS_DAILY } from "@/lib/plans/config";
import { nextLagosMidnight } from "@/lib/plans/limits";
import { planOffer } from "@/lib/plans/offer";
import { paymentsOpen } from "@/lib/plans/manual-pay";
import { adminClient } from "@/lib/supabase/admin";
import type { ChatItem, CourseItem, MaterialItem, TopicItem } from "@/lib/study/types";

export const metadata: Metadata = { title: "Ask Your Slides" };

type Props = {
  params: Promise<{ code: string }>;
  searchParams: Promise<{ topic?: string; chat?: string; programme?: string; past?: string; ask?: string }>;
};

// Loads every course's topics and all of the student's chats in one go. Switching courses then
// happens in the browser (no server round trip, no blank screen); the URL is kept in sync.
async function Loaded({ params, searchParams }: Props) {
  const [{ code: rawCode }, sp] = await Promise.all([params, searchParams]);
  const code = rawCode.toUpperCase();
  const { supabase, user } = await requireUser();

  const [{ data: courses }, { data: profile, error: profileError }, { data: topicRows }, { data: chats }, { data: materialRows }, { count: questionCount }, { data: pulseRow }, { data: pastRows }, { data: pastPapers }] = await Promise.all([
    supabase.from("courses").select("id, code, code_confirmed, programme, department, title, sort_order, elective, premium").order("sort_order"),
    supabase.from("profiles").select("display_name, onboarded, study_partner, department, programme").eq("id", user.id).single(),
    // This course code's lectures only (every course's used to be read, and the 1,000-row cap cut them off).
    supabase.from("topics").select("id, course_id, topic_order, title, materials(count), courses!inner(code)").eq("courses.code", code).order("topic_order"),
    supabase.from("conversations").select("id, course_id, title, topic_id, updated_at").order("updated_at", { ascending: false }).limit(500),
    // Every programme's course with this code; narrowed to the chosen one below.
    supabase.from("materials").select("id, course_id, topic_id, kind, material_order, title, page_count, source_file, courses!inner(code)").eq("courses.code", code).order("material_order"),
    supabase.from("messages").select("id", { count: "exact", head: true }).eq("role", "user"),
    supabase.from("pulse_responses").select("score").maybeSingle(),
    // Past questions (PRD F10): ids only, for the Topics entry and the topic chips; the questions
    // themselves load when the student opens them.
    supabase.from("past_questions").select("id, parent_id, course_id, paper_id, courses!inner(code)").eq("courses.code", code),
    // The papers, by year, for the "Practise 2025/26 exam" buttons in the Topics panel.
    supabase.from("past_papers").select("id, course_id, session, type, courses!inner(code)").eq("courses.code", code),
  ]);
  if (profileError) throw new Error(`Couldn't load your profile: ${profileError.message}`);
  if (!profile?.onboarded || !isPartnerId(profile.study_partner) || !profile.programme) redirect("/welcome");
  // RLS returns only the student's programme + level's courses (PRD F11): another programme's
  // course is simply not found.
  const course = resolveCourse((courses ?? []) as CourseItem[], code, sp.programme, profile.department);
  if (!course) notFound();

  // Topics with no material yet stay in the manifest but aren't shown.
  const topics: TopicItem[] = (topicRows ?? [])
    .filter((t) => ((t.materials as unknown as { count: number }[])[0]?.count ?? 0) > 0)
    .map((t) => ({ id: t.id, course_id: t.course_id, order: t.topic_order, title: t.title }));

  const chatList = (chats ?? []) as ChatItem[];
  const initialChat = sp.chat ? chatList.find((c) => c.id === sp.chat && c.course_id === course.id) ?? null : null;
  const topicFromUrl = sp.topic ? topics.find((t) => t.course_id === course.id && String(t.order) === sp.topic) ?? null : null;
  // The topic links of this course's past questions only, in chunks (the whole table is ~20,000 rows
  // and the database returns at most 1,000 per request, so reading it all undercounted them).
  const leafIds = pastLeafIds(course.id, (pastRows ?? []) as PastRow[]);
  const chunks: string[][] = [];
  for (let i = 0; i < leafIds.length; i += 150) chunks.push(leafIds.slice(i, i + 150));
  // Plan limits (PRD F12): what this student can still send in this course today. Run at the same
  // time as the past-question links (one round trip instead of two).
  const db = adminClient();
  const now = new Date();
  const [topicParts, { state, plan }] = await Promise.all([
    Promise.all(chunks.map((ids) => supabase.from("question_topics").select("question_id, topic_id").in("question_id", ids))),
    planState(db, user.id, now).then(async (state) => ({
      state,
      plan: await usageNow(db, state, { userId: user.id, courseId: course.id, premium: !!course.premium, now }),
    })),
  ]);
  const pastTopics = topicParts.flatMap((r) => (r.data ?? []) as { question_id: string; topic_id: string }[]);
  const past = pastCounts(course.id, (pastRows ?? []) as PastRow[], pastTopics, (pastPapers ?? []) as PaperRow[]);
  const cap = plan.used + plan.left;
  const premiumLimited = plan.limits.course !== null;
  const dailyLeft = plan.limits.daily - plan.used;

  return (
    <>
      <Workspace
        courses={courses as CourseItem[]}
        topics={topics}
        chats={chatList}
        materials={(materialRows ?? []).filter((m) => m.course_id === course.id).map((m) => ({ id: m.id, course_id: m.course_id, topic_id: m.topic_id, kind: m.kind, material_order: m.material_order, title: m.title, page_count: m.page_count, source_file: m.source_file })) as MaterialItem[]}
        initialCourseId={course.id}
        initialTopicId={initialChat ? initialChat.topic_id : topicFromUrl?.id ?? null}
        initialChatId={initialChat?.id ?? null}
        user={{ id: user.id, email: user.email ?? "", displayName: profile?.display_name ?? null }}
        partner={profile.study_partner}
        usage={{ used: plan.used, cap }}
        plan={{
          id: plan.limits.plan,
          premiumLimited,
          binding: premiumLimited && plan.left < dailyLeft ? "premium_cap" : "daily_cap",
          resetsAt: nextLagosMidnight(now).toISOString(),
          summariesLeft: plan.limits.summaries === null ? null : Math.max(0, plan.limits.summaries - plan.summariesUsed),
          offer: { ...planOffer(now), paymentsOpen: paymentsOpen() },
        }}
        pulse={{ questions: questionCount ?? 0, answered: !!pulseRow }}
        past={past}
        initialPast={sp.past === "1" && (past.total > 0 || !PAST_QUESTIONS_LIVE) && !initialChat}
        initialAsk={!initialChat && !topicFromUrl && sp.ask?.trim() ? sp.ask.trim().slice(0, 4000) : null}
      />
      {state.welcome && <FinalsWelcome id={state.welcome.id} endsAt={state.welcome.endsAt} daily={FINALS_DAILY} trial={state.welcome.trial} kind={state.welcome.kind} />}
    </>
  );
}

type PastRow = { id: string; parent_id: string | null; course_id: string; paper_id: string | null };
type PaperRow = { id: string; course_id: string; session: string; type: PaperType };

/** The ids of a course's practised past questions (those without parts). */
function pastLeafIds(courseId: string, rows: PastRow[]): string[] {
  const mine = rows.filter((r) => r.course_id === courseId);
  const parents = new Set(mine.map((r) => r.parent_id).filter(Boolean));
  return mine.filter((r) => !parents.has(r.id)).map((r) => r.id);
}

/** Practised past questions (those without parts) of one course, in total, per topic and per paper
 *  (newest paper first; only papers with questions). */
function pastCounts(courseId: string, rows: PastRow[], qt: { question_id: string; topic_id: string }[], paperRows: PaperRow[]) {
  const mine = rows.filter((r) => r.course_id === courseId);
  const parents = new Set(mine.map((r) => r.parent_id).filter(Boolean));
  const leaves = mine.filter((r) => !parents.has(r.id));
  const ids = new Set(leaves.map((r) => r.id));
  const byTopic: Record<string, number> = {};
  for (const { question_id, topic_id } of qt) if (ids.has(question_id)) byTopic[topic_id] = (byTopic[topic_id] ?? 0) + 1;
  const perPaper = new Map<string, number>();
  for (const r of leaves) if (r.paper_id) perPaper.set(r.paper_id, (perPaper.get(r.paper_id) ?? 0) + 1);
  const papers = paperRows
    .filter((p) => p.course_id === courseId && perPaper.has(p.id))
    .sort((a, b) => b.session.localeCompare(a.session) || (a.type === "exam" ? -1 : b.type === "exam" ? 1 : a.type.localeCompare(b.type)))
    .map((p) => ({ id: p.id, label: paperLabel(p), questions: perPaper.get(p.id)! }));
  return { total: ids.size, byTopic, papers };
}

export default function StudyPage(props: Props) {
  return (
    <Suspense fallback={<CourseSkeleton />}>
      <Loaded {...props} />
    </Suspense>
  );
}
