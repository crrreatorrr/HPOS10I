// `npm ci && npm run check` works on a clean checkout: every package the node scripts under
// tools/ load (smoke test, hub e2e, clip recorder) is a declared, pinned dependency (HPOS-014).

import { readdirSync, readFileSync, statSync } from 'node:fs';
import { builtinModules } from 'node:module';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const ROOT = resolve(__dirname, '../..');

function scripts(dir: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) out.push(...scripts(p));
    else if (/\.(mjs|js|ts)$/.test(name) && !name.endsWith('.d.mts')) out.push(p);
  }
  return out;
}

function barePackages(src: string): string[] {
  const found = new Set<string>();
  const re = /(?:from\s+|require\(\s*|import\(\s*)['"]([^'"./][^'"]*)['"]/g;
  for (const m of src.matchAll(re)) {
    const spec = m[1]!;
    if (spec.startsWith('node:') || builtinModules.includes(spec) || spec.startsWith('@hub-sdk')) continue;
    found.add(spec.startsWith('@') ? spec.split('/').slice(0, 2).join('/') : spec.split('/')[0]!);
  }
  return [...found];
}

describe('tool dependencies', () => {
  const pkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')) as {
    dependencies?: Record<string, string>;
    devDependencies?: Record<string, string>;
  };
  const declared = { ...pkg.dependencies, ...pkg.devDependencies };

  it('every package a tools/ script loads is declared with an exact version', () => {
    const missing: string[] = [];
    for (const file of scripts(join(ROOT, 'tools'))) {
      for (const name of barePackages(readFileSync(file, 'utf8'))) {
        const version = declared[name];
        if (!version || !/^\d+\.\d+\.\d+$/.test(version)) missing.push(`${name} (${file.slice(ROOT.length + 1)}): ${version ?? 'not declared'}`);
      }
    }
    expect(missing).toEqual([]);
  });

  it('the CI browser install matches the declared Playwright', () => {
    const ci = readFileSync(join(ROOT, '.github/workflows/web.yml'), 'utf8');
    const pinned = ci.match(/PLAYWRIGHT_VERSION:\s*"([^"]+)"/)?.[1];
    if (pinned !== undefined) expect(pinned).toBe(declared.playwright);
    expect(ci).not.toMatch(/npm install --no-save "?playwright/);
  });
});
