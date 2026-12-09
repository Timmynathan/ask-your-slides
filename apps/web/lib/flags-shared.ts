// Feature flags (owner, 9 Dec 2026): the pure rule, shared by the server check and its tests.
// Tables: feature_flags + user_flags (migration 20261209000001). Server check: lib/flags.ts.

export const FLAG_KEYS = ["new_version", "open_signup", "study_sets", "study_uploads", "study_chat", "study_tools"] as const;
export type FlagKey = (typeof FLAG_KEYS)[number];
export const MASTER_FLAG: FlagKey = "new_version";

export interface FlagRow {
  key: string;
  default_on: boolean;
  site_wide: boolean;
}

/**
 * Is `key` on for this student?
 * - FLAGS_OFF=1 in the environment turns every flag off (kill switch, no database needed).
 * - A flag missing from the table is off.
 * - Site-wide flags read only their default; others use the student's own row when there is one.
 * - Every flag except the master also needs the master on (site-wide ones: the master's default).
 */
export function resolveFlag(key: FlagKey, rows: FlagRow[], overrides: Map<string, boolean>, killed = false): boolean {
  if (killed) return false;
  const one = (k: string): boolean => {
    const row = rows.find((r) => r.key === k);
    if (!row) return false;
    if (row.site_wide) return row.default_on;
    return overrides.get(k) ?? row.default_on;
  };
  if (!one(key)) return false;
  if (key === MASTER_FLAG) return true;
  const master = rows.find((r) => r.key === MASTER_FLAG);
  if (!master) return false;
  return rows.find((r) => r.key === key)?.site_wide ? master.default_on : one(MASTER_FLAG);
}

/** Off unless this deployment runs the new version (NEW_VERSION=1, set on staging previews only), so the
 *  live site never even reads the flag tables. FLAGS_OFF=1 turns everything off anywhere. */
export const flagsKilled = () => process.env.NEW_VERSION !== "1" || process.env.FLAGS_OFF === "1";
