import { NextResponse } from "next/server";
import { z } from "zod";
import { isAdminEmail } from "@/lib/admin";
import { PLAN_END_DATE } from "@/lib/plans/config";
import { planState } from "@/lib/plans/entitlement";
import { adminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";

// POST /api/admin/past-shares {id, action: "approve" | "hide"} (owner only, 7 Dec 2026). Approve: a shared paper
// (lib/past/share.ts) becomes visible to everyone on the course (status 'ok'); if the course had no visible past
// paper before it, its sharer gets Finals until PLAN_END_DATE (source 'upload', phase 2) unless they're already on
// Finals. Hide: back to only a record ('rejected'); its sharer no longer sees it either.
const Body = z.object({ id: z.string().uuid(), action: z.enum(["approve", "hide"]) });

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
  const rewardNote =
    reward === "finals" ? " Its sharer now has Finals free (the course's first past paper)." : reward === "already_finals" ? " Its sharer was already on Finals." : "";
  return NextResponse.json({ ok: true, reward, message: action === "approve" ? `Approved: every student on the course can see it now.${rewardNote}` : "Hidden." });
}
