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
