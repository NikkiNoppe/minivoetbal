import { useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { getRpcSessionArgs } from "@/lib/authSession";
import { useToast } from "@/hooks/use-toast";

export const useTransferPlayer = (refreshPlayers: () => Promise<void>) => {
  const [isTransferring, setIsTransferring] = useState(false);
  const { toast } = useToast();

  const transferPlayer = async (playerId: number, newTeamId: number) => {
    if (isTransferring) return false;
    setIsTransferring(true);

    try {
      const { data, error } = await supabase.rpc("transfer_player_for_session", {
        ...getRpcSessionArgs(),
        p_player_id: playerId,
        p_new_team_id: newTeamId,
      });

      if (error) {
        toast({
          title: "Overplaatsen mislukt",
          description: error.message,
          variant: "destructive",
        });
        return false;
      }

      const result = Array.isArray(data) ? data[0] : data;
      if (!result?.success) {
        toast({
          title: "Overplaatsen mislukt",
          description: result?.message || "Kon speler niet overplaatsen",
          variant: "destructive",
        });
        return false;
      }

      await refreshPlayers();
      toast({
        title: "Speler overgeplaatst",
        description: result.message || "Speler staat nu bij de nieuwe ploeg",
      });
      return true;
    } catch (error) {
      toast({
        title: "Fout bij overplaatsen",
        description: error instanceof Error ? error.message : "Onbekende fout",
        variant: "destructive",
      });
      return false;
    } finally {
      setIsTransferring(false);
    }
  };

  return { transferPlayer, isTransferring };
};
