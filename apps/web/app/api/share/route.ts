import { NextResponse } from "next/server";
import { z } from "zod";
import { shareAnswer } from "@/lib/share";
import { adminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";

// POST {message_id} → {id, url, question}: makes the answer page for one of the student's own answers
// (owner, 1 Dec 2026). Sharing the same answer again gives the same link.
const Body = z.object({ message_id: z.string().uuid() });

export async function POST(request: Request) {
  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  const parsed = Body.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Which answer?" }, { status: 400 });
  try {
    const shared = await shareAnswer(adminClient(), auth.user.id, parsed.data.message_id);
    if (!shared) return NextResponse.json({ error: "That answer can't be shared." }, { status: 404 });
    return NextResponse.json(shared);
  } catch {
    return NextResponse.json({ error: "Couldn't make the link. Try again." }, { status: 500 });
  }
}
