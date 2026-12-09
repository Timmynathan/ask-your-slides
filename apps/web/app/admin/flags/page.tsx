import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { Logo } from "@/components/brand/logo";
import { FeatureFlags, type FlagView } from "@/components/admin/feature-flags";
import { isAdminEmail } from "@/lib/admin";
import { requireUser } from "@/lib/auth/session";
import { adminClient } from "@/lib/supabase/admin";

export const metadata: Metadata = { title: "Feature flags · Admin · Ask Your Slides", robots: { index: false, follow: false } };

// Owner-only (ADMIN_EMAILS): switch new-version features on for everyone or for one student.
// Tables from migration 20261209000001 (staging only for now); without them the page says so.
async function Loaded() {
  const { user } = await requireUser();
  if (!isAdminEmail(user.email)) notFound();
  const db = adminClient();
  const [flags, overrides] = await Promise.all([
    db.from("feature_flags").select("key, description, default_on, site_wide").order("key"),
    db.from("user_flags").select("key, enabled, profiles(email)").order("created_at", { ascending: false }).limit(500),
  ]);
  const missing = !!flags.error;
  const view: FlagView[] = (flags.data ?? []).map((f) => ({
    ...f,
    students: (overrides.data ?? [])
      .filter((o) => o.key === f.key)
      .map((o) => ({ email: (o.profiles as unknown as { email: string } | null)?.email ?? "?", enabled: o.enabled })),
  }));
  return (
    <div className="min-h-dvh bg-page text-ink">
      <header className="border-b border-line">
        <div className="mx-auto flex h-16 max-w-5xl items-center gap-3 px-4 sm:px-6">
          <Link href="/admin" aria-label="Admin dashboard">
            <Logo size={24} />
          </Link>
          <span className="rounded-full bg-brand px-2.5 py-0.5 text-[11px] font-semibold uppercase tracking-wider text-brand-ink">Admin</span>
          <Link href="/admin" className="ml-auto rounded-full px-3 py-1.5 text-sm text-muted hover:bg-sunken hover:text-ink">
            Dashboard
          </Link>
        </div>
      </header>
      <main className="mx-auto max-w-5xl px-4 pb-24 pt-8 sm:px-6">
        <h1 className="text-[28px] tracking-tight">Feature flags</h1>
        <p className="mt-1 text-sm text-muted">
          New features stay off until you switch them on here. Every feature also needs <strong className="font-medium text-ink">new_version</strong> on. Sign-up flags apply to everyone, not one student.
        </p>
        {missing ? (
          <p className="mt-6 rounded-xl bg-sunken px-4 py-3 text-sm">The flags tables aren&apos;t in this database yet. They are added on staging only.</p>
        ) : (
          <FeatureFlags flags={view} />
        )}
      </main>
    </div>
  );
}

export default function AdminFlagsPage() {
  return (
    <Suspense fallback={<div className="min-h-dvh bg-page" />}>
      <Loaded />
    </Suspense>
  );
}
