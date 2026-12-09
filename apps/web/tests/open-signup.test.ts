import { afterEach, describe, expect, it } from "vitest";
import { emailAllowedWhen, isEmailShaped } from "@/lib/auth/email";
import { flagsKilled } from "@/lib/flags-shared";

describe("open sign-up (new version)", () => {
  it("PAU addresses are always allowed", () => {
    expect(emailAllowedWhen(false, "ada.obi@pau.edu.ng")).toBe(true);
    expect(emailAllowedWhen(true, "ada.obi@pau.edu.ng")).toBe(true);
  });

  it("other addresses only while open sign-up is on", () => {
    expect(emailAllowedWhen(false, "ada@gmail.com")).toBe(false);
    expect(emailAllowedWhen(true, "Ada@Gmail.com ")).toBe(true);
    expect(emailAllowedWhen(true, "student@unilag.edu.ng")).toBe(true);
  });

  it("refuses things that aren't email addresses", () => {
    for (const bad of ["", "ada", "ada@", "ada@gmail", "a da@gmail.com", "ada@@gmail.com", "ada@gmail.c"]) expect(isEmailShaped(bad)).toBe(false);
  });
});

describe("the new-version switch", () => {
  const saved = { ...process.env };
  afterEach(() => {
    process.env = { ...saved };
  });
  it("flags are off unless NEW_VERSION=1 (the live site never reads the flag tables)", () => {
    delete process.env.NEW_VERSION;
    expect(flagsKilled()).toBe(true);
    process.env.NEW_VERSION = "1";
    expect(flagsKilled()).toBe(false);
    process.env.FLAGS_OFF = "1";
    expect(flagsKilled()).toBe(true);
  });
});
