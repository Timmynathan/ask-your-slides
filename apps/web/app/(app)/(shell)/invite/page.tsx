import { ContentSkeleton } from "@/components/nav/content-skeleton";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { InviteView } from "@/components/account/invite-view";
import { requireUser } from "@/lib/auth/session";
import { giftFor, giftUntil } from "@/lib/plans/gifts";
import { adminClient } from "@/lib/supabase/admin";

export const metadata: Metadata = { title: "Invite friends · Ask Your Slides" };

// Invite friends (owner, 1 Dec 2026; 5 Dec 2026: gift link only). Students who paid see their special link
// (2 friends get Finals free); plain invite links are off for now, so everyone else goes to the dashboard.
async function Loaded() {
  const { user } = await requireUser();
  const gift = await giftFor(adminClient(), user.id).catch(() => null);
  if (!gift) redirect("/dashboard");
  return <InviteView gift={gift} until={giftUntil()} />;
}

export default function InvitePage() {
  return (
    <Suspense fallback={<ContentSkeleton />}>
      <Loaded />
    </Suspense>
  );
}
