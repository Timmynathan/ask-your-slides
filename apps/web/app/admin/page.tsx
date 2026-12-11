import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { EmailsPanel } from "@/components/admin/emails-panel";
import { AdminDashboard } from "@/components/admin/dashboard";
import { feedbackFormOn } from "@/lib/feedback/survey";
import { isAdminEmail, RANGES, type Range } from "@/lib/admin";
import { TABS, type Tab } from "@/lib/admin-shared";
import { loadAdminSnapshot } from "@/lib/admin/load";
import { requireUser } from "@/lib/auth/session";

export const metadata: Metadata = { title: "Admin · Ask Your Slides", robots: { index: false, follow: false } };

type Props = { searchParams: Promise<{ range?: string; tab?: string }> };

// Owner-only. Anyone else (signed in or not) gets a plain 404: the page doesn't admit it exists.
// The first period is loaded here; after that the dashboard updates itself (lib/admin/load.ts,
// GET /api/admin/overview).
async function Loaded({ searchParams }: Props) {
  const { user } = await requireUser();
  if (!isAdminEmail(user.email)) notFound();
  const sp = await searchParams;
  const tab: Tab = TABS.some((x) => x.id === sp.tab) ? (sp.tab as Tab) : "overview";
  const range: Range = RANGES.some((r) => r.id === sp.range) ? (sp.range as Range) : "30d";
  const snapshot = await loadAdminSnapshot(range);
  return <AdminDashboard initial={snapshot} tab={tab} email={user.email ?? ""} emails={<EmailsPanel />} feedbackCsv={feedbackFormOn()} />;
}

export default function AdminPage(props: Props) {
  return (
    <Suspense fallback={<div className="min-h-dvh bg-page" />}>
      <Loaded {...props} />
    </Suspense>
  );
}
