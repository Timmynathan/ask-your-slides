import "server-only";
import { isOn } from "@/lib/flags";
import { ANY_EMAIL_ERROR, emailAllowedWhen, PAU_EMAIL_ERROR } from "./email";

// Who may sign up or sign in (new version, 9 Dec 2026). The live site: @pau.edu.ng only. With the site-wide
// open_signup flag on (staging previews only for now): any ordinary email address too.

export async function openSignupOn(): Promise<boolean> {
  return isOn("open_signup", null);
}

/** null when the address may be used; otherwise the message to show. */
export async function emailProblem(email: string): Promise<string | null> {
  const open = await openSignupOn();
  if (emailAllowedWhen(open, email)) return null;
  return open ? ANY_EMAIL_ERROR : PAU_EMAIL_ERROR;
}
