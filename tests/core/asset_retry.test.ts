// Images and font pages that fail once (a dropped connection, a 503) are fetched again
// instead of staying missing for the whole visit, and a font that never loads stops boot
// with the "Something broke / RETRY" panel instead of a game with no text.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/** A stand-in for HTMLImageElement: the first `failures` loads of each URL fail. */
function installImage(failures: number): { tries: Map<string, number> } {
  const tries = new Map<string, number>();
  class FakeImage {
    onload: (() => void) | null = null;
    onerror: (() => void) | null = null;
    decoding = '';
    width = 8;
    height = 8;
    set src(url: string) {
      const n = (tries.get(url) ?? 0) + 1;
      tries.set(url, n);
      queueMicrotask(() => (n <= failures ? this.onerror?.() : this.onload?.()));
    }
  }
  (globalThis as { Image?: unknown }).Image = FakeImage;
  return { tries };
}

beforeEach(() => {
  vi.resetModules();
});

afterEach(() => {
  vi.useRealTimers();
  delete (globalThis as { Image?: unknown }).Image;
});

describe('asset retries', () => {
  it('an image that failed once is fetched again later, not missing for the whole visit', async () => {
    const { tries } = installImage(1);
    vi.useFakeTimers();
    const assets = await import('../../src/runtime/assets');
    expect(await assets.loadImage('a.png')).toBeNull();
    // Drawing asks every frame: it does not hammer the server right away...
    expect(assets.image('a.png')).toBeNull();
    expect(tries.get('a.png')).toBe(1);
    // ...but after the retry delay the next draw fetches it again, and it arrives.
    await vi.advanceTimersByTimeAsync(assets.IMAGE_RETRY_MS);
    expect(assets.image('a.png')).toBeNull();
    await vi.advanceTimersByTimeAsync(0);
    expect(tries.get('a.png')).toBe(2);
    expect(assets.image('a.png')).not.toBeNull();
  });

  it('preload retries a failed image straight away', async () => {
    const { tries } = installImage(1);
    const assets = await import('../../src/runtime/assets');
    expect(await assets.loadImage('b.png')).toBeNull();
    expect(await assets.loadImage('b.png')).not.toBeNull();
    expect(tries.get('b.png')).toBe(2);
  });

  it('a font page that fails once is retried at boot', async () => {
    installImage(1);
    const { Fonts } = await import('../../src/runtime/font');
    await expect(Fonts.load()).resolves.toBeUndefined();
    expect(Fonts.small.isLoaded()).toBe(true);
    expect(Fonts.boldGold.isLoaded()).toBe(true);
  });

  it('a font page that never loads fails boot (the RETRY panel), instead of a game with no text', async () => {
    installImage(1000);
    vi.useFakeTimers();
    const { Fonts } = await import('../../src/runtime/font');
    const done = Fonts.load();
    const settled = expect(done).rejects.toThrow(/font/);
    await vi.advanceTimersByTimeAsync(10_000);
    await settled;
  });
});
