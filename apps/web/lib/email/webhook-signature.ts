import { createHmac, timingSafeEqual } from "node:crypto";

// Standard Webhooks / Svix signatures (Supabase's auth hook and Resend's webhooks use the same scheme):
// HMAC-SHA256 of "<id>.<timestamp>.<raw body>" with the base64 secret after "whsec_", sent as "v1,<base64>".
const TOLERANCE_S = 5 * 60;

export function verifyWebhook(body: string, secret: string | undefined, h: { id: string | null; ts: string | null; sigs: string | null }): boolean {
  if (!secret || !h.id || !h.ts || !h.sigs) return false;
  if (Math.abs(Date.now() / 1000 - Number(h.ts)) > TOLERANCE_S) return false;
  const key = Buffer.from(secret.replace(/^v1,/, "").replace(/^whsec_/, ""), "base64");
  const want = Buffer.from(createHmac("sha256", key).update(`${h.id}.${h.ts}.${body}`).digest("base64"));
  return h.sigs.split(" ").some((s) => {
    const got = Buffer.from(s.split(",")[1] ?? "");
    return got.length === want.length && timingSafeEqual(got, want);
  });
}
