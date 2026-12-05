// Invite 5, get Finals (owner, 5 Dec 2026): a Free student's invite link (lib/invites.ts) counts friends who
// sign up through it and finish setting up; at REFERRAL_GOAL they claim Finals until PLAN_END_DATE, once
// (claim_referral_reward decides). Students on Finals of any kind don't see it.
import "server-only";
import type { adminClient } from "@/lib/supabase/admin";
import { must } from "@/lib/supabase/admin";
import { inviteCodeFor, inviteLink } from "@/lib/invites";
import { PLAN_END_DATE, REFERRAL_GOAL, REFERRALS_ON } from "./config";

type Db = ReturnType<typeof adminClient>;

export type ReferralOutcome = "claimed" | "not_enough" | "already_finals" | "already_claimed" | "not_found" | "off";

export const REFERRAL_MESSAGES: Record<ReferralOutcome, string> = {
  claimed: "You're on Finals. Thank you for bringing your coursemates.",
  not_enough: `You need ${REFERRAL_GOAL} friends to join first.`,
  already_finals: "You're already on Finals.",
  already_claimed: "You've already claimed your free Finals.",
  not_found: "This can't be claimed any more.",
  off: "This offer has ended.",
};

export interface Referral {
  code: string;
  link: string;
  message: string;
  goal: number;
  /** First names of friends who joined through the link, oldest first. */
  friends: string[];
}

const firstName = (name: string | null | undefined, email: string | null | undefined) => {
  const n = (name ?? "").trim().split(/\s+/)[0];
  if (n) return n;
  const e = (email ?? "").split("@")[0].split(".")[0];
  return e ? e[0].toUpperCase() + e.slice(1) : "A friend";
};

/** The WhatsApp text that goes with the link. */
export function referralMessage(code: string): string {
  return `I've been revising with AskYourSlides: it answers questions from our own PAU lecture slides and past questions, and shows the exact slide. Sign up with your PAU email: ${inviteLink(code)}`;
}

/** The student's link and the friends who joined, or null when the offer is off or the code can't be made. */
export async function referralFor(db: Db, userId: string): Promise<Referral | null> {
  if (!REFERRALS_ON) return null;
  const code = await inviteCodeFor(db, userId);
  if (!code) return null;
  const { data } = await db.from("profiles").select("display_name, email, invited_at").eq("invited_by", userId).eq("onboarded", true).order("invited_at", { ascending: true });
  const friends = ((data ?? []) as { display_name: string | null; email: string | null }[]).map((p) => firstName(p.display_name, p.email));
  return { code, link: inviteLink(code), message: referralMessage(code), goal: REFERRAL_GOAL, friends };
}

export async function claimReferral(db: Db, userId: string, now = new Date()): Promise<ReferralOutcome> {
  if (!REFERRALS_ON) return "off";
  if (now >= PLAN_END_DATE) return "not_found";
  return must(await db.rpc("claim_referral_reward", { p_user_id: userId, p_ends_at: PLAN_END_DATE.toISOString(), p_goal: REFERRAL_GOAL })) as ReferralOutcome;
}

/** Whether the student already used their one referral reward. */
export async function referralClaimed(db: Db, userId: string): Promise<boolean> {
  const { count } = await db.from("entitlements").select("id", { count: "exact", head: true }).eq("user_id", userId).eq("source", "referral");
  return (count ?? 0) > 0;
}
