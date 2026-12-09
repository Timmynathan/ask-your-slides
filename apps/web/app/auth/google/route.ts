import { NextResponse } from "next/server";
import { openSignupOn } from "@/lib/auth/allowed";
import { safeNext } from "@/lib/auth/next";
import { createClient } from "@/lib/supabase/server";

// "Continue with Google" (new version, 9 Dec 2026): only while the open_signup flag is on, so the live site
// (PAU only) never offers it. Same PKCE flow as /auth/microsoft; /auth/callback finishes it.
export async function GET(request: Request) {
  const url = new URL(request.url);
  if (!(await openSignupOn())) return NextResponse.redirect(new URL("/sign-in", url.origin), { status: 303 });
  const next = safeNext(url.searchParams.get("next"));
  const callback = new URL("/auth/callback", url.origin);
  if (next) callback.searchParams.set("next", next);
  callback.searchParams.set("via", "google");

  const supabase = await createClient();
  const { data, error } = await supabase.auth.signInWithOAuth({
    provider: "google",
    options: { redirectTo: callback.toString(), queryParams: { prompt: "select_account" } },
  });
  if (error || !data.url) {
    console.error("signInWithOAuth(google) failed", error?.message);
    return NextResponse.redirect(new URL("/sign-in?error=google", url.origin), { status: 303 });
  }
  return NextResponse.redirect(data.url, { status: 303 });
}
