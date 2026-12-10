import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { SetsHome } from "@/components/study-sets/home";
import { isPartnerId } from "@/lib/partners";
import { planState } from "@/lib/plans/entitlement";
import { homeDay, loadHome } from "@/lib/study-sets/home";
import { freePlanLine } from "@/lib/study-sets/plan-text";
import { limitProblem } from "@/lib/study-sets/rules";
import { adminClient } from "@/lib/supabase/admin";
import { studyChatOn, studyToolsOn, studyUploadsOn } from "@/lib/study-sets/server";

// The home of an account outside PAU (new version, 10 Dec 2026; owner: at /dashboard, like everyone's): their
// courses, quick actions and recent materials (components/study-sets/home.tsx). Rendered by the dashboard page
// when study_sets is on for the account.
export async function OpenHome({ supabase, user }: { supabase: SupabaseClient; user: { id: string; email?: string | null } }) {
  const db = adminClient();
  const [home, day, state, { data: me }, { data: courses }, uploads, tools, chat] = await Promise.all([
    loadHome(supabase, db),
    homeDay(db, user.id),
    planState(db, user.id, new Date()),
    supabase.from("profiles").select("display_name, study_partner").eq("id", user.id).single(),
    supabase.from("study_sets").select("id, title").order("created_at"),
    studyUploadsOn(user.id),
    studyToolsOn(user.id),
    studyChatOn(user.id),
  ]);
  return (
    <SetsHome
      sets={home.sets}
      materials={home.materials}
      activities={home.activities}
      partner={isPartnerId(me?.study_partner) ? me.study_partner : "ada"}
      user={{ id: user.id, email: user.email ?? "", displayName: me?.display_name ?? null }}
      today={day.today}
      streak={day.streak}
      blocked={limitProblem(state.plan, home.sets.length)}
      planLine={state.plan === "free" ? freePlanLine() : null}
      courses={(courses ?? []) as { id: string; title: string }[]}
      features={{ uploads, tools, chat }}
    />
  );
}
