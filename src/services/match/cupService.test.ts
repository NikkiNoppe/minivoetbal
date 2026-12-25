import { beforeEach, describe, expect, it, vi } from "vitest";

const { fetchMatchesForSessionMock, rpcMock } = vi.hoisted(() => ({
  fetchMatchesForSessionMock: vi.fn(),
  rpcMock: vi.fn(),
}));

vi.mock("@/integrations/supabase/client", () => ({
  supabase: { rpc: rpcMock },
}));

vi.mock("@/services/core/matchesSessionBulk", () => ({
  bulkInsertMatchesForSession: vi.fn(),
  fetchMatchesForSession: fetchMatchesForSessionMock,
}));

vi.mock("@/lib/authSession", () => ({
  getRpcSessionArgs: () => ({ p_session_token: "test-token" }),
}));

vi.mock("@/services/core/teamService", () => ({
  teamService: {
    getPublicTeamMap: vi.fn(async () => new Map([
      [18, "Minivoetbalhappening"],
      [17, "MVC TD Decor"],
    ])),
  },
}));

import { bekerService } from "./cupService";

const voorronde = {
  match_id: 2537,
  unique_number: "VR-1",
  home_team_id: 18,
  away_team_id: 17,
  home_score: 4,
  away_score: 2,
};

const achtsteFinale = {
  match_id: 2539,
  unique_number: "1/8-8",
  home_team_id: 12,
  away_team_id: null,
};

const cupMatches = [
  voorronde,
  ...Array.from({ length: 8 }, (_, index) =>
    index === 7
      ? achtsteFinale
      : { match_id: 2538 + index, unique_number: `1/8-${index + 1}` },
  ),
];

describe("bekerdoorstroming vanuit de voorronde", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    rpcMock.mockResolvedValue({ data: { success: true }, error: null });
    fetchMatchesForSessionMock.mockImplementation(async (filters: {
      match_id?: number;
      unique_number?: string;
      is_cup_match?: boolean;
    }) => {
      if (filters.match_id === 2537) return [voorronde];
      if (filters.unique_number === "VR-1") return [voorronde];
      if (filters.unique_number === "1/8-8") return [achtsteFinale];
      if (filters.is_cup_match) return cupMatches;
      return [];
    });
  });

  it("zet de VR-1-winnaar in het vrije away-slot van 1/8-8", async () => {
    const result = await bekerService.updateAdvancement("VR-1", 18, "Volgende ronde");

    expect(result.success).toBe(true);
    expect(rpcMock).toHaveBeenCalledWith("update_match_for_session", {
      p_session_token: "test-token",
      p_match_id: 2539,
      p_update_data: { away_team_id: 18 },
    });
  });

  it("laat een gelijkspel voor handmatige opvolging", async () => {
    fetchMatchesForSessionMock.mockImplementation(async (filters: { match_id?: number }) =>
      filters.match_id === 2537
        ? [{ ...voorronde, home_score: 2, away_score: 2 }]
        : [],
    );

    const result = await bekerService.autoAdvanceWinner(2537);

    expect(result.success).toBe(false);
    expect(result.message).toContain("Gelijkspel");
    expect(rpcMock).not.toHaveBeenCalled();
  });
});

describe("Kuurnse kwartfinales, halve finales en finale", () => {
  const matches = [
    { match_id: 2392, unique_number: "1/8-1", home_team_id: 31, away_team_id: 36, home_score: 0, away_score: 10 },
    { match_id: 2397, unique_number: "1/8-2", home_team_id: 20, away_team_id: 32, home_score: 18, away_score: 7 },
    { match_id: 2390, unique_number: "1/8-3", home_team_id: 21, away_team_id: 30, home_score: 8, away_score: 4 },
    { match_id: 2391, unique_number: "1/8-4", home_team_id: 24, away_team_id: 27, home_score: 1, away_score: 3 },
    { match_id: 2396, unique_number: "1/8-5", home_team_id: 22, away_team_id: 25, home_score: 2, away_score: 7 },
    { match_id: 2393, unique_number: "1/8-6", home_team_id: 19, away_team_id: 39, home_score: 6, away_score: 5 },
    { match_id: 2394, unique_number: "1/8-7", home_team_id: 34, away_team_id: 38, home_score: 8, away_score: 2 },
    { match_id: 2395, unique_number: "1/8-8", home_team_id: 41, away_team_id: 23, home_score: 6, away_score: 5 },
    ...Array.from({ length: 4 }, (_, i) => ({ match_id: 3000 + i, unique_number: `KF-${i + 1}`, home_team_id: 50 + 2 * i, away_team_id: 51 + 2 * i, home_score: 4, away_score: 2 })),
    { match_id: 4000, unique_number: "HF-1", home_team_id: 50, away_team_id: 52, home_score: 4, away_score: 2 },
    { match_id: 4001, unique_number: "HF-2", home_team_id: 54, away_team_id: 56, home_score: 2, away_score: 4 },
    { match_id: 5000, unique_number: "FIN", home_team_id: null, away_team_id: null, home_score: null, away_score: null },
  ];

  beforeEach(() => {
    vi.clearAllMocks();
    rpcMock.mockResolvedValue({ data: { success: true }, error: null });
    fetchMatchesForSessionMock.mockImplementation(async (filters: { match_id?: number; unique_number?: string }) => {
      if (filters.match_id != null) return matches.filter((m) => m.match_id === filters.match_id);
      if (filters.unique_number) return matches.filter((m) => m.unique_number === filters.unique_number);
      return matches;
    });
  });

  it.each([
    [2392, 3000, "home_team_id", 36], [2397, 3000, "away_team_id", 20],
    [2390, 3001, "home_team_id", 21], [2391, 3001, "away_team_id", 27],
    [2396, 3002, "home_team_id", 25], [2393, 3002, "away_team_id", 19],
    [2394, 3003, "home_team_id", 34], [2395, 3003, "away_team_id", 41],
    [3000, 4000, "home_team_id", 50], [3001, 4000, "away_team_id", 52],
    [3002, 4001, "home_team_id", 54], [3003, 4001, "away_team_id", 56],
    [4000, 5000, "home_team_id", 50], [4001, 5000, "away_team_id", 56],
  ])("zet winnaar van %i in het juiste slot van %i (%s)", async (sourceId, targetId, side, winner) => {
    const result = await bekerService.autoAdvanceWinner(Number(sourceId));
    expect(result.success).toBe(true);
    expect(rpcMock).toHaveBeenCalledWith("update_match_for_session", {
      p_session_token: "test-token",
      p_match_id: targetId,
      p_update_data: { [side]: winner },
    });
    expect(rpcMock).toHaveBeenCalledTimes(1);
  });

  it("past een gewijzigde achtste-finale-winnaar toe in KF in plaats van QF", async () => {
    const result = await bekerService.updateAdvancement("1/8-1", 36, "Kwartfinale");
    expect(result.success).toBe(true);
    expect(rpcMock).toHaveBeenCalledWith("update_match_for_session", {
      p_session_token: "test-token", p_match_id: 3000, p_update_data: { home_team_id: 36 },
    });
  });

  it("laat een gelijkspel in een Kuurnse kwartfinale handmatig opvolgen", async () => {
    fetchMatchesForSessionMock.mockResolvedValue([{ ...matches[8], home_score: 2, away_score: 2 }]);
    const result = await bekerService.autoAdvanceWinner(3000);
    expect(result.success).toBe(false);
    expect(result.message).toContain("Gelijkspel");
    expect(rpcMock).not.toHaveBeenCalled();
  });

  it("toont de juiste winnaarlabels zonder ploegen op te slaan", () => {
    const bracket = bekerService.enrichCupBracketPlaceholders(matches.map((m) => ({
      ...m, home_team_id: null, away_team_id: null, home_team_name: "Te spelen", away_team_name: "Te spelen",
    })));
    expect(bracket.find((m) => m.unique_number === "HF-1")).toMatchObject({ home_team_name: "Winnaar kwartfinale 1", away_team_name: "Winnaar kwartfinale 2" });
    expect(bracket.find((m) => m.unique_number === "HF-2")).toMatchObject({ home_team_name: "Winnaar kwartfinale 3", away_team_name: "Winnaar kwartfinale 4" });
    expect(bracket.find((m) => m.unique_number === "FIN")).toMatchObject({ home_team_name: "Winnaar halve finale 1", away_team_name: "Winnaar halve finale 2" });
    expect(rpcMock).not.toHaveBeenCalled();
  });

  it("behoudt de Harelbeekse QF/SF-codes en thuis-uitvolgorde", () => {
    expect(bekerService.getNextMatchUniqueNumber("1/8-1", [{ unique_number: "QF-1" }])).toBe("QF-1");
    expect(bekerService.shouldBeHomeTeam("1/8-1", 1, "QF-1")).toBe(false);
    expect(bekerService.shouldBeHomeTeam("1/8-2", 2, "QF-1")).toBe(true);
    expect(bekerService.getNextMatchUniqueNumber("QF-3")).toBe("SF-2");
    expect(bekerService.getNextMatchUniqueNumber("SF-1")).toBe("FINAL");
  });
});
