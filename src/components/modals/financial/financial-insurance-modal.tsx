import React, { useEffect, useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Loader2, ShieldCheck, AlertCircle } from "lucide-react";
import { format } from "date-fns";
import { AppModal } from "@/components/modals/base/app-modal";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { supabase } from "@/integrations/supabase/client";
import { getRpcSessionArgs } from "@/lib/authSession";
import { withOrgQueryKey } from "@/lib/orgQueryKey";
import { useOrgQueryScope } from "@/hooks/useOrganization";
import { useToast } from "@/hooks/use-toast";
import { cn } from "@/lib/utils";
import { costSettingsService, invalidateFinancialTransactionQueries } from "@/services/financial";
import type { CostSetting } from "@/services/financial/costSettingsService";
import type { FinancialTeamTransaction } from "@/services/financial/financialTransactionsFetch";
import type { PlayerListLockSettingValue } from "@/lib/playerListLockUtils";
import {
  bookedInsuranceCount,
  insuranceBatchDescription,
  suggestInsuranceCounts,
  summarizeInsuranceBatch,
  winterInsuranceBookingStatus,
  winterInsuranceBookingMessage,
  type InsuranceBatchMode,
  type InsuranceRosterEvent,
  type InsuranceSuggestion,
} from "@/lib/insurance/suggestInsuranceCounts";

interface Team {
  team_id: number;
  team_name: string;
}

interface FinancialInsuranceModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  teams: Team[];
  transactions: FinancialTeamTransaction[] | undefined;
  insuranceCost: CostSetting;
}

type Mode = InsuranceBatchMode;

interface RosterPayload {
  error?: string;
  currentPlayerIds?: number[];
  events?: InsuranceRosterEvent[];
  lock?: PlayerListLockSettingValue | null;
}

const euro = (value: number) =>
  new Intl.NumberFormat("nl-BE", { style: "currency", currency: "EUR" }).format(value);

async function fetchRoster(teamId: number): Promise<RosterPayload | null> {
  const { data, error } = await supabase.rpc("get_team_insurance_roster_for_session", {
    ...getRpcSessionArgs(),
    p_team_id: teamId,
  });
  if (error) throw error;
  const payload = data as RosterPayload | null;
  if (!payload || payload.error) return null;
  return payload;
}

async function fetchAllRosters(teamIds: number[]): Promise<Record<number, RosterPayload | null>> {
  const result: Record<number, RosterPayload | null> = {};
  const queue = [...teamIds];
  const worker = async () => {
    while (queue.length) {
      const id = queue.shift()!;
      result[id] = await fetchRoster(id);
    }
  };
  await Promise.all(Array.from({ length: Math.min(5, teamIds.length) }, worker));
  return result;
}

export const FinancialInsuranceModal: React.FC<FinancialInsuranceModalProps> = ({
  open,
  onOpenChange,
  teams,
  transactions,
  insuranceCost,
}) => {
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const { organizationId, orgQueryEnabled } = useOrgQueryScope();
  const price = Number(insuranceCost.amount) || 0;
  const teamIds = useMemo(() => teams.map((t) => t.team_id), [teams]);

  const [mode, setMode] = useState<Mode | null>(null);
  const [counts, setCounts] = useState<Record<number, string>>({});
  const [bookingDate, setBookingDate] = useState(() => format(new Date(), "yyyy-MM-dd"));
  const [confirming, setConfirming] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [failedTeams, setFailedTeams] = useState<string[]>([]);

  const rostersQuery = useQuery({
    queryKey: withOrgQueryKey(["insurance-rosters", teamIds.join(",")], organizationId),
    queryFn: () => fetchAllRosters(teamIds),
    enabled: open && orgQueryEnabled && teamIds.length > 0,
    staleTime: 0,
  });

  const booked = useMemo(() => {
    const map = new Map<number, { count: number; amount: number }>();
    for (const id of teamIds) map.set(id, bookedInsuranceCount(transactions ?? [], id, price));
    return map;
  }, [teamIds, transactions, price]);

  const suggestions = useMemo(() => {
    const map = new Map<number, InsuranceSuggestion>();
    const rosters = rostersQuery.data;
    if (!rosters) return map;
    for (const id of teamIds) {
      const roster = rosters[id];
      if (!roster) continue;
      map.set(
        id,
        suggestInsuranceCounts({
          teamId: id,
          currentPlayerIds: roster.currentPlayerIds ?? [],
          events: roster.events ?? [],
          lockSetting: roster.lock,
          hasInsuranceBooking: (booked.get(id)?.count ?? 0) > 0,
        }),
      );
    }
    return map;
  }, [rostersQuery.data, teamIds, booked]);

  const anyBooked = useMemo(() => [...booked.values()].some((b) => b.count > 0), [booked]);
  const firstLockUntil = useMemo(
    () => [...suggestions.values()].find((s) => s.firstLockUntil)?.firstLockUntil ?? null,
    [suggestions],
  );

  const getWinterStatus = () => {
    const statuses = teamIds.map((id) => winterInsuranceBookingStatus(rostersQuery.data?.[id]?.lock));
    return {
      canBook: statuses.length > 0 && statuses.every((s) => s.canBook),
      closesOn: statuses.map((s) => s.closesOn).filter(Boolean).sort().at(-1) ?? null,
    };
  };
  const winterStatus = getWinterStatus();
  const winterBlocked = mode === "winter" && !winterStatus.canBook;

  const fillFromMode = (next: Mode) => {
    const filled: Record<number, string> = {};
    for (const id of teamIds) {
      const s = suggestions.get(id);
      filled[id] = s ? String(next === "start" ? s.seasonStart : s.newSinceLock) : "0";
    }
    setMode(next);
    setCounts(filled);
    setConfirming(false);
  };

  // Bij openen: standaard "start seizoen", of "nieuw na winterstop" als er al geboekt werd.
  useEffect(() => {
    if (!open) {
      setMode(null);
      setCounts({});
      setConfirming(false);
      setFailedTeams([]);
      return;
    }
    if (mode === null && suggestions.size > 0) fillFromMode(anyBooked ? "winter" : "start");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, suggestions, anyBooked]);

  const parsed = (id: number) => {
    const raw = (counts[id] ?? "").trim();
    return /^\d+$/.test(raw) ? parseInt(raw, 10) : 0;
  };

  const summary = summarizeInsuranceBatch(
    teamIds.map((id) => ({ teamId: id, playerCount: parsed(id) })),
    price,
  );

  const handleBook = async () => {
    if (loading || summary.teamCount === 0 || (mode === "winter" && !getWinterStatus().canBook)) return;
    if (!confirming) {
      setConfirming(true);
      return;
    }
    setSubmitting(true);
    const failed: string[] = [];
    const teamName = (id: number) => teams.find((t) => t.team_id === id)?.team_name ?? `Ploeg ${id}`;
    const succeeded = new Set<number>();
    for (const row of summary.toBook) {
      const result = await costSettingsService.addTransaction({
        team_id: row.teamId,
        transaction_type: insuranceCost.category as "penalty" | "match_cost" | "adjustment",
        amount: row.amount,
        description: insuranceBatchDescription(mode ?? (anyBooked ? "winter" : "start"), row.playerCount),
        cost_setting_id: insuranceCost.id,
        penalty_type_id: null,
        match_id: null,
        transaction_date: bookingDate,
      });
      if (result.success) succeeded.add(row.teamId);
      else failed.push(teamName(row.teamId));
    }
    await invalidateFinancialTransactionQueries(queryClient);
    setSubmitting(false);
    setConfirming(false);

    if (failed.length === 0) {
      toast({
        title: "Sportverzekering geboekt",
        description: `${summary.teamCount} ploegen, ${summary.playerCount} spelers, ${euro(summary.total)}.`,
      });
      onOpenChange(false);
    } else {
      // Geslaagde ploegen op 0 zetten zodat een nieuwe poging niet dubbel boekt.
      setCounts((prev) => {
        const next = { ...prev };
        succeeded.forEach((id) => (next[id] = "0"));
        return next;
      });
      setFailedTeams(failed);
      toast({
        title: "Niet alles geboekt",
        description: `Mislukt voor: ${failed.join(", ")}`,
        variant: "destructive",
      });
    }
  };

  const loading = rostersQuery.isLoading || (open && !rostersQuery.data && rostersQuery.isFetching);

  return (
    <AppModal
      open={open}
      onOpenChange={(next) => !submitting && onOpenChange(next)}
      title="Sportverzekering"
      subtitle={`${euro(price)} per speler · voorstel per ploeg, vrij aan te passen`}
      size="lg"
      primaryAction={{
        label: confirming
          ? `Bevestig: ${summary.teamCount} ploegen · ${euro(summary.total)}`
          : `Boeken (${summary.teamCount} ploegen)`,
        onClick: handleBook,
        disabled: submitting || loading || summary.teamCount === 0 || winterBlocked,
        loading: submitting,
      }}
      secondaryAction={{
        label: confirming ? "Terug" : "Annuleren",
        onClick: () => (confirming ? setConfirming(false) : onOpenChange(false)),
        variant: "secondary",
        disabled: submitting,
      }}
    >
      <div className="space-y-4">
        <div className="grid grid-cols-2 gap-2" role="group" aria-label="Voorstel">
          {(
            [
              { key: "start", label: "Start seizoen", hint: firstLockUntil ? `lijst tot ${firstLockUntil.split("-").reverse().join("/")}` : "huidige lijst" },
              { key: "winter", label: "Nieuw na winterstop", hint: winterStatus.canBook ? "lijst gesloten" : "nog niet boekbaar" },
            ] as const
          ).map((option) => (
            <button
              key={option.key}
              type="button"
              aria-pressed={mode === option.key}
              disabled={loading || submitting}
              onClick={() => fillFromMode(option.key)}
              className={cn(
                "rounded-md border px-3 py-2 text-left transition-colors min-h-[44px]",
                mode === option.key
                  ? "border-primary bg-primary/10 text-foreground"
                  : "border-border bg-card text-muted-foreground hover:bg-muted",
              )}
            >
              <span className="block text-sm font-semibold">{option.label}</span>
              <span className="block text-xs opacity-80">{option.hint}</span>
            </button>
          ))}
        </div>

        {mode === "winter" && !loading && (
          <p role="status" className="rounded-md bg-muted/50 px-3 py-2 text-sm text-muted-foreground">
            {winterInsuranceBookingMessage(winterStatus)}
          </p>
        )}

        <div className="flex flex-wrap items-end gap-3">
          <div>
            <Label htmlFor="insurance-booking-date" className="text-sm font-medium mb-1.5 block">
              Boekingsdatum
            </Label>
            <Input
              id="insurance-booking-date"
              type="date"
              value={bookingDate}
              onChange={(e) => setBookingDate(e.target.value || format(new Date(), "yyyy-MM-dd"))}
              className="!w-44"
            />
          </div>
          <button
            type="button"
            className="btn btn--outline min-h-[44px] text-sm"
            disabled={loading || submitting}
            onClick={() => {
              setCounts(Object.fromEntries(teamIds.map((id) => [id, "0"])));
              setConfirming(false);
            }}
          >
            Alles op 0
          </button>
        </div>

        {rostersQuery.isError && (
          <Alert variant="destructive">
            <AlertCircle className="h-4 w-4" />
            <AlertDescription>Spelerslijsten konden niet geladen worden. Winterboekingen blijven geblokkeerd tot de sluiting gecontroleerd is.</AlertDescription>
          </Alert>
        )}
        {failedTeams.length > 0 && (
          <Alert variant="destructive">
            <AlertCircle className="h-4 w-4" />
            <AlertDescription>
              Niet geboekt: {failedTeams.join(", ")}. De geslaagde ploegen staan nu op 0; probeer opnieuw.
            </AlertDescription>
          </Alert>
        )}

        {loading ? (
          <div role="status" className="flex items-center justify-center gap-2 py-10 text-sm text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
            Spelerslijsten laden…
          </div>
        ) : (
          <ul className="divide-y divide-border rounded-md border border-border bg-card">
            {teams.map((team) => {
              const s = suggestions.get(team.team_id);
              const b = booked.get(team.team_id);
              const count = parsed(team.team_id);
              const inputId = `insurance-count-${team.team_id}`;
              return (
                <li key={team.team_id} className="flex items-center gap-3 px-3 py-2.5" data-testid="insurance-row">
                  <div className="min-w-0 flex-1">
                    <label htmlFor={inputId} className="block text-sm font-semibold text-foreground">
                      {team.team_name}
                    </label>
                    <p className="text-xs text-muted-foreground">
                      {s ? `Start ${s.seasonStart} · nieuw ${s.newSinceLock}` : "Geen voorstel"}
                      {b && b.count > 0 ? ` · al geboekt ${b.count} (${euro(b.amount)})` : ""}
                    </p>
                  </div>
                  <Input
                    id={inputId}
                    type="number"
                    inputMode="numeric"
                    min="0"
                    step="1"
                    value={counts[team.team_id] ?? ""}
                    placeholder="0"
                    disabled={submitting}
                    onChange={(e) => {
                      setCounts((prev) => ({ ...prev, [team.team_id]: e.target.value }));
                      setConfirming(false);
                    }}
                    className="!w-16 !min-w-0 shrink-0 text-right tabular-nums"
                  />
                  <span className="w-[4.5rem] shrink-0 text-right text-sm font-semibold tabular-nums">
                    {count > 0 ? euro(count * price) : "—"}
                  </span>
                </li>
              );
            })}
          </ul>
        )}

        <div
          className="flex items-center justify-between rounded-md bg-muted/50 px-3 py-2 text-sm"
          data-testid="insurance-batch-total"
        >
          <span className="flex items-center gap-2 text-muted-foreground">
            <ShieldCheck className="h-4 w-4" aria-hidden />
            {summary.teamCount} ploegen · {summary.playerCount} spelers
          </span>
          <span className="font-bold tabular-nums">{euro(summary.total)}</span>
        </div>
        {confirming && (
          <p className="text-xs text-muted-foreground">
            Klik nogmaals om te boeken. Ploegen op 0 worden overgeslagen.
          </p>
        )}
      </div>
    </AppModal>
  );
};
