import type { MasteryStatus } from "./quiz-mastery";

export type BriefTopic = {
  examType: string | null; subjectKey: string | null; topic: string | null;
  answered: number; correct: number; accuracy: number; status: MasteryStatus; pattern: string | null;
};
export type TutorBrief = {
  summary: string;
  focusAreas: { topic: string; misconception: string; evidence: string; teaching_tip: string }[];
  questions: { topic: string; question: string; answer: string; purpose: string }[];
  topics: BriefTopic[];
  attemptsUsed: number;
  generatedAt: string;
};
export type BriefStudent = {
  studentId: string; name: string; programme: string | null; nextSession: string | null;
  sharing: boolean; recentQuizzes: number; brief: TutorBrief | null; stale: boolean; generating: boolean;
};

export type BriefState = "private" | "no-quizzes" | "generating" | "none" | "stale" | "ready";

/** What the tutor's card for one student should show. Privacy always wins. */
export function briefState(s: Pick<BriefStudent, "sharing" | "recentQuizzes" | "brief" | "stale" | "generating">): BriefState {
  if (!s.sharing) return "private";
  if (s.generating) return "generating";
  if (s.brief) return s.stale ? "stale" : "ready";
  return s.recentQuizzes > 0 ? "none" : "no-quizzes";
}

/** Reads the summary service's reply to its last line and returns the finished summary. */
export async function readBriefStream(response: Response): Promise<TutorBrief> {
  if (!response.ok) {
    const body = await response.json().catch(() => null);
    throw new Error(body?.error ?? "The summary service is unavailable. Please try again later.");
  }
  const text = await response.text();
  let brief: TutorBrief | null = null;
  for (const line of text.split("\n")) {
    if (!line.trim()) continue;
    let event: { type?: string; message?: string; brief?: TutorBrief };
    try { event = JSON.parse(line); } catch { continue; }
    if (event.type === "error") throw new Error(event.message ?? "The summary could not be written this time. Please try again.");
    if (event.type === "done" && event.brief) brief = event.brief;
  }
  if (!brief) throw new Error("The summary did not finish. Please try again.");
  return brief;
}
