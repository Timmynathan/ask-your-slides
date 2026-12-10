import { describe, expect, it, vi } from "vitest";
vi.mock("@/lib/agent/run", () => ({ CHAT_MODEL: "test-model" }));
import { titleFromFile } from "@/lib/study-sets/topics";

describe("titleFromFile", () => {
  it("makes a readable topic name from a file name", () => {
    expect(titleFromFile("PAU-CSC420_Lecture5_MongoDB_Basics.pdf")).toBe("PAU-CSC420 Lecture5 MongoDB Basics");
    expect(titleFromFile("Week 3 notes.docx")).toBe("Week 3 notes");
    expect(titleFromFile("   ")).toBe("New topic");
    expect(titleFromFile("x".repeat(200)).length).toBe(120);
  });
});
