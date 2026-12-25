import { beforeEach, describe, expect, it, vi } from 'vitest';
const mocks = vi.hoisted(() => ({rpc:vi.fn(), rows:vi.fn(), ranks:vi.fn(), teams:vi.fn()}));
vi.mock('@/integrations/supabase/client', () => ({supabase:{rpc:mocks.rpc}}));
vi.mock('@/lib/authSession', () => ({getRpcSessionArgs:()=>({p_session_token:'test-session'})}));
vi.mock('@/services/core/matchesSessionBulk', () => ({fetchMatchesForSession:mocks.rows}));
vi.mock('@/services/standings/standingsService', () => ({fetchRegularStandings:mocks.ranks}));
vi.mock('@/services/core/teamService', () => ({teamService:{getAllTeams:mocks.teams}}));
import { openPlayoffService } from './openPlayoffService';
import { playoffService } from './playoffService';
const ranks = Array.from({length:4},(_,i)=>({team_id:i+1,team_name:`Ploeg ${i+1}`,position:i+1,points:4-i}));
const rows = Array.from({length:4},(_,i)=>({match_id:i+1, organization_id:1, season_label:null,
  is_playoff_match:true,playoff_type:i<2?'top':'bottom',home_position:null,away_position:null,
  home_team_id:null,away_team_id:null,is_playoff_finalized:false,home_score:null,away_score:null,
  match_date:`2027-02-${i%2?'08':'01'}T19:00:00+00:00`,location:'Harelbeke - Dageraad',speeldag:`${i<2?'top':'bottom'} ${i%2+1}`}));
beforeEach(()=>{vi.clearAllMocks();mocks.rows.mockResolvedValue(rows);mocks.ranks.mockResolvedValue(ranks);mocks.teams.mockResolvedValue(ranks);});
describe('play-offvoorbeeld en bevestiging',()=>{
  it('genereert uitsluitend lezend en verwerkt alleen actieve organisatie en seizoen',async()=>{
    mocks.rows.mockResolvedValue([...rows,{...rows[0],match_id:100,organization_id:2},{...rows[0],match_id:101,season_label:'2025-2026'}]);
    const p=await openPlayoffService.previewFillOpenSlots(1);
    expect(p.matches.map(m=>m.match_id).sort()).toEqual([1,2,3,4]); expect(mocks.rpc).not.toHaveBeenCalled();
  });
  it('slaat pas na bevestigen alle matches in één RPC op',async()=>{
    const p=await openPlayoffService.previewFillOpenSlots(1); mocks.rpc.mockResolvedValue({data:{success:true,updated:4},error:null});
    await openPlayoffService.applyFillOpenSlots(p,1);
    expect(mocks.rpc).toHaveBeenCalledTimes(1); expect(mocks.rpc.mock.calls[0][1].p_operation).toBe('fill_playoff_slots');
    expect(mocks.rpc.mock.calls[0][1].p_payload).toHaveLength(4);
  });
  it('weigert een verouderde stand voordat geschreven wordt',async()=>{
    const p=await openPlayoffService.previewFillOpenSlots(1); mocks.ranks.mockResolvedValue(ranks.map(t=>({...t,points:t.points+1})));
    await expect(openPlayoffService.applyFillOpenSlots(p,1)).rejects.toThrow('gewijzigd'); expect(mocks.rpc).not.toHaveBeenCalled();
  });
  it('weigert een gewijzigde voorkeur of gewijzigde voorbeeldtoewijzing',async()=>{
    const p=await openPlayoffService.previewFillOpenSlots(1); mocks.teams.mockResolvedValue(ranks.map(t=>({...t,preferred_play_moments:{days:['Maandag']}})));
    await expect(openPlayoffService.applyFillOpenSlots(p,1)).rejects.toThrow('gewijzigd');
    mocks.teams.mockResolvedValue(ranks); p.matches[0].home_team_id=999;
    await expect(openPlayoffService.applyFillOpenSlots(p,1)).rejects.toThrow('voorbeeld is gewijzigd'); expect(mocks.rpc).not.toHaveBeenCalled();
  });
  it('meldt een mislukte of onvolledige write nooit als succes',async()=>{
    const p=await openPlayoffService.previewFillOpenSlots(1); mocks.rpc.mockResolvedValue({data:{success:false,error:'Geen toegang'},error:null});
    await expect(openPlayoffService.applyFillOpenSlots(p,1)).rejects.toThrow('Geen toegang');
    mocks.rpc.mockResolvedValue({data:{success:true,updated:3},error:null});
    await expect(openPlayoffService.applyFillOpenSlots(p,1)).rejects.toThrow('Niet alle');
  });
  it('toont de weigering om gespeelde play-offs terug te zetten',async()=>{
    mocks.rpc.mockResolvedValue({data:{success:false,error:'Er zijn al play-offuitslagen ingevuld.'},error:null});
    await expect(openPlayoffService.resetToOpenSlots()).rejects.toThrow('uitslagen');
    expect(mocks.rpc.mock.calls[0][1].p_operation).toBe('reset_playoff_slots');
  });
  it('waarschuwt voor onvolledige reguliere wedstrijden maar negeert historische en andere organisaties',async()=>{
    mocks.rows.mockResolvedValue([...rows,{organization_id:1,is_playoff_match:false,is_cup_match:false,home_score:null,away_score:null},
      {organization_id:2,is_playoff_match:false},{organization_id:1,season_label:'2025-2026',is_playoff_match:false}]);
    const p=await openPlayoffService.previewFillOpenSlots(1); expect(p.warnings[0]).toContain('1 reguliere');
  });
});

describe('bestaande conceptplay-offs', () => {
  it('finaliseert positieconcepten in één actie en sluit andere organisaties en archief uit', async () => {
    const concepts = rows.map((m,i)=>({...m,home_position:i<2?1:3,away_position:i<2?2:4}));
    mocks.rows.mockResolvedValue([...concepts,{...concepts[0],match_id:100,organization_id:2},{...concepts[0],match_id:101,season_label:'2025-2026'}]);
    mocks.rpc.mockResolvedValue({data:{success:true,updated:4},error:null});
    const result=await playoffService.finalizePlayoffs(new Map(ranks.map(t=>[t.position,t.team_id])),1);
    expect(result.success).toBe(true); expect(mocks.rpc).toHaveBeenCalledTimes(1);
    expect(mocks.rpc.mock.calls[0][1].p_operation).toBe('finalize_playoff_concepts');
    expect(mocks.rpc.mock.calls[0][1].p_payload.map(m=>m.match_id)).toEqual([1,2,3,4]);
  });
  it('weigert ontbrekende positiemapping voordat geschreven wordt', async () => {
    mocks.rows.mockResolvedValue([{...rows[0],home_position:1,away_position:2}]);
    const result=await playoffService.finalizePlayoffs(new Map([[1,1]]),1);
    expect(result.success).toBe(false); expect(mocks.rpc).not.toHaveBeenCalled();
  });
  it('geeft geen vals succes bij mislukte finalisatie of terugzetten', async () => {
    mocks.rows.mockResolvedValue([{...rows[0],home_position:1,away_position:2}]);
    mocks.rpc.mockResolvedValue({data:{success:false,error:'Niet opgeslagen'},error:null});
    expect((await playoffService.finalizePlayoffs(new Map([[1,1],[2,2]]),1)).success).toBe(false);
    mocks.rows.mockResolvedValue([{...rows[0],is_playoff_finalized:true}]);
    expect((await playoffService.unfinalizePlayoffs(1)).success).toBe(false);
    expect(mocks.rpc.mock.calls[1][1].p_operation).toBe('unfinalize_playoff_concepts');
  });
});
