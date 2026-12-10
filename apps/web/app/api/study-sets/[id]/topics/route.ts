import { NextResponse } from "next/server";
import { z } from "zod";
import { studySetsOn } from "@/lib/study-sets/server";
import { createClient } from "@/lib/supabase/server";

// GET /api/study-sets/:id/topics → {topics}: the course's topics in order (new version, 10 Dec 2026; RLS: own).
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  if (!(await studySetsOn(auth.user.id)) || !z.uuid().safeParse(id).success) return NextResponse.json({ error: "Not found." }, { status: 404 });
  const { data } = await supabase.from("study_topics").select("id, title").eq("set_id", id).order("sort_order").order("created_at");
  return NextResponse.json({ topics: data ?? [] }, { headers: { "Cache-Control": "no-store" } });
}
