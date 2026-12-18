import { unzipSync, strFromU8 } from "fflate";
import { describe, expect, it } from "vitest";
import {
  buildPlayerRosterExcelBytes,
  parseClubColors,
  type RosterExportPayload,
} from "./playerRosterExcel";

const payload: RosterExportPayload = {
  teams: [
    {
      teamId: 2,
      teamName: "Zebra",
      clubColors: "geel zwart-#FFFF00-#000000",
      players: [
        {
          playerId: 1,
          firstName: "Kim",
          lastName: "Zomer",
          birthDate: "1992-05-06",
          registeredOn: null,
          registeredKnown: false,
          teamSince: null,
          teamSinceKnown: false,
          matchesPlayed: 4,
          yellowCards: 1,
          redCards: 0,
          suspendedMatchesRemaining: 0,
        },
      ],
    },
    {
      teamId: 1,
      teamName: "Alpha & Co",
      clubColors: "blauw-#0072B9",
      players: [
        {
          playerId: 2,
          firstName: "Piet",
          lastName: "Aerts",
          birthDate: "1991-03-04",
          registeredOn: "2026-09-01T00:00:00Z",
          registeredKnown: true,
          teamSince: "2026-09-01T00:00:00Z",
          teamSinceKnown: true,
          matchesPlayed: 2,
          yellowCards: 0,
          redCards: 0,
          suspendedMatchesRemaining: 0,
        },
      ],
    },
  ],
  events: [
    {
      occurredAt: "2026-11-02T18:00:00Z",
      eventType: "deregistered",
      firstName: "Jan",
      lastName: "Bakker",
      birthDate: "1990-01-02",
      fromTeamName: "Alpha & Co",
      teamName: null,
      note: null,
    },
  ],
};

describe("parseClubColors", () => {
  it("leest naam en hex zoals de site ze opslaat", () => {
    expect(parseClubColors("Wit/blauw-#ffffff-#0096ff")).toEqual({
      name: "Wit/blauw",
      hexes: ["FFFFFF", "0096FF"],
    });
  });
});

describe("buildPlayerRosterExcel", () => {
  it("maakt een tabblad per ploeg in de clubkleur, plus mutaties", () => {
    const bytes = buildPlayerRosterExcelBytes(payload, (value) => value.slice(0, 10));
    const unpacked = unzipSync(bytes);
    const workbook = strFromU8(unpacked["xl/workbook.xml"]);
    const styles = strFromU8(unpacked["xl/styles.xml"]);
    const overview = strFromU8(unpacked["xl/worksheets/sheet1.xml"]);
    const mutations = strFromU8(unpacked["xl/worksheets/sheet2.xml"]);
    const alpha = strFromU8(unpacked["xl/worksheets/sheet3.xml"]);
    const zebra = strFromU8(unpacked["xl/worksheets/sheet4.xml"]);

    expect(workbook).toContain('name="Overzicht"');
    expect(workbook).toContain('name="Mutaties"');
    expect(workbook).toContain('name="Alpha &amp; Co"');
    expect(workbook).toContain('name="Zebra"');
    expect(alpha).toContain("Aerts");
    expect(alpha).toContain("2026-09-01");
    expect(alpha).toContain('rgb="FF0072B9"');
    expect(alpha).toContain("<v>2</v>");
    expect(zebra).toContain("Onbekend");
    expect(zebra).toContain('rgb="FFFFFF00"');
    expect(styles).toContain('rgb="FFFFFF00"');
    expect(styles).toContain('rgb="FF1E293B"');
    expect(mutations).toContain("Uitgeschreven");
    expect(mutations).toContain("Bakker");
    expect(overview).toContain("Alpha &amp; Co");
    expect(overview).toContain("<v>4</v>");
  });
});
