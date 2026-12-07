import { NextResponse } from "next/server";
import { z } from "zod";
import { isAdminEmail } from "@/lib/admin";
import { cleanSharedPages, setPagesShown } from "@/lib/past/clean-pages";
import { PLAN_END_DATE } from "@/lib/plans/config";
import { planState } from "@/lib/plans/entitlement";
import { adminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";

// POST /api/admin/past-shares {id, action: "approve" | "hide" | "clean" | "pages"} (owner only, 7 Dec 2026). Approve: a shared paper
// (lib/past/share.ts) becomes visible to everyone on the course (status 'ok'); if the course had no visible past
// paper before it, its sharer gets Finals until PLAN_END_DATE (source 'upload', phase 2) unless they're already on
// Finals. Hide: back to only a record ('rejected'); its sharer no longer sees it either.
// Pages (lib/past/clean-pages.ts): approve {showPages: true} also shows the cleaned page images to students;
// "pages" {show} shows or takes them down later; "clean" (re)makes the cleaned images (a few hundredths of a cent).
export const maxDuration = 120;

const Body = z.object({ id: z.string().uuid(), action: z.enum(["approve", "hide", "clean", "pages"]), showPages: z.boolean().optional(), show: z.boolean().optional() });

export async function POST(request: Request) {
  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user || !isAdminEmail(auth.user.email)) return NextResponse.json({ error: "Not found." }, { status: 404 });
  const parsed = Body.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Bad request." }, { status: 400 });
  const { id, action } = parsed.data;
  const db = adminClient();
  const { data: paper } = await db.from("past_papers").select("id, status, share, course_id, uploaded_by").eq("id", id).not("uploaded_by", "is", null).maybeSingle();
  if (!paper) return NextResponse.json({ error: "No such shared paper." }, { status: 404 });
  if (action === "clean") {
    const preview = await cleanSharedPages(db, id);
    if ("skipped" in preview) return NextResponse.json({ ok: true, message: `Not cleaned: ${preview.skipped}.` });
    return NextResponse.json({ ok: true, message: `Cleaned ${preview.pages.length} page${preview.pages.length === 1 ? "" : "s"}.` });
  }
  if (action === "pages") {
    const n = await setPagesShown(db, paper.course_id, id, !!parsed.data.show);
    return NextResponse.json({ ok: true, message: parsed.data.show ? (n ? `Students now see ${n} cleaned page${n === 1 ? "" : "s"}.` : "No cleaned pages to show.") : "Pages taken down: students see the questions only." });
  }
  const status = action === "approve" ? "ok" : "rejected";
  // The reward: decided before the status changes, so this paper doesn't count as one the course already had.
  let reward: "finals" | "already_finals" | "course_had_papers" | "plan_over" | null = null;
  if (action === "approve" && paper.status !== "ok" && paper.uploaded_by) {
    const { count } = await db.from("past_papers").select("id", { count: "exact", head: true }).eq("course_id", paper.course_id).eq("status", "ok").neq("id", id);
    if ((count ?? 0) > 0) reward = "course_had_papers";
    else if ((await planState(db, paper.uploaded_by, new Date())).plan === "finals") reward = "already_finals";
    else if (PLAN_END_DATE.getTime() <= Date.now()) reward = "plan_over";
    else {
      const { error: grant } = await db.from("entitlements").insert({ user_id: paper.uploaded_by, plan: "finals", ends_at: PLAN_END_DATE.toISOString(), source: "upload", note: `shared past paper ${id}` });
      reward = grant ? null : "finals";
      if (grant) console.error("upload reward failed", grant);
    }
  }
  const share = { ...(paper.share as object), decided: { action, by: auth.user.email, at: new Date().toISOString(), ...(reward ? { reward } : {}) } };
  const { error } = await db.from("past_papers").update({ status, share }).eq("id", id);
  if (error) return NextResponse.json({ error: "Couldn't save that." }, { status: 500 });
  const shownPages = action === "approve" && parsed.data.showPages ? await setPagesShown(db, paper.course_id, id, true) : 0;
  if (action === "hide") await setPagesShown(db, paper.course_id, id, false);
  const rewardNote =
    reward === "finals" ? " Its sharer now has Finals free (the course's first past paper)." : reward === "already_finals" ? " Its sharer was already on Finals." : "";
  return NextResponse.json({ ok: true, reward, message: action === "approve" ? `Approved: every student on the course can see it now${shownPages ? `, with ${shownPages} cleaned page${shownPages === 1 ? "" : "s"}` : ""}.${rewardNote}` : "Hidden." });
}
