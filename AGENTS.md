# Architecture

- Keep open-playoff assignment in `src/lib/playoffs` read-only and deterministic; only session-scoped service actions persist a confirmed preview, so generating a preview never assigns teams.
- Apply and reset playoff assignments atomically through `bulk_manage_matches_for_session`; validate the admin session, active organization and unplayed current-season slots to prevent partial or cross-organization writes.
- Keep per-organization financial amounts in `src/config/organizationFinancials.ts` and resolve them from the active organization slug, so a value change for one site never touches the other.
