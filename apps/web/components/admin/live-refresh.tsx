"use client";

// /admin/payments and /admin/promo update themselves every 30 seconds while open (owner, 1 Dec 2026),
// and the Dashboard link shows a red dot when new feedback came in.
import Link from "next/link";
import { useRouter } from "next/navigation";
import { dotLabel, useAdminAlerts, useLive } from "@/lib/admin/live";

export function LiveRefresh() {
  const router = useRouter();
  useLive(() => router.refresh());
  return null;
}

export function DashboardLink({ title }: { title: string }) {
  const { newFeedback } = useAdminAlerts(title);
  return (
    <Link href="/admin" className="relative rounded-full px-3 py-1.5 text-sm text-muted hover:bg-sunken hover:text-ink">
      Dashboard
      {newFeedback.total > 0 && (
        <span
          role="status"
          aria-label={`${newFeedback.total} new feedback`}
          className="absolute -right-1 -top-1 flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-red-600 px-1 text-[10.5px] font-semibold leading-none text-white ring-2 ring-page"
        >
          {dotLabel(newFeedback.total)}
        </span>
      )}
    </Link>
  );
}
