import { describe, expect, it, vi } from "vitest";
vi.mock("@/lib/agent/run", () => ({ CHAT_MODEL: "test-model" }));
import { codePrefix, fallbackExamples } from "@/lib/study-sets/examples";

describe("example courses fallback", () => {
  it("makes a code prefix from the programme", () => {
    expect(codePrefix("Computer Science")).toBe("COS");
    expect(codePrefix("Economics")).toBe("ECO");
    expect(codePrefix("")).toBe("GEN");
  });
  it("numbers them for the level", () => {
    expect(fallbackExamples("Economics", 300)).toEqual(["ECO 301", "ECO 303", "ECO 305"]);
  });
});
