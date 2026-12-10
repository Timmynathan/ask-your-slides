import { ContentSkeleton } from "@/components/nav/content-skeleton";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { ProfileForm } from "@/components/account/profile-form";
import { requireUser } from "@/lib/auth/session";
import { isPartnerId } from "@/lib/partners";
import { programmeChoices } from "@/lib/programmes";
import { shellData } from "@/lib/nav/shell-data";
import { openAccountHome } from "@/lib/study-sets/server";

export const metadata: Metadata = { title: "Your profile · Ask Your Slides" };

// Your profile (owner, 20 Nov 2026): name, email, programme and level, and study partner, all on one
// page and editable together (replaces "Change study partner" / "Change programme" in the menu).
async function Loaded() {
  const { supabase, user } = await requireUser();
  const [{ data: profile, error }, choices, shell] = await Promise.all([
    supabase.from("profiles").select("display_name, onboarded, study_partner, programme, level").eq("id", user.id).single(),
    programmeChoices(supabase),
    shellData(supabase, user),
  ]);
  if (error) throw new Error(`Couldn't load your profile: ${error.message}`);
  // New version (flag study_sets): accounts outside PAU have no programme; name, email and partner only.
  if (profile?.onboarded && (await openAccountHome(user))) {
    return (
      <ProfileForm
        email={user.email ?? ""}
        choices={[]}
        shell={shell}
        withProgramme={false}
        initial={{ name: profile.display_name ?? "", programme: "", level: null, partner: isPartnerId(profile.study_partner) ? profile.study_partner : "ada" }}
      />
    );
  }
  if (!profile?.onboarded || !isPartnerId(profile.study_partner) || !profile.programme) redirect("/welcome");
  return (
    <ProfileForm
      email={user.email ?? ""}
      choices={choices}
      shell={shell}
      initial={{ name: profile.display_name ?? "", programme: profile.programme, level: profile.level, partner: profile.study_partner }}
    />
  );
}

export default function ProfilePage() {
  return (
    <Suspense fallback={<ContentSkeleton />}>
      <Loaded />
    </Suspense>
  );
}
