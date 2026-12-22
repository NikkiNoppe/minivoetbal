import { describe, it, expect } from 'vitest';
import { fillOpenPlayoffSlots, type RankedPlayoffTeam } from './fillOpenPlayoffSlots';
import { playoffService, type PlayoffMatch } from '@/services/match/playoffService';
import type { Team } from '@/services/core/teamService';

const standings: RankedPlayoffTeam[] = Array.from({length:17}, (_,i) => ({team_id:i+1, team_name:`Ploeg ${i+1}`,position:i+1,points:50-i}));
function slots(): PlayoffMatch[] {
  let id = 0;
  return (['top','bottom'] as const).flatMap(type => Array.from({length:type === 'top' ? 18 : 14}, (_,d) => {
    const date = new Date(Date.UTC(2027,0,25+d*7+(d%2)));
    return Array.from({length:4},(_,i) => ({match_id:++id,home_team_id:null,away_team_id:null,home_position:null,away_position:null,
      playoff_type:type,is_playoff_finalized:false,match_date:new Date(date.getTime()+ (18+i)*3600000).toISOString(),
      location:i%2 ? 'Bavikhove - Vlasschaard' : 'Harelbeke - Dageraad', speeldag:`${type} ${d+1}`,home_score:null,away_score:null}));
  }).flat());
}
function preview(teams:Team[] = [], data = slots()) { return fillOpenPlayoffSlots(standings,data,teams,playoffService.generatePlayoffRoundRobinMatches); }

describe('open play-offmomenten invullen', () => {
  it('verdeelt 17 ploegen in PO1 met 9 en PO2 met 8 en behoudt alle 128 slots', () => {
    const p = preview(); expect(p.groups.map(g => g.teams.length)).toEqual([9,8]); expect(p.matches).toHaveLength(128);
    const original = slots();
    for (const m of p.matches) {
      const slot = original.find(s => s.match_id === m.match_id)!;
      expect(m).toMatchObject({match_date: slot.match_date, location: slot.location, speeldag: slot.speeldag});
    }
  });
  it('laat elke paring exact tweemaal spelen met omgekeerd thuis/uit', () => {
    const p = preview(); const pairs = new Map<string, number>();
    for (const m of p.matches) {const key=[m.home_team_id,m.away_team_id].sort((a,b)=>a!-b!).join('-'); pairs.set(key,(pairs.get(key)??0)+1);}
    expect(pairs.size).toBe(64); expect([...pairs.values()].every(n=>n===2)).toBe(true);
    for (const m of p.matches) expect(p.matches.filter(n=>n.home_team_id===m.away_team_id && n.away_team_id===m.home_team_id)).toHaveLength(1);
  });
  it('geeft geen ploeg twee wedstrijden op een speeldag en precies één vrije PO1-ploeg', () => {
    const p = preview(); for (const day of new Set(p.matches.map(m=>m.speeldag))) {
      const ms=p.matches.filter(m=>m.speeldag===day); const ids=ms.flatMap(m=>[m.home_team_id,m.away_team_id]);
      expect(new Set(ids).size).toBe(ids.length);
    }
    expect(p.byes).toHaveLength(18); expect(p.byes.every(b=>b.type==='top')).toBe(true);
    for (const t of p.groups[0].teams) expect(p.byes.filter(b=>b.team_name===t.team_name)).toHaveLength(2);
  });
  it('optimaliseert maandagvoorkeur door vrije dagen op dinsdag te zetten', () => {
    const baseline=preview();
    // Select a team whose baseline bye is on Monday, so improvement is feasible.
    const mondayBye=baseline.byes.find(b=> new Date(baseline.matches.find(m=>m.speeldag===b.speeldag)!.match_date).getUTCDay()===1)!;
    const id=standings.find(t=>t.team_name===mondayBye.team_name)!.team_id;
    const team={team_id:id,team_name:mondayBye.team_name,preferred_play_moments:{days:['Maandag']}} as Team;
    const p=preview([team]); const baseCount=baseline.matches.filter(m=>(m.home_team_id===id||m.away_team_id===id)&&new Date(m.match_date).getUTCDay()===1).length;
    expect(p.preferences.find(t=>t.team_id===id)!.matchedDays).toBeGreaterThan(baseCount);
  });
  it('respecteert bestaande schrijfwijzen voor zalen en uurvoorkeuren', () => {
    const p=preview([{team_id:1,team_name:'Ploeg 1',preferred_play_moments:{venues:['De Dageraad Harelbeke'],timeslots:['18:00 - 19:00']}} as unknown as Team]);
    expect(p.preferences.find(t=>t.team_id===1)!.matchedAll).toBeGreaterThan(0);
  });
  it('weigert verkeerd aantal slots en reeds ingevulde of gespeelde slots', () => {
    expect(()=>preview([],slots().slice(1))).toThrow('aantal open momenten');
    const data=slots(); data[0].home_team_id=1; expect(()=>preview([],data)).toThrow('volledig open');
    data[0].home_team_id=null; data[0].home_score=0; expect(()=>preview([],data)).toThrow('volledig open');
  });
  it('mutateert invoer niet en geeft bij opnieuw genereren hetzelfde resultaat', () => {
    const data=slots(); const original=JSON.stringify(data); const a=preview([],data);
    expect(JSON.stringify(data)).toBe(original); expect(preview([],data)).toEqual(a);
  });
});
