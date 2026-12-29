import { expect, test } from "bun:test";
import { baselineGrade, buildDiagnostic, buildSections, markedScore, orderForSections } from "./mock-exam.ts";
import { buildTopicMastery, mistakePattern, remedialTopics } from "./quiz-mastery.ts";
import { parseTutorEvent, trimConversation } from "./ai-tutor.ts";
import { catalogueText } from "../../supabase/functions/ai-tutor/prompt.ts";

test("negative marking takes the penalty off each wrong answer, nothing for a blank, never below zero", () => {
  const answers = [{ chosen: 1, correct: 1 }, { chosen: 1, correct: 1 }, { chosen: 0, correct: 1 }, { chosen: null, correct: 1 }];
  expect(markedScore(answers, 0)).toBe(2);
  expect(markedScore(answers, 0.25)).toBe(1.75);
  expect(markedScore([{ chosen: 0, correct: 1 }, { chosen: 0, correct: 1 }], 1)).toBe(0);
});

test("timed sections cover every question once and share the time by size", () => {
  const sections = buildSections(10, 3, 1800);
  expect(sections.map((s) => [s.start, s.end])).toEqual([[0, 4], [4, 7], [7, 10]]);
  expect(sections.map((s) => s.seconds)).toEqual([720, 540, 540]);
  expect(buildSections(10, 1, null)).toEqual([{ index: 0, start: 0, end: 10, seconds: null }]);
  expect(buildSections(2, 4, 600).length).toBe(2);
});

test("sections keep a subject's questions together", () => {
  const ordered = orderForSections([{ subject_key: "math", id: 1 }, { subject_key: "english", id: 2 }, { subject_key: "math", id: 3 }]);
  expect(ordered.map((q) => q.id)).toEqual([2, 1, 3]);
});

test("a diagnostic test spreads questions across topics and difficulties", () => {
  const pool = [];
  for (const topic of ["Algebra", "Geometry", "Statistics"]) for (const difficulty of ["easy", "medium", "hard"]) for (let i = 0; i < 3; i++) pool.push({ topic, difficulty, id: `${topic}-${difficulty}-${i}` });
  const picked = buildDiagnostic(pool, 9);
  expect(picked.length).toBe(9);
  for (const topic of ["Algebra", "Geometry", "Statistics"]) {
    const own = picked.filter((q) => q.topic === topic);
    expect(own.length).toBe(3);
    expect(new Set(own.map((q) => q.difficulty)).size).toBe(3);
  }
  expect(buildDiagnostic(pool.slice(0, 4), 20).length).toBe(4);
});

test("baseline grade follows WAEC: A1 from 75%, B2 70, B3 65, C4 60, C5 55, C6 50, D7 45, E8 40, F9 below, harder questions worth more", () => {
  const at = (pct) => baselineGrade([...Array(pct).fill({ difficulty: "medium", correct: true }), ...Array(100 - pct).fill({ difficulty: "medium", correct: false })]).grade;
  expect([75, 74, 70, 65, 60, 55, 50, 45, 40, 39].map(at)).toEqual(["A1", "B2", "B2", "B3", "C4", "C5", "C6", "D7", "E8", "F9"]);
  expect(baselineGrade([{ difficulty: "hard", correct: true }, { difficulty: "easy", correct: false }]).percent).toBe(75);
});

test("mastery tracks speed and recurring mistakes per topic", () => {
  const questions = ["a1", "a2", "a3"].map((id) => ({ id, exam_type: "SAT", subject_key: "math", topic: "Algebra" }));
  const rows = buildTopicMastery([
    { answers: [{ id: "a1", chosen: 0, correct: 1, seconds: 10 }, { id: "a2", chosen: 1, correct: 1, seconds: 50 }] },
    { answers: [{ id: "a1", chosen: 2, correct: 1, seconds: 14 }, { id: "a3", chosen: null, correct: 1 }] },
  ], questions);
  expect(rows[0]).toMatchObject({ answered: 4, correct: 1, wrong: 2, skipped: 1, avgSeconds: 25, avgWrongSeconds: 12, repeatedMisses: 1, pattern: "Missed the same question more than once" });
  expect(mistakePattern({ answered: 5, skipped: 2, wrong: 0, repeatedMisses: 0, avgWrongSeconds: null })).toBe("Often left blank");
  expect(mistakePattern({ answered: 5, skipped: 0, wrong: 3, repeatedMisses: 0, avgWrongSeconds: 8 })).toBe("Wrong answers were rushed");
  expect(mistakePattern({ answered: 2, skipped: 2, wrong: 0, repeatedMisses: 0, avgWrongSeconds: null })).toBe(null);
  expect(remedialTopics(rows).map((r) => r.topic)).toEqual(["Algebra"]);
});

test("the tutor conversation is trimmed to the latest messages and starts with the student", () => {
  const long = Array.from({ length: 13 }, (_, i) => ({ role: i % 2 ? "assistant" : "user", content: `m${i}` }));
  const kept = trimConversation(long);
  expect(kept.length).toBe(9);
  expect(kept[0]).toEqual({ role: "user", content: "m4" });
  expect(kept.at(-1).content).toBe("m12");
  expect(parseTutorEvent('{"type":"meta","remaining":4}')).toEqual({ type: "meta", remaining: 4 });
  expect(() => parseTutorEvent('{"type":"other"}')).toThrow();
});

test("tutor recommendations only list what the site offers, the student's subject first", () => {
  const text = catalogueText(
    [{ id: "s1", name: "Physics", programme: "WAEC" }, { id: "s2", name: "Mathematics", programme: "Cambridge" }],
    [{ subject_id: "s2", name: "Quadratics" }], [{ subject_id: "s2", name: "Cubic Equations" }], "mathematics");
  expect(text.split("\n")[0]).toBe("- Cambridge / Mathematics | topics: Quadratics | video lessons: Cubic Equations");
  expect(text).toContain("- WAEC / Physics");
});
