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

/** How long after the first file is ready the page waits for the welcome pack (notes, quiz, suggestions). */
export const WELCOME_WAIT_MS = 3 * 60_000;

/** Is the welcome pack still on its way? Ready files, fewer than 2 tools so far, and either not started
 *  yet (it starts right after the read) or started in the last WELCOME_WAIT_MS. */
export function expectingWelcome(opts: { ready: boolean; tools: number; welcomeStartedAt: string | null }): boolean {
  if (!opts.ready || opts.tools >= 2) return false;
  if (!opts.welcomeStartedAt) return true;
  return Date.now() - new Date(opts.welcomeStartedAt).getTime() < WELCOME_WAIT_MS;
}

/** The first file is still being read: nothing ready yet, one uploading or reading (not cut off). */
export function firstFileReading(files: { status: string; created_at: string; reading_started_at: string | null }[], staleMs: number): boolean {
  const now = Date.now();
  if (files.some((f) => f.status === "ready")) return false;
  return files.some((f) => (f.status === "uploading" || f.status === "reading") && now - new Date(f.reading_started_at ?? f.created_at).getTime() < staleMs);
}
