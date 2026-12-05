// Gift links (owner, 5 Dec 2026): a student who paid for Finals has one special link
// (askyourslides.com/g/<code>) that gives up to GIFT_PASSES friends Finals for free. The database decides
// every claim (claim_gift_link): only students who have never had Finals, once each, and gifted students
// have no link of their own.
import "server-only";
import type { adminClient } from "@/lib/supabase/admin";
import { must } from "@/lib/supabase/admin";
import { SITE } from "@/lib/invites";
import { GIFT_PASSES, GIFT_POPUP_AFTER_DAYS, GIFT_POPUP_NEW_FROM, GIFTS_ON, PLAN_END_DATE, TIME_ZONE } from "./config";

type Db = ReturnType<typeof adminClient>;

export type ClaimOutcome = "claimed" | "unknown" | "already_yours" | "self" | "used_up" | "giver_inactive" | "already_finals" | "tried_before" | "off";

/** What the student sees after trying to claim. */
export const CLAIM_MESSAGES: Record<ClaimOutcome, string> = {
  claimed: "You're on Finals. Enjoy, and good luck in your exams.",
  unknown: "This link doesn't work. Check you copied all of it.",
  already_yours: "You've already claimed this. You're on Finals.",
  self: "This is your own link. Send it to a friend instead.",
  used_up: "This link has already been used by 2 friends.",
  giver_inactive: "This link can't be used any more.",
  already_finals: "You're already on Finals, so leave this for a friend who isn't.",
  tried_before: "This gift is for students who haven't had Finals before.",
  off: "Gift links are closed for now.",
};

const CODE = /^[A-Za-z0-9]{6,16}$/;
export const cleanGiftCode = (raw: unknown): string | null => (typeof raw === "string" && CODE.test(raw.trim()) ? raw.trim().toUpperCase() : null);
export const giftLink = (code: string) => `${SITE}/g/${code}`;

export const giftUntil = () => PLAN_END_DATE.toLocaleDateString("en-GB", { day: "numeric", month: "long", timeZone: TIME_ZONE });

/** The WhatsApp text that goes with the link. */
export function giftMessage(code: string): string {
  return `I'm giving you Finals on AskYourSlides, free until ${giftUntil()}. It answers from our own PAU lecture slides and past questions. Claim it with your PAU email: ${giftLink(code)}`;
}

export interface Gift {
  code: string;
  link: string;
  message: string;
  /** Friends it works for in all. */
  max: number;
  /** First names of friends who claimed it, oldest first. */
  friends: string[];
}

const firstName = (name: string | null | undefined, email: string | null | undefined) => {
  const n = (name ?? "").trim().split(/\s+/)[0];
  if (n) return n;
  const e = (email ?? "").split("@")[0].split(".")[0];
  return e ? e[0].toUpperCase() + e.slice(1) : "A friend";
};

/** The student's gift link (made the first time), or null when they haven't paid for Finals. */
export async function giftFor(db: Db, userId: string): Promise<Gift | null> {
  if (!GIFTS_ON) return null;
  const { data: code, error } = await db.rpc("gift_link_for", { p_user_id: userId });
  if (error || typeof code !== "string") return null; // not paid, or before the migration is pushed
  const { data: link } = await db.from("gift_links").select("id").eq("code", code).maybeSingle();
  const claims = link
    ? (((await db.from("gift_claims").select("user_id, claimed_at").eq("link_id", (link as { id: string }).id).order("claimed_at", { ascending: true })).data ?? []) as { user_id: string }[])
    : [];
  const names = new Map<string, string>();
  if (claims.length) {
    const { data: ps } = await db.from("profiles").select("id, display_name, email").in("id", claims.map((c) => c.user_id));
    for (const p of (ps ?? []) as { id: string; display_name: string | null; email: string | null }[]) names.set(p.id, firstName(p.display_name, p.email));
  }
  return { code, link: giftLink(code), message: giftMessage(code), max: GIFT_PASSES, friends: claims.map((c) => names.get(c.user_id) ?? "A friend") };
}

export interface GiftInfo {
  /** The giver's first name, for "A gift from Amaka". */
  giver: string;
  /** Claims left on the link. */
  left: number;
  /** The giver's plan has ended (the link can't be used). */
  inactive: boolean;
}

/** What the gift page shows about a link, or null when there's no such link. */
export async function giftInfo(db: Db, code: string): Promise<GiftInfo | null> {
  const { data } = await db.from("gift_links").select("id, giver_id").eq("code", code).maybeSingle();
  const row = data as { id: string; giver_id: string } | null;
  if (!row) return null;
  const [{ data: giver }, { data: paid }, { count }] = await Promise.all([
    db.from("profiles").select("display_name, email").eq("id", row.giver_id).maybeSingle(),
    db.rpc("has_paid_finals", { p_user_id: row.giver_id }),
    db.from("gift_claims").select("id", { count: "exact", head: true }).eq("link_id", row.id),
  ]);
  const g = giver as { display_name: string | null; email: string | null } | null;
  return { giver: firstName(g?.display_name, g?.email), left: Math.max(0, GIFT_PASSES - (count ?? 0)), inactive: paid !== true };
}

export async function claimGift(db: Db, code: string, userId: string, now = new Date()): Promise<ClaimOutcome> {
  if (!GIFTS_ON) return "off";
  if (now >= PLAN_END_DATE) return "giver_inactive";
  return must(await db.rpc("claim_gift_link", { p_code: code, p_user_id: userId, p_ends_at: PLAN_END_DATE.toISOString(), p_max: GIFT_PASSES })) as ClaimOutcome;
}

/** Whether the gift pop-up may show yet: at once for students who paid before GIFT_POPUP_NEW_FROM, else
 *  only after GIFT_POPUP_AFTER_DAYS days on Finals (owner, 5 Dec 2026). */
export function giftPopupDue(since: Date | null | undefined, now = new Date()): boolean {
  if (!since) return false;
  if (since < GIFT_POPUP_NEW_FROM) return true;
  return now.getTime() - since.getTime() >= GIFT_POPUP_AFTER_DAYS * 86_400_000;
}
