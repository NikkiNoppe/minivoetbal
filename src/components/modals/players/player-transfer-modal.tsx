import React, { useMemo, useState } from "react";
import { AppModal } from "@/components/modals/base/app-modal";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { AlertTriangle } from "lucide-react";

export interface PlayerTransferModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  player: {
    player_id: number;
    first_name: string;
    last_name: string;
    team_id: number;
  } | null;
  currentTeamName: string;
  teams: Array<{ team_id: number; team_name: string }>;
  isTransferring?: boolean;
  onConfirm: (newTeamId: number) => Promise<boolean> | boolean;
}

export const PlayerTransferModal: React.FC<PlayerTransferModalProps> = ({
  open,
  onOpenChange,
  player,
  currentTeamName,
  teams,
  isTransferring = false,
  onConfirm,
}) => {
  const [newTeamId, setNewTeamId] = useState<string>("");

  const destinationTeams = useMemo(
    () => teams.filter((t) => t.team_id !== player?.team_id),
    [teams, player?.team_id],
  );

  const playerName = player
    ? `${player.first_name} ${player.last_name}`.trim()
    : "";

  const handleOpenChange = (next: boolean) => {
    if (!next) setNewTeamId("");
    onOpenChange(next);
  };

  const handleConfirm = async () => {
    if (!player || !newTeamId) return;
    const ok = await onConfirm(parseInt(newTeamId, 10));
    if (ok) {
      setNewTeamId("");
      onOpenChange(false);
    }
  };

  return (
    <AppModal
      open={open}
      onOpenChange={handleOpenChange}
      title="Speler overplaatsen"
      size="sm"
      primaryAction={{
        label: isTransferring ? "Bezig…" : "Overplaatsen",
        onClick: () => {
          void handleConfirm();
        },
        disabled: !newTeamId || isTransferring || destinationTeams.length === 0,
        loading: isTransferring,
      }}
      secondaryAction={{
        label: "Annuleren",
        onClick: () => handleOpenChange(false),
        variant: "secondary",
      }}
    >
      <div className="space-y-4">
        <Alert>
          <AlertTriangle className="h-4 w-4" aria-hidden />
          <AlertDescription className="text-sm">
            Mid-seizoen transfers zijn volgens het reglement niet toegelaten.
            Gebruik dit enkel als admin-uitzondering. Wedstrijdgeschiedenis en
            boetes blijven bij de oude context.
          </AlertDescription>
        </Alert>

        <div className="space-y-1 text-sm">
          <p>
            <span className="text-muted-foreground">Speler:</span>{" "}
            <span className="font-medium text-brand-dark">{playerName || "—"}</span>
          </p>
          <p>
            <span className="text-muted-foreground">Huidige ploeg:</span>{" "}
            <span className="font-medium text-brand-dark">
              {currentTeamName || "—"}
            </span>
          </p>
        </div>

        <div className="space-y-2">
          <Label htmlFor="transfer-team">Nieuwe ploeg</Label>
          <Select
            value={newTeamId || undefined}
            onValueChange={setNewTeamId}
            disabled={isTransferring || destinationTeams.length === 0}
          >
            <SelectTrigger
              id="transfer-team"
              className="w-full min-h-[44px]"
              aria-label="Selecteer nieuwe ploeg"
            >
              <SelectValue placeholder="Selecteer ploeg" />
            </SelectTrigger>
            <SelectContent>
              {destinationTeams.map((team) => (
                <SelectItem key={team.team_id} value={String(team.team_id)}>
                  {team.team_name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          {destinationTeams.length === 0 && (
            <p className="text-xs text-muted-foreground">
              Geen andere ploegen beschikbaar in deze organisatie.
            </p>
          )}
        </div>
      </div>
    </AppModal>
  );
};
