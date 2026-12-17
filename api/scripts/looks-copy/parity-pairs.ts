// Parity check: the TS pairing and role mapper give exactly what the evidence-pack scripts gave.
// usage: npx tsx scripts/looks-copy/parity-pairs.ts <evidence dir>
// Finds every capture set cap/<f>-ours-<W> (W = 390 | 1280) that has cap/<f>-orig-<W>/cards.json and
// out/<f>-<W>.json, re-pairs it and compares with the stored pairs; re-maps every inventory row's role
// on both sides and compares with roles.cjs. Exit 1 on any mismatch.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { pairCards } from './pair';
import { roleOf } from './roles';
import type { CaptureCard, InvRow } from './types';

type RoleFn = (row: InvRow, rows: InvRow[]) => { part: string; el: string; key: string };
interface StoredPair { ours: { n: string } | null; orig: { n: string } | null; sim: number }

const ev = process.argv[2];
if (!ev) { console.error('usage: parity-pairs.ts <evidence dir>'); process.exit(2); }
const capDir = join(ev, 'measure', 'cap'), outDir = join(ev, 'measure', 'out');
const refRoleOf = (createRequire(import.meta.url)(join(ev, 'measure', 'roles.cjs')) as { roleOf: RoleFn }).roleOf;
const cards = (dir: string) => (JSON.parse(readFileSync(join(capDir, dir, 'cards.json'), 'utf8')) as { cards: CaptureCard[] }).cards;

let pairsBad = 0, rolesBad = 0, sets = 0;
for (const dir of readdirSync(capDir).sort()) {
  const m = dir.match(/^(.+)-ours-(390|1280)$/);
  if (!m) continue;
  const [, f, w] = m, origDir = `${f}-orig-${w}`, outFile = join(outDir, `${f}-${w}.json`);
  if (!existsSync(join(capDir, origDir, 'cards.json')) || !existsSync(outFile)) continue;
  sets++;
  const ours = cards(dir), orig = cards(origDir);
  const stored = (JSON.parse(readFileSync(outFile, 'utf8')) as { pairs: StoredPair[] }).pairs;
  const got = pairCards(ours, orig).map(([u, o, s]) => [u?.n ?? null, o?.n ?? null, Math.round(s * 100) / 100].join('|'));
  const want = stored.map(p => [p.ours?.n ?? null, p.orig?.n ?? null, p.sim].join('|'));
  let pk = Math.abs(got.length - want.length);
  for (let i = 0; i < Math.min(got.length, want.length); i++) if (got[i] !== want[i]) pk++;
  let rn = 0, rk = 0;
  for (const c of [...ours, ...orig]) for (const inv of [c.inv, c.inv400]) for (const r of inv?.rows ?? []) {
    rn++;
    if (JSON.stringify(roleOf(r, inv!.rows)) !== JSON.stringify(refRoleOf(r, inv!.rows))) rk++;
  }
  console.log(`${f} ${w} pairs ${want.length} mismatched ${pk}, rows ${rn} roles mismatched ${rk}`);
  pairsBad += pk; rolesBad += rk;
}
console.log(`pairs mismatched ${pairsBad}, roles mismatched ${rolesBad}`);
if (pairsBad || rolesBad || !sets) process.exit(1);
