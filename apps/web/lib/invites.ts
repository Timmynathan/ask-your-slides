import "server-only";
import type { adminClient } from "@/lib/supabase/admin";

// Invite links (owner, 1 Dec 2026). askyourslides.com/i/<code> remembers the code in a cookie; when that
// browser's new student saves their profile (sign-up), they are recorded as invited by the code's owner
// (claim_invite). Their Finals payment request then carries the code (app/api/pay/request), so it counts
// for the inviter. No reward yet: the owner will decide one.

type Db = ReturnType<typeof adminClient>;

export const INVITE_COOKIE = "ays_invite";
export const INVITE_COOKIE_DAYS = 30;
export const SITE = "https://askyourslides.com";
const CODE = /^[A-Za-z0-9]{4,16}$/;

export function cleanInviteCode(raw: unknown): string | null {
  return typeof raw === "string" && CODE.test(raw.trim()) ? raw.trim().toUpperCase() : null;
}

export const inviteLink = (code: string) => `${SITE}/i/${code}`;

/** The text a student sends with their link (WhatsApp first: that's where PAU students talk). */
export function inviteMessage(code: string): string {
  return `I've been revising with AskYourSlides: it answers questions from our own lecture slides and past questions, and shows the exact slide. Sign up with your PAU email: ${inviteLink(code)}`;
}

/** The student's code, made the first time (invite_code_for). Null until the migration is pushed. */
export async function inviteCodeFor(db: Db, userId: string): Promise<string | null> {
  const { data, error } = await db.rpc("invite_code_for", { p_user_id: userId });
  return error ? null : ((data as string | null) ?? null);
}

/** Records the inviter for a new student, once. Returns the outcome, or null when it didn't run. */
export async function claimInvite(db: Db, userId: string, code: string): Promise<string | null> {
  const { data, error } = await db.rpc("claim_invite", { p_user_id: userId, p_code: code });
  return error ? null : (data as string);
}

/** The code to put on a Finals payment request when the student typed none: their inviter's. */
export async function inviterCode(db: Db, userId: string): Promise<string | null> {
  const { data } = await db.from("profiles").select("invited_by").eq("id", userId).maybeSingle();
  const by = (data as { invited_by?: string | null } | null)?.invited_by;
  if (!by) return null;
  const { data: inviter } = await db.from("profiles").select("invite_code").eq("id", by).maybeSingle();
  return (inviter as { invite_code?: string | null } | null)?.invite_code ?? null;
}

export interface InviteStats {
  code: string;
  link: string;
  message: string;
  /** Friends who signed up through the link and finished setting up. */
  joined: number;
  /** Friends' approved Finals payments that carried the code. */
  paid: number;
}

export async function inviteStats(db: Db, userId: string): Promise<InviteStats | null> {
  const code = await inviteCodeFor(db, userId);
  if (!code) return null;
  const [joined, paid] = await Promise.all([
    db.from("profiles").select("id", { count: "exact", head: true }).eq("invited_by", userId).eq("onboarded", true),
    db.from("payment_requests").select("id", { count: "exact", head: true }).eq("referral_code", code).eq("status", "approved"),
  ]);
  return { code, link: inviteLink(code), message: inviteMessage(code), joined: joined.count ?? 0, paid: paid.count ?? 0 };
}
