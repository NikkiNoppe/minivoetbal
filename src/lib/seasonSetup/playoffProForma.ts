/** Voorlopige play-offagenda: posities, nog geen ploegen. PO1 en PO2 wisselen ma/di. */

import type { UnifiedPreviewRow } from "./buildUnifiedPreview";

export type ProFormaSlot = { time: string; venue: string };

export type ProFormaPair = {
  home_position: number;
  away_position: number;
  matchday: number;
};

function addDays(dateStr: string, days: number): string {
  const [year, month, day] = dateStr.slice(0, 10).split("-").map(Number);
  const date = new Date(year, month - 1, day);
  date.setDate(date.getDate() + days);
  const monthText = String(date.getMonth() + 1).padStart(2, "0");
  const dayText = String(date.getDate()).padStart(2, "0");
  return `${date.getFullYear()}-${monthText}-${dayText}`;
}

function placeGroup(input: {
  pairs: ProFormaPair[];
  weeks: string[];
  kind: "Top" | "Bottom";
  primaryOnOddMonday: boolean;
  mondaySlots: ProFormaSlot[];
  tuesdaySlots: ProFormaSlot[];
}): UnifiedPreviewRow[] {
  const matchdays = [...new Set(input.pairs.map((pair) => pair.matchday))].sort((a, b) => a - b);
  const rows: UnifiedPreviewRow[] = [];

  for (const matchday of matchdays) {
    const week = input.weeks[matchday - 1];
    if (!week) continue;
    const odd = matchday % 2 === 1;
    const onMonday = input.primaryOnOddMonday ? odd : !odd;
    const dayOffset = onMonday ? 0 : 1;
    const slots = onMonday ? input.mondaySlots : input.tuesdaySlots;
    const dayLabel = onMonday ? "maandag" : "dinsdag";
    const dayPairs = input.pairs.filter((pair) => pair.matchday === matchday);

    dayPairs.forEach((pair, index) => {
      const slot = slots[index] ?? slots[slots.length - 1];
      rows.push({
        phase: "playoff",
        speeldag: `${input.kind} · speeldag ${matchday} · ${dayLabel}`,
        homeLabel: `Positie ${pair.home_position}`,
        awayLabel: `Positie ${pair.away_position}`,
        match_date: addDays(week, dayOffset),
        match_time: slot?.time?.slice(0, 5),
        venue: slot?.venue,
        note: "Voorlopig: positie, nog geen ploeg. Na de competitie wijst de generator de ploegen toe.",
      });
    });
  }

  return rows;
}

/**
 * Zelfde ritme als vorig seizoen: oneven speeldag PO1 op maandag en PO2 op dinsdag,
 * even speeldag omgekeerd.
 */
export function buildPlayoffProFormaRows(input: {
  weeks: string[];
  topPairs: ProFormaPair[];
  bottomPairs: ProFormaPair[];
  mondaySlots: ProFormaSlot[];
  tuesdaySlots: ProFormaSlot[];
}): UnifiedPreviewRow[] {
  return [
    ...placeGroup({
      pairs: input.topPairs,
      weeks: input.weeks,
      kind: "Top",
      primaryOnOddMonday: true,
      mondaySlots: input.mondaySlots,
      tuesdaySlots: input.tuesdaySlots,
    }),
    ...placeGroup({
      pairs: input.bottomPairs,
      weeks: input.weeks,
      kind: "Bottom",
      primaryOnOddMonday: false,
      mondaySlots: input.mondaySlots,
      tuesdaySlots: input.tuesdaySlots,
    }),
  ];
}
