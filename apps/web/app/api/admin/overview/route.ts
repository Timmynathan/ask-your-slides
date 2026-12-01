import { NextResponse } from "next/server";
import { isAdminEmail, RANGES, type Range } from "@/lib/admin";
import { loadAdminSnapshot } from "@/lib/admin/load";
import { createClient } from "@/lib/supabase/server";

// GET /api/admin/overview?range=30d: everything /admin shows for one period (lib/admin/load.ts). The
// dashboard calls it every 30 seconds while it is open, and when the period changes (owner, 1 Dec 2026).
// Owner-only; anyone else gets a 404.
export async function GET(request: Request) {
  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user || !isAdminEmail(auth.user.email)) return NextResponse.json({ error: "Not found." }, { status: 404 });
  const raw = new URL(request.url).searchParams.get("range");
  const range = (RANGES.find((r) => r.id === raw)?.id ?? "30d") as Range;
  return NextResponse.json(await loadAdminSnapshot(range), { headers: { "Cache-Control": "no-store" } });
}
