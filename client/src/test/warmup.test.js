import { afterEach, describe, expect, it, vi } from 'vitest';
import { wakeApi } from '../lib/warmup.js';

afterEach(() => vi.unstubAllGlobals());

describe('wakeApi', () => {
  it('asks the real API for /health once, without waiting for it', () => {
    vi.stubGlobal('__VT_MOCK__', false);
    const fetchSpy = vi.fn(() => Promise.resolve({}));
    vi.stubGlobal('fetch', fetchSpy);
    expect(wakeApi()).toBe(true);
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    expect(fetchSpy.mock.calls[0][0]).toMatch(/\/health$/);
  });

  it('does nothing in the in-browser mock build', () => {
    vi.stubGlobal('__VT_MOCK__', true);
    const fetchSpy = vi.fn();
    vi.stubGlobal('fetch', fetchSpy);
    expect(wakeApi()).toBe(false);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('swallows a network failure', async () => {
    vi.stubGlobal('__VT_MOCK__', false);
    vi.stubGlobal('fetch', () => Promise.reject(new Error('offline')));
    expect(() => wakeApi()).not.toThrow();
    await Promise.resolve();
  });
});
