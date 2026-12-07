import { NextResponse } from "next/server";
import { inviteFor } from "@/lib/plans/invite";
import { adminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";

// GET → what the student can share, for the invite pop-up (owner, 7 Dec 2026: "Invite friends" while studying
// shouldn't take them away from the chat). { invite: null } when they have nothing to share.
export async function GET() {
  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  const invite = await inviteFor(adminClient(), auth.user.id).catch(() => null);
  return NextResponse.json({ invite }, { headers: { "Cache-Control": "no-store" } });
}
