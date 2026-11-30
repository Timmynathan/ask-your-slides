// Typed-wrong PAU emails (owner, 30 Nov 2026): a soft check before the code is sent, and Resend's bounce
// webhook recorded so the code screen can say the address doesn't exist.
import { createHmac } from "node:crypto";
import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
const inserted: unknown[] = [];
vi.mock("@/lib/supabase/admin", () => ({
  adminClient: () => ({ from: () => ({ insert: async (rows: unknown) => (inserted.push(rows), { error: null }) }) }),
}));

const raw = Buffer.from("resend-secret-bytes").toString("base64");
function signed(payload: object, secret = raw) {
  const body = JSON.stringify(payload);
  const ts = String(Math.floor(Date.now() / 1000));
  const sig = createHmac("sha256", Buffer.from(secret, "base64")).update(`msg_1.${ts}.${body}`).digest("base64");
  return new Request("http://x/api/email/resend-webhook", { method: "POST", body, headers: { "svix-id": "msg_1", "svix-timestamp": ts, "svix-signature": `v1,${sig}` } });
}

describe("PAU email shape", () => {
  it("firstname.lastname looks right; no full stop asks the student to check", async () => {
    const { looksLikeStudentEmail } = await import("@/lib/auth/email");
    expect(looksLikeStudentEmail("glory.ayuba@pau.edu.ng")).toBe(true);
    expect(looksLikeStudentEmail("hildaguardobi@pau.edu.ng")).toBe(false);
  });
});

describe("Resend bounce webhook", () => {
  it("rejects a bad signature, records permanent bounces and suppressions, ignores temporary ones", async () => {
    process.env.RESEND_WEBHOOK_SECRET = `whsec_${raw}`;
    const { POST } = await import("@/app/api/email/resend-webhook/route");
    expect((await POST(signed({ type: "email.bounced" }, Buffer.from("wrong").toString("base64")))).status).toBe(401);

    await POST(signed({ type: "email.bounced", data: { to: ["Titobilouwa.Faseun@pau.edu.ng"], bounce: { type: "Permanent", subType: "Suppressed", message: "on the suppression list" } } }));
    await POST(signed({ type: "email.suppressed", data: { to: ["hildaguardobi@pau.edu.ng"] } }));
    await POST(signed({ type: "email.bounced", data: { to: ["busy@pau.edu.ng"], bounce: { type: "Temporary" } } }));
    await POST(signed({ type: "email.delivered", data: { to: ["glory.ayuba@pau.edu.ng"] } }));
    const emails = inserted.flat().map((r) => (r as { email: string }).email);
    expect(emails).toEqual(["titobilouwa.faseun@pau.edu.ng", "hildaguardobi@pau.edu.ng"]);
  });
});
