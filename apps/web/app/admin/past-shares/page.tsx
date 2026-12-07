import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { Logo } from "@/components/brand/logo";
import { PastShares, type SharedPaper } from "@/components/admin/past-shares";
import { DashboardLink } from "@/components/admin/live-refresh";
import { isAdminEmail } from "@/lib/admin";
import { requireUser } from "@/lib/auth/session";
import { adminClient } from "@/lib/supabase/admin";

export const metadata: Metadata = { title: "Shared papers · Admin · Ask Your Slides", robots: { index: false, follow: false } };

// Owner-only. Past papers students shared (lib/past/share.ts), waiting ones first: the AI reviewer's report, the
// pages (signed links, 1 hour) and the questions as read, with Approve and Hide (owner, 7 Dec 2026).
async function Loaded() {
  const { user } = await requireUser();
  if (!isAdminEmail(user.email)) notFound();
  const db = adminClient();
  const { data } = await db
    .from("past_papers")
    .select("id, status, session, type, created_at, share, courses(code, title, programme)")
    .not("uploaded_by", "is", null)
    .order("created_at", { ascending: false })
    .limit(60);
  const rows = (data ?? []) as unknown as { id: string; status: SharedPaper["status"]; session: string; type: string; created_at: string; share: { report?: SharedPaper["report"]; paths?: string[]; student?: string; decided?: SharedPaper["decided"] } | null; courses: { code: string; title: string; programme: string } | null }[];
  const ids = rows.map((r) => r.id);
  const { data: qs } = ids.length ? await db.from("past_questions").select("paper_id, number, text, marks, sort_order").in("paper_id", ids).order("sort_order") : { data: [] };
  const papers: SharedPaper[] = await Promise.all(
    rows
      .sort((a, b) => (a.status === "pending" ? 0 : 1) - (b.status === "pending" ? 0 : 1))
      .map(async (r) => {
        const paths = r.share?.paths ?? [];
        const signed = paths.length ? (await db.storage.from("uploads").createSignedUrls(paths, 3600)).data ?? [] : [];
        return {
          id: r.id,
          status: r.status,
          course: r.courses ? `${r.courses.code} ${r.courses.title} (${r.courses.programme})` : "?",
          session: r.session,
          type: r.type,
          createdAt: r.created_at,
          student: r.share?.student ?? "a student",
          report: r.share?.report ?? null,
          pages: signed.map((s) => s.signedUrl).filter((u): u is string => !!u),
          questions: ((qs ?? []) as { paper_id: string; number: string; text: string; marks: number | null }[]).filter((q) => q.paper_id === r.id).map((q) => ({ number: q.number, text: q.text, marks: q.marks == null ? null : Number(q.marks) })),
          decided: r.share?.decided ?? null,
        };
      }),
  );
  const waiting = papers.filter((p) => p.status === "pending").length;
  return (
    <div className="min-h-dvh bg-page text-ink">
      <header className="border-b border-line">
        <div className="mx-auto flex h-16 max-w-5xl items-center gap-3 px-4 sm:px-6">
          <Link href="/admin" aria-label="Admin dashboard">
            <Logo size={24} />
          </Link>
          <span className="rounded-full bg-brand px-2.5 py-0.5 text-[11px] font-semibold uppercase tracking-wider text-brand-ink">Admin</span>
          <DashboardLink title="Shared papers · Admin · Ask Your Slides" />
        </div>
      </header>
      <main className="mx-auto max-w-5xl px-4 pb-24 pt-8 sm:px-6">
        <h1 className="text-[28px] tracking-tight">Shared past papers</h1>
        <p className="mt-1 text-sm text-muted">
          {waiting ? `${waiting} waiting for you. ` : "Nothing waiting. "}A paper that passes the AI check is open to its sharer at once; Approve makes it visible to every student on the course.
        </p>
        <PastShares papers={papers} />
      </main>
    </div>
  );
}

export default function AdminPastSharesPage() {
  return (
    <Suspense fallback={<div className="min-h-dvh bg-page" />}>
      <Loaded />
    </Suspense>
  );
}
