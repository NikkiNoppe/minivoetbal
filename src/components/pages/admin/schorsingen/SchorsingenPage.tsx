import React, { memo, useMemo, useState } from "react";
import { Navigate } from "react-router-dom";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { AlertCircle, Shield, Trophy, Plus, Loader2, ChevronDown, Settings2 } from "lucide-react";
import { useSuspensionsData } from "@/domains/cards-suspensions";
import { useAuth } from "@/hooks/useAuth";
import { ADMIN_ROUTES } from "@/config/routes";
import { PageHeader, PUBLIC_CARD_CLASS, SectionIcon } from "@/components/layout";
import { SuspensionRulesSettings } from "@/components/pages/admin/settings/components/SuspensionRulesSettings";
import type { Suspension } from "@/domains/cards-suspensions";
import { cn } from "@/lib/utils";
import { 
  PlayerCardsTable, 
  SuspensionsTable, 
  AddSuspensionModal, 
  EditSuspensionModal,
  SuspensionFilters 
} from "./components";

// Admin View Component
const AdminView: React.FC = memo(() => {
  const [showAddModal, setShowAddModal] = useState(false);
  const [editSuspension, setEditSuspension] = useState<Suspension | null>(null);
  const [teamFilter, setTeamFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState('active');
  const [sourceFilter, setSourceFilter] = useState('all');
  const [searchTerm, setSearchTerm] = useState('');
  
  const { 
    suspensions, 
    playerCards, 
    suspensionsLoading,
    playerCardsLoading,
    isRefreshing,
    playerCardsError,
    suspensionsError,
    refetchPlayerCards,
    refetchSuspensions
  } = useSuspensionsData();

  const filteredSuspensions = useMemo(() => {
    if (!suspensions) return [];
    const normalizedSearch = searchTerm.trim().toLowerCase();
    return suspensions.filter(s => {
      const matchesTeam = teamFilter === 'all' || String(s.teamId) === teamFilter;
      const matchesStatus = statusFilter === 'all' || s.status === statusFilter;
      const matchesSource = sourceFilter === 'all' || s.source === sourceFilter;
      const matchesSearch = !normalizedSearch ||
        s.playerName.toLowerCase().includes(normalizedSearch) ||
        s.teamName.toLowerCase().includes(normalizedSearch) ||
        s.reason.toLowerCase().includes(normalizedSearch);

      return matchesTeam && matchesStatus && matchesSource && matchesSearch;
    });
  }, [suspensions, teamFilter, statusFilter, sourceFilter, searchTerm]);

  const activelySuspendedPlayerIds = useMemo(() => {
    return new Set(
      (suspensions ?? [])
        .filter((s) => s.status === "active")
        .map((s) => s.playerId),
    );
  }, [suspensions]);

  const filteredPlayerCards = useMemo(() => {
    if (!playerCards) return [];
    let filtered = playerCards.filter(
      (c) =>
        (c.yellowCards > 0 || c.redCards > 0) &&
        !activelySuspendedPlayerIds.has(c.playerId),
    );
    if (teamFilter !== 'all') {
      filtered = filtered.filter(c => String(c.teamId) === teamFilter);
    }
    const normalizedSearch = searchTerm.trim().toLowerCase();
    if (normalizedSearch) {
      filtered = filtered.filter(c =>
        c.playerName.toLowerCase().includes(normalizedSearch) ||
        c.teamName.toLowerCase().includes(normalizedSearch)
      );
    }
    return filtered;
  }, [playerCards, teamFilter, searchTerm, activelySuspendedPlayerIds]);

  const handleRefresh = () => {
    refetchPlayerCards();
    refetchSuspensions();
  };

  const activeCount = filteredSuspensions.filter((s) => s.status === "active").length;
  const manualCount = filteredSuspensions.filter((s) => s.source === "manual").length;
  const automaticCount = filteredSuspensions.filter((s) => s.source === "automatic").length;

  const addSuspensionButton = (
    <Button
      type="button"
      onClick={() => setShowAddModal(true)}
      aria-label="Handmatige schorsing toevoegen"
      className="min-h-[44px] w-full sm:w-auto"
    >
      <Plus className="h-4 w-4" />
      Schorsing toevoegen
    </Button>
  );

  if (playerCardsError || suspensionsError) {
    return (
      <Alert variant="destructive">
        <AlertCircle className="h-4 w-4" />
        <AlertDescription>
          Er is een fout opgetreden bij het laden van de schorsingen.
          <Button variant="outline" size="sm" onClick={handleRefresh} className="ml-4">
            Opnieuw proberen
          </Button>
        </AlertDescription>
      </Alert>
    );
  }

  return (
    <div className="space-y-4 sm:space-y-6">
      <PageHeader
        title="Kaarten & schorsingen"
        icon={Shield}
        subtitle="Bekijk kaarten, volg schorsingen op en pas ze aan waar nodig."
      />

      <div className="grid gap-3 sm:grid-cols-2">
        <Card className="border-border bg-card shadow-sm">
          <CardContent className="flex items-center gap-3 p-4">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-destructive/10 text-destructive"><Shield className="h-5 w-5" aria-hidden /></span>
            <div>
              <p className="text-sm font-medium text-foreground">Actieve schorsingen</p>
              <p className="text-xs text-muted-foreground">{manualCount} handmatig · {automaticCount} automatisch</p>
            </div>
            <span className="ml-auto text-2xl font-semibold tabular-nums text-foreground">{activeCount}</span>
          </CardContent>
        </Card>
        <Card className="border-border bg-card shadow-sm">
          <CardContent className="flex items-center gap-3 p-4">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary"><Trophy className="h-5 w-5" aria-hidden /></span>
            <div>
              <p className="text-sm font-medium text-foreground">Spelers met kaarten</p>
              <p className="text-xs text-muted-foreground">Zonder actieve schorsing</p>
            </div>
            <span className="ml-auto text-2xl font-semibold tabular-nums text-foreground">{filteredPlayerCards.length}</span>
          </CardContent>
        </Card>
      </div>

      <SuspensionFilters
        selectedTeam={teamFilter}
        onTeamChange={setTeamFilter}
        selectedStatus={statusFilter}
        onStatusChange={setStatusFilter}
        selectedSource={sourceFilter}
        onSourceChange={setSourceFilter}
        searchTerm={searchTerm}
        onSearchChange={setSearchTerm}
        addButton={addSuspensionButton}
      />

      <div className="grid items-start gap-4 xl:grid-cols-2">
      <section role="region" aria-labelledby="suspensions-heading">
        <Card className={cn(PUBLIC_CARD_CLASS, "shadow-sm")}>
          <CardHeader className="flex flex-row items-start justify-between gap-3 space-y-0 p-4 sm:p-5 pb-4">
            <div className="min-w-0 space-y-1.5">
              <CardTitle id="suspensions-heading" className="flex items-center gap-2">
                <SectionIcon icon={AlertCircle} className="text-destructive" />
                Actieve schorsingen
              </CardTitle>
              <CardDescription>
                Handmatig en automatisch · bewerk een schorsing via het potlood.
              </CardDescription>
            </div>
            {isRefreshing ? (
              <span className="flex items-center gap-1 text-xs text-muted-foreground shrink-0" aria-live="polite">
                <Loader2 className="h-3 w-3 animate-spin" aria-hidden />
                Vernieuwen…
              </span>
            ) : null}
          </CardHeader>
          <CardContent className="space-y-3 bg-transparent px-4 pb-4 pt-0 sm:px-5 sm:pb-5">
            {filteredSuspensions.length === 0 && !suspensionsLoading ? (
              <div className="rounded-lg border border-dashed border-border bg-muted/20 px-4 py-8 text-center">
                <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-full bg-primary/10">
                  <Shield className="h-7 w-7 text-primary" aria-hidden />
                </div>
                <h3 className="mb-1 text-base font-semibold text-foreground">Geen schorsingen</h3>
                <p className="text-sm text-muted-foreground">
                  Geen resultaten voor de huidige filters.
                </p>
              </div>
            ) : (
              <SuspensionsTable 
                suspensions={filteredSuspensions}
                showTeam={true}
                showActions={true}
                isLoading={suspensionsLoading}
                onEdit={setEditSuspension}
              />
            )}
          </CardContent>
        </Card>
      </section>

      <section role="region" aria-labelledby="cards-heading">
        <Card className={cn(PUBLIC_CARD_CLASS, "shadow-sm")}>
          <CardHeader className="space-y-1.5 p-4 sm:p-5">
            <CardTitle className="flex items-center gap-2">
              <SectionIcon icon={Trophy} className="text-primary" />
              <span id="cards-heading">Kaarten</span>
              <span className="ml-auto text-sm font-normal tabular-nums text-muted-foreground">{filteredPlayerCards.length} spelers</span>
            </CardTitle>
            <CardDescription>Geen actieve schorsing · klik op een speler voor kaarten en historiek.</CardDescription>
          </CardHeader>
          <CardContent className="px-4 pb-4 pt-0 sm:px-5 sm:pb-5">
            <div className="max-h-[36rem] overflow-y-auto overscroll-contain" tabIndex={0} role="region" aria-label="Spelers met kaarten">
              <PlayerCardsTable
                playerCards={filteredPlayerCards}
                suspensions={suspensions || []}
                showTeam={true}
                isLoading={playerCardsLoading}
                compact
              />
            </div>
          </CardContent>
        </Card>
      </section>
      </div>

      <details className="group rounded-xl border border-border bg-card">
        <summary className="flex min-h-[64px] cursor-pointer list-none items-center gap-3 px-4 py-3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring [&::-webkit-details-marker]:hidden">
          <Settings2 className="h-5 w-5 shrink-0 text-muted-foreground" aria-hidden />
          <div className="min-w-0 flex-1">
            <span className="block text-sm font-semibold text-foreground">Schorsingsregels</span>
            <span className="block text-xs text-muted-foreground">Gele drempels, rechtstreeks rood en seizoensreset. Open om aan te passen.</span>
          </div>
          <ChevronDown className="h-4 w-4 shrink-0 text-muted-foreground transition-transform group-open:rotate-180" aria-hidden />
        </summary>
        <div className="border-t border-border p-3 sm:p-4">
          <SuspensionRulesSettings embedded />
        </div>
      </details>

      <AddSuspensionModal open={showAddModal} onOpenChange={setShowAddModal} />
      <EditSuspensionModal
        open={!!editSuspension}
        onOpenChange={(open) => !open && setEditSuspension(null)}
        suspension={editSuspension}
      />
    </div>
  );
});

AdminView.displayName = 'AdminView';

const SchorsingenPage: React.FC = memo(() => {
  const { user } = useAuth();
  
  const isAdmin = user?.role === 'admin';
  const isTeamManager = user?.role === 'player_manager' && user?.teamId;

  if (isTeamManager) {
    return <Navigate to={`${ADMIN_ROUTES.profile}#schorsingen`} replace />;
  }

  return (
    <div className="space-y-4 sm:space-y-6">
      {isAdmin ? (
        <AdminView />
      ) : (
        <Alert>
          <AlertCircle className="h-4 w-4" />
          <AlertDescription>
            Je hebt geen toegang tot deze pagina. Neem contact op met een beheerder.
          </AlertDescription>
        </Alert>
      )}
    </div>
  );
});

SchorsingenPage.displayName = 'SchorsingenPage';

export default SchorsingenPage;
