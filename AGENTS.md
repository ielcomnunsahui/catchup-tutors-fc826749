# Project architecture rules

- Programme pricing and schedule limits come from `programme_plan_settings`; keep client fallbacks only for loading resilience so admin edits remain authoritative.
- Topical and yearly past-question subjects come from `programs` and `subjects`; persist `subject_id` as the relationship and keep `subject_key` only for public-route compatibility.
- Applicant exports fetch every page under existing RLS; email recipients are resolved server-side from application IDs after an admin role check to prevent arbitrary-recipient abuse.
- Resend connector credentials use the shared gateway sender, never the direct provider endpoint; batch applicant updates use one private recipient per email and stable per-batch idempotency keys to make retries safe.
- Tutorial lessons are managed in `videos`; public previews use the service-only catalogue RPC via `tutorial-catalogue`, excluding playback identifiers. Playback reads stay under existing free/subscriber/admin RLS to prevent subscription bypass.
- Referral codes, attribution and conversions are managed only through the `referrals` edge function; referral RPCs stay service_role-only to prevent self-granting.

- AI quiz help runs only in `ai-quiz-explanation` with the Gateway SDK after verifying a saved answer and subscription; service-only reservations deduplicate generation and enforce the daily allowance.
- AI tutor chat runs only in `ai-tutor` with the Gateway SDK; a service-only reservation counts each message against the daily allowance, the conversation is not stored, and recommendations are limited to a catalogue built server-side to prevent invented resources.
- Quiz modes, marking, sections and baseline grading live in `src/lib/mock-exam.ts`; per-question seconds are saved inside `quiz_attempts.answers` so mastery analytics need no extra table.
- Topic mastery rules live in `supabase/functions/_shared/quiz-mastery.ts` and `src/lib/quiz-mastery.ts` only re-exports them, so the browser and edge functions never drift apart.
- Tutor pre-session briefs run only in `tutor-student-brief`; it checks an accepted booking and the student's `student_privacy_settings` on every call, sends no student identity to the model, and `tutor_student_briefs` stays service-only so RLS cannot leak another student's results.
