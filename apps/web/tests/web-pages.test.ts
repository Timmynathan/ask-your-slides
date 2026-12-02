import { describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
import { numberWebPages } from "@/lib/agent/background-research";

describe("numberWebPages (Search the web, 2 Dec 2026)", () => {
  it("numbers real pages by first use, reuses a number, and drops addresses the search didn't return", () => {
    const notes = "- Big-O keeps the dominant term <https://www.geeksforgeeks.org/big-o/>.\n- TSP is hard <https://lancaster.ac.uk/tsp>.\n- Made up <https://fake.example/x>.\n- Again <http://geeksforgeeks.org/big-o>";
    const r = numberWebPages(notes, [
      { url: "https://lancaster.ac.uk/tsp", title: "TSP" },
      { url: "https://www.geeksforgeeks.org/big-o/", title: "Big O" },
    ]);
    expect(r.notes).toBe("- Big-O keeps the dominant term [1].\n- TSP is hard [2].\n- Made up.\n- Again [1]");
    expect(r.pages.map((p) => [p.n, p.url])).toEqual([[1, "https://www.geeksforgeeks.org/big-o/"], [2, "https://lancaster.ac.uk/tsp"]]);
  });
});
