import { describe, expect, it } from "vitest";
import { csvCell, surveyBannerDue, SurveyAnswers, surveyCsv, validContact } from "@/lib/feedback/survey";

const now = new Date("2026-12-11T12:00:00Z");
const daysAgo = (d: number) => new Date(now.getTime() - d * 86_400_000).toISOString();

describe("feedback banner", () => {
  it("shows to a student who hasn't seen it", () => expect(surveyBannerDue(null, now)).toBe(true));
  it("never shows after submitting", () => expect(surveyBannerDue({ submitted_at: daysAgo(1), dismiss_count: 0, dismissed_at: null }, now)).toBe(false));
  it("hides for 3 days after one close", () => {
    expect(surveyBannerDue({ submitted_at: null, dismiss_count: 1, dismissed_at: daysAgo(2.9) }, now)).toBe(false);
    expect(surveyBannerDue({ submitted_at: null, dismiss_count: 1, dismissed_at: daysAgo(3) }, now)).toBe(true);
  });
  it("never shows after two closes", () => expect(surveyBannerDue({ submitted_at: null, dismiss_count: 2, dismissed_at: daysAgo(30) }, now)).toBe(false));
});

describe("feedback answers", () => {
  const ok = { helped: 4, topFeature: "quiz", preferredMode: "loaded", wouldUpload: "finals", nextSemester: "yes" };
  it("accepts the required answers alone", () => expect(SurveyAnswers.safeParse(ok).success).toBe(true));
  it("refuses a missing required answer", () => expect(SurveyAnswers.safeParse({ ...ok, nextSemester: undefined }).success).toBe(false));
  it("refuses a score outside 1-5", () => expect(SurveyAnswers.safeParse({ ...ok, helped: 6 }).success).toBe(false));
  it("checks the contact", () => {
    expect(validContact("ada.obi@pau.edu.ng")).toBe(true);
    expect(validContact("+234 801 234 5678")).toBe(true);
    expect(validContact("0801-234-5678")).toBe(true);
    expect(validContact("12345")).toBe(false);
    expect(validContact("call me")).toBe(false);
    expect(SurveyAnswers.safeParse({ ...ok, contact: "nope" }).success).toBe(false);
    expect(SurveyAnswers.safeParse({ ...ok, contact: "" }).success).toBe(true);
  });
});

describe("feedback CSV", () => {
  it("quotes commas, quotes and new lines, and defuses formulas", () => {
    expect(csvCell('a, "b"\nc')).toBe('"a, ""b""\nc"');
    expect(csvCell("=HYPERLINK(1)")).toBe("'=HYPERLINK(1)");
    expect(csvCell("+234 801 234 5678")).toBe("+234 801 234 5678");
    expect(csvCell("+SUM(A1)")).toBe("'+SUM(A1)");
    expect(csvCell(-3)).toBe("-3");
    expect(csvCell(null)).toBe("");
  });
  it("writes labels and the prize-draw column", () => {
    const csv = surveyCsv([{ submitted_at: "2026-12-11T10:00:00Z", user_id: "u1", email: "a@pau.edu.ng", programme: "computer-science", level: 400, plan: "free", helped: 5, top_feature: "past", preferred_mode: "upload", would_upload: "cash", finals_worth: null, missing: null, next_semester: "maybe", contact: null }]);
    const [header, line] = csv.trim().split("\r\n");
    expect(header.split(",")).toHaveLength(15);
    expect(line).toContain("Past questions");
    expect(line).toContain("Yes, for cash");
    expect(line.endsWith(",no")).toBe(true);
  });
});
