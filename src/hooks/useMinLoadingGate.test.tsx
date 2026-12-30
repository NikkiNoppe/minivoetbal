import React, { StrictMode, type ReactNode } from 'react';
import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MAX_LOADING_TIME, MIN_LOADING_TIME, useMinLoadingGate } from './useMinLoadingGate';

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());
const advance = (ms: number) => act(() => vi.advanceTimersByTime(ms));

describe('laadwachter', () => {
  it('houdt snelle resultaten hoogstens tot de minimumduur tegen', () => {
    const { result, rerender } = renderHook(({ waiting }) => useMinLoadingGate(waiting), { initialProps: { waiting: true } });
    advance(100);
    rerender({ waiting: false });
    expect(result.current.minReady).toBe(false);
    advance(MIN_LOADING_TIME - 100);
    expect(result.current.minReady).toBe(true);
  });

  it('behoudt de maximumduur als laden binnen de minimumduur opnieuw begint', () => {
    const { result, rerender } = renderHook(({ waiting }) => useMinLoadingGate(waiting), { initialProps: { waiting: true } });
    advance(50);
    rerender({ waiting: false });
    advance(50);
    rerender({ waiting: true });
    advance(MAX_LOADING_TIME);
    expect(result.current.timedOut).toBe(true);
  });

  it('ruimt een lopende wachttimer op bij verlaten van de pagina', () => {
    const { unmount } = renderHook(() => useMinLoadingGate(true));
    unmount();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('blijft begrensd bij StrictMode-herinitialisatie', () => {
    const wrapper = ({ children }: { children: ReactNode }) => <StrictMode>{children}</StrictMode>;
    const { result } = renderHook(() => useMinLoadingGate(true), { wrapper });
    advance(MAX_LOADING_TIME);
    expect(result.current.timedOut).toBe(true);
  });

  it('geeft een nieuwe laadronde opnieuw een werkende maximumduur', () => {
    const { result, rerender } = renderHook(({ waiting }) => useMinLoadingGate(waiting), { initialProps: { waiting: true } });
    advance(MAX_LOADING_TIME);
    expect(result.current.timedOut).toBe(true);
    rerender({ waiting: false });
    rerender({ waiting: true });
    expect(result.current.timedOut).toBe(false);
    advance(MAX_LOADING_TIME);
    expect(result.current.timedOut).toBe(true);
  });
});
