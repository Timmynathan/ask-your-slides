import { describe, expect, it } from "vitest";
import { resolveFlag, type FlagRow } from "@/lib/flags-shared";

const rows = (over: Partial<Record<string, Partial<FlagRow>>> = {}): FlagRow[] =>
  [
    { key: "new_version", default_on: false, site_wide: false },
    { key: "open_signup", default_on: false, site_wide: true },
    { key: "study_sets", default_on: false, site_wide: false },
  ].map((r) => ({ ...r, ...over[r.key] }));
const none = new Map<string, boolean>();

describe("feature flags", () => {
  it("everything is off by default", () => {
    for (const k of ["new_version", "open_signup", "study_sets"] as const) expect(resolveFlag(k, rows(), none)).toBe(false);
  });

  it("a flag missing from the table is off (e.g. production without the migration)", () => {
    expect(resolveFlag("study_sets", [], new Map([["study_sets", true], ["new_version", true]]))).toBe(false);
  });

  it("a student's own row turns a flag on, but only with the master switch on too", () => {
    expect(resolveFlag("study_sets", rows(), new Map([["study_sets", true]]))).toBe(false);
    expect(resolveFlag("study_sets", rows(), new Map([["study_sets", true], ["new_version", true]]))).toBe(true);
  });

  it("a student's row can turn off a flag that is on by default", () => {
    const r = rows({ new_version: { default_on: true }, study_sets: { default_on: true } });
    expect(resolveFlag("study_sets", r, none)).toBe(true);
    expect(resolveFlag("study_sets", r, new Map([["study_sets", false]]))).toBe(false);
    expect(resolveFlag("study_sets", r, new Map([["new_version", false]]))).toBe(false);
  });

  it("site-wide flags ignore per-student rows and need the master's default", () => {
    expect(resolveFlag("open_signup", rows(), new Map([["open_signup", true], ["new_version", true]]))).toBe(false);
    expect(resolveFlag("open_signup", rows({ open_signup: { default_on: true } }), none)).toBe(false);
    expect(resolveFlag("open_signup", rows({ open_signup: { default_on: true }, new_version: { default_on: true } }), none)).toBe(true);
  });

  it("the kill switch turns everything off", () => {
    const r = rows({ new_version: { default_on: true }, study_sets: { default_on: true } });
    expect(resolveFlag("study_sets", r, none, true)).toBe(false);
  });
});
