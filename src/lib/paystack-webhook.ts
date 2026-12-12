// The Paystack webhook endpoint is served by this project's Supabase Functions host.
// The fallback keeps the admin settings panel useful even when the env var is absent.
const FALLBACK_SUPABASE_URL = "https://mipbulqhxlleonoyjmyt.supabase.co";

export function paystackWebhookUrl(supabaseUrl?: string): string {
  const base = (supabaseUrl?.trim() || FALLBACK_SUPABASE_URL).replace(/\/+$/, "");
  return `${base}/functions/v1/paystack-webhook`;
}
