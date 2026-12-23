import { defineConfig } from 'vite';
import { fileURLToPath } from 'node:url';
import { execSync } from 'node:child_process';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import type { Plugin } from 'vite';
import { packLevelJson } from './src/levels/common/cell_codec';

// Build-time settings, the same names CI already uses:
//   HPOS_BASE_PATH          public path the build is served from ('' = relative, works anywhere)
//   HPOS_HUB_URL            absolute hub page for Exit to Hub (default /hub/)
//   HPOS_NAKAMA_SERVER_KEY  Nakama client server key (empty: Nakama's stock key under vite dev or
//                           on a loopback host, else no hub session; see src/hub/server_key.ts).
//                           A build with a key fails if a practice value is left in its output.
//   HPOS_TEST_BUILD=1       keep the test hooks (window.hpos and the ?scene/?zone/?inputs/?dev URL
//                           options) in a built bundle. Only the smoke and e2e tests set it, for
//                           their own throwaway builds; production builds never have the hooks.
//                           `vite` (dev server) always has them.
function basePath(): string {
  const raw = (process.env.HPOS_BASE_PATH ?? '').trim();
  if (raw === '') return './';
  return raw.endsWith('/') ? raw : `${raw}/`;
}

function buildId(): string {
  if (process.env.GITHUB_SHA) return process.env.GITHUB_SHA.slice(0, 12);
  try {
    return execSync('git rev-parse --short=12 HEAD', { encoding: 'utf8' }).trim();
  } catch {
    return 'dev';
  }
}

const SERVER_KEY = (process.env.HPOS_NAKAMA_SERVER_KEY ?? '').trim();

// The hub refuses to publish a build holding any of these: keep it the same list as DEV_VALUES in
// metaverse-hub's deploy/scripts/check-dist-secrets.sh.
const DEV_VALUES = [
  'defaultkey', 'localdb', 'localhttpkey', 'defaulthttpkey', 'defaultencryptionkey',
  'defaultrefreshencryptionkey', 'dev-ticket-hmac-key', 'dev-recovery-pepper', 'dev-audit-key',
];

/** A build that is given a server key is a release: fail it if any written file holds a practice value. */
function refuseDevValues(): Plugin {
  return {
    name: 'hpos-refuse-dev-values',
    apply: 'build',
    writeBundle({ dir }) {
      if (!SERVER_KEY || !dir) return;
      const hits: string[] = [];
      for (const file of readdirSync(dir, { recursive: true, encoding: 'utf8' })) {
        const path = join(dir, file);
        if (!statSync(path).isFile()) continue;
        const data = readFileSync(path);
        const found = DEV_VALUES.filter((value) => data.includes(value));
        if (found.length) hits.push(`${file}: ${found.join(', ')}`);
      }
      if (hits.length) this.error(`practice values in a build with a server key:\n${hits.join('\n')}`);
    },
  };
}

/** Level JSON ships with its tile cells delta-encoded (src/levels/common/cell_codec.ts). */
function packLevels(): Plugin {
  const level = /\/src\/levels\/data\/(?!tilesets\/)[^?]+\.json$/;
  return {
    name: 'hpos-pack-levels',
    enforce: 'pre',
    transform(code, id) {
      if (!level.test(id)) return null;
      return { code: packLevelJson(code), map: null };
    },
  };
}

/**
 * audio/sound_manifest.json ships without its authoring record: `source` (prompts, generation ids)
 * and `triggers` are dropped, the runtime fields stay (src/core/audio_manifest.ts). Vitest reads
 * the full file (vitest.config.ts has no plugins), which the coverage test needs.
 */
function slimSoundManifest(): Plugin {
  const manifest = /\/audio\/sound_manifest\.json$/;
  return {
    name: 'hpos-slim-sound-manifest',
    enforce: 'pre',
    transform(code, id) {
      if (!manifest.test(id.split('?')[0]!)) return null;
      let data: { sounds?: Record<string, unknown>[] };
      try {
        data = JSON.parse(code);
      } catch {
        return null;
      }
      if (Array.isArray(data.sounds)) {
        data.sounds = data.sounds.map((s) => {
          const { source: _source, triggers: _triggers, ...rest } = s;
          return rest;
        });
      }
      return { code: JSON.stringify(data), map: null };
    },
  };
}

export default defineConfig(({ command }) => ({
  plugins: [packLevels(), slimSoundManifest(), refuseDevValues()],
  base: basePath(),
  resolve: {
    alias: {
      '@hub-sdk': fileURLToPath(new URL('./vendor/hub-sdk/dist/index.js', import.meta.url)),
    },
  },
  define: {
    __HUB_URL__: JSON.stringify((process.env.HPOS_HUB_URL ?? '').trim() || '/hub/'),
    __NAKAMA_SERVER_KEY__: JSON.stringify(SERVER_KEY),
    __BUILD_ID__: JSON.stringify(buildId()),
    __HPOS_TEST_HOOKS__: JSON.stringify(command === 'serve' || process.env.HPOS_TEST_BUILD === '1'),
  },
  publicDir: 'public',
  build: {
    outDir: 'build/web',
    emptyOutDir: true,
    target: 'es2022',
    assetsInlineLimit: 0,
    sourcemap: false,
    reportCompressedSize: false,
  },
  server: {
    host: '127.0.0.1',
    port: 5180,
  },
}));
