// Parity check between two capture folders (e.g. the mission walker and walker.ts on the same page).
// usage: npx tsx scripts/looks-copy/runner/parity.ts <capA> <capB> [--cards 5] [--baseline <capA2>]
// --baseline: a second capture made with the same walker as capA; an A-vs-B difference is ignored when the same path
// (array indices written as []) also differs between capA and the baseline. The ignored count is printed per card.
// Compares, card by card over the first N cards: key, every inventory row (inv, inv400, picks, hover, err,
// after-CTA look), picks, hover, err and motion samples. Ignores wall-clock numbers (t, at, ms, first, last
// when they are numbers or number lists, e.g. picks.at[]), network, frames timing and jpg bytes. Exits 1 if any card differs.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

/* eslint-disable @typescript-eslint/no-explicit-any */
const COMPARED = ['key', 'inv400', 'inv', 'invErr', 'picks', 'hover', 'err', 'ctaShot', 'motion', 'emailGate', 'payment'] as const;
const CLOCK = new Set(['t', 'at', 'ms', 'first', 'last']);

const isNums = (v: unknown): boolean => Array.isArray(v) && v.every(e => typeof e === 'number');

/** Collects the paths where a and b differ (clock numbers skipped). */
const gen = (p: string): string => p.replace(/ \(.*$/, '').replace(/\[\d+\]/g, '[]');

export function diff(a: unknown, b: unknown, at: string, outPaths: string[], limit = 8): void {
  if (outPaths.length >= limit) return;
  if (a === b) return;
  if (Array.isArray(a) && Array.isArray(b)) {
    if (a.length !== b.length) outPaths.push(at + ' (length ' + a.length + ' vs ' + b.length + ')');
    for (let i = 0; i < Math.min(a.length, b.length); i++) diff(a[i], b[i], at + '[' + i + ']', outPaths, limit);
    return;
  }
  if (a && b && typeof a === 'object' && typeof b === 'object' && !Array.isArray(a) && !Array.isArray(b)) {
    const ao = a as Record<string, unknown>, bo = b as Record<string, unknown>;
    for (const k of [...new Set([...Object.keys(ao), ...Object.keys(bo)])]) {
      const x = ao[k], y = bo[k];
      if (CLOCK.has(k) && ((typeof x === 'number' && typeof y === 'number') || (isNums(x) && isNums(y)))) continue; // picks.at[] = ms after the tap
      if (!(k in ao)) { outPaths.push(at + '.' + k + ' (only in B)'); continue; }
      if (!(k in bo)) { outPaths.push(at + '.' + k + ' (only in A)'); continue; }
      diff(x, y, at + '.' + k, outPaths, limit);
      if (outPaths.length >= limit) return;
    }
    return;
  }
  outPaths.push(at + ' (' + JSON.stringify(a)?.slice(0, 60) + ' vs ' + JSON.stringify(b)?.slice(0, 60) + ')');
}

const cardPaths = (ca: any, cb: any, limit: number): string[] => {
  const paths: string[] = [];
  for (const k of COMPARED) {
    if (!(k in ca) && !(k in cb)) continue;
    if (!(k in ca) || !(k in cb)) { paths.push(k + ' (only in ' + (k in ca ? 'A' : 'B') + ')'); continue; }
    diff(ca[k], cb[k], k, paths, limit);
  }
  return paths;
};

export function compareCaptures(capA: string, capB: string, n: number, baseline?: string): { equal: number; counted: number; lines: string[] } {
  const A = JSON.parse(readFileSync(join(capA, 'cards.json'), 'utf8')), B = JSON.parse(readFileSync(join(capB, 'cards.json'), 'utf8'));
  const A2 = baseline ? JSON.parse(readFileSync(join(baseline, 'cards.json'), 'utf8')) : null;
  const lines: string[] = []; let equal = 0, counted = 0;
  for (let i = 0; i < n; i++) {
    const nn = String(i + 1).padStart(3, '0');
    const ca: any = A.cards[i], cb: any = B.cards[i];
    if (!ca && !cb) { lines.push('card ' + nn + ' missing in both: not counted'); continue; } // ponytail: an absent card proves nothing
    counted++;
    if (!ca || !cb) { lines.push('card ' + nn + ' differs: only in ' + (ca ? 'A' : 'B')); continue; }
    let paths: string[]; let note = '';
    if (!A2) paths = cardPaths(ca, cb, 8);
    else {
      const c2: any = A2.cards[i];
      const noise = new Set(c2 ? cardPaths(ca, c2, Infinity).map(gen) : []);
      const all = cardPaths(ca, cb, Infinity);
      paths = all.filter(x => !noise.has(gen(x)));
      note = ' (' + (all.length - paths.length) + ' ignored: also differ in baseline)';
      paths = paths.slice(0, 8);
    }
    if (paths.length) lines.push('card ' + nn + ' differs: ' + paths.join('; ') + note); else { equal++; lines.push('card ' + nn + ' equal' + note); }
  }
  return { equal, counted, lines };
}

function main(argv: string[]): void {
  const pos: string[] = []; let n = 5; let baseline: string | undefined;
  for (let i = 0; i < argv.length; i++) { if (argv[i] === '--cards') n = +(argv[++i] || 5); else if (argv[i] === '--baseline') baseline = argv[++i] ?? ''; else pos.push(argv[i]!); }
  const [capA, capB] = pos;
  if (!capA || !capB || !(n > 0)) { console.error('usage: parity.ts <capA> <capB> [--cards 5]'); process.exit(2); }
  if (baseline === '') { console.error('--baseline needs a folder'); process.exit(2); }
  const r = compareCaptures(capA, capB, n, baseline);
  for (const l of r.lines) console.log(l);
  console.log('parity: ' + r.equal + ' of ' + r.counted + ' cards equal' + (r.counted < n ? ' (' + (n - r.counted) + ' of the first ' + n + ' missing in both: not counted)' : ''));
  process.exit(r.counted === n && r.equal === n ? 0 : 1);
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main(process.argv.slice(2));
