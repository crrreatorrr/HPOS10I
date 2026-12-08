// Which hub stack `npm run e2e:hub` talks to. Nothing is assumed: the Nakama URL and the
// Postgres behind it are both named explicitly, so a run aimed at one stack can never read
// (or be checked against) another one's database.
//
//   NAKAMA_URL       the Nakama HTTP API, e.g. http://127.0.0.1:7350 (required)
//   and exactly one database target:
//   COMPOSE_PROJECT  a docker compose project running the hub's server/docker-compose.yml
//                    (psql via `docker compose -p <project> -f <file> exec postgres`)
//   PG_CONTAINER     a Postgres container name (psql via `docker exec <container>`)
//   DATABASE_URL     a postgres:// URL (psql on this machine)
//
// resolveHubTarget() refuses a missing or ambiguous target and one whose database cannot be
// the Nakama URL's (a docker database with a remote Nakama, or a DATABASE_URL on another host).
// confirmSameStack() then checks, before any assertion, that the user the run just created
// through NAKAMA_URL is in that database.

const LOOPBACK = new Set(['127.0.0.1', 'localhost', '::1', '[::1]']);

export class HubTargetError extends Error {
  constructor(message) {
    super(message);
    this.name = 'HubTargetError';
  }
}

const USAGE =
  'Name the stack explicitly: NAKAMA_URL=http://127.0.0.1:<port> plus exactly one of ' +
  'COMPOSE_PROJECT=<compose project>, PG_CONTAINER=<postgres container> or DATABASE_URL=postgres://...';

function isLoopback(host) {
  return LOOPBACK.has(host) || /^127\./.test(host);
}

function sameHost(a, b) {
  return a === b || (isLoopback(a) && isLoopback(b));
}

/**
 * The stack from the environment, or a HubTargetError saying what is wrong.
 * `composeFile` is the hub's server/docker-compose.yml (used with COMPOSE_PROJECT).
 */
export function resolveHubTarget(env, composeFile) {
  const nakamaRaw = (env.NAKAMA_URL ?? '').trim();
  if (nakamaRaw === '') throw new HubTargetError(`NAKAMA_URL is not set. ${USAGE}`);
  let nakama;
  try {
    nakama = new URL(nakamaRaw);
  } catch {
    throw new HubTargetError(`NAKAMA_URL is not a URL: ${nakamaRaw}`);
  }
  if (nakama.protocol !== 'http:' && nakama.protocol !== 'https:') {
    throw new HubTargetError(`NAKAMA_URL must be http(s): ${nakamaRaw}`);
  }
  const given = ['COMPOSE_PROJECT', 'PG_CONTAINER', 'DATABASE_URL'].filter((k) => (env[k] ?? '').trim() !== '');
  if (given.length === 0) throw new HubTargetError(`No database target. ${USAGE}`);
  if (given.length > 1) throw new HubTargetError(`More than one database target (${given.join(', ')}): set exactly one.`);
  const nakamaHost = nakama.hostname;
  const kind = given[0];
  const value = env[kind].trim();
  if (kind === 'DATABASE_URL') {
    let db;
    try {
      db = new URL(value);
    } catch {
      throw new HubTargetError('DATABASE_URL is not a URL.');
    }
    if (db.protocol !== 'postgres:' && db.protocol !== 'postgresql:') throw new HubTargetError('DATABASE_URL must be a postgres:// URL.');
    if (!sameHost(db.hostname, nakamaHost)) {
      throw new HubTargetError(`NAKAMA_URL (${nakamaHost}) and DATABASE_URL (${db.hostname}) are on different hosts: they are not one stack.`);
    }
    return { nakamaUrl: nakama.origin, db: { kind: 'url', url: value } };
  }
  // A docker database lives on this machine: its Nakama must too.
  if (!isLoopback(nakamaHost)) {
    throw new HubTargetError(`${kind} is a local docker database but NAKAMA_URL (${nakamaHost}) is not on this machine: they are not one stack.`);
  }
  if (kind === 'COMPOSE_PROJECT') {
    if (!composeFile) throw new HubTargetError('COMPOSE_PROJECT needs the hub compose file (HUB_DIR/server/docker-compose.yml).');
    return { nakamaUrl: nakama.origin, db: { kind: 'compose', project: value, file: composeFile } };
  }
  return { nakamaUrl: nakama.origin, db: { kind: 'container', name: value } };
}

/** The psql command for one query against the target's database: [command, args]. */
export function psqlCommand(target, query) {
  const psql = ['psql', '-U', 'postgres', '-d', 'nakama', '-tAc', query];
  const db = target.db;
  if (db.kind === 'compose') return ['docker', ['compose', '-p', db.project, '-f', db.file, 'exec', '-T', 'postgres', ...psql]];
  if (db.kind === 'container') return ['docker', ['exec', '-i', db.name, ...psql]];
  return ['psql', [db.url, '-tAc', query]];
}

/**
 * Throws a HubTargetError unless the database holds the user the run just created through
 * NAKAMA_URL: then the two are one stack. `sql` runs one query and returns its trimmed output.
 */
export function confirmSameStack(target, userId, sql) {
  if (!/^[0-9a-f-]{36}$/i.test(String(userId))) throw new HubTargetError(`Unexpected user id from Nakama: ${userId}`);
  let found;
  try {
    found = sql(`SELECT count(*) FROM users WHERE id = '${userId}'`);
  } catch (err) {
    throw new HubTargetError(`Could not query the database target: ${err instanceof Error ? err.message : String(err)}`);
  }
  if (String(found).trim() !== '1') {
    const where = target.db.kind === 'compose' ? `compose project ${target.db.project}` : target.db.kind === 'container' ? `container ${target.db.name}` : 'DATABASE_URL';
    throw new HubTargetError(`The user just created through ${target.nakamaUrl} is not in the database (${where}): NAKAMA_URL and the database target are different stacks.`);
  }
}
