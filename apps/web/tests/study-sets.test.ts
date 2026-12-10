import { describe, expect, it } from "vitest";
import { FINALS_STUDY_SETS, FREE_STUDY_SETS } from "@/lib/plans/config";
import { cleanText, isOpenAccount, limitProblem, studySetLimit } from "@/lib/study-sets/rules";

describe("study set limits", () => {
  it("Free holds 6 courses, Finals the larger cap", () => {
    expect(FREE_STUDY_SETS).toBe(6);
    expect(studySetLimit("free")).toBe(6);
    expect(studySetLimit("finals")).toBe(FINALS_STUDY_SETS);
  });

  it("allows a set below the limit and explains when it's reached", () => {
    expect(limitProblem("free", 0)).toBeNull();
    expect(limitProblem("free", 5)).toBeNull();
    expect(limitProblem("free", 6)).toMatch(/Free plan includes 6 courses/);
    expect(limitProblem("finals", 1)).toBeNull();
    expect(limitProblem("finals", FINALS_STUDY_SETS)).toMatch(/Delete one/);
  });
});

describe("cleanText", () => {
  it("trims, collapses spaces and turns empty into null", () => {
    expect(cleanText("  Organic   Chemistry ")).toBe("Organic Chemistry");
    expect(cleanText("   ")).toBeNull();
    expect(cleanText(null)).toBeNull();
    expect(cleanText(undefined)).toBeNull();
  });
});

describe("isOpenAccount", () => {
  it("PAU addresses keep the PAU flow; others are open accounts", () => {
    expect(isOpenAccount("ada.obi@pau.edu.ng")).toBe(false);
    expect(isOpenAccount("Ada.Obi@PAU.edu.ng")).toBe(false);
    expect(isOpenAccount("someone@gmail.com")).toBe(true);
    expect(isOpenAccount(null)).toBe(true);
  });
});
