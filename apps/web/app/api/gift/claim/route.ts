import { NextResponse } from "next/server";
import { z } from "zod";
import { CLAIM_MESSAGES, claimPass, cleanPassCode } from "@/lib/plans/gifts";
import { adminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";

// POST /api/gift/claim {code} → {outcome, message}
// A friend claims a gift pass (owner, 5 Dec 2026). claim_gift_pass decides everything in one locked
// step: one claim per pass, one gift per student, never for someone already on Finals.

const Body = z.object({ code: z.string().max(32) });

export async function POST(request: Request) {
  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  const parsed = Body.safeParse(await request.json().catch(() => null));
  const code = parsed.success ? cleanPassCode(parsed.data.code) : null;
  if (!code) return NextResponse.json({ outcome: "unknown", message: CLAIM_MESSAGES.unknown }, { status: 400 });
  const outcome = await claimPass(adminClient(), code, auth.user.id);
  const ok = outcome === "claimed" || outcome === "already_yours";
  return NextResponse.json({ outcome, message: CLAIM_MESSAGES[outcome] }, { status: ok ? 200 : outcome === "unknown" ? 404 : 409 });
}
