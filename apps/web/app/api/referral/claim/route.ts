import { NextResponse } from "next/server";
import { claimReferral, REFERRAL_MESSAGES } from "@/lib/plans/referral";
import { adminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";

// POST /api/referral/claim → {outcome, message}
// Invite 5, get Finals (owner, 5 Dec 2026): claim_referral_reward counts the friends who joined through the
// student's invite link and grants Finals once when there are enough.
export async function POST() {
  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  const outcome = await claimReferral(adminClient(), auth.user.id);
  return NextResponse.json({ outcome, message: REFERRAL_MESSAGES[outcome] }, { status: outcome === "claimed" ? 200 : 409 });
}
