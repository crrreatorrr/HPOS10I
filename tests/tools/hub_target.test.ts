// `npm run e2e:hub` must name its stack: the Nakama URL and the database behind it, explicitly,
// and refuse when they cannot be one stack (HPOS-ON-009). The e2e itself is never run here.

import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { confirmSameStack, HubTargetError, psqlCommand, resolveHubTarget } from '../../tools/e2e/hub_target.mjs';

const ROOT = resolve(__dirname, '../..');
const COMPOSE = '/hub/server/docker-compose.yml';
const UID = '0b5f3c1e-8a4d-4c1b-9e2f-1a2b3c4d5e6f';

const refuses = (env: Record<string, string>, pattern: RegExp) => {
  expect(() => resolveHubTarget(env, COMPOSE)).toThrow(HubTargetError);
  expect(() => resolveHubTarget(env, COMPOSE)).toThrow(pattern);
};

describe('resolveHubTarget', () => {
  it('refuses without NAKAMA_URL: there is no default port', () => {
    refuses({}, /NAKAMA_URL is not set/);
    refuses({ COMPOSE_PROJECT: 'qa-hub' }, /NAKAMA_URL is not set/);
  });

  it('refuses without a database target, or with more than one', () => {
    refuses({ NAKAMA_URL: 'http://127.0.0.1:5341' }, /No database target/);
    refuses({ NAKAMA_URL: 'http://127.0.0.1:5341', COMPOSE_PROJECT: 'qa-hub', PG_CONTAINER: 'qa-hub-postgres-1' }, /More than one/);
    refuses({ NAKAMA_URL: 'http://127.0.0.1:5341', PG_CONTAINER: 'x', DATABASE_URL: 'postgres://u@127.0.0.1:5342/nakama' }, /More than one/);
  });

  it('refuses a Nakama URL and a database that cannot be one stack', () => {
    refuses({ NAKAMA_URL: 'https://hub.example.org', COMPOSE_PROJECT: 'qa-hub' }, /not one stack/);
    refuses({ NAKAMA_URL: 'https://hub.example.org', PG_CONTAINER: 'qa-hub-postgres-1' }, /not one stack/);
    refuses({ NAKAMA_URL: 'http://127.0.0.1:5341', DATABASE_URL: 'postgres://u@db.example.org/nakama' }, /different hosts/);
    refuses({ NAKAMA_URL: 'ftp://127.0.0.1:5341', COMPOSE_PROJECT: 'qa-hub' }, /http/);
    refuses({ NAKAMA_URL: 'http://127.0.0.1:5341', DATABASE_URL: 'mysql://127.0.0.1/nakama' }, /postgres/);
  });

  it('takes each explicit target, and psql goes to that target only', () => {
    const compose = resolveHubTarget({ NAKAMA_URL: 'http://127.0.0.1:5341/', COMPOSE_PROJECT: 'qa-hub' }, COMPOSE);
    expect(compose).toEqual({ nakamaUrl: 'http://127.0.0.1:5341', db: { kind: 'compose', project: 'qa-hub', file: COMPOSE } });
    const [cmd, args] = psqlCommand(compose, 'SELECT 1');
    expect(cmd).toBe('docker');
    expect(args.slice(0, 5)).toEqual(['compose', '-p', 'qa-hub', '-f', COMPOSE]);
    expect(args.at(-1)).toBe('SELECT 1');

    const container = resolveHubTarget({ NAKAMA_URL: 'http://localhost:5341', PG_CONTAINER: 'qa-hub-postgres-1' });
    expect(psqlCommand(container, 'SELECT 1')).toEqual(['docker', ['exec', '-i', 'qa-hub-postgres-1', 'psql', '-U', 'postgres', '-d', 'nakama', '-tAc', 'SELECT 1']]);

    const url = resolveHubTarget({ NAKAMA_URL: 'http://127.0.0.1:5341', DATABASE_URL: 'postgres://u:p@localhost:5342/nakama' });
    expect(psqlCommand(url, 'SELECT 1')).toEqual(['psql', ['postgres://u:p@localhost:5342/nakama', '-tAc', 'SELECT 1']]);
  });
});

describe('confirmSameStack', () => {
  const target = resolveHubTarget({ NAKAMA_URL: 'http://127.0.0.1:5341', COMPOSE_PROJECT: 'qa-hub' }, COMPOSE);

  it('passes when the user created through NAKAMA_URL is in the database', () => {
    const queries: string[] = [];
    confirmSameStack(target, UID, (q) => (queries.push(q), '1'));
    expect(queries).toEqual([`SELECT count(*) FROM users WHERE id = '${UID}'`]);
  });

  it('refuses when it is not (another stack\'s database), or the query fails', () => {
    expect(() => confirmSameStack(target, UID, () => '0')).toThrow(/different stacks/);
    expect(() => confirmSameStack(target, UID, () => { throw new Error('no such container'); })).toThrow(/Could not query/);
    expect(() => confirmSameStack(target, "x'; DROP TABLE users; --", () => '1')).toThrow(/Unexpected user id/);
  });
});

describe('the e2e script', () => {
  it('checks the target before it builds, loads Playwright or reaches any server', () => {
    const src = readFileSync(join(ROOT, 'tools/e2e/hub_e2e.mjs'), 'utf8');
    expect(src).not.toMatch(/NAKAMA_URL \?\?/);
    const resolved = src.indexOf('resolveHubTarget(');
    expect(resolved).toBeGreaterThan(-1);
    for (const later of ["require('playwright')", 'spawnSync(', 'await fetch(', 'execFileSync(']) {
      const at = src.indexOf(later);
      expect(at, later).toBeGreaterThan(resolved);
    }
    expect(src.indexOf('confirmSameStack(')).toBeGreaterThan(src.indexOf('userId ='));
  });

  it('exits with the refusal when no database target is named', () => {
    // Port 5341 has nothing listening; the script must stop before using it anyway.
    const hub = mkdtempSync(join(tmpdir(), 'hpos-hub-target-'));
    mkdirSync(join(hub, 'server'));
    writeFileSync(join(hub, 'server/.env'), 'NAKAMA_SERVER_KEY=test\n');
    const env: Record<string, string> = { PATH: process.env.PATH ?? '', HOME: process.env.HOME ?? '', HUB_DIR: hub, NAKAMA_URL: 'http://127.0.0.1:5341' };
    const run = spawnSync(process.execPath, [join(ROOT, 'tools/e2e/hub_e2e.mjs')], { cwd: ROOT, env, encoding: 'utf8', timeout: 20_000 });
    expect(run.stderr).toMatch(/No database target/);
    expect(run.status).toBe(2);
  });
});
