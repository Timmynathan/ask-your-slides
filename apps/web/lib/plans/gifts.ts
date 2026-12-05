// Gift passes (owner, 5 Dec 2026): a student who paid for Finals gives a friend Finals for free, one
// link per pass (askyourslides.com/g/<code>). The database decides every claim (claim_gift_pass), so a
// pass is used once, a student gets at most one gift, and gifted students have no passes of their own.
import "server-only";
import type { adminClient } from "@/lib/supabase/admin";
import { must } from "@/lib/supabase/admin";
import { SITE } from "@/lib/invites";
import { GIFT_PASSES, GIFTS_ON, PLAN_END_DATE, TIME_ZONE } from "./config";

type Db = ReturnType<typeof adminClient>;

export type ClaimOutcome = "claimed" | "unknown" | "already_yours" | "taken" | "self" | "giver_inactive" | "already_finals" | "had_gift" | "off";

/** What the student sees after trying to claim. */
export const CLAIM_MESSAGES: Record<ClaimOutcome, string> = {
  claimed: "You're on Finals. Enjoy, and good luck in your exams.",
  unknown: "This pass link doesn't work. Check you copied all of it.",
  already_yours: "You've already claimed this pass. You're on Finals.",
  taken: "Someone has already claimed this pass. Ask your friend for their other one.",
  self: "This is one of your own passes. Send it to a friend instead.",
  giver_inactive: "This pass can't be used any more.",
  already_finals: "You're already on Finals, so keep this pass for someone who isn't.",
  had_gift: "You've already had a gift pass. Each student can get one.",
  off: "Gift passes are closed for now.",
};

const CODE = /^[A-Za-z0-9]{6,16}$/;
export const cleanPassCode = (raw: unknown): string | null => (typeof raw === "string" && CODE.test(raw.trim()) ? raw.trim().toUpperCase() : null);
export const passLink = (code: string) => `${SITE}/g/${code}`;

const until = () => PLAN_END_DATE.toLocaleDateString("en-GB", { day: "numeric", month: "long", timeZone: TIME_ZONE });

/** The WhatsApp text that goes with a pass. */
export function passMessage(code: string): string {
  return `I'm giving you Finals on AskYourSlides, free until ${until()}. It answers from our own PAU lecture slides and past questions. Claim it with your PAU email: ${passLink(code)}`;
}

export interface Pass {
  code: string;
  link: string;
  message: string;
  slot: number;
  /** The friend's first name once claimed (null while unused). */
  claimedBy: string | null;
}

const firstName = (name: string | null | undefined, email: string | null | undefined) => {
  const n = (name ?? "").trim().split(/\s+/)[0];
  if (n) return n;
  const e = (email ?? "").split("@")[0].split(".")[0];
  return e ? e[0].toUpperCase() + e.slice(1) : "A friend";
};

/** The student's passes (made the first time), or [] when they haven't paid for Finals. */
export async function passesFor(db: Db, userId: string): Promise<Pass[]> {
  if (!GIFTS_ON) return [];
  const { data, error } = await db.rpc("gift_passes_for", { p_user_id: userId, p_count: GIFT_PASSES });
  if (error) return []; // before the migration is pushed
  const rows = (data ?? []) as { code: string; slot: number; claimed_by: string | null }[];
  const ids = rows.map((r) => r.claimed_by).filter((x): x is string => !!x);
  const names = new Map<string, string>();
  if (ids.length) {
    const { data: ps } = await db.from("profiles").select("id, display_name, email").in("id", ids);
    for (const p of (ps ?? []) as { id: string; display_name: string | null; email: string | null }[]) names.set(p.id, firstName(p.display_name, p.email));
  }
  return rows.map((r) => ({
    code: r.code,
    link: passLink(r.code),
    message: passMessage(r.code),
    slot: r.slot,
    claimedBy: r.claimed_by ? (names.get(r.claimed_by) ?? "A friend") : null,
  }));
}

export interface PassInfo {
  /** The giver's first name, for "Amaka gave you Finals". */
  giver: string;
  claimed: boolean;
  /** The giver's plan has ended (the pass can't be used). */
  inactive: boolean;
}

/** What the gift page shows about a pass, or null when there's no such pass. */
export async function passInfo(db: Db, code: string): Promise<PassInfo | null> {
  const { data } = await db.from("gift_passes").select("giver_id, claimed_by").eq("code", code).maybeSingle();
  const row = data as { giver_id: string; claimed_by: string | null } | null;
  if (!row) return null;
  const [{ data: giver }, { data: paid }] = await Promise.all([
    db.from("profiles").select("display_name, email").eq("id", row.giver_id).maybeSingle(),
    db.rpc("has_paid_finals", { p_user_id: row.giver_id }),
  ]);
  const g = giver as { display_name: string | null; email: string | null } | null;
  return { giver: firstName(g?.display_name, g?.email), claimed: !!row.claimed_by, inactive: paid !== true };
}

export async function claimPass(db: Db, code: string, userId: string, now = new Date()): Promise<ClaimOutcome> {
  if (!GIFTS_ON) return "off";
  if (now >= PLAN_END_DATE) return "giver_inactive";
  return must(await db.rpc("claim_gift_pass", { p_code: code, p_user_id: userId, p_ends_at: PLAN_END_DATE.toISOString() })) as ClaimOutcome;
}
