import { DEFAULT_ORGANIZATION_SLUG } from '@/config/organization';

/** Doelkapitaal per team aan seizoensstart, per organisatie. */
const TARGET_TEAM_CAPITAL_BY_SLUG: Record<string, number> = {
  harelbeke: 600,
  kuurne: 625,
};

export const DEFAULT_TARGET_TEAM_CAPITAL = 600;

/** Doelkapitaal voor de huidige organisatie; onbekende slug valt terug op Harelbeke. */
export function getTargetTeamCapital(slug: string | undefined | null): number {
  const normalized = (slug || DEFAULT_ORGANIZATION_SLUG).trim().toLowerCase();
  return TARGET_TEAM_CAPITAL_BY_SLUG[normalized] ?? DEFAULT_TARGET_TEAM_CAPITAL;
}
