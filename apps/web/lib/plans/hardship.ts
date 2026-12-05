// "Can't afford Finals?" (owner, 5 Dec 2026): a student writes a short note on /pay and the owner
// approves or declines it in /admin/payments. Never granted automatically; at most HARDSHIP_PLACES
// approvals in all (the database checks the cap when approving).
import "server-only";
import type { adminClient } from "@/lib/supabase/admin";
import { must } from "@/lib/supabase/admin";
import { HARDSHIP_PLACES, PLAN_END_DATE } from "./config";

type Db = ReturnType<typeof adminClient>;

export interface HardshipRow {
  id: string;
  email: string;
  reason: string;
  status: "pending" | "approved" | "declined";
  note: string | null;
  decided_at: string | null;
  created_at: string;
}

export const REASON_MIN = 10;
export const REASON_MAX = 1000;

/** Approved places so far. */
export async function placesTaken(db: Db): Promise<number> {
  const { count, error } = await db.from("hardship_requests").select("id", { count: "exact", head: true }).eq("status", "approved");
  return error ? HARDSHIP_PLACES : (count ?? 0);
}

/** The student's own request (one per student), or null. */
export async function ownRequest(db: Db, userId: string): Promise<HardshipRow | null> {
  const { data, error } = await db.from("hardship_requests").select("id, email, reason, status, note, decided_at, created_at").eq("user_id", userId).maybeSingle();
  return error ? null : ((data as HardshipRow | null) ?? null);
}

export type SubmitOutcome = "sent" | "already_sent" | "full" | "too_short";

export async function submitRequest(db: Db, user: { id: string; email: string }, reason: string): Promise<SubmitOutcome> {
  const text = reason.trim().slice(0, REASON_MAX);
  if (text.length < REASON_MIN) return "too_short";
  if ((await placesTaken(db)) >= HARDSHIP_PLACES) return "full";
  const { error } = await db.from("hardship_requests").insert({ user_id: user.id, email: user.email.toLowerCase(), reason: text });
  if (error) {
    if (error.code === "23505") return "already_sent";
    throw new Error(error.message);
  }
  return "sent";
}

export async function listHardship(db: Db): Promise<{ pending: HardshipRow[]; recent: HardshipRow[]; taken: number }> {
  const cols = "id, email, reason, status, note, decided_at, created_at";
  const [pending, recent, taken] = await Promise.all([
    db.from("hardship_requests").select(cols).eq("status", "pending").order("created_at", { ascending: true }).limit(200),
    db.from("hardship_requests").select(cols).neq("status", "pending").order("decided_at", { ascending: false }).limit(30),
    placesTaken(db),
  ]);
  if (pending.error || recent.error) return { pending: [], recent: [], taken }; // before the migration is pushed
  return { pending: pending.data as HardshipRow[], recent: recent.data as HardshipRow[], taken };
}

export type HardshipDecision = "approved" | "already_approved" | "declined" | "already_declined" | "not_found" | "full" | "already_finals" | "plan_over";

export async function approveHardship(db: Db, id: string, admin: string, now = new Date()): Promise<HardshipDecision> {
  if (now >= PLAN_END_DATE) return "plan_over";
  return must(await db.rpc("approve_hardship_request", { p_id: id, p_ends_at: PLAN_END_DATE.toISOString(), p_admin: admin, p_cap: HARDSHIP_PLACES })) as HardshipDecision;
}

export async function declineHardship(db: Db, id: string, note: string | null, admin: string): Promise<HardshipDecision> {
  return must(await db.rpc("decline_hardship_request", { p_id: id, p_note: (note ?? "").slice(0, 500), p_admin: admin })) as HardshipDecision;
}
