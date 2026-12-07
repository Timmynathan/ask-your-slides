import { NextResponse } from "next/server";
import { isAdminEmail } from "@/lib/admin";
import type { AdminAlerts } from "@/lib/admin-shared";
import { adminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";

// GET /api/admin/alerts: what needs the owner's attention, for the red dots on /admin (owner, 1 Dec 2026):
// payment requests waiting for approval, and when each recent piece of feedback came in (general feedback,
// recommend-us answers, thumbs down). The browser remembers when the Feedback tab was last opened and
// counts what is newer. The admins' own feedback (tests) is left out. Owner-only; anyone else gets a 404.
const DAYS = 30;

export async function GET() {
  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user || !isAdminEmail(auth.user.email)) return NextResponse.json({ error: "Not found." }, { status: 404 });
  const db = adminClient();
  const since = new Date(Date.now() - DAYS * 86_400_000).toISOString();
  const admins = new Set((process.env.ADMIN_EMAILS ?? "").split(",").map((s) => s.trim().toLowerCase()).filter(Boolean));
  const [pending, general, recommend, down, shares] = await Promise.all([
    db.from("payment_requests").select("id", { count: "exact", head: true }).eq("status", "pending"),
    db.from("app_feedback").select("created_at, profiles(email)").gte("created_at", since).order("created_at", { ascending: false }).limit(200),
    db.from("nps_responses").select("created_at, profiles(email)").gte("created_at", since).order("created_at", { ascending: false }).limit(200),
    db.from("feedback").select("created_at, profiles(email)").eq("rating", -1).gte("created_at", since).order("created_at", { ascending: false }).limit(200),
    db.from("past_papers").select("id", { count: "exact", head: true }).eq("status", "pending"),
  ]);
  type Row = { created_at: string; profiles: { email: string } | null };
  const times = (r: { data: unknown; error: unknown }) =>
    r.error ? [] : ((r.data ?? []) as Row[]).filter((x) => !admins.has((x.profiles?.email ?? "").toLowerCase())).map((x) => x.created_at);
  const body: AdminAlerts = {
    pendingPayments: pending.error ? 0 : pending.count ?? 0,
    pendingShares: shares.error ? 0 : shares.count ?? 0,
    feedback: { general: times(general), recommend: times(recommend), thumbsDown: times(down) },
  };
  return NextResponse.json(body, { headers: { "Cache-Control": "no-store" } });
}
