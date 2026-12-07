import { NextResponse } from "next/server";
import { z } from "zod";
import { PAST_QUESTIONS_LIVE } from "@/lib/past/feature";
import { createClient } from "@/lib/supabase/server";
import { pastAccess, pastPlan } from "@/lib/past/access";
import { FREE_PRACTICE_PER_COURSE } from "@/lib/plans/config";
import { logLimitEvent, planState } from "@/lib/plans/entitlement";
import { adminClient } from "@/lib/supabase/admin";

// GET /api/past?course=<uuid> → one course's past papers and questions, without answers (PRD F10).
// Read as the student: RLS returns only reviewed papers, and the answer columns are not granted.

const Query = z.object({ course: z.string().uuid() });

export async function GET(request: Request) {
  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  if (!PAST_QUESTIONS_LIVE) return NextResponse.json({ error: "Past questions are coming soon." }, { status: 404 });
  const parsed = Query.safeParse(Object.fromEntries(new URL(request.url).searchParams));
  if (!parsed.success) return NextResponse.json({ error: "Which course?" }, { status: 400 });
  const course = parsed.data.course;

  // Finals only (PRD F12, owner 14 Nov 2026): a Free student gets nothing from this route, so the
  // questions never reach their browser. The UI shows the "Lock in Finals" card instead. Programmes
  // with very few papers are open to everyone (FREE_PAST_PROGRAMMES).
  const db = adminClient();
  const plan = await pastPlan(db, course, (await planState(db, auth.user.id, new Date())).plan);
  // Papers this student shared (lib/past/share.ts): always theirs to practise, and on Free the only ones sent.
  const shared = ((await db.from("past_papers").select("id, status").eq("course_id", course).eq("uploaded_by", auth.user.id).in("status", ["pending", "ok"])).data ?? []) as { id: string; status: string }[];
  const mineOnly = plan !== "finals" && FREE_PRACTICE_PER_COURSE === 0;
  if (mineOnly && !shared.length) {
    await logLimitEvent(db, { userId: auth.user.id, feature: "past", plan, courseId: course });
    // 200, not 403: being on Free is a normal state (no console error), and no question is sent.
    return NextResponse.json({ locked: true, code: "past", plan });
  }
  const sharedIds = shared.map((p) => p.id);

  const [papers, questions, attempts] = await Promise.all([
    (mineOnly ? supabase.from("past_papers").select("id, session, type, code_on_paper, instructions, duration, total_marks, status").in("id", sharedIds) : supabase.from("past_papers").select("id, session, type, code_on_paper, instructions, duration, total_marks, status").eq("course_id", course)),
    (mineOnly
      ? supabase.from("past_questions").select("id, paper_id, origin, number, parent_id, section, text, marks, type, options, relevance, repeat_group, sort_order").in("paper_id", sharedIds)
      : supabase.from("past_questions").select("id, paper_id, origin, number, parent_id, section, text, marks, type, options, relevance, repeat_group, sort_order").eq("course_id", course)
    ).order("sort_order"),
    supabase.from("practice_attempts").select("question_id, score, max_score, revealed_only, created_at").order("created_at", { ascending: false }).limit(500),
  ]);
  const failed = papers.error ?? questions.error ?? attempts.error;
  if (failed) return NextResponse.json({ error: "Couldn't load past questions." }, { status: 500 });

  const ids = (questions.data ?? []).map((q) => q.id);
  // In chunks: a long course's ids make one request too long, and each answer holds at most 1,000 rows.
  const parts = await Promise.all(
    Array.from({ length: Math.ceil(ids.length / 150) }, (_, i) => supabase.from("question_topics").select("question_id, topic_id").in("question_id", ids.slice(i * 150, i * 150 + 150))),
  );
  if (parts.some((p) => p.error)) return NextResponse.json({ error: "Couldn't load past questions." }, { status: 500 });
  const topics = { data: parts.flatMap((p) => p.data ?? []) };

  // Latest attempt per question of this course, for the ✓ marks in practice.
  const mine = new Set(ids);
  const latest: Record<string, { score: number | null; max: number | null; revealed: boolean }> = {};
  for (const a of attempts.data ?? []) {
    if (mine.has(a.question_id) && !latest[a.question_id]) {
      latest[a.question_id] = { score: a.score, max: a.max_score, revealed: a.revealed_only };
    }
  }

  // What this student may practise (PRD F12); enforced again in /api/past/attempt.
  const access = mineOnly ? { plan: "finals" as const, freeQuestions: [], freeLimit: 0 } : await pastAccess(db, auth.user.id, course, plan);

  return NextResponse.json({
    access,
    // "mine": shared by this student; "waiting": still only theirs until the owner approves it.
    papers: (papers.data ?? []).map(({ status, ...p }) => ({ ...p, mine: sharedIds.includes(p.id), waiting: status === "pending" })),
    mineOnly,
    questions: (questions.data ?? []).map((q) => ({ ...q, marks: q.marks == null ? null : Number(q.marks) })),
    questionTopics: topics.data,
    attempts: latest,
  });
}
