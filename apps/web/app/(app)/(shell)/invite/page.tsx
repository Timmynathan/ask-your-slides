import { ContentSkeleton } from "@/components/nav/content-skeleton";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { InviteView } from "@/components/account/invite-view";
import { requireUser } from "@/lib/auth/session";
import { planState } from "@/lib/plans/entitlement";
import { giftFor, giftUntil } from "@/lib/plans/gifts";
import { referralClaimed, referralFor } from "@/lib/plans/referral";
import { adminClient } from "@/lib/supabase/admin";

export const metadata: Metadata = { title: "Invite friends · Ask Your Slides" };

// Invite friends (owner, 1 Dec 2026; 5 Dec 2026). Students who paid see their special link (2 friends get
// Finals free); Free students see Invite 5, get Finals; everyone else goes to the dashboard.
async function Loaded() {
  const { user } = await requireUser();
  const db = adminClient();
  const gift = await giftFor(db, user.id).catch(() => null);
  if (gift) return <InviteView gift={gift} until={giftUntil()} />;
  // Free students: Invite 5, get Finals (owner, 5 Dec 2026), unless they're on Finals or already used it.
  const [state, used] = await Promise.all([planState(db, user.id, new Date()), referralClaimed(db, user.id)]);
  const referral = state.plan === "free" && !used ? await referralFor(db, user.id).catch(() => null) : null;
  if (!referral) redirect("/dashboard");
  return <InviteView referral={referral} until={giftUntil()} />;
}

export default function InvitePage() {
  return (
    <Suspense fallback={<ContentSkeleton />}>
      <Loaded />
    </Suspense>
  );
}
