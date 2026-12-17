// Runs observe -> propose on the frozen captures of one whole funnel and reports how far theme rules go.
// usage: npx tsx scripts/looks-copy/evaluate.ts <sources.json> <out-proposal.json> <out-report.md>
// sources.json = {"funnel": <label>, "sources": [{"ours", "orig", "width", "minOurs"?}], "results": <results.json>}

import { readFileSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { propose, stableStringify } from '../../src/admin/leadgen/looks-copy/propose';
import type { Observation, Proposal, Rule } from '../../src/admin/leadgen/looks-copy/types';
import { observePair } from './observe';
import { pairCards } from './pair';
import type { CaptureCard, ObsRow } from './types';

interface Source { ours: string; orig: string; width: number; minOurs?: string }
interface Sources { funnel: string; sources: Source[]; results: string }
interface Cause { funnel: string; role: string; prop: string; orig: string; ours: string; cards: Record<string, string[]>; spread: string; cls: string }

const BELOW = / \(below (.+)\)$/;
const SKIP = new Set(['CONTENT', 'NONE']);
const K = (...p: (string | number)[]) => p.join('\u0000');
const cmp = (a: string, b: string) => a < b ? -1 : a > b ? 1 : 0;

function main(argv: string[]) {
  const [srcPath, outProposal, outReport] = argv;
  if (!srcPath || !outProposal || !outReport) { console.error('usage: evaluate.ts <sources.json> <out-proposal.json> <out-report.md>'); process.exit(2); }
  const cfg = JSON.parse(readFileSync(srcPath, 'utf8')) as Sources;
  const load = (d: string) => (JSON.parse(readFileSync(join(d, 'cards.json'), 'utf8')) as { cards: CaptureCard[] }).cards;

  // 1. observe every source; a card (width + original card) already seen in an earlier source is skipped
  const seen = new Set<string>();
  const rows: ObsRow[] = [];
  const perSource: { name: string; width: number; pairs: number; dup: number; rows: number }[] = [];
  for (const s of cfg.sources) {
    let pairs = 0, dup = 0, n = 0;
    for (const [u, o] of pairCards(load(s.ours), load(s.orig))) {
      if (!u || !o || (s.minOurs && u.n < s.minOurs)) continue;
      const key = K(s.width, o.n);
      if (seen.has(key)) { dup++; continue; }
      seen.add(key); pairs++;
      const rs = observePair(o, u, s.width).map(r => ({ ...r, funnel: cfg.funnel }));
      rows.push(...rs); n += rs.length;
    }
    perSource.push({ name: `${basename(s.ours)} vs ${basename(s.orig)}`, width: s.width, pairs, dup, rows: n });
  }

  // 2. visible = matches a measured, non-content cause of this funnel on that card and width
  const causes = (JSON.parse(readFileSync(cfg.results, 'utf8')) as { distinctCauses: Cause[] }).distinctCauses.filter(c => c.funnel === cfg.funnel);
  const vis = new Set<string>();
  for (const c of causes) if (!SKIP.has(c.cls)) for (const [w, cs] of Object.entries(c.cards)) for (const card of cs) vis.add(K(c.role, c.prop, c.orig, c.ours, w, card));
  const visible = (r: Observation) => vis.has(K(r.role, r.prop, r.orig, r.ours, r.width, r.origCard));

  const proposal: Proposal = propose(rows, { visible });
  writeFileSync(outProposal, stableStringify({ funnel: cfg.funnel, generatedFrom: perSource.map(p => p.name), proposal }));

  // 3. score the measured causes against the proposal
  const maxW = Math.max(...cfg.sources.map(s => s.width));
  const rulesBy = new Map<string, Rule>();
  for (const r of proposal.rules) rulesBy.set(K(r.role, r.prop, r.width), r);
  // card-level or element-level: an exception for (role, prop, width, card) with the cause's value closes it
  const exBy = new Set<string>();
  for (const e of proposal.exceptions) exBy.add(K(e.role, e.prop, e.width, e.card, e.value));
  // the (base role, prop) the proposal uses for a cause; space.above -> the kept kind/pair rule
  const target = (c: Cause): [string, string][] => {
    if (c.prop !== 'space.above') return [[c.role, c.prop]];
    const m = BELOW.exec(c.role); const base = m ? c.role.slice(0, m.index) : c.role;
    return [[base, `space.above_after.${m?.[1] ?? 'none'}`], [base, 'space.above']];
  };
  const ruleAt = (role: string, prop: string, w: number) => (w === maxW && rulesBy.get(K(role, prop, 'desktop'))) || rulesBy.get(K(role, prop, 'all'));
  const pickTarget = (c: Cause) => target(c).find(([r, p]) => rulesBy.has(K(r, p, 'all'))) ?? target(c)[0]!;
  type Verdict = 'rule' | 'exception' | 'neither';
  const misses: string[] = [];
  // why a cause is not closed, read from its first missed card
  const obsAt = new Map<string, Set<string>>(); const obsExact = new Set<string>();
  for (const r of rows) {
    const k = K(r.role, r.prop, r.width, r.origCard);
    (obsAt.get(k) ?? obsAt.set(k, new Set()).get(k)!).add(r.orig);
    obsExact.add(K(r.role, r.prop, r.orig, r.ours, r.width, r.origCard));
  }
  const reasons = new Map<string, number>();
  const why = (c: Cause, w: string, card: string) => {
    if (/only-in-/.test(c.prop) || /^pos\.x\./.test(c.prop) || c.role.startsWith('content')) return 'follow-on look (left out of rules by design)';
    if (!obsExact.has(K(c.role, c.prop, c.orig, c.ours, w, card))) return 'no observed row with these values on that card';
    if ((obsAt.get(K(c.role, c.prop, w, card))?.size ?? 0) > 1) return 'several elements of that role on one card disagree; another value won';
    return 'card value matches the rule elsewhere or the exception was judged invisible';
  };
  const score = (c: Cause): Verdict => {
    const [role, prop] = pickTarget(c);
    let ex = false; const miss: string[] = [];
    for (const [w, cs] of Object.entries(c.cards)) for (const card of cs) {
      if (ruleAt(role, prop, Number(w))?.value === c.orig) continue;
      if (exBy.has(K(role, prop, Number(w), card, c.orig))) { ex = true; continue; }
      if (!miss.length) { const y = why(c, w, card); reasons.set(y, (reasons.get(y) ?? 0) + 1); }
      miss.push(`${card}@${w}`);
    }
    if (miss.length) { misses.push(`| ${c.role} | ${c.prop} | ${miss.join(', ')} |`); return 'neither'; }
    return ex ? 'exception' : 'rule';
  };
  const tally = (cs: Cause[]) => { const t = { rule: 0, exception: 0, neither: 0 }; for (const c of cs) t[score(c)]++; return t; };
  const scored = causes.filter(c => !SKIP.has(c.cls));
  const singleAll = causes.filter(c => c.spread === 'single card').length;
  const single = tally(scored.filter(c => c.spread === 'single card'));
  const singleMiss = misses.splice(0);
  const singleWhy = [...reasons].sort((a, b) => b[1] - a[1]); reasons.clear();
  const shared = tally(scored.filter(c => c.spread !== 'single card'));
  const sharedMiss = misses.splice(0);
  const sharedWhy = [...reasons].sort((a, b) => b[1] - a[1]);

  // 4. report
  const rAll = proposal.rules.filter(r => r.width === 'all').length, rDesk = proposal.rules.length - rAll;
  const exW = new Map<number, number>(); for (const e of proposal.exceptions) exW.set(e.width, (exW.get(e.width) ?? 0) + 1);
  const cov = proposal.rules.reduce((s, r) => s + r.covered, 0), of = proposal.rules.reduce((s, r) => s + r.of, 0);
  const exRole = new Map<string, number>(); for (const e of proposal.exceptions) exRole.set(e.role, (exRole.get(e.role) ?? 0) + 1);
  const top = [...exRole].sort((a, b) => b[1] - a[1] || cmp(a[0], b[0])).slice(0, 15);
  const pct = (a: number, b: number) => b ? `${(100 * a / b).toFixed(1)}%` : '-';
  const L: string[] = [];
  L.push(`# Theme rules first: how far they go (${cfg.funnel})`, '');
  L.push('## Rows observed per source', '', '| source | width | card pairs used | cards skipped (already paired by an earlier source) | rows |', '|---|---|---|---|---|');
  for (const p of perSource) L.push(`| ${p.name} | ${p.width} | ${p.pairs} | ${p.dup} | ${p.rows} |`);
  L.push(`| total | | ${perSource.reduce((s, p) => s + p.pairs, 0)} | ${perSource.reduce((s, p) => s + p.dup, 0)} | ${rows.length} |`, '');
  L.push('## The proposal', '');
  L.push(`- Theme rules: ${proposal.rules.length} (${rAll} for all widths, ${rDesk} desktop-only).`);
  L.push(`- Exceptions ("different here"): ${proposal.exceptions.length} (${[...exW].sort((a, b) => a[0] - b[0]).map(([w, n]) => `${n} at ${w}`).join(', ') || 'none'}).`);
  L.push(`- Rows whose target look the rules already give: ${cov} of ${of} (${pct(cov, of)}).`, '');
  const block = (title: string, n: number, t: typeof single, miss: string[], whys: [string, number][]) => {
    L.push(`## ${title}`, '', `Counted: ${n} (content and no-change causes left out).`, '');
    L.push(`- Closed by a theme rule: ${t.rule} (${pct(t.rule, n)})`, `- Closed by an exception: ${t.exception} (${pct(t.exception, n)})`, `- Neither: ${t.neither} (${pct(t.neither, n)})`, '');
    if (whys.length) L.push('Why not closed:', '', ...whys.map(([y, k]) => `- ${y}: ${k}`), '');
    if (miss.length) { L.push(`Not closed (first ${Math.min(30, miss.length)} of ${miss.length}):`, '', '| role | property | card@width |', '|---|---|---|', ...miss.slice(0, 30), ''); }
  };
  L.push(`Single-card causes of this funnel in results.json: ${singleAll} in all.`, '');
  block('Single-card causes', single.rule + single.exception + single.neither, single, singleMiss, singleWhy);
  block('Shared causes (role-wide or funnel-wide)', shared.rule + shared.exception + shared.neither, shared, sharedMiss, sharedWhy);
  L.push('## Top 15 base roles by exception count', '', '| base role | exceptions |', '|---|---|');
  for (const [r, n] of top) L.push(`| ${r} | ${n} |`);
  L.push('');
  writeFileSync(outReport, L.join('\n'));
  console.log(`rows ${rows.length}; rules ${proposal.rules.length} (${rAll} all / ${rDesk} desktop); exceptions ${proposal.exceptions.length}; covered ${cov}/${of}; single ${JSON.stringify(single)} ${JSON.stringify(singleWhy)}; shared ${JSON.stringify(shared)} ${JSON.stringify(sharedWhy)}`);
}

main(process.argv.slice(2));
