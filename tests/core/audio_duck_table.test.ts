// The duck table in docs/audio/SOUND_ARCHITECTURE.md §2.10 against audio/sound_manifest.json:
// every row names a manifest entry with the same `duck`, and every entry with a `duck` has a row.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

interface Row {
  id: string;
  db: string;
  holdMs: string;
}

type Duck = 'impact' | 'voice' | { db: number; holdMs?: number; ms?: number } | null | undefined;

const DOC = readFileSync('docs/audio/SOUND_ARCHITECTURE.md', 'utf8');
const MANIFEST = JSON.parse(readFileSync('audio/sound_manifest.json', 'utf8')) as { sounds: { id: string; duck?: Duck }[] };

/** The rows between the duck-table markers (header and separator skipped). */
function duckRows(doc: string): Row[] {
  const start = doc.indexOf('<!-- duck-table:start -->');
  const end = doc.indexOf('<!-- duck-table:end -->');
  if (start < 0 || end < start) throw new Error('duck table markers not found');
  const lines = doc
    .slice(start, end)
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l.startsWith('|'));
  const cells = lines.map((l) =>
    l
      .slice(1, l.endsWith('|') ? -1 : undefined)
      .split('|')
      .map((c) => c.trim()),
  );
  expect(cells[0]).toEqual(['id', 'db', 'holdMs']);
  expect(cells[1]!.every((c) => /^:?-+:?$/.test(c))).toBe(true);
  return cells.slice(2).map(([id, db, holdMs]) => ({ id: id!, db: db!, holdMs: holdMs! }));
}

/** A manifest `duck` in the table's spelling: db as a number or the word, holdMs or "—". */
function spell(d: Duck): { db: string; holdMs: string } | null {
  if (d === 'impact' || d === 'voice') return { db: d, holdMs: '—' };
  if (!d || typeof d !== 'object') return null;
  const hold = d.holdMs ?? d.ms;
  return { db: String(d.db), holdMs: hold === undefined ? '—' : String(hold) };
}

describe('duck table (SOUND_ARCHITECTURE.md §2.10)', () => {
  const rows = duckRows(DOC);
  const byId = new Map(MANIFEST.sounds.map((s) => [s.id, s]));

  it('has rows, each id once', () => {
    expect(rows.length).toBeGreaterThan(0);
    const ids = rows.map((r) => r.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('every row is a manifest entry with the same duck', () => {
    const wrong: string[] = [];
    for (const r of rows) {
      const e = byId.get(r.id);
      if (!e) {
        wrong.push(`${r.id}: not in the manifest`);
        continue;
      }
      const got = spell(e.duck);
      // Numbers compare as numbers so "-4" and "-4.0" agree; the words compare as text.
      const same = (a: string, b: string) => (Number.isFinite(Number(a)) && Number.isFinite(Number(b)) ? Number(a) === Number(b) : a === b);
      if (!got) wrong.push(`${r.id}: the manifest has no duck`);
      else if (!same(got.db, r.db) || !same(got.holdMs, r.holdMs)) {
        wrong.push(`${r.id}: table ${r.db}/${r.holdMs}, manifest ${got.db}/${got.holdMs}`);
      }
    }
    expect(wrong).toEqual([]);
  });

  it('every manifest entry with a duck has a row', () => {
    const listed = new Set(rows.map((r) => r.id));
    const missing = MANIFEST.sounds.filter((s) => spell(s.duck) !== null && !listed.has(s.id)).map((s) => s.id);
    expect(missing).toEqual([]);
  });
});
