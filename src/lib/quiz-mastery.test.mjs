import { expect, test } from "bun:test";
import { answeredQuestionIds, buildTopicMastery, masteryStatus, practiceLink } from "./quiz-mastery.ts";

const q = (id, topic, subject = "math") => ({ id, exam_type: "SAT", subject_key: subject, topic, domain: null });
const questions = [q("a1", "Algebra"), q("a2", "Algebra"), q("a3", "Algebra"), q("a4", "Algebra"), q("g1", "Geometry"), q("g2", "Geometry"), q("g3", "Geometry"), q("n1", null)];
const ans = (id, chosen, correct = 1) => ({ id, chosen, correct });

test("a topic is strong from 80%, a gap below 50%, and unjudged under 3 answers", () => {
  expect(masteryStatus(3, 80)).toBe("strong");
  expect(masteryStatus(3, 79)).toBe("developing");
  expect(masteryStatus(3, 50)).toBe("developing");
  expect(masteryStatus(3, 49)).toBe("gap");
  expect(masteryStatus(2, 0)).toBe("early");
});

test("answers are grouped by topic across attempts, weakest first", () => {
  const rows = buildTopicMastery(
    [
      { answers: [ans("a1", 1), ans("a2", 1), ans("g1", 0)], completed_at: "2026-01-01T00:00:00Z" },
      { answers: [ans("a3", 1), ans("a4", 1), ans("g2", 0), ans("g3", 1)], completed_at: "2026-02-01T00:00:00Z" },
    ],
    questions,
  );
  expect(rows.map((r) => r.topic)).toEqual(["Geometry", "Algebra"]);
  expect(rows[0]).toMatchObject({ answered: 3, correct: 1, accuracy: 33, status: "gap", lastPractised: "2026-02-01T00:00:00Z" });
  expect(rows[1]).toMatchObject({ answered: 4, correct: 4, accuracy: 100, status: "strong" });
});

test("a skipped question counts as not correct, and deleted questions are ignored", () => {
  const rows = buildTopicMastery([{ answers: [ans("a1", null), ans("a2", 1), ans("a3", 1), ans("gone", 1)] }], questions);
  expect(rows).toHaveLength(1);
  expect(rows[0]).toMatchObject({ answered: 3, correct: 2, skipped: 1, accuracy: 67, status: "developing" });
});

test("questions without a topic are grouped under their subject", () => {
  const rows = buildTopicMastery([{ answers: [ans("n1", 1)] }], questions);
  expect(rows[0]).toMatchObject({ topic: null, subjectKey: "math", status: "early" });
});

test("question ids are collected once and the practice link carries the topic", () => {
  expect(answeredQuestionIds([{ answers: [ans("a1", 1)] }, { answers: [ans("a1", 0), ans("g1", 0)] }, { answers: null }])).toEqual(["a1", "g1"]);
  expect(practiceLink({ examType: "SAT", subjectKey: "math", topic: "Linear equations" })).toBe("/quiz?exam=SAT&subject=math&topic=Linear+equations");
});
