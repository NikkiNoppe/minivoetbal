import React from "react";
import { Card, CardContent } from "@/components/ui/card";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Input } from "@/components/ui/input";
import { useTeams } from "@/hooks/useTeams";
import { cn } from "@/lib/utils";
import { PUBLIC_CARD_CLASS } from "@/components/layout";

interface SuspensionFiltersProps {
  selectedTeam: string;
  onTeamChange: (teamId: string) => void;
  selectedStatus: string;
  onStatusChange: (status: string) => void;
  selectedSource: string;
  onSourceChange: (source: string) => void;
  searchTerm: string;
  onSearchChange: (searchTerm: string) => void;
  addButton?: React.ReactNode;
}

export const SuspensionFilters: React.FC<SuspensionFiltersProps> = ({
  selectedTeam,
  onTeamChange,
  selectedStatus,
  onStatusChange,
  selectedSource,
  onSourceChange,
  searchTerm,
  onSearchChange,
  addButton,
}) => {
  const { data: teams } = useTeams();

  return (
    <Card className={cn(PUBLIC_CARD_CLASS, "shadow-sm")}>
      <CardContent className="p-4">
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)_minmax(0,1fr)_minmax(0,1fr)]">
          <div className="space-y-1.5 col-span-2 lg:col-span-1">
            <label htmlFor="suspension-search" className="text-xs font-medium text-muted-foreground">Speler zoeken</label>
            <Input
              id="suspension-search"
              placeholder="Speler, team of reden..."
              value={searchTerm}
              onChange={(event) => onSearchChange(event.target.value)}
              className="min-h-[44px]"
            />
          </div>
          <div className="space-y-1.5">
            <label htmlFor="suspension-team" className="text-xs font-medium text-muted-foreground">Team</label>
            <Select value={selectedTeam} onValueChange={onTeamChange}>
              <SelectTrigger id="suspension-team" className="w-full min-h-[44px]">
                <SelectValue placeholder="Alle teams" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Alle teams</SelectItem>
                {teams?.map((team) => (
                  <SelectItem key={team.team_id} value={team.team_id.toString()}>{team.team_name}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5">
            <label htmlFor="suspension-status" className="text-xs font-medium text-muted-foreground">Status schorsing</label>
            <Select value={selectedStatus} onValueChange={onStatusChange}>
              <SelectTrigger id="suspension-status" className="w-full min-h-[44px]">
                <SelectValue placeholder="Status" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Alle statussen</SelectItem>
                <SelectItem value="active">Actief</SelectItem>
                <SelectItem value="completed">Afgelopen</SelectItem>
                <SelectItem value="pending">Wachtend</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5">
            <label htmlFor="suspension-source" className="text-xs font-medium text-muted-foreground">Type schorsing</label>
            <Select value={selectedSource} onValueChange={onSourceChange}>
              <SelectTrigger id="suspension-source" className="w-full min-h-[44px]">
                <SelectValue placeholder="Type" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Alle types</SelectItem>
                <SelectItem value="automatic">Automatisch</SelectItem>
                <SelectItem value="manual">Handmatig</SelectItem>
              </SelectContent>
            </Select>
          </div>
        </div>
        <div className="mt-3 flex flex-col gap-3 border-t border-border pt-3 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-xs text-muted-foreground">Zoeken en team gelden voor beide lijsten. Status en type alleen voor schorsingen.</p>
          {addButton && <div className="shrink-0">{addButton}</div>}
        </div>
      </CardContent>
    </Card>
  );
};
