import { describe, expect, test } from "bun:test";
import { buildReferralSignupLink, isReferralCodeFormat, normalizeReferralCode } from "./referrals.ts";

describe("referral code sharing", () => {
  test("normalizes codes and accepts the six-character CUT format", () => {
    expect(normalizeReferralCode(" cut-a1b2c3 ")).toBe("CUT-A1B2C3");
    expect(isReferralCodeFormat("cut-a1b2c3")).toBe(true);
    expect(isReferralCodeFormat("CUT-12345")).toBe(false);
    expect(isReferralCodeFormat("CUT-ABCDEF7")).toBe(false);
  });

  test("builds a registration link carrying the referral code", () => {
    const url = new URL(buildReferralSignupLink("cut-a1b2c3", "https://catch-uptutors.com"));
    expect(url.pathname).toBe("/auth");
    expect(url.searchParams.get("mode")).toBe("register");
    expect(url.searchParams.get("ref")).toBe("CUT-A1B2C3");
  });
});