import { describe, expect, it } from "vitest";
const { review, titleOverlap, parentIndexes } = await import("@/lib/past/share");

// The AI reviewer's course check for shared past papers (owner, 7 Dec 2026), on the real cases from the paper audit.
const course = (code: string, title: string, aliases: string[] = []) => ({ id: "c", code, title, aliases, code_confirmed: true });
const paper = (code: string | null, title: string | null, over: Partial<{ kind: string; readable: string; n: number }> = {}) => ({
  document: { kind: (over.kind ?? "question_paper") as "question_paper", readable: (over.readable ?? "clear") as "clear", summary: "A paper" },
  paper: { code_on_paper: code, title_on_paper: title, session_on_paper: "2024/2025", type: "exam" as const, total_marks: 60, duration: "2 hours", instructions: null },
  questions: Array.from({ length: over.n ?? 10 }, (_, i) => ({ number: `Q${i + 1}`, parent: null, section: null, text: `Question ${i + 1} about the course`, marks: 6, type: "explain" as const, options: [], confidence: "high" as const })),
  page_notes: [],
});

describe("shared paper review", () => {
  it("rejects another course's paper whose title contains this course's title (FIN 401 under ACC404)", () => {
    const r = review(course("ACC404", "Financial Management"), paper("FIN401", "Strategic Financial Management"), 9, null);
    expect(r.passed).toBe(false);
    expect(r.studentReason).toContain("FIN401");
  });
  it("rejects this code with another course's title (ACC401 Corporate Reporting and Ethics)", () => {
    expect(review(course("ACC401", "Advanced Financial Reporting"), paper("ACC401", "Corporate Reporting and Ethics"), 3, null).passed).toBe(false);
  });
  it("rejects Audit and Assurance I's paper for Audit and Assurance II", () => {
    expect(review(course("ACC407", "Audit and Assurance II"), paper("ACC 406", "Auditing"), 9, null).passed).toBe(false);
    expect(review(course("ACC407", "Audit and Assurance II"), paper("ACC 406", "Audit and Assurance I"), 9, null).passed).toBe(false);
  });
  it("passes the right paper, with or without the course's roman numeral", () => {
    expect(review(course("ACC407", "Audit and Assurance II"), paper("ACC 407", "Audit and Assurance"), 9, null).passed).toBe(true);
  });
  it("passes an old code listed as an alias, and a renumbered course with the same title", () => {
    expect(review(course("CSC420", "Database Management II", ["CSC403"]), paper("CSC 403", null), 8, null).passed).toBe(true);
    expect(review(course("CSC420", "Database Management II"), paper("CSC 421", "Database Management II"), 8, null).passed).toBe(true);
  });
  it("rejects notes, unreadable pages, copies, and an unlabelled paper the slides don't cover", () => {
    expect(review(course("ACC404", "Financial Management"), paper("ACC404", null, { kind: "notes_or_slides" }), 9, null).passed).toBe(false);
    expect(review(course("ACC404", "Financial Management"), paper("ACC404", null, { readable: "unreadable" }), 0, null).passed).toBe(false);
    expect(review(course("ACC404", "Financial Management"), paper("ACC404", null), 9, "2024/25 exam").passed).toBe(false);
    expect(review(course("ACC404", "Financial Management"), paper(null, null), 2, null).passed).toBe(false);
    expect(review(course("ACC404", "Financial Management"), paper(null, null), 8, null).passed).toBe(true);
  });
  it("compares titles by shared words", () => {
    expect(titleOverlap("Strategic Financial Management", "Financial Management")).toBeLessThan(0.85);
    expect(titleOverlap("Database Management II", "Database Management II")).toBe(1);
  });
});

describe("shared paper question parents", () => {
  it("keeps two sections' Q1s apart (MCM215, 8 Dec 2026)", () => {
    const q = (number: string, parent: string | null, section: string | null) => ({ number, parent, section });
    const qs = [q("Q1", null, "A"), q("Q1a", "Q1", "A"), q("Q1", null, "B"), q("Q1a", "Q1", "B"), q("Q2", null, null), q("Q2a", "Q2", null), q("Q9a", "Q9", null)];
    expect(parentIndexes(qs)).toEqual([null, 0, null, 2, null, 4, null]);
  });
});
