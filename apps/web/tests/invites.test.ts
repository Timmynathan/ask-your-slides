// Invite links (owner, 1 Dec 2026): /i/<code> remembers a clean code for 30 days and opens the landing
// page; a junk code is ignored. The database side (invite_code_for, claim_invite) was checked against the
// live schema in a rolled-back transaction.
import { describe, expect, it } from "vitest";
import { cleanInviteCode, INVITE_COOKIE, inviteLink, inviteMessage } from "@/lib/invites";

const { GET } = await import("@/app/i/[code]/route");
const open = (code: string) => GET(new Request(`http://localhost/i/${code}`), { params: Promise.resolve({ code }) });

describe("invite links", () => {
  it("cleans codes", () => {
    expect(cleanInviteCode(" amakaz4q ")).toBe("AMAKAZ4Q");
    for (const bad of ["", "ab", "AMAKA Z4Q", "<script>", "A".repeat(17), 42]) expect(cleanInviteCode(bad)).toBeNull();
  });

  it("the message carries the link", () => {
    expect(inviteLink("AMAKAZ4Q")).toBe("https://askyourslides.com/i/AMAKAZ4Q");
    expect(inviteMessage("AMAKAZ4Q")).toContain("https://askyourslides.com/i/AMAKAZ4Q");
  });

  it("remembers the code and opens the landing page", async () => {
    const res = await open("amakaz4q");
    expect(res.status).toBe(307);
    expect(new URL(res.headers.get("location")!).pathname).toBe("/");
    const cookie = res.headers.get("set-cookie") ?? "";
    expect(cookie).toContain(`${INVITE_COOKIE}=AMAKAZ4Q`);
    expect(cookie).toMatch(/Max-Age=2592000/i);
    expect(cookie).toMatch(/HttpOnly/i);
  });

  it("ignores a junk code", async () => {
    const res = await open("%3Cscript%3E");
    expect(res.headers.get("set-cookie")).toBeNull();
  });
});
