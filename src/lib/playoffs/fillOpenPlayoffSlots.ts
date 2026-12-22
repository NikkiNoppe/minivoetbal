import { splitPlayoffGroups } from '@/lib/seasonSetup/playoffSplit';
import { normalizeTeamsPreferences } from '@/services/core/teamPreferencesService';
import type { Team } from '@/services/core/teamService';
import type { PlayoffMatch } from '@/services/match/playoffService';

export interface RankedPlayoffTeam { team_id: number; team_name: string; position: number; points: number }
export interface PositionPair { home_position: number; away_position: number; matchday: number }
export type RoundRobinGenerator = (positions: number[], type: 'top' | 'bottom', rounds: number) => PositionPair[];
export interface PlayoffPreferenceResult {
  team_id: number; team_name: string; matches: number; preferredDays: number;
  matchedDays: number; matchedAll: number; hasPreferences: boolean;
}
export interface OpenPlayoffPreview {
  matches: PlayoffMatch[];
  groups: { type: 'top' | 'bottom'; teams: RankedPlayoffTeam[] }[];
  byes: { type: 'top' | 'bottom'; speeldag: string; team_name: string }[];
  preferences: PlayoffPreferenceResult[];
  warnings: string[];
  fingerprint?: string;
}

const venueKey = (s: string) => {
  const key = s.toLowerCase().replace(/[^a-z]/g, '');
  if (key.includes('dageraad') || key.includes('harelbeke')) return 'dageraad';
  if (key.includes('vlasschaard') || key.includes('bavikhove')) return 'vlasschaard';
  return key;
};

/** Optimal assignment of round-robin days to calendar days (n <= 20). */
function assignDays(scores: number[][]): number[] {
  const n = scores.length;
  if (n > 20) throw new Error('Te veel speeldagen binnen één ronde.');
  const size = 1 << n;
  const best = new Float64Array(size).fill(-Infinity);
  const parent = new Int32Array(size).fill(-1);
  best[0] = 0;
  for (let mask = 0; mask < size; mask++) {
    let day = 0;
    for (let bits = mask; bits; bits &= bits - 1) day++;
    for (let pairDay = 0; pairDay < n; pairDay++) {
      if (mask & (1 << pairDay)) continue;
      const next = mask | (1 << pairDay);
      const value = best[mask] + scores[day][pairDay];
      if (value > best[next]) { best[next] = value; parent[next] = pairDay; }
    }
  }
  const result = new Array<number>(n);
  let mask = size - 1;
  for (let day = n - 1; day >= 0; day--) {
    result[day] = parent[mask]; mask ^= 1 << result[day];
  }
  return result;
}

/** Read-only planner: preserves every reserved slot's ID/date/time/venue. */
export function fillOpenPlayoffSlots(
  standings: RankedPlayoffTeam[], slots: PlayoffMatch[], teams: Team[], generate: RoundRobinGenerator,
): OpenPlayoffPreview {
  if (standings.length < 4 || new Set(standings.map(t => t.team_id)).size !== standings.length ||
      new Set(standings.map(t => t.position)).size !== standings.length ||
      standings.some(t => t.position < 1 || t.position > standings.length)) {
    throw new Error('Geen volledige, unieke competitiestand beschikbaar.');
  }
  if (!slots.length || new Set(slots.map(s => s.match_id)).size !== slots.length || slots.some(s =>
    s.home_team_id != null || s.away_team_id != null || s.home_position != null || s.away_position != null ||
    s.is_playoff_finalized || s.home_score != null || s.away_score != null || !s.match_date ||
    (s.playoff_type !== 'top' && s.playoff_type !== 'bottom'))) {
    throw new Error('Alle play-offmomenten moeten nog volledig open zijn.');
  }
  const { topTeams } = splitPlayoffGroups(standings.length);
  const ranked = [...standings].sort((a,b) => a.position - b.position);
  const groups: OpenPlayoffPreview['groups'] = [
    { type: 'top', teams: ranked.slice(0, topTeams) },
    { type: 'bottom', teams: ranked.slice(topTeams) },
  ];
  const byPosition = new Map(ranked.map(t => [t.position, t]));
  const normalized = normalizeTeamsPreferences(teams);
  const raw = new Map(teams.map(t => [t.team_id, t.preferred_play_moments]));
  const stats = new Map<number, PlayoffPreferenceResult>(ranked.map(t => [t.team_id, {
    team_id: t.team_id, team_name: t.team_name, matches: 0, preferredDays: normalized.get(t.team_id)?.days?.size ?? 0,
    matchedDays: 0, matchedAll: 0, hasPreferences: !!normalized.get(t.team_id) || !!raw.get(t.team_id)?.venues?.length,
  }]));
  const details = (id: number, slot: PlayoffMatch) => {
    const prefs = normalized.get(id);
    const original = raw.get(id);
    const date = new Date(slot.match_date);
    const day = date.getUTCDay() || 7;
    const time = `${String(date.getUTCHours()).padStart(2,'0')}:${String(date.getUTCMinutes()).padStart(2,'0')}`;
    const dayOK = !prefs?.days || prefs.days.has(day);
    const times = original?.timeslots ?? [];
    const timeOK = !times.length || times.some(t => t.trim().split(/\s*-\s*/)[0] === time);
    const venues = original?.venues ?? [];
    const venueOK = !venues.length || venues.some(v => typeof v === 'string' && venueKey(v) === venueKey(slot.location ?? ''));
    return { dayOK, allOK: dayOK && timeOK && venueOK,
      score: (prefs?.days ? (dayOK ? 10 : 0) : 0) + (times.length && timeOK ? 2 : 0) + (venues.length && venueOK ? 2 : 0) };
  };
  const preview: OpenPlayoffPreview = { matches: [], groups, byes: [], preferences: [], warnings: [] };
  for (const group of groups) {
    const positions = group.teams.map(t => t.position);
    const calendar = new Map<string, PlayoffMatch[]>();
    for (const slot of slots.filter(s => s.playoff_type === group.type)) {
      if (!slot.speeldag) throw new Error('Een open moment heeft geen speeldag.');
      const list = calendar.get(slot.speeldag) ?? []; list.push(slot); calendar.set(slot.speeldag, list);
    }
    const days = [...calendar.values()].map(list => list.sort((a,b) => a.match_date.localeCompare(b.match_date) || a.match_id - b.match_id))
      .sort((a,b) => a[0].match_date.localeCompare(b[0].match_date));
    const perRound = positions.length % 2 ? positions.length : positions.length - 1;
    const rounds = days.length / perRound;
    if (!Number.isInteger(rounds) || rounds < 1 || rounds > 2 || days.some(d => d.length !== Math.floor(positions.length / 2))) {
      throw new Error(`PO${group.type === 'top' ? 1 : 2}: het aantal open momenten past niet bij ${positions.length} ploegen en volledige rondes.`);
    }
    const pairs = generate(positions, group.type, rounds);
    for (let round = 0; round < rounds; round++) {
      const pairDays = Array.from({length: perRound}, (_,i) => pairs.filter(p => p.matchday === round * perRound + i + 1));
      const roundDays = days.slice(round * perRound, (round + 1) * perRound);
      const scores = roundDays.map(day => pairDays.map(pairs => pairs.reduce((sum,pair) => sum +
        [pair.home_position, pair.away_position].reduce((n,pos) => {
          const id = byPosition.get(pos)!.team_id;
          const pref = normalized.get(id)?.days;
          return n + (pref?.has(new Date(day[0].match_date).getUTCDay() || 7) ? 100 : 0);
        },0),0)));
      const assignment = assignDays(scores);
      for (let dayIndex = 0; dayIndex < roundDays.length; dayIndex++) {
        const daySlots = roundDays[dayIndex]; const dayPairs = pairDays[assignment[dayIndex]];
        if (daySlots.length !== dayPairs.length) throw new Error('Onvolledige round-robin speeldag.');
        let bestScore = -Infinity; let bestOrder: number[] = [];
        const visit = (order: number[], remaining: number[], score: number) => {
          if (!remaining.length) { if (score > bestScore) {bestScore = score; bestOrder = order;} return; }
          const slot = daySlots[order.length];
          for (const index of remaining) {
            const pair = dayPairs[index];
            const value = [pair.home_position, pair.away_position].reduce((sum,pos) => {
              const id = byPosition.get(pos)!.team_id; const stat = stats.get(id)!;
              const result = details(id, slot);
              // Primary score maximizes preference matches; tie-break boosts underserved teams.
              return sum + result.score * 1000 + (result.allOK && stat.hasPreferences ? 1 - stat.matchedAll / Math.max(1, stat.matches) : 0);
            },0);
            visit([...order,index], remaining.filter(i => i !== index), score + value);
          }
        };
        visit([], dayPairs.map((_,i) => i), 0);
        const played = new Set<number>();
        daySlots.forEach((slot,index) => {
          const pair = dayPairs[bestOrder[index]];
          const home = byPosition.get(pair.home_position)!; const away = byPosition.get(pair.away_position)!;
          preview.matches.push({...slot, ...pair, home_team_id: home.team_id, away_team_id: away.team_id,
            home_team_name: home.team_name, away_team_name: away.team_name, is_playoff_finalized: true});
          for (const t of [home,away]) {
            played.add(t.position); const result = details(t.team_id,slot); const stat = stats.get(t.team_id)!;
            stat.matches++; if (result.dayOK) stat.matchedDays++; if (result.allOK) stat.matchedAll++;
          }
        });
        for (const t of group.teams.filter(t => !played.has(t.position))) {
          preview.byes.push({type: group.type, speeldag: daySlots[0].speeldag!, team_name: t.team_name});
        }
      }
    }
  }
  preview.preferences = [...stats.values()];
  if (ranked[topTeams - 1].points === ranked[topTeams].points) preview.warnings.push(
    `Positie ${topTeams} en ${topTeams + 1} staan gelijk in punten. De bestaande reglementaire rangschikking bepaalt de splitsing.`);
  preview.matches.sort((a,b) => a.match_date.slice(0,10).localeCompare(b.match_date.slice(0,10)) ||
    Number(venueKey(a.location ?? '') !== 'dageraad') - Number(venueKey(b.location ?? '') !== 'dageraad') || a.match_date.localeCompare(b.match_date));
  return preview;
}
