// New slides go as ONE email per student (owner, 29 Nov 2026): several queued courses for the same
// student become one email listing them all, and count as one send toward the daily and weekly limits.
import { beforeAll, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
const sent: { to: string; subject: string; html: string }[] = [];
vi.mock("@/lib/email/send", async (orig) => ({
  ...(await orig<typeof import("@/lib/email/send")>()),
  sendEmail: vi.fn(async (to: string, e: { subject: string; html: string }) => {
    sent.push({ to, subject: e.subject, html: e.html });
    return { id: `re_${sent.length}`, error: null };
  }),
}));
beforeAll(() => {
  process.env.SUPABASE_SECRET_KEY = "test-secret-key";
});

// A tiny stand-in for the Supabase client: enough of select/filter/update/insert for the queue.
function fakeDb(tables: Record<string, Record<string, unknown>[]>) {
  const updates: { table: string; id: unknown; patch: Record<string, unknown> }[] = [];
  const inserts: { table: string; row: Record<string, unknown> }[] = [];
  function from(table: string) {
    let rows = [...(tables[table] ?? [])];
    let head = false;
    const q: any = {
      select: (_c: string, o?: { head?: boolean }) => ((head = !!o?.head), q),
      eq: (k: string, v: unknown) => ((rows = rows.filter((r) => r[k] === v)), q),
      in: (k: string, v: unknown[]) => ((rows = rows.filter((r) => v.includes(r[k]))), q),
      gte: () => q, lte: () => q, gt: () => q, order: () => q, limit: () => q,
      update: (patch: Record<string, unknown>) => ({ eq: async (_k: string, id: unknown) => (updates.push({ table, id, patch }), { error: null }) }),
      insert: async (row: Record<string, unknown>) => (inserts.push({ table, row }), { error: null }),
      then: (res: (v: unknown) => unknown) => res(head ? { count: table === "email_sends" ? 0 : rows.length, error: null } : { data: rows, error: null }),
    };
    return q;
  }
  return { db: { from, rpc: async () => ({ data: 0, error: null }) } as any, updates, inserts };
}

describe("new-slides emails", () => {
  it("several queued courses for one student become one email listing them all", async () => {
    const { runEmailQueue } = await import("@/lib/email/queue");
    const course = (id: string, code: string, title: string) => ({ id, code, programme: "computer-science", title });
    const row = (id: string, user_id: string, course_id: string) => ({ id, user_id, type: "newslides", course_id, created_at: "2026-11-29T10:00:00Z", attempts: 0, status: "queued" });
    const { db, updates, inserts } = fakeDb({
      email_queue: [row("q1", "u1", "c1"), row("q2", "u1", "c2"), row("q3", "u1", "c3"), row("q4", "u2", "c1")],
      profiles: [
        { id: "u1", email: "a@pau.edu.ng", display_name: "Tolu Ade", email_updates: true },
        { id: "u2", email: "b@pau.edu.ng", display_name: "Ada", email_updates: true },
      ],
      courses: [course("c1", "CSC401", "Compilers"), course("c2", "CSC403", "Networks"), course("c3", "CSC405", "Graphics")],
      entitlements: [], conversations: [], email_sends: [],
    });
    const out = await runEmailQueue(db, new Date("2026-11-29T12:00:00Z"), []);
    expect(out.sent).toBe(2);
    expect(sent.map((s) => s.to).sort()).toEqual(["a@pau.edu.ng", "b@pau.edu.ng"]);
    const a = sent.find((s) => s.to === "a@pau.edu.ng")!;
    expect(a.subject).toBe("New slides in 3 of your courses");
    for (const t of ["CSC 401 Compilers", "CSC 403 Networks", "CSC 405 Graphics"]) expect(a.html).toContain(t);
    expect(sent.find((s) => s.to === "b@pau.edu.ng")!.subject).toBe("New slides in Compilers");
    // Every queued row is marked sent; one send row per email (so the limits count emails, not courses).
    expect(new Set(updates.filter((u) => u.patch.status === "sent").map((u) => u.id))).toEqual(new Set(["q1", "q2", "q3", "q4"]));
    expect(inserts.filter((i) => i.table === "email_sends")).toHaveLength(2);
  });
});
