import { useQuery } from "@tanstack/react-query";
import { BadgeCheck, ClipboardCopy, Loader2, MessageCircle, Users } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { buildReferralSignupLink, fetchMyReferralSummary } from "@/lib/referrals";

export function ReferralInviteCard({ userId }: { userId: string | null }) {
  const referral = useQuery({
    queryKey: ["referrals", "summary", userId],
    queryFn: fetchMyReferralSummary,
    enabled: !!userId,
    staleTime: 60_000,
  });

  if (!userId) return null;

  const code = referral.data?.code;
  const link = code ? buildReferralSignupLink(code, window.location.origin) : "";
  const shareText = code
    ? `Join me at CatchUp Tutors for exam preparation and tutoring. Use my referral code ${code} when you sign up: ${link}`
    : "";
  const whatsappUrl = shareText ? `https://wa.me/?text=${encodeURIComponent(shareText)}` : "#";

  async function copyLink() {
    if (!link) return;
    try {
      await navigator.clipboard.writeText(link);
      toast.success("Referral link copied");
    } catch {
      toast.error("Could not copy the link. You can copy it from the address field.");
    }
  }

  return (
    <section className="relative overflow-hidden rounded-3xl border bg-card p-6 shadow-soft sm:p-7" aria-label="Invite friends">
      <div className="absolute -right-10 -top-10 size-40 rounded-full bg-primary/10 blur-3xl" aria-hidden />
      <div className="relative">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <p className="flex items-center gap-2 text-xs font-bold uppercase tracking-[0.18em] text-primary">
              <Users className="size-4" /> Invite friends
            </p>
            <h2 className="mt-2 font-display text-xl font-bold">Share CatchUp Tutors</h2>
            <p className="mt-1 max-w-xl text-sm text-muted-foreground">
              Invite someone to create an account. You can follow sign-ups and paid enrolments here.
            </p>
          </div>
          {referral.isFetching && <Loader2 className="size-5 animate-spin text-muted-foreground" aria-label="Loading referral details" />}
        </div>

        {referral.isError ? (
          <div className="mt-5 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-destructive/30 bg-destructive/5 p-4 text-sm">
            <span>Your referral details could not be loaded.</span>
            <Button size="sm" variant="outline" onClick={() => referral.refetch()}>Try again</Button>
          </div>
        ) : code ? (
          <>
            <div className="mt-5 flex flex-wrap items-center gap-3">
              <div className="rounded-xl border bg-background px-4 py-2.5 font-mono text-lg font-bold tracking-wider">{code}</div>
              <Button variant="outline" onClick={copyLink}><ClipboardCopy className="size-4" /> Copy invite link</Button>
              <Button asChild>
                <a href={whatsappUrl} target="_blank" rel="noopener noreferrer"><MessageCircle className="size-4" /> Share on WhatsApp</a>
              </Button>
            </div>
            <div className="mt-5 grid gap-3 sm:grid-cols-3">
              <ReferralMetric icon={Users} value={referral.data?.signups ?? 0} label="Verified sign-ups" />
              <ReferralMetric icon={BadgeCheck} value={referral.data?.paid_referrals ?? 0} label="People who paid" />
              <ReferralMetric icon={BadgeCheck} value={referral.data?.paid_conversions ?? 0} label="Paid enrolments or bookings" />
            </div>
          </>
        ) : referral.isLoading ? (
          <div className="mt-5 h-24 animate-pulse rounded-2xl bg-muted" aria-label="Loading referral details" />
        ) : (
          <p className="mt-5 rounded-xl border border-dashed p-4 text-sm text-muted-foreground">
            Your personal referral code is being prepared. Refresh this page in a moment.
          </p>
        )}
      </div>
    </section>
  );
}

function ReferralMetric({ icon: Icon, value, label }: { icon: typeof Users; value: number; label: string }) {
  return (
    <div className="rounded-2xl border bg-background/70 p-4">
      <div className="flex items-center gap-2 text-muted-foreground"><Icon className="size-4 text-primary" /><span className="text-xs font-medium">{label}</span></div>
      <p className="mt-2 font-display text-2xl font-bold">{value}</p>
    </div>
  );
}