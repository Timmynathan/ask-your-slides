import "server-only";
import type { adminClient } from "@/lib/supabase/admin";
import { planState } from "./entitlement";
import { giftFor, giftUntil, type Gift } from "./gifts";
import { referralClaimed, referralFor, type Referral } from "./referral";

/** What a student can share (owner, 5 Dec 2026): students who paid get their special link (2 friends get Finals
 *  free); Free students get Invite 5, get Finals, unless they're on Finals or already used it; anyone else, null.
 *  Used by the /invite page and the invite pop-up (GET /api/invite). */
export async function inviteFor(db: ReturnType<typeof adminClient>, userId: string): Promise<{ gift: Gift | null; referral: Referral | null; until: string } | null> {
  const gift = await giftFor(db, userId).catch(() => null);
  if (gift) return { gift, referral: null, until: giftUntil() };
  const [state, used] = await Promise.all([planState(db, userId, new Date()), referralClaimed(db, userId)]);
  const referral = state.plan === "free" && !used ? await referralFor(db, userId).catch(() => null) : null;
  return referral ? { gift: null, referral, until: giftUntil() } : null;
}
