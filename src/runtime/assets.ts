// Image loading. Everything is fetched once and cached; `image()` returns
// null until it has loaded (callers draw a placeholder meanwhile), and the
// boot screen awaits `preload()` for what must be ready on the first frame.
// A load that fails (a dropped connection, a server error) is not cached:
// loadImage() tries again at once, and image() (called every frame by draws)
// tries again after IMAGE_RETRY_MS.

/** How long a draw waits after a failed load before fetching that image again. */
export const IMAGE_RETRY_MS = 5000;

const images = new Map<string, HTMLImageElement | null>();
const pending = new Map<string, Promise<HTMLImageElement | null>>();
/** When each URL last failed (Date.now()), for image()'s retry delay. */
const failedAt = new Map<string, number>();

export function loadImage(url: string): Promise<HTMLImageElement | null> {
  const known = pending.get(url);
  if (known) return known;
  if (typeof Image === 'undefined') {
    images.set(url, null);
    const p = Promise.resolve(null);
    pending.set(url, p);
    return p;
  }
  const p = new Promise<HTMLImageElement | null>((resolve) => {
    const img = new Image();
    img.decoding = 'async';
    img.onload = () => {
      images.set(url, img);
      failedAt.delete(url);
      resolve(img);
    };
    img.onerror = () => {
      // Not cached: the next loadImage, or a draw after IMAGE_RETRY_MS, fetches it again.
      pending.delete(url);
      failedAt.set(url, Date.now());
      resolve(null);
    };
    img.src = url;
  });
  pending.set(url, p);
  return p;
}

export function image(url: string | null | undefined): HTMLImageElement | null {
  if (!url) return null;
  const img = images.get(url);
  if (img === undefined && !pending.has(url)) {
    const failed = failedAt.get(url);
    if (failed === undefined || Date.now() - failed >= IMAGE_RETRY_MS) void loadImage(url);
  }
  return img ?? null;
}

export async function preload(urls: readonly string[]): Promise<void> {
  await Promise.all(urls.map((u) => loadImage(u)));
}

/** Preloads `urls`, but waits at most `ms`: images that are late still arrive later. */
export async function preloadWithin(urls: readonly string[], ms: number): Promise<void> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  await Promise.race([preload(urls), new Promise<void>((resolve) => (timer = setTimeout(resolve, ms)))]);
  clearTimeout(timer);
}

/**
 * Waits for all of `loads`; rejects when none of those left finishes for `ms` (a request that never
 * answers). Every one that finishes starts the wait again, so a slow connection is not cut off.
 */
export function allOrStall(loads: readonly Promise<unknown>[], ms: number): Promise<void> {
  return new Promise((resolve, reject) => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const arm = () => {
      clearTimeout(timer);
      timer = setTimeout(() => reject(new Error(`loading stalled: nothing arrived for ${ms / 1000} s`)), ms);
    };
    arm();
    Promise.all(loads.map((p) => p.then(arm))).then(
      () => {
        clearTimeout(timer);
        resolve();
      },
      (err: unknown) => {
        clearTimeout(timer);
        reject(err);
      },
    );
  });
}

/** Every PNG under assets/ (hashed URLs), keyed by repository path ("/assets/sprites/..."). */
export const ASSET_URLS = import.meta.glob(['/assets/**/*.png'], {
  query: '?url',
  import: 'default',
  eager: true,
}) as Record<string, string>;

/** URL of an asset by repository path ("assets/sprites/common/emerald/emerald.png"), or null. */
export function assetUrl(path: string): string | null {
  const key = path.startsWith('/') ? path : `/${path}`;
  return ASSET_URLS[key] ?? null;
}

/** The image for an asset path, or null until loaded / when missing. */
export function assetImage(path: string): HTMLImageElement | null {
  return image(assetUrl(path));
}

export function assetExists(path: string): boolean {
  return assetUrl(path) !== null;
}
