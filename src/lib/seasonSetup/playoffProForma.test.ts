import { describe, expect, it } from "vitest";
import { buildPlayoffProFormaRows } from "./playoffProForma";

const mondaySlots = [
  { time: "20:00", venue: "Dageraad" },
  { time: "21:00", venue: "Dageraad" },
];
const tuesdaySlots = [
  { time: "19:00", venue: "Vlasschaard" },
  { time: "20:15", venue: "Vlasschaard" },
];

describe("buildPlayoffProFormaRows", () => {
  it("wisselt PO1 en PO2 tussen maandag en dinsdag", () => {
    const rows = buildPlayoffProFormaRows({
      weeks: ["2027-04-05", "2027-04-12"],
      topPairs: [
        { home_position: 1, away_position: 2, matchday: 1 },
        { home_position: 1, away_position: 3, matchday: 2 },
      ],
      bottomPairs: [
        { home_position: 10, away_position: 11, matchday: 1 },
        { home_position: 10, away_position: 12, matchday: 2 },
      ],
      mondaySlots,
      tuesdaySlots,
    });

    const top1 = rows.find((row) => row.speeldag.startsWith("Top · speeldag 1"));
    const bottom1 = rows.find((row) => row.speeldag.startsWith("Bottom · speeldag 1"));
    const top2 = rows.find((row) => row.speeldag.startsWith("Top · speeldag 2"));
    const bottom2 = rows.find((row) => row.speeldag.startsWith("Bottom · speeldag 2"));

    expect(top1?.match_date).toBe("2027-04-05");
    expect(top1?.speeldag).toContain("maandag");
    expect(bottom1?.match_date).toBe("2027-04-06");
    expect(bottom1?.speeldag).toContain("dinsdag");
    expect(top2?.match_date).toBe("2027-04-13");
    expect(top2?.speeldag).toContain("dinsdag");
    expect(bottom2?.match_date).toBe("2027-04-12");
    expect(bottom2?.speeldag).toContain("maandag");
    expect(rows.every((row) => row.note?.includes("Voorlopig"))).toBe(true);
  });
});