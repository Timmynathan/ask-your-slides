import "server-only";
import { cacheLife } from "next/cache";
import { isOn } from "@/lib/flags";
import { flagsKilled } from "@/lib/flags-shared";

// Who the public pages speak to (new version, 10 Dec 2026). With open sign-up on (flag open_signup), the
// site is for students anywhere, so landing and sign-in wording is general instead of "PAU students".
// On the live site flags are always off (flagsKilled): PAU wording at once, with no cache and no database
// read, so the pages are built exactly as before. Elsewhere the flag is cached for a few minutes.
export async function generalAudience(): Promise<boolean> {
  if (flagsKilled()) return false;
  return openSignupCached();
}

async function openSignupCached(): Promise<boolean> {
  "use cache";
  cacheLife("minutes");
  return isOn("open_signup", null);
}
