import { NextResponse } from "next/server";
import { z } from "zod";
import { isAdminEmail } from "@/lib/admin";
import { FLAG_KEYS } from "@/lib/flags";
import { adminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";

// POST /api/admin/flags (owner only; anyone else gets a plain 404). Feature flags, 9 Dec 2026.
//   {action: "default", key, on}            the flag's default for everyone
//   {action: "student", key, email, on}     one student's own setting; on: null removes it

const Body = z.discriminatedUnion("action", [
  z.object({ action: z.literal("default"), key: z.enum(FLAG_KEYS), on: z.boolean() }),
  z.object({ action: z.literal("student"), key: z.enum(FLAG_KEYS), email: z.string().trim().toLowerCase().email(), on: z.boolean().nullable() }),
]);

export async function POST(request: Request) {
  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user || !isAdminEmail(auth.user.email)) return NextResponse.json({ error: "Not found." }, { status: 404 });
  const parsed = Body.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Pick a flag and, for one student, their email." }, { status: 400 });
  const db = adminClient();
  const by = auth.user.email!.toLowerCase();
  const b = parsed.data;

  if (b.action === "default") {
    const { error } = await db.from("feature_flags").update({ default_on: b.on, updated_by: by, updated_at: new Date().toISOString() }).eq("key", b.key);
    if (error) return NextResponse.json({ error: "Couldn't save. Is the flags migration applied to this database?" }, { status: 500 });
    return NextResponse.json({ ok: true });
  }

  const { data: profile } = await db.from("profiles").select("id").eq("email", b.email).maybeSingle();
  if (!profile) return NextResponse.json({ error: "No account with that email." }, { status: 404 });
  const { error } =
    b.on === null
      ? await db.from("user_flags").delete().eq("user_id", profile.id).eq("key", b.key)
      : await db.from("user_flags").upsert({ user_id: profile.id, key: b.key, enabled: b.on, set_by: by, created_at: new Date().toISOString() });
  if (error) return NextResponse.json({ error: "Couldn't save. Try again." }, { status: 500 });
  return NextResponse.json({ ok: true });
}
