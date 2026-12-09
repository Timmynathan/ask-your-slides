import { NextResponse } from "next/server";
import { emailProblem } from "@/lib/auth/allowed";
import { normalizeEmail } from "@/lib/auth/email";
import { adminClient } from "@/lib/supabase/admin";

// GET ?email=…&since=<ms> → {bounced}: did an email to this address bounce since the code was asked for?
// The code screen asks every few seconds (owner, 30 Nov 2026: typed-wrong addresses bounced silently).
// Only PAU addresses and only the last 15 minutes, so it says nothing about anyone's older mail.
export async function GET(request: Request) {
  const url = new URL(request.url);
  const email = normalizeEmail(url.searchParams.get("email"));
  if (await emailProblem(email)) return NextResponse.json({ bounced: false });
  const since = Math.max(Number(url.searchParams.get("since")) || 0, Date.now() - 15 * 60_000);
  const { count, error } = await adminClient()
    .from("email_bounces")
    .select("id", { count: "exact", head: true })
    .eq("email", email)
    .gte("created_at", new Date(since).toISOString());
  return NextResponse.json({ bounced: !error && (count ?? 0) > 0 }, { headers: { "Cache-Control": "no-store" } });
}
