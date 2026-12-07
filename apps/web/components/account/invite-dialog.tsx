"use client";

// "Invite friends" while studying (owner, 7 Dec 2026): a pop-up over the chat instead of leaving for /invite, so
// closing it puts the student back exactly where they were (on phones a new tab, or leaving the home-screen app,
// loses the place). The same panels as the invite page (invite-view.tsx), loaded when it opens (GET /api/invite).
import { useEffect, useRef, useState } from "react";
import { X } from "lucide-react";
import type { Gift } from "@/lib/plans/gifts";
import type { Referral } from "@/lib/plans/referral";
import { GiftPanel, ReferralPanel } from "./invite-view";

type Invite = { gift: Gift | null; referral: Referral | null; until: string };

export function InviteDialog({ onClose }: { onClose(): void }) {
  const [invite, setInvite] = useState<Invite | null | "loading" | "none">("loading");
  const boxRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    boxRef.current?.focus(); // the box, not a button: no focus ring on open
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  useEffect(() => {
    let live = true;
    fetch("/api/invite", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((b: { invite: Invite | null } | null) => live && setInvite(b?.invite ?? "none"))
      .catch(() => live && setInvite("none"));
    return () => {
      live = false;
    };
  }, []);
  return (
    <div className="fixed inset-0 z-[90] grid place-items-center bg-black/40 px-4 py-6" role="dialog" aria-modal="true" aria-label="Invite friends" onClick={onClose}>
      <div ref={boxRef} tabIndex={-1} className="pop-in relative max-h-full w-full max-w-[520px] overflow-y-auto rounded-[24px] outline-none [&>section]:mt-0" onClick={(e) => e.stopPropagation()}>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close"
          className="absolute right-3 top-3 z-10 grid h-9 w-9 place-items-center rounded-full bg-black/25 text-white outline-none transition hover:bg-black/40 focus-visible:ring-2 focus-visible:ring-white/70"
        >
          <X size={20} absoluteStrokeWidth strokeWidth={1.5} aria-hidden />
        </button>
        {invite === "loading" ? (
          <div className="grid h-64 place-items-center rounded-[24px] bg-[#0b0d1f] text-[14px] text-white/70">Loading your link…</div>
        ) : invite === "none" || !invite ? (
          <div className="rounded-[24px] bg-card p-7 text-ink">
            <p className="font-heading text-[19px]">Nothing to share right now</p>
            <p className="mt-2 text-[15px] text-muted">Your invite offer isn&apos;t available on your current plan.</p>
          </div>
        ) : invite.gift ? (
          <GiftPanel gift={invite.gift} until={invite.until} />
        ) : invite.referral ? (
          <ReferralPanel referral={invite.referral} until={invite.until} />
        ) : null}
      </div>
    </div>
  );
}
