import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { CalendarClock, EyeOff, Lightbulb, Loader2, RefreshCw, ShieldCheck, Sparkles } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ListSkeleton } from "@/components/skeletons";
import { MathText } from "@/components/math-text";
import { supabase } from "@/integrations/supabase/client";
import { briefState, readBriefStream, type BriefStudent, type BriefTopic, type TutorBrief } from "@/lib/tutor-briefs";
import { cn } from "@/lib/utils";

const ENDPOINT = `${import.meta.env.VITE_SUPABASE_URL || "https://mipbulqhxlleonoyjmyt.supabase.co"}/functions/v1/tutor-student-brief`;

async function call(body: unknown) {
  const { data: { session } } = await supabase.auth.getSession();
  if (!session) throw new Error("Your session has ended. Sign in again to see student summaries.");
  return fetch(ENDPOINT, {
    method: "POST",
    headers: { Authorization: `Bearer ${session.access_token}`, "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

const TOPIC_CHIP: Record<string, string> = {
  gap: "border-rose-200 bg-rose-50 text-rose-700 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-300",
  developing: "border-amber-200 bg-amber-50 text-amber-700 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-300",
};

/** Pre-session summaries of each booked student's recent quiz gaps. */
export function StudentBriefs({ tutorId }: { tutorId: string | null }) {
  const client = useQueryClient();
  const key = ["tutor", "student-briefs", tutorId];
  const [writing, setWriting] = useState<string | null>(null);

  const list = useQuery({
    queryKey: key,
    enabled: !!tutorId,
    queryFn: async (): Promise<BriefStudent[]> => {
      const response = await call({ action: "list" });
      const body = await response.json().catch(() => null);
      if (!response.ok) throw new Error(body?.error ?? "Your students could not be loaded. Please try again.");
      return body?.students ?? [];
    },
  });

  const generate = useMutation({
    mutationFn: async (studentId: string) => readBriefStream(await call({ action: "generate", studentId })),
    onMutate: (studentId) => setWriting(studentId),
    onSuccess: (brief, studentId) => {
      client.setQueryData<BriefStudent[]>(key, (rows) => (rows ?? []).map((r) => r.studentId === studentId ? { ...r, brief, stale: false, generating: false } : r));
      toast.success("Summary ready");
    },
    onError: (error: Error) => { toast.error(error.message); client.invalidateQueries({ queryKey: key }); },
    onSettled: () => setWriting(null),
  });

  const students = list.data ?? [];

  return (
    <section className="rounded-3xl border bg-card p-6 shadow-soft sm:p-7">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="font-display text-xl font-bold">Pre-session summaries</h2>
          <p className="max-w-2xl text-sm text-muted-foreground">
            An AI-written summary of what each student has struggled with in their recent quizzes, the likely misunderstanding behind it, and questions to ask in your lesson.
          </p>
        </div>
        <Badge variant="outline" className="gap-1"><ShieldCheck className="size-3.5" /> Only for your accepted students</Badge>
      </div>

      {list.isLoading ? <ListSkeleton rows={3} className="mt-5" /> : list.isError ? (
        <div className="mt-5 rounded-2xl border border-dashed p-8 text-center">
          <p className="font-semibold">Summaries could not load</p>
          <p className="mt-1 text-sm text-muted-foreground">{(list.error as Error).message}</p>
          <Button className="mt-4" size="sm" variant="outline" onClick={() => list.refetch()}><RefreshCw /> Try again</Button>
        </div>
      ) : students.length === 0 ? (
        <div className="mt-5 rounded-2xl border border-dashed p-10 text-center">
          <Sparkles className="mx-auto size-9 text-muted-foreground" />
          <h3 className="mt-3 font-semibold">No accepted students yet</h3>
          <p className="mt-1 text-sm text-muted-foreground">Once a booking with you is confirmed, the student appears here with a summary you can create before the lesson.</p>
        </div>
      ) : (
        <ul className="mt-5 space-y-4">
          {students.map((s) => {
            const state = briefState(s);
            const busy = writing === s.studentId || state === "generating";
            return (
              <li key={s.studentId} className="rounded-2xl border p-5">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <p className="font-semibold">{s.name}</p>
                    <p className="text-xs text-muted-foreground">{s.programme ?? "Programme not specified"}</p>
                    {s.nextSession && (
                      <p className="mt-1 inline-flex items-center gap-1 text-xs text-muted-foreground">
                        <CalendarClock className="size-3.5" /> Next lesson {new Date(s.nextSession).toLocaleString(undefined, { weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" })}
                      </p>
                    )}
                  </div>
                  {state !== "private" && state !== "no-quizzes" && (
                    <Button size="sm" variant={state === "ready" ? "outline" : "default"} disabled={busy || generate.isPending || state === "ready"}
                      onClick={() => generate.mutate(s.studentId)}>
                      {busy ? <Loader2 className="animate-spin" /> : <Sparkles />}
                      {busy ? "Writing summary…" : state === "none" ? "Create summary" : state === "stale" ? "Update with new quizzes" : "Up to date"}
                    </Button>
                  )}
                </div>

                {state === "private" && (
                  <p className="mt-4 flex items-start gap-2 rounded-xl bg-muted/60 p-3 text-sm text-muted-foreground">
                    <EyeOff className="mt-0.5 size-4 shrink-0" /> This student has chosen not to share their quiz results with tutors.
                  </p>
                )}
                {state === "no-quizzes" && (
                  <p className="mt-4 rounded-xl bg-muted/60 p-3 text-sm text-muted-foreground">No quizzes in the last 90 days, so there is nothing to summarise yet. Ask the student to take a diagnostic test before your lesson.</p>
                )}
                {state === "none" && !busy && (
                  <p className="mt-4 text-sm text-muted-foreground">{s.recentQuizzes} recent quiz{s.recentQuizzes === 1 ? "" : "zes"} ready to summarise.</p>
                )}
                {busy && !s.brief && <p className="mt-4 text-sm text-muted-foreground">Reading the student’s recent answers. This usually takes under a minute.</p>}
                {s.brief && state !== "private" && <BriefView brief={s.brief} stale={state === "stale"} />}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

function topicLabel(t: BriefTopic) {
  return t.topic ?? `${t.subjectKey ?? "General"} questions`;
}

function BriefView({ brief, stale }: { brief: TutorBrief; stale: boolean }) {
  return (
    <div className="mt-5 space-y-5 border-t pt-5">
      {stale && <p className="rounded-xl bg-amber-50 p-3 text-sm text-amber-800 dark:bg-amber-950/40 dark:text-amber-200">The student has taken new quizzes since this summary was written.</p>}
      <MathText block className="text-sm leading-relaxed">{brief.summary}</MathText>

      {brief.topics.length > 0 && (
        <div>
          <h4 className="text-xs font-bold uppercase tracking-wide text-muted-foreground">Weak topics</h4>
          <div className="mt-2 flex flex-wrap gap-2">
            {brief.topics.map((t, i) => (
              <Badge key={i} variant="outline" className={cn("font-medium", TOPIC_CHIP[t.status])} title={t.pattern ?? undefined}>
                {topicLabel(t)} · {t.correct}/{t.answered} ({t.accuracy}%)
              </Badge>
            ))}
          </div>
        </div>
      )}

      {brief.focusAreas.length > 0 && (
        <div>
          <h4 className="text-xs font-bold uppercase tracking-wide text-muted-foreground">Likely misunderstandings</h4>
          <ul className="mt-2 grid gap-3 lg:grid-cols-2">
            {brief.focusAreas.map((f, i) => (
              <li key={i} className="rounded-xl border bg-background/50 p-4 text-sm">
                <p className="font-semibold">{f.topic}</p>
                <MathText block className="mt-1">{f.misconception}</MathText>
                <MathText block className="mt-2 text-xs text-muted-foreground">{`Evidence: ${f.evidence}`}</MathText>
                <p className="mt-3 flex items-start gap-2 rounded-lg bg-primary/5 p-2 text-xs">
                  <Lightbulb className="mt-0.5 size-3.5 shrink-0 text-primary" /> <MathText>{f.teaching_tip}</MathText>
                </p>
              </li>
            ))}
          </ul>
        </div>
      )}

      {brief.questions.length > 0 && (
        <div>
          <h4 className="text-xs font-bold uppercase tracking-wide text-muted-foreground">Questions to ask in the lesson</h4>
          <ol className="mt-2 space-y-3">
            {brief.questions.map((q, i) => (
              <li key={i} className="rounded-xl border bg-background/50 p-4 text-sm">
                <p className="text-xs font-semibold text-muted-foreground">{i + 1}. {q.topic}</p>
                <MathText block className="mt-1 font-medium">{q.question}</MathText>
                <p className="mt-1 text-xs text-muted-foreground">Checks: {q.purpose}</p>
                <details className="mt-2 text-sm">
                  <summary className="cursor-pointer text-xs font-semibold text-primary">Show answer</summary>
                  <MathText block className="mt-1">{q.answer}</MathText>
                </details>
              </li>
            ))}
          </ol>
        </div>
      )}

      <p className="text-xs text-muted-foreground">
        Written by AI from the student’s last {brief.attemptsUsed} quiz{brief.attemptsUsed === 1 ? "" : "zes"} on {new Date(brief.generatedAt).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" })}.
        Misunderstandings are educated guesses — confirm them with the student. Keep this summary private.
      </p>
    </div>
  );
}
