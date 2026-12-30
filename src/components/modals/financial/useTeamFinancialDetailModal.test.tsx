import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useTeamFinancialDetailModal } from './useTeamFinancialDetailModal';

const mocks = vi.hoisted(() => ({ query: { data: undefined as unknown, isFetching: true, isLoading: true, isFetched: false, isPlaceholderData: false, isError: false, error: null, refetch: vi.fn() } }));
vi.mock('@tanstack/react-query', () => ({ useQuery: () => mocks.query, useQueryClient: () => ({ getQueryData: vi.fn() }) }));
vi.mock('@/hooks/useOrganization', () => ({ useOrgQueryScope: () => ({ organizationId: 2, orgQueryEnabled: true }) }));
vi.mock('@/services/financial', () => ({ fetchTeamTransactionsByTeamId: vi.fn() }));
beforeEach(() => {
  vi.useFakeTimers();
  mocks.query.data = undefined;
  mocks.query.isFetching = true;
});
afterEach(() => vi.useRealTimers());
const advance = (ms: number) => act(() => vi.advanceTimersByTime(ms));

describe('financieel detail laden', () => {
  it('blijft begrensd als het ophalen binnen de minimumduur opnieuw begint', () => {
    const { result, rerender } = renderHook(() => useTeamFinancialDetailModal(20, true));
    advance(50);
    mocks.query.isFetching = false; rerender();
    advance(50);
    mocks.query.isFetching = true; rerender();
    advance(5000);
    expect(result.current.isListLoading).toBe(false);
    expect(result.current.hasError).toBe(true);
    mocks.query.data = []; mocks.query.isFetching = false; rerender();
    expect(result.current.teamTransactions).toEqual([]);
    expect(result.current.hasError).toBe(false);
  });
  it('ruimt timers op wanneer de modal sluit en laadt opnieuw bij heropenen', () => {
    const { result, rerender } = renderHook(({ open }) => useTeamFinancialDetailModal(20, open), { initialProps: { open: true } });
    advance(50); rerender({ open: false });
    expect(result.current.isListLoading).toBe(false);
    advance(250); expect(vi.getTimerCount()).toBe(0);
    rerender({ open: true });
    expect(result.current.isListLoading).toBe(true);
    advance(5000); expect(result.current.hasError).toBe(true);
  });
});
