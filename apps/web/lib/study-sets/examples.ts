// Example courses for a new student outside PAU (new version, 10 Dec 2026; owner): from what they study and their
// level, three course names like the ones on their timetable ("CSC 401: Compiler Construction"), shown greyed out
// on the dashboard for them to rename. A small model call (~0.01 US cent); a simple fallback if it fails.
import "server-only";
import { anthropic } from "@ai-sdk/anthropic";
import { generateText, Output } from "ai";
import { z } from "zod";
import { CHAT_MODEL } from "@/lib/agent/run";

/** "Computer Science" → "COM"; "Mass Communication" → "MAC" (first letters, else the first three). */
export function codePrefix(programme: string): string {
  const words = programme.replace(/[^a-zA-Z ]/g, " ").split(/\s+/).filter((w) => w.length > 2 && !/^(and|of|the|with|for)$/i.test(w));
  if (!words.length) return "GEN";
  const p = words.length >= 2 ? (words[0].slice(0, 2) + words[1][0]) : words[0].slice(0, 3);
  return p.toUpperCase();
}

export function fallbackExamples(programme: string, level: number): string[] {
  const p = codePrefix(programme);
  return [`${p} ${level + 1}`, `${p} ${level + 3}`, `${p} ${level + 5}`];
}

export async function exampleCourses(programme: string, level: number, school: string | null): Promise<string[]> {
  try {
    const { output } = await generateText({
      model: anthropic(CHAT_MODEL),
      system:
        "You suggest typical university courses for a student, in the style of a Nigerian university timetable: a course code (3 letters, a space, 3 digits whose first digit is the level's hundreds) and a short title, like \"CSC 401: Compiler Construction\". Give real, common courses for that programme and level.",
      messages: [{ role: "user", content: `Programme: ${programme}\nLevel: ${level}\n${school ? `School: ${school}\n` : ""}Suggest 3 courses.` }],
      output: Output.object({ schema: z.object({ courses: z.array(z.string().max(80)).min(1).max(5) }) }),
      maxOutputTokens: 150,
      providerOptions: { anthropic: { thinking: { type: "disabled" } } },
    });
    const list = output.courses.map((c) => c.trim()).filter((c) => c.length >= 3 && c.length <= 80).slice(0, 3);
    if (list.length === 3) return list;
  } catch (e) {
    console.error("example courses failed; using the fallback", e instanceof Error ? e.message : e);
  }
  return fallbackExamples(programme, level);
}
