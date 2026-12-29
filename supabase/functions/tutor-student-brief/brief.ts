import { buildTopicMastery, type MasteryAttempt, type MasteryQuestion, type TopicMastery } from '../_shared/quiz-mastery.ts';

/** How far back "recent" reaches, and how much of it is read. */
export const RECENT_DAYS = 90;
export const MAX_ATTEMPTS = 20;
export const MAX_TOPICS = 6;
export const MAX_MISSED = 12;

export type BriefQuestion = MasteryQuestion & { question_text: string | null; options: unknown; correct_index: number };
export type MissedQuestion = { topic: string; question: string; chose: string; correct: string; timesMissed: number };
export type BriefTopic = Pick<TopicMastery, 'examType' | 'subjectKey' | 'topic' | 'answered' | 'correct' | 'accuracy' | 'status' | 'pattern'>;
export type BriefReply = {
  summary: string;
  focus_areas: { topic: string; misconception: string; evidence: string; teaching_tip: string }[];
  suggested_questions: { topic: string; question: string; answer: string; purpose: string }[];
};

/** A tutor may see a student's quiz gaps only with an accepted booking, and only while the student shares them. */
export function canShareWithTutor(sharing: boolean | null | undefined, bookingStatuses: string[]): 'ok' | 'private' | 'not-booked' {
  if (!bookingStatuses.some((s) => s === 'confirmed' || s === 'completed')) return 'not-booked';
  if (sharing === false) return 'private';
  return 'ok';
}

/** A new summary is only written when the student has taken a quiz since the saved one. */
export function needsNewBrief(briefThrough: string | null | undefined, latestAttempt: string | null | undefined): boolean {
  if (!latestAttempt) return false;
  if (!briefThrough) return true;
  return new Date(latestAttempt).getTime() > new Date(briefThrough).getTime();
}

export const attemptTime = (a: MasteryAttempt) => a.completed_at ?? a.created_at ?? null;

/** Strips markup from imported questions and keeps the text short enough for a prompt. */
export function plainText(value: unknown, max = 400): string {
  const raw = typeof value === 'string' ? value : value && typeof value === 'object' && 'text' in value ? String((value as { text: unknown }).text ?? '') : value == null ? '' : String(value);
  const text = raw.replace(/<[^>]*>/g, ' ').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim();
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}

const topicKey = (q: MasteryQuestion) => [q.exam_type ?? '', q.subject_key ?? '', ((q.topic ?? '').trim() || (q.domain ?? '').trim()).toLowerCase()].join('|');

/** The topics a tutor should look at first: gaps, then topics still being practised. */
export function weakTopics(attempts: MasteryAttempt[], questions: MasteryQuestion[]): TopicMastery[] {
  return buildTopicMastery(attempts, questions).filter((r) => r.status === 'gap' || r.status === 'developing').slice(0, MAX_TOPICS);
}

/**
 * The questions the student got wrong or left blank, newest first, with weak-topic
 * questions ahead of the rest. Carries no question ids and nothing about who the student is.
 */
export function missedQuestions(attempts: MasteryAttempt[], questions: BriefQuestion[], weak: Pick<TopicMastery, 'key'>[]): MissedQuestion[] {
  const byId = new Map(questions.map((q) => [q.id, q]));
  const weakKeys = new Set(weak.map((w) => w.key));
  const seen = new Map<string, MissedQuestion & { weak: boolean }>();
  for (const attempt of attempts) {
    for (const answer of attempt.answers ?? []) {
      const q = byId.get(answer?.id);
      if (!q) continue;
      const blank = answer.chosen === null || answer.chosen === undefined;
      if (!blank && answer.chosen === answer.correct) continue;
      const existing = seen.get(q.id);
      if (existing) { existing.timesMissed += 1; continue; }
      const options = Array.isArray(q.options) ? q.options : [];
      seen.set(q.id, {
        topic: (q.topic ?? '').trim() || (q.domain ?? '').trim() || `${q.subject_key ?? 'General'} (no topic recorded)`,
        question: plainText(q.question_text),
        chose: blank ? 'Left blank' : plainText(options[answer.chosen as number], 160) || 'Unknown option',
        correct: plainText(options[q.correct_index], 160),
        timesMissed: 1,
        weak: weakKeys.has(topicKey(q)),
      });
    }
  }
  return [...seen.values()]
    .sort((a, b) => Number(b.weak) - Number(a.weak) || b.timesMissed - a.timesMissed)
    .slice(0, MAX_MISSED)
    .map(({ weak: _weak, ...rest }) => rest);
}

export const toBriefTopic = (t: TopicMastery): BriefTopic => ({
  examType: t.examType, subjectKey: t.subjectKey, topic: t.topic, answered: t.answered,
  correct: t.correct, accuracy: t.accuracy, status: t.status, pattern: t.pattern,
});

export const BRIEF_INSTRUCTIONS = `You help a private tutor prepare for a one-to-one lesson. You are given a student's recent quiz results: weak topics with scores, and the questions they got wrong with the option they chose and the correct option. You are never told who the student is; call them "the student".

Write a short pre-session brief:
- summary: 2 to 3 sentences on where the student stands and what to prioritise in the next lesson.
- focus_areas: up to 4 weak topics. For each, name the most likely misconception behind the wrong choices, the evidence for it from the results, and one practical teaching tip. A misconception is an inference: word it as likely, never as certain, and if the evidence is too thin say what to check instead.
- suggested_questions: 4 to 6 short questions the tutor can ask in the lesson to test those misconceptions, each with its answer and what it checks. Write new questions at the same level and style as the missed ones; do not copy them.

Use only the results given. Do not invent scores, topics or history. Write mathematics in LaTeX inside \\( ... \\). Plain, professional English; no headings or markdown.`;

export function briefInput(topics: BriefTopic[], missed: MissedQuestion[], attemptsUsed: number): string {
  const topicLines = topics.map((t) => `- ${t.topic ?? 'General questions'} [${[t.examType, t.subjectKey].filter(Boolean).join(' · ')}]: ${t.correct}/${t.answered} correct (${t.accuracy}%)${t.pattern ? `; pattern: ${t.pattern}` : ''}`);
  const missedLines = missed.map((m, i) => `${i + 1}. Topic: ${m.topic}\n   Question: ${m.question}\n   Student chose: ${m.chose}\n   Correct answer: ${m.correct}${m.timesMissed > 1 ? `\n   Missed ${m.timesMissed} times` : ''}`);
  return `Results from the student's last ${attemptsUsed} quiz${attemptsUsed === 1 ? '' : 'zes'} (past ${RECENT_DAYS} days).\n\nWeak topics:\n${topicLines.join('\n') || '- None clearly weak yet'}\n\nQuestions missed:\n${missedLines.join('\n') || 'None'}`;
}

const text = { type: 'string' } as const;
export const BRIEF_SCHEMA = {
  type: 'object', additionalProperties: false, required: ['summary', 'focus_areas', 'suggested_questions'],
  properties: {
    summary: text,
    focus_areas: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['topic', 'misconception', 'evidence', 'teaching_tip'], properties: { topic: text, misconception: text, evidence: text, teaching_tip: text } } },
    suggested_questions: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['topic', 'question', 'answer', 'purpose'], properties: { topic: text, question: text, answer: text, purpose: text } } },
  },
} as const;

/** Reads the model's reply; null when it is not a usable brief. */
export function parseBriefReply(raw: string): BriefReply | null {
  let value: unknown;
  try { value = JSON.parse(raw); } catch { return null; }
  const v = value as Partial<BriefReply> | null;
  const str = (x: unknown) => typeof x === 'string' && x.trim().length > 0;
  if (!v || !str(v.summary) || !Array.isArray(v.focus_areas) || !Array.isArray(v.suggested_questions)) return null;
  const focus = v.focus_areas.filter((f) => f && str(f.topic) && str(f.misconception) && str(f.evidence) && str(f.teaching_tip)).slice(0, 4);
  const questions = v.suggested_questions.filter((q) => q && str(q.topic) && str(q.question) && str(q.answer) && str(q.purpose)).slice(0, 6);
  if (!questions.length) return null;
  return { summary: v.summary!.trim(), focus_areas: focus, suggested_questions: questions };
}
