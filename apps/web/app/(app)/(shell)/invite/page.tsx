import { ContentSkeleton } from "@/components/nav/content-skeleton";
import type { Metadata } from "next";
import { Suspense } from "react";
import { InviteView } from "@/components/account/invite-view";
import { requireUser } from "@/lib/auth/session";
import { inviteStats } from "@/lib/invites";
import { PLAN_END_DATE, TIME_ZONE } from "@/lib/plans/config";
import { passesFor } from "@/lib/plans/gifts";
import { adminClient } from "@/lib/supabase/admin";

export const metadata: Metadata = { title: "Invite friends · Ask Your Slides" };

// Invite friends (owner, 1 Dec 2026): the student's own link, ways to share it, and how many friends joined
// and got Finals through it.
async function Loaded() {
  const { user } = await requireUser();
  const db = adminClient();
  // Gift passes (owner, 5 Dec 2026): only students who paid for Finals have them (none otherwise).
  const [stats, passes] = await Promise.all([inviteStats(db, user.id), passesFor(db, user.id).catch(() => [])]);
  const until = PLAN_END_DATE.toLocaleDateString("en-GB", { day: "numeric", month: "long", timeZone: TIME_ZONE });
  return <InviteView stats={stats} passes={passes} until={until} />;
}

export default function InvitePage() {
  return (
    <Suspense fallback={<ContentSkeleton />}>
      <Loaded />
    </Suspense>
  );
}
