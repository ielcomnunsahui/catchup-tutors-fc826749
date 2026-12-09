import { useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { AdminReferralRow, ExternalReferralDraft, createExternalReferral, fetchAdminReferralReport, updateExternalReferral } from "@/lib/referrals";
import { toast } from "sonner";

const emptyDraft: ExternalReferralDraft = {
  fullName: "", email: "", phone: "", organization: "", notes: "", isActive: true,
};

export default function ReferralsTab() {
  const queryClient = useQueryClient();
  const report = useQuery({ queryKey: ["admin", "referral-report"], queryFn: fetchAdminReferralReport, staleTime: 30_000 });
  const [search, setSearch] = useState("");
  const [draft, setDraft] = useState<ExternalReferralDraft | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const rows = report.data ?? [];
  const filtered = useMemo(() => {
    const term = search.trim().toLowerCase();
    if (!term) return rows;
    return rows.filter((row) => [row.owner_name, row.code, row.email, row.phone, row.organization]
      .some((value) => value?.toLowerCase().includes(term)));
  }, [rows, search]);

  const totalSignups = rows.reduce((sum, row) => sum + Number(row.signup_count), 0);
  const totalPaidReferrals = rows.reduce((sum, row) => sum + Number(row.paid_referral_count), 0);
  const activeCodes = rows.filter((row) => row.is_active).length;

  function openCreate() {
    setEditingId(null);
    setDraft({ ...emptyDraft });
  }

  function openEdit(row: AdminReferralRow) {
    setEditingId(row.id);
    setDraft({
      fullName: row.owner_name,
      email: row.email ?? "",
      phone: row.phone ?? "",
      organization: row.organization ?? "",
      notes: row.notes ?? "",
      isActive: row.is_active,
    });
  }

  async function saveDraft() {
    if (!draft || draft.fullName.trim().length < 2) {
      toast.error("Enter the referrer's full name.");
      return;
    }
    setBusy(true);
    try {
      if (editingId) {
        await updateExternalReferral(editingId, draft);
        toast.success("External referral details saved");
      } else {
        const code = await createExternalReferral(draft);
        toast.success(`Referral code created: ${code}`);
      }
      setDraft(null);
      setEditingId(null);
      await queryClient.invalidateQueries({ queryKey: ["admin", "referral-report"] });
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not save this referral record.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-5">
      <section className="grid gap-3 sm:grid-cols-3" aria-label="Referral totals">
        <SummaryCard label="Referral codes" value={rows.length} detail={`${activeCodes} active`} />
        <SummaryCard label="Verified sign-ups" value={totalSignups} detail="Accounts that confirmed their email" />
        <SummaryCard label="Paid referrals" value={totalPaidReferrals} detail="Distinct referred people with a paid booking or enrolment" />
      </section>

      <section className="rounded-3xl border bg-card p-5 shadow-soft sm:p-6">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h2 className="font-display text-lg font-bold">Referral leaderboard</h2>
            <p className="mt-1 text-sm text-muted-foreground">Users and external partners ranked by verified sign-ups.</p>
          </div>
          <Button onClick={openCreate}>Create external code</Button>
        </div>
        <div className="mt-4 max-w-md">
          <Label htmlFor="referral-search" className="sr-only">Search referrals</Label>
          <Input id="referral-search" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search name, code, email, phone…" />
        </div>

        {report.isLoading ? (
          <div className="mt-5 space-y-3" aria-label="Loading referrals">
            {[0, 1, 2].map((item) => <div key={item} className="h-14 animate-pulse rounded-xl bg-muted" />)}
          </div>
        ) : report.isError ? (
          <div className="mt-5 rounded-2xl border border-destructive/30 bg-destructive/5 p-5 text-sm">
            <p>The referral report could not be loaded.</p>
            <Button variant="outline" size="sm" className="mt-3" onClick={() => report.refetch()}>Try again</Button>
          </div>
        ) : filtered.length === 0 ? (
          <p className="mt-5 rounded-2xl border border-dashed p-8 text-center text-sm text-muted-foreground">
            {rows.length ? "No referrers match this search." : "No referral codes are available yet."}
          </p>
        ) : (
          <div className="mt-5 overflow-x-auto rounded-2xl border">
            <table className="w-full min-w-[780px] text-left text-sm">
              <thead className="bg-muted/50 text-xs uppercase tracking-wide text-muted-foreground">
                <tr>
                  <th className="px-4 py-3">Referrer</th>
                  <th className="px-4 py-3">Code</th>
                  <th className="px-4 py-3">Sign-ups</th>
                  <th className="px-4 py-3">Paid referrals</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3"><span className="sr-only">Actions</span></th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {filtered.map((row) => (
                  <tr key={row.id} className="align-top">
                    <td className="px-4 py-3">
                      <p className="font-semibold">{row.owner_name}</p>
                      <p className="mt-0.5 text-xs text-muted-foreground">{row.owner_type === "external" ? row.organization || "External referrer" : "CatchUp Tutors account"}</p>
                      {(row.email || row.phone) && <p className="mt-1 text-xs text-muted-foreground">{[row.email, row.phone].filter(Boolean).join(" · ")}</p>}
                    </td>
                    <td className="px-4 py-3 font-mono font-semibold tracking-wide">{row.code}</td>
                    <td className="px-4 py-3 tabular-nums">{row.signup_count}</td>
                    <td className="px-4 py-3 tabular-nums">{row.paid_referral_count}</td>
                    <td className="px-4 py-3"><Badge variant={row.is_active ? "default" : "outline"}>{row.is_active ? "Active" : "Paused"}</Badge></td>
                    <td className="px-4 py-3 text-right">
                      {row.owner_type === "external" && <Button variant="outline" size="sm" onClick={() => openEdit(row)}>Edit</Button>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <Dialog open={!!draft} onOpenChange={(open) => { if (!open && !busy) { setDraft(null); setEditingId(null); } }}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-xl">
          <DialogHeader>
            <DialogTitle>{editingId ? "Edit external referrer" : "Create external referral code"}</DialogTitle>
            <DialogDescription>
              {editingId ? "Update the partner's details or pause their code." : "Add a partner who does not have a CatchUp Tutors account. A code will be generated automatically."}
            </DialogDescription>
          </DialogHeader>
          {draft && (
            <div className="space-y-4 py-2">
              <div className="grid gap-1.5"><Label htmlFor="external-name">Full name *</Label><Input id="external-name" value={draft.fullName} onChange={(event) => setDraft({ ...draft, fullName: event.target.value })} maxLength={150} /></div>
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="grid gap-1.5"><Label htmlFor="external-email">Email</Label><Input id="external-email" type="email" value={draft.email} onChange={(event) => setDraft({ ...draft, email: event.target.value })} maxLength={255} /></div>
                <div className="grid gap-1.5"><Label htmlFor="external-phone">Phone</Label><Input id="external-phone" value={draft.phone} onChange={(event) => setDraft({ ...draft, phone: event.target.value })} maxLength={40} /></div>
              </div>
              <div className="grid gap-1.5"><Label htmlFor="external-organization">Organization or channel</Label><Input id="external-organization" value={draft.organization} onChange={(event) => setDraft({ ...draft, organization: event.target.value })} maxLength={160} /></div>
              <div className="grid gap-1.5"><Label htmlFor="external-notes">Admin notes</Label><Textarea id="external-notes" rows={3} value={draft.notes} onChange={(event) => setDraft({ ...draft, notes: event.target.value })} maxLength={1000} /></div>
              {editingId && (
                <div className="flex items-center justify-between rounded-xl border p-3">
                  <div><Label htmlFor="external-active">Referral code active</Label><p className="text-xs text-muted-foreground">Paused codes cannot be used for new sign-ups.</p></div>
                  <Switch id="external-active" checked={draft.isActive} onCheckedChange={(isActive) => setDraft({ ...draft, isActive })} />
                </div>
              )}
            </div>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => { setDraft(null); setEditingId(null); }} disabled={busy}>Cancel</Button>
            <Button onClick={saveDraft} disabled={busy || !draft?.fullName.trim()}>{busy ? "Saving…" : editingId ? "Save changes" : "Create code"}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function SummaryCard({ label, value, detail }: { label: string; value: number; detail: string }) {
  return (
    <article className="rounded-2xl border bg-card p-5 shadow-soft">
      <p className="text-sm font-medium text-muted-foreground">{label}</p>
      <p className="mt-2 font-display text-3xl font-bold tabular-nums">{value}</p>
      <p className="mt-1 text-xs text-muted-foreground">{detail}</p>
    </article>
  );
}