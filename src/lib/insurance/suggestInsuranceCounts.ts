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

/** Aantal spelers dat dit seizoen al geboekt is voor een ploeg (som van de sportverzekeringsboekingen). */
export function bookedInsuranceCount(
  transactions: Array<{
    team_id: number;
    amount: number | null | undefined;
    season_label?: string | null;
    cost_settings?: { name?: string | null } | null;
  }>,
  teamId: number,
  pricePerPlayer: number,
): { count: number; amount: number } {
  let count = 0;
  let amount = 0;
  for (const t of transactions) {
    if (t.team_id !== teamId || !isInsuranceCostName(t.cost_settings?.name)) continue;
    if (t.season_label != null && t.season_label !== "") continue;
    const value = Number(t.amount) || 0;
    amount += value;
    count += insuranceCountFromAmount(value, pricePerPlayer) ?? 0;
  }
  return { count, amount: Math.round(amount * 100) / 100 };
}

export interface InsuranceBatchRow {
  teamId: number;
  playerCount: number;
}

/** Enkel ploegen met minstens 1 speler worden geboekt; totaal = som van aantal x tarief. */
export function summarizeInsuranceBatch(rows: InsuranceBatchRow[], pricePerPlayer: number) {
  const toBook = rows
    .filter((r) => Number.isInteger(r.playerCount) && r.playerCount > 0)
    .map((r) => ({ ...r, amount: insuranceTotal(r.playerCount, pricePerPlayer) }));
  return {
    toBook,
    teamCount: toBook.length,
    playerCount: toBook.reduce((s, r) => s + r.playerCount, 0),
    total: Math.round(toBook.reduce((s, r) => s + r.amount, 0) * 100) / 100,
  };
}

/** Welk voorstel gebruikt werd: de lijst bij de start, of de wijzigingen na de winterstop. */
export type InsuranceBatchMode = "start" | "winter";

/** Winterverzekering pas boeken wanneer de lijst na de eerste periode opnieuw gesloten is. */
export function winterInsuranceBookingStatus(
  lockSetting: PlayerListLockSettingValue | null | undefined,
  referenceDate: Date = new Date(),
): { canBook: boolean; closesOn: string | null } {
  const periods = normalizePlayerListLockPeriods(lockSetting);
  const firstUntil = periods[0]?.until;
  if (!lockSetting || lockSetting.lock_enabled === false || !firstUntil) {
    return { canBook: false, closesOn: null };
  }
  const today = referenceDate.toISOString().slice(0, 10);
  const winterPeriods = periods.filter((p) => p.from > firstUntil);
  const active = winterPeriods.some((p) => p.from <= today && (!p.until || today <= p.until));
  const next = winterPeriods.find((p) => p.from > today);
  return { canBook: active, closesOn: active ? null : next?.from ?? null };
}

export function winterInsuranceBookingMessage(status: { canBook: boolean; closesOn: string | null }): string {
  if (status.canBook) return "Spelerslijst gesloten · klaar om te boeken.";
  return status.closesOn
    ? `Winterlijst nog open · boeken vanaf ${status.closesOn.split("-").reverse().join("/")}, zodra de lijst gesloten is.`
    : "Winterverzekering nog niet boekbaar · wacht tot de spelerslijst na de winterstop gesloten is.";
}

/** Omschrijving van een sportverzekeringsboeking, bv. "Verzekering 15 spelers - Start seizoen". */
export function insuranceBatchDescription(mode: InsuranceBatchMode, playerCount: number): string {
  const label = mode === "winter" ? "Winter seizoen" : "Start seizoen";
  return `Verzekering ${playerCount} ${playerCount === 1 ? "speler" : "spelers"} - ${label}`;
}
