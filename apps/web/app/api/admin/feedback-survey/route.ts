import { isAdminEmail } from "@/lib/admin";
import { surveyCsv } from "@/lib/feedback/survey";
import { adminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";

// GET /api/admin/feedback-survey → feedback-responses-YYYY-MM-DD.csv: every submitted answer to the feedback form
// (owner only; anyone else gets a plain 404). The "Feedback CSV" button on /admin links here.
export async function GET() {
  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user || !isAdminEmail(auth.user.email)) return new Response("Not found.", { status: 404 });

  const db = adminClient();
  const rows: Record<string, unknown>[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await db
      .from("feedback_responses")
      .select("user_id, programme, level, plan, helped, top_feature, preferred_mode, would_upload, finals_worth, missing, next_semester, contact, submitted_at")
      .not("submitted_at", "is", null)
      .order("submitted_at", { ascending: true })
      .range(from, from + 999);
    if (error) return new Response("Couldn't read the answers.", { status: 500 });
    rows.push(...(data ?? []));
    if (!data || data.length < 1000) break;
  }
  // The account email beside each answer, so the owner can tell who wrote it.
  const userIds = [...new Set(rows.map((r) => r.user_id as string))];
  const emails = new Map<string, string>();
  for (let i = 0; i < userIds.length; i += 200) {
    const { data } = await db.from("profiles").select("id, email").in("id", userIds.slice(i, i + 200));
    for (const p of (data ?? []) as { id: string; email: string | null }[]) if (p.email) emails.set(p.id, p.email);
  }
  const csv = surveyCsv(rows.map((r) => ({ ...r, email: emails.get(r.user_id as string) ?? "" })));
  const day = new Date().toISOString().slice(0, 10);
  return new Response("﻿" + csv, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="feedback-responses-${day}.csv"`,
      "Cache-Control": "no-store",
    },
  });
}
