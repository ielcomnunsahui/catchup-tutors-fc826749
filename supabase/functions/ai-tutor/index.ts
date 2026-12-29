import { corsHeaders } from 'npm:@supabase/supabase-js@2/cors';
import { createClient } from 'npm:@supabase/supabase-js@2';
import { z } from 'npm:zod@3';
import { GatewayError, streamResponse } from 'npm:@lovable.dev/ai-gateway@0.3.8';
import type {} from '../_shared/ai-gateway/models.d.ts';
import { catalogueText, tutorInstructions, type CatalogueItem, type CatalogueSubject } from './prompt.ts';

const Body = z.object({
  action: z.enum(['chat', 'steps', 'eli10', 'practice', 'resources']).default('chat'),
  messages: z.array(z.object({ role: z.enum(['user', 'assistant']), content: z.string().trim().min(1).max(4000) })).min(1).max(10),
  context: z.object({
    page: z.enum(['quiz', 'resources', 'dashboard']).optional(),
    exam: z.string().trim().max(60).optional(),
    subject: z.string().trim().max(80).optional(),
    topic: z.string().trim().max(120).optional(),
  }).default({}),
}).refine((b) => b.messages[b.messages.length - 1].role === 'user' && b.messages[b.messages.length - 1].content.length <= 1500, { message: 'Your question is too long. Keep it under 1,500 characters.' });

const json = (error: string, status: number) => new Response(JSON.stringify({ error }), { status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (req.method !== 'POST') return json('Open the AI tutor on the website to ask a question.', 405);
  const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });
  const token = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '');
  const { data: { user }, error: authError } = await db.auth.getUser(token);
  if (authError || !user) return json('Sign in to use the AI tutor.', 401);

  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return json(parsed.error.issues[0]?.message?.startsWith('Your question') ? parsed.error.issues[0].message : 'Type a question for the tutor first.', 400);
  const { action, messages, context } = parsed.data;

  let catalogue = '';
  if (action === 'resources' || action === 'chat') {
    const [subjects, topics, videos] = await Promise.all([
      db.from('subjects').select('id,name,programs(name)').eq('is_published', true).limit(300),
      db.from('topics').select('subject_id,name').eq('is_published', true).limit(1000),
      db.from('videos').select('subject_id,title').eq('is_published', true).limit(500),
    ]);
    const subjectRows: CatalogueSubject[] = (subjects.data ?? []).map((s) => {
      const programme = s.programs as { name?: string } | { name?: string }[] | null;
      return { id: s.id, name: s.name, programme: (Array.isArray(programme) ? programme[0]?.name : programme?.name) ?? null };
    });
    const topicRows: CatalogueItem[] = (topics.data ?? []).map((t) => ({ subject_id: t.subject_id, name: t.name }));
    const videoRows: CatalogueItem[] = (videos.data ?? []).map((v) => ({ subject_id: v.subject_id, name: v.title }));
    catalogue = catalogueText(subjectRows, topicRows, videoRows, context.subject ?? context.exam, action === 'resources' ? 5000 : 2000);
  }

  const { data: reservation, error: reserveError } = await db.rpc('reserve_ai_tutor_message', { p_user_id: user.id, p_action: action });
  if (reserveError || !reservation) return json('The AI tutor could not start. Please try again shortly.', 503);
  if (reservation.state === 'limit') return json(`You have used your ${reservation.limit} free AI tutor messages today. Come back tomorrow or choose premium for unlimited help.`, 429);
  if (reservation.state === 'busy') return json('The tutor is still answering your last message. Please wait for it to finish.', 409);

  const encoder = new TextEncoder();
  const finish = (status: 'completed' | 'failed') => db.from('ai_tutor_usage').update({ status }).eq('id', reservation.id).eq('user_id', user.id);
  const output = new ReadableStream({
    async start(controller) {
      const send = (value: unknown) => { try { controller.enqueue(encoder.encode(JSON.stringify(value) + '\n')); } catch { /* The reply still finishes after a closed tab. */ } };
      let content = '';
      try {
        send({ type: 'meta', remaining: reservation.remaining ?? null });
        const stream = await streamResponse({
          model: 'openai/gpt-6.1-sol',
          instructions: tutorInstructions(action, context, catalogue),
          input: messages.map((m) => ({ role: m.role, content: m.content })),
        });
        let completed = false;
        for await (const event of stream) {
          if (event.type === 'response.output_text.delta') { content += event.delta; send({ type: 'delta', text: event.delta }); }
          if (event.type === 'response.refusal.delta') throw new Error('refused');
          if (event.type === 'response.incomplete') throw new Error('incomplete');
          if (event.type === 'response.completed') completed = true;
        }
        if (!completed || !content.trim()) throw new Error('empty');
        await finish('completed');
        send({ type: 'done' });
      } catch (error) {
        if (error instanceof GatewayError) console.error('AI tutor failed', { code: error.code, httpStatus: error.httpStatus, outcome: error.outcome, recovery: error.recovery, remote: error.remote, ids: error.ids });
        else console.error('AI tutor application failure', error instanceof Error ? error.message : 'unknown');
        await finish('failed');
        const filtered = error instanceof GatewayError && error.remote?.code === 'content_filter';
        const message = filtered ? 'The tutor could not answer that. Try asking about a school subject in different words.'
          : error instanceof GatewayError && error.code === 'payment_required' ? 'The AI tutor is temporarily unavailable because the website’s AI credits need topping up. Please ask your tutor.'
          : 'The tutor could not finish this answer. It did not count towards your daily messages; please try again.';
        send({ type: 'error', message });
      } finally { try { controller.close(); } catch { /* disconnected */ } }
    },
  });
  return new Response(output, { headers: { ...corsHeaders, 'Content-Type': 'application/x-ndjson', 'Cache-Control': 'no-store' } });
});
