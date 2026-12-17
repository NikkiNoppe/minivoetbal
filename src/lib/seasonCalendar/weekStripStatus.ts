/** Weekstrook: kalenderbezetting en of een week nog een volle speelweek aankan. */

import type { SeasonPhase, SeasonWeekPlan, SlotDetailLike } from "./types";

export type CalendarPhaseKey = "competition" | "cup" | "playoff";

export type FreeSlotTone = "playable" | "short" | "neutral";

/**
 * Wedstrijden die in een normale speelweek passen.
 * Een standby-slot (alleen open als een ander slot dicht is) telt niet als extra wedstrijd.
 */
export function standardWeekMatchCount(slotDetails: SlotDetailLike[]): number {
  if (slotDetails.length === 0) return 0;
  const standby = slotDetails.filter(
    (row) => row.timeslot?.available_when_blocked_timeslot_id != null,
  ).length;
  return Math.max(1, slotDetails.length - standby);
}

/**
 * Groen als er genoeg vrije slots zijn voor een volle speelweek, rood als er te weinig zijn.
 * Vakantie en volledig geblokkeerde weken blijven neutraal.
 */
export function freeSlotTone(input: {
  freeCount: number;
  totalConfiguredCount: number;
  standardWeekMatches: number;
  vacation?: boolean;
  blocked?: boolean;
}): FreeSlotTone {
  if (input.vacation || input.blocked || input.totalConfiguredCount <= 0) return "neutral";
  if (input.standardWeekMatches <= 0) return "neutral";
  return input.freeCount >= input.standardWeekMatches ? "playable" : "short";
}

/** Fase op de kaart: echte wedstrijden winnen van een gekozen of geplande fase. */
export function phasesShownOnWeekCard(week: SeasonWeekPlan): SeasonPhase[] {
  const fromCalendar: SeasonPhase[] = [];
  if ((week.occupiedCup ?? 0) > 0) fromCalendar.push("cup");
  if ((week.occupiedCompetition ?? 0) > 0) fromCalendar.push("competition");
  if ((week.occupiedPlayoff ?? 0) > 0) fromCalendar.push("playoff");
  if (fromCalendar.length > 0) return fromCalendar;
  return week.phases.length > 0 ? week.phases : ["free"];
}

/** Wedstrijden die al op deze week in de kalender staan. */
export function scheduledMatchCount(week: SeasonWeekPlan): number {
  return (
    (week.occupiedCompetition ?? 0) +
    (week.occupiedCup ?? 0) +
    (week.occupiedPlayoff ?? 0)
  );
}

/** Week ligt vast: er staan al wedstrijden, dus hij is niet meer beschikbaar. */
export function isWeekTaken(week: SeasonWeekPlan): boolean {
  return scheduledMatchCount(week) > 0;
}

/** Weken waar deze fase al wedstrijden in de kalender heeft. */
export function countCalendarWeeks(
  weeks: SeasonWeekPlan[],
  phase: CalendarPhaseKey,
): number {
  return weeks.filter((week) => {
    if (phase === "competition") return (week.occupiedCompetition ?? 0) > 0;
    if (phase === "cup") return (week.occupiedCup ?? 0) > 0;
    return (week.occupiedPlayoff ?? 0) > 0;
  }).length;
}

/**
 * Play-offweken die al tellen als ingevuld: echte wedstrijden, of een toegewezen week.
 * Een week die beide heeft telt één keer.
 */
export function countPlayoffFilledWeeks(
  weeks: SeasonWeekPlan[],
  assignments: Record<string, string | undefined>,
): number {
  return weeks.filter((week) => {
    if ((week.occupiedPlayoff ?? 0) > 0) return true;
    return assignments[week.weekMonday.slice(0, 10)] === "playoff";
  }).length;
}
