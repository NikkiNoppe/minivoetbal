import { describe, expect, it } from "vitest";
import {
  amountToTopUp,
  isSeasonTopUpDeposit,
  seasonTopUpDepositCutoffDate,
} from "./teamCostCategories";
import { getTargetTeamCapital } from "@/config/organizationFinancials";

describe("season top-up deposits", () => {
  it("uses 1 juni van het seizoenseinde als cutoff", () => {
    expect(seasonTopUpDepositCutoffDate(2025)).toBe("2026-06-01");
  });

  it("herkent bijstortingen vanaf 1 juni", () => {
    expect(
      isSeasonTopUpDeposit(
        {
          team_id: 1,
          amount: 516,
          transaction_type: "deposit",
          transaction_date: "2026-06-15",
          cost_settings: { category: "deposit", name: "Storting" },
        },
        2025,
      ),
    ).toBe(true);
  });

  it("laat startkapitaal-stortingen in het begin van het seizoen meetellen", () => {
    expect(
      isSeasonTopUpDeposit(
        {
          team_id: 1,
          amount: 600,
          transaction_type: "deposit",
          transaction_date: "2025-09-02",
          cost_settings: { category: "deposit", name: "Storting" },
        },
        2025,
      ),
    ).toBe(false);
  });
});

describe("doelkapitaal per organisatie", () => {
  it("gebruikt 600 euro voor Harelbeke", () => {
    expect(getTargetTeamCapital("harelbeke")).toBe(600);
  });

  it("gebruikt 625 euro voor Kuurne", () => {
    expect(getTargetTeamCapital("kuurne")).toBe(625);
  });

  it("valt terug op 600 euro bij een onbekende organizatie", () => {
    expect(getTargetTeamCapital(undefined)).toBe(600);
    expect(getTargetTeamCapital("onbekend")).toBe(600);
  });

  it("bereikt het open bedrag met het juiste doelkapitaal", () => {
    expect(amountToTopUp(283.5, getTargetTeamCapital("harelbeke"))).toBe(316.5);
    expect(amountToTopUp(283.5, getTargetTeamCapital("kuurne"))).toBe(341.5);
  });
});
