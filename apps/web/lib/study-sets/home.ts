// The study sets home (new version, 10 Dec 2026): what /sets shows. The student's own rows are read through
// RLS; the first page of each file (for the material cards) comes from study_reads with the service role, by
// the hashes of those own files only.
import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { adminClient } from "@/lib/supabase/admin";

type Db = ReturnType<typeof adminClient>;

export interface HomeSet {
  id: string;
  title: string;
  school: string | null;
  files: number;
  topics: number;
  /** An example course from sign-up, to rename to a real one. */
  placeholder: boolean;
  updated: string;
  /** "Studied 2 hours ago", "Created yesterday". */
  when: string;
  /** Its place by creation (0 = the first course): picks its cover colour, the same on every page. */
  cover: number;
}
export interface HomeMaterial {
  id: string;
  setId: string;
  title: string;
  kind: string;
  preview: string;
}
export interface HomeActivity {
  key: string;
  kind: "notes" | "flashcards" | "quiz" | "chat";
  setId: string;
  title: string;
  preview: string;
  href: string;
  at: string;
}

/** "just now", "5 min ago", "3 hours ago", "yesterday", "4 days ago", "12 Nov". */
export function ago(iso: string, now: number): string {
  const s = Math.max(0, (now - new Date(iso).getTime()) / 1000);
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} hour${Math.floor(s / 3600) === 1 ? "" : "s"} ago`;
  if (s < 2 * 86400) return "yesterday";
  if (s < 7 * 86400) return `${Math.floor(s / 86400)} days ago`;
  return new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short" }).format(new Date(iso));
}

const clip = (s: string, n: number) => {
  const t = s.replace(/\[\[s:[^\]]+\]\]/g, "").replace(/[#*_`>|$]/g, "").replace(/\s+/g, " ").trim();
  return t.length > n ? `${t.slice(0, n - 1).trimEnd()}…` : t;
};

export async function loadHome(supabase: SupabaseClient, db: Db, now = Date.now()): Promise<{ sets: HomeSet[]; materials: HomeMaterial[]; activities: HomeActivity[] }> {
  const [{ data: setRows }, { data: fileRows }, { data: outRows }, { data: chatRows }] = await Promise.all([
    supabase.from("study_sets").select("id, title, school, created_at, placeholder, study_files(count), study_topics(count)").order("created_at", { ascending: false }),
    supabase.from("study_files").select("id, set_id, title, kind, content_hash, status, created_at").eq("status", "ready").order("created_at", { ascending: false }).limit(12),
    supabase.from("study_outputs").select("id, set_id, kind, content, updated_at").eq("status", "ready").order("updated_at", { ascending: false }).limit(12),
    supabase.from("study_chats").select("id, set_id, title, updated_at").neq("title", "New chat").order("updated_at", { ascending: false }).limit(8),
  ]);

  // The latest activity per set orders the sets (most recently studied first).
  const lastAt = new Map<string, string>();
  const touch = (setId: string, at: string) => {
    if (!lastAt.has(setId) || lastAt.get(setId)! < at) lastAt.set(setId, at);
  };
  for (const o of outRows ?? []) touch(o.set_id, o.updated_at);
  for (const c of chatRows ?? []) touch(c.set_id, c.updated_at);

  const sets: HomeSet[] = ((setRows ?? []) as { id: string; title: string; school: string | null; created_at: string; placeholder: boolean | null; study_files: { count: number }[]; study_topics: { count: number }[] }[])
    .map((s) => ({
      id: s.id,
      title: s.title,
      school: s.school,
      files: s.study_files?.[0]?.count ?? 0,
      topics: s.study_topics?.[0]?.count ?? 0,
      placeholder: !!s.placeholder,
      updated: lastAt.get(s.id) ?? s.created_at,
      when: lastAt.has(s.id) ? `Studied ${ago(lastAt.get(s.id)!, now)}` : `Created ${ago(s.created_at, now)}`,
      cover: 0,
    }))
    .sort((a, b) => b.updated.localeCompare(a.updated));
  // Cover colour by creation order (the rows come newest first), as on the course page's switcher.
  const created = ((setRows ?? []) as { id: string }[]).map((r) => r.id).reverse();
  for (const set of sets) set.cover = created.indexOf(set.id);

  // Material cards: the first page of each file, as a preview.
  const files = (fileRows ?? []) as { id: string; set_id: string; title: string; kind: string; content_hash: string }[];
  const hashes = [...new Set(files.map((f) => f.content_hash).filter(Boolean))];
  const firstPages = new Map<string, string>();
  if (hashes.length) {
    const { data: reads } = await db.from("study_reads").select("content_hash, first:page_text->0").in("content_hash", hashes);
    for (const r of (reads ?? []) as { content_hash: string; first: { text?: string } | null }[]) firstPages.set(r.content_hash, r.first?.text ?? "");
  }
  const materials: HomeMaterial[] = files.map((f) => ({ id: f.id, setId: f.set_id, title: f.title, kind: f.kind, preview: clip(firstPages.get(f.content_hash) ?? "", 260) }));

  const titleOf = new Map(sets.map((s) => [s.id, s.title]));
  const activities: HomeActivity[] = [
    ...((outRows ?? []) as { id: string; set_id: string; kind: "notes" | "flashcards" | "quiz"; content: Record<string, unknown> | null; updated_at: string }[]).map((o) => {
      const c = o.content ?? {};
      const set = titleOf.get(o.set_id) ?? "";
      const preview =
        o.kind === "notes"
          ? clip(String(((c.sections as { heading: string; points: { text: string }[] }[] | undefined)?.[0]?.points ?? []).map((p) => p.text).join(" ")), 200)
          : o.kind === "flashcards"
            ? clip(String((c.cards as { front: string }[] | undefined)?.[0]?.front ?? ""), 200)
            : clip(String((c.questions as { question: string }[] | undefined)?.[0]?.question ?? ""), 200);
      const title = o.kind === "notes" ? String(c.title ?? `Notes: ${set}`) : o.kind === "flashcards" ? `Flashcards: ${set}` : `Quiz: ${set}`;
      return { key: o.id, kind: o.kind, setId: o.set_id, title, preview, href: `/sets/${o.set_id}?view=${o.kind}`, at: o.updated_at };
    }),
    ...((chatRows ?? []) as { id: string; set_id: string; title: string; updated_at: string }[]).map((c) => ({
      key: c.id,
      kind: "chat" as const,
      setId: c.set_id,
      title: c.title,
      preview: titleOf.get(c.set_id) ?? "",
      href: `/sets/${c.set_id}?chat=${c.id}`,
      at: c.updated_at,
    })),
  ]
    .sort((a, b) => b.at.localeCompare(a.at))
    .slice(0, 8);

  return { sets, materials, activities };
}

/** "Thu, Dec 10" in Lagos time, and the study streak (days in a row with a question), for the top bar. */
export async function homeDay(db: Db, userId: string): Promise<{ today: string; streak: number; studiedToday: boolean }> {
  const now = new Date();
  const today = new Intl.DateTimeFormat("en-US", { weekday: "short", month: "short", day: "numeric", timeZone: "Africa/Lagos" }).format(now);
  const { data } = await db.from("usage_daily").select("day").eq("user_id", userId).gt("message_count", 0).order("day", { ascending: false }).limit(400);
  const { currentStreak } = await import("@/lib/study/streak");
  const days = new Set(((data ?? []) as { day: string }[]).map((r) => r.day));
  const { lagosDay } = await import("@/lib/plans/limits");
  return { today, streak: currentStreak(days, now), studiedToday: days.has(lagosDay(now)) };
}
