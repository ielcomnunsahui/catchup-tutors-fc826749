import { supabase } from "@/integrations/supabase/client";

export const PENDING_REFERRAL_KEY = "catchup.pending-referral-code";
const CODE_PATTERN = /^CUT-[A-Z0-9]{6}$/;

export type ReferralSummary = {
  code: string;
  signups: number;
  paid_referrals: number;
  paid_conversions: number;
};

export type AdminReferralRow = {
  id: string;
  code: string;
  owner_type: "user" | "external";
  owner_name: string;
  email: string | null;
  phone: string | null;
  organization: string | null;
  notes: string | null;
  is_active: boolean;
  signup_count: number;
  paid_referral_count: number;
  paid_conversion_count: number;
  created_at: string;
};

export type ExternalReferralDraft = {
  fullName: string;
  email: string;
  phone: string;
  organization: string;
  notes: string;
  isActive: boolean;
};

export function normalizeReferralCode(value: string | null | undefined) {
  return (value ?? "").replace(/\s+/g, "").toUpperCase();
}

export function isReferralCodeFormat(value: string) {
  return CODE_PATTERN.test(normalizeReferralCode(value));
}

export function buildReferralSignupLink(code: string, origin: string) {
  const url = new URL("/auth", origin);
  url.searchParams.set("mode", "register");
  url.searchParams.set("ref", normalizeReferralCode(code));
  return url.toString();
}

export async function validateReferralCode(code: string) {
  const normalized = normalizeReferralCode(code);
  if (!isReferralCodeFormat(normalized)) return false;
  const { data, error } = await supabase.functions.invoke("referrals", {
    body: { action: "validate", code: normalized },
  });
  if (error) throw new Error("We could not check that referral code. Please try again.");
  return data?.valid === true;
}

export async function fetchMyReferralSummary(): Promise<ReferralSummary | null> {
  if (typeof window !== "undefined") {
    const pending = window.localStorage.getItem(PENDING_REFERRAL_KEY);
    if (pending) {
      const { error } = await supabase.functions.invoke("referrals", {
        body: { action: "apply", code: normalizeReferralCode(pending) },
      });
      if (!error) window.localStorage.removeItem(PENDING_REFERRAL_KEY);
    }
  }

  const { data, error } = await supabase.functions.invoke("referrals", { body: { action: "summary" } });
  if (error) throw new Error("Your referral details could not be loaded. Please retry.");
  return (data?.summary as ReferralSummary | null) ?? null;
}

export async function fetchAdminReferralReport(): Promise<AdminReferralRow[]> {
  const { data, error } = await supabase.functions.invoke("referrals", { body: { action: "admin-report" } });
  if (error) throw new Error("The referral report could not be loaded. Please retry.");
  return (data?.rows ?? []) as AdminReferralRow[];
}

export async function createExternalReferral(draft: ExternalReferralDraft) {
  const { data, error } = await supabase.functions.invoke("referrals", {
    body: { action: "admin-create", ...draft },
  });
  if (error) throw new Error("The external referral code could not be created. Please retry.");
  return String(data?.code ?? "");
}

export async function updateExternalReferral(id: string, draft: ExternalReferralDraft) {
  const { error } = await supabase.functions.invoke("referrals", {
    body: { action: "admin-update", id, ...draft },
  });
  if (error) throw new Error("The external referral details could not be saved. Please retry.");
}