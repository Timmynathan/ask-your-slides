// Study tools (new version, 10 Dec 2026): pure, shared by the server and the tests.

/** A tool still "generating" after this long was cut off (the server stopped): shown as failed. */
export const STALE_GENERATING_MS = 5 * 60_000;

/** How a study tool is shown: one cut off mid-way shows as failed, so the student can make it again. */
export function shownTool<T extends { status: string; error: string | null; started_at?: string | null }>(o: T, now: number): T {
  if (o.status !== "generating" || !o.started_at) return o;
  return now - new Date(o.started_at).getTime() > STALE_GENERATING_MS ? { ...o, status: "failed", error: "This stopped before it finished. Try again." } : o;
}

/** The latest of each kind, newest first in `rows`, as shown now. */
export function latestTools<T extends { kind: string; status: string; error: string | null; started_at?: string | null }>(rows: T[], kinds: readonly string[] = ["notes", "flashcards", "quiz"]): T[] {
  const now = Date.now();
  return kinds.map((k) => rows.find((o) => o.kind === k)).filter((o): o is T => !!o).map((o) => shownTool(o, now));
}
