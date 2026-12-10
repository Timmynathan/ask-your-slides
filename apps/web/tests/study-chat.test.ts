import { describe, expect, it } from "vitest";
import { createCitationFilter } from "@/lib/agent/citations";
import { PICTURE_ON_PAGE, fileKey, pageKey, parsePageKey } from "@/lib/study-sets/keys";
import { setContext } from "@/lib/study-sets/prompt";

describe("study page keys", () => {
  it("make and read F<file>-<page>", () => {
    expect(fileKey(2)).toBe("F2");
    expect(pageKey(2, 14)).toBe("F2-14");
    expect(parsePageKey("F2-14")).toEqual({ n: 2, page: 14 });
    expect(parsePageKey("f1-3")).toEqual({ n: 1, page: 3 });
    expect(parsePageKey("CSC420-07-10")).toBeNull();
  });

  it("pass the course chat's citation filter: retrieved keys only", () => {
    const allowed = new Set(["F1-12"]);
    const f = createCitationFilter({ isAllowed: (k) => allowed.has(k), onCited: () => {}, onInvalid: () => {} });
    const out = f.push("BSON is binary JSON [[s:F1-12]] and indexes help [[s:F1-99]].") + f.flush();
    expect(out).toContain("[[s:F1-12]]");
    expect(out).not.toContain("F1-99");
  });
});

describe("pages with pictures", () => {
  it("diagrams and charts count; logos and short brackets don't", () => {
    expect(PICTURE_ON_PAGE.test('[Diagram: DATABASE "School" → COLLECTIONS "Student"]')).toBe(true);
    expect(PICTURE_ON_PAGE.test("[Chart showing sales by month, rising from 10 to 40]")).toBe(true);
    expect(PICTURE_ON_PAGE.test("[Pan-Atlantic University School of Science and Technology logo]")).toBe(false);
    expect(PICTURE_ON_PAGE.test("[unreadable]")).toBe(false);
  });
});

describe("setContext", () => {
  it("lists the files with their numbers and page counts", () => {
    const t = setContext({ title: "Databases", school: "UNILAG" }, [{ n: 1, title: "Lecture 5", kind: "pdf", pages: 32 }, { n: 2, title: "My notes", kind: "photos", pages: 1 }], "Ada");
    expect(t).toContain("Course: Databases, at UNILAG.");
    expect(t).toContain('- F1: "Lecture 5" (PDF, 32 pages)');
    expect(t).toContain('- F2: "My notes" (photos, 1 page)');
    expect(t).toContain("Ada");
  });
});
