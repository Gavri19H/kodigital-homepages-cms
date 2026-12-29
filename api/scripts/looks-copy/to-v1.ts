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
import type { CaptureCard, Inv, InvRow, ObsRow } from './types';

interface Source { ours: string; orig: string; width: number; minOurs?: string; locate?: string }
interface Sources { funnel: string; sources: Source[]; results: string; facts?: string }
interface Cause { funnel: string; role: string; prop: string; orig: string; ours: string; cards: Record<string, string[]>; cls: string }

const SKIP = new Set(['CONTENT', 'NONE']);
const K = (...p: (string | number)[]) => p.join('\u0000');

// Computed vertical gradients run either way. The first solid stop from the top is the
// ramp length, including implicit evenly spaced stops (solid, solid, transparent).
function fadeStop(image: string, height: number): number | undefined {
  const gradient = /^linear-gradient\((?:(to top|to bottom|0deg|180deg),\s*)?(.+)\)$/.exec(image);
  if (!gradient || /gradient\(/.test(gradient[2]!)) return;
  const up = gradient[1] === 'to top' || gradient[1] === '0deg';
  const stops = gradient[2]!.split(/,\s*(?![^()]*\))/);
  if (up) stops.reverse();
  if (!/^(transparent|rgba\([^)]*,\s*0\)|#[\da-f]{6}00)(?:\s|$)/i.test(stops[0]!) || stops.length < 2) return;
  const solid = stops[1]!;
  if (/^(transparent|rgba\(|#(?:[\da-f]{4}|[\da-f]{8})\b)/i.test(solid)) return;
  const at = / ([\d.]+)(px|%)$/.exec(solid);
  if (!at) return Math.round(height / (stops.length - 1));
  const offset = Number(at[1]) * (at[2] === '%' ? height / 100 : 1);
  return Math.round(up ? height - offset : offset);
}

/** Both copy commands still have the original inventory here. Keep geometry lost
 * by the ordinary width, pin on/off and picked-state comparisons. */
export function observeCopyPair(o: CaptureCard, u: CaptureCard, width: number): ObsRow[] {
  const rows = observePair(o, u, width);
  const inv = o.inv || o.inv400;
  if (!inv || !(u.inv || u.inv400)) return rows;
  // A used width alone cannot distinguish a fixed tile from a row filling the
  // question column. Keep both gutters for stacked answers aligned to the question.
  const col = /^(\d+)px wide at x(-?\d+) /.exec(rows.find(r => r.prop === 'column.box')?.orig ?? '');
  const start = col ? Number(col[2]) : 0, column = col ? Number(col[1]) : inv.iw;
  for (const row of rows) {
    if (row.prop !== 'box.width' || !(row.el === 'answer card' || row.el === 'answer card+text')) continue;
    const controls = inv.rows.filter(r => !r.pseudo && !r.tf && (r.tag === 'button' || r.role === 'button') &&
      r.box[2] + 'px' === row.orig).sort((a, b) => a.box[1] - b.box[1]);
    if (controls.length < 2) continue;
    const [x, y, w] = controls[0]!.box;
    const left = x - start, right = column - left - w;
    // The heading can be wider than the answers. Disjoint rows of equal
    // width are enough evidence of a single column, independently of fill.
    if (controls.every((r, i) => Math.abs(r.box[0] - x) <= 2 &&
        (!i || r.box[1] >= controls[i - 1]!.box[1] + controls[i - 1]!.box[3] - 1)))
      Object.assign(row, { stackedAnswers: true });
    if (left < 0 || right < 0 || controls.some((r, i) => Math.abs(r.box[0] - x) > 2 ||
      (i && r.box[1] < controls[i - 1]!.box[1] + controls[i - 1]!.box[3] - 1))) continue;
    if (inv.rows.some(r => !r.pseudo && !r.tf && /^(h[1-6]|p)$/.test(r.tag) && r.box[1] + r.box[3] <= y + 1 &&
      Math.abs(r.box[0] - x) <= 2 && Math.abs(r.box[0] + r.box[2] - x - w) <= 2)) {
      Object.assign(row, { answerSpan: { column, left, right } });
    }
  }
  const bottom = inv.ih + (inv.sy ?? 0);
  const pin = rows.find(r => r.prop === 'pin.fade' && r.orig === 'true');
  if (pin) {
    const backings = inv.rows.filter(r => /^(fixed|sticky)\b/.test(r.pos ?? '') && r.bgi?.startsWith('linear-gradient(') &&
      (r.pseudo ? Math.abs(parseFloat((r as { at?: string }).at ?? '') + parseFloat(String(r.h)) - inv.ih) <= 1
        : Math.abs(r.box[1] + r.box[3] - bottom) <= 1));
    const backing = backings.length === 1 && backings[0];
    if (backing) {
      const height = backing.pseudo ? Math.round(parseFloat(String(backing.h))) : backing.box[3];
      const stop = fadeStop(backing.bgi!, height);
      const label = inv.rows.find(r => !r.pseudo && r.t?.slice(0, 30) === pin.item && r.box[1] >= bottom - inv.ih / 2);
      const button = label && inv.rows.find(r => !r.pseudo && (r.tag === 'button' || r.tag === 'a' || r.role === 'button') &&
        r.box[1] <= label.box[1] + 1 && r.box[1] + r.box[3] >= label.box[1] + label.box[3] - 1 &&
        r.box[0] <= label.box[0] + 1 && r.box[0] + r.box[2] >= label.box[0] + label.box[2] - 1);
      if (button && stop !== undefined && stop >= 0) {
        // stick.ts reserves the button plus its bottom inset. pinnedButtonCss adds 32px.
        const base = bottom - button.box[1] + 32;
        for (const [prop, value, fallback] of [['fade.height', height, base], ['fade.stop', stop, 32]] as const) {
          rows.push({ ...pin, el: 'pinned rows', role: 'part-button › pinned rows',
            prop, orig: value + 'px', ours: fallback + 'px' });
        }
      }
    }
  }
  // After an answer, pair our actual fixed toast with the reference message (which
  // can be inside a fixed wrapper). The measured edge includes the safe area.
  for (const [i, pick] of (o.picks ?? []).entries()) {
    const ref = pick.inv || pick.inv150, other = u.picks?.[i], ours = other?.inv || other?.inv150;
    if (!ref || !ours) continue;
    const toast = ours.rows.find(r => !r.pseudo && /^fixed\b/.test(r.pos ?? '') && /\bdata-l2-toast=(top|bottom)\b/.test(r.da ?? ''));
    if (!toast) continue;
    const messages = ref.rows.filter(r => !r.pseudo && /^fixed\b/.test(r.pos ?? '') && (
      r.role === 'status' || r.role === 'alert' || (toast.t && ref.rows.some(z => z.t === toast.t &&
        z.box[0] >= r.box[0] && z.box[1] >= r.box[1] && z.box[0] + z.box[2] <= r.box[0] + r.box[2] + 1 &&
        z.box[1] + z.box[3] <= r.box[1] + r.box[3] + 1))));
    if (messages.length !== 1) continue;
    const edge = (v: Inv, r: InvRow) => {
      const top = r.box[1] - (v.sy ?? 0), bottom = v.ih - top - r.box[3];
      return { prop: top < bottom ? 'toast.above' : 'toast.below', gap: Math.min(top, bottom) };
    };
    const a = edge(ref, messages[0]!), b = edge(ours, toast);
    if (a.prop !== b.prop || a.gap < 0 || b.gap < 0) continue;
    rows.push({ funnel: '', width, origCard: o.n, oursCard: u.n, part: 'theme-popups', el: 'toast',
      role: 'theme-popups › toast', prop: a.prop, orig: a.gap + 'px', ours: b.gap + 'px', item: 'toast', state: 'picked' });
  }
  return rows;
}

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
      rows.push(...observeCopyPair(o, u, s.width).map(r => ({ ...r, funnel: cfg.funnel })));
    }
    // a locate-only capture of ours (same original): where each element is stored, never what is measured
    if (s.locate) for (const [l, o] of pairCards(load(s.locate), load(s.orig))) if (l && o && (!s.minOurs || l.n >= s.minOurs)) located.push(...observeCopyPair(o, l, s.width));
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
import { saveLooks } from '../../src/public/leadgen/look/save';
import { shapeHash } from '../../src/public/leadgen/look/shape';

function s2Check(v1: ProposalV1 & { shape?: string }): void {
  v1.shape = shapeHash();
  for (const [role, vals] of Object.entries(v1.theme)) {
    const { refused } = saveLooks([{ scope: 'funnel', targetId: v1.funnel, role, changes: vals }],
      { scope: 'funnel', dryRun: true });
    for (const { key, reason } of refused) {
      v1.unmapped.push({ role, prop: key, value: JSON.stringify(vals[key]), where: 'rule', reason, n: 1 });
      delete vals[key];
    }
    if (!Object.keys(vals).length) delete v1.theme[role];
  }
  v1.parts = v1.parts.filter(pt => {
    const [issue] = saveLooks([{ scope: 'part', targetId: pt.section, role: pt.role, changes: { [pt.key]: pt.value } }],
      { scope: 'part', dryRun: true }).refused;
    if (issue) v1.unmapped.push({ role: pt.role, prop: pt.key, value: JSON.stringify(pt.value), where: 'exception', reason: issue.reason, n: 1 });
    return !issue;
  });
  v1.unmapped.sort((a, b) => (a.role + a.prop + a.reason).localeCompare(b.role + b.prop + b.reason));
  v1.counts.themeKeys = Object.values(v1.theme).reduce((n, v) => n + Object.keys(v).length, 0);
  v1.counts.partKeys = v1.parts.length;
  v1.counts.unmapped = v1.unmapped.reduce((n, u) => n + u.n, 0);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main(process.argv.slice(2));
