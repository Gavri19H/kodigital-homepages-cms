// "Copy look from a page" runner (CONTRACT F3, D10): walks a reference page and our page at 390 and 1280 with the
// mission's measuring walker, pairs the cards, and writes a look-shape v1 proposal plus small screenshot pairs.
// usage: npx tsx scripts/looks-copy/copy.ts --reference <address> --ours <address> --out <dir> --hosts <file> [--shape <look-shape.v1.json>]
//        [--guard-reference] [--hints-ref <f>] [--hints-ours <f>] [--content <sections.json>] [--max N] [--captures <dir>] [--after]
//   Walks both widths into <out>/cap/{ref,ours}-{390,1280}. Ours always uses the guard (STOP at email cards).
//   --guard-reference: use the same guard for a reference on our own hosts. Only unguarded references use EMAIL.
//   --captures <dir>: reuse capture folders already in <dir> (same names) and walk nothing.
//   --content: section id -> stored content_json; enables the part order proof (<out>/part-order.json).
//   --after: walks ours again into cap/ours-after-<W> (or reuses them with --captures), pairs with the reference
//   captures and writes <out>/remaining.json (section ids, open differences + % differing pixels per paired card and width).
// Visible rule (generic, no pixel causes): an observation is visible when its measured value differs (orig !== ours).
// The proposal's funnel label is the name of the --out folder. Outputs: <out>/proposal.json (stableStringify, validated:
// nothing is written when validateProposalV1 reports issues), <out>/part-order.json, <out>/shots/<origCard>-<W>-{ref,ours}.jpg.

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import sharp from 'sharp';
import { stableStringify } from '../../src/admin/leadgen/looks-copy/propose';
import { locatePart } from '../../src/admin/leadgen/looks-copy/save-plan';
import type { LookShape, ProposalV1 } from '../../src/admin/leadgen/looks-copy/types';
import { cardSections, locateAll, markedPath, observePair } from './observe';
import { pairCards } from './pair';
import { pdiff } from './runner/pdiff';
import { buildProposalV1, observeCopyPair } from './to-v1';
import type { CaptureCard, ObsRow } from './types';

const WIDTHS = [390, 1280] as const;
type Cap = { w?: number; cards: CaptureCard[] };
const loadCap = (d: string): Cap => JSON.parse(readFileSync(join(d, 'cards.json'), 'utf8')) as Cap;
const both = (pairs: [CaptureCard | null, CaptureCard | null, number][]) => pairs.filter((p): p is [CaptureCard, CaptureCard, number] => !!p[0] && !!p[1]);

/** The repo's own look shape (same as the mission's frozen interface copy); --shape overrides. */
const SHAPE = fileURLToPath(new URL('../../src/public/leadgen/look/shape.v2.json', import.meta.url));

import { isLocalAdmin } from "./apply-proposal";
interface Args { admin?: string; funnel?: string; reference?: string; ours?: string; out: string; shape: string; hosts?: string; hintsRef?: string; hintsOurs?: string; content?: string; max?: number; captures?: string; after: boolean; guardReference: boolean }

function parse(argv: string[]): Args {
  const arg = (name: string) => { const i = argv.indexOf(name); return i >= 0 ? argv[i + 1] : undefined; };
  const out = arg('--out'), shape = arg('--shape'), captures = arg('--captures'), after = argv.includes('--after');
  const a: Args = { admin: arg("--admin"), funnel: arg("--funnel"), reference: arg('--reference'), ours: arg('--ours'), out: out ?? '', shape: shape ?? SHAPE, hosts: arg('--hosts'), hintsRef: arg('--hints-ref'), hintsOurs: arg('--hints-ours'),
    content: arg('--content'), ...(arg('--max') ? { max: +arg('--max')! } : {}), captures, after, guardReference: argv.includes('--guard-reference') };
  const needRef = !captures && !after, needOurs = !captures;
  if (!out || (needRef && !a.reference) || (needOurs && !a.ours)) {
    console.error('usage: copy.ts --reference <address> --ours <address> --out <dir> --hosts <file> [--guard-reference] [--shape <look-shape.v1.json>] [--hints-ref <f>] [--hints-ours <f>] [--content <sections.json>] [--max N] [--captures <dir>] [--after]');
    process.exit(2);
  }
  if (needOurs && !a.hosts) { console.error('ours is walked with the guard on: --hosts <file> is required'); process.exit(2); }
  return a;
}

async function walkAll(a: Args, capDir: string, which: ('ref' | 'ours' | 'ours-after')[]): Promise<void> {
  const { walk } = await import('./runner/walker'); // loaded only when walking (no browser for --captures runs)
  for (const k of which) for (const W of WIDTHS) {
    const ref = k === 'ref', guard = !ref || a.guardReference;
    await walk({ name: `${k}-${W}`, width: W, url: (ref ? a.reference : a.ours)!, hints: ref ? a.hintsRef : a.hintsOurs, out: join(capDir, `${k}-${W}`), guard,
      ...(!guard && process.env.EMAIL ? { email: process.env.EMAIL } : {}), ...(a.max ? { max: a.max } : {}), ...(a.hosts ? { hosts: a.hosts } : {}) });
  }
}

const settled = (dir: string, c: CaptureCard) => join(dir, `${c.n}-settled.jpg`);

// ---------- part order proof ----------
type Node = Record<string, unknown>;
function storedCount(sectionContent: unknown, partType: string): number {
  const roots = sectionContent && typeof sectionContent === 'object' && Array.isArray((sectionContent as Node)['components']) ? (sectionContent as Node)['components'] as unknown[] : [];
  let n = 0;
  const walk = (list: unknown[]) => { for (const x of list) { if (!x || typeof x !== 'object') continue; if ((x as Node)['type'] === partType) n++; if (Array.isArray((x as Node)['children'])) walk((x as Node)['children'] as unknown[]); } };
  walk(roots);
  return n;
}

interface Mismatch { what: 'part key' | 'part count'; section: string; partType: string; partIndex?: number; width?: number; stored?: number; located?: number; indexes?: number[]; partKeys?: number; reason: string }
type Positions = { indexes: Set<number>; marked: boolean; reason?: string };
export function partOrder(v1: Pick<ProposalV1, 'parts'>, content: Record<string, unknown> | undefined, ours: { width: number; cap: Cap }[]) {
  const mismatches: Mismatch[] = [];
  const measured = new Set<string>();
  const key = (section: string, type: string, index: number) => JSON.stringify([section, type, index]);
  let partKeys = 0, partCounts = 0;
  for (const { width, cap } of ours) {
    const page = new Map<string, Map<string, Positions>>();
    const unmarkedPicks = new Set<string>();
    const positions = (section: string, type: string, marked: boolean) => {
      const types = page.get(section) ?? page.set(section, new Map()).get(section)!;
      const pos = types.get(type) ?? types.set(type, { indexes: new Set(), marked }).get(type)!;
      if (pos.marked !== marked) pos.reason = 'mixed stored markers and DOM positions';
      return pos;
    };
    for (const c of cap.cards) {
      const inv = c.inv || c.inv400; if (!inv) continue;
      const pick = c.picks?.[0];
      const picked = pick?.inv || pick?.inv150;
      const settled = locateAll(inv);
      for (const rows of [inv.rows, picked?.rows, ...(c.hover ?? []).map(h => h.hov)]) {
        if (!rows) continue;
        // DOM order restarts on each capture. Descendants can repeat a root while it is open.
        const last = new Map<Positions, number>();
        let open = new Set<string>();
        for (const row of rows) {
          if (row.pseudo) continue;
          const path = markedPath(row), loc = path.at(-1) ?? settled.get(row);
          if (loc?.section && loc.partType && loc.partIndex !== undefined) {
            measured.add(key(loc.section, loc.partType, loc.partIndex));
            if (!path.length) positions(loc.section, loc.partType, false).indexes.add(loc.partIndex);
          }
          if (!path.length) {
            open.clear();
            if (picked && rows === picked.rows) {
              const l = locateAll(picked).get(row);
              if (l?.section && l.partType) unmarkedPicks.add(JSON.stringify([l.section, l.partType]));
            }
            continue;
          }
          const current = new Set<string>();
          let parent: number[] | undefined;
          for (const { section, partType, partIndex, own } of path) {
            const pos = positions(section, partType, true);
            if (partIndex === undefined) { pos.reason = 'missing or inconsistent stored part marker or section'; continue; }
            pos.indexes.add(partIndex);
            const id = key(section, partType, partIndex);
            if (current.has(id) || ((own || !open.has(id)) && partIndex <= (last.get(pos) ?? -1)))
              pos.reason = 'duplicate or out-of-order stored part marker';
            current.add(id);
            if (!open.has(id)) last.set(pos, partIndex);
            if (!content) continue;
            const hit = locatePart({ content_json: content[section] }, partType, partIndex);
            if (!hit) pos.reason = 'marked position not in the stored content';
            else if (parent && (parent.length >= hit.nodePath.length || parent.some((v, i) => v !== hit.nodePath[i])))
              pos.reason = 'marked ancestor does not contain this stored part';
            parent = hit?.nodePath;
          }
          open = current;
        }
      }
    }
    for (const [section, types] of [...page].sort((x, y) => x[0].localeCompare(y[0]))) for (const [partType, pos] of [...types].sort((x, y) => x[0].localeCompare(y[0]))) {
      partCounts++;
      // Historical captures count through the last DOM position, including ancestor-only wrappers.
      const indexes = [...pos.indexes].sort((x, y) => x - y), located = pos.marked ? indexes.length : indexes.at(-1)! + 1;
      const keys = v1.parts.filter(p => p.section === section && p.partType === partType).length;
      const stored = content && section in content ? storedCount(content[section], partType) : undefined;
      let reason = pos.reason;
      if (pos.marked && unmarkedPicks.has(JSON.stringify([section, partType]))) reason = 'unmarked pick for a marked part';
      if (content && !(section in content)) reason = 'section on the page is not in the stored content';
      else if (content && !pos.marked && stored !== located)
        reason = `stored ${stored} ${partType} part(s), ${located} located on the page: page positions count only the parts drawn on this walk, so part keys here may name another stored part`;
      if (reason) mismatches.push({ what: 'part count', section, partType, width, stored, located, indexes, partKeys: keys, reason });
    }
  }
  for (const { section, partType, partIndex } of v1.parts) {
    partKeys++;
    const sec = content?.[section];
    let reason;
    if (content && sec === undefined) reason = 'section not in the stored content';
    else if (content && !locatePart({ content_json: sec }, partType, partIndex)) reason = `stored content has no ${partType} number ${partIndex} (0-based)`;
    else if (!measured.has(key(section, partType, partIndex))) reason = 'part key has no measured position';
    if (reason) mismatches.push({ what: 'part key', section, partType, partIndex, reason });
  }
  return { checked: partKeys + partCounts, partKeys, partCounts, mismatches };
}

// ---------- main run: proposal + shots + part order ----------
async function propose(a: Args, capDir: string): Promise<void> {
  const shape = JSON.parse(readFileSync(a.shape, 'utf8')) as LookShape;
  const funnel = basename(resolve(a.out));
  const rows: ObsRow[] = [];
  const ours: { width: number; cap: Cap }[] = [];
  const shotsDir = join(a.out, 'shots'); mkdirSync(shotsDir, { recursive: true });
  let shots = 0, paired = 0;
  for (const W of WIDTHS) {
    const refDir = join(capDir, `ref-${W}`), oursDir = join(capDir, `ours-${W}`);
    const ref = loadCap(refDir), our = loadCap(oursDir);
    ours.push({ width: W, cap: our });
    for (const [u, o] of both(pairCards(our.cards, ref.cards))) {
      paired++;
      rows.push(...observeCopyPair(o, u, W).map(r => ({ ...r, funnel })));
      const fo = settled(refDir, o), fu = settled(oursDir, u);
      if (!existsSync(fo) || !existsSync(fu)) { console.warn(`no settled shot for card ${o.n} at ${W}; shot pair skipped`); continue; }
      for (const [f, side] of [[fo, 'ref'], [fu, 'ours']] as const) await sharp(f).resize({ width: 360 }).jpeg({ quality: 60 }).toFile(join(shotsDir, `${o.n}-${W}-${side}.jpg`));
      shots++;
    }
  }
  const content = a.content ? JSON.parse(readFileSync(a.content, 'utf8')) as Record<string, unknown> : undefined;
  const { proposal, v1, issues } = buildProposalV1(rows, { funnel, shape, visible: r => r.orig !== r.ours, ...(content && { content }) });
  if (issues.length) { console.error(`${issues.length} issue(s); proposal.json not written:\n` + issues.join('\n')); process.exit(1); }
  const order = partOrder(v1, content, ours);
  const po = content || order.mismatches.length ? order : { checked: 0, note: 'no content given' };
  writeFileSync(join(a.out, 'part-order.json'), JSON.stringify(po, null, 1) + '\n');
  if ('mismatches' in po && po.mismatches.length) {
    console.error(`part order: ${po.mismatches.length} mismatch(es) of ${po.checked} checked; proposal.json not written:\n` + po.mismatches.map(m => JSON.stringify(m)).join('\n'));
    process.exit(1);
  }
  writeFileSync(join(a.out, 'proposal.json'), stableStringify(v1));
  console.log(`paired cards ${paired}; shot pairs ${shots}; rows ${rows.length}; visible ${rows.filter(r => r.orig !== r.ours).length}; rules ${proposal.rules.length}; exceptions ${proposal.exceptions.length}; ${JSON.stringify(v1.counts)}; issues 0; part order checked ${po.checked}, mismatches 0`);
}

// ---------- --after: what is still different ----------
async function remaining(capDir: string, out: string, a: Args): Promise<void> {
  const cards: { width: number; origCard: string; oursCard: string; sections: string[]; pixelPct: number | null; cells?: number; open: { role: string; prop: string; orig: string; ours: string; n: number }[] }[] = [];
  for (const W of WIDTHS) {
    const refDir = join(capDir, `ref-${W}`), afterDir = join(capDir, `ours-after-${W}`);
    for (const [u, o] of both(pairCards(loadCap(afterDir).cards, loadCap(refDir).cards))) {
      const open = new Map<string, { role: string; prop: string; orig: string; ours: string; n: number }>();
      for (const r of observePair(o, u, W)) {
        if (r.orig === r.ours) continue;
        const k = [r.role, r.prop, r.orig, r.ours].join('\u0000');
        const x = open.get(k); if (x) x.n++; else open.set(k, { role: r.role, prop: r.prop, orig: r.orig, ours: r.ours, n: 1 });
      }
      const fo = settled(refDir, o), fu = settled(afterDir, u), H = (o.inv || o.inv400)?.ih;
      const px = existsSync(fo) && existsSync(fu) && H ? await pdiff(fo, fu, W, H) : null;
      cards.push({ width: W, origCard: o.n, oursCard: u.n, sections: cardSections(u),
        pixelPct: px ? px.pct : null, ...(px ? { cells: px.cells } : {}), open: [...open.values()] });
    }
  }
  mkdirSync(out, { recursive: true });
  writeFileSync(join(out, 'remaining.json'), JSON.stringify({ cards }, null, 1) + '\n');
  for (const c of cards) console.log(`${c.width} ${c.origCard}<-${c.oursCard}: open ${c.open.length} (${c.open.reduce((s, x) => s + x.n, 0)} rows), pixels ${c.pixelPct ?? 'n/a'}%`);
  if (a.admin || a.funnel) {
    if (!a.admin || !isLocalAdmin(a.admin) || !a.funnel) throw new Error("Provide --admin (local) and --funnel.");
    const url = a.admin.replace(/\/$/, "") + "/api/admin/leadgen/dyn/looks-move/" + encodeURIComponent(a.funnel) + "/picture-differences";
    const res = await fetch(url, { method: "PUT", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ cards: cards.map(({ width, sections, pixelPct }) => ({ width, sections, pixelPct })) }) });
    if (!res.ok) throw new Error("Picture differences were not saved.");
  }
  console.log(`remaining.json: ${cards.length} paired card(s)`);
}

async function main(argv: string[]): Promise<void> {
  const a = parse(argv);
  const capDir = a.captures ?? join(a.out, 'cap');
  mkdirSync(a.out, { recursive: true });
  if (a.after) {
    if (!a.captures) await walkAll(a, capDir, ['ours-after']);
    return remaining(capDir, a.out, a);
  }
  if (!a.captures) await walkAll(a, capDir, ['ref', 'ours']);
  return propose(a, capDir);
}

/** The command line (also reached through `npm run looks:copy`, scripts/dyn-look/copy.ts). */
export function cli(argv: string[]): void { main(argv).catch(e => { console.error('FATAL', e); process.exit(1); }); }
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) cli(process.argv.slice(2));
