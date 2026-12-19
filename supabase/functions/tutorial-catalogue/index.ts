import { createClient } from "npm:@supabase/supabase-js@2";
import { corsHeaders } from "npm:@supabase/supabase-js@2/cors";
import { z } from "npm:zod@3";
import { publicLessonPreview } from "./preview.ts";

Deno.serve(async (req) => {
  const respond = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
    status, headers: { ...corsHeaders, "Content-Type": "application/json", "Cache-Control": "no-store" },
  });
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return respond({ error: "Method not allowed" }, 405);
  try {
    const parsed = z.object({}).strict().safeParse(await req.json());
    if (!parsed.success) return respond({ error: "No catalogue parameters are required." }, 400);
    const url = Deno.env.get("SUPABASE_URL")!;
    const anonKey = Deno.env.get("SUPABASE_ANON_KEY")!;
    const admin = createClient(url, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
    const header = req.headers.get("Authorization");
    let authorization = `Bearer ${anonKey}`;
    if (header?.startsWith("Bearer ")) {
      const { data, error } = await admin.auth.getUser(header.slice(7));
      if (!error && data.user) authorization = header;
    }
    // The caller's existing RLS, not a client-supplied user ID, decides playback access.
    const caller = createClient(url, anonKey, { global: { headers: { Authorization: authorization } }, auth: { persistSession: false } });
    const { data, error } = await admin.rpc("get_tutorial_video_catalogue");
    if (error) throw error;
    const allowed = new Set<string>();
    for (let offset = 0; ; offset += 1000) {
      const result = await caller.from("videos").select("id").eq("is_published", true).range(offset, offset + 999);
      if (result.error) throw result.error;
      for (const row of result.data) allowed.add(row.id);
      if (result.data.length < 1000) break;
    }
    return respond({ videos: (data ?? []).map((row: Record<string, unknown>) => publicLessonPreview(row, allowed.has(row.id as string))) });
  } catch {
    return respond({ error: "Video lessons could not be loaded. Please try again." }, 500);
  }
});