import { NextResponse } from "next/server";
import { cleanInviteCode, INVITE_COOKIE, INVITE_COOKIE_DAYS } from "@/lib/invites";

// GET /i/<code>: a student's invite link (owner, 1 Dec 2026). Remembers the code in this browser for 30
// days, then opens the landing page. The code is checked when the new student signs up (claim_invite), so
// an unknown or mistyped code does no harm.
export async function GET(request: Request, { params }: { params: Promise<{ code: string }> }) {
  const code = cleanInviteCode((await params).code);
  const res = NextResponse.redirect(new URL("/?ref=invite", request.url));
  if (code) {
    res.cookies.set(INVITE_COOKIE, code, { maxAge: INVITE_COOKIE_DAYS * 86_400, httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/" });
  }
  return res;
}
