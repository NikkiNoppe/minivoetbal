import React, { type ReactNode } from 'react';
import { act, renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useUserProfile } from './useUserProfile';

const mocks = vi.hoisted(() => ({
  auth: { user: { id: 12, username: 'Manager', role: 'player_manager', email: '' }, authContextReady: true },
  scope: { organizationId: 1, orgQueryEnabled: true },
  fetch: vi.fn(),
  token: vi.fn(() => 'test-session'),
}));
vi.mock('@/hooks/useAuth', () => ({ useAuth: () => mocks.auth }));
vi.mock('@/hooks/useOrganization', () => ({ useOrgQueryScope: () => mocks.scope }));
vi.mock('@/lib/authSession', () => ({ getSessionToken: mocks.token }));
vi.mock('@/services/core/userProfileSessionFetch', () => ({ fetchUserProfileForSession: mocks.fetch }));

const profile = {
  user_id: 12, username: 'Manager', email: '', role: 'player_manager',
  teams: [{ team_id: 3, team_name: 'Testploeg' }], team_users: [],
};
function setup() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>;
  return { client, wrapper };
}
beforeEach(() => {
  vi.clearAllMocks();
  mocks.auth.authContextReady = true;
  mocks.scope = { organizationId: 1, orgQueryEnabled: true };
  mocks.token.mockReturnValue('test-session');
  mocks.fetch.mockResolvedValue(profile);
});
describe('profiel laden zonder lege tussenweergave', () => {
  it.each(['session', 'organization', 'token'])('blijft laden totdat %s klaar is', async (gate) => {
    if (gate === 'session') mocks.auth.authContextReady = false;
    if (gate === 'organization') mocks.scope.orgQueryEnabled = false;
    if (gate === 'token') mocks.token.mockReturnValue(null);
    const { client, wrapper } = setup();
    const { result, rerender, unmount } = renderHook(useUserProfile, { wrapper });
    expect(result.current.isLoading).toBe(true);
    expect(mocks.fetch).not.toHaveBeenCalled();
    mocks.auth.authContextReady = true;
    mocks.scope.orgQueryEnabled = true;
    mocks.token.mockReturnValue('test-session');
    rerender();
    await waitFor(() => expect(result.current.profileData.teams[0]?.team_name).toBe('Testploeg'));
    expect(result.current.isLoading).toBe(false);
    unmount(); client.clear();
  });
  it('houdt geladen gegevens zichtbaar tijdens vernieuwen', async () => {
    const { client, wrapper } = setup();
    const { result, unmount } = renderHook(useUserProfile, { wrapper });
    await waitFor(() => expect(result.current.profileData.teams).toHaveLength(1));
    let finish: (value: typeof profile) => void;
    mocks.fetch.mockImplementationOnce(() => new Promise((resolve) => { finish = resolve; }));
    act(() => { void client.invalidateQueries({ queryKey: ['userProfile'] }); });
    await waitFor(() => expect(result.current.isFetching).toBe(true));
    expect(result.current.isLoading).toBe(false);
    expect(result.current.profileData.teams[0].team_name).toBe('Testploeg');
    await act(async () => finish(profile));
    unmount(); client.clear();
  });
  it('toont geen ploeg van de andere organisatie tijdens het wisselen', async () => {
    const { client, wrapper } = setup();
    const { result, rerender, unmount } = renderHook(useUserProfile, { wrapper });
    await waitFor(() => expect(result.current.profileData.teams).toHaveLength(1));
    let finish: (value: typeof profile) => void;
    mocks.fetch.mockImplementationOnce(() => new Promise((resolve) => { finish = resolve; }));
    mocks.scope.organizationId = 2;
    rerender();
    expect(result.current.isLoading).toBe(true);
    expect(result.current.profileData.teams).toHaveLength(0);
    await act(async () => finish({ ...profile, teams: [{ team_id: 8, team_name: 'Kuurnse testploeg' }] }));
    await waitFor(() => expect(result.current.profileData.teams[0]?.team_name).toBe('Kuurnse testploeg'));
    unmount(); client.clear();
  });
});
