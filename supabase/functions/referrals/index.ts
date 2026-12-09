import { corsHeaders } from "npm:@supabase/supabase-js@2/cors";
import { createClient } from "npm:@supabase/supabase-js@2";
import { z } from "npm:zod@3";

const Code = z.string().trim().min(1).max(24).transform((value) => value.toUpperCase());
const Email = z.string().trim().email().max(255).or(z.literal(""));
const Body = z.discriminatedUnion("action", [
  z.object({ action: z.literal("validate"), code: Code }),
  z.object({ action: z.literal("apply"), code: Code }),
  z.object({ action: z.literal("summary") }),
  z.object({ action: z.literal("admin-report") }),
  z.object({
    action: z.literal("admin-create"),
    fullName: z.string().trim().min(2).max(150),
    email: Email.optional(),
    phone: z.string().trim().max(40).optional(),
    organization: z.string().trim().max(160).optional(),
    notes: z.string().trim().max(1000).optional(),
  }),
  z.object({
    action: z.literal("admin-update"),
    id: z.string().uuid(),
    fullName: z.string().trim().min(2).max(150),
    email: Email.optional(),
    phone: z.string().trim().max(40).optional(),
    organization: z.string().trim().max(160).optional(),
    notes: z.string().trim().max(1000).optional(),
    isActive: z.boolean(),
  }),
]);

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });

function adminClient() {
  return createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
    auth: { persistSession: false },
  });
}

async function signedInUser(req: Request, db: ReturnType<typeof adminClient>) {
  const authorization = req.headers.get("Authorization") ?? "";
  const token = authorization.replace(/^Bearer\s+/i, "");
  if (!token || token === authorization) return null;
  const { data, error } = await db.auth.getUser(token);
  if (error || !data.user) return null;
  return { user: data.user, token };
}

async function isAdministrator(token: string, userId: string) {
  const caller = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_ANON_KEY")!, {
    auth: { persistSession: false },
    global: { headers: { Authorization: `Bearer ${token}` } },
  });
  const { data, error } = await caller.rpc("has_role", { _user_id: userId, _role: "admin" });
  return !error && data === true;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Use POST for referral requests." }, 405);

  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return json({ error: "Check the referral request details and try again." }, 400);

  try {
    const body = parsed.data;
    const db = adminClient();

    if (body.action === "validate") {
      if (!/^CUT-[A-Z0-9]{6}$/.test(body.code)) return json({ valid: false });
      const { data, error } = await db
        .from("referral_codes")
        .select("id")
        .eq("code", body.code)
        .eq("is_active", true)
        .maybeSingle();
      if (error) return json({ error: "Referral codes could not be checked right now." }, 503);
      return json({ valid: !!data });
    }

    const auth = await signedInUser(req, db);
    if (!auth) return json({ error: "Please sign in before continuing." }, 401);

    if (body.action === "apply") {
      const { data, error } = await db.rpc("apply_referral_code", { p_user_id: auth.user.id, p_code: body.code });
      if (error) return json({ error: "The referral code could not be applied. Please try again." }, 503);
      return json({ applied: data === true });
    }

    if (body.action === "summary") {
      const { data, error } = await db.rpc("get_my_referral_summary", { p_user_id: auth.user.id });
      if (error) return json({ error: "Your referral details could not be loaded." }, 503);
      return json({ summary: data?.[0] ?? null });
    }

    if (!(await isAdministrator(auth.token, auth.user.id))) {
      return json({ error: "Administrator access is required." }, 403);
    }

    if (body.action === "admin-report") {
      const rows: unknown[] = [];
      for (let offset = 0; ; offset += 1000) {
        const { data, error } = await db.rpc("get_admin_referral_report").range(offset, offset + 999);
        if (error) return json({ error: "The referral report could not be loaded." }, 503);
        rows.push(...(data ?? []));
        if ((data ?? []).length < 1000) break;
      }
      return json({ rows });
    }

    if (body.action === "admin-create") {
      const { data, error } = await db.rpc("create_external_referral_code", {
        p_full_name: body.fullName,
        p_email: body.email || "",
        p_phone: body.phone || "",
        p_organization: body.organization || "",
        p_notes: body.notes || "",
        p_created_by: auth.user.id,
      });
      if (error) return json({ error: "The external referral code could not be created." }, 503);
      return json({ code: data });
    }

    const { data, error } = await db
      .from("referral_codes")
      .update({
        external_name: body.fullName,
        external_email: body.email || null,
        external_phone: body.phone || null,
        organization: body.organization || null,
        notes: body.notes || null,
        is_active: body.isActive,
      })
      .eq("id", body.id)
      .eq("owner_type", "external")
      .select("id")
      .maybeSingle();
    if (error) return json({ error: "The external referral details could not be saved." }, 503);
    if (!data) return json({ error: "That external referral record was not found." }, 404);
    return json({ saved: true });
  } catch (error) {
    console.error("Referral request failed", error);
    return json({ error: "The referral service is unavailable right now. Please try again." }, 500);
  }
});