// T355.2: what a person sees of the logo, the header, the questions and the progress bar, measured the same way in the preview and on the visitor's page.
import type { Frame, Page } from "playwright";
import { enter, find, go, js, openFolds, openTab, pick, put, reads, save, stored, until, visitor, type Control, type World } from "./dyn-t127-page";

export type Box = [number, number, number, number];
/** left, top, width, height of each; `all`: every drawn piece of the page, to compare a whole drawing with an earlier one. */
export interface Seen { W: number; logo: Box | null; whole: boolean; header: Box | null; slot: Box | null; bar: Box | null; first: Box | null; all: string[] }
const MEASURE = String.raw`(() => {
  const box = e => { if (!e) return null; const r = e.getBoundingClientRect(); return r.width && r.height ? [r.left + scrollX, r.top + scrollY, r.width, r.height].map(x => Math.round(x * 10) / 10) : null; }, q = s => document.querySelector(s);
  const logo = q(".lg-frame-header img"), h = q(".lg-frame-header"), l = box(logo), H = box(h), P = q(".lg-frame-progress");
  // The logo is whole: loaded, inside the header, inside the window, its own shape kept.
  const whole = !!l && !!H && logo.complete && logo.naturalWidth > 0 && l[1] >= H[1] - 1 && l[1] + l[3] <= H[1] + H[3] + 1 && l[0] >= -1 && l[0] + l[2] <= innerWidth + 1 && (getComputedStyle(logo).objectFit === "contain" || Math.abs(l[2] / l[3] - logo.naturalWidth / logo.naturalHeight) < 0.15);
  // The bar: what is really painted in the progress, not the box around it.
  let bar = null; if (P) { let a = 1e9, b = -1e9, t = 1e9, u = -1e9; for (const e of [P, ...P.querySelectorAll("*")]) { const r = e.getBoundingClientRect(), c = getComputedStyle(e), ink = r.width > 0 && r.height > 0 && c.visibility !== "hidden" && (e !== P && !/^rgba\(.*, 0\)$|transparent/.test(c.backgroundColor) || e.matches("svg, img")); if (ink) { a = Math.min(a, r.left); b = Math.max(b, r.right); t = Math.min(t, r.top); u = Math.max(u, r.bottom); } } if (b > a) bar = [a, t + scrollY, b - a, u - t].map(x => Math.round(x * 10) / 10); }
  const all = [...document.querySelectorAll('[class*="lg-"], [class*="lg-"] *')].filter(e => e.getClientRects().length && !e.closest("script, style, template")).map(e => { const b = box(e), c = getComputedStyle(e); return b && e.tagName + "." + String(e.className.baseVal ?? e.className).split(" ")[0] + " " + b.map(Math.round).join(",") + " " + c.color + c.backgroundColor + c.fontSize; }).filter(Boolean);
  return { W: innerWidth, logo: l, whole, header: H, slot: box(q(".lg-frame-slot")), bar, first: box(q(".lg-content > *") || q("main")), all };
})()`;

/** The frame of the preview that is seen now. */
export async function frameOf(w: World): Promise<Frame> {
  const got = await until(w.page, async () => { for (const f of w.page.frames()) if (f !== w.page.mainFrame()) try { const e = await f.frameElement(); if (await e.evaluate(e => { const r = e.getBoundingClientRect(), c = (globalThis as any).getComputedStyle(e); return r.width > 50 && r.height > 50 && c.visibility !== "hidden" && c.opacity !== "0"; }) && await f.evaluate("!!document.querySelector('.lg-frame')")) return f; } catch { /* it loads again */ } return null; }, Boolean, 8000);
  if (!got) throw new Error("no preview is seen"); return got;
}
const settled = async (page: Page, read: () => Promise<Seen | null>, wait: number): Promise<Seen> => {
  await page.waitForTimeout(wait); let was = "", x: Seen | null = null; const end = Date.now() + 9000;
  for (let same = 0; same < 3 && Date.now() < end;) { x = await read().catch(() => null); const now = JSON.stringify(x); same = x && now === was ? same + 1 : 0; was = now; await page.waitForTimeout(120); }
  if (!x) throw new Error("the drawing can't be measured"); return x;
};
/** The preview, after the last press has been drawn. */
export const preview = (w: World) => settled(w.page, async () => await (await frameOf(w)).evaluate(MEASURE) as Seen, 700);
export const measure = async (f: Frame) => await f.evaluate(MEASURE) as Seen;
/** The visitor's page, with the pictures of the site as the preview has them. */
export async function visit(w: World, width: number, keep?: (p: Page) => Promise<unknown>, screen = "Welcome"): Promise<Seen> {
  const open = w.kit.open; // the pictures' address isn't served in this kit: the visitor gets the same picture the operator gets
  w.kit.open = (async (...a: Parameters<typeof open>) => { const p = await open(...a); await p.route("**/media/**", r => r.fulfill({ contentType: "image/svg+xml", body: '<svg xmlns="http://www.w3.org/2000/svg" width="640" height="160"><rect width="640" height="160" fill="#7aa7c7"/></svg>' }).catch(() => {})); return p; }) as typeof open;
  let v: Page | undefined; try { v = (await visitor(w, width, screen)).page; const p = v, s = await settled(p, async () => await p.evaluate(MEASURE) as Seen, 100); await keep?.(p); return s; } finally { w.kit.open = open; await v?.close(); }
}

export interface Setting { place: string; tab?: string; name: RegExp; kind: RegExp }
export const SETTINGS = {
  size: { place: "Layout Logo", name: /^Logo size$/, kind: /choice|list/ }, phone: { place: "Layout Logo", name: /^Phone size$/, kind: /choice|list/ }, align: { place: "Layout Logo", name: /^Alignment$/, kind: /choice|list/ }, row: { place: "Layout Logo", name: /^Row height$/, kind: /number/ },
  content: { place: "Layout Background", name: /^Content width$/, kind: /number/ }, width: { place: "Layout Progress", tab: "Look", name: /^Width$/, kind: /choice|list/ }, desktop: { place: "Layout Progress", tab: "Look", name: /^Desktop width$/, kind: /number/ },
} satisfies Record<string, Setting>;
/** The control of a setting, its element picked and its folds open. */
export async function control(w: World, s: Setting): Promise<Control> {
  if (!s.tab) return find(w, [s.place], s.name, s.kind);
  await go(w, s.place); await openTab(w.page, s.tab); await until(w.page, () => js<boolean>(w.page, `T125.q("[role=tab][aria-selected=true]", T127.root()).some(e => T125.text(e) === ${JSON.stringify(s.tab)})`), Boolean, 3000); await openFolds(w.page);
  const all = await js<Control[]>(w.page, "T127.scan()"), c = all.find(c => s.name.test(c.name) && s.kind.test(c.kind)); if (!c) throw new Error(`no ${s.kind} ${s.name} in ${s.place} / ${s.tab}: ${all.map(c => c.kind + " " + c.name + " " + c.opts.join("/")).join(", ").slice(0, 700)}`); return c;
}
export const word = (o: string) => new RegExp("^" + o + "$");

/** The preview at the width of the row: Phone at 390, Desktop at 1280. */
export async function look(w: World, width: number): Promise<Seen> {
  const name = width < 800 ? "Phone" : "Desktop", find = `T125.press(${JSON.stringify(name)}).filter(e => !T127.root()?.contains(e))[0]`;
  if (await js<boolean>(w.page, `(e => !!e && e.getAttribute("aria-pressed") !== "true")(${find})`)) { await js(w.page, `${find}.click()`); await w.page.waitForTimeout(300); }
  const s = await preview(w); if (Math.abs(s.W - width) > 2) throw new Error(`the preview is ${s.W} px wide instead of ${width}`); return s;
}
export const use = (w: World, c: Control, v: string) => c.kind === "number" ? put(w, c, v) : pick(w, c, word(v));
const near = (a: Box | null, b: Box | null, by = 1.5) => a === b || !!a && !!b && a.every((x, i) => Math.abs(x - b[i]!) <= by);
/** Preview and visitor's page draw the same: "" or what differs. */
export function same(a: Seen, b: Seen, names = "preview, visitor"): string[] { const out: string[] = []; for (const k of ["logo", "header", "slot", "bar"] as const) if (!near(a[k], b[k])) out.push(`${k} (${names}): ${JSON.stringify(a[k])}, ${JSON.stringify(b[k])}`); return out; }
/** The whole drawing is the earlier one. */
export function drawnAs(a: Seen, was: Seen): string[] { const own = (l: string) => !/^PICTURE\./.test(l) /* the wrapper of the phone's picture draws nothing itself */, x = a.all.filter(l => own(l) && !was.all.includes(l)), y = was.all.filter(l => own(l) && !a.all.includes(l)); return x.length + y.length ? [`drawn otherwise than before: ${y.slice(0, 3).join(" ; ")} -> ${x.slice(0, 3).join(" ; ")}`] : []; }
export const changed = (a: Record<string, string>, b: Record<string, string>) => [...new Set([...Object.keys(a), ...Object.keys(b)])].filter(k => a[k] !== b[k]);
/** What is stored of one setting: one place, the same one for each choice. */
export function once(base: Record<string, string>, now: Record<string, string>, paths: Set<string>): string[] { const keys = changed(base, now); keys.forEach(k => paths.add(k)); return keys.length > 1 || paths.size > 1 ? [`stored in ${[...new Set([...keys, ...paths])].map(k => k + "=" + now[k]).join(", ")}`] : []; }

export type Law = (seen: Record<string, Seen>, base: Seen, width: number) => string[];
const NEXT = { place: "Layout Logo", name: /^Logo description$/, kind: /text/ };
/** One setting from the press to the visitor: each choice in turn, saved, reloaded, then back to the first. Returns what is wrong. */
export async function prove(w: World, width: number, s: Setting, choices: string[], law: Law, log: string[]): Promise<string[]> {
  const out: string[] = [], seen: Record<string, Seen> = {}, paths = new Set<string>();
  await put(w, await control(w, NEXT), "Neighbour"); await save(w); await enter(w); // a change of its own: it must stay to the end
  const base = stored(w); if (!Object.values(base).includes('"Neighbour"')) out.push("the neighbour's change isn't stored"); let c = await control(w, s); const first = reads(c), P0 = await look(w, width), V0 = await visit(w, width); out.push(...same(P0, V0, "at first: preview, visitor"));
  for (const v of choices) {
    await use(w, await control(w, s), v); const P = await look(w, width); await save(w); const now = stored(w); out.push(...once(base, now, paths).map(x => `${v}: ${x}`));
    await enter(w); c = await control(w, s); if (reads(c) !== v) out.push(`${v}: after a reload the panel says ${reads(c) || "nothing"}`);
    const P2 = await look(w, width), V = await visit(w, width); seen[v] = V; out.push(...same(P, V).map(x => `${v}: ${x}`), ...same(P2, V, "preview after a reload, visitor").map(x => `${v}: ${x}`));
    log.push(`${v}: ${changed(base, now).map(k => k + "=" + now[k])} logo ${V.logo} header ${V.header} slot ${V.slot} bar ${V.bar}`);
  }
  out.push(...law(seen, V0, width));
  await use(w, await control(w, s), first); await save(w); await enter(w); const back = stored(w), left = changed(base, back); c = await control(w, s); if (reads(c) !== first) out.push(`back: the panel says ${reads(c)} instead of ${first || "nothing"}`);
  if (left.some(k => !paths.has(k)) || s.kind.test("number") && left.length) out.push(`back: the store keeps ${left.map(k => k + "=" + back[k])}`); if (!Object.values(back).includes('"Neighbour"')) out.push("back: the neighbour's change is gone");
  out.push(...drawnAs(await visit(w, width), V0).map(x => "back, visitor: " + x), ...drawnAs(await look(w, width), P0).map(x => "back, preview: " + x)); log.push(`back: ${left.map(k => k + "=" + back[k])}`); return out;
}

export const LAWS: Record<string, Law> = {
  size: s => { const h = ["Small", "Medium", "Large"].map(k => s[k]!.logo?.[3] ?? 0), out = Object.entries(s).filter(([, x]) => !x.whole).map(([k]) => `${k}: the logo isn't whole`); if (!(h[0]! > 0 && h[0]! + 2 < h[1]! && h[1]! + 2 < h[2]!)) out.push("the logo's heights: " + h); return out; },
  phone: (s, base, width) => width > 800 ? Object.entries(s).flatMap(([k, x]) => drawnAs(x, base).map(y => `${k} at ${width}: ${y}`)) : [...LAWS.size!(s, base, width), ...near(s.Same!.logo, base.logo) ? [] : ["Same isn't the size of Logo size"]],
  align: (s, base, width) => { const out: string[] = [], l = s.Left!.logo, c = s.Centre!.logo, r = s.Right!.logo; if (!l || !c || !r) return ["no logo"]; if (Math.abs(c[0] + c[2] / 2 - width / 2) > 2) out.push("Centre stands at " + c); if (Math.abs(l[0] - (width - r[0] - r[2])) > 2 || l[0] + 20 > c[0] || c[0] + 20 > r[0]) out.push(`Left ${l}, Centre ${c}, Right ${r}`); if (width < 800 && l[0] > 40) out.push("Left isn't at the left: " + l); return out; },
  row: s => Object.entries(s).flatMap(([k, x]) => [...(x.header?.[3] ?? 0) < Number(k) - 0.5 ? [`${k}: the header is ${x.header?.[3]} px high`] : [], ...x.whole ? [] : [`${k}: the logo isn't whole`]]),
  content: (s, base, width) => Object.entries(s).flatMap(([k, x]) => width < 800 ? drawnAs(x, base).map(y => `${k} at ${width}: ${y}`) : Math.abs((x.slot?.[2] ?? 0) - Number(k)) > 1.5 ? [`${k}: the questions are ${x.slot?.[2]} px wide`] : []),
  width: (s, base, width) => { const f = s["Full width"]!.bar, c = s["Content width"]!.bar; return [...near(c, base.bar) ? [] : [`Content width ${c}, before ${base.bar}`], ...!f || f[2] < width * 0.9 || c && f[2] < c[2] + 10 ? [`Full width: the bar is ${f}, the page ${width}`] : []]; },
  desktop: (s, base, width) => Object.entries(s).flatMap(([k, x]) => width < 800 ? drawnAs(x, base).map(y => `${k} at ${width}: ${y}`) : Math.abs((x.bar?.[2] ?? 0) - Number(k)) > 60 ? [`${k}: the bar is ${x.bar?.[2]} px wide`] : []),
};
