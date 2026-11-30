import { NextResponse } from "next/server";
import { verifyWebhook } from "@/lib/email/webhook-signature";
import { adminClient } from "@/lib/supabase/admin";

// Resend webhook (owner, 30 Nov 2026): records addresses that bounced or are suppressed, so the sign-in code
// screen can tell a student their address doesn't exist (usually a typo) instead of leaving them waiting.
// Set up in Resend → Webhooks: this URL, events email.bounced and email.suppressed; its signing secret goes in
// Vercel as RESEND_WEBHOOK_SECRET.
const EVENTS = new Set(["email.bounced", "email.suppressed"]);

export async function POST(request: Request) {
  const body = await request.text();
  const ok = verifyWebhook(body, process.env.RESEND_WEBHOOK_SECRET, {
    id: request.headers.get("svix-id"),
    ts: request.headers.get("svix-timestamp"),
    sigs: request.headers.get("svix-signature"),
  });
  if (!ok) return NextResponse.json({ error: "Invalid signature" }, { status: 401 });
  const event = JSON.parse(body) as { type?: string; data?: { to?: string[] | string; bounce?: { type?: string; subType?: string; message?: string } } };
  if (!event.type || !EVENTS.has(event.type)) return NextResponse.json({ ok: true });
  // A temporary bounce (mailbox full, server busy) can still arrive later: only permanent ones count.
  if (event.type === "email.bounced" && event.data?.bounce?.type && event.data.bounce.type !== "Permanent") return NextResponse.json({ ok: true });
  const to = ([] as string[]).concat(event.data?.to ?? []).map((e) => e.trim().toLowerCase()).filter(Boolean);
  if (to.length) {
    const detail = [event.data?.bounce?.subType, event.data?.bounce?.message].filter(Boolean).join(": ").slice(0, 500) || null;
    const { error } = await adminClient().from("email_bounces").insert(to.map((email) => ({ email, event: event.type, detail })));
    if (error) {
      console.error("resend webhook: insert failed", error.message);
      return NextResponse.json({ error: "Couldn't save" }, { status: 500 }); // Resend retries
    }
  }
  return NextResponse.json({ ok: true });
}
