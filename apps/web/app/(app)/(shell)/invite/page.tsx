import { ContentSkeleton } from "@/components/nav/content-skeleton";
import type { Metadata } from "next";
import { Suspense } from "react";
import { InviteView } from "@/components/account/invite-view";
import { requireUser } from "@/lib/auth/session";
import { inviteStats } from "@/lib/invites";
import { adminClient } from "@/lib/supabase/admin";

export const metadata: Metadata = { title: "Invite friends · Ask Your Slides" };

// Invite friends (owner, 1 Dec 2026): the student's own link, ways to share it, and how many friends joined
// and got Finals through it.
async function Loaded() {
  const { user } = await requireUser();
  const stats = await inviteStats(adminClient(), user.id);
  return <InviteView stats={stats} />;
}

export default function InvitePage() {
  return (
    <Suspense fallback={<ContentSkeleton />}>
      <Loaded />
    </Suspense>
  );
}
