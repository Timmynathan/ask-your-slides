// Must stay identical to public.is_pau_email() in supabase/migrations (the auth hook uses that).
const PAU_EMAIL = /^[a-z0-9._%+'-]+@pau\.edu\.ng$/;

export const PAU_EMAIL_ERROR = "Use your PAU email.";

export function normalizeEmail(raw: unknown): string {
  return typeof raw === "string" ? raw.trim().toLowerCase() : "";
}

export function isPauEmail(raw: unknown): boolean {
  return PAU_EMAIL.test(normalizeEmail(raw));
}

// Open sign-up (new version, flag open_signup): any ordinary address. One @, a dot in the domain, no spaces.
const ANY_EMAIL = /^[a-z0-9._%+'-]+@[a-z0-9-]+(\.[a-z0-9-]+)*\.[a-z]{2,}$/;
export const ANY_EMAIL_ERROR = "Enter a valid email address.";

export function isEmailShaped(raw: unknown): boolean {
  const e = normalizeEmail(raw);
  return e.length <= 254 && ANY_EMAIL.test(e);
}

/** The pure rule: PAU addresses always; any address only while open sign-up is on. */
export function emailAllowedWhen(openSignup: boolean, raw: unknown): boolean {
  return isPauEmail(raw) || (openSignup && isEmailShaped(raw));
}

/** Student addresses are firstname.lastname@pau.edu.ng (owner, 30 Nov 2026: addresses typed without the full
 *  stop bounced, and the students thought the code never came). Only a prompt to check: a few real ones differ. */
export function looksLikeStudentEmail(raw: unknown): boolean {
  return normalizeEmail(raw).split("@")[0].includes(".");
}

export function isOtpCode(raw: unknown): raw is string {
  return typeof raw === "string" && /^\d{6,10}$/.test(raw.trim());
}

export const MIN_PASSWORD = 8;
export const MAX_PASSWORD = 72; // bcrypt (Supabase Auth) ignores bytes beyond 72

export function passwordProblem(raw: unknown): string | null {
  if (typeof raw !== "string" || raw.length < MIN_PASSWORD) return `Use at least ${MIN_PASSWORD} characters.`;
  if (new TextEncoder().encode(raw).length > MAX_PASSWORD) return "That password is too long.";
  return null;
}
