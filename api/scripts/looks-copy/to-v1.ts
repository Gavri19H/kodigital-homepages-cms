// Measured looks -> a look-shape v1 proposal file (theme keys per role + "different here" part keys), validated
// against the shape before it is written. Runs observe -> propose -> toV1 -> validateProposalV1 on frozen captures.
// usage: npx tsx scripts/looks-copy/to-v1.ts --sources <sources.json> --shape <look-shape.v1.json> --out <file>
//        [--roles a,b,c] [--cards 005,006] [--rules-only]
// sources.json = {"funnel": <label>, "sources": [{"ours", "orig", "width", "minOurs"?}], "results": <results.json>}

import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { toV1 } from '../../src/admin/leadgen/looks-copy/adapt';
import { validateProposalV1 } from '../../src/admin/leadgen/looks-copy/proposal-schema';
import { propose, stableStringify } from '../../src/admin/leadgen/looks-copy/propose';
import type { LookShape, Observation } from '../../src/admin/leadgen/looks-copy/types';
import { observePair } from './observe';
import { pairCards } from './pair';
import type { CaptureCard, ObsRow } from './types';

interface Source { ours: string; orig: string; width: number; minOurs?: string }
interface Sources { funnel: string; sources: Source[]; results: string }
interface Cause { funnel: string; role: string; prop: string; orig: string; ours: string; cards: Record<string, string[]>; cls: string }

const SKIP = new Set(['CONTENT', 'NONE']);
const K = (...p: (string | number)[]) => p.join('\u0000');

function main(argv: string[]) {
  const arg = (name: string) => { const i = argv.indexOf(name); return i >= 0 ? argv[i + 1] : undefined; };
  const list = (s?: string) => s ? s.split(',').map(x => x.trim()).filter(Boolean) : undefined;
  const srcPath = arg('--sources'), shapePath = arg('--shape'), out = arg('--out');
  if (!srcPath || !shapePath || !out) { console.error('usage: to-v1.ts --sources <sources.json> --shape <look-shape.v1.json> --out <file> [--roles a,b] [--cards 005,006] [--rules-only]'); process.exit(2); }
  const cfg = JSON.parse(readFileSync(srcPath, 'utf8')) as Sources;
  const shape = JSON.parse(readFileSync(shapePath, 'utf8')) as LookShape;

  // observe every source exactly as evaluate.ts does (its loader is not exported, so these lines are duplicated);
  // a card (width + original card) already seen in an earlier source is skipped
  const load = (d: string) => (JSON.parse(readFileSync(join(d, 'cards.json'), 'utf8')) as { cards: CaptureCard[] }).cards;
  const seen = new Set<string>();
  const rows: ObsRow[] = [];
  for (const s of cfg.sources) {
    for (const [u, o] of pairCards(load(s.ours), load(s.orig))) {
      if (!u || !o || (s.minOurs && u.n < s.minOurs)) continue;
      const key = K(s.width, o.n);
      if (seen.has(key)) continue;
      seen.add(key);
      rows.push(...observePair(o, u, s.width).map(r => ({ ...r, funnel: cfg.funnel })));
    }
  }
  // visible = matches a measured, non-content cause of this funnel on that card and width (as evaluate.ts)
  const causes = (JSON.parse(readFileSync(cfg.results, 'utf8')) as { distinctCauses: Cause[] }).distinctCauses.filter(c => c.funnel === cfg.funnel);
  const vis = new Set<string>();
  for (const c of causes) if (!SKIP.has(c.cls)) for (const [w, cs] of Object.entries(c.cards)) for (const card of cs) vis.add(K(c.role, c.prop, c.orig, c.ours, w, card));
  const visible = (r: Observation) => vis.has(K(r.role, r.prop, r.orig, r.ours, r.width, r.origCard));

  const proposal = propose(rows, { visible });
  const v1 = toV1(proposal, rows, { funnel: cfg.funnel, shape, roles: list(arg('--roles')), cards: list(arg('--cards')), rulesOnly: argv.includes('--rules-only') });
  const issues = validateProposalV1(v1, shape);
  if (issues.length) { console.error(`${issues.length} issue(s):\n` + issues.join('\n')); process.exit(1); }
  writeFileSync(out, stableStringify(v1));
  console.log(`rows ${rows.length}; rules ${proposal.rules.length}; exceptions ${proposal.exceptions.length}; ${JSON.stringify(v1.counts)}`);
}

main(process.argv.slice(2));
