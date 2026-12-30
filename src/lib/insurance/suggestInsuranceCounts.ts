/**
 * Voorstel voor het aantal spelers bij de kost "Sportverzekering".
 * Puur en alleen-lezen: het voorstel is nooit verplicht, de beheerder vult het aantal zelf in.
 */
import {
  normalizePlayerListLockPeriods,
  type PlayerListLockSettingValue,
} from "@/lib/playerListLockUtils";

export const INSURANCE_COST_NAME = "sportverzekering";

export function isInsuranceCostName(name: string | null | undefined): boolean {
  return (name ?? "").trim().toLowerCase() === INSURANCE_COST_NAME;
}

export interface InsuranceRosterEvent {
  playerId: number | null;
  eventType: string;
  teamId: number | null;
  fromTeamId: number | null;
  occurredAt: string;
  /** false = beginstand van de historiek, datum niet gekend. */
  dateKnown: boolean;
}

export interface InsuranceSuggestionInput {
  teamId: number;
  currentPlayerIds: number[];
  events: InsuranceRosterEvent[];
  lockSetting: PlayerListLockSettingValue | null | undefined;
  /** Is er dit seizoen al een sportverzekering geboekt voor deze ploeg? */
  hasInsuranceBooking: boolean;
}

export interface InsuranceSuggestion {
  /** Aantal spelers op de lijst tijdens de eerste blokkering (start seizoen). */
  seasonStart: number;
  /** Nieuw ingeschreven na de eerste blokkering en nog steeds op de lijst. */
  newSinceLock: number;
  /** Aantal dat vooraf ingevuld wordt. */
  preselected: number;
  /** Einde van de eerste blokkering (YYYY-MM-DD), of null als die niet ingesteld is. */
  firstLockUntil: string | null;
}

/** Bedrag dat geboekt wordt: aantal spelers x tarief per speler. */
export function insuranceTotal(playerCount: number, pricePerPlayer: number): number {
  return Math.round(playerCount * pricePerPlayer * 100) / 100;
}

/** Aantal dat uit een geboekt bedrag af te leiden is, of null als het geen veelvoud is. */
export function insuranceCountFromAmount(
  amount: number | null | undefined,
  pricePerPlayer: number | null | undefined,
): number | null {
  const total = Number(amount);
  const price = Number(pricePerPlayer);
  if (!(price > 0) || !(total > 0)) return null;
  const count = total / price;
  return Math.abs(count - Math.round(count)) < 1e-6 ? Math.round(count) : null;
}

export function suggestInsuranceCounts(input: InsuranceSuggestionInput): InsuranceSuggestion {
  const { teamId, currentPlayerIds, events, lockSetting, hasInsuranceBooking } = input;
  const current = new Set(currentPlayerIds);
  const firstLockUntil = normalizePlayerListLockPeriods(lockSetting)[0]?.until ?? null;

  let seasonStart = current.size;
  const newPlayers = new Set<number>();

  if (firstLockUntil) {
    for (const event of events) {
      // Na de eerste blokkering = gekende datum (UTC) later dan de laatste blokkeringsdag.
      if (!event.dateKnown) continue;
      if (new Date(event.occurredAt).toISOString().slice(0, 10) <= firstLockUntil) continue;

      const joined =
        event.teamId === teamId &&
        (event.eventType === "registered" || event.eventType === "transferred");
      const left =
        event.fromTeamId === teamId &&
        (event.eventType === "deregistered" || event.eventType === "transferred");

      // Terugrekenen van de huidige lijst naar de lijst tijdens de blokkering.
      if (joined) seasonStart -= 1;
      if (left) seasonStart += 1;

      // Overgekomen van een andere ploeg telt niet als nieuw (was al verzekerd).
      if (
        joined &&
        event.eventType === "registered" &&
        event.playerId != null &&
        current.has(event.playerId)
      ) {
        newPlayers.add(event.playerId);
      }
    }
  }

  seasonStart = Math.max(0, seasonStart);
  const newSinceLock = newPlayers.size;

  return {
    seasonStart,
    newSinceLock,
    preselected: hasInsuranceBooking ? newSinceLock : seasonStart,
    firstLockUntil,
  };
}
