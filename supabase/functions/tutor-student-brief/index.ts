import { corsHeaders } from 'npm:@supabase/supabase-js@2/cors';
import { createClient } from 'npm:@supabase/supabase-js@2';
import { z } from 'npm:zod@3';
import { GatewayError, streamResponse } from 'npm:@lovable.dev/ai-gateway@0.3.8';
import type {} from '../_shared/ai-gateway/models.d.ts';
import { answeredQuestionIds, type MasteryAttempt } from '../_shared/quiz-mastery.ts';
import {
  BRIEF_INSTRUCTIONS, BRIEF_SCHEMA, MAX_ATTEMPTS, RECENT_DAYS, attemptTime, briefInput, canShareWithTutor,
  missedQuestions, needsNewBrief, parseBriefReply, toBriefTopic, weakTopics, type BriefQuestion,
} from './brief.ts';

const Body = z.discriminatedUnion('action', [
  z.object({ action: z.literal('list') }),
  z.object({ action: z.literal('generate'), studentId: z.string().uuid() }),
]);

const headers = { ...corsHeaders, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' };
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers });
const fail = (error: string, status: number) => json({ error }, status);
const ndjson = (lines: unknown[]) => new Response(lines.map((l) => JSON.stringify(l) + '\n').join(''), { headers: { ...corsHeaders, 'Content-Type': 'application/x-ndjson', 'Cache-Control': 'no-store' } });
const since = () => new Date(Date.now() - RECENT_DAYS * 864e5).toISOString();

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (req.method !== 'POST') return fail('Open your tutor workspace to see student summaries.', 405);
  const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });
  const token = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '');
  const { data: { user }, error: authError } = await db.auth.getUser(token);
  if (authError || !user) return fail('Sign in to your tutor workspace first.', 401);

  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return fail('That request was not understood. Refresh the page and try again.', 400);

  const { data: tutor } = await db.from('tutor_profiles').select('id').eq('user_id', user.id).eq('is_approved', true).maybeSingle();
  if (!tutor) return fail('Student summaries are only available to approved tutors.', 403);

  if (parsed.data.action === 'list') {
    const { data: bookings, error } = await db.from('bookings')
      .select('student_id,student_name,programme,preferred_start,status')
      .eq('tutor_id', tutor.id).in('status', ['confirmed', 'completed']).order('preferred_start', { ascending: true }).limit(500);
    if (error) return fail('Your students could not be loaded. Please try again.', 503);
    const now = Date.now();
    const students = new Map<string, { studentId: string; name: string; programme: string | null; nextSession: string | null }>();
    for (const b of bookings ?? []) {
      const row = students.get(b.student_id) ?? { studentId: b.student_id, name: b.student_name ?? 'Student', programme: b.programme, nextSession: null };
      if (!row.nextSession && new Date(b.preferred_start).getTime() >= now) row.nextSession = b.preferred_start;
      students.set(b.student_id, row);
    }
    const ids = [...students.keys()];
    if (!ids.length) return json({ students: [] });
    const [privacy, briefs, attempts] = await Promise.all([
      db.from('student_privacy_settings').select('user_id,share_quiz_insights').in('user_id', ids),
      db.from('tutor_student_briefs').select('student_id,status,content,attempts_through,updated_at').eq('tutor_id', tutor.id).in('student_id', ids),
      db.from('quiz_attempts').select('user_id,created_at,completed_at').in('user_id', ids).gte('created_at', since()).order('created_at', { ascending: false }).limit(2000),
    ]);
    if (privacy.error || briefs.error || attempts.error) return fail('Your students could not be loaded. Please try again.', 503);
    const hidden = new Set((privacy.data ?? []).filter((p) => p.share_quiz_insights === false).map((p) => p.user_id));
    const briefBy = new Map((briefs.data ?? []).map((b) => [b.student_id, b]));
    return json({
      students: [...students.values()].map((s) => {
        // Nothing about a student's quizzes leaves the server once they stop sharing.
        if (hidden.has(s.studentId)) return { ...s, sharing: false, recentQuizzes: 0, brief: null, stale: false, generating: false };
        const own = (attempts.data ?? []).filter((a) => a.user_id === s.studentId).slice(0, MAX_ATTEMPTS);
        const latest = own.length ? attemptTime(own[0] as MasteryAttempt) : null;
        const saved = briefBy.get(s.studentId);
        return {
          ...s, sharing: true, recentQuizzes: own.length,
          brief: saved?.content ?? null,
          stale: !!saved?.content && needsNewBrief(saved.attempts_through, latest),
          generating: saved?.status === 'generating' && Date.now() - Date.parse(saved.updated_at) < 180_000,
        };
      }),
    });
  }

  const studentId = parsed.data.studentId;
  const [{ data: booked }, { data: setting }] = await Promise.all([
    db.from('bookings').select('status').eq('tutor_id', tutor.id).eq('student_id', studentId).limit(200),
    db.from('student_privacy_settings').select('share_quiz_insights').eq('user_id', studentId).maybeSingle(),
  ]);
  const access = canShareWithTutor(setting?.share_quiz_insights, (booked ?? []).map((b) => b.status));
  if (access === 'not-booked') return fail('You can only see summaries for students with an accepted booking with you.', 403);
  if (access === 'private') return fail('This student has chosen not to share their quiz results with tutors.', 403);

  const { data: attemptRows, error: attemptsError } = await db.from('quiz_attempts')
    .select('answers,completed_at,created_at').eq('user_id', studentId).gte('created_at', since())
    .order('created_at', { ascending: false }).limit(MAX_ATTEMPTS);
  if (attemptsError) return fail('The student’s quiz results could not be read. Please try again.', 503);
  const attempts = (attemptRows ?? []) as unknown as MasteryAttempt[];
  if (!attempts.length) return fail(`This student has not taken a quiz in the last ${RECENT_DAYS} days, so there is nothing to summarise yet.`, 400);
  const latest = attemptTime(attempts[0]);

  const { data: existing } = await db.from('tutor_student_briefs').select('id,status,content,attempts_through,updated_at')
    .eq('tutor_id', tutor.id).eq('student_id', studentId).maybeSingle();
  if (existing?.status === 'completed' && existing.content && !needsNewBrief(existing.attempts_through, latest)) {
    return ndjson([{ type: 'done', brief: existing.content, cached: true }]);
  }
  const busy = () => fail('This summary is already being written. Give it a minute, then refresh.', 409);
  if (existing?.status === 'generating' && Date.now() - Date.parse(existing.updated_at) < 180_000) return busy();
  let briefId: string;
  if (existing) {
    const { data: claimed } = await db.from('tutor_student_briefs').update({ status: 'generating' })
      .eq('id', existing.id).eq('updated_at', existing.updated_at).select('id').maybeSingle();
    if (!claimed) return busy();
    briefId = claimed.id;
  } else {
    const { data: created } = await db.from('tutor_student_briefs').insert({ tutor_id: tutor.id, student_id: studentId, status: 'generating' }).select('id').maybeSingle();
    if (!created) return busy();
    briefId = created.id;
  }
  const release = () => db.from('tutor_student_briefs').update({ status: 'failed' }).eq('id', briefId);

  const ids = answeredQuestionIds(attempts);
  const questions: BriefQuestion[] = [];
  for (let i = 0; i < ids.length; i += 100) {
    const batch = await db.from('quiz_questions').select('id,exam_type,subject_key,topic,domain,question_text,options,correct_index').in('id', ids.slice(i, i + 100));
    if (batch.error) { await release(); return fail('The student’s quiz questions could not be read. Please try again.', 503); }
    questions.push(...((batch.data ?? []) as BriefQuestion[]));
  }
  const weak = weakTopics(attempts, questions);
  const missed = missedQuestions(attempts, questions, weak);
  const topics = weak.map(toBriefTopic);
  if (!missed.length) {
    const brief = { summary: 'The student answered every recent quiz question correctly, so there are no gaps to prepare for. Consider stretching them with harder questions.', focusAreas: [], questions: [], topics, attemptsUsed: attempts.length, generatedAt: new Date().toISOString() };
    await db.from('tutor_student_briefs').update({ status: 'completed', content: brief, attempts_through: latest }).eq('id', briefId);
    return ndjson([{ type: 'done', brief }]);
  }

  const encoder = new TextEncoder();
  const output = new ReadableStream({
    async start(controller) {
      const send = (value: unknown) => { try { controller.enqueue(encoder.encode(JSON.stringify(value) + '\n')); } catch { /* The summary is still saved after a closed tab. */ } };
      try {
        send({ type: 'started' });
        const stream = await streamResponse({
          model: 'openai/gpt-6.1-sol',
          instructions: BRIEF_INSTRUCTIONS,
          input: [{ role: 'user', content: briefInput(topics, missed, attempts.length) }],
          text: { format: { type: 'json_schema', name: 'pre_session_brief', schema: BRIEF_SCHEMA, strict: true } },
        });
        let raw = '', completed = false, chunks = 0;
        for await (const event of stream) {
          if (event.type === 'response.output_text.delta') { raw += event.delta; if (++chunks % 40 === 0) send({ type: 'progress' }); }
          if (event.type === 'response.refusal.delta') throw new Error('refused');
          if (event.type === 'response.incomplete') throw new Error('incomplete');
          if (event.type === 'response.completed') completed = true;
        }
        const reply = completed ? parseBriefReply(raw) : null;
        if (!reply) throw new Error('unusable reply');
        const brief = { summary: reply.summary, focusAreas: reply.focus_areas, questions: reply.suggested_questions, topics, attemptsUsed: attempts.length, generatedAt: new Date().toISOString() };
        // The row is gone if the student stopped sharing while this was being written.
        const { data: saved } = await db.from('tutor_student_briefs').update({ status: 'completed', content: brief, attempts_through: latest }).eq('id', briefId).select('id').maybeSingle();
        if (!saved) { send({ type: 'error', message: 'This student stopped sharing their quiz results, so the summary was not kept.' }); return; }
        send({ type: 'done', brief });
      } catch (error) {
        if (error instanceof GatewayError) console.error('Tutor brief failed', { code: error.code, httpStatus: error.httpStatus, outcome: error.outcome, recovery: error.recovery, remote: error.remote, ids: error.ids });
        else console.error('Tutor brief application failure', error instanceof Error ? error.message : 'unknown');
        await release();
        send({ type: 'error', message: error instanceof GatewayError && error.code === 'payment_required'
          ? 'Summaries are paused because the website’s AI credits need topping up. Please tell the Catch-Up Tutors team.'
          : 'The summary could not be written this time. Please try again.' });
      } finally { try { controller.close(); } catch { /* disconnected */ } }
    },
  });
  return new Response(output, { headers: { ...corsHeaders, 'Content-Type': 'application/x-ndjson', 'Cache-Control': 'no-store' } });
});
