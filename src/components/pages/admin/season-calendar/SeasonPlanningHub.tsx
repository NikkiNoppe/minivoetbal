import React, { Suspense } from "react";
import { PageHeader, SectionCollapsibleCard } from "@/components/layout";
import { CalendarRange } from "lucide-react";
import SeasonCalendarPage from "./SeasonCalendarPage";
import { useOrganization } from "@/hooks/useOrganization";
import { getOrganizationFeatures } from "@/config/organizationFeatures";
const AdminPlayoffPage = React.lazy(() => import("../AdminPlayoffPage"));

/**
 * Seizoensplanning-hub: opzet, kalender, preview en opslaan in één flow.
 * Aparte competitie-/beker-/play-off-tabs zijn vervangen door de unified preview.
 */
const SeasonPlanningHub: React.FC = () => {
  const { organizationSlug } = useOrganization();
  return (
    <div className="space-y-4 sm:space-y-6 animate-slide-up pb-6">
      <PageHeader
        title="Seizoensplanning"
        icon={CalendarRange}
      />
      {getOrganizationFeatures(organizationSlug).playoffs && <SectionCollapsibleCard title="Play-offs beheren">
        <Suspense fallback={<p className="text-sm text-muted-foreground">Play-offs laden…</p>}>
          <AdminPlayoffPage embedded />
        </Suspense>
      </SectionCollapsibleCard>}
      <SeasonCalendarPage embedded />
    </div>
  );
};

export default React.memo(SeasonPlanningHub);
