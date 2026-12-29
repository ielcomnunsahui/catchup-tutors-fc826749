import { Link } from "react-router-dom";
import { ArrowRight, CheckCircle2, CircleDashed, GraduationCap, Target, Timer, TriangleAlert } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { ListSkeleton } from "@/components/skeletons";
import { useTopicMastery } from "@/hooks/use-student-data";
import {
  GAP_BELOW, MIN_ANSWERS_TO_JUDGE, STRONG_FROM, practiceLink, remedialTopics,
  type MasteryStatus, type TopicMastery,
} from "@/lib/quiz-mastery";
import { askTutor } from "@/lib/ai-tutor";

const STATUS: Record<MasteryStatus, { label: string; tip: string; chip: string; tile: string; icon: typeof Target }> = {
  gap: {
    label: "Needs attention", tip: `Below ${GAP_BELOW}% correct`, icon: TriangleAlert,
    tile: "bg-rose-500 text-white",
    chip: "border-rose-200 bg-rose-50 text-rose-700 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-300",
  },
  developing: {
    label: "Practising", tip: `Between ${GAP_BELOW}% and ${STRONG_FROM - 1}% correct`, icon: Target,
    tile: "bg-amber-400 text-amber-950",
    chip: "border-amber-200 bg-amber-50 text-amber-700 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-300",
  },
  strong: {
    label: "Mastered", tip: `${STRONG_FROM}% correct or better`, icon: CheckCircle2,
    tile: "bg-emerald-500 text-white",
    chip: "border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-300",
  },
  early: {
    label: "Too early to tell", tip: `Fewer than ${MIN_ANSWERS_TO_JUDGE} questions answered so far`, icon: CircleDashed,
    tile: "bg-muted text-muted-foreground",
    chip: "border-border bg-muted text-muted-foreground",
  },
};

export function TopicMasteryPanel({ userId }: { userId: string | null }) {
  const mastery = useTopicMastery(userId);
  const rows = mastery.data ?? [];
  const count = (status: MasteryStatus) => rows.filter((r) => r.status === status).length;

  return (
    <section className="rounded-3xl border bg-card p-6 shadow-soft sm:p-7">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="font-display text-xl font-bold">Strengths and gaps by topic</h2>
          <p className="text-sm text-muted-foreground">Worked out from every question you have answered. Weakest topics come first.</p>
        </div>
        {rows.length > 0 && (
          <div className="flex flex-wrap gap-2">
            {(["gap", "developing", "strong"] as MasteryStatus[]).map((s) => (
              <Badge key={s} variant="outline" className={STATUS[s].chip}>{count(s)} {STATUS[s].label.toLowerCase()}</Badge>
            ))}
          </div>
        )}
      </div>

      {mastery.isLoading ? <ListSkeleton rows={4} className="mt-5" /> : mastery.isError ? (
        <div className="mt-5 rounded-2xl border border-dashed p-8 text-center">
          <p className="text-sm text-muted-foreground">We couldn't load your topic breakdown. Check your connection and try again.</p>
          <Button variant="outline" size="sm" className="mt-4" onClick={() => mastery.refetch()}>Try again</Button>
        </div>
      ) : rows.length === 0 ? (
        <div className="mt-5 rounded-2xl border border-dashed bg-background/30 p-10 text-center">
          <Target className="mx-auto h-9 w-9 text-muted-foreground" />
          <h3 className="mt-3 font-semibold">No topic breakdown yet</h3>
          <p className="mt-1 text-sm text-muted-foreground">Take a quiz and your strong and weak topics will show up here.</p>
          <Button asChild variant="outline" size="sm" className="mt-4"><Link to="/quiz">Take a quiz</Link></Button>
        </div>
      ) : (
        <>
          <Recommended rows={rows} />
          <Heatmap rows={rows} />
          <ul className="mt-5 divide-y">{rows.map((row) => <MasteryRow key={row.key} row={row} />)}</ul>
        </>
      )}
    </section>
  );
}

const topicName = (row: TopicMastery) => row.topic ?? `General ${row.subjectKey ?? "questions"}`;

function Recommended({ rows }: { rows: TopicMastery[] }) {
  const picks = remedialTopics(rows);
  if (picks.length === 0) return null;
  const plan = () => askTutor(
    `My weakest topics are: ${picks.map((r) => `${topicName(r)} (${r.subjectKey ?? "mixed"}, ${r.examType ?? "general"}, ${r.accuracy}% correct${r.pattern ? `, ${r.pattern.toLowerCase()}` : ""})`).join("; ")}. Give me a short revision plan for them, in the order I should study, and what to practise for each.`,
    "resources",
  );
  return (
    <div className="mt-5 rounded-2xl border border-primary/20 bg-primary/5 p-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="text-sm font-semibold">Revise these first</h3>
          <p className="text-xs text-muted-foreground">Your weakest topics, from your own answers.</p>
        </div>
        <Button size="sm" variant="outline" onClick={plan}><GraduationCap className="h-4 w-4" /> Ask the AI tutor for a plan</Button>
      </div>
      <ol className="mt-3 grid gap-2 sm:grid-cols-3">
        {picks.map((row, i) => (
          <li key={row.key} className="rounded-xl border bg-card p-3">
            <p className="text-xs font-semibold text-muted-foreground">{i + 1}. {[row.subjectKey, row.examType].filter(Boolean).join(" · ") || "Mixed"}</p>
            <p className="mt-0.5 truncate text-sm font-semibold">{topicName(row)}</p>
            <p className="text-xs text-muted-foreground">{row.accuracy}% correct{row.pattern ? ` · ${row.pattern}` : ""}</p>
            <Button asChild size="sm" variant="link" className="mt-1 h-auto p-0"><Link to={practiceLink(row)}>Practise now <ArrowRight className="h-3.5 w-3.5" /></Link></Button>
          </li>
        ))}
      </ol>
    </div>
  );
}

function Heatmap({ rows }: { rows: TopicMastery[] }) {
  const groups = new Map<string, TopicMastery[]>();
  for (const row of rows) {
    const key = [row.subjectKey, row.examType].filter(Boolean).join(" · ") || "Mixed";
    groups.set(key, [...(groups.get(key) ?? []), row]);
  }
  return (
    <div className="mt-5">
      <h3 className="text-sm font-semibold">Strengths and weaknesses at a glance</h3>
      <p className="text-xs text-muted-foreground">One tile per topic. Red needs attention, amber is being practised, green is mastered, grey is too early to tell.</p>
      <div className="mt-3 space-y-3">
        {[...groups.entries()].map(([subject, items]) => (
          <div key={subject}>
            <p className="mb-1.5 text-xs font-semibold uppercase text-muted-foreground">{subject}</p>
            <div className="flex flex-wrap gap-1.5">
              {items.map((row) => (
                <Tooltip key={row.key}>
                  <TooltipTrigger asChild>
                    <Link to={practiceLink(row)} aria-label={`${topicName(row)}: ${row.accuracy}% correct, ${STATUS[row.status].label}`}
                      className={`grid h-11 min-w-11 place-items-center rounded-lg px-2 text-xs font-bold transition hover:scale-105 ${STATUS[row.status].tile}`}>
                      {row.accuracy}%
                    </Link>
                  </TooltipTrigger>
                  <TooltipContent>{topicName(row)} · {row.correct}/{row.answered} correct · {STATUS[row.status].label}</TooltipContent>
                </Tooltip>
              ))}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

function MasteryRow({ row }: { row: TopicMastery }) {
  const status = STATUS[row.status];
  const Icon = status.icon;
  const subject = [row.subjectKey, row.examType].filter(Boolean).join(" · ");
  return (
    <li className="flex flex-wrap items-center justify-between gap-x-4 gap-y-3 py-4">
      <div className="min-w-0 flex-1 basis-56">
        <p className="truncate font-semibold">{row.topic ?? "General questions"}</p>
        <p className="text-xs uppercase text-muted-foreground">{subject || "Mixed"}</p>
        <div className="mt-2 flex items-center gap-2">
          <Progress value={row.accuracy} className="h-1.5 max-w-xs flex-1" />
          <span className="text-xs font-semibold text-muted-foreground">
            {row.correct}/{row.answered} correct · {row.accuracy}%{row.skipped > 0 ? ` · ${row.skipped} skipped` : ""}
          </span>
        </div>
        {(row.avgSeconds !== null || row.pattern) && (
          <p className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
            {row.avgSeconds !== null && <span className="inline-flex items-center gap-1"><Timer className="h-3.5 w-3.5" /> {row.avgSeconds}s per question</span>}
            {row.pattern && <span className="inline-flex items-center gap-1 font-medium text-rose-700 dark:text-rose-300"><TriangleAlert className="h-3.5 w-3.5" /> {row.pattern}</span>}
          </p>
        )}
      </div>
      <div className="flex shrink-0 items-center gap-2">
        <Tooltip>
          <TooltipTrigger asChild>
            <Badge variant="outline" className={`gap-1 ${status.chip}`}><Icon className="h-3.5 w-3.5" />{status.label}</Badge>
          </TooltipTrigger>
          <TooltipContent>{status.tip}</TooltipContent>
        </Tooltip>
        <Button asChild size="sm" variant={row.status === "gap" ? "default" : "outline"}>
          <Link to={practiceLink(row)} aria-label={`Practise ${row.topic ?? "these questions"}`}>Practise <ArrowRight className="h-4 w-4" /></Link>
        </Button>
      </div>
    </li>
  );
}
