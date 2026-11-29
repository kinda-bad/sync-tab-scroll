import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { get } from 'svelte/store';
import { toastStore } from './toast-store';

describe('toastStore', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('push appends a toast with an incrementing id', () => {
    const before = get(toastStore).length;
    toastStore.push('first');
    toastStore.push('second');
    const toasts = get(toastStore).slice(before);
    expect(toasts.map((t) => t.message)).toEqual(['first', 'second']);
    expect(toasts[1].id).toBeGreaterThan(toasts[0].id);
  });

  it('auto-removes a toast 5000ms after it was pushed', () => {
    toastStore.push('temporary');
    expect(get(toastStore).some((t) => t.message === 'temporary')).toBe(true);

    vi.advanceTimersByTime(5000);

    expect(get(toastStore).some((t) => t.message === 'temporary')).toBe(false);
  });
});

describe('toastStore keyed toasts (session-toasts.ts)', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('replaces a toast with the same key in place instead of stacking it', () => {
    toastStore.push('Bob is ready', { key: 'readiness' });
    const before = get(toastStore).length;
    toastStore.push('2 of 3 ready', { key: 'readiness' });
    const toasts = get(toastStore);
    expect(toasts.length).toBe(before);
    expect(toasts.filter((t) => t.key === 'readiness').map((t) => t.message)).toEqual(['2 of 3 ready']);
  });

  it('restarts the timer of a replaced toast and honors a custom duration', () => {
    toastStore.push('first', { key: 'k', durationMs: 3000 });
    vi.advanceTimersByTime(2000);
    toastStore.push('second', { key: 'k', durationMs: 3000 });
    vi.advanceTimersByTime(2000);
    expect(get(toastStore).some((t) => t.message === 'second')).toBe(true);
    vi.advanceTimersByTime(1000);
    expect(get(toastStore).some((t) => t.key === 'k')).toBe(false);
  });
});
