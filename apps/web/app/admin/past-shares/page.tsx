import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { Logo } from "@/components/brand/logo";
import { PastShares, type SharedPaper } from "@/components/admin/past-shares";
import { DashboardLink } from "@/components/admin/live-refresh";
import { isAdminEmail } from "@/lib/admin";
import { pagesBase, pagesShown, readPreview } from "@/lib/past/clean-pages";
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
    .select("id, status, session, type, created_at, share, course_id, uploaded_by, courses(code, title, programme)")
    .not("uploaded_by", "is", null)
    .order("created_at", { ascending: false })
    .limit(60);
  const rows = (data ?? []) as unknown as { id: string; course_id: string; uploaded_by: string | null; status: SharedPaper["status"]; session: string; type: string; created_at: string; share: { report?: SharedPaper["report"]; paths?: string[]; student?: string; decided?: SharedPaper["decided"] } | null; courses: { code: string; title: string; programme: string } | null }[];
  const ids = rows.map((r) => r.id);
  // Phase 2: approving the first visible paper of a course gives a Free sharer Finals.
  const pendingCourses = [...new Set(rows.filter((r) => r.status === "pending").map((r) => r.course_id))];
  const { data: okPapers } = pendingCourses.length ? await db.from("past_papers").select("course_id").eq("status", "ok").in("course_id", pendingCourses) : { data: [] };
  const hasPapers = new Set(((okPapers ?? []) as { course_id: string }[]).map((p) => p.course_id));
  const sharers = [...new Set(rows.filter((r) => r.status === "pending" && r.uploaded_by).map((r) => r.uploaded_by!))];
  const { data: ents } = sharers.length ? await db.from("entitlements").select("user_id, starts_at, ends_at").in("user_id", sharers) : { data: [] };
  const now = new Date().toISOString();
  const onFinals = new Set(((ents ?? []) as { user_id: string; starts_at: string; ends_at: string }[]).filter((e) => e.starts_at <= now && now < e.ends_at).map((e) => e.user_id));
  const { data: qs } = ids.length ? await db.from("past_questions").select("paper_id, number, text, marks, sort_order").in("paper_id", ids).order("sort_order") : { data: [] };
  const papers: SharedPaper[] = await Promise.all(
    rows
      .sort((a, b) => (a.status === "pending" ? 0 : 1) - (b.status === "pending" ? 0 : 1))
      .map(async (r) => {
        const paths = r.share?.paths ?? [];
        const signed = paths.length ? (await db.storage.from("uploads").createSignedUrls(paths, 3600)).data ?? [] : [];
        const [preview, shown] = await Promise.all([readPreview(db, r.course_id, r.id), pagesShown(db, r.course_id, r.id)]);
        const cleanSigned = preview?.pages.length ? (await db.storage.from("slides").createSignedUrls(preview.pages.map((n) => `${pagesBase(r.course_id, r.id)}/${n}.webp`), 3600)).data ?? [] : [];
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
          cleaned: preview ? { pages: cleanSigned.map((s) => s.signedUrl).filter((u): u is string => !!u), notes: preview.notes, shown } : null,
          isPdf: paths.some((p) => p.endsWith(".pdf")),
          questions: ((qs ?? []) as { paper_id: string; number: string; text: string; marks: number | null }[]).filter((q) => q.paper_id === r.id).map((q) => ({ number: q.number, text: q.text, marks: q.marks == null ? null : Number(q.marks) })),
          decided: r.share?.decided ?? null,
          reward:
            r.status !== "pending" ? null : hasPapers.has(r.course_id) ? "The course already has past papers: no Finals reward." : r.uploaded_by && onFinals.has(r.uploaded_by) ? "First paper for this course; the sharer is already on Finals." : "First paper for this course: approving gives the sharer Finals free until 31 December.",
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
