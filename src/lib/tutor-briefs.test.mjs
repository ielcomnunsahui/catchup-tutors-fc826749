import { expect, test } from "bun:test";
import { briefState, readBriefStream } from "./tutor-briefs.ts";
import { canShareWithTutor, missedQuestions, needsNewBrief, parseBriefReply, weakTopics, briefInput, toBriefTopic } from "../../supabase/functions/tutor-student-brief/brief.ts";

const q = (id, topic, options = ["a", "b", "c", "d"]) => ({ id, exam_type: "SAT", subject_key: "math", topic, question_text: `<p>Question ${id}</p>`, options, correct_index: 0 });

test("a tutor sees a student's gaps only with an accepted booking and while the student shares them", () => {
  expect(canShareWithTutor(undefined, ["confirmed"])).toBe("ok");
  expect(canShareWithTutor(true, ["completed"])).toBe("ok");
  expect(canShareWithTutor(true, ["pending", "cancelled"])).toBe("not-booked");
  expect(canShareWithTutor(true, [])).toBe("not-booked");
  expect(canShareWithTutor(false, ["confirmed"])).toBe("private");
});

test("a new summary is written only after a newer quiz", () => {
  expect(needsNewBrief(null, "2026-12-01T10:00:00Z")).toBe(true);
  expect(needsNewBrief("2026-12-01T10:00:00Z", "2026-12-01T10:00:00Z")).toBe(false);
  expect(needsNewBrief("2026-12-01T10:00:00Z", "2026-12-02T10:00:00Z")).toBe(true);
  expect(needsNewBrief(null, null)).toBe(false);
});

test("missed questions put weak topics first, count repeats and carry no ids", () => {
  const questions = [q("1", "Ratios"), q("2", "Ratios"), q("3", "Ratios"), q("4", "Circles")];
  const attempts = [
    { answers: [{ id: "4", chosen: 1, correct: 0 }, { id: "1", chosen: 2, correct: 0 }, { id: "2", chosen: null, correct: 0 }, { id: "3", chosen: 0, correct: 0 }], created_at: "2026-12-02T00:00:00Z" },
    { answers: [{ id: "1", chosen: 2, correct: 0 }], created_at: "2026-12-01T00:00:00Z" },
  ];
  const weak = weakTopics(attempts, questions);
  expect(weak.map((w) => w.topic)).toEqual(["Ratios"]);
  const missed = missedQuestions(attempts, questions, weak);
  expect(missed.map((m) => m.topic)).toEqual(["Ratios", "Ratios", "Circles"]);
  expect(missed[0]).toEqual({ topic: "Ratios", question: "Question 1", chose: "c", correct: "a", timesMissed: 2 });
  expect(missed[1].chose).toBe("Left blank");
  expect(JSON.stringify(missed)).not.toContain('"id"');
  expect(briefInput(weak.map(toBriefTopic), missed, 2)).toContain("Ratios [SAT · math]: 1/4 correct (25%)");
});

test("an unusable model reply is rejected", () => {
  expect(parseBriefReply("not json")).toBeNull();
  expect(parseBriefReply(JSON.stringify({ summary: "x", focus_areas: [], suggested_questions: [] }))).toBeNull();
  const ok = parseBriefReply(JSON.stringify({ summary: " Fine ", focus_areas: [], suggested_questions: [{ topic: "t", question: "q", answer: "a", purpose: "p" }] }));
  expect(ok.summary).toBe("Fine");
});

test("the tutor card never shows a summary once sharing is off", () => {
  const brief = { summary: "s" };
  expect(briefState({ sharing: false, recentQuizzes: 3, brief, stale: false, generating: false })).toBe("private");
  expect(briefState({ sharing: true, recentQuizzes: 0, brief: null, stale: false, generating: false })).toBe("no-quizzes");
  expect(briefState({ sharing: true, recentQuizzes: 2, brief: null, stale: false, generating: false })).toBe("none");
  expect(briefState({ sharing: true, recentQuizzes: 2, brief, stale: true, generating: false })).toBe("stale");
  expect(briefState({ sharing: true, recentQuizzes: 2, brief, stale: false, generating: false })).toBe("ready");
});

test("a failed summary surfaces the service's message", async () => {
  await expect(readBriefStream(new Response('{"type":"started"}\n{"type":"error","message":"Nope"}\n'))).rejects.toThrow("Nope");
  await expect(readBriefStream(new Response(JSON.stringify({ error: "Private" }), { status: 403 }))).rejects.toThrow("Private");
  const done = await readBriefStream(new Response('{"type":"started"}\n{"type":"done","brief":{"summary":"ok"}}\n'));
  expect(done.summary).toBe("ok");
});
