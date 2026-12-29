/** Turns saved quiz answers into a per-topic picture of what a student knows. */

export type AttemptAnswer = { id: string; chosen: number | null; correct: number; /** Seconds spent on the question, saved from newer quizzes only. */ seconds?: number | null };
export type MasteryAttempt = { answers: AttemptAnswer[] | null; completed_at?: string | null; created_at?: string | null };
export type MasteryQuestion = {
  id: string; exam_type: string | null; subject_key: string | null;
  topic: string | null; domain?: string | null;
};

export type MasteryStatus = "strong" | "developing" | "gap" | "early";

export type TopicMastery = {
  key: string;
  examType: string | null;
  subjectKey: string | null;
  /** Null when the questions carry no topic, so the row is the subject as a whole. */
  topic: string | null;
  answered: number;
  correct: number;
  skipped: number;
  /** Answered but not correct; blanks are counted in skipped instead. */
  wrong: number;
  /** Average seconds per question, or null when no timing was saved. */
  avgSeconds: number | null;
  avgWrongSeconds: number | null;
  /** Questions got wrong or left blank in more than one attempt. */
  repeatedMisses: number;
  /** The recurring mistake this topic shows, if any. */
  pattern: string | null;
  accuracy: number;
  status: MasteryStatus;
  lastPractised: string | null;
};

/** Fewer answers than this is too little to call a topic strong or weak. */
export const MIN_ANSWERS_TO_JUDGE = 3;
export const STRONG_FROM = 80;
export const GAP_BELOW = 50;

/** A wrong answer given faster than this, on average, looks rushed. */
export const RUSHED_SECONDS = 20;
const MAX_SECONDS = 600;

/** Names the mistake a student keeps making in a topic, or null when there is no clear one. */
export function mistakePattern(row: Pick<TopicMastery, "answered" | "skipped" | "wrong" | "repeatedMisses" | "avgWrongSeconds">): string | null {
  if (row.answered < MIN_ANSWERS_TO_JUDGE) return null;
  if (row.repeatedMisses >= 1) return row.repeatedMisses === 1 ? "Missed the same question more than once" : `Missed the same ${row.repeatedMisses} questions more than once`;
  if (row.skipped / row.answered >= 0.4) return "Often left blank";
  if (row.wrong >= 2 && row.avgWrongSeconds !== null && row.avgWrongSeconds < RUSHED_SECONDS) return "Wrong answers were rushed";
  return null;
}

/** The topics to revise first: gaps, then topics still being practised. */
export function remedialTopics(rows: TopicMastery[], count = 3): TopicMastery[] {
  return rows.filter((r) => r.status === "gap" || r.status === "developing").slice(0, count);
}

export function masteryStatus(answered: number, accuracy: number): MasteryStatus {
  if (answered < MIN_ANSWERS_TO_JUDGE) return "early";
  if (accuracy >= STRONG_FROM) return "strong";
  if (accuracy < GAP_BELOW) return "gap";
  return "developing";
}

/** Every question id that appears in the attempts, without repeats. */
export function answeredQuestionIds(attempts: MasteryAttempt[]): string[] {
  const ids = new Set<string>();
  for (const attempt of attempts) for (const a of attempt.answers ?? []) if (a?.id) ids.add(a.id);
  return [...ids];
}

/**
 * Groups every saved answer by exam, subject and topic. A skipped question counts
 * as not correct, the same way the quiz score does. Answers whose question no
 * longer exists are left out. Weakest topics come first.
 */
export function buildTopicMastery(attempts: MasteryAttempt[], questions: MasteryQuestion[]): TopicMastery[] {
  const byId = new Map(questions.map((q) => [q.id, q]));
  const rows = new Map<string, TopicMastery>();
  const timing = new Map<string, { total: number; timed: number; wrongTotal: number; wrongTimed: number; misses: Map<string, number> }>();

  for (const attempt of attempts) {
    const when = attempt.completed_at ?? attempt.created_at ?? null;
    for (const answer of attempt.answers ?? []) {
      const q = byId.get(answer?.id);
      if (!q) continue;
      const topic = (q.topic ?? "").trim() || (q.domain ?? "").trim() || null;
      const key = [q.exam_type ?? "", q.subject_key ?? "", (topic ?? "").toLowerCase()].join("|");
      const row = rows.get(key) ?? {
        key, examType: q.exam_type, subjectKey: q.subject_key, topic,
        answered: 0, correct: 0, skipped: 0, wrong: 0, avgSeconds: null, avgWrongSeconds: null, repeatedMisses: 0, pattern: null, accuracy: 0, status: "early" as MasteryStatus, lastPractised: null,
      };
      row.answered += 1;
      const t = timing.get(key) ?? { total: 0, timed: 0, wrongTotal: 0, wrongTimed: 0, misses: new Map<string, number>() };
      const blank = answer.chosen === null || answer.chosen === undefined;
      const right = !blank && answer.chosen === answer.correct;
      const secs = typeof answer.seconds === "number" && answer.seconds > 0 ? Math.min(answer.seconds, MAX_SECONDS) : null;
      if (blank) row.skipped += 1;
      else if (right) row.correct += 1;
      else row.wrong += 1;
      if (!right) t.misses.set(answer.id, (t.misses.get(answer.id) ?? 0) + 1);
      if (secs !== null) {
        t.total += secs; t.timed += 1;
        if (!blank && !right) { t.wrongTotal += secs; t.wrongTimed += 1; }
      }
      timing.set(key, t);
      if (when && (!row.lastPractised || when > row.lastPractised)) row.lastPractised = when;
      rows.set(key, row);
    }
  }

  const order: Record<MasteryStatus, number> = { gap: 0, developing: 1, strong: 2, early: 3 };
  return [...rows.values()]
    .map((row) => {
      const accuracy = Math.round((row.correct / row.answered) * 100);
      const t = timing.get(row.key)!;
      const full = {
        ...row, accuracy, status: masteryStatus(row.answered, accuracy),
        avgSeconds: t.timed ? Math.round(t.total / t.timed) : null,
        avgWrongSeconds: t.wrongTimed ? Math.round(t.wrongTotal / t.wrongTimed) : null,
        repeatedMisses: [...t.misses.values()].filter((n) => n >= 2).length,
      };
      return { ...full, pattern: mistakePattern(full) };
    })
    .sort((a, b) => order[a.status] - order[b.status] || a.accuracy - b.accuracy || b.answered - a.answered);
}

/** Link that opens the quiz already filtered to this topic. */
export function practiceLink(row: Pick<TopicMastery, "examType" | "subjectKey" | "topic">): string {
  const params = new URLSearchParams();
  if (row.examType) params.set("exam", row.examType);
  if (row.subjectKey) params.set("subject", row.subjectKey);
  if (row.topic) params.set("topic", row.topic);
  const query = params.toString();
  return query ? `/quiz?${query}` : "/quiz";
}
