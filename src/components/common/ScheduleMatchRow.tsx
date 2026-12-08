import React from "react";
import { cn, normalizeVenueName } from "@/lib/utils";
import {
  SCHEDULE_MATCH_GRID,
  SCHEDULE_MATCH_META,
  SCHEDULE_MATCH_NAME,
  SCHEDULE_MATCH_ROW,
  SCHEDULE_MATCH_SCORE,
  SCHEDULE_MATCH_TEAM,
} from "./scheduleControlStyles";

type ScheduleMatchRowProps = {
  home: string;
  away: string;
  homeScore?: number | null;
  awayScore?: number | null;
  showScore: boolean;
  date?: string;
  time?: string;
  location?: string;
};

function TeamLabel({ name, align }: { name: string; align: "left" | "right" }) {
  const mark = "voetbal";
  const at = !name.includes(" ") && name.length > 16 ? name.toLowerCase().indexOf(mark) : -1;
  const cut = at > 0 ? at + mark.length : 0;

  return (
    <div
      className={cn(SCHEDULE_MATCH_NAME, align === "left" ? "text-left" : "text-right", SCHEDULE_MATCH_TEAM)}
      title={name}
    >
      {cut > 0 ? (
        <>
          {name.slice(0, cut)}
          <wbr />
          {name.slice(cut)}
        </>
      ) : (
        name
      )}
    </div>
  );
}

function mobileVenueLabel(location: string): string | null {
  const normalized = normalizeVenueName(location);
  if (normalized === "Harelbeke - Dageraad") return "Harelbeke";
  if (normalized === "Bavikhove - Vlasschaard") return "Bavikhove";
  return null;
}

function VenueLabel({ location }: { location?: string }) {
  if (!location) return null;
  const short = mobileVenueLabel(location);
  if (!short) {
    return <span className="text-right leading-tight">{location}</span>;
  }
  return (
    <span className="text-right leading-tight" title={location}>
      <span className="md:hidden">{short}</span>
      <span className="hidden md:inline">{location}</span>
    </span>
  );
}

const ScheduleMatchRow: React.FC<ScheduleMatchRowProps> = ({
  home,
  away,
  homeScore,
  awayScore,
  showScore,
  date,
  time,
  location,
}) => (
  <div className={SCHEDULE_MATCH_ROW}>
    <div className={cn(SCHEDULE_MATCH_GRID, "items-center")}>
      <TeamLabel name={home} align="left" />
      <div className="text-center text-sm font-bold leading-none tabular-nums">
        {showScore ? (
          <span className={cn("inline-flex items-center justify-center gap-1", SCHEDULE_MATCH_SCORE)}>
            <span className="min-w-[1.15rem]">{homeScore}</span>
            <span aria-hidden="true">-</span>
            <span className="min-w-[1.15rem]">{awayScore}</span>
          </span>
        ) : (
          <span className={cn("font-medium", SCHEDULE_MATCH_META)}>vs</span>
        )}
      </div>
      <TeamLabel name={away} align="right" />
    </div>
    <div className={cn(SCHEDULE_MATCH_GRID, "mt-1 items-baseline text-xs font-medium", SCHEDULE_MATCH_META)}>
      <span className="text-left tabular-nums">{date}</span>
      <span className="text-center tabular-nums">{time || ""}</span>
      <VenueLabel location={location} />
    </div>
  </div>
);

export default React.memo(ScheduleMatchRow);
