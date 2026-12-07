import { NextResponse } from "next/server";
import { LOOKUPS_PER_DAY, lookupsToday, lookupsTodayFor } from "@/lib/agent/tools";
import { WEB_SEARCHES_A_DAY } from "@/lib/plans/config";
import { planState } from "@/lib/plans/entitlement";
import { adminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";

// GET → the student's web searches left today, read once when a chat opens (owner, 7 Dec 2026): the Web switch
// used to learn it was used up only from a reply, so the first question past the limit still went out with the
// switch on, and another device never knew. Two counts and the plan; no AI. A failed count says nothing (null),
// and the chat keeps the switch as it was.
export async function GET() {
  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  const db = adminClient();
  try {
    const [state, mine, all] = await Promise.all([planState(db, auth.user.id, new Date()), lookupsTodayFor(db, auth.user.id), lookupsToday(db)]);
    const left = Math.max(0, WEB_SEARCHES_A_DAY[state.plan] - mine);
    const usedUp = all >= LOOKUPS_PER_DAY ? "paused" : left <= 0 ? "limit" : null;
    return NextResponse.json({ left, usedUp }, { headers: { "Cache-Control": "no-store" } });
  } catch {
    return NextResponse.json({ left: null, usedUp: null }, { headers: { "Cache-Control": "no-store" } });
  }
}
