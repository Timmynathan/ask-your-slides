import { NextResponse } from "next/server";
import { z } from "zod";
import { NPS_TAGS, npsBand } from "@/lib/feedback/nps-tags";
import { canInviteFor } from "@/lib/nav/shell-data";
import { createClient } from "@/lib/supabase/server";

// The recommend-us card (components/feedback/nps-card.tsx). Runs as the student (RLS: own rows only).
//   POST {score, page?}            → { id, canInvite? }  the 0-10 score, saved the moment it's tapped; for 9-10, whether
//                                                       the thank-you can offer their invite page (owner, 7 Dec 2026)
//   PATCH {id, reason?, tags?}     → { ok }             what follows: one-tap reasons for the score's band
//                                                       (lib/feedback/nps-tags.ts) and/or the student's own words
const Score = z.object({ score: z.number().int().min(0).max(10), page: z.string().max(200).optional() });
const Reason = z
  .object({
    id: z.string().uuid(),
    reason: z.string().trim().max(1000).optional(),
    tags: z.array(z.string().max(40)).max(8).optional(),
  })
  .refine((b) => !!b.reason || !!b.tags?.length, "Nothing to save.");

export async function POST(request: Request) {
  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  const parsed = Score.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Bad request." }, { status: 400 });
  const { data, error } = await supabase
    .from("nps_responses")
    .insert({ user_id: auth.user.id, score: parsed.data.score, page: parsed.data.page ?? null })
    .select("id")
    .single();
  if (error) return NextResponse.json({ error: "Couldn't save it." }, { status: 500 });
  const canInvite = parsed.data.score >= 9 ? await canInviteFor(auth.user.id) : undefined;
  return NextResponse.json({ id: data.id, ...(canInvite !== undefined ? { canInvite } : {}) }, { status: 201 });
}

export async function PATCH(request: Request) {
  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  const parsed = Reason.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Bad request." }, { status: 400 });
  const update: { reason?: string; tags?: string[] } = {};
  if (parsed.data.reason) update.reason = parsed.data.reason;
  if (parsed.data.tags?.length) {
    // Only the buttons the card showed for this score.
    const { data: row } = await supabase.from("nps_responses").select("score").eq("id", parsed.data.id).eq("user_id", auth.user.id).maybeSingle();
    if (!row) return NextResponse.json({ error: "Not found." }, { status: 404 });
    const allowed = new Set(NPS_TAGS[npsBand((row as { score: number }).score)].map((t) => t.id));
    const tags = [...new Set(parsed.data.tags)].filter((t) => allowed.has(t));
    if (tags.length) update.tags = tags;
  }
  if (!update.reason && !update.tags) return NextResponse.json({ ok: true });
  let { error } = await supabase.from("nps_responses").update(update).eq("id", parsed.data.id).eq("user_id", auth.user.id);
  // Before migration 20261207000001 is pushed there is no tags column: keep the written reason at least.
  if ((error?.code === "42703" || error?.code === "PGRST204") && update.reason) ({ error } = await supabase.from("nps_responses").update({ reason: update.reason }).eq("id", parsed.data.id).eq("user_id", auth.user.id));
  if (error) return NextResponse.json({ error: "Couldn't save it." }, { status: 500 });
  return NextResponse.json({ ok: true });
}
