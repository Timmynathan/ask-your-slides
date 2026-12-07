import { ContentSkeleton } from "@/components/nav/content-skeleton";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { InviteView } from "@/components/account/invite-view";
import { requireUser } from "@/lib/auth/session";
import { inviteFor } from "@/lib/plans/invite";
import { adminClient } from "@/lib/supabase/admin";

export const metadata: Metadata = { title: "Invite friends · Ask Your Slides" };

// Invite friends (owner, 1 Dec 2026; 5 Dec 2026). Students who paid see their special link (2 friends get
// Finals free); Free students see Invite 5, get Finals; everyone else goes to the dashboard. While studying,
// the same panel opens as a pop-up instead (components/account/invite-dialog.tsx, owner 7 Dec 2026).
async function Loaded() {
  const { user } = await requireUser();
  const invite = await inviteFor(adminClient(), user.id);
  if (!invite) redirect("/dashboard");
  return <InviteView gift={invite.gift} referral={invite.referral} until={invite.until} />;
}

export default function InvitePage() {
  return (
    <Suspense fallback={<ContentSkeleton />}>
      <Loaded />
    </Suspense>
  );
}
