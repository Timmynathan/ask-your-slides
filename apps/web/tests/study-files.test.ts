import { describe, expect, it } from "vitest";
import { UPLOADS_ALLOWED } from "@/lib/plans/config";
import { canStartReading, checkFiles, fileLimitProblem } from "@/lib/study-sets/file-rules";
import { contentHash } from "@/lib/study-sets/hash";
import { DOC_TYPES } from "@/lib/uploads/documents";

const MB = 1024 * 1024;

describe("checkFiles", () => {
  it("takes one document, or photos together", () => {
    expect(checkFiles([{ type: DOC_TYPES.pdf, size: MB }])).toEqual({ kind: "pdf" });
    expect(checkFiles([{ type: DOC_TYPES.pptx, size: MB }])).toEqual({ kind: "pptx" });
    expect(checkFiles([{ type: "image/jpeg", size: MB }, { type: "image/png", size: MB }])).toEqual({ kind: "photos" });
  });
  it("refuses mixes, two documents, other types, too big, empty and too many photos", () => {
    expect(checkFiles([{ type: DOC_TYPES.pdf, size: MB }, { type: "image/jpeg", size: MB }])).toHaveProperty("error");
    expect(checkFiles([{ type: DOC_TYPES.pdf, size: MB }, { type: DOC_TYPES.docx, size: MB }])).toHaveProperty("error");
    expect(checkFiles([{ type: "application/zip", size: MB }])).toHaveProperty("error");
    expect(checkFiles([{ type: DOC_TYPES.pdf, size: 31 * MB }])).toHaveProperty("error");
    expect(checkFiles([{ type: DOC_TYPES.pdf, size: 0 }])).toHaveProperty("error");
    expect(checkFiles(Array.from({ length: 11 }, () => ({ type: "image/jpeg", size: MB })))).toHaveProperty("error");
    expect(checkFiles([])).toHaveProperty("error");
  });
});

describe("fileLimitProblem", () => {
  it("Free keeps 2 files", () => {
    expect(UPLOADS_ALLOWED.free).toBe(2);
    expect(fileLimitProblem("free", 1)).toBeNull();
    expect(fileLimitProblem("free", 2)).toMatch(/Free plan includes 2 uploads/);
    expect(fileLimitProblem("finals", 2)).toBeNull();
  });
});

describe("canStartReading", () => {
  const now = Date.parse("2026-12-10T12:00:00Z");
  const stale = 10 * 60_000;
  it("starts a new or failed file, and one cut off mid-read, never one reading now", () => {
    expect(canStartReading("uploading", null, now, stale)).toBe(true);
    expect(canStartReading("failed", null, now, stale)).toBe(true);
    expect(canStartReading("reading", "2026-12-10T11:58:00Z", now, stale)).toBe(false);
    expect(canStartReading("reading", "2026-12-10T11:40:00Z", now, stale)).toBe(true);
    expect(canStartReading("ready", null, now, stale)).toBe(false);
  });
});

describe("contentHash", () => {
  const a = "a".repeat(64);
  const b = "b".repeat(64);
  it("a document is its own hash; photos hash their hashes in order", () => {
    expect(contentHash("pdf", [a])).toBe(a);
    expect(contentHash("photos", [a])).not.toBe(a);
    expect(contentHash("photos", [a, b])).toBe(contentHash("photos", [a, b]));
    expect(contentHash("photos", [a, b])).not.toBe(contentHash("photos", [b, a]));
    expect(contentHash("photos", [a, b])).toMatch(/^[0-9a-f]{64}$/);
  });
});
