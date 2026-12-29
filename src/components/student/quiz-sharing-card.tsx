import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { ShieldCheck } from "lucide-react";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { supabase } from "@/integrations/supabase/client";

/** Lets a student decide whether tutors they have booked can see a summary of their quiz gaps. */
export function QuizSharingCard({ userId }: { userId: string | null }) {
  const client = useQueryClient();
  const key = ["student", "privacy", userId];

  const setting = useQuery({
    queryKey: key,
    enabled: !!userId,
    queryFn: async (): Promise<boolean> => {
      const { data, error } = await supabase.from("student_privacy_settings").select("share_quiz_insights").eq("user_id", userId!).maybeSingle();
      if (error) throw error;
      return data?.share_quiz_insights ?? true;
    },
  });

  const save = useMutation({
    mutationFn: async (share: boolean) => {
      const { error } = await supabase.from("student_privacy_settings").upsert({ user_id: userId!, share_quiz_insights: share }, { onConflict: "user_id" });
      if (error) throw error;
    },
    onMutate: async (share) => {
      await client.cancelQueries({ queryKey: key });
      const previous = client.getQueryData<boolean>(key);
      client.setQueryData(key, share);
      return { previous };
    },
    onError: (_error, _share, context) => {
      client.setQueryData(key, context?.previous);
      toast.error("Your choice could not be saved. Check your connection and try again.");
    },
    onSuccess: (_data, share) => toast.success(share ? "Your tutors can now see your quiz summary." : "Sharing is off. Summaries your tutors had were deleted."),
    onSettled: () => client.invalidateQueries({ queryKey: key }),
  });

  if (!userId) return null;
  const on = setting.data ?? true;

  return (
    <section className="rounded-3xl border bg-card p-6 shadow-soft sm:p-7">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex max-w-2xl items-start gap-3">
          <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-primary/10 text-primary"><ShieldCheck className="size-5" /></span>
          <div>
            <Label htmlFor="share-quiz-insights" className="font-display text-base font-bold">Share my quiz gaps with my tutors</Label>
            <p className="mt-1 text-sm text-muted-foreground">
              Tutors whose booking with you has been confirmed can see a short AI summary of the topics you find hard and the questions you missed, so lessons start where you need help. No one else sees it, and your scores history, tutor chats and account details are never included.
            </p>
            <p className="mt-2 text-xs text-muted-foreground">
              {setting.isError ? "Your current choice could not be loaded." : on ? "Sharing is on. Switch it off any time; saved summaries are deleted straight away." : "Sharing is off. Your tutors cannot see or create a summary."}
            </p>
          </div>
        </div>
        <Switch id="share-quiz-insights" checked={on} disabled={setting.isLoading || setting.isError || save.isPending} onCheckedChange={(v) => save.mutate(v)} />
      </div>
    </section>
  );
}
