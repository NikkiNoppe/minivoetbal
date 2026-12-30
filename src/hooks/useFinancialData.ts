import { useCallback, useEffect, useMemo, useRef } from "react";
import { keepPreviousData, useQuery, useQueryClient } from "@tanstack/react-query";
import { fetchTeamsForSession } from "@/services/core/teamsSessionFetch";
import { useMatchCostSync } from "@/hooks/useMatchCostSync";
import { useOrgQueryScope } from "@/hooks/useOrganization";
import { withOrgQueryKey } from "@/lib/orgQueryKey";
import {
  computeTeamFinances,
  type TeamFinancesSummary,
} from "@/services/financial/teamCostCategories";
import {
  fetchAllTeamTransactionsOverview,
  type FinancialTeamTransaction,
} from "@/services/financial/financialTransactionsFetch";
import {
  fetchTeamCostsRevision,
  teamCostsRevisionFingerprint,
} from "@/services/financial/financialRevisionFetch";
import { invalidateFinancialTransactionQueries } from "@/services/financial";

import { useMinLoadingGate } from "@/hooks/useMinLoadingGate";

export const FINANCIAL_REVISION_KEY = "financial-team-costs-revision";

export type { FinancialTeamTransaction };

interface Team {
  team_id: number;
  team_name: string;
}

export type TeamFinances = TeamFinancesSummary;

export interface FinancialStatistics {
  totalTeams: number;
  totalBalance: number;
  averageBalance: number;
  positiveTeams: number;
  negativeTeams: number;
  totalRevenue: number;
  totalExpenses: number;
}

export const useFinancialData = (options?: { enableSync?: boolean }) => {
  const enableSync = options?.enableSync ?? true;
  const queryClient = useQueryClient();
  const { organizationId } = useOrgQueryScope();
  const { syncStatus, forceResync, runBackgroundSync, invalidateFinancialQueries } = useMatchCostSync(
    enableSync,
    undefined,
    { autoRun: false },
  );

  const teamsQuery = useQuery({
    queryKey: withOrgQueryKey(["teams-financial"], organizationId),
    queryFn: async (): Promise<Team[]> => {
      const teams = await fetchTeamsForSession();
      return teams.map((t) => ({ team_id: t.team_id, team_name: t.team_name })) as Team[];
    },
    staleTime: 0,
    gcTime: 10 * 60 * 1000,
    retry: 2,
    retryDelay: (attemptIndex) => Math.min(1000 * 2 ** attemptIndex, 5000),
    refetchOnMount: "always",
    refetchOnWindowFocus: false,
    refetchOnReconnect: true,
    placeholderData: keepPreviousData,
    networkMode: "online",
  });

  const transactionsQuery = useQuery({
    queryKey: withOrgQueryKey(["all-team-transactions"], organizationId),
    queryFn: fetchAllTeamTransactionsOverview,
    staleTime: 0,
    gcTime: 10 * 60 * 1000,
    retry: 2,
    retryDelay: (attemptIndex) => Math.min(1000 * 2 ** attemptIndex, 5000),
    refetchOnMount: "always",
    refetchOnWindowFocus: false,
    refetchOnReconnect: true,
    networkMode: "online",
  });

  const revisionQuery = useQuery({
    queryKey: withOrgQueryKey(["team-costs-revision"], organizationId),
    queryFn: fetchTeamCostsRevision,
    staleTime: 0,
    gcTime: 5 * 60 * 1000,
    retry: 1,
    refetchOnMount: "always",
    refetchOnWindowFocus: false,
    refetchOnReconnect: true,
    enabled: enableSync,
    networkMode: "online",
  });

  const hasTeams = teamsQuery.data !== undefined;
  const hasTransactions = transactionsQuery.data !== undefined;

  const waitingForTeams = !hasTeams && teamsQuery.isFetching;
  const waitingForTransactions = hasTeams && !hasTransactions && transactionsQuery.isFetching;

  const teamsLoadingGate = useMinLoadingGate(waitingForTeams);
  const transactionsLoadingGate = useMinLoadingGate(waitingForTransactions);

  const refetchRevision = revisionQuery.refetch;

  const refreshInstantly = useCallback(async () => {
    await invalidateFinancialTransactionQueries(queryClient);
    await Promise.all([
      teamsQuery.refetch(),
      transactionsQuery.refetch(),
      enableSync ? refetchRevision() : Promise.resolve(),
    ]);
  }, [queryClient, teamsQuery, transactionsQuery, enableSync, refetchRevision]);

  useEffect(() => {
    const revision = revisionQuery.data;
    if (!enableSync || !revision || !transactionsQuery.isFetched) return;

    const fingerprint = teamCostsRevisionFingerprint(revision);
    const stored = localStorage.getItem(FINANCIAL_REVISION_KEY);

    if (stored !== null && stored !== fingerprint) {
      void refreshInstantly();
    }
    localStorage.setItem(FINANCIAL_REVISION_KEY, fingerprint);
  }, [enableSync, revisionQuery.data, transactionsQuery.isFetched, refreshInstantly]);

  const runDailySync = useCallback(async () => {
    const result = await forceResync();
    if (result === "synced") {
      await refreshInstantly();
    }
    return result;
  }, [forceResync, refreshInstantly]);

  useEffect(() => {
    if (!enableSync || syncStatus !== "synced") return;
    void refreshInstantly();
  }, [enableSync, syncStatus, refreshInstantly]);

  useEffect(() => {
    if (!enableSync || !transactionsQuery.isFetched || !hasTransactions) return;
    const timeoutId = window.setTimeout(() => {
      void runBackgroundSync(false);
    }, 0);
    return () => window.clearTimeout(timeoutId);
  }, [enableSync, transactionsQuery.isFetched, hasTransactions, runBackgroundSync]);

  const teamFinancesById = useMemo(() => {
    const map = new Map<number, TeamFinancesSummary>();
    const teams = teamsQuery.data;
    const transactions = transactionsQuery.data;
    if (!teams || !transactions) return map;

    for (const team of teams) {
      map.set(team.team_id, computeTeamFinances(team.team_id, transactions));
    }
    return map;
  }, [teamsQuery.data, transactionsQuery.data]);

  const calculateTeamFinances = useCallback(
    (teamId: number): TeamFinancesSummary | null => {
      if (!hasTransactions) return null;
      return (
        teamFinancesById.get(teamId) ?? {
          startCapital: 0,
          fieldCosts: 0,
          refereeCosts: 0,
          adminCosts: 0,
          fines: 0,
          adjustments: 0,
          currentBalance: 0,
        }
      );
    },
    [hasTransactions, teamFinancesById],
  );

  const teamsWithFinances = useMemo(() => {
    const teams = teamsQuery.data;
    if (!teams) return undefined;
    return teams.map((team) => ({
      ...team,
      finances: calculateTeamFinances(team.team_id),
    }));
  }, [teamsQuery.data, calculateTeamFinances]);

  const financialStatistics = useMemo((): FinancialStatistics | null => {
    const teams = teamsQuery.data;
    const transactions = transactionsQuery.data;
    if (!teams || !transactions) return null;

    const balances = teams.map(
      (team) => calculateTeamFinances(team.team_id)?.currentBalance ?? 0,
    );
    const totalBalance = balances.reduce((sum, value) => sum + value, 0);

    const totalRevenue = transactions
      .filter((t) => t.cost_settings?.category === "deposit")
      .reduce((sum, t) => sum + Number(t.amount), 0);

    const totalExpenses = transactions
      .filter((t) => ["match_cost", "penalty"].includes(t.cost_settings?.category || ""))
      .reduce((sum, t) => sum + Math.abs(Number(t.amount)), 0);

    return {
      totalTeams: teams.length,
      totalBalance,
      averageBalance: teams.length > 0 ? totalBalance / teams.length : 0,
      positiveTeams: balances.filter((value) => value > 0).length,
      negativeTeams: balances.filter((value) => value < 0).length,
      totalRevenue,
      totalExpenses,
    };
  }, [teamsQuery.data, transactionsQuery.data, calculateTeamFinances]);

  const formatCurrency = (amount: number): string =>
    new Intl.NumberFormat("nl-NL", {
      style: "currency",
      currency: "EUR",
    }).format(amount);

  const isListLoading =
    !teamsLoadingGate.timedOut &&
    !hasTeams &&
    (waitingForTeams || !teamsLoadingGate.minReady);

  const isTransactionsFetchLoading =
    !transactionsLoadingGate.timedOut &&
    hasTeams &&
    !hasTransactions &&
    (waitingForTransactions || !transactionsLoadingGate.minReady);

  const isAmountsLoading = isTransactionsFetchLoading;

  const isRefreshing =
    hasTransactions &&
    transactionsQuery.isFetching &&
    !transactionsQuery.isLoading &&
    !isAmountsLoading;

  const teamsError = teamsLoadingGate.timedOut
    ? { message: "Het laden van teams duurt te lang (>5 seconden)." }
    : teamsQuery.error;

  const transactionsError = transactionsLoadingGate.timedOut
    ? { message: "Het laden van financiële gegevens duurt te lang (>5 seconden)." }
    : transactionsQuery.error;

  const showTeamsEmpty =
    hasTeams &&
    teamsQuery.isFetched &&
    !teamsQuery.isPlaceholderData &&
    (teamsQuery.data?.length ?? 0) === 0;

  const showTransactionsError =
    !!transactionsError && !hasTransactions && hasTeams && !isAmountsLoading;

  const hasBlockingError = !!teamsError && !hasTeams;

  return {
    teams: teamsQuery.data,
    transactions: transactionsQuery.data,
    teamsWithFinances,
    financialStatistics,
    calculateTeamFinances,
    formatCurrency,
    syncStatus,
    forceResync,
    runDailySync,
    invalidateFinancialQueries,
    refreshInstantly,
    isListLoading,
    isAmountsLoading,
    isRefreshing,
    showTeamsEmpty,
    showTransactionsError,
    teamsLoading: teamsQuery.isLoading,
    transactionsLoading: transactionsQuery.isLoading,
    isLoading: isListLoading,
    teamsError,
    transactionsError,
    hasBlockingError,
    hasError: hasBlockingError,
    refetchTransactions: transactionsQuery.refetch,
    refetchAll: () => Promise.all([teamsQuery.refetch(), transactionsQuery.refetch()]),
  };
};
