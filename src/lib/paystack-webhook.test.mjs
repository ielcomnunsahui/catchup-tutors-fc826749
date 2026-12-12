import { describe, expect, test } from "bun:test";
import { paystackWebhookUrl } from "./paystack-webhook.ts";

describe("paystackWebhookUrl", () => {
  test("points at the paystack-webhook edge function", () => {
    expect(paystackWebhookUrl("https://mipbulqhxlleonoyjmyt.supabase.co")).toBe(
      "https://mipbulqhxlleonoyjmyt.supabase.co/functions/v1/paystack-webhook",
    );
  });

  test("ignores trailing slashes and surrounding spaces", () => {
    expect(paystackWebhookUrl("  https://example.supabase.co///  ")).toBe(
      "https://example.supabase.co/functions/v1/paystack-webhook",
    );
  });

  test("falls back to this project's host when the env var is missing", () => {
    expect(paystackWebhookUrl(undefined)).toBe(
      "https://mipbulqhxlleonoyjmyt.supabase.co/functions/v1/paystack-webhook",
    );
    expect(paystackWebhookUrl("   ")).toBe(
      "https://mipbulqhxlleonoyjmyt.supabase.co/functions/v1/paystack-webhook",
    );
  });
});
