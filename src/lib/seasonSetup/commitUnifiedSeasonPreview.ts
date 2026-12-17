/** Bevestig unified preview → schrijf wedstrijden naar DB (sessie-org). */

import { competitionService } from "@/services/match/competitionService";
import { bekerService } from "@/services/match/cupService";
import {
  bulkInsertMatchesForSession,
  fetchMatchesForSession,
} from "@/services/core/matchesSessionBulk";
import { localDateTimeToISO } from "@/lib/dateUtils";
import { setSuperAdminActingOrganization } from "@/services/organization/superAdminOrganizationService";
import { getSuperAdminTenantById } from "@/config/superAdminTenants";
import type {
  UnifiedPlayoffSlot,
  UnifiedSeasonCommitPayload,
  UnifiedSeasonCommitResult,
} from "./commitTypes";

async function insertOpenPlayoffSlots(
  slots: UnifiedPlayoffSlot[],
): Promise<{ success: boolean; message: string }> {
  const stamp = Date.now().toString(36).slice(-4);
  const rows = slots.map((slot, index) => {
    const [year = "", month = "", day = ""] = slot.match_date.slice(0, 10).split("-");
    const time = slot.match_time.replace(":", "").slice(0, 4);
    const unique = `PO${year.slice(2)}${month}${day}${time}${String(index).padStart(3, "0")}${stamp}`;
    return {
      unique_number: unique.slice(0, 32),
      speeldag: slot.speeldag,
      home_team_id: null,
      away_team_id: null,
      home_position: null,
      away_position: null,
      playoff_type: slot.playoffType,
      is_playoff_finalized: false,
      is_playoff_match: true,
      match_date: localDateTimeToISO(slot.match_date, slot.match_time),
      location: slot.venue,
      is_cup_match: false,
      is_submitted: false,
      is_locked: false,
    };
  });
  try {
    const result = await bulkInsertMatchesForSession(rows);
    if (!result?.success) {
      return {
        success: false,
        message: result?.error || "Opslaan van open play-offslots mislukt.",
      };
    }
    return {
      success: true,
      message: `${rows.length} open play-offslots opgeslagen: speeldag, datum, tijd en locatie, zonder thuis- of uitpositie.`,
    };
  } catch (error) {
    const message =
      error instanceof Error
        ? error.message
        : error && typeof error === "object" && "message" in error
          ? String((error as { message: unknown }).message)
          : "Opslaan van open play-offslots mislukt.";
    return { success: false, message };
  }
}

async function ensureActingOrganization(organizationId: number): Promise<{
  ok: boolean;
  message?: string;
}> {
  // SuperAdmin: forceer acting org = UI-tenant (Kuurne=2 / Harelbeke=1).
  // Gewone admin: RPC faalt stil; hun sessie-org blijft leidend.
  await setSuperAdminActingOrganization(organizationId);

  const tenant = getSuperAdminTenantById(organizationId);
  const label = tenant?.name ?? `organisatie ${organizationId}`;

  // Smoke-check: als er al wedstrijden zijn, moeten die bij deze org horen
  // (fetchMatchesForSession filtert op sessie-org).
  try {
    await fetchMatchesForSession({});
  } catch (e) {
    return {
      ok: false,
      message:
        e instanceof Error
          ? e.message
          : `Kon sessie niet verifiëren voor ${label}.`,
    };
  }

  return { ok: true };
}

async function preflightConflicts(payload: UnifiedSeasonCommitPayload): Promise<string | null> {
  const all = await fetchMatchesForSession({});
  const hasCup = all.some((m) => m.is_cup_match);
  const windowStart = payload.playoffIntent?.startDate.slice(0, 10) ?? "";
  const windowEnd = payload.playoffIntent?.endDate.slice(0, 10) ?? "";
  const hasPlayoff = all.some((m) => {
    if (!m.is_playoff_match || !m.match_date || !windowStart) return false;
    const date = String(m.match_date).slice(0, 10);
    return date >= windowStart && date <= windowEnd;
  });
  const hasCompetition = all.some(
    (m) => !m.is_cup_match && !m.is_playoff_match,
  );

  const blockers: string[] = [];
  if (payload.cupPlan?.length && hasCup) {
    blockers.push("beker");
  }
  if (payload.competitionPlan?.length && hasCompetition) {
    blockers.push("competitie");
  }
  if (payload.playoffIntent && hasPlayoff) {
    blockers.push("play-offs");
  }
  if (blockers.length === 0) return null;
  return (
    `Er bestaan al wedstrijden voor: ${blockers.join(", ")}. ` +
    "Sluit eerst het seizoen af via SuperAdmin → Platform → Seizoen afsluiten."
  );
}

/**
 * Schrijft de bewaarde preview-plannen naar de database.
 * Volgorde: beker → competitie → play-offs (zelfde als preview).
 * `organization_id` op rijen komt uit de sessie (niet uit de client-payload).
 */
export async function commitUnifiedSeasonPreview(
  payload: UnifiedSeasonCommitPayload,
): Promise<UnifiedSeasonCommitResult> {
  const results: UnifiedSeasonCommitResult["results"] = {};

  if (
    !payload.cupPlan?.length &&
    !payload.competitionPlan?.length &&
    !payload.playoffIntent
  ) {
    return {
      success: false,
      message: "Geen bevestigbare plannen in de preview.",
      results,
    };
  }

  const orgGuard = await ensureActingOrganization(payload.organizationId);
  if (!orgGuard.ok) {
    return {
      success: false,
      message: orgGuard.message || "Organisatie-sessie kon niet worden gezet.",
      results,
    };
  }

  const conflict = await preflightConflicts(payload);
  if (conflict) {
    return { success: false, message: conflict, results };
  }

  // 1) Beker
  if (payload.cupPlan?.length) {
    const cup = await bekerService.createCupFromPlan(payload.cupPlan);
    results.cup = {
      success: cup.success,
      message: cup.message,
      count: cup.success ? payload.cupPlan.length : 0,
    };
    if (!cup.success) {
      return {
        success: false,
        message: `Beker mislukt: ${cup.message}`,
        results,
      };
    }
  }

  // 2) Competitie
  if (payload.competitionPlan?.length) {
    const competition = await competitionService.createCompetitionFromPlan(
      payload.competitionPlan.map((p) => ({
        ...p,
        home_team_id: p.home_team_id as number,
      })),
    );
    const imported = payload.competitionPlan.filter((p) => p.away_team_id != null)
      .length;
    results.competition = {
      success: competition.success,
      message: competition.message,
      count: competition.success ? imported : 0,
    };
    if (!competition.success) {
      return {
        success: false,
        message: `Competitie mislukt (beker kan al geschreven zijn): ${competition.message}`,
        results,
      };
    }
  }

  // 3) Play-offs. Slots uit de preview: alleen speeldag, datum, tijd en locatie.
  if (payload.playoffIntent) {
    const intent = payload.playoffIntent;
    const slots = intent.slots ?? [];
    if (slots.length === 0) {
      return {
        success: false,
        message: "De preview heeft geen open slots. Vernieuw de preview en sla opnieuw op.",
        results,
      };
    }
    const playoff = await insertOpenPlayoffSlots(slots);
    results.playoff = {
      success: playoff.success,
      message: playoff.message,
      count: playoff.success ? slots.length : 0,
    };
    if (!playoff.success) {
      return {
        success: false,
        message: `Play-offs mislukt (beker/competitie kunnen al geschreven zijn): ${playoff.message}`,
        results,
      };
    }
  }

  const parts: string[] = [];
  if (results.cup?.success) parts.push(`beker (${results.cup.count})`);
  if (results.competition?.success) {
    parts.push(`competitie (${results.competition.count})`);
  }
  if (results.playoff?.success) {
    const openSlots = payload.playoffIntent?.slots?.length ?? 0;
    parts.push(
      openSlots > 0 ? `play-offs (${openSlots} open slots)` : "play-offs (concept)",
    );
  }

  const tenant = getSuperAdminTenantById(payload.organizationId);
  const orgLabel = tenant?.name ?? `org ${payload.organizationId}`;

  return {
    success: true,
    message: `Opgeslagen voor ${orgLabel}: ${parts.join(", ") || "niets"}.`,
    results,
  };
}
