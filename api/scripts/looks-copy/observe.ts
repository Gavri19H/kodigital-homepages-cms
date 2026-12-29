// Observation rows: for every paired card (ours vs original), one row per compared look property, read
// from frozen captures. Port of the evidence-pack measurement (property layer, motion, states, timing):
// same value strings and thresholds, but equal values are kept too, and a difference the measurement
// would discard for a value reason keeps its row with the reason in `noise`. Picture-diff drops are not ported.
// usage: npx tsx scripts/looks-copy/observe.ts <oursDir> <origDir> [--min-ours <n>] [--funnel <label>]

import { readFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { norm, pairCards } from './pair';
import { roleOf as capturedRole, type Role } from './roles';
import type { Box, CaptureCard, Inv, InvRow, ObsRow } from './types';

const px = (v?: string) => parseFloat(v as string);
const hexRgb = (h?: string) => { const m = (h || '').match(/^#([0-9A-F]{6})/i); if (!m) return null; const v = parseInt(m[1]!, 16); return [(v >> 16) & 255, (v >> 8) & 255, v & 255] as const; };
const lab = (c: readonly number[]) => {
  const f = (x: number) => { x /= 255; return x > 0.04045 ? Math.pow((x + 0.055) / 1.055, 2.4) : x / 12.92; };
  const [r, g, b] = c.map(f) as [number, number, number];
  const t = (v: number) => v > 0.008856 ? Math.cbrt(v) : 7.787 * v + 16 / 116;
  const X = t((r * 0.4124 + g * 0.3576 + b * 0.1805) / 0.95047), Y = t(r * 0.2126 + g * 0.7152 + b * 0.0722), Z = t((r * 0.0193 + g * 0.1192 + b * 0.9505) / 1.08883);
  return [116 * Y - 16, 500 * (X - Y), 200 * (Y - Z)] as const;
};
const dE = (a?: string, b?: string) => { const x = hexRgb(a), y = hexRgb(b); if (!x || !y) return 99; const p = lab(x), q = lab(y); return Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]); };
const EMOJI = /^[\p{Extended_Pictographic}‍️\s]+$/u;
const nb = (x?: string) => (!x || /\bnone$/.test(x) || /^0\/0\/0\/0/.test(x)) ? 'none' : x;
/** r4 B1: the stored border keeps a clear border's width ("2/2/2/2 solid none" takes 2 px and lets a state colour it). */
const nbw = (x?: string) => (x && /^[\d.]+\/[\d.]+\/[\d.]+\/[\d.]+ (?!none)\S+ none$/.test(x) && !/^0\/0\/0\/0/.test(x) ? x : nb(x));
const ns = (x?: string) => (!x || x === 'none') ? 'none' : x;
const shAlpha = (s?: string) => { if (!s || s === 'none') return 0; const m = s.match(/@([0-9.]+)/g); return m ? Math.max(...m.map(x => +x.slice(1))) : 1; };
const radN = (r?: string) => { if (!r) return 0; const v = px(r.split('/')[0]); return r.includes('%') ? (v >= 50 ? 9999 : v) : v; };
const left = (a?: string) => (a || '').replace('start', 'left');
const decorated = (x: InvRow) => !!(x.bg || nb(x.b) !== 'none' || ns(x.sh) !== 'none' || x.br);
const TEXT: Role = { part: 'content', el: 'text', key: 'content › text' };
const PIC: Role = { part: 'content', el: 'picture', key: 'content › picture' };
const BUTTON: Role = { part: 'part-button', el: 'button', key: 'part-button › button' };
const action = (r: InvRow) => !r.pseudo && (r.tag === 'button' || r.tag === 'a' || r.role === 'button');
const label = (text?: string) => text?.trim().replace(/\s+/g, ' ').toLowerCase();

// the box that draws around a text row (itself when it is decorated, else the smallest decorated row around it)
function boxOf(rows: InvRow[], r: InvRow, W: number): InvRow | null {
  if (r.self || (r.t && !r.pseudo && (r.bg || r.bgi || nb(r.b) !== 'none' || ns(r.sh) !== 'none')) || /^(button|input|select|textarea)$/.test(r.tag) && (r.bg || nb(r.b) !== 'none' || ns(r.sh) !== 'none' || r.br)) return r;
  let best: InvRow | null = null;
  for (const x of rows) {
    if (x === r || x.pseudo || !decorated(x)) continue;
    const [X, Y, Wd, Hd] = x.box, [x0, y0, w0, h0] = r.box;
    if (X <= x0 + 1 && Y <= y0 + 1 && X + Wd >= x0 + w0 - 1 && Y + Hd >= y0 + h0 - 1 && (!best || Wd * Hd < best.box[2] * best.box[3])) best = x;
  }
  return best && best.box[3] < 400 && best.box[2] < (W >= 1000 ? 900 : W) ? best : null;
}
/** The frame band around a row: our page's innermost frame region; the original's smallest row around it, at most
 *  120 px tall and at least 90 % as wide as the column (the widest row around it at least half the screen tall). */
function bandOf(inv: Inv, z: InvRow): InvRow | undefined {
  const around = inv.rows.filter(x => x !== z && !x.pseudo && x.box[0] <= z.box[0] + 1 && x.box[1] <= z.box[1] + 1 && x.box[0] + x.box[2] >= z.box[0] + z.box[2] - 1 && x.box[1] + x.box[3] >= z.box[1] + z.box[3] - 1);
  const small = (xs: InvRow[]) => xs.sort((p, q) => p.box[2] * p.box[3] - q.box[2] * q.box[3])[0];
  const reg = small(around.filter(x => /data-frame-region=/.test(x.da || '') && x.box[3] <= 120));
  if (reg) return reg;
  const colW = Math.max(0, ...around.filter(x => x.box[3] >= 0.5 * inv.ih).map(x => x.box[2])) || inv.iw;
  return small(around.filter(x => x.box[3] <= 120 && x.box[2] >= 0.9 * colW));
}

// ---------- where our element is stored: section, part type, part index ----------
/** Same-type stored index within the section, or DOM order for historical captures. */
export interface Loc { section?: string; partType?: string; partIndex?: number; questionId?: string; inferred?: boolean }
const SEC = /data-lg-section-id=([^,\]\s|]+)/, CT = /(?:data-component-type=|data-lg-dyn=(?=Visual\b))([A-Za-z]+)/;
const MARK = /(?:^|[\s,\[])data-lg-part=([^,\]\s]*)/g;
/** Outer root first, including wrappers with no inventory row. Never infer a marked section by geometry. */
export function markedPath(r: InvRow) {
  if (r.pseudo || !(r.da?.includes('data-lg-part=') || r.anc?.includes('data-lg-part='))) return [];
  const chain = [r.da ?? '', ...(r.anc?.split(' < ') ?? [])];
  const end = chain.findIndex(g => SEC.test(g));
  const section = chain[end]?.match(SEC)?.[1] ?? '';
  const path: { section: string; partType: string; partIndex?: number; own: boolean }[] = [];
  for (const [i, g] of chain.entries()) {
    const marks = [...g.matchAll(MARK)];
    const type = g.match(/(?:^|[\s,\[])data-(?:component-type|lg-dyn)=([^,\]\s]*)/)?.[1];
    if (marks.length || type) {
      const m = marks[0]?.[1]?.match(/^([A-Za-z][\w-]*):(0|[1-9]\d*)$/);
      const index = Number(m?.[2]);
      const valid = section && marks.length === 1 && Number.isSafeInteger(index) && (type === undefined || m?.[1] === type);
      path.push({ section, partType: type ?? m?.[1] ?? '', partIndex: valid ? index : undefined, own: i === 0 });
    }
    if (i === end) break;
  }
  return path.reverse();
}
const FRAME_ROOT = /^lg-frame\.lg-frame--[\w-]+\[data-lg-ready=1\]$/;
const inBox = (r: InvRow, o: InvRow) => { const [x, y, w, h] = r.box, [X, Y, W, H] = o.box; return x >= X - 2 && x + w <= X + W + 2 && y >= Y - 2 && y + h <= Y + H + 2; };
const clsKey = (r: InvRow) => (r.lc || (r.cls || '').replace(/\./g, ' ')).trim().split(/\s+/).join('.');
const locCache = new WeakMap<Inv, Map<InvRow, Loc>>();
export function locateAll(inv: Inv): Map<InvRow, Loc> {
  const hit = locCache.get(inv); if (hit) return hit;
  const rows = inv.rows, n = rows.length, out = new Map<InvRow, Loc>();
  const area = (j: number) => rows[j]!.box[2] * rows[j]!.box[3];
  const direct = rows.map(r => r.da?.match(SEC)?.[1] ?? r.anc?.match(SEC)?.[1]);
  const marked = rows.map(r => markedPath(r).at(-1));
  const own = rows.map((r, i) => r.pseudo || marked[i] ? undefined : r.da?.match(CT)?.[1]);
  const sec = direct.slice();
  // ancestor chain cut short, or inside the content mount without a section id: the smallest enclosing row that carries one
  for (let i = 0; i < n; i++) {
    const r = rows[i]!; if (sec[i] || r.pseudo || !r.anc) continue;
    if (!/lg-content/.test(r.anc) && FRAME_ROOT.test(r.anc.split(' < ').pop()!)) continue;
    let best = -1;
    for (let j = 0; j < n; j++) if (j !== i && direct[j] && inBox(r, rows[j]!) && (best < 0 || area(j) < area(best))) best = j;
    if (best >= 0) sec[i] = direct[best];
  }
  // part roots in DOM order: rows whose own data carries a part type, and part elements seen only in ancestor chains
  const roots: { section: string; type: string; questionId?: string }[] = [];
  const rowRoot = new Map<number, number>(), open = new Map<string, number>();
  // Historical DOM order can skip hidden parts. Keep the root's own identity for content lookup.
  const addRoot = (section: string, type: string, attrs?: string) => roots.push({ section, type,
    questionId: attrs?.match(/\bdata-question-id=([^,\]\s|]+)/)?.[1] }) - 1;
  // the nearest earlier row of this section that has a part type, encloses row i and has these classes
  const rowFor = (i: number, cls: string, type?: string) => { for (let j = i - 1; j >= 0; j--) if (sec[j] === sec[i] && own[j] && (!type || own[j] === type) && inBox(rows[i]!, rows[j]!) && clsKey(rows[j]!) === cls) return j; return -1; };
  const rootIdx: (number | undefined)[] = [];
  for (let i = 0; i < n; i++) {
    const s = sec[i]; if (!s || rows[i]!.pseudo || marked[i]) continue;
    if (own[i]) { rowRoot.set(i, addRoot(s, own[i]!, rows[i]!.da)); rootIdx[i] = rowRoot.get(i); }
    const chain = rows[i]!.anc ? rows[i]!.anc!.split(' < ') : [];
    const cut = chain.findIndex(g => SEC.test(g)); const near = cut < 0 ? chain : chain.slice(0, cut);
    // part elements of the chain that are not rows: one root per unbroken run of rows inside them
    const keys = new Map<string, number>(); let nearest: number | undefined;
    for (let k = 0; k < near.length; k++) {
      const t = near[k]!.match(CT)?.[1]; if (!t) continue;
      const j = rowFor(i, near[k]!.replace(/\[.*$/, ''), t);
      const v = j >= 0 ? rowRoot.get(j)! : (keys.set(s + ' ' + near.slice(k).join(' < '), -1), -1);
      if (nearest === undefined) nearest = v >= 0 ? v : -1 - k;
    }
    for (const key of [...open.keys()]) if (!keys.has(key)) open.delete(key);
    for (const key of keys.keys()) if (!open.has(key)) open.set(key, addRoot(s, key.match(CT)![1]!, key.split(' < ')[0]));
    if (rootIdx[i] === undefined && nearest !== undefined) rootIdx[i] = nearest >= 0 ? nearest : open.get(s + ' ' + near.slice(-1 - nearest).join(' < '));
    // no part type in the chain: the direct parent, when it is an enclosing row with a part type
    if (rootIdx[i] === undefined && near.length) { const j = rowFor(i, near[0]!.replace(/\[.*$/, '')); if (j >= 0) rootIdx[i] = rowRoot.get(j); }
  }
  const index = roots.map((r, k) => roots.slice(0, k).filter(q => q.section === r.section && q.type === r.type).length);
  for (let i = 0; i < n; i++) {
    const s = sec[i], k = rootIdx[i]; if (!s || rows[i]!.pseudo) continue;
    const position = marked[i];
    if (position) {
      const { section, partType, partIndex } = position;
      if (partIndex !== undefined) out.set(rows[i]!, { section, partType, partIndex });
      continue;
    }
    const loc: Loc = k === undefined ? { section: s } : { section: s, partType: roots[k]!.type, partIndex: index[k]! };
    if (k !== undefined && (loc.partType === 'TextBlock' || loc.partType === 'ContinueButton')) {
      const { questionId } = roots[k]!;
      const unique = questionId && !roots.some((q, j) => j !== k && q.section === s && q.type === loc.partType && q.questionId === questionId);
      if (unique) loc.questionId = questionId;
      else loc.inferred = true;
    }
    out.set(rows[i]!, loc);
  }
  locCache.set(inv, out); return out;
}
/** Hover rows carry their own marker. Historical hover rows need a match in the settled inventory. */
function locIn(inv: Inv, r?: InvRow | null): Loc | undefined {
  if (!r) return undefined; const all = locateAll(inv); const hit = all.get(r); if (hit || inv.rows.includes(r)) return hit;
  const position = markedPath(r).at(-1);
  if (position) return position.partIndex === undefined ? undefined : position;
  const same = inv.rows.filter(z => !z.pseudo && z.tag === r.tag && z.lc === r.lc && z.da === r.da && z.anc === r.anc);
  const d = (z: InvRow) => Math.hypot(z.box[0] - r.box[0], z.box[1] - r.box[1]);
  const best = same.sort((a, b) => d(a) - d(b))[0]; return best && all.get(best);
}

type Add = (role: Role, prop: string, ov: unknown, uv: unknown, item: string, noise?: string | null, at?: Loc) => void;
type Match = [InvRow, InvRow];
const sameLoc = (a?: Loc, b?: Loc) => !!a?.partType && a.partIndex !== undefined && a.section === b?.section && a.partType === b?.partType && a.partIndex === b.partIndex;
const media = (z: InvRow) => /^(img|svg|canvas|video)$/.test(z.tag);
const pinned = (z: InvRow) => /fixed|sticky|absolute/.test(z.pos || '') || z.role === 'dialog';
const painted = (z: InvRow) => !!z.bg && !/^(none|transparent|#[\da-f]{6}(00|@0))$/i.test(z.bg);

/** A binding can carry the words while its ancestor draws the TextBlock role.
 * Use the same owner for text, boxes and both endpoints of each measured gap. */
function roleOf(r: InvRow, rows: InvRow[]): Role {
  const mapped = capturedRole(r, rows);
  if (r.pseudo) return mapped;
  const { part } = mapped;
  let { el } = mapped;
  if (part === 'part-text') {
    const chain = [clsKey(r), ...(r.anc?.split(' < ') ?? [])];
    for (const group of chain) {
      const classes = group.split('[')[0]!.split(/[.\s]+/);
      if (classes.includes('lg-text-hl') || classes.includes('lg-text-strike') || r.tag === 'u' || (r.tag === 'strong' && !chain[0])) el = 'highlight';
      else if (classes.includes('lg-text-heading') || r.tag === 'h2') el = 'headline';
      else if (classes.includes('lg-category')) el = 'chip';
      else if (classes.includes('lg-helper')) el = 'helper text';
      else if (classes.includes('lg-text-body') || classes.includes('lg-text-li')) el = 'body text';
      else continue;
      break;
    }
  } else if (part === 'part-choice' && (el === 'answer other text' || el === 'answer other box') &&
      (r.tag === 'button' || r.role === 'button') && decorated(r) &&
      (r.da?.match(CT) ?? r.anc?.match(CT))?.[1] === 'ButtonAnswerGroup') {
    // Some captures keep the component marker but omit the answer button's class.
    el = r.t ? 'answer card+text' : 'answer card';
  } else if (part === 'part-multi-select' && el === 'answer icon/picture' && !media(r) && r.t) {
    // MultiChoiceCardGroup has no answer_picture selector, even for a glyph in lg-card-icon.
    el = 'answer other picture';
  }
  return el === mapped.el ? mapped : { part, el, key: part + ' › ' + el };
}

/** A marked image wrapper owns the dimensions, including both layers of a comparison.
 * Older inventories sometimes kept its marker only on the wrapper itself. */
function pictureRoot(inv: Inv, r: InvRow): InvRow {
  const parent = r.anc?.split(' < ').find(p => p.includes('data-component-type=ImageBlock'));
  if (!parent) return r;
  const node = parent.match(/data-lg-node=([^,\]\s]+)/)?.[1], loc = locIn(inv, r);
  const roots = inv.rows.filter(z => !z.pseudo && z.da?.includes('data-component-type=ImageBlock') &&
    (parent.includes('data-lg-part=') ? sameLoc(loc, locIn(inv, z)) :
      node ? z.da.split(' ').includes('data-lg-node=' + node) : inBox(r, z) && r.anc?.match(SEC)?.[1] === locIn(inv, z)?.section));
  return roots.length === 1 ? roots[0]! : r;
}

function diskAround(inv: Inv, svg: InvRow) {
  const disks = inv.rows.filter(z => !z.pseudo && !z.t && !pinned(z) && /^(div|span)$/.test(z.tag) &&
    (painted(z) || nb(z.b) !== 'none') && radN(z.br) >= z.box[2] / 2 && z.box[2] === z.box[3] && inBox(svg, z) &&
    !inv.rows.some(r => r !== svg && ((r.t || media(r)) && inBox(r, z) || media(r) && inBox(z, r))));
  return disks.length === 1 ? disks[0] : undefined;
}

/** Match visual owners in document order between the same two paired text rows.
 * A page edge may replace one anchor. Artwork in a different interval is never a fallback. */
function visuals(io: Inv, iu: Inv, matched: Match[], add: Add): Match[] {
  const pics = (inv: Inv) => {
    const hosts = inv.rows.filter(r => !r.pseudo && !pinned(r) && !r.t && r.role === 'img' && !media(r));
    return inv.rows.filter(r => !r.pseudo && !pinned(r) && !/data-lg-compare-handle=|data-lg-dyn-bars=/.test(r.anc || '') &&
      (hosts.includes(r) || (media(r) && !hosts.some(h => inBox(r, h)) &&
        ((r.box[2] >= 24 && r.box[3] >= 24) || (r.tag === 'svg' && diskAround(inv, r))))));
  };
  const po = pics(io), pu = pics(iu);
  const anchors = matched.filter(([r, x]) => norm(r.t) && !po.some(a => inBox(r, a)) && !pu.some(a => inBox(x, a)) &&
    !/data-lg-compare/.test(x.anc || ''));
  const intervals = (inv: Inv, list: InvRow[], side: 0 | 1) => {
    const order = new Map(inv.rows.map((r, i) => [r, i]));
    const bounds = anchors.map((m, id) => ({ id, i: order.get(m[side])! })).sort((a, b) => a.i - b.i);
    const groups = new Map<string, InvRow[]>();
    for (const r of list) {
      const i = order.get(r)!;
      const key = [bounds.filter(b => b.i < i).at(-1)?.id, bounds.find(b => b.i > i)?.id].join('/');
      const group = groups.get(key) ?? [];
      group.push(r); groups.set(key, group);
    }
    return groups;
  };
  const orig = intervals(io, po, 0), ours = intervals(iu, pu, 1);
  const pairs: Match[] = [], usedO = new Set<InvRow>(), usedU = new Set<InvRow>(), reserved = new Set<InvRow>();
  const pair = (a: InvRow, b: InvRow, outer = a) => {
    const root = pictureRoot(iu, b), at = locIn(iu, root);
    const mapped = roleOf(b, iu.rows);
    const role = mapped.el === 'chart box' && b.role === 'img'
      ? { ...mapped, el: 'chart drawing', key: mapped.part + ' › chart drawing' } : mapped;
    const item = (a.src || a.tag) + '↔' + (b.src || b.tag);
    const [, , w, h] = outer.box;
    const size = (z: InvRow, side: 0 | 1, inv: Inv) => {
      const [x, , width, height] = z.box;
      const fill = role.el === 'chart drawing' && width !== height && (width === inv.iw ||
        anchors.some(m => m[side].box[0] === x && m[side].box[2] === width));
      return (fill ? 'fill' : width) + 'x' + height;
    };
    add(role, 'picture.size', size(outer, 0, io), size(root, 1, iu), item,
      Math.abs(w - root.box[2]) > 2 || Math.abs(h - root.box[3]) > 2 ? null : 'within 2 px', at);
    usedO.add(a); usedU.add(b); pairs.push([outer, root]);
    if (outer !== a || !media(a)) return; // no crop or corner inference from a composed graphic
    const ra = radN(a.br), rb = radN(b.br);
    add(role, 'picture.corners', a.br || '0', b.br || '0', item, ra === rb ? 'same radius' : ra >= a.box[2] / 2 && rb >= b.box[2] / 2 ? 'both fully round' : null, locIn(iu, b));
    if (a.tag === 'img' && b.tag === 'img') add(role, 'picture.fit', a.fit, b.fit, item, (a.fit || '') !== (b.fit || '') ? null : 'same fit', locIn(iu, b));
  };
  for (const [key, us] of ours) {
    const b = us[0]!, role = roleOf(b, iu.rows);
    if (!us.some(z => /^(picture|answer icon\/picture|chart drawing|chart box)$/.test(roleOf(z, iu.rows).el))) continue;
    if (!anchors.length && us.every(z => roleOf(z, iu.rows).el === 'answer icon/picture')) continue;
    const os = orig.get(key) ?? [];
    for (const z of [...os, ...us]) reserved.add(z);
    const a = os[0]; if (!a) continue;
    // A chart can have coincident text and plot SVGs. A compare slider has two
    // source pictures of identical extent and a single stored ImageBlock.
    const compare = /data-lg-compare=/.test(b.anc || '');
    const chart = role.el === 'chart drawing' || role.el === 'chart box';
    if (us.length > 1 || os.length > 1) {
      if (!(chart || compare) || !us.every(z => sameLoc(locIn(iu, pictureRoot(iu, z)), locIn(iu, pictureRoot(iu, b))) &&
        (compare ? /data-lg-compare=/.test(z.anc || '') : z.box.join() === b.box.join())) ||
        !os.every(z => z.tag === a.tag && z.box.join() === a.box.join())) continue;
    }
    let outer = a;
    if (a.tag === 'svg' && b.tag === 'img') {
      const disk = diskAround(io, a);
      if (!disk || !anchors.length) continue;
      outer = disk;
    } else if (a.tag !== b.tag && !(chart && (a.role === 'img' || /^(svg|canvas)$/.test(a.tag)))) continue;
    pair(a, b, outer);
    os.forEach(z => usedO.add(z)); us.forEach(z => usedU.add(z));
  }
  // Keep the existing proximity and same-kind reading-order comparison for unanchored media.
  const left = (rs: InvRow[]) => rs.filter(z => !reserved.has(z) && !usedO.has(z) && !usedU.has(z));
  for (const a of left(po)) {
    const dist = (b: InvRow) => Math.hypot(b.box[0] - a.box[0] + (b.box[2] - a.box[2]) / 2, b.box[1] - a.box[1] + (b.box[3] - a.box[3]) / 2);
    const best = left(pu).filter(b => b.tag === a.tag).sort((p, q) => dist(p) - dist(q))[0];
    if (best && dist(best) <= 80) pair(a, best);
  }
  const rd = (p: InvRow, q: InvRow) => p.box[1] - q.box[1] || p.box[0] - q.box[0];
  for (const tag of new Set(left(po).map(a => a.tag))) {
    const ko = left(po).filter(a => a.tag === tag).sort(rd), ku = left(pu).filter(b => b.tag === tag).sort(rd);
    if (ko.length === ku.length) ko.forEach((a, i) => pair(a, ku[i]!));
  }
  for (const a of po) if (!usedO.has(a)) add(PIC, 'picture.only-in-original', `${a.tag} ${a.box[2]}x${a.box[3]} ${a.src || ''}`, '—', a.src || a.tag);
  for (const b of pu) if (!usedU.has(b)) add(PIC, 'picture.only-in-ours', '—', `${b.tag} ${b.box[2]}x${b.box[3]} ${b.src || ''}`, b.src || b.tag, null, locIn(iu, b));
  return pairs;
}

// A sheet can be as wide or as tall as the page. A photo crossing its top edge
// and the same enclosed text on both pages distinguish it from a page fill.
function sheets(io: Inv, iu: Inv, matched: Match[], pictures: Match[], add: Add): Match[] {
  const out: Match[] = [];
  const flow = matched.filter(([r, x]) => !pinned(r) && !pinned(x));
  for (const [photo, image] of pictures) {
    if (roleOf(image, iu.rows).el !== 'picture') continue;
    const gap = (z: InvRow, p: InvRow) => z.box[1] - p.box[1] - p.box[3];
    const below = (z: InvRow, p: InvRow) => !z.pseudo && !pinned(z) && !z.t && z.box[1] > p.box[1] &&
      z.box[0] < p.box[0] + p.box[2] && p.box[0] < z.box[0] + z.box[2] && gap(z, p) + z.box[3] > 0;
    const candidates = io.rows.filter(z => below(z, photo) && gap(z, photo) <= 0 &&
      (z.box[2] >= photo.box[2] || z.box[3] >= 400) &&
      ((painted(z) && (z.br || z.pad)) || nb(z.b) !== 'none' || shAlpha(z.sh) >= 0.05));
    for (const o of candidates) {
      const children = flow.filter(([r]) => inBox(r, o));
      if (children.length < 2 || candidates.some(z => z !== o && flow.every(([r]) => inBox(r, o) === inBox(r, z)))) continue;
      const panels = iu.rows.filter(z => below(z, image) && /^(info card|group box)$/.test(roleOf(z, iu.rows).el) &&
        locIn(iu, z)?.partType && flow.every(([r, x]) => inBox(r, o) === inBox(x, z)));
      if (panels.length !== 1 || out.some(([r, x]) => r === o || x === panels[0])) continue;
      const u = panels[0]!, role = roleOf(u, iu.rows), loc = locIn(iu, u), label = children[0]![0].t!.slice(0, 30);
      add(role, 'sheet.width', o.box[2] + 'px', u.box[2] + 'px', label, null, loc);
      add(role, 'sheet.above', gap(o, photo) + 'px', gap(u, image) + 'px', label, null, loc);
      add(role, 'sheet.padding', o.pad || '0', u.pad || '0', label, null, loc);
      out.push([o, u]);
    }
  }
  return out;
}

// The first text range may be an inline child of the actual heading. Its
// parent's padding stays inside the part, outside the preceding flow gap.
function outerBlock(inv: Inv, z: InvRow): InvRow {
  const roots = inv.rows.filter(r => !r.pseudo && !r.t && /^(h[1-6]|p)$/.test(r.tag) && inBox(z, r));
  return roots.length === 1 ? roots[0]! : z;
}

function firstInFlow(inv: Inv, first: InvRow): boolean {
  const y = first.box[1];
  if (pinned(first) || inv.sy || y < 0 || y > inv.ih / 4) return false;
  return !inv.rows.some(z => {
    if (z === first || z.pseudo || z.box[1] > y + 1 || z.box[2] <= 1 || z.box[3] <= 1 ||
        /data-frame-region=background\b/.test(z.da || '')) return false;
    // A reserved but empty band has no resolved bottom yet. Real, paired bands
    // already own their following gap in the regular X42 measurement.
    if (pinned(z) || /data-frame-region=(progress|header)\b/.test(z.da || '')) return true;
    if (inBox(first, z)) {
      const disp = (z as InvRow & { disp?: string }).disp || '';
      return /column/.test(disp) ? /j:(center|end|flex-end|space-around|space-evenly)/.test(disp) : /a:(center|end|flex-end)/.test(disp);
    }
    return !inBox(z, first) && !!(z.t || media(z) || decorated(z) || /^(button|input|select|textarea)$/.test(z.tag) ||
      /data-(lg-part|component-type)=/.test(z.da || ''));
  });
}

/** L4 sizes the pinned Continue itself, independently of the shared button width.
 * Pair through the label, which can be a span on either side of the comparison. */
function pinnedActions(io: Inv, iu: Inv, matched: Match[], add: Add) {
  const bottom = (r: InvRow) => r.box[1] + r.box[3];
  const clearance = (inv: Inv, r: InvRow) => inv.ih + (inv.sy ?? 0) - bottom(r);
  const low = (inv: Inv, r: InvRow) => r.box[1] - (inv.sy ?? 0) >= inv.ih / 2 && clearance(inv, r) >= -1;
  const fixed = (r: InvRow) => /^(fixed|sticky)\b/.test(r.pos ?? '');
  const gradient = (r: InvRow) => /\b(?:linear|radial)-gradient\(/i.test(r.bgi ?? '');
  const footer = (inv: Inv, b: InvRow) => inv.rows.slice(0, inv.rows.indexOf(b)).reverse().find(z =>
    !z.pseudo && !action(z) && !media(z) && fixed(z) && low(inv, z) && inBox(b, z));
  const stacked = (inv: Inv, b: InvRow) => inv.rows.some(z => !z.pseudo && fixed(z) && low(inv, z) &&
    z.box[1] >= bottom(b) - 1 && z.box[0] < b.box[0] + b.box[2] && b.box[0] < z.box[0] + z.box[2]);
  const pins = iu.rows.filter(r => action(r) && fixed(r) && low(iu, r) &&
    (roleOf(r, iu.rows).part === BUTTON.part || locIn(iu, r)?.partType === 'ContinueButton') &&
    !/data-lg-(pin|stick-fixed)=top/.test(r.da ?? ''));
  for (const pin of pins) {
    const at = locIn(iu, pin);
    if (at?.partType && at.partType !== 'ContinueButton') continue;
    const labels = matched.filter(([r, x]) => inBox(x, pin) && label(r.t) === label(x.t));
    const controls = io.rows.filter(z => action(z) && low(io, z) && labels.some(([r]) => inBox(r, z)));
    if (controls.length !== 1) continue;
    const button = controls[0]!;
    const item = labels.find(([r]) => inBox(r, button))![0].t!.slice(0, 30);
    const backing = footer(io, button);
    if (!backing && !fixed(button)) continue;
    // A section pseudo is recorded at the host box, which need not intersect a fixed descendant.
    const fade = (inv: Inv, b: InvRow, wrapper?: InvRow) => !!(wrapper && gradient(wrapper)) ||
      (inv === iu && /\bdata-lg-pin-fade=/.test(b.da ?? '')) || inv.rows.some((z, i) => {
        if (z.tag !== 'section::before' || !/^fixed\b/.test(z.pos ?? '') || !gradient(z)) return false;
        const host = inv.rows[i - 1];
        const section = z.da?.match(SEC)?.[1] ?? z.anc?.match(SEC)?.[1] ?? (host?.tag === 'section' && host.da?.match(SEC)?.[1]);
        if (section && section !== (b.anc?.match(SEC)?.[1] ?? b.da?.match(SEC)?.[1])) return false;
        if (inv === iu) return !!section || pins.length === 1;
        // A reference section may also draw a fixed header or a full-page backdrop.
        const [top, left] = ((z as InvRow & { at?: string }).at ?? '').split(',').map(parseFloat);
        const y = b.box[1] - (inv.sy ?? 0), h = px(String(z.h)), w = px(String(z.w ?? inv.iw));
        return !!section && top !== undefined && left !== undefined && top >= inv.ih / 2 &&
          h > 0 && top < y + b.box[3] && top + h > y && w > 0 && left < b.box[0] + b.box[2] && left + w > b.box[0];
      });
    add(BUTTON, 'pin.fade', fade(io, button, backing), fade(iu, pin, footer(iu, pin)), item, null, at);
    const [x, , w] = button.box;
    if (w <= 0 || x < 0 || Math.abs(io.iw - w - 2 * x) > 1 || /data-l4-width=fit\b/.test(pin.da ?? '')) continue;
    add(BUTTON, 'pin.width', w + 'px', pin.box[2] + 'px', item, null, at);
    // Other pinned content and separate footer notes contribute to the clearance.
    if (stacked(io, button) || stacked(iu, pin)) continue;
    if (backing && io.rows.some(z => !z.pseudo && (z.t || media(z)) && inBox(z, backing) && z.box[1] >= bottom(button) - 1)) continue;
    let gap = Math.max(0, clearance(io, button));
    const pad = Number(backing?.pad?.split('/')[2]);
    // The inventory rounds the origin and height independently.
    if (backing && Math.abs(clearance(io, backing)) <= 1 && Math.abs(gap - pad) <= 1) gap = pad;
    add(BUTTON, 'pin.bottom', gap + 'px', Math.max(0, clearance(iu, pin)) + 'px', item, null, at);
  }
  return pins;
}

// ---------- properties of the settled page ----------
function diffInv(io: Inv, iu: Inv, W: number, add: Add): [InvRow, InvRow][] {
  const PG: Role = { part: 'theme-frame', el: 'page/column', key: 'theme-frame › page/column' };
  const L = (r?: InvRow | null) => locIn(iu, r);
  const tu = iu.rows.filter(r => r.t && !r.pseudo && !/data-lg-compare-handle=/.test(r.anc || '')), to = io.rows.filter(r => r.t && !r.pseudo);
  const used = new Set<InvRow>(); const matched: [InvRow, InvRow][] = [];
  for (const r of to) {
    const k = norm(r.t); let best = tu.find(x => !used.has(x) && norm(x.t) === k);
    if (!best) best = tu.find(x => { if (used.has(x)) return false; const a = norm(x.t); return a.length > 3 && k.length > 3 && (a.includes(k) || k.includes(a)) && Math.min(a.length, k.length) / Math.max(a.length, k.length) > 0.6; });
    if (best) { used.add(best); matched.push([r, best]); }
    else add(TEXT, 'text.only-in-original', r.t!.slice(0, 50), '—', r.t!.slice(0, 30), EMOJI.test(r.t!) ? 'colour emoji only' : null);
  }
  for (const x of tu) if (!used.has(x)) add(TEXT, 'text.only-in-ours', '—', x.t!.slice(0, 50), x.t!.slice(0, 30), /lg-runtime-notice|lg-label/.test(x.lc || '') ? 'runtime notice or hidden label' : EMOJI.test(x.t!) ? 'colour emoji only' : x.box[2] <= 1 && x.box[3] <= 1 ? 'element at most 1 px' : null, L(x));
  const pins = pinnedActions(io, iu, matched, add);
  const pictures = visuals(io, iu, matched, add);
  const panels = sheets(io, iu, matched, pictures, add), sheet = new Set(panels.flat());
  const pageBg = (inv: Inv) => inv.rows.filter(r => !sheet.has(r) && !r.pseudo && r.bg && r.box[2] >= inv.iw * 0.95 && r.box[3] >= inv.ih * 0.5).at(-1)?.bg ?? (inv.bodyBg !== 'none' ? inv.bodyBg : inv.htmlBg);
  const pbo = pageBg(io), pbu = pageBg(iu);
  add(PG, 'page.bg', pbo, pbu, 'page', dE(pbo, pbu) < 2.3 ? 'colour difference below 2.3 dE (not visible)' : null);
  const colRow = (inv: Inv) => inv.rows.filter(r => !sheet.has(r) && !r.pseudo && !r.t && (r.bg || r.sh || r.b) && r.box[2] >= 280 && r.box[2] <= inv.iw * 0.9 && r.box[3] >= inv.ih * 0.5).sort((a, b) => b.box[2] * b.box[3] - a.box[2] * a.box[3])[0];
  if (W >= 700) {
    const co = colRow(io), cu = colRow(iu); const fmt = (c?: InvRow) => c ? `${c.box[2]}px wide at x${c.box[0]} ${c.bg || 'none'}${ns(c.sh) !== 'none' ? ' shadow' : ''}` : 'no column box';
    add(PG, 'column.box', fmt(co), fmt(cu), 'content column', !co !== !cu || (co && cu && (Math.abs(co.box[2] - cu.box[2]) > 2 || co.bg !== cu.bg)) ? null : 'column width within 2 px and same fill');
  }
  add(PG, 'page.sideways-scroll', io.sw + '/' + io.iw, iu.sw + '/' + iu.iw, 'page', iu.sw > iu.iw + 1 ? null : 'our page is not wider than the screen');
  const usedBox = new Set<string>();
  for (const [r, x] of matched) {
    const role = roleOf(x, iu.rows); const el = r.t!.slice(0, 30); const emoji = EMOJI.test(r.t!);
    const chk = (prop: string, ov: unknown, uv: unknown, noise: string | null) => add(role, prop, ov, uv, el, noise, L(x));
    if (r.fs && x.fs) { const d = Math.abs(px(r.fs) - px(x.fs)); chk('text.size', r.fs, x.fs, d < 0.5 ? 'under 0.5 px' : emoji && d < 2 ? 'emoji under 2 px' : null); }
    if (r.fw && x.fw) chk('text.weight', r.fw, x.fw, emoji ? 'weight on a colour emoji (no effect)' : null);
    if (r.ff && x.ff) chk('text.font', r.ff.toLowerCase(), x.ff.toLowerCase(), emoji ? 'font on a colour emoji' : null);
    const plab = role.el === 'progress label'; // colours: the progress block below (active vs others)
    if (r.c && x.c && !plab) chk('text.colour', r.c, x.c, emoji ? 'text colour on a colour emoji (does not repaint it)' : dE(r.c, x.c) < 2.3 ? 'colour difference below 2.3 dE' : null);
    if (r.ls && x.ls) { const a = r.ls === 'normal' ? 0 : px(r.ls), b = x.ls === 'normal' ? 0 : px(x.ls); chk('text.letter-spacing', r.ls, x.ls, Math.abs(a - b) < 0.1 ? 'normal vs 0 / under 0.1 px' : null); }
    // X45: line height as a ratio of the text size, to 0.01 (what the original sets is drawn as stored: no px tolerance)
    if (r.lh && x.lh) { const ratio = (v: InvRow) => v.lh === 'normal' ? 'normal' : `${Number((px(v.lh!) / px(v.fs!)).toFixed(2))}x`; chk('text.line-height', ratio(r), ratio(x), r.lh === 'normal' ? 'the original sets no line height' : null); }
    // X47: the browser's text smoothing (the original sets it on body; captured as sm when the rig records it)
    if (r.sm && x.sm) chk('text.smoothing', r.sm, x.sm, null);
    chk('text.case', r.tt || 'none', x.tt || 'none', null);
    if (r.al && x.al) chk('text.align', left(r.al), left(x.al), (r.box[2] < 0.5 * W && Math.abs(r.box[0] - x.box[0]) <= 2) ? 'alignment inside a box that hugs the text (no effect)' : null);
    chk('text.italic', r.fst || 'normal', x.fst || 'normal', null); chk('text.decoration', r.td || 'none', x.td || 'none', null);
    chk('text.opacity', r.op, x.op, Math.abs((r.op || 1) - (x.op || 1)) > 0.1 ? null : 'opacity difference 0.1 or less');
    const bo = boxOf(io.rows, r, W), bu = boxOf(iu.rows, x, W);
    // centred text: compare centres, not element edges
    const ctr = left(r.al) === 'center' && left(x.al) === 'center'; const ex0 = ctr ? r.box[0] + r.box[2] / 2 : r.box[0], ex1 = ctr ? x.box[0] + x.box[2] / 2 : x.box[0];
    const kind = r.al && x.al && left(r.al) !== left(x.al) ? 'pos.x.alignment' : bo && bu && Math.abs(bo.box[0] - bu.box[0]) <= 2 ? 'pos.x.inner-layout' : 'pos.x.column';
    chk(kind, Math.round(ex0) + 'px' + (ctr ? ' (centre)' : ''), Math.round(ex1) + 'px' + (ctr ? ' (centre)' : ''), Math.abs(ex0 - ex1) > 2 ? null : 'within 2 px');
    if ((bo && sheet.has(bo)) || (bu && sheet.has(bu))) continue;
    // A frame band the original draws with no box at all is a measured fact (our frame draws a default band).
    // (named after the frame region around the element, so it and the region's own box rows at other widths are one role)
    if (!bo && !bu) {
      if (role.part.startsWith('theme-')) {
        const reg = iu.rows.filter(z => /data-frame-region=/.test(z.da || '') && z.box[0] <= x.box[0] && z.box[1] <= x.box[1] && z.box[0] + z.box[2] >= x.box[0] + x.box[2] && z.box[1] + z.box[3] >= x.box[1] + x.box[3])
          .sort((p, q) => p.box[2] * p.box[3] - q.box[2] * q.box[3])[0]; // the innermost region
        const rr = reg ? roleOf(reg, iu.rows) : role;
        add(rr, 'box.presence', 'no box', 'no box', el, null, L(x));
        // The band still has a place and padding when it draws nothing (a full-width band is no "box" above): the
        // original's band = the smallest full-width row around the element, at most 120 px tall; ours = the region.
        const band = bandOf(io, r);
        if (band && reg && !usedBox.has('band:' + rr.key)) {
          usedBox.add('band:' + rr.key);
          add(rr, 'box.padding', band.pad || '0', reg.pad || '0', el, null, L(x));
          add(rr, 'box.height', band.box[3] + 'px', reg.box[3] + 'px', el, Math.abs(band.box[3] - reg.box[3]) > 2 ? null : 'within 2 px', L(x));
          add(rr, 'band.top', band.box[1] + 'px', reg.box[1] + 'px', el, Math.abs(band.box[1] - reg.box[1]) > 2 ? null : 'within 2 px', L(x));
        }
      }
      continue;
    }
    const brole = bu ? roleOf(bu, iu.rows) : role;
    const bchk = (prop: string, ov: unknown, uv: unknown, noise: string | null) => add(brole, prop, ov, uv, el, noise, L(bu ?? x));
    if (!bo || !bu) {
      const invisible = (b: InvRow | null, pg?: string) => !b || (!(b.b && nb(b.b) !== 'none') && shAlpha(b.sh) < 0.05 && (!b.bg || dE(b.bg, pg) < 2.3) && !b.bgi);
      bchk('box.presence', bo ? `${bo.bg || ''} ${bo.box[2]}x${bo.box[3]}` : 'no box', bu ? `${bu.bg || ''} ${bu.box[2]}x${bu.box[3]}` : 'no box', invisible(bo, pageBg(io)) && invisible(bu, pageBg(iu)) ? 'box has no visible edge (fill = page, no border/shadow)' : null);
      continue;
    }
    const bk = 'box:' + bo.box.join() + bu.box.join(); if (usedBox.has(bk)) continue; usedBox.add(bk);
    if (!pins.includes(bu)) bchk('box.width', bo.box[2] + 'px', bu.box[2] + 'px', Math.abs(bo.box[2] - bu.box[2]) > 2 ? null : 'within 2 px');
    bchk('box.height', bo.box[3] + 'px', bu.box[3] + 'px', Math.abs(bo.box[3] - bu.box[3]) > 2 ? null : 'within 2 px');
    bchk('box.fill', (bo.bg || 'none') + (bo.bgi ? ' ' + bo.bgi.slice(0, 60) : ''), (bu.bg || 'none') + (bu.bgi ? ' ' + bu.bgi.slice(0, 60) : ''), bo.bg && bu.bg && !bo.bgi && !bu.bgi && dE(bo.bg, bu.bg) < 2.3 ? 'colour difference below 2.3 dE' : null);
    bchk('box.border', nbw(bo.b), nbw(bu.b), null);
    const ro = radN(bo.br), ru = radN(bu.br);
    bchk('box.corners', bo.br || '0', bu.br || '0', (ro >= Math.min(bo.box[2], bo.box[3]) / 2 && ru >= Math.min(bu.box[2], bu.box[3]) / 2) ? 'both fully round (e.g. 9999 vs 999 px)' : Math.abs(ro - ru) <= 1 ? 'under 1 px' : null);
    bchk('box.shadow', ns(bo.sh), ns(bu.sh), shAlpha(bo.sh) < 0.05 && shAlpha(bu.sh) < 0.05 ? 'both shadows invisible (alpha < 0.05)' : null);
    bchk('box.padding', bo.pad || '0', bu.pad || '0', null);
    // r4 B4: an answer card whose words sit in an inner box (a label band) is measured for its own box too
    const co = around(io.rows, bo), cu = around(iu.rows, bu), crole = cu && roleOf(cu, iu.rows);
    if (co && cu && crole && /^answer card/.test(crole.el) && !/^answer card/.test(brole.el) && !usedBox.has('box:' + co.box.join() + cu.box.join())) {
      usedBox.add('box:' + co.box.join() + cu.box.join());
      const cchk = (prop: string, ov: unknown, uv: unknown, noise: string | null) => add(crole, prop, ov, uv, el, noise, L(cu));
      cchk('box.width', co.box[2] + 'px', cu.box[2] + 'px', Math.abs(co.box[2] - cu.box[2]) > 2 ? null : 'within 2 px');
      cchk('box.height', co.box[3] + 'px', cu.box[3] + 'px', Math.abs(co.box[3] - cu.box[3]) > 2 ? null : 'within 2 px');
      cchk('box.fill', co.bg || 'none', cu.bg || 'none', co.bg && cu.bg && dE(co.bg, cu.bg) < 2.3 ? 'colour difference below 2.3 dE' : null);
      cchk('box.border', nbw(co.b), nbw(cu.b), null);
      cchk('box.corners', co.br || '0', cu.br || '0', Math.abs(radN(co.br) - radN(cu.br)) <= 1 ? 'under 1 px' : null);
      cchk('box.shadow', ns(co.sh), ns(cu.sh), shAlpha(co.sh) < 0.05 && shAlpha(cu.sh) < 0.05 ? 'both shadows invisible (alpha < 0.05)' : null);
    }
    const fp = (inv: Inv, b: InvRow) => inv.rows.filter(z => z.pseudo && z.box.join() === b.box.join()).map(q => `${q.tag.split(':').pop()} ${q.w}x${q.h} ${q.bg || ''} ${nb(q.b) !== 'none' ? q.b : ''} ${q.br || ''}`.replace(/\s+/g, ' ').trim()).join(' + ') || 'none';
    const ans = /(choice|multi|picture-answers|yes-no)/.test(brole.part); const pel = ans ? 'answer tick/circle' : 'decoration';
    add({ part: brole.part, el: pel, key: brole.part + ' › ' + pel }, 'pseudo.look', fp(io, bo), fp(iu, bu), el, null, L(bu));
  }
  // Gaps (G1 round 2, agreed with S2; X30: the whole visible gap belongs to the lower element). Each endpoint is its own
  // visible box: the largest drawing box around it that holds no other endpoint (an answer card around its icon and
  // words, a button around its label), else the element's line box. A box draws when its fill differs from what is
  // behind it, or it has a border or a visible shadow. Pictures and drawing boxes without text are endpoints too; they
  // are paired by place and size; one only one page has is skipped. The gap runs
  // from the nearest endpoint above that overlaps sideways (side-by-side elements get no gap).
  const inside = (o: Box, i: Box) => o[0] <= i[0] + 1 && o[1] <= i[1] + 1 && o[0] + o[2] >= i[0] + i[2] - 1 && o[1] + o[3] >= i[1] + i[3] - 1;
  const area = (z: InvRow) => z.box[2] * z.box[3];
  const draws = (inv: Inv, z: InvRow) => {
    if (z.pseudo) return false;
    if (nb(z.b) !== 'none' || shAlpha(z.sh) >= 0.05 || !!z.bgi) return true;
    if (!z.bg || /^#[0-9A-F]{6}00$|transparent/i.test(z.bg)) return false;
    const behind = inv.rows.filter(y => y !== z && !y.pseudo && y.bg && !/^#[0-9A-F]{6}00$|transparent/i.test(y.bg) && area(y) > area(z) && inside(y.box, z.box))
      .sort((p, q) => area(p) - area(q))[0];
    return dE(z.bg, behind?.bg ?? pageBg(inv)) >= 2.3;
  };
  // own box: holds no other drawing box that holds an endpoint (so a card owns its icon and words, a grid or column
  // owns nothing), and is not page-sized (taller than half the screen).
  const own = (inv: Inv, leaf: InvRow, leaves: InvRow[]) => {
    const boxes = inv.rows.filter(z => !sheet.has(z) && draws(inv, z) && leaves.some(o => inside(z.box, o.box)));
    return boxes.filter(z => z !== leaf && inside(z.box, leaf.box) && z.box[3] <= inv.ih * 0.5 && !boxes.some(y => y !== z && area(y) < area(z) && inside(z.box, y.box) && !inside(y.box, leaf.box) && leaves.some(o => inside(y.box, o.box))))
      .reduce<InvRow>((best, z) => (area(z) > area(best) ? z : best), leaf);
  };
  type Unit = { o: InvRow; u: InvRow | null; t: string };
  const units: Unit[] = [];
  const lo = matched.map(m => m[0]), lu = matched.map(m => m[1]);
  for (const [r, x] of matched) {
    const o = own(io, r, lo);
    if (!units.some(v => v.o === o)) units.push({ o, u: own(iu, x, lu), t: r.t! });
  }
  // pictures and drawing boxes with no text, outside every text endpoint's box, outermost only
  const bare = (inv: Inv, ends: InvRow[]) => {
    const c = inv.rows.filter(z => !z.pseudo && !z.t && (draws(inv, z) || /^(img|svg|canvas|video)$/.test(z.tag)) && z.box[2] >= 2 && z.box[3] >= 2
      && !ends.some(e => inside(z.box, e.box) || inside(e.box, z.box)));
    return c.filter(z => !c.some(y => y !== z && area(y) > area(z) && inside(y.box, z.box))).sort((p, q) => p.box[1] - q.box[1] || p.box[0] - q.box[0]);
  };
  const bo = bare(io, units.map(v => v.o)), bu = bare(iu, units.map(v => v.u!));
  // pair them by place and size: closest centre among boxes of similar size (each at most twice the other), one to one
  const ctr = (z: InvRow) => [z.box[0] + z.box[2] / 2, z.box[1] + z.box[3] / 2];
  const like = (p: InvRow, q: InvRow) => [2, 3].every(i => Math.max(p.box[i]!, 1) / Math.max(q.box[i]!, 1) <= 2 && Math.max(q.box[i]!, 1) / Math.max(p.box[i]!, 1) <= 2);
  const cand = bo.flatMap(z => bu.filter(y => like(z, y)).map(y => ({ z, y, d: Math.hypot(ctr(z)[0]! - ctr(y)[0]!, ctr(z)[1]! - ctr(y)[1]!) })))
    .filter(c => c.d <= io.iw * 0.25).sort((p, q) => p.d - q.d);
  const takenO = new Map<InvRow, InvRow>(), takenU = new Set<InvRow>();
  // A confirmed photo still separates its heading and caption when its size
  // changes enough to fail the proximity test. Keep nested artwork inside its unit.
  for (const [o, u] of pictures) {
    if (!bo.includes(o) || roleOf(u, iu.rows).el !== 'picture') continue;
    const layers = bu.filter(y => y === u || pictureRoot(iu, y) === u);
    if (!layers.length) continue;
    takenO.set(o, u);
    layers.forEach(y => takenU.add(y));
  }
  for (const c of cand) if (!takenO.has(c.z) && !takenU.has(c.y)) { takenO.set(c.z, c.y); takenU.add(c.y); }
  for (const [z, y] of takenO) units.push({ o: z, u: y, t: '(' + z.tag + ')' });
  // Progress steps (X34): per step label, the thin bars just below it. Two bars: the wider is the track, the narrower
  // the fill. One bar: a fill (a completed step is a full-width fill), unless its colour differs from the fill colour
  // the card shows elsewhere (two bars, or a bar narrower than its label): then it is a track.
  // A step with a fill is picked (active or completed): its label colour is the picked colour; the others' is text.colour.
  const plabs = matched.filter(([, x]) => roleOf(x, iu.rows).el === 'progress label');
  if (plabs.length) {
    const steps = (inv: Inv, labs: InvRow[]) => {
      const per = labs.map(l => ({ l, bars: inv.rows.filter(z => !z.pseudo && !z.t && z.bg && z.box[3] > 0 && z.box[3] <= 8 && z.box[2] >= 4
        && z.box[1] >= l.box[1] + l.box[3] - 1 && z.box[1] <= l.box[1] + l.box[3] + 24
        && z.box[0] < l.box[0] + l.box[2] && l.box[0] < z.box[0] + z.box[2]).sort((p, q) => q.box[2] - p.box[2]) }));
      const fills = new Set(per.flatMap(({ l, bars }) => bars.length >= 2 ? [bars[bars.length - 1]!.bg] : bars.length === 1 && bars[0]!.box[2] < 0.9 * l.box[2] ? [bars[0]!.bg] : []));
      return per.map(({ l, bars }) => {
        if (bars.length >= 2) return { l, track: bars[0], fill: bars[bars.length - 1] };
        const one = bars[0];
        return one && fills.size && !fills.has(one.bg) ? { l, track: one, fill: undefined } : { l, track: undefined, fill: one };
      });
    };
    const so = steps(io, plabs.map(([r]) => r)), su = steps(iu, plabs.map(([, x]) => x));
    const T = { key: 'theme-progress › progress track', part: 'theme-progress', el: 'progress track' };
    const Fi = { key: 'theme-progress › progress fill', part: 'theme-progress', el: 'progress fill' };
    const Lb = { key: 'theme-progress › progress label', part: 'theme-progress', el: 'progress label' };
    const bar = (st: typeof so) => st.find(q => q.track || q.fill);
    const bo = bar(so), bu = bar(su), at = L(plabs[0]![1]);
    if (bo) {
      const tb = (q?: (typeof so)[number]) => q?.track ?? q?.fill; // thickness: the track, else the fill (no track drawn)
      const thick = (q?: (typeof so)[number]) => (tb(q) ? tb(q)!.box[3] + 'px' : 'none');
      add(T, 'box.fill', bo.track?.bg ?? 'none', bu?.track?.bg ?? 'none', 'progress track', null, at);
      add(T, 'box.height', thick(bo), thick(bu), 'progress track', null, at);
      if (bo.track) add(T, 'box.corners', bo.track.br || '0', bu?.track?.br || '0', 'progress track', null, at);
      const gap = (q?: (typeof so)[number]) => (tb(q) ? Math.round(tb(q)!.box[1] - (q!.l.box[1] + q!.l.box[3])) + 'px' : 'none');
      add(T, 'space.above', gap(bo), gap(bu), 'label to bar', null, at);
      if (bo.fill) {
        add(Fi, 'box.fill', bo.fill.bg!, bu?.fill?.bg ?? 'none', 'progress fill', null, at);
        add(Fi, 'box.corners', bo.fill.br || '0', bu?.fill?.br || '0', 'progress fill', null, at);
      }
    }
    // upcoming = a step without a fill whose label is not in the picked colour (a step just started has the picked
    // colour and no bar yet)
    // The row's gap between the Back button and the first step (a button left of the first label, in the labels' row)
    const back = (inv: Inv, l: InvRow) => inv.rows.filter(z => !z.pseudo && z.tag === 'button' && z.box[0] + z.box[2] <= l.box[0]
      && z.box[1] < l.box[1] + l.box[3] && l.box[1] < z.box[1] + z.box[3]).sort((p, q) => q.box[0] - p.box[0])[0];
    const first = (st: typeof so) => [...st].sort((p, q) => p.l.box[0] - q.l.box[0])[0]!.l;
    const gapOf = (inv: Inv, st: typeof so) => { const l = first(st), bk = back(inv, l); return bk ? Math.round(l.box[0] - (bk.box[0] + bk.box[2])) + 'px' : 'none'; };
    const go = gapOf(io, so);
    if (go !== 'none') add({ key: 'theme-progress › progress row', part: 'theme-progress', el: 'progress row' }, 'inner.gap', go, gapOf(iu, su), 'back to first step', null, at);
    const col = (st: typeof so, active: boolean) => {
      const picked = st.find(q => !!q.fill)?.l.c;
      return active ? picked : [...st].reverse().find(q => !q.fill && q.l.c !== picked)?.l.c;
    };
    const others = col(so, false), active = col(so, true);
    if (others) add(Lb, 'text.colour', others, col(su, false) ?? 'none', 'other steps', null, at);
    if (active) add(Lb, 'state.picked.text', active, col(su, true) ?? 'none', 'active step', 'picked', at);
  }
  // Inner layout of a box that holds several endpoints (an answer card around its icon and words): children that
  // overlap vertically sit in a row (alignment from their tops / centres / bottoms, gap between them sideways); else a
  // stack. Never stored as negative vertical gaps between the children.
  const layoutOf = (box: InvRow, kids: InvRow[]) => {
    const k = kids.filter(z => z !== box && inside(box.box, z.box)).sort((p, q) => p.box[0] - q.box[0]);
    if (k.length < 2) return null;
    const row = k.every((z, i) => i === 0 || (z.box[1] < k[i - 1]!.box[1] + k[i - 1]!.box[3] && k[i - 1]!.box[1] < z.box[1] + z.box[3]));
    if (!row) return { layout: 'stack' };
    const near = (f: (z: InvRow) => number) => k.every(z => Math.abs(f(z) - f(k[0]!)) <= 2);
    const align = near(z => z.box[1] + z.box[3] / 2) ? 'center' : near(z => z.box[1]) ? 'start' : near(z => z.box[1] + z.box[3]) ? 'end' : 'mixed';
    const gap = Math.min(...k.slice(1).map((z, i) => z.box[0] - (k[i]!.box[0] + k[i]!.box[2])));
    return { layout: 'row', align, gap: Math.round(gap) + 'px' };
  };
  for (const v of units) {
    if (!v.u || lo.includes(v.o)) continue; // the endpoint is a plain element, not a box around several
    const o = layoutOf(v.o, lo), u = layoutOf(v.u, lu);
    if (o?.layout !== 'row') continue; // ponytail: stack is the default layout, so only a row is a measured fact
    const role = roleOf(v.u, iu.rows), item = v.t.slice(0, 30);
    add(role, 'inner.layout', o.layout, u?.layout ?? 'none', item, null, L(v.u));
    add(role, 'inner.align', o.align, u?.align ?? 'none', item, null, L(v.u));
    add(role, 'inner.gap', o.gap, u?.gap ?? 'none', item, u?.gap && Math.abs(parseFloat(o.gap!) - parseFloat(u.gap)) <= 2 ? 'within 2 px' : null, L(v.u));
  }
  // nearest endpoint above that both pages have (an element only one page has cannot name the gap's kind)
  const above = (a: Unit) => units.filter(b => b !== a && b.u && b.o.box[1] + b.o.box[3] <= a.o.box[1] + 1 && b.o.box[0] < a.o.box[0] + a.o.box[2] && a.o.box[0] < b.o.box[0] + b.o.box[2])
    .sort((p, q) => (q.o.box[1] + q.o.box[3]) - (p.o.box[1] + p.o.box[3]))[0];
  const ms = units.filter(v => v.u).sort((p, q) => p.o.box[1] - q.o.box[1]);
  for (const a of ms) {
    const b = above(a);
    if (!b || !b.u || !a.u) continue;
    if (panels.some(([o]) => inBox(a.o, o) && !inBox(b.o, o))) continue;
    // X30: an upper endpoint that draws nothing (a plain text line box) ends at its content: its bottom padding is
    // invisible space and belongs to the gap.
    const bottom = (inv: Inv, z: InvRow) => z.box[1] + z.box[3] - (draws(inv, z) ? 0 : Number((z.pad || '0').split('/')[2] ?? 0) || 0);
    // X42: after an element of a frame band (fixed height), the gap runs from the band's bottom edge
    const bo = roleOf(b.u, iu.rows).part.startsWith('theme-') ? [bandOf(io, b.o), bandOf(iu, b.u)] : [];
    const go = bo[0] && bo[1] ? outerBlock(io, a.o).box[1] - bo[0].box[1] - bo[0].box[3] : a.o.box[1] - bottom(io, b.o);
    const gu = bo[0] && bo[1] ? outerBlock(iu, a.u).box[1] - bo[1].box[1] - bo[1].box[3] : a.u.box[1] - bottom(iu, b.u);
    // X32: space above after <kind> is per preceding drawn kind (S2 draws it by drawn order across wrappers).
    const role0 = roleOf(a.u, iu.rows);
    // inside one frame region (e.g. the progress bar below its labels) the layout is the frame's own, not a stored gap
    if (role0.part.startsWith('theme-') && roleOf(b.u, iu.rows).part === role0.part) continue;
    add({ ...role0, key: role0.key + ' (below ' + roleOf(b.u, iu.rows).el + ')' }, 'space.above', go + 'px', gu + 'px', a.t.slice(0, 30), Math.abs(go - gu) > 2 ? null : 'within 2 px', L(a.u));
  }
  const first = ms[0];
  if (first?.u) {
    const r = outerBlock(io, first.o), x = outerBlock(iu, first.u), role = roleOf(x, iu.rows), at = L(x);
    if (at?.partType && /^(headline|sub-line|body text|chip|helper text|legal text|picture|info card|group box)$/.test(role.el) &&
        markedPath(x).length <= 1 && firstInFlow(io, r) && firstInFlow(iu, x) &&
        (x === first.u || sameLoc(at, L(first.u))) && !ms.slice(1).some(v => v.o.box[1] <= r.box[1] + 1 || v.u!.box[1] <= x.box[1] + 1))
      add(role, 'space.first-top', r.box[1] + 'px', x.box[1] + 'px', first.t.slice(0, 30), Math.abs(r.box[1] - x.box[1]) > 2 ? null : 'within 2 px', at);
  }
  // Desktop column side padding: column box to its leftmost / rightmost endpoints (right/left). Top and bottom are not
  // padding: the frame rows sit at the column top and the column runs to the screen bottom.
  if (W >= 700) {
    const padOf = (c: InvRow | undefined, ends: InvRow[]) => {
      const e = c ? ends.filter(z => inside(c.box, z.box)) : [];
      if (!c || !e.length) return 'no column box';
      const [x, , w] = c.box;
      const left = Math.min(...e.map(z => z.box[0])), right = Math.max(...e.map(z => z.box[0] + z.box[2]));
      return [x + w - right, left - x].map(n => Math.round(n)).join('/');
    };
    const po = padOf(colRow(io), ms.map(v => v.o)), pu = padOf(colRow(iu), ms.map(v => v.u!));
    const near = po.split('/').length === 2 && pu.split('/').length === 2 && po.split('/').every((n, i) => Math.abs(+n - +pu.split('/')[i]!) <= 2);
    add(PG, 'column.padding-x', po, pu, 'content column', near ? 'within 2 px' : null);
  }
  // An answer icon drawn as text (an emoji) is a picture too: its size is its line box (else the image icons of other
  // cards set every icon's size).
  for (const [r, x] of matched) {
    const role = roleOf(x, iu.rows);
    if (!/^answer (icon\/picture|other picture)$/.test(role.el) || !EMOJI.test(r.t!)) continue;
    add(role, 'picture.size', r.box[2] + 'x' + r.box[3], x.box[2] + 'x' + x.box[3], r.t!.slice(0, 30), Math.abs(r.box[2] - x.box[2]) > 2 || Math.abs(r.box[3] - x.box[3]) > 2 ? null : 'within 2 px', L(x));
  }
  const fx = (inv: Inv) => inv.rows.filter(r => !r.pseudo && r.pos && /fixed|sticky/.test(r.pos) && r.box[3] > 8 && r.box[3] < inv.ih * 0.9).map(r => r.pos!.split(' ')[0] + ' ' + ((r.box[1] - (inv.sy || 0)) < 200 ? 'top' : 'bottom') + ' h' + r.box[3]).sort().join('; ');
  add({ part: 'theme-header', el: 'pinned rows', key: 'theme-header › pinned rows' }, 'pinned.layers', fx(io) || 'none', fx(iu) || 'none', 'pinned');
  return matched;
}

// ---------- motion from the sampler ----------
interface Move { start: number; stop: number; dop: number; dx: number; dy: number }
function motionOf(c: CaptureCard): Record<string, Move> {
  const out: Record<string, Move> = {};
  for (const x of c.motion || []) {
    if (!x.from || !x.to) continue; const t = (x.lab.match(/"([^"]+)"/) || [])[1];
    const dop = Number(x.to[0]) - Number(x.from[0]), dx = Number(x.to[1]) - Number(x.from[1]), dy = Number(x.to[2]) - Number(x.from[2]);
    if (Math.abs(dop) < 0.05 && Math.abs(dx) < 3 && Math.abs(dy) < 3) continue;
    out[t ? norm(t) : x.lab] = { start: x.first, stop: x.last, dop: Math.round(dop * 100) / 100, dx, dy };
  }
  return out;
}
const qz = (v: number, s: number) => Math.round(v / s) * s;
const mdesc = (e?: Move) => e ? `${e.dop > 0.05 ? 'fade-in ' : e.dop < -0.05 ? 'fade-out ' : ''}${Math.abs(e.dy) >= 3 ? 'slide ' + qz(-e.dy, 8) + 'px ' : ''}${Math.abs(e.dx) >= 3 ? 'sideways ' + qz(-e.dx, 8) + 'px ' : ''}${qz(e.start, 200)}→${qz(e.stop, 200)}ms` : 'no movement';
function motionDiff(o: CaptureCard, u: CaptureCard, matched: [InvRow, InvRow][], iu: Inv, add: Add) {
  const mo = motionOf(o), mu = motionOf(u);
  for (const [r, x] of matched) {
    const a = mo[norm(r.t)], b = mu[norm(x.t)]; if (!a && !b) continue;
    const same = a && b && Math.abs(a.start - b.start) <= 150 && Math.abs((a.stop - a.start) - (b.stop - b.start)) <= 200 && Math.abs(a.dy - b.dy) <= 6 && Math.abs(a.dx - b.dx) <= 6 && Math.sign(Math.round(a.dop * 5)) === Math.sign(Math.round(b.dop * 5));
    // r4 B6: a slide the original shares with 2+ other elements (same distance, same end, no fade) is its list moving as one block
    const block = (m: Record<string, Move>, e?: Move) => !!e && Math.abs(e.dy) >= 3 && Math.abs(e.dop) < 0.05 && Object.values(m).filter(z => z !== e && Math.abs(z.dy - e.dy) <= 3 && Math.abs(z.stop - e.stop) <= 150 && Math.abs(z.dop) < 0.05).length >= 2;
    add(roleOf(x, iu.rows), 'motion.enter', (block(mo, a) ? 'moved with its list ' : '') + mdesc(a), (block(mu, b) ? 'moved with its list ' : '') + mdesc(b), r.t!.slice(0, 30), same ? 'within motion tolerance' : null, locIn(iu, x));
  }
}

// ---------- states ----------
const LOOKKEYS = ['text', 'weight', 'fill', 'border', 'shadow', 'tf', 'marks'] as const;
function lookAt(inv: Inv, text: string, W: number) {
  const r = inv.rows.find(z => !z.pseudo && z.t && norm(z.t) === norm(text)); if (!r) return null;
  const b = boxOf(inv.rows, r, W);
  const ps = b ? inv.rows.filter(z => z.pseudo && z.box.join() === b.box.join()).map(z => `${z.tag.split(':').pop()} ${z.bg || ''} ${nb(z.b) !== 'none' ? z.b : ''} ${z.t ? '"' + z.t + '"' : ''}`.replace(/\s+/g, ' ').trim()).join(' + ') : '';
  return { text: r.c, weight: r.fw, fill: b ? (b.bg || 'none') + (b.bgi ? ' ' + b.bgi.slice(0, 40) : '') : 'no box', border: b ? nb(b.b) : 'none', shadow: b ? ns(b.sh) : 'none', tf: b && b.tf || '', marks: ps || 'none', row: r, boxRow: b };
}
/** r4 B4 / X61: the smallest decorated box around b (its answer card when b is an inner band). */
const around = (rows: InvRow[], b: InvRow) => rows.filter(z => z !== b && !z.pseudo && decorated(z) && z.box[3] < 400 && z.box[0] <= b.box[0] + 1 && z.box[1] <= b.box[1] + 1
  && z.box[0] + z.box[2] >= b.box[0] + b.box[2] - 1 && z.box[1] + z.box[3] >= b.box[1] + b.box[3] - 1 && z.box[2] * z.box[3] > b.box[2] * b.box[3]).sort((p, q) => p.box[2] * p.box[3] - q.box[2] * q.box[3])[0];
const esc = (s: string) => s.replace(/[.*+?()[\]{}|^$\\]/g, '\\$&');
/** A round child alone might be artwork. Require repeated rings in the same
 * single-choice group and an empty-to-filled change on the picked answer. */
function circleAt(inv: Inv, label: InvRow) {
  const buttons = inv.rows.filter(z => !z.pseudo && z.tag === 'button' && z.role !== 'checkbox' && inBox(label, z));
  if (buttons.length !== 1) return;
  const button = buttons[0]!;
  const kids = inv.rows.filter(z => z !== button && !z.pseudo && inBox(z, button));
  if (kids.some(z => z.tag === 'input')) return;
  const round = (z: InvRow) => !z.t && /^(div|span|i)$/.test(z.tag) &&
    Math.abs(z.box[2] - z.box[3]) <= 1 && radN(z.br) >= Math.min(z.box[2], z.box[3]) / 2;
  const rings = kids.filter(z => round(z) && nb(z.b) !== 'none' && z.box[3] < button.box[3]);
  if (rings.length !== 1) return;
  const ring = rings[0]!, size = ring.box[2];
  const side = ring.box[0] + size / 2 < button.box[0] + button.box[2] / 2 ? 'left' : 'right';
  if (Math.abs(ring.box[1] + size / 2 - button.box[1] - button.box[3] / 2) > 2) return;
  if (label !== button && (side === 'left' ? ring.box[0] + size > label.box[0] : ring.box[0] < label.box[0] + label.box[2])) return;
  const dot = kids.some(z => z !== ring && round(z) && painted(z) && z.bg !== ring.bg && inBox(z, ring) &&
    z.box[2] < size && [0, 1].every(i => Math.abs(z.box[i]! + z.box[i + 2]! / 2 - ring.box[i]! - size / 2) <= 1));
  return { button, ring, size, side, dot };
}

function states(o: CaptureCard, u: CaptureCard, io: Inv, iu: Inv, matched: Match[], W: number, add: (role: Role, prop: string, ov: unknown, uv: unknown, item: string, state: string, noise?: string | null, at?: Loc) => void) {
  const pk = (c: CaptureCard) => {
    const p = c.picks && c.picks[0]; if (!p || !/^click |^option /.test(p.what)) return null;
    const t = p.what.replace(/^(click|option) /, '').replace(/\\s\*|\\s\+/g, ' ').replace(/[\^$\\]/g, '').split(/\n|\|/)[0]!.trim();
    const after = p.inv || p.inv150; if (!after || !t) return null;
    const rowA = after.rows.find(z => !z.pseudo && z.t && new RegExp('^\\s*' + esc(t.slice(0, 40)), 'i').test(z.t)); if (!rowA) return null;
    return { t: rowA.t!, after: lookAt(after, rowA.t!, W) };
  };
  const po = pk(o), pu = pk(u);
  if (po && pu && po.after && pu.after) {
    const pinv = (u.picks![0]!.inv || u.picks![0]!.inv150)!;
    const role = roleOf(pu.after.boxRow || pu.after.row, pinv.rows); const at = locIn(pinv, pu.after.boxRow || pu.after.row);
    for (const k of LOOKKEYS) add(role, 'state.picked.' + k, po.after[k], pu.after[k], po.t.slice(0, 30), 'picked', (k === 'fill' || k === 'text') && dE(po.after[k], pu.after[k]) < 2.3 ? 'colour difference below 2.3 dE' : null, at);
    // X61 (c): where the words sit in an inner band, the answer card's own box is measured picked too
    const oinv = (o.picks![0]!.inv || o.picks![0]!.inv150)!, bo = po.after.boxRow, bu = pu.after.boxRow;
    if (at?.partType === 'ButtonAnswerGroup' && role.part === 'part-choice' && pu.after.row.role !== 'checkbox' &&
        !iu.rows.some(z => sameLoc(at, locIn(iu, z)) && (z.tag === 'input' || z.role === 'checkbox' ||
          /data-l2-look=(list_ticks|pills)\b/.test((z.da || '') + ' ' + (z.anc || ''))))) {
      const labels = matched.filter(([, x]) => sameLoc(at, locIn(iu, x)) && /^answer (card|text)/.test(roleOf(x, iu.rows).el));
      const selected = labels.filter(([r, x]) => norm(r.t) === norm(po.t) && norm(x.t) === norm(pu.t));
      const before = selected.length === 1 && circleAt(io, selected[0]![0]);
      const after = circleAt(oinv, po.after.row);
      if (before && after && !before.dot && before.side === after.side && Math.abs(before.size - after.size) <= 1 &&
          (after.dot || (painted(after.ring) && after.ring.bg !== before.ring.bg))) {
        const group = labels.map(([r]) => circleAt(io, r));
        // A recolour of the whole group doesn't identify a selection mark.
        const unchanged = labels.some(([r], i) => {
          const g = group[i];
          if (!g || g.button === before.button) return false;
          const sibling = oinv.rows.find(z => !z.pseudo && z.t && norm(z.t) === norm(r.t));
          const next = sibling && circleAt(oinv, sibling);
          return next && next.side === g.side && next.size === g.size && next.dot === g.dot && next.ring.bg === g.ring.bg;
        });
        if (unchanged && group.every(g => g && g.side === before.side && g.size === before.size)) {
          const tick = { part: role.part, el: 'answer tick/circle', key: role.part + ' › answer tick/circle' };
          const ours = circleAt(iu, selected[0]![1]), item = po.t.slice(0, 30);
          add({ part: role.part, el: 'answer card', key: role.part + ' › answer card' }, 'circle.variant', 'list', ours ? 'list' : 'none', item, 'settled', null, at);
          add(tick, 'circle.side', before.side, ours?.side ?? 'none', item, 'settled', null, at);
          add(tick, 'circle.size', before.size + 'px', ours ? ours.size + 'px' : 'none', item, 'settled', null, at);
        }
      }
    }
    const co = bo && around(oinv.rows, bo), cu = bu && around(pinv.rows, bu), crole = cu && roleOf(cu, pinv.rows);
    if (co && cu && crole && /^answer card/.test(crole.el) && !/^answer card/.test(role.el)) {
      const CK: [string, (z: InvRow) => string][] = [['fill', z => z.bg || 'none'], ['border', z => nb(z.b)], ['shadow', z => ns(z.sh)], ['tf', z => z.tf || '']];
      for (const [k, f] of CK) add(crole, 'state.picked.' + k, f(co), f(cu), po.t.slice(0, 30), 'picked', k === 'fill' && dE(f(co), f(cu)) < 2.3 ? 'colour difference below 2.3 dE' : null, locIn(pinv, cu));
    }
  }
  const big = (rows: InvRow[]) => rows.filter(z => !z.pseudo).sort((a, b) => b.box[2] * b.box[3] - a.box[2] * a.box[3])[0];
  // The walker keeps 40 characters of a target's label and 80 of an inventory row.
  const hoverName = (text?: string) => label(text?.trim().slice(0, 40));
  const HK: [string, (z: InvRow) => string][] = [['fill', z => z.bg || 'none'], ['border', z => nb(z.b)], ['shadow', z => ns(z.sh)], ['text', z => z.c || ''], ['tf', z => z.tf || ''], ['op', z => String(z.op)]];
  const hv = (c: CaptureCard) => (c.hover || []).map(h => {
    const a = h.rest && big(h.rest), b = h.hov && big(h.hov);
    const name = hoverName(h.t);
    if (!a || !b) return { k: h.k, delta: null, row: h.k === 'button' ? b ?? a : undefined, name };
    const d: Record<string, string> = {};
    for (const [k, f] of HK) if (f(a) !== f(b)) d[k] = f(a) + ' → ' + f(b);
    // Keep the diagnostic for every probe. Only an identified action changing a solid fill is copyable.
    const solid = (r: InvRow) => action(r) && !r.bgi && hexRgb(r.bg) && (!r.t || hoverName(r.t) === name);
    const from = markedPath(a).at(-1), to = markedPath(b).at(-1);
    const fill = h.k === 'button' && name && solid(a) && solid(b) && a.tag === b.tag && inBox(a, b) &&
      (!from || !to || sameLoc(from, to)) && a.bg?.toUpperCase() !== b.bg?.toUpperCase() ? b.bg : undefined;
    return { k: h.k, delta: d, row: b, name, fill };
  });
  const ho = hv(o), hu = hv(u);
  for (const k of ['answer', 'button']) {
    const a = ho.find(x => x.k === k), b = hu.find(x => x.k === k);
    if (k === 'button' ? !a && !b : !a || !b) continue;
    const f = (x: typeof a) => x?.delta ? Object.entries(x.delta).map(e => e.join(': ')).join('; ') || 'no change' : 'n/a';
    let target = b?.row;
    if (k === 'button' && !target) {
      const name = b?.name ?? a?.name;
      const hits = iu.rows.filter(z => action(z) && roleOf(z, iu.rows).part === BUTTON.part &&
        iu.rows.some(x => !x.pseudo && x.t && hoverName(x.t) === name && inBox(x, z)));
      if (hits.length === 1) target = hits[0];
    }
    const role = target ? roleOf(target, iu.rows) : k === 'button' ? BUTTON : { key: k, part: '?', el: k };
    const at = locIn(iu, target);
    add(role, 'state.hover', f(a), f(b), k, 'hover', null, at);
    if (role.part === BUTTON.part && a?.fill && b?.fill && a.name === b.name)
      add(BUTTON, 'state.hover.fill', a.fill, b.fill, k, 'hover', null, at);
  }
  const er = (c: CaptureCard, inv: Inv) => {
    if (!c.err) return null; if (c.err.accepted) return { accepted: true } as const; const t = c.err.submit || c.err.typed; if (!t || !t.inv) return { none: true } as const;
    const before = new Set(inv.rows.filter(z => z.t).map(z => norm(z.t)));
    const msg = t.inv.rows.filter(z => z.t && !z.pseudo && !before.has(norm(z.t)) && !/^\d+$/.test(z.t)).map(z => ({ t: z.t!.slice(0, 50), c: z.c, fs: z.fs }));
    const inp = t.inv.rows.find(z => z.tag === 'input'), inp0 = inv.rows.find(z => z.tag === 'input'); const btn = t.inv.rows.filter(z => /button/.test(z.tag) && z.dis).length;
    return { msg: msg.slice(0, 2), inputBorder: inp0 && inp ? (nb(inp0.b) + ' → ' + nb(inp.b)) : '', buttonOff: c.err.ctaEnabled === false || btn > 0 };
  };
  const ef = (e: ReturnType<typeof er>) => !e ? 'not tried' : 'accepted' in e ? 'value accepted (no error)' : 'none' in e ? 'no capture' : `${e.buttonOff ? 'button off; ' : ''}${e.msg.length ? 'message ' + e.msg.map(m => `"${m.t.slice(0, 30)}" ${m.c} ${m.fs}`).join(' + ') : 'no message'}${e.inputBorder && e.inputBorder.split(' → ')[0] !== e.inputBorder.split(' → ')[1] ? '; input border ' + e.inputBorder : ''}`;
  const eo = er(o, io), eu = er(u, iu);
  if (eo && eu) add({ key: 'part-number › input', part: 'part-number', el: 'input' }, 'state.error', ef(eo), ef(eu), 'invalid value', 'error', null, locIn(iu, iu.rows.find(z => z.tag === 'input')));
  const offRow = (inv: Inv) => inv.rows.find(z => !z.pseudo && z.dis && /button/.test(z.tag));
  const off = (inv: Inv) => { const b = offRow(inv); return b ? `${b.bg || 'none'} text ${b.c || ''} op ${b.op}` : null; };
  const oo = off(io), ou = off(iu);
  if (oo && ou) add(BUTTON, 'state.off', oo, ou, 'button', 'off', null, locIn(iu, offRow(iu)));
}

type Located = Loc & { width: number; origCard: string; el: string; item?: string };
/** Answer cards: a second capture of ours, used ONLY to find where each element is stored (section, part type, part index).
 * Rows without a full location take it from a located row of the same width, ORIGINAL card, element and item; nothing measured changes.
 * (The element, not the role: a capture without part-type marks names the part differently, e.g. part-choice for part-picture-answers.) */
export function fillLocations<T extends Located>(rows: T[], locate: Located[]): T[] {
  const at = new Map<string, Located>();
  for (const l of locate) { const k = [l.width, l.origCard, l.el, l.item ?? ''].join('\u0000'); if (l.section && !at.has(k)) at.set(k, l); }
  return rows.map((r) => {
    // a full location is kept; a section without its part (captures without part-type marks) is completed only from the same section
    const l = r.partType ? undefined : at.get([r.width, r.origCard, r.el, r.item ?? ''].join('\u0000'));
    if (!l || (r.section && r.section !== l.section)) return r;
    return { ...r, section: l.section, ...(l.partType ? { partType: l.partType, partIndex: l.partIndex } : {}),
      ...(l.questionId && { questionId: l.questionId }), ...(l.inferred && { inferred: true }) };
  });
}

/** Stored sections in our settled picture, including rows with no differing properties. */
export function cardSections(card: CaptureCard): string[] {
  const inv = card.inv || card.inv400;
  if (!inv) return [];
  const sections = new Set<string>();
  for (const { section } of locateAll(inv).values()) {
    if (section) sections.add(section);
  }
  return [...sections];
}

/** Every compared look property of one paired card (original `o`, ours `u`) at screen width `width`. */
export function observePair(o: CaptureCard, u: CaptureCard, width: number): ObsRow[] {
  const io = o.inv || o.inv400, iu = u.inv || u.inv400; if (!io || !iu) return [];
  const rows: ObsRow[] = [];
  const put = (role: Role, prop: string, ov: unknown, uv: unknown, item: string, state: string, noise?: string | null, at?: Loc) => {
    const r: ObsRow & Loc = { funnel: '', width, origCard: o.n, oursCard: u.n, part: role.part, el: role.el, role: role.key, prop, orig: String(ov), ours: String(uv), item, state };
    if (noise && r.orig !== r.ours) r.noise = noise;
    if (at?.section) { r.section = at.section; if (at.partType) { r.partType = at.partType; r.partIndex = at.partIndex; } }
    if (at?.questionId) r.questionId = at.questionId;
    if (at?.inferred) r.inferred = true;
    rows.push(r);
  };
  const matched = diffInv(io, iu, width, (role, prop, ov, uv, item, noise, at) => put(role, prop, ov, uv, item, 'settled', noise, at));
  // Exit samples have a separate clock starting at the press.
  for (const pick of o.picks ?? []) {
    if (!pick.motion?.length) continue;
    const exits = motionOf({ ...o, motion: pick.motion });
    for (const [r, x] of matched) {
      const at = locIn(iu, x), exit = exits[norm(r.t)];
      if (!at || !exit || exit.dop > -0.8 || Math.abs(exit.dx) >= 3 || Math.abs(exit.dy) >= 3) continue;
      const delay = Math.round(exit.start), duration = Math.round(exit.stop - exit.start);
      if (delay >= 100 && delay <= 10000 && duration > 0)
        put(roleOf(x, iu.rows), 'motion.exit', delay + '/' + duration, '', r.t!, 'exit', null, at);
    }
  }
  motionDiff(o, u, matched, iu, (role, prop, ov, uv, item, noise, at) => put(role, prop, ov, uv, item, 'enter', noise, at));
  states(o, u, io, iu, matched, width, put);
  const ms = (c: CaptureCard) => c.autoLeftMs ? c.autoLeftMs + 'ms' : 'waits for tap';
  put({ key: 'section-settings › timing', part: 'section-settings', el: 'timing' }, 'timing.auto-advance', ms(o), ms(u), 'card', 'timing', Math.abs((o.autoLeftMs || 0) - (u.autoLeftMs || 0)) > 300 ? null : 'within 300 ms');
  return rows;
}

function main(argv: string[]) {
  const pos: string[] = []; let minOurs = '', funnel = '';
  for (let i = 0; i < argv.length; i++) { const a = argv[i]!; if (a === '--min-ours') minOurs = argv[++i] ?? ''; else if (a === '--funnel') funnel = argv[++i] ?? ''; else pos.push(a); }
  const [oursDir, origDir] = pos; if (!oursDir || !origDir) { console.error('usage: observe.ts <oursDir> <origDir> [--min-ours <n>] [--funnel <label>]'); process.exit(2); }
  const load = (d: string) => JSON.parse(readFileSync(join(d, 'cards.json'), 'utf8')) as { w?: number; cards: CaptureCard[] };
  const ours = load(oursDir), orig = load(origDir);
  const width = orig.w || ours.w || Number(basename(origDir).match(/(\d+)$/)?.[1]);
  if (!width) { console.error('cannot tell the screen width of ' + origDir); process.exit(2); }
  if (!funnel) funnel = basename(oursDir).split('-ours-')[0]!;
  const rows: ObsRow[] = [];
  for (const [u, o] of pairCards(ours.cards, orig.cards)) if (u && o && (!minOurs || u.n >= minOurs)) rows.push(...observePair(o, u, width).map(r => ({ ...r, funnel })));
  const cmp = (a: string, b: string) => a < b ? -1 : a > b ? 1 : 0;
  rows.sort((a, b) => cmp(a.origCard, b.origCard) || cmp(a.role, b.role) || cmp(a.prop, b.prop) || cmp(a.item, b.item) || cmp(a.orig, b.orig) || cmp(a.ours, b.ours));
  process.stdout.write(JSON.stringify({ rows }) + '\n');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main(process.argv.slice(2));
