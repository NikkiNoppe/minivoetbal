import { supabase } from '@/integrations/supabase/client';
import { getRpcSessionArgs } from '@/lib/authSession';
import { fillOpenPlayoffSlots, type OpenPlayoffPreview } from '@/lib/playoffs/fillOpenPlayoffSlots';
import { fetchMatchesForSession } from '@/services/core/matchesSessionBulk';
import { fetchRegularStandings } from '@/services/standings/standingsService';
import { teamService } from '@/services/core/teamService';
import { playoffService } from './playoffService';

export const openPlayoffService = {
  async previewFillOpenSlots(organizationId: number): Promise<OpenPlayoffPreview> {
    const [rows, standings, teams] = await Promise.all([
      fetchMatchesForSession(), fetchRegularStandings(organizationId), teamService.getAllTeams(),
    ]);
    const current = rows.filter(m => Number(m.organization_id) === organizationId && m.season_label == null);
    const slots = await playoffService.getPlayoffMatches(organizationId);
    const preview = fillOpenPlayoffSlots(standings, slots, teams, playoffService.generatePlayoffRoundRobinMatches);
    const pending = current.filter(m => !m.is_playoff_match && !m.is_cup_match &&
      (m.home_score == null || m.away_score == null || !m.is_submitted)).length;
    if (pending) preview.warnings.unshift(`${pending} reguliere wedstrijden hebben nog geen volledige uitslag. Dit voorbeeld gebruikt de huidige stand, niet de eindstand.`);
    // Include source data, not only resulting assignments: standings or preferences may change without changing the plan.
    preview.fingerprint = JSON.stringify({ organizationId, current, standings, teams });
    return preview;
  },
  async applyFillOpenSlots(preview: OpenPlayoffPreview, organizationId: number) {
    const fresh = await this.previewFillOpenSlots(organizationId);
    if (!preview.fingerprint || fresh.fingerprint !== preview.fingerprint) {
      throw new Error('De stand, voorkeuren of open momenten zijn gewijzigd. Genereer eerst een nieuw voorbeeld.');
    }
    if (JSON.stringify(fresh.matches) !== JSON.stringify(preview.matches)) {
      throw new Error('Het voorbeeld is gewijzigd. Genereer opnieuw.');
    }
    const { data, error } = await supabase.rpc('bulk_manage_matches_for_session', {
      ...getRpcSessionArgs(), p_operation: 'fill_playoff_slots',
      p_payload: preview.matches.map(m => ({ match_id: m.match_id, home_team_id: m.home_team_id,
        away_team_id: m.away_team_id, home_position: m.home_position, away_position: m.away_position,
        match_date: m.match_date, location: m.location, speeldag: m.speeldag, playoff_type: m.playoff_type })) as any,
    });
    if (error) throw error;
    const result = data as {success: boolean; error?: string; updated?: number};
    if (!result.success || result.updated !== preview.matches.length) throw new Error(result.error || 'Niet alle play-offs konden worden ingevuld.');
    return result;
  },
  async resetToOpenSlots() {
    const { data, error } = await supabase.rpc('bulk_manage_matches_for_session', {
      ...getRpcSessionArgs(), p_operation: 'reset_playoff_slots', p_payload: {},
    });
    if (error) throw error;
    const result = data as {success: boolean; error?: string};
    if (!result.success) throw new Error(result.error || 'Terugzetten naar open momenten mislukt.');
  },
};
