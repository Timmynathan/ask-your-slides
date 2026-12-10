import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { ShellChat, ShellCourse } from "@/components/nav/app-shell";
import { programmeChoices, sidebarTitle } from "@/lib/programmes";
import { myCourses } from "@/lib/study/my-courses";
import { GIFTS_ON, REFERRALS_ON } from "@/lib/plans/config";
import { adminClient } from "@/lib/supabase/admin";
import { openAccountHome, studySetsOn } from "@/lib/study-sets/server";

// What the sidebar needs on pages that aren't the dashboard (Plans and pricing, Settings, Your profile:
// owner, 21 Nov 2026): the programme title, the student's courses (for Upload) and their latest chats.
// Reads run as the student (RLS). Recent chats: the latest 60, for the rail's chat list (owner, 23 Nov
// 2026: like ChatGPT's sidebar), also served fresh by GET /api/conversations/recent.
export interface ShellData {
  title: string;
  courses: ShellCourse[];
  recent: ShellChat[];
  user: { email: string; displayName: string | null };
  /** "Invite friends" shows in the menu (owner, 5 Dec 2026): students who paid (their gift link) and Free
   *  students who haven't used Invite 5, get Finals yet. */
  canInvite: boolean;
  /** "Study sets" shows in the menu (new version, flag study_sets; always false on the live site). */
  studySets: boolean;
  /** Where "Dashboard" goes (/dashboard: for accounts outside PAU it shows their courses). */
  home: string;
  /** An account outside PAU (new version): the rail says Home and has My courses. */
  openAccount: boolean;
}

const RECENT_MAX = 60;
const withChat = (href: string, id: string) => `${href}${href.includes("?") ? "&" : "?"}chat=${id}`;

export async function shellData(supabase: SupabaseClient, user: { id: string; email?: string | null }): Promise<ShellData> {
  const { data: profile } = await supabase.from("profiles").select("display_name, programme, level").eq("id", user.id).single();
  const [courses, choices, { data: chats }, paid, sets] = await Promise.all([
    myCourses(supabase, profile?.level ?? null),
    programmeChoices(supabase),
    supabase.from("conversations").select("id, title, course_id, updated_at").order("updated_at", { ascending: false }).limit(RECENT_MAX),
    canInviteFor(user.id),
    studySetsOn(user.id),
  ]);
  const byId = new Map(courses.map((c) => [c.id, c]));
  const openHome = sets && !!(await openAccountHome(user));
  return {
    title: sidebarTitle(choices, profile?.programme),
    courses: courses.map((c) => ({ id: c.id, title: c.title, href: c.href })),
    recent: ((chats ?? []) as { id: string; title: string; course_id: string; updated_at: string }[])
      .filter((ch) => byId.has(ch.course_id))
      .map((ch) => {
        const c = byId.get(ch.course_id)!;
        return { id: ch.id, title: ch.title || "New chat", href: withChat(c.href, ch.id), course: c.shownCode ?? c.title, at: ch.updated_at };
      }),
    user: { email: user.email ?? "", displayName: profile?.display_name ?? null },
    // Invite friends (Finals offers) is for PAU accounts only; study sets accounts don't get it.
    canInvite: paid && !openHome,
    studySets: sets,
    home: "/dashboard",
    openAccount: openHome,
  };
}

/** Paid Finals (gift link), or Free and Invite 5 not used yet (referral). Fails closed. */
export async function canInviteFor(userId: string): Promise<boolean> {
  try {
    const { data } = await adminClient().from("entitlements").select("source, starts_at, ends_at").eq("user_id", userId);
    const rows = (data ?? []) as { source: string; starts_at: string; ends_at: string }[];
    const now = Date.now();
    const active = rows.filter((r) => new Date(r.starts_at).getTime() <= now && now < new Date(r.ends_at).getTime());
    if (GIFTS_ON && active.some((r) => r.source === "manual")) return true;
    return REFERRALS_ON && active.length === 0 && !rows.some((r) => r.source === "referral");
  } catch {
    return false;
  }
}
