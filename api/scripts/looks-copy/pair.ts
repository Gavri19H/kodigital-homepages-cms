// Card pairing (ours vs original): word-overlap similarity + a global alignment (DP), ours cut at the
// email card. Port of the evidence-pack pairing; parity-pairs.ts proves it gives the same pairs.

import type { CaptureCard } from './types';

type PairCard = Pick<CaptureCard, 'key' | 'inv' | 'inv400' | 'emailGate'>;

export const norm = (s?: string) => (s || '').toLowerCase().replace(/[^a-z0-9%]+/g, ' ').trim();
const toks = (s: string) => new Set(norm(s).replace(/[0-9]+/g, '').split(' ').filter(w => w.length > 2));
const allText = (c: PairCard) => {
  const inv = c.inv || c.inv400;
  return inv ? inv.rows.filter(r => !r.pseudo).map(r => r.t).filter(Boolean).join(' ') : c.key;
};

export function sim(a: PairCard, b: PairCard): number {
  const A = toks(allText(a)), B = toks(allText(b));
  if (!A.size || !B.size) return 0;
  let i = 0;
  for (const x of A) if (B.has(x)) i++;
  return i / Math.min(A.size, B.size) * 0.5 + i / Math.max(A.size, B.size) * 0.5;
}

// cards up to and including the first email card, with an inventory, consecutive repeats dropped
const real = <C extends PairCard>(cs: C[]) => {
  const e = cs.findIndex(c => c.emailGate);
  return (e >= 0 ? cs.slice(0, e + 1) : cs).filter(c => c.inv || c.inv400).filter((c, i, a) => i === 0 || c.key !== a[i - 1]!.key);
};

export function pairCards<C extends PairCard>(ours: C[], orig: C[]): [C | null, C | null, number][] {
  const A = real(ours), B = real(orig), n = A.length, m = B.length;
  const S = Array.from({ length: n + 1 }, () => new Array<number>(m + 1).fill(0));
  const P = Array.from({ length: n + 1 }, () => new Array<string>(m + 1).fill(''));
  // on ties the diagonal wins, then up, then left
  for (let i = 1; i <= n; i++) for (let j = 1; j <= m; j++) {
    const s = sim(A[i - 1]!, B[j - 1]!);
    let v = S[i - 1]![j - 1]! + (s > 0.4 ? s : -0.5), p = 'd';
    if (S[i - 1]![j]! > v) { v = S[i - 1]![j]!; p = 'u'; }
    if (S[i]![j - 1]! > v) { v = S[i]![j - 1]!; p = 'l'; }
    S[i]![j] = v; P[i]![j] = p;
  }
  const pairs: [C | null, C | null, number][] = [];
  let i = n, j = m;
  while (i > 0 && j > 0) {
    const p = P[i]![j];
    if (p === 'd') { pairs.push([A[i - 1]!, B[j - 1]!, sim(A[i - 1]!, B[j - 1]!)]); i--; j--; }
    else if (p === 'u') { pairs.push([A[i - 1]!, null, 0]); i--; }
    else { pairs.push([null, B[j - 1]!, 0]); j--; }
  }
  for (; i > 0; i--) pairs.push([A[i - 1]!, null, 0]);
  for (; j > 0; j--) pairs.push([null, B[j - 1]!, 0]);
  return pairs.reverse();
}
