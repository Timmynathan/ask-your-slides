import { ContentSkeleton } from "@/components/nav/content-skeleton";
import type { Metadata } from "next";
import { Suspense } from "react";
import { InviteView } from "@/components/account/invite-view";
import { requireUser } from "@/lib/auth/session";
import { inviteStats } from "@/lib/invites";
import { giftFor, giftUntil } from "@/lib/plans/gifts";
import { adminClient } from "@/lib/supabase/admin";

export const metadata: Metadata = { title: "Invite friends · Ask Your Slides" };

// Invite friends (owner, 1 Dec 2026; trimmed 5 Dec 2026): the gift link for students who paid, otherwise the
// student's plain invite link.
async function Loaded() {
  const { user } = await requireUser();
  const db = adminClient();
  // The gift link (owner, 5 Dec 2026): only students who paid for Finals have one (null otherwise).
  const [stats, gift] = await Promise.all([inviteStats(db, user.id), giftFor(db, user.id).catch(() => null)]);
  return <InviteView stats={stats} gift={gift} until={giftUntil()} />;
}

export default function InvitePage() {
  return (
    <Suspense fallback={<ContentSkeleton />}>
      <Loaded />
    </Suspense>
  );
}
