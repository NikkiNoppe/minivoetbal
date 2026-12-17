import { describe, expect, it } from "vitest";
import type { SeasonWeekPlan, SlotDetailLike } from "./types";
import {
  countCalendarWeeks,
  countPlayoffFilledWeeks,
  freeSlotTone,
  isWeekTaken,
  phasesShownOnWeekCard,
  scheduledMatchCount,
  standardWeekMatchCount,
} from "./weekStripStatus";

function slot(id: number, standbyFor?: number): SlotDetailLike {
  return {
    venue: "Hal",
    timeslot: {
      timeslot_id: id,
      venue_id: 1,
      day_of_week: 1,
      start_time: "20:00",
      available_when_blocked_timeslot_id: standbyFor,
    },
  };
}

function week(partial: Partial<SeasonWeekPlan> & Pick<SeasonWeekPlan, "phases">): SeasonWeekPlan {
  return {
    weekMonday: "2026-09-07",
    freeCount: 0,
    configAvailableCount: 10,
    totalConfiguredCount: 10,
    ...partial,
  };
}

describe("standardWeekMatchCount", () => {
  it("telt standby niet als extra wedstrijd", () => {
    const slots = Array.from({ length: 9 }, (_, i) => slot(i + 1));
    slots.push(slot(10, 8));
    expect(standardWeekMatchCount(slots)).toBe(9);
  });

  it("houdt alle slots als er geen standby is", () => {
    expect(standardWeekMatchCount([slot(1), slot(2), slot(3)])).toBe(3);
  });
});

describe("freeSlotTone", () => {
  const base = { totalConfiguredCount: 10, standardWeekMatches: 9 };

  it("kleurt 8 vrij rood en 9 of 10 vrij groen", () => {
    expect(freeSlotTone({ ...base, freeCount: 8 })).toBe("short");
    expect(freeSlotTone({ ...base, freeCount: 9 })).toBe("playable");
    expect(freeSlotTone({ ...base, freeCount: 10 })).toBe("playable");
  });

  it("laat vakantie en geblokkeerde weken neutraal", () => {
    expect(freeSlotTone({ ...base, freeCount: 0, vacation: true })).toBe("neutral");
    expect(freeSlotTone({ ...base, freeCount: 0, blocked: true })).toBe("neutral");
    expect(freeSlotTone({ ...base, freeCount: 0, totalConfiguredCount: 0 })).toBe("neutral");
  });
});

describe("kalender op de weekstrook", () => {
  it("toont de fase van wedstrijden die al staan, niet het plannerlabel", () => {
    expect(
      phasesShownOnWeekCard(
        week({ phases: ["free"], occupiedCompetition: 8 }),
      ),
    ).toEqual(["competition"]);
    expect(
      phasesShownOnWeekCard(week({ phases: ["free"], occupiedCup: 4 })),
    ).toEqual(["cup"]);
    expect(
      phasesShownOnWeekCard(week({ phases: ["playoff"] })),
    ).toEqual(["playoff"]);
    expect(
      phasesShownOnWeekCard(week({ phases: ["playoff"], occupiedPlayoff: 4 })),
    ).toEqual(["playoff"]);
  });

  it("telt alleen weken met echte wedstrijden", () => {
    const weeks = [
      week({ phases: ["free"], occupiedCompetition: 8, weekMonday: "2026-09-07" }),
      week({ phases: ["competition"], weekMonday: "2026-09-14" }),
      week({ phases: ["free"], occupiedCup: 1, weekMonday: "2026-11-02" }),
      week({ phases: ["playoff"], weekMonday: "2027-01-25" }),
    ];
    expect(countCalendarWeeks(weeks, "competition")).toBe(1);
    expect(countCalendarWeeks(weeks, "cup")).toBe(1);
    expect(countCalendarWeeks(weeks, "playoff")).toBe(0);
    expect(
      countPlayoffFilledWeeks(weeks, { "2027-01-25": "playoff" }),
    ).toBe(1);
    expect(
      countPlayoffFilledWeeks(
        [
          ...weeks,
          week({
            phases: ["free"],
            occupiedPlayoff: 4,
            weekMonday: "2027-02-01",
          }),
        ],
        { "2027-01-25": "playoff", "2027-02-01": "playoff" },
      ),
    ).toBe(2);
  });

  it("markeert een week als vast zodra er wedstrijden staan", () => {
    expect(isWeekTaken(week({ phases: ["free"], occupiedCompetition: 8 }))).toBe(true);
    expect(isWeekTaken(week({ phases: ["free"], occupiedCup: 1 }))).toBe(true);
    expect(scheduledMatchCount(week({ phases: ["cup"], occupiedCup: 4 }))).toBe(4);
    expect(isWeekTaken(week({ phases: ["playoff"] }))).toBe(false);
  });
});
