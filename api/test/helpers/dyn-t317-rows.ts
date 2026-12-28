// T317.1: what the words of the four boxes mean, and the rows that Card, Group, Columns and Grid have in common.
import { clear, columns, ground, skin, space, startWith, TALL, type El, type Look, type Obj, type Snap, type TableRow } from "./dyn-t317-table";

export const THREE = ["First inside", "Second inside", "Third inside"], TWO = ["Left inside", "Right inside"];
const near = (a: number, b: number, by: number) => Math.abs(a - b) <= by;
/** The same look for a list of words. */
export const each = (words: string[], look: Look): Record<string, Look> => Object.fromEntries(words.map(w => [w, look]));
export const rest = (look: Look, but: string[] = []) => (offered: string[], _picked: string): Record<string, Look> => each(offered.filter(w => !but.includes(w)), look);

/* ---------- colours ---------- */

const rgb = (c: string) => { const n = (c.match(/-?[\d.]+(e-?\d+)?/g) ?? []).map(Number); return /^color\(srgb/.test(c) ? n.slice(0, 3).map(v => v * 255) : n.slice(0, 3); };
export const light = (c: string) => { const [r = 0, g = 0, b = 0] = rgb(c); return (.299 * r + .587 * g + .114 * b) / 255; };
/** Every word has its own reading, and the same one wherever it is drawn. */
export function apart(read: (s: Snap) => string, name: string): Look {
  const all = new Map<string, string>();
  return (_b, a, _w, word) => { const now = read(a), old = all.get(word); all.set(word, now);
    if (old !== undefined && old !== now) return `${name} of ‘${word}’ is ${now}, elsewhere ${old}`;
    const twin = [...all].find(([w, v]) => w !== word && v === now); return twin ? `‘${word}’ draws the same ${name} as ‘${twin[0]}’: ${now}` : ""; }; }
/** A word like Theme card, None, Automatic: the part as before any press. */
const PLAIN = /^(theme card|none|no|automatic|auto|default|theme)\b/i;
export const colourOf = (offered: string[], picked: string) => offered.find(o => /accent/i.test(o)) ?? offered.find(o => o !== picked && !PLAIN.test(o)) ?? "(no colour is offered)";
export function cardColour(part: string, start: Obj): TableRow {
  const own = apart(ground, "ground"), look: Look = (b, a, w, word) => PLAIN.test(word) ? ground(a) === ground(b) ? "" : `the ground is ${ground(a)}, not the theme's ${ground(b)}`
    : clear(skin(a).bg) && skin(a).img === "none" ? "no colour on the ground" : /* two of the theme's colours may be the same one (Button is Brand, Button text and Card are white): only the pressed one must differ */ word === "Accent" ? ground(a) === ground(b) ? `the ground stays ${ground(b)}` : own(b, a, w, word) : "";
  return { part, setting: "Card colour", tab: "Style", start, words: THREE, press: colourOf, others: (o, p) => rest(look, [colourOf(o, p)])(o, p), page: look, store: ["props.dyn.card_colour"] }; }
/** The same with ‘Solid’: only a solid card has a text colour of its own. */
export const solid = async (start: Obj, words = THREE) => startWith({ start: await coloured(start, words), words, tab: "Style", setting: "Strength", choose: () => "Solid" });
/** The part with a coloured card, as the panel itself stores it. */
export const coloured = (start: Obj, words = THREE) => startWith({ start, words, tab: "Style", setting: "Card colour", choose: colourOf });
export function strength(part: string, start: Obj): TableRow {
  const own = apart(ground, "ground"), look: Look = (b, a, w, word) => clear(skin(a).bg) && skin(a).img === "none" ? "no colour on the ground" : own(b, a, w, word);
  const last = (o: string[], p: string) => o.filter(w => w !== p).at(-1) ?? "(nothing else is offered)";
  return { part, setting: "Strength", tab: "Style", start, words: THREE, press: last, others: (o, p) => rest(look, [last(o, p)])(o, p),
    page: (b, a, w, word) => look(b, a, w, word) || (ground(a) === ground(b) ? `the ground stays ${ground(b)}` : ""), store: ["props.dyn.card_colour"] }; }
export function textColour(part: string, start: Obj): TableRow {
  const ink = (s: Snap) => s.words.map(e => e.ink).join(" "), own = apart(ink, "text colour");
  const look: Look = (b, a, w, word) => ground(a) !== ground(b) ? `the ground turns from ${ground(b)} to ${ground(a)}` : new Set(a.words.map(e => e.ink)).size > 1 ? `the words inside have several colours: ${ink(a)}`
    : /light|white/i.test(word) && light(a.words[0]!.ink) < .7 ? `the text is ${a.words[0]!.ink}, not light` : /dark|black/i.test(word) && light(a.words[0]!.ink) > .35 ? `the text is ${a.words[0]!.ink}, not dark` : word !== "Success" ? "" : own(b, a, w, word);
  const other = (o: string[], p: string) => o.find(w => w === "Success") ?? "(nothing else is offered)";
  return { part, setting: "Card text colour", tab: "Style", start, words: THREE, press: other, others: (o, p) => rest(look, [other(o, p)])(o, p),
    page: (b, a, w, word) => look(b, a, w, word) || (ink(a) === ink(b) ? `the text stays ${ink(b)}` : ""), store: ["props.dyn.card_colour"] }; }

/* ---------- room between the parts ---------- */

const STEPS = ["Extra small", "Small", "Medium", "Large", "Extra large"];
/** Five words, each step wider than the one before it; ‘Medium’ is what stood there. */
export function gap(part: string, setting: string, start: Obj, words: string[], store: string[]): TableRow {
  const at: Record<number, Record<string, number>> = {};
  const look: Look = (b, a, w, word) => { const all = at[w] ??= { Medium: space(b) }, now = space(a); if (word === "Medium" && !near(now, all.Medium!, 1)) return `Medium is ${now}, before the press ${all.Medium}`; all[word] = now;
    const row = STEPS.filter(k => k in all).map(k => [k, all[k]!] as const), i = row.findIndex(([k], n) => n > 0 && row[n]![1] <= row[n - 1]![1]); return i < 0 ? "" : `‘${row[i]![0]}’ (${row[i]![1]} px) isn't wider than ‘${row[i - 1]![0]}’ (${row[i - 1]![1]} px)`; };
  return { part, setting, tab: "Style", start, words, press: "Extra large", others: each(["Extra small", "Small", "Large", "Medium"], look), page: look, store }; }

/* ---------- one after another ---------- */

const pauses = (s: Snap) => s.seen.slice(1).map((v, i) => v === null || s.seen[i] === null ? -1 : v - s.seen[i]!);
const together = (s: Snap) => pauses(s).every(v => v >= -60 && v < 120);
export const STILL = "the canvas shows the box at rest, not its entrance";
export function appear(part: string, setting: string, start: Obj, words: string[], more: { word?: string; other?: string } = {}): TableRow {
  return { part, setting, tab: "Animation", start, words, press: more.word ?? "One by one", others: { [more.other ?? "All at once"]: () => "" }, canvas: STILL, store: ["props.dyn.limit"], watch: 2600,
    page: (b, a) => !together(b) ? `before the press they didn't come together: ${b.seen.join(" / ")} ms` : pauses(a).every(v => v >= 150) ? "" : `they don't come one after another: ${a.seen.join(" / ")} ms` }; }
export function pause(part: string, start: Obj, words: string[]): TableRow {
  return { part, setting: "Gap between them", tab: "Animation", start: { ...start, props: { ...start.props as Obj, dyn: { limit: { reveal: "one_by_one" } } } }, words, press: "1.5", canvas: STILL, store: ["props.dyn.limit.gap_s"], watch: 4500,
    page: (_b, a) => pauses(a).every(v => near(v, 1500, 300)) ? "" : `not 1.5 s between them: ${a.seen.join(" / ")} ms` }; }

/* ---------- on the corner of the part above ---------- */

const outer = (s: Snap): El => skin(s);
export function corner(part: string, start: Obj): TableRow {
  const look: Look = (b, a, _w, word) => { const e = outer(a), up = a.above!; if (word === "No") return e.y >= up.h - 1.5 ? "" : `it doesn't stand below the part above but at ${e.y} of ${up.h}`;
    if (outer(b).y < b.above!.h - 1.5) return `before the press it didn't stand below the part above but at ${outer(b).y} of ${b.above!.h}`;
    const right = /right/.test(word), top = /^Top/.test(word), x = right ? up.w : 0, y = top ? 0 : up.h, off = [Math.max(e.x - x, x - e.x - e.w, 0), Math.max(e.y - y, y - e.y - e.h, 0)], midX = e.x + e.w / 2, midY = e.y + e.h / 2;
    const said = `it stands at ${e.x},${e.y} ${e.w}x${e.h}, the part above is ${up.w}x${up.h}`;
    return off[0]! > 24 || off[1]! > 24 ? `not on the corner ‘${word}’: ${said}` : (midX > up.w / 2) !== right ? `on the wrong side for ‘${word}’: ${said}` : (midY > up.h / 2) === top ? `at the wrong height for ‘${word}’: ${said}` : ""; };
  return { part, setting: "Overlap corner" /* the panel's word for ‘Sit on a corner of the part above’ */, tab: "Style", start, words: ["New"], above: TALL, press: "Top right", others: each(["Top left", "Bottom right", "Bottom left", "No"], look), page: look, store: ["props.dyn.corner"] }; }

/** Card and Columns are as wide as the page and push the part above out of shape there: an OLDER fault of the visitor's page, back on the list.
 *  Held is what is true today: stored once, Reset leaves nothing, and the canvas gives the part the page's width. walk() asks `page` for the canvas first, then for the page. */
export function olderCorner(part: string, start: Obj, box: (s: Snap) => El): TableRow {
  const canvas: Record<number, number> = {};
  return { ...corner(part, start), others: {}, page: (_b, a, w) => { const wide = box(a).w; if (!(w in canvas)) { canvas[w] = wide; return ""; }
    process.stdout.write(`T317 | case | 6 | ${part} at ${w} | canvas ${canvas[w]} wide, page ${wide}\n`); return Math.abs(canvas[w]! - wide) <= 2 ? "" : `the canvas gives the part ${canvas[w]} px, the page ${wide}`; } }; }

/* ---------- how many beside each other ---------- */

/** The number of columns in one window; the others stay as they were. */
export const count = (mine: (width: number) => boolean): Look => (b, a, w, word) => mine(w) ? columns(a) === Number(word) ? "" : `${columns(a)} beside each other, not ${word}` : columns(a) === columns(b) ? "" : `it changes here too: ${columns(b)} → ${columns(a)}`;
