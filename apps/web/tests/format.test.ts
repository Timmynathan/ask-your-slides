import { describe, expect, it } from "vitest";
import { chipLabel, markersToLinks, plainAnswer, splitAnswer, splitReveal } from "@/lib/study/format";

describe("splitAnswer", () => {
  it("separates slide text and general blocks", () => {
    expect(splitAnswer("ACID is four properties. [[s:A-01-1]]\n<general>\nA memory aid.\n</general>\nMore.")).toEqual([
      { kind: "slides", text: "ACID is four properties. [[s:A-01-1]]" },
      { kind: "general", text: "A memory aid." },
      { kind: "slides", text: "More." },
    ]);
  });
  it("treats an unclosed block as general while it streams", () => {
    expect(splitAnswer("Your slides don't cover this.\n<general>\nProof-of-stake is")).toEqual([
      { kind: "slides", text: "Your slides don't cover this." },
      { kind: "general", text: "Proof-of-stake is" },
    ]);
  });
  it("hides a tag that is still being typed", () => {
    expect(splitAnswer("Text <gene")).toEqual([{ kind: "slides", text: "Text" }]);
  });

  it("a paragraph citing a slide inside <general> is shown outside the box (answer review, 30 Nov 2026)", () => {
    const raw =
      "Intro. [[s:A-01-1]]\n<general>\nThink of a bank.\n\nYour slides also say it failed in 1865. [[s:A-06-5]]\n\nA tip for revision.\n```mermaid\nflowchart TD\n\nA --> B\n```\n</general>";
    expect(splitAnswer(raw)).toEqual([
      { kind: "slides", text: "Intro. [[s:A-01-1]]" },
      { kind: "general", text: "Think of a bank." },
      { kind: "slides", text: "Your slides also say it failed in 1865. [[s:A-06-5]]" },
      { kind: "general", text: "A tip for revision.\n```mermaid\nflowchart TD\n\nA --> B\n```" },
    ]);
    // No citation: the box is untouched.
    expect(splitAnswer("<general>\nOne.\n\nTwo.\n</general>")).toEqual([{ kind: "general", text: "One.\n\nTwo." }]);
    expect(splitAnswer("Text a < b")).toEqual([{ kind: "slides", text: "Text a < b" }]);
  });
});

describe("markersToLinks", () => {
  it("turns markers into cite links and hides a half-typed one", () => {
    expect(markersToLinks("Fast. [[s:CSC420-02-21]]")).toBe("Fast.  [CSC420-02-21](#cite:CSC420-02-21)");
    expect(markersToLinks("Fast. [[s:CSC4")).toBe("Fast. ");
  });
});

describe("chipLabel", () => {
  it("formats by kind", () => {
    expect(chipLabel({ slide_key: "CSC420-02-12", material_title: "Transactions and Indexing", material_kind: "slides", slide_number: 12 }))
      .toBe("Transactions and Indexing · Slide 12");
    expect(chipLabel({ slide_key: "CSC402-07-4", material_title: "Contextual Integrity", material_kind: "reading", slide_number: 4 }))
      .toBe("Reading: Contextual Integrity · p. 4");
    expect(chipLabel({ slide_key: "CSC402-07-4" })).toBe("Slide 4");
  });
  it("names the other topic in a topic chat", () => {
    expect(chipLabel({ slide_key: "CSC420-05-22", material_title: "Functions", material_kind: "slides", slide_number: 22,
      topic_title: "Functions, procedures and triggers", outside_topic: true }, { showTopic: true }))
      .toBe("Functions, procedures and triggers › Functions · Slide 22");
  });
  it("skips the topic when the material title already says it", () => {
    expect(chipLabel({ slide_key: "CSC420-05-22", material_title: "Functions, Procedures and Triggers", material_kind: "slides",
      slide_number: 22, topic_title: "Functions, procedures and triggers", outside_topic: true }, { showTopic: true }))
      .toBe("Functions, Procedures and Triggers · Slide 22");
  });
});

describe("chips for Word sections, notebooks and code (PRD F11)", () => {
  it("shows the label instead of a slide number, without repeating the document's own heading", () => {
    expect(chipLabel({ slide_key: "ISM413-08-3", material_title: "LAW OF PRIVACY", material_kind: "notes", label: "Law of Privacy › Exceptions" })).toBe(
      "LAW OF PRIVACY · Exceptions",
    );
    expect(chipLabel({ slide_key: "ISM415-09-2", material_title: "Basics of Numpy", material_kind: "practical", label: "Cells 8–25" })).toBe(
      "Basics of Numpy · Cells 8–25",
    );
    expect(chipLabel({ slide_key: "ISM410-07-1", material_title: "PlayerMovement.cs", material_kind: "practical", label: "lines 1–20" })).toBe(
      "PlayerMovement.cs · lines 1–20",
    );
  });
  it("marks student work and shortens long labels", () => {
    expect(chipLabel({ slide_key: "ISM411-05-2", material_title: "Mergers case study", material_kind: "other", slide_number: 2, student_work: true })).toBe(
      "Student presentation: Mergers case study · p. 2",
    );
    const long = chipLabel({ slide_key: "X-01-1", material_title: "Notes", material_kind: "notes", label: "Between Government and the Press › 2. Licensing and Operational Restrictions" });
    expect(long.endsWith("…")).toBe(true);
    expect(long.length).toBeLessThan(60);
  });
});

describe("practice answers behind Show answer", () => {
  const text = "**1. What is libel?**\n<answer>\nDefamation in permanent form. [[s:ISM413-07-3]]\n<general>\nThink print.\n</general>\n</answer>\n\n**2. What is slander?**\n<answer>\nTransient form.\n</answer>";
  it("splits each answer out of the text", () => {
    expect(splitReveal(text).map((p) => [p.kind, p.text.trim().slice(0, 20)])).toEqual([
      ["text", "**1. What is libel?*"],
      ["answer", "Defamation in perman"],
      ["text", "**2. What is slander"],
      ["answer", "Transient form."],
    ]);
  });
  it("keeps the explanation box inside an answer", () => {
    expect(splitAnswer(splitReveal(text)[1].text).map((s) => s.kind)).toEqual(["slides", "general"]);
  });
  it("hides a tag still being typed and keeps an unclosed answer hidden", () => {
    expect(splitReveal("**1. Q?**\n<answ").map((p) => p.kind)).toEqual(["text"]);
    expect(splitReveal("**1. Q?**\n<answer>\nHalf an ans").map((p) => p.kind)).toEqual(["text", "answer"]);
  });
  it("answers without the tag show as before", () => {
    expect(splitReveal("Plain answer.")).toEqual([{ kind: "text", text: "Plain answer." }]);
  });
  it("copies without markup", () => {
    expect(plainAnswer(text)).not.toMatch(/<\/?(answer|general)>|\[\[s:/);
  });
});

describe("web chips", () => {
  it("shows a web page as its site name and hides it when copying", () => {
    expect(markersToLinks("Hard. [[w:https://www.lancaster.ac.uk/tsp]]")).toBe("Hard.  [lancaster.ac.uk](#web:https://www.lancaster.ac.uk/tsp)");
    expect(markersToLinks("Hard. [[w:htt")).toBe("Hard. ");
    expect(plainAnswer("Hard. [[w:https://x.org/a]] Done.")).toBe("Hard. Done.");
  });
});

describe("web answers have no 'beyond your slides' box", () => {
  it("shows a web-only answer as plain text, without <general> or Going further", () => {
    const text = "CI/CD automates releases. [[w:https://a.org/x]]\n\n<general>\n**Going further:** Pipelines run in stages. [[w:https://b.org/y]]\n</general>";
    expect(splitAnswer(text)).toEqual([{ kind: "slides", text: "CI/CD automates releases. [[w:https://a.org/x]]\n\n\nPipelines run in stages. [[w:https://b.org/y]]" }]);
  });
  it("keeps the box when the answer also cites slides", () => {
    const text = "Fast. [[s:CSC420-02-21]] [[w:https://a.org/x]]\n<general>\nMore.\n</general>";
    expect(splitAnswer(text).map((s) => s.kind)).toEqual(["slides", "general"]);
  });
});
