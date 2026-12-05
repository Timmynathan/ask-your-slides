import { NextResponse } from "next/server";
import { z } from "zod";
import { CLAIM_MESSAGES, claimGift, cleanGiftCode } from "@/lib/plans/gifts";
import { adminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";

// POST /api/gift/claim {code} → {outcome, message}
// A friend claims a gift link (owner, 5 Dec 2026). claim_gift_link decides everything in one locked
// step: up to 2 friends per link, only students who have never had Finals, once each.

const Body = z.object({ code: z.string().max(32) });

export async function POST(request: Request) {
  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  const parsed = Body.safeParse(await request.json().catch(() => null));
  const code = parsed.success ? cleanGiftCode(parsed.data.code) : null;
  if (!code) return NextResponse.json({ outcome: "unknown", message: CLAIM_MESSAGES.unknown }, { status: 400 });
  const outcome = await claimGift(adminClient(), code, auth.user.id);
  const ok = outcome === "claimed" || outcome === "already_yours";
  return NextResponse.json({ outcome, message: CLAIM_MESSAGES[outcome] }, { status: ok ? 200 : outcome === "unknown" ? 404 : 409 });
}
