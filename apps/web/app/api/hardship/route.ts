import { NextResponse } from "next/server";
import { z } from "zod";
import { PLAN_END_DATE } from "@/lib/plans/config";
import { planState } from "@/lib/plans/entitlement";
import { REASON_MAX, submitRequest } from "@/lib/plans/hardship";
import { adminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";

// POST /api/hardship {reason} → {outcome, message}
// "Can't afford Finals?" (owner, 5 Dec 2026): records the student's note for the owner to approve or
// decline in /admin/payments. This NEVER grants Finals by itself.

const Body = z.object({ reason: z.string().max(REASON_MAX * 2) });

const MESSAGES = {
  sent: "Thanks. We read every request and will reply here soon.",
  already_sent: "You've already sent a request. We'll reply here soon.",
  full: "All the free places have been given out. Sorry we couldn't help this time.",
  too_short: "Tell us a little more (a sentence or two).",
} as const;

export async function POST(request: Request) {
  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user?.email) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  const parsed = Body.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Bad request." }, { status: 400 });
  const now = new Date();
  if (now >= PLAN_END_DATE) return NextResponse.json({ error: "Finals for this semester has ended." }, { status: 410 });
  const db = adminClient();
  if ((await planState(db, auth.user.id, now)).plan === "finals") return NextResponse.json({ error: "You already have Finals." }, { status: 409 });
  const outcome = await submitRequest(db, { id: auth.user.id, email: auth.user.email }, parsed.data.reason);
  const status = outcome === "sent" || outcome === "already_sent" ? 200 : outcome === "full" ? 409 : 400;
  return NextResponse.json({ outcome, message: MESSAGES[outcome] }, { status });
}
