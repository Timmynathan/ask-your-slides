import { describe, expect, it, vi } from "vitest";
vi.mock("@/lib/agent/run", () => ({ CHAT_MODEL: "test-model" }));
vi.mock("@/lib/alerts", () => ({ noteFailure: async () => {} }));
import { checkPages, keepKnown, notesMarkdown, type Notes, type Quiz } from "@/lib/study-sets/tools";
import { latestTools, shownTool, STALE_GENERATING_MS } from "@/lib/study-sets/tool-status";

const file = { id: "f1", n: 1, title: "Lecture 5", kind: "pdf" as const, pages: 3, content_hash: "h", paths: [] };
const pages = [1, 2, 3].map((page) => ({ key: `F1-${page}`, file, page, text: `page ${page}` }));

describe("page references", () => {
  it("keeps only pages the model was given, upper-cased, once", () => {
    expect(keepKnown(["f1-2", "F1-2", "F1-9", " F1-3 "], new Set(["F1-2", "F1-3"]))).toEqual(["F1-2", "F1-3"]);
  });

  it("checks notes and lists the cited pages for the viewer", () => {
    const notes: Notes = { title: "MongoDB", sections: [{ heading: "BSON", points: [{ text: "Binary JSON", pages: ["F1-2", "F7-1"] }] }] };
    const { content, citations } = checkPages("notes", notes, pages);
    expect(content.sections[0].points[0].pages).toEqual(["F1-2"]);
    expect(citations).toEqual([{ slide_key: "F1-2", material_title: "Lecture 5", material_kind: "notes", slide_number: 2, file_id: "f1", page: 2, hash: "h" }]);
    expect(notesMarkdown(content)).toBe("## MongoDB\n\n### BSON\n- Binary JSON [[s:F1-2]]");
  });

  it("drops quiz questions without four options or a valid answer", () => {
    const quiz: Quiz = {
      questions: [
        { question: "Q1", options: ["a", "b", "c", "d"], answer: 2, explanation: "x", pages: ["F1-1"] },
        { question: "Q2", options: ["a", "b", "c"], answer: 1, explanation: "x", pages: [] },
      ],
    };
    expect(checkPages("quiz", quiz, pages).content.questions.map((q) => q.question)).toEqual(["Q1"]);
  });
});

describe("cut-off tools", () => {
  it("a tool generating for too long shows as failed", () => {
    const started = "2026-12-10T12:00:00Z";
    const t0 = Date.parse(started);
    expect(shownTool({ status: "generating", error: null, started_at: started }, t0 + 60_000).status).toBe("generating");
    expect(shownTool({ status: "generating", error: null, started_at: started }, t0 + STALE_GENERATING_MS + 1).status).toBe("failed");
    expect(shownTool({ status: "ready", error: null, started_at: started }, t0 + 10 * STALE_GENERATING_MS).status).toBe("ready");
  });

  it("latestTools picks the newest of each kind", () => {
    const rows = [
      { id: "b", kind: "quiz", status: "ready", error: null, started_at: new Date().toISOString() },
      { id: "a", kind: "quiz", status: "ready", error: null, started_at: new Date().toISOString() },
      { id: "c", kind: "notes", status: "ready", error: null, started_at: new Date().toISOString() },
    ];
    expect(latestTools(rows).map((r) => r.id)).toEqual(["c", "b"]);
  });
});

import { shuffleOptions } from "@/lib/study-sets/tools";
describe("shuffleOptions", () => {
  it("moves the options and keeps the answer pointing at the same text", () => {
    const q = { options: ["right", "w1", "w2", "w3"], answer: 0 };
    const positions = new Set<number>();
    for (let seed = 1; seed < 40; seed++) {
      let x = seed;
      const rand = () => ((x = (x * 9301 + 49297) % 233280) / 233280);
      const s = shuffleOptions(q, rand);
      expect(s.options[s.answer]).toBe("right");
      expect([...s.options].sort()).toEqual([...q.options].sort());
      positions.add(s.answer);
    }
    expect(positions.size).toBeGreaterThan(2);
  });
});

import { expectingWelcome, firstFileReading } from "@/lib/study-sets/tool-status";
import { freePlanLine } from "@/lib/study-sets/plan-text";
describe("first experience", () => {
  const now = new Date().toISOString();
  const old = new Date(Date.now() - 60 * 60_000).toISOString();
  it("shows the sample only while the first file is being read", () => {
    expect(firstFileReading([{ status: "reading", created_at: now, reading_started_at: now }], 600_000)).toBe(true);
    expect(firstFileReading([{ status: "reading", created_at: old, reading_started_at: old }], 600_000)).toBe(false);
    expect(firstFileReading([{ status: "reading", created_at: now, reading_started_at: now }, { status: "ready", created_at: old, reading_started_at: old }], 600_000)).toBe(false);
    expect(firstFileReading([], 600_000)).toBe(false);
  });
  it("waits for the welcome pack only just after the first file is ready", () => {
    expect(expectingWelcome({ ready: true, tools: 0, welcomeStartedAt: null })).toBe(true);
    expect(expectingWelcome({ ready: true, tools: 1, welcomeStartedAt: now })).toBe(true);
    expect(expectingWelcome({ ready: true, tools: 2, welcomeStartedAt: now })).toBe(false);
    expect(expectingWelcome({ ready: true, tools: 0, welcomeStartedAt: old })).toBe(false);
    expect(expectingWelcome({ ready: false, tools: 0, welcomeStartedAt: null })).toBe(false);
  });
  it("states the Free plan from the config", () => {
    expect(freePlanLine()).toBe("Free plan: 6 courses, 2 materials and 10 questions a day (20 on your first day). Notes, flashcards and quizzes count as a question each.");
  });
});
