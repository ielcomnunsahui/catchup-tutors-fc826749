/** Rules for timed mock exams and the diagnostic test. */
export type QuizMode = "practice" | "mock" | "diagnostic";

export const NEGATIVE_MARKS: { value: number; label: string }[] = [
  { value: 0, label: "None" },
  { value: 0.25, label: "−¼ per wrong answer" },
  { value: 1 / 3, label: "−⅓ per wrong answer" },
  { value: 0.5, label: "−½ per wrong answer" },
  { value: 1, label: "−1 per wrong answer" },
];
export const DEFAULT_MOCK_MINUTES = 30;
export const MAX_SECTIONS = 4;
export const DIAGNOSTIC_LENGTH = 20;
export const DIAGNOSTIC_MIN_QUESTIONS = 5;

type Marked = { chosen: number | null | undefined; correct: number };

/** One mark per correct answer, the penalty off for each wrong one, nothing for a blank; never below zero. */
export function markedScore(answers: Marked[], penalty: number): number {
  let total = 0;
  for (const a of answers) {
    if (a.chosen === null || a.chosen === undefined) continue;
    total += a.chosen === a.correct ? 1 : -penalty;
  }
  return Math.max(0, Math.round(total * 100) / 100);
}

export type Section = { index: number; start: number; end: number; seconds: number | null };

/** Splits the paper into near-equal sections; each gets a share of the time matching its questions. */
export function buildSections(total: number, count: number, totalSeconds: number | null): Section[] {
  const n = Math.max(1, Math.min(Math.floor(count) || 1, MAX_SECTIONS, Math.max(1, total)));
  const base = Math.floor(total / n), extra = total % n;
  const sections: Section[] = [];
  let start = 0;
  for (let i = 0; i < n; i++) {
    const size = base + (i < extra ? 1 : 0);
    sections.push({ index: i, start, end: start + size, seconds: totalSeconds === null ? null : Math.max(1, Math.round((totalSeconds * size) / total)) });
    start += size;
  }
  return sections;
}

/** Keeps questions of the same subject together so a section reads like one paper. */
export function orderForSections<T extends { subject_key: string | null }>(questions: T[]): T[] {
  return questions
    .map((q, i) => ({ q, i }))
    .sort((a, b) => (a.q.subject_key ?? "").localeCompare(b.q.subject_key ?? "") || a.i - b.i)
    .map((x) => x.q);
}

type Diagnosable = { topic: string | null; domain?: string | null; difficulty: string | null };
const LEVELS = ["easy", "medium", "hard"];

/** Picks questions evenly across topics, mixing easy, medium and hard inside each topic. */
export function buildDiagnostic<T extends Diagnosable>(pool: T[], length = DIAGNOSTIC_LENGTH): T[] {
  const groups = new Map<string, T[]>();
  for (const q of pool) {
    const key = ((q.topic ?? "").trim() || (q.domain ?? "").trim() || "general").toLowerCase();
    groups.set(key, [...(groups.get(key) ?? []), q]);
  }
  const queues = [...groups.values()].map((items) => {
    const buckets = LEVELS.map((level) => items.filter((q) => (q.difficulty ?? "medium").toLowerCase() === level));
    const other = items.filter((q) => !LEVELS.includes((q.difficulty ?? "medium").toLowerCase()));
    const mixed: T[] = [];
    for (let i = 0; mixed.length < items.length - other.length; i++) for (const b of buckets) if (b[i]) mixed.push(b[i]);
    return [...mixed, ...other];
  });
  const picked: T[] = [];
  for (let round = 0; picked.length < length; round++) {
    let added = false;
    for (const queue of queues) {
      if (picked.length >= length) break;
      if (queue[round]) { picked.push(queue[round]); added = true; }
    }
    if (!added) break;
  }
  return picked;
}

export type BaselineGrade = { percent: number; grade: string; label: string };
const WEIGHT: Record<string, number> = { easy: 1, medium: 2, hard: 3 };
/** WAEC grade scale: A1 from 75% down to F9 below 40%. */
export const GRADE_BANDS: { from: number; grade: string; label: string }[] = [
  { from: 75, grade: "A1", label: "Excellent" },
  { from: 70, grade: "B2", label: "Very good" },
  { from: 65, grade: "B3", label: "Good" },
  { from: 60, grade: "C4", label: "Credit" },
  { from: 55, grade: "C5", label: "Credit" },
  { from: 50, grade: "C6", label: "Credit" },
  { from: 45, grade: "D7", label: "Pass" },
  { from: 40, grade: "E8", label: "Pass" },
  { from: 0, grade: "F9", label: "Fail — start with the weak topics below" },
];

/** Harder questions count for more: easy 1, medium 2, hard 3. A blank counts as wrong. */
export function baselineGrade(results: { difficulty: string | null; correct: boolean }[]): BaselineGrade {
  let earned = 0, possible = 0;
  for (const r of results) {
    const weight = WEIGHT[(r.difficulty ?? "medium").toLowerCase()] ?? 2;
    possible += weight;
    if (r.correct) earned += weight;
  }
  const percent = possible ? Math.round((earned / possible) * 100) : 0;
  const band = GRADE_BANDS.find((b) => percent >= b.from)!;
  return { percent, grade: band.grade, label: band.label };
}
