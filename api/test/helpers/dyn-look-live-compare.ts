// Two walks of one funnel beside each other. A difference is told by screen, element, property, old and new, and each cause once.
// No words, names, ids or addresses of the funnel are ever told: only counts, element paths, names of properties and values of style.
import type { Drawn, Step, Trace } from "./dyn-look-live-walk";

export interface Difference { where: string; element: string; what: string; was: string; now: string }
/** A difference somebody has allowed, by name and with a reason. `element` and `what` as they are told; where: any screen when left out. */
export interface Allowed { name: string; reason: string; element: string; what: string; where?: string }

/** Attributes whose value is a word of the code, not of the funnel. */
const TOLD = /^(role|type|hidden|disabled|tabindex|open|dir|aria-(checked|hidden|expanded|pressed|selected|disabled|invalid|modal|live|busy)|data-lg-(index|motion|loop|motion-armed|screen-in|turn-on|state|continue|back|look|dyn)|inputmode|\(checked\))$/;
const style = (value: string) => value.replace(/url\([^)]*\)/g, "url(…)").replace(/"[^"]{25,}"/g, "“…”").slice(0, 110);
const short = (path: string) => path.split(" > ").slice(-3).join(" > ");

function elements(where: string, was: Drawn, now: Drawn, props: string[], out: Difference[]) {
  const element = was.path;
  for (const [name, a, b] of [["", was.style, now.style], ["::before", was.before, now.before], ["::after", was.after, now.after]] as const) {
    if (a === b) continue;
    if (!a || !b) { out.push({ where, element: element + name, what: "is drawn", was: a ? "yes" : "no", now: b ? "yes" : "no" }); continue; }
    const x = a.split("\u0001"), y = b.split("\u0001");
    props.forEach((prop, i) => { if (x[i] !== y[i]) out.push({ where, element: element + name, what: prop, was: style(prop === "content" ? "…" : x[i] ?? ""), now: style(prop === "content" ? "… (other)" : y[i] ?? "") }); });
  }
  if (was.words !== now.words) out.push({ where, element, what: "its words", was: `${was.words.length} letters`, now: `${now.words.length} letters${was.words.length === now.words.length ? ", other ones" : ""}` });
  for (const key of new Set([...Object.keys(was.attributes), ...Object.keys(now.attributes)])) {
    const a = was.attributes[key], b = now.attributes[key];
    if (a === b) continue;
    const told = (v: string | undefined) => v === undefined ? "not there" : key === "class" ? v.split(/\s+/).filter(c => /^lg-/.test(c)).join(" ").slice(0, 110) : TOLD.test(key) ? v.slice(0, 40) : "a value";
    out.push({ where, element, what: `attribute ${key}`, was: told(a), now: told(b) === told(a) ? `${told(b)} (other)` : told(b) });
  }
  // The last word: a box, because one moved element moves all below it.
  ["left", "top", "width", "height"].forEach((side, i) => { const d = now.box[i]! - was.box[i]!; if (Math.abs(d) >= 0.5) out.push({ where, element, what: `box ${side}`, was: `${was.box[i]} px`, now: `${now.box[i]} px` }); });
}
function steps(was: Step, now: Step, props: [string[], string[]], out: Difference[]) {
  const where = was.name;
  if (was.page.wide !== now.page.wide) out.push({ where, element: "the page", what: "width", was: `${was.page.wide} px`, now: `${now.page.wide} px` });
  if (was.page.tall !== now.page.tall) out.push({ where, element: "the page", what: "height", was: `${was.page.tall} px`, now: `${now.page.tall} px` });
  const there = new Map(now.drawn.map(d => [d.path, d])), had = new Set(was.drawn.map(d => d.path));
  for (const d of was.drawn) { const other = there.get(d.path); if (other) elements(where, d, other, props[0], out); else out.push({ where, element: d.path, what: "is there", was: "yes", now: "no" }); }
  for (const d of now.drawn) if (!had.has(d.path)) out.push({ where, element: d.path, what: "is there", was: "no", now: "yes" });
  const a = new Set(was.moves), b = new Set(now.moves), told = (m: string) => { const [, at, element, name, rest] = /^(\d+ ms) (.*) (\S+) (\{.*\})$/s.exec(m) ?? ["", "", m, "", ""]; return { element: element!, what: `movement ${name}`, text: style(`starts at ${at}, ${rest}`) }; };
  const gone = was.moves.filter(m => !b.has(m)).map(told), come = now.moves.filter(m => !a.has(m)).map(told);
  for (const g of gone) { const i = come.findIndex(c => c.element === g.element && c.what === g.what), c = i < 0 ? undefined : come.splice(i, 1)[0]; out.push({ where, element: g.element, what: g.what, was: g.text, now: c?.text ?? "none" }); }
  for (const c of come) out.push({ where, element: c.element, what: c.what, was: "none", now: c.text });
}
export function compare(was: Trace, now: Trace): Difference[] {
  const out: Difference[] = [];
  if (was.props.join() !== now.props.join()) throw new Error("SETUP (not a red): the two pages list other style properties");
  for (let i = 0; i < Math.max(was.steps.length, now.steps.length); i++) {
    const a = was.steps[i], b = now.steps[i];
    if (!a || !b || a.name !== b.name) { out.push({ where: a?.name ?? "after the end", element: "the visit", what: "goes on with", was: a?.name ?? "nothing", now: b?.name ?? "nothing" }); break; }
    steps(a, b, [was.props, now.props], out);
  }
  if (was.end !== now.end) out.push({ where: "the end", element: "the visit", what: "ends", was: was.end, now: now.end });
  // What is sent: the same names in the same order, then field by field.
  const name = (s: Trace["sent"][number] | undefined) => s ? `${s.from}: ${s.name}` : "nothing";
  for (let i = 0; i < Math.max(was.sent.length, now.sent.length); i++) {
    const a = was.sent[i], b = now.sent[i], where = `sent, number ${i + 1}`;
    if (name(a) !== name(b)) { out.push({ where, element: "what is sent", what: "name", was: name(a), now: name(b) }); break; }
    for (const key of new Set([...Object.keys(a!.body), ...Object.keys(b!.body)])) {
      const x = a!.body[key], y = b!.body[key];
      if (x !== y) out.push({ where, element: name(a), what: `field ${key}`, was: x === undefined ? "not there" : "a value", now: y === undefined ? "not there" : x === undefined ? "a value" : "another value" });
    }
  }
  return out;
}
export function without(differences: Difference[], allowed: readonly Allowed[]): { left: Difference[]; used: Set<string> } {
  const used = new Set<string>();
  return { left: differences.filter(d => { const a = allowed.find(a => a.element === d.element && a.what === d.what && (a.where === undefined || a.where === d.where)); if (a) used.add(a.name); return !a; }), used };
}
/** One block per cause: the same property with the same old and new value, or the same shift of boxes. At most five lines each. */
export function causes(differences: Difference[], limit = 25): string {
  const groups = new Map<string, Difference[]>(), shift = (d: Difference) => /^box/.test(d.what) ? `${d.what} by ${Math.round((parseFloat(d.now) - parseFloat(d.was)) * 4) / 4}` : `${d.what}|${d.was}|${d.now}`;
  for (const d of differences) groups.set(shift(d), [...groups.get(shift(d)) ?? [], d]);
  // Styles and words first, then what only follows from them.
  const weight = ([, [d]]: [string, Difference[]]) => /^box|^height$|^width$/.test(d!.what) ? 1 : 0;
  const all = [...groups].sort((a, b) => weight(a) - weight(b));
  return all.slice(0, limit).map(([, list]) => { const d = list[0]!; return `screen:   ${d.where}${list.length > 1 ? ` (and ${list.length - 1} more places)` : ""}\nelement:  ${short(d.element)}\nproperty: ${d.what}\nold:      ${d.was}\nnew:      ${d.now}`; }).join("\n\n")
    + (all.length > limit ? `\n\nand ${all.length - limit} more causes` : "");
}
