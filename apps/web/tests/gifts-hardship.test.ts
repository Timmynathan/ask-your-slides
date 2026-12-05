// Gift links and "Can't afford Finals?" (owner, 5 Dec 2026). The rules live in the database
// (claim_gift_link, approve_hardship_request: migration 20261205000001); these tests prove the routes
// around them: sign-in required, codes cleaned, the database's outcome passed back with the right
// message, hardship never granting by itself, the cap closing the form, and admin-only decisions.
import { beforeEach, describe, expect, it, vi } from "vitest";

type Row = Record<string, unknown>;
let authUser: { id: string; email: string } | null;
let rpcCalls: { name: string; args: Row }[];
let rpcResult: unknown;
let tables: Record<string, Row[]>;
let insertError: { code: string; message: string } | null;

function makeDb() {
  const from = (table: string) => {
    const filters: [string, unknown, boolean][] = [];
    const match = () => (tables[table] ?? []).filter((r) => filters.every(([k, v, neg]) => (neg ? r[k] !== v : r[k] === v)));
    const q = {
      select: () => q,
      eq: (k: string, v: unknown) => (filters.push([k, v, false]), q),
      neq: (k: string, v: unknown) => (filters.push([k, v, true]), q),
      gt: () => q,
      lte: () => q,
      in: () => q,
      order: () => q,
      limit: () => q,
      single: async () => ({ data: match()[0] ?? null, error: match()[0] ? null : { message: "none" } }),
      maybeSingle: async () => ({ data: match()[0] ?? null, error: null }),
      insert: async (row: Row) => {
        if (insertError) return { error: insertError };
        (tables[table] ??= []).push(row);
        return { error: null };
      },
      then: (resolve: (v: unknown) => void) => resolve({ data: match(), error: null, count: match().length }),
    };
    return q;
  };
  const rpc = async (name: string, args: Row) => {
    rpcCalls.push({ name, args });
    return { data: rpcResult, error: null };
  };
  return { from, rpc };
}

vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/admin", () => ({
  adminClient: () => makeDb(),
  must: <T,>(r: { data: T; error: { message: string } | null }) => {
    if (r.error) throw new Error(r.error.message);
    return r.data;
  },
}));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => ({ auth: { getUser: async () => ({ data: { user: authUser } }) } }) }));
vi.mock("@/lib/admin", () => ({ isAdminEmail: (e?: string | null) => e === "owner@askyourslides.com" }));

const post = (body: unknown) => new Request("http://x/api", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-12-05T12:00:00+01:00"));
  authUser = { id: "u1", email: "ada.obi@pau.edu.ng" };
  rpcCalls = [];
  rpcResult = null;
  insertError = null;
  tables = { profiles: [{ id: "u1", created_at: "2026-11-20T00:00:00Z" }], entitlements: [], hardship_requests: [] };
});

describe("POST /api/gift/claim", () => {
  it("needs a signed-in student", async () => {
    const { POST } = await import("@/app/api/gift/claim/route");
    authUser = null;
    expect((await POST(post({ code: "ABCDEFGH" }))).status).toBe(401);
    expect(rpcCalls).toHaveLength(0);
  });

  it("rejects a malformed code without asking the database", async () => {
    const { POST } = await import("@/app/api/gift/claim/route");
    const res = await POST(post({ code: "no!" }));
    expect(res.status).toBe(400);
    expect(rpcCalls).toHaveLength(0);
  });

  it("claims with the cleaned code and the plan's end date", async () => {
    const { POST } = await import("@/app/api/gift/claim/route");
    rpcResult = "claimed";
    const res = await POST(post({ code: " abcdefgh " }));
    expect(res.status).toBe(200);
    expect(rpcCalls[0]).toEqual({ name: "claim_gift_link", args: { p_code: "ABCDEFGH", p_user_id: "u1", p_ends_at: "2026-12-31T22:59:00.000Z", p_max: 2 } });
    expect((await res.json()).message).toMatch(/You're on Finals/);
  });

  it.each([
    ["used_up", 409, /2 friends/],
    ["already_finals", 409, /already on Finals/],
    ["tried_before", 409, /haven't had Finals before/],
    ["self", 409, /your own/],
    ["unknown", 404, /doesn't work/],
  ])("passes back %s", async (outcome, status, text) => {
    const { POST } = await import("@/app/api/gift/claim/route");
    rpcResult = outcome;
    const res = await POST(post({ code: "ABCDEFGH" }));
    expect(res.status).toBe(status);
    expect((await res.json()).message).toMatch(text);
  });

  it("stops after the plan's end date", async () => {
    const { POST } = await import("@/app/api/gift/claim/route");
    vi.setSystemTime(new Date("2027-01-01T00:00:00+01:00"));
    const res = await POST(post({ code: "ABCDEFGH" }));
    expect(res.status).toBe(409);
    expect(rpcCalls).toHaveLength(0);
  });
});

describe("POST /api/hardship", () => {
  it("records the note and never grants Finals", async () => {
    const { POST } = await import("@/app/api/hardship/route");
    const res = await POST(post({ reason: "I'm on a partial scholarship and can't pay this month." }));
    expect(res.status).toBe(200);
    expect(tables.hardship_requests).toEqual([{ user_id: "u1", email: "ada.obi@pau.edu.ng", reason: "I'm on a partial scholarship and can't pay this month." }]);
    expect(tables.entitlements).toHaveLength(0);
    expect(rpcCalls).toHaveLength(0);
  });

  it("asks for more than a word", async () => {
    const { POST } = await import("@/app/api/hardship/route");
    expect((await POST(post({ reason: "broke" }))).status).toBe(400);
    expect(tables.hardship_requests).toHaveLength(0);
  });

  it("one request per student", async () => {
    const { POST } = await import("@/app/api/hardship/route");
    insertError = { code: "23505", message: "duplicate" };
    const res = await POST(post({ reason: "I really can't afford it right now." }));
    expect(res.status).toBe(200);
    expect((await res.json()).outcome).toBe("already_sent");
  });

  it("closes once every place is taken", async () => {
    const { POST } = await import("@/app/api/hardship/route");
    tables.hardship_requests = Array.from({ length: 20 }, (_, i) => ({ id: `h${i}`, status: "approved" }));
    const res = await POST(post({ reason: "I really can't afford it right now." }));
    expect(res.status).toBe(409);
    expect((await res.json()).outcome).toBe("full");
  });

  it("refuses students already on Finals and signed-out visitors", async () => {
    const { POST } = await import("@/app/api/hardship/route");
    tables.entitlements = [{ id: "e1", user_id: "u1", plan: "finals", starts_at: "2026-12-01T00:00:00Z", ends_at: "2026-12-31T22:59:00Z", source: "gift" }];
    expect((await POST(post({ reason: "I really can't afford it right now." }))).status).toBe(409);
    authUser = null;
    expect((await POST(post({ reason: "I really can't afford it right now." }))).status).toBe(401);
  });
});

describe("POST /api/admin/hardship", () => {
  const id = "6f1c2c1e-1d2b-4a43-9c55-6a0c6f0b8a11";
  it("is a 404 for anyone but the owner", async () => {
    const { POST } = await import("@/app/api/admin/hardship/route");
    expect((await POST(post({ id, action: "approve" }))).status).toBe(404);
    expect(rpcCalls).toHaveLength(0);
  });

  it("approves with the cap and the end date", async () => {
    const { POST } = await import("@/app/api/admin/hardship/route");
    authUser = { id: "o", email: "owner@askyourslides.com" };
    rpcResult = "approved";
    expect((await POST(post({ id, action: "approve" }))).status).toBe(200);
    expect(rpcCalls[0]).toEqual({ name: "approve_hardship_request", args: { p_id: id, p_ends_at: "2026-12-31T22:59:00.000Z", p_admin: "owner@askyourslides.com", p_cap: 20 } });
  });

  it("says when the places are used up", async () => {
    const { POST } = await import("@/app/api/admin/hardship/route");
    authUser = { id: "o", email: "owner@askyourslides.com" };
    rpcResult = "full";
    const res = await POST(post({ id, action: "approve" }));
    expect(res.status).toBe(409);
    expect((await res.json()).message).toMatch(/HARDSHIP_PLACES/);
  });

  it("declines with a note", async () => {
    const { POST } = await import("@/app/api/admin/hardship/route");
    authUser = { id: "o", email: "owner@askyourslides.com" };
    rpcResult = "declined";
    expect((await POST(post({ id, action: "decline", note: "Sorry, places went quickly." }))).status).toBe(200);
    expect(rpcCalls[0].args).toEqual({ p_id: id, p_note: "Sorry, places went quickly.", p_admin: "owner@askyourslides.com" });
  });
});

describe("giftPopupDue", () => {
  it("shows at once for students who paid before the feature, after 3 days for new payers", async () => {
    const { giftPopupDue } = await import("@/lib/plans/gifts");
    const now = new Date("2026-12-08T12:00:00+01:00");
    expect(giftPopupDue(new Date("2026-11-28T10:00:00+01:00"), now)).toBe(true);
    expect(giftPopupDue(new Date("2026-12-05T22:00:00+01:00"), now)).toBe(true);
    expect(giftPopupDue(new Date("2026-12-06T09:00:00+01:00"), now)).toBe(false);
    expect(giftPopupDue(new Date("2026-12-05T11:00:00+01:00"), new Date("2026-12-05T11:01:00+01:00"))).toBe(true);
    expect(giftPopupDue(new Date("2026-12-06T09:00:00+01:00"), new Date("2026-12-09T09:00:00+01:00"))).toBe(true);
    expect(giftPopupDue(null, now)).toBe(false);
  });
});

describe("POST /api/referral/claim", () => {
  it("needs a signed-in student", async () => {
    const { POST } = await import("@/app/api/referral/claim/route");
    authUser = null;
    expect((await POST()).status).toBe(401);
    expect(rpcCalls).toHaveLength(0);
  });

  it("claims with the goal and the plan's end date", async () => {
    const { POST } = await import("@/app/api/referral/claim/route");
    rpcResult = "claimed";
    const res = await POST();
    expect(res.status).toBe(200);
    expect(rpcCalls[0]).toEqual({ name: "claim_referral_reward", args: { p_user_id: "u1", p_ends_at: "2026-12-31T22:59:00.000Z", p_goal: 5 } });
  });

  it.each([
    ["not_enough", /5 friends/],
    ["already_claimed", /already claimed/],
    ["already_finals", /already on Finals/],
  ])("passes back %s", async (outcome, text) => {
    const { POST } = await import("@/app/api/referral/claim/route");
    rpcResult = outcome;
    const res = await POST();
    expect(res.status).toBe(409);
    expect((await res.json()).message).toMatch(text);
  });
});
