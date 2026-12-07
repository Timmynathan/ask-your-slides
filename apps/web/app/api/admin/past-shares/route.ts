import { NextResponse } from "next/server";
import { z } from "zod";
import { isAdminEmail } from "@/lib/admin";
import { adminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";

// POST /api/admin/past-shares {id, action: "approve" | "hide"} (owner only, 7 Dec 2026). Approve: a shared paper
// (lib/past/share.ts) becomes visible to everyone on the course (status 'ok'). Hide: back to only a record
// ('rejected'); its sharer no longer sees it either.
const Body = z.object({ id: z.string().uuid(), action: z.enum(["approve", "hide"]) });

export async function POST(request: Request) {
  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user || !isAdminEmail(auth.user.email)) return NextResponse.json({ error: "Not found." }, { status: 404 });
  const parsed = Body.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Bad request." }, { status: 400 });
  const { id, action } = parsed.data;
  const db = adminClient();
  const { data: paper } = await db.from("past_papers").select("id, status, share").eq("id", id).not("uploaded_by", "is", null).maybeSingle();
  if (!paper) return NextResponse.json({ error: "No such shared paper." }, { status: 404 });
  const status = action === "approve" ? "ok" : "rejected";
  const share = { ...(paper.share as object), decided: { action, by: auth.user.email, at: new Date().toISOString() } };
  const { error } = await db.from("past_papers").update({ status, share }).eq("id", id);
  if (error) return NextResponse.json({ error: "Couldn't save that." }, { status: 500 });
  return NextResponse.json({ ok: true, message: action === "approve" ? "Approved: every student on the course can see it now." : "Hidden." });
}
