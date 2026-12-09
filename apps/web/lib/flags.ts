import "server-only";
import { cache } from "react";
import { adminClient, must } from "@/lib/supabase/admin";
import { FLAG_KEYS, flagsKilled, resolveFlag, type FlagKey, type FlagRow } from "./flags-shared";

export { FLAG_KEYS, type FlagKey } from "./flags-shared";

// Server-side feature flags (owner, 9 Dec 2026). Fails closed: if the tables can't be read (for
// example production, where the migration isn't applied), every flag is off.

const loadRows = cache(async (): Promise<FlagRow[]> => {
  try {
    return must(await adminClient().from("feature_flags").select("key, default_on, site_wide")) as FlagRow[];
  } catch {
    return [];
  }
});

const loadOverrides = cache(async (userId: string): Promise<Map<string, boolean>> => {
  try {
    const rows = must(await adminClient().from("user_flags").select("key, enabled").eq("user_id", userId)) as { key: string; enabled: boolean }[];
    return new Map(rows.map((r) => [r.key, r.enabled]));
  } catch {
    return new Map();
  }
});

/** Every flag for this student (or for nobody yet, e.g. on the sign-up page). */
export const flagsFor = cache(async (userId: string | null): Promise<Record<FlagKey, boolean>> => {
  if (flagsKilled()) return Object.fromEntries(FLAG_KEYS.map((k) => [k, false])) as Record<FlagKey, boolean>;
  const [rows, overrides] = await Promise.all([loadRows(), userId ? loadOverrides(userId) : Promise.resolve(new Map<string, boolean>())]);
  return Object.fromEntries(FLAG_KEYS.map((k) => [k, resolveFlag(k, rows, overrides)])) as Record<FlagKey, boolean>;
});

/** Is this flag on for this student? Use on the server before showing or running anything new. */
export async function isOn(key: FlagKey, userId: string | null): Promise<boolean> {
  return (await flagsFor(userId))[key];
}
