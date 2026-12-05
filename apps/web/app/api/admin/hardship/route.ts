import { NextResponse } from "next/server";
import { z } from "zod";
import { isAdminEmail } from "@/lib/admin";
import { approveHardship, declineHardship, type HardshipDecision } from "@/lib/plans/hardship";
import { adminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";

// POST /api/admin/hardship {id, action: "approve" | "decline", note?} (owner only, 5 Dec 2026)
// Approve gives Finals until PLAN_END_DATE while places are left (HARDSHIP_PLACES); decline never grants.

const Body = z.object({ id: z.string().uuid(), action: z.enum(["approve", "decline"]), note: z.string().max(500).optional() });

const MESSAGES: Record<HardshipDecision, string> = {
  approved: "Approved. Finals is on.",
  already_approved: "Already approved.",
  declined: "Declined.",
  already_declined: "Already declined.",
  not_found: "No such request.",
  full: "All places are used. Raise HARDSHIP_PLACES in lib/plans/config.ts to approve more.",
  already_finals: "This student is already on Finals.",
  plan_over: "PLAN_END_DATE has passed: set the new date in lib/plans/config.ts first.",
};

export async function POST(request: Request) {
  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user || !isAdminEmail(auth.user.email)) return NextResponse.json({ error: "Not found." }, { status: 404 });
  const parsed = Body.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Bad request." }, { status: 400 });
  const { id, action, note } = parsed.data;
  const admin = auth.user.email!.toLowerCase();
  const db = adminClient();
  const outcome = action === "approve" ? await approveHardship(db, id, admin) : await declineHardship(db, id, note ?? null, admin);
  const ok = action === "approve" ? outcome === "approved" || outcome === "already_approved" : outcome === "declined" || outcome === "already_declined";
  return NextResponse.json({ outcome, message: MESSAGES[outcome] }, { status: ok ? 200 : outcome === "not_found" ? 404 : 409 });
}
