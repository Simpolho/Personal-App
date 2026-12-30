import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { useToday } from './useToday';

beforeEach(() => vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] }));
afterEach(() => vi.useRealTimers());

test('the day turns over at midnight while the app is on screen, night after night', () => {
  vi.setSystemTime(new Date('2026-11-23T23:58:00Z'));
  const { result } = renderHook(() => useToday());
  act(() => void vi.advanceTimersByTime(60_000));
  expect(result.current).toBe('2026-11-23');
  act(() => void vi.advanceTimersByTime(2 * 60_000));
  expect(result.current).toBe('2026-11-24');
  act(() => void vi.advanceTimersByTime(24 * 3_600_000));
  expect(result.current).toBe('2026-11-25');
});
test('it follows local midnight, also in summer and when the clocks change', () => {
  vi.setSystemTime(new Date('2026-07-01T22:59:00Z')); // 23:59 in Lisbon
  const summer = renderHook(() => useToday());
  expect(summer.result.current).toBe('2026-07-01');
  act(() => void vi.advanceTimersByTime(2 * 60_000));
  expect(summer.result.current).toBe('2026-07-02');
  vi.setSystemTime(new Date('2026-10-24T23:30:00Z')); // 00:30 on the 25th, a day of 25 hours
  const autumn = renderHook(() => useToday());
  act(() => void vi.advanceTimersByTime(24 * 3_600_000));
  expect(autumn.result.current).toBe('2026-10-25');
  act(() => void vi.advanceTimersByTime(3_600_000));
  expect(autumn.result.current).toBe('2026-10-26');
});
