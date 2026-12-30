import { describe, expect, it } from "vitest";
import {
  insuranceBatchDescription,
  insuranceCountFromAmount,
  insuranceTotal,
  isInsuranceCostName,
  suggestInsuranceCounts,
  winterInsuranceBookingStatus,
  type InsuranceRosterEvent,
} from "./suggestInsuranceCounts";

const TEAM = 20;
const lockSetting = {
  lock_enabled: true,
  periods: [
    { from: "2026-08-30", until: "2026-12-18" },
    { from: "2027-01-03", until: "2027-07-31" },
  ],
};

const baseline = (playerId: number): InsuranceRosterEvent => ({
  playerId,
  eventType: "registered",
  teamId: TEAM,
  fromTeamId: null,
  occurredAt: "2026-12-18T12:44:34Z",
  dateKnown: false,
});
const registered = (playerId: number, day = "2026-12-20"): InsuranceRosterEvent => ({
  playerId,
  eventType: "registered",
  teamId: TEAM,
  fromTeamId: null,
  occurredAt: `${day}T10:00:00Z`,
  dateKnown: true,
});
const deregistered = (playerId: number, day = "2026-12-20"): InsuranceRosterEvent => ({
  playerId,
  eventType: "deregistered",
  teamId: null,
  fromTeamId: TEAM,
  occurredAt: `${day}T10:00:00Z`,
  dateKnown: true,
});

const ids = (from: number, count: number) => Array.from({ length: count }, (_, i) => from + i);

describe("sportverzekering: voorstel aantal spelers", () => {
  it("start seizoen: 15 spelers x 10 euro = 150 euro", () => {
    const players = ids(1, 15);
    const result = suggestInsuranceCounts({
      teamId: TEAM,
      currentPlayerIds: players,
      events: players.map(baseline),
      lockSetting,
      hasInsuranceBooking: false,
    });
    expect(result.seasonStart).toBe(15);
    expect(result.newSinceLock).toBe(0);
    expect(result.preselected).toBe(15);
    expect(insuranceTotal(result.preselected, 10)).toBe(150);
  });

  it("winter: 3 uitgeschreven en 2 nieuw -> lijst van 14, enkel de 2 nieuwe betalen", () => {
    const start = ids(1, 15);
    const current = [...start.slice(3), 101, 102];
    const result = suggestInsuranceCounts({
      teamId: TEAM,
      currentPlayerIds: current,
      events: [
        ...start.map(baseline),
        deregistered(1),
        deregistered(2),
        deregistered(3),
        registered(101),
        registered(102),
      ],
      lockSetting,
      hasInsuranceBooking: true,
    });
    expect(current).toHaveLength(14);
    expect(result.seasonStart).toBe(15);
    expect(result.newSinceLock).toBe(2);
    expect(result.preselected).toBe(2);
    expect(insuranceTotal(result.preselected, 10)).toBe(20);
  });

  it("zonder eerdere boeking blijft het voorstel het aantal van de start", () => {
    const result = suggestInsuranceCounts({
      teamId: TEAM,
      currentPlayerIds: [1, 2, 101],
      events: [baseline(1), baseline(2), registered(101)],
      lockSetting,
      hasInsuranceBooking: false,
    });
    expect(result.seasonStart).toBe(2);
    expect(result.newSinceLock).toBe(1);
    expect(result.preselected).toBe(2);
  });

  it("nieuwe speler die alweer uitgeschreven is telt niet mee", () => {
    const result = suggestInsuranceCounts({
      teamId: TEAM,
      currentPlayerIds: [1],
      events: [baseline(1), registered(101), deregistered(101, "2026-12-22")],
      lockSetting,
      hasInsuranceBooking: true,
    });
    expect(result.seasonStart).toBe(1);
    expect(result.newSinceLock).toBe(0);
  });

  it("speler die van een andere ploeg overkomt telt niet als nieuw", () => {
    const result = suggestInsuranceCounts({
      teamId: TEAM,
      currentPlayerIds: [1, 55],
      events: [
        baseline(1),
        {
          playerId: 55,
          eventType: "transferred",
          teamId: TEAM,
          fromTeamId: 99,
          occurredAt: "2026-12-21T10:00:00Z",
          dateKnown: true,
        },
      ],
      lockSetting,
      hasInsuranceBooking: true,
    });
    expect(result.seasonStart).toBe(1);
    expect(result.newSinceLock).toBe(0);
  });

  it("inschrijving op de laatste blokkeringsdag hoort nog bij de start", () => {
    const result = suggestInsuranceCounts({
      teamId: TEAM,
      currentPlayerIds: [1, 2],
      events: [baseline(1), registered(2, "2026-12-18")],
      lockSetting,
      hasInsuranceBooking: false,
    });
    expect(result.seasonStart).toBe(2);
    expect(result.newSinceLock).toBe(0);
  });

  it("zonder blokkeringsperiode: huidige lijst als voorstel", () => {
    const result = suggestInsuranceCounts({
      teamId: TEAM,
      currentPlayerIds: [1, 2, 3],
      events: [registered(3)],
      lockSetting: null,
      hasInsuranceBooking: false,
    });
    expect(result).toMatchObject({ seasonStart: 3, newSinceLock: 0, preselected: 3, firstLockUntil: null });
  });

  it("herkent de kost op naam en leidt het aantal af uit het bedrag", () => {
    expect(isInsuranceCostName(" Sportverzekering ")).toBe(true);
    expect(isInsuranceCostName("Zaalhuur")).toBe(false);
    expect(insuranceCountFromAmount(150, 10)).toBe(15);
    expect(insuranceCountFromAmount(155, 10)).toBeNull();
    expect(insuranceCountFromAmount(150, 0)).toBeNull();
  });
});

import { bookedInsuranceCount, summarizeInsuranceBatch } from "./suggestInsuranceCounts";

describe("sportverzekering voor alle ploegen", () => {
  it("boekt enkel ploegen met minstens 1 speler, aan 10 euro per speler", () => {
    const s = summarizeInsuranceBatch(
      [
        { teamId: 1, playerCount: 15 },
        { teamId: 2, playerCount: 0 },
        { teamId: 3, playerCount: 2 },
      ],
      10,
    );
    expect(s.toBook.map((r) => r.teamId)).toEqual([1, 3]);
    expect(s.toBook[0].amount).toBe(150);
    expect(s.teamCount).toBe(2);
    expect(s.playerCount).toBe(17);
    expect(s.total).toBe(170);
  });

  it("telt al geboekte spelers van dit seizoen, niet van een vorig seizoen of andere ploeg", () => {
    const tx = [
      { team_id: 1, amount: 150, cost_settings: { name: "Sportverzekering" } },
      { team_id: 1, amount: 20, cost_settings: { name: "Sportverzekering" } },
      { team_id: 1, amount: 100, season_label: "2025-2026", cost_settings: { name: "Sportverzekering" } },
      { team_id: 1, amount: 8, cost_settings: { name: "Zaalhuur" } },
      { team_id: 2, amount: 50, cost_settings: { name: "Sportverzekering" } },
    ];
    expect(bookedInsuranceCount(tx, 1, 10)).toEqual({ count: 17, amount: 170 });
  });
});

describe("insuranceBatchDescription", () => {
  it("gebruikt de omschrijving voor het startseizoen", () => {
    expect(insuranceBatchDescription("start", 15)).toBe("Verzekering 15 spelers - Start seizoen");
  });

  it("gebruikt de omschrijving voor het winterseizoen", () => {
    expect(insuranceBatchDescription("winter", 2)).toBe("Verzekering 2 spelers - Winter seizoen");
  });

  it("zet één speler in het enkelvoud", () => {
    expect(insuranceBatchDescription("winter", 1)).toBe("Verzekering 1 speler - Winter seizoen");
  });
});

describe("winterverzekering pas na sluiten spelerslijst", () => {
  it("blokkeert boeken zolang teams nog wijzigingen kunnen doen", () => {
    expect(winterInsuranceBookingStatus(lockSetting, new Date("2026-12-30T12:17:00Z")))
      .toEqual({ canBook: false, closesOn: "2027-01-03" });
  });

  it("staat boeken toe vanaf de eerste gesloten winterdag, in UTC", () => {
    expect(winterInsuranceBookingStatus(lockSetting, new Date("2027-01-03T00:00:00Z")).canBook).toBe(true);
    expect(winterInsuranceBookingStatus(lockSetting, new Date("2027-01-02T23:59:59Z")).canBook).toBe(false);
  });

  it("blokkeert opnieuw zodra teams de lijst weer kunnen wijzigen", () => {
    expect(winterInsuranceBookingStatus(lockSetting, new Date("2027-08-01T00:00:00Z")).canBook).toBe(false);
  });

  it("blokkeert bij ontbrekende of uitgeschakelde sluiting", () => {
    expect(winterInsuranceBookingStatus(null).canBook).toBe(false);
    expect(winterInsuranceBookingStatus({ ...lockSetting, lock_enabled: false }, new Date("2027-01-03T00:00:00Z")).canBook).toBe(false);
  });

  it("laat de eerste gesloten periode niet als winterperiode tellen", () => {
    expect(winterInsuranceBookingStatus(lockSetting, new Date("2026-12-18T00:00:00Z")).canBook).toBe(false);
  });
});
