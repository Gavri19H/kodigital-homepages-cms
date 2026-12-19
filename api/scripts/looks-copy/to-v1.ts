// Measured looks -> a look-shape v1 proposal file (theme keys per role + "different here" part keys), validated
// against the shape before it is written. Runs observe -> propose -> toV1 -> validateProposalV1 on frozen captures.
// usage: npx tsx scripts/looks-copy/to-v1.ts --sources <sources.json> --shape <look-shape.v1.json> --out <file>
//        [--roles a,b,c] [--cards 005,006] [--rules-only] [--content <sections.json: section id -> stored content_json>]
// sources.json = {"funnel": <label>, "sources": [{"ours", "orig", "width", "minOurs"?, "locate"?}], "results": <results.json>}

import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { type PageFact, toV1 } from '../../src/admin/leadgen/looks-copy/adapt';
import { validateProposalV1 } from '../../src/admin/leadgen/looks-copy/proposal-schema';
import { validateLook } from '../../src/public/leadgen/look/index';
import type { Proposal, ProposalV1 } from '../../src/admin/leadgen/looks-copy/types';
import { propose, stableStringify } from '../../src/admin/leadgen/looks-copy/propose';
import type { LookShape, Observation } from '../../src/admin/leadgen/looks-copy/types';
import { fillLocations, observePair } from './observe';
import { pairCards } from './pair';
import type { CaptureCard, ObsRow } from './types';

interface Source { ours: string; orig: string; width: number; minOurs?: string; locate?: string }
interface Sources { funnel: string; sources: Source[]; results: string; facts?: string }
interface Cause { funnel: string; role: string; prop: string; orig: string; ours: string; cards: Record<string, string[]>; cls: string }

const SKIP = new Set(['CONTENT', 'NONE']);
const K = (...p: (string | number)[]) => p.join('\u0000');

function main(argv: string[]) {
  const arg = (name: string) => { const i = argv.indexOf(name); return i >= 0 ? argv[i + 1] : undefined; };
  const list = (s?: string) => s ? s.split(',').map(x => x.trim()).filter(Boolean) : undefined;
  const srcPath = arg('--sources'), shapePath = arg('--shape'), out = arg('--out');
  if (!srcPath || !shapePath || !out) { console.error('usage: to-v1.ts --sources <sources.json> --shape <look-shape.v1.json> --out <file> [--roles a,b] [--cards 005,006] [--rules-only] [--content <file>]'); process.exit(2); }
  const cfg = JSON.parse(readFileSync(srcPath, 'utf8')) as Sources;
  const shape = JSON.parse(readFileSync(shapePath, 'utf8')) as LookShape;

  // observe every source exactly as evaluate.ts does (its loader is not exported, so these lines are duplicated);
  // a card (width + original card) already seen in an earlier source is skipped
  const load = (d: string) => (JSON.parse(readFileSync(join(d, 'cards.json'), 'utf8')) as { cards: CaptureCard[] }).cards;
  const seen = new Set<string>();
  let rows: ObsRow[] = [];
  const located: ObsRow[] = [];
  for (const s of cfg.sources) {
    for (const [u, o] of pairCards(load(s.ours), load(s.orig))) {
      if (!u || !o || (s.minOurs && u.n < s.minOurs)) continue;
      const key = K(s.width, o.n);
      if (seen.has(key)) continue;
      seen.add(key);
      rows.push(...observePair(o, u, s.width).map(r => ({ ...r, funnel: cfg.funnel })));
    }
    // a locate-only capture of ours (same original): where each element is stored, never what is measured
    if (s.locate) for (const [l, o] of pairCards(load(s.locate), load(s.orig))) if (l && o && (!s.minOurs || l.n >= s.minOurs)) located.push(...observePair(o, l, s.width));
  }
  rows = fillLocations(rows, located);
  // visible = matches a measured, non-content cause of this funnel on that card and width (as evaluate.ts)
  const causes = (JSON.parse(readFileSync(cfg.results, 'utf8')) as { distinctCauses: Cause[] }).distinctCauses.filter(c => c.funnel === cfg.funnel);
  const vis = new Set<string>();
  for (const c of causes) if (!SKIP.has(c.cls)) for (const [w, cs] of Object.entries(c.cards)) for (const card of cs) vis.add(K(c.role, c.prop, c.orig, c.ours, w, card));
  const visible = (r: Observation) => vis.has(K(r.role, r.prop, r.orig, r.ours, r.width, r.origCard));

  // X47: the original's text smoothing is set on body and inherited by every text (S1's computed reads): one page value
  const facts: PageFact[] = [];
  if (cfg.facts) {
    const f = JSON.parse(readFileSync(cfg.facts, 'utf8')) as { body?: { webkit?: string } };
    const key = Object.keys(shape.values).find(k => /smooth/.test(k)) ?? 'text.smoothing';
    // (S2: only a non-default value is stored; "auto" is what every page draws already)
    if (f.body?.webkit && f.body.webkit !== 'auto') facts.push({ role: 'page', key, value: f.body.webkit, source: cfg.facts });
  }
  const { proposal, v1, issues } = buildProposalV1(rows, { funnel: cfg.funnel, shape, visible, roles: list(arg('--roles')), cards: list(arg('--cards')), rulesOnly: argv.includes('--rules-only'), facts,
    ...(arg('--content') && { content: JSON.parse(readFileSync(arg('--content')!, 'utf8')) as Record<string, unknown> }) });
  if (issues.length) { console.error(`${issues.length} issue(s):\n` + issues.join('\n')); process.exit(1); }
  writeFileSync(out, stableStringify(v1));
  console.log(`rows ${rows.length}; rules ${proposal.rules.length}; exceptions ${proposal.exceptions.length}; ${JSON.stringify(v1.counts)}`);
}

export interface BuildOptions { funnel: string; shape: LookShape; visible(row: Observation): boolean; roles?: string[]; cards?: string[]; rulesOnly?: boolean; facts?: PageFact[]; content?: Record<string, unknown> }
/** The proposal-building body both CLIs call (this one and copy.ts): propose -> toV1 -> S2's key check -> validateProposalV1.
 *  `issues` empty = the proposal may be written. */
export function buildProposalV1(rows: Observation[], o: BuildOptions): { proposal: Proposal; v1: ProposalV1; issues: string[] } {
  const { visible, ...opts } = o;
  const proposal = propose(rows, { visible });
  const v1 = toV1(proposal, rows, opts);
  s2Check(v1);
  return { proposal, v1, issues: validateProposalV1(v1, o.shape) };
}

// Every key goes through S2's own validator (the one the save runs): a key S2 refuses becomes a named residual with
// S2's message, so one refused key never blocks the rest of its role at save time.
function s2Check(v1: ProposalV1): void {
  for (const [role, vals] of Object.entries(v1.theme)) {
    for (const [key, value] of Object.entries(vals)) {
      const issue = validateLook({ [role]: { [key]: value } }, 'funnel')[0];
      if (!issue) continue;
      delete vals[key];
      v1.unmapped.push({ role, prop: key, value: JSON.stringify(value), where: 'rule', reason: issue.message, n: 1 });
    }
    if (!Object.keys(vals).length) delete v1.theme[role];
  }
  v1.parts = v1.parts.filter(pt => {
    const issue = validateLook({ [pt.role]: { [pt.key]: pt.value } }, 'part')[0];
    if (issue) v1.unmapped.push({ role: pt.role, prop: pt.key, value: JSON.stringify(pt.value), where: 'exception', reason: issue.message, n: 1 });
    return !issue;
  });
  v1.unmapped.sort((a, b) => (a.role + a.prop + a.reason).localeCompare(b.role + b.prop + b.reason));
  v1.counts.themeKeys = Object.values(v1.theme).reduce((n, v) => n + Object.keys(v).length, 0);
  v1.counts.partKeys = v1.parts.length;
  v1.counts.unmapped = v1.unmapped.reduce((n, u) => n + u.n, 0);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main(process.argv.slice(2));
