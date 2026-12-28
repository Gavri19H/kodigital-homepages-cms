// T336: THE MACHINE. One row = one colour of one part. walk() takes it from the press in the panel to the canvas, the store and the
// visitor's page, as a theme colour, as a colour of one's own and back, and prints what is wrong in one line. Nothing throws before the end.
import { afterAll, beforeAll, expect, it } from "vitest";
import { saveSection } from "./dyn-look-section-save";
import { settle } from "./dyn-t308-pieces";
import { canvas, js, N, openEditor, panel, phone, quiet, reload, style, visit, world, type Ed, type Obj, type One, type Tab, type World } from "./dyn-t308-page";
import { PAINT, type Hit } from "./dyn-t336-paint";
import { getFunnelDesign } from "../../src/public/leadgen/designs/registry";
import { baseTokenForRole, FUNNEL_TOKEN_ROLES, THEME_RECORD_ROLE_TO_TOKEN_ROLE } from "../../src/public/leadgen/designs/theme";
import { readFileSync } from "node:fs";
export type { Hit, Obj, Tab };

/** true: only sets every part up, finds its control and says whether the thing stands there. */
const FIND = false;

export interface Row {
  entry: string; control: string; name: string;
  /** changes the stored part (and its section) before the first look, so that what the row colours stands there, in the theme's own colour */ before?: (part: Obj, content: Obj) => void;
  /** pressed in the panel before the list stands there: the name of a button in the control's own row */ press?: string;
  /** what the visitor does first */ at?: (p: Tab) => Promise<unknown>;
  /** THE thing the row's name means */ what: (hit: Hit, all: Hit[]) => boolean;
  /** why the canvas can't show it */ canvas?: string;
  /** what else may share the colour, because it is the same thing */ also?: (hit: Hit) => boolean;
  /** stands there only once it has a colour of its own */ late?: boolean;
  /** words that run on by themselves: their digits don't count */ runs?: boolean;
}

/* ---------- colours ---------- */

type RGB = [number, number, number];
const numbers = (hex: string): RGB => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16)) as RGB;
const hexOf = (c: readonly number[]) => "#" + c.map(v => v.toString(16).padStart(2, "0")).join("");
const same = (a: readonly number[], b: readonly number[]) => a.every((v, i) => Math.abs(v - b[i]!) <= 1);
const OWN = "#12ab34", OWN_STORED = "own_12ab34";
/** what each of the theme's colours is in this theme, worked out from the theme alone and never from what the page draws */
const roles: Record<string, string> = (() => {
  const theme = JSON.parse(readFileSync(new URL("../fixtures/dyn-look-p05-allparts.json", import.meta.url), "utf8")).theme.roles as Record<string, string>;
  const out: Record<string, string> = Object.fromEntries(FUNNEL_TOKEN_ROLES.map(r => [r, String(baseTokenForRole(getFunnelDesign(), r))]));
  for (const [mine, token] of Object.entries(THEME_RECORD_ROLE_TO_TOKEN_ROLE)) if (theme[mine]) out[token] = theme[mine]!;
  return out;
})();

/* ---------- reading ---------- */

const paint = (p: Tab, one: One, inCanvas: boolean) => js<Hit[]>(p, `${PAINT}(${inCanvas ? N(phone) : '""'}, ${N(one.q)})`);
const places = (h: Hit) => `${h.prop}${h.pseudo} ${hexOf(h.rgb)}${h.a < 1 ? "/" + h.a : ""} ${h.tag} ‘${(h.words || h.near).slice(0, 24)}’ ${Math.round(h.x)},${Math.round(h.y)} ${Math.round(h.w)}x${Math.round(h.h)}${h.thick ? " t" + h.thick : ""}${h.picked ? " picked" : ""}${h.struck ? " struck" : ""}`;
const things = (row: Row, all: Hit[]) => all.filter(h => h.mine && row.what(h, all));
/** reads until the thing stands there (and, once pressed, has its colour), then gives back what was last read */
const measured = (e: unknown) => /no box for/.test(String(e));
async function look(p: Tab, one: One, row: Row, inCanvas: boolean, want?: RGB): Promise<Hit[]> {
  let all = await paint(p, one, inCanvas);
  for (const end = Date.now() + 3000; Date.now() < end; all = await paint(p, one, inCanvas)) {
    const t = things(row, all); if (t.length && (!want || t.every(h => same(h.rgb, want)))) break;
    await p.waitForTimeout(150);
  }
  return all;
}
type Seen = Record<string, Hit[]>;
async function lookAll(w: World, p: Ed, one: One, row: Row, where: "canvas" | "page" | "both", bad: string[], want?: RGB): Promise<Seen> {
  const out: Seen = {};
  if (where !== "page" && !row.canvas) for (const mode of ["Phone", "Desktop"] as const) {
    await canvas(p, one, mode).catch(async e => { if (measured(e)) { await p.waitForTimeout(700); return; } bad.push(`canvas ${mode}: ${short(e)}`); }); await quiet(p).catch(() => {});
    out["canvas " + mode] = await look(p, one, row, true, want).catch(e => { bad.push(`canvas ${mode}: ${short(e)}`); return []; });
  }
  if (where !== "canvas") await Promise.all([390, 1280].map(async width => {
    const v = await w.s.open(width, width === 390 ? 844 : 900) as Tab;
    try { await visit(v, one, width).catch(async e => { if (!measured(e)) throw e; await v.waitForTimeout(700); }); if (row.at) { await row.at(v); await v.waitForTimeout(450); await settle(v); } out["page " + width] = await look(v, one, row, false, want); }
    catch (e) { bad.push(`page ${width}: ${short(e)}`); out["page " + width] = []; }
    finally { await v.context().close(); }
  }));
  return out;
}
const short = (e: unknown) => String((e as Error)?.message ?? e).split("\n")[0]!.slice(0, 160);

/** the thing has the colour, and nothing else has */
function judge(row: Row, seen: Seen, want: RGB, step: string, bad: string[]) {
  for (const [where, all] of Object.entries(seen)) {
    const t = things(row, all), not = t.filter(h => !same(h.rgb, want));
    // the line under or through the thing's own words is the thing too
    const line = (h: Hit) => /^(strike|underline)$/.test(h.prop) && t.some(o => o.tag === h.tag && o.words === h.words && o.x === h.x && o.y === h.y);
    const other = all.filter(h => same(h.rgb, want) && !(h.mine && row.what(h, all)) && !line(h) && !(h.mine && row.also?.(h)));
    if (!t.length) bad.push(`${step}, ${where}: the thing isn't there`);
    else if (not.length) bad.push(`${step}, ${where}: ${not.length} of ${t.length} without ${hexOf(want)}: ${places(not[0]!)}`);
    if (other.length) bad.push(`${step}, ${where}: also on ${other.length} others: ${other.slice(0, 2).map(places).join(" + ")}`);
  }
}
const still = (row: Row, t: string) => row.runs ? t.replace(/\d+/g, "0") : t;
/** the first painted thing two looks differ in; 1.5 px is none */
function differ(row: Row, a: Hit[], b: Hit[]): string {
  if (a.length !== b.length) { const key = (h: Hit) => h.prop + h.pseudo + h.tag + still(row, h.words) + hexOf(h.rgb), less = a.map(key), more = b.find(h => { const i = less.indexOf(key(h)); if (i < 0) return true; less.splice(i, 1); return false; });
    return `${a.length} painted things → ${b.length}${more ? ", new: " + places(more) : less.length ? ", gone: " + less[0] : ""}`; }
  for (let i = 0; i < a.length; i++) { const x = a[i]!, y = b[i]!;
    if (x.prop !== y.prop || x.tag !== y.tag || still(row, x.words) !== still(row, y.words) || !same(x.rgb, y.rgb) || Math.abs(x.a - y.a) > .02 || (["x", "y", "w", "h"] as const).some(k => Math.abs(x[k] - y[k]) > 1.5)) return `${places(x)} → ${places(y)}`; }
  return "";
}

/* ---------- the store ---------- */

const leaves = (o: any, path = ""): Obj => o && typeof o === "object" ? Object.assign({}, ...Object.entries(o).map(([k, v]) => leaves(v, path ? `${path}.${k}` : k))) : { [path]: o };
const kept = async (w: World, one: One): Promise<Obj> => { const s = await w.s.send("GET", "/sections/" + one.id); return leaves({ content: s.content_json, dyn: s.dyn, design: s.design_overrides_json }); };
const changed = (a: Obj, b: Obj): Obj => Object.fromEntries([...new Set([...Object.keys(a), ...Object.keys(b)])].filter(k => N(a[k]) !== N(b[k])).map(k => [k, k in b ? b[k] : "(gone)"]));
const tail = (o: Obj) => N(Object.fromEntries(Object.entries(o).map(([k, v]) => [k.split(".").slice(-3).join("."), v])));

/* ---------- the panel ---------- */

interface List { value: string; says: string; options: [string, string][]; shown: boolean; buttons: string[]; pressed: string[]; ids: string[] }
const at = (row: Row) => `${panel} [data-insp-control="${row.control}"]`;
const list = (p: Ed, row: Row) => js<List | null>(p, `(() => { const rows = [...document.querySelectorAll(${N(at(row))})].filter(e => e.checkVisibility()), r = rows[0]; if (!r) return null;
  const near = [r, ...(r.parentElement?.querySelectorAll('[data-insp-control^="${row.control}"]') ?? [])], all = near.flatMap(e => [...e.querySelectorAll("select")]).filter(s => s.checkVisibility()), s = all.find(s => [...s.options].some(o => /^(brand_primary|Brand)$/.test(o.value))) ?? all[0] ?? r.querySelector("select");
  const b = [...r.querySelectorAll("button,[role=radio]")].filter(e => e.checkVisibility() && !e.closest("[data-insp-own]")), t = e => e.textContent.replace(/\\s+/g, " ").trim(); document.querySelectorAll("[data-t336]").forEach(e => e.removeAttribute("data-t336"));
  if (s) { s.setAttribute("data-t336", "list"); (s.closest("[data-studio-colour]") ?? s.closest("[data-insp-control]"))?.setAttribute("data-t336", "box"); }
  return { value: s?.value ?? "", says: s?.selectedOptions[0]?.textContent.trim() ?? "", options: s ? [...s.options].filter(o => !o.disabled).map(o => [o.value, o.textContent.trim()]) : [], shown: !!s?.checkVisibility(), buttons: b.map(t), pressed: b.filter(e => e.getAttribute("aria-pressed") === "true" || e.getAttribute("aria-checked") === "true").map(t), ids: near.map(e => e.getAttribute("data-insp-control")) }; })()`);
async function openRow(p: Ed, one: One, row: Row, press = true): Promise<List> {
  await style(p, one.q); let r = await list(p, row);
  if (!r) throw new Error(`${row.control} doesn't stand in the panel`);
  if (press && row.press && !r.pressed.includes(row.press)) { await button(p, row, row.press); r = (await list(p, row))!; }
  return r;
}
async function button(p: Ed, row: Row, name: string) { await p.locator(at(row)).filter({ visible: true }).first().locator("button,[role=radio]").filter({ hasText: name }).first().evaluate((e: any) => e.click()); await settle(p); await quiet(p); }
async function choose(p: Ed, row: Row, value: string) { await list(p, row); await p.locator('[data-t336="list"]').first().selectOption(value); await settle(p); await quiet(p); }
async function chooseOwn(p: Ed, row: Row) {
  await list(p, row); const box = p.locator('[data-t336="box"]').first(), hex = box.locator("[data-insp-hex]").first();
  if (!await hex.isVisible()) await box.locator("[data-insp-own] button, [data-insp-own] summary, button[aria-label$=palette]").filter({ visible: true }).first().click();
  await hex.fill(OWN.toUpperCase()); await hex.press("Enter"); await hex.blur().catch(() => {}); await settle(p); await quiet(p);
}

/* ---------- the walk ---------- */

const print = (kind: string, row: Row, words: string) => { for (let i = 0; i === 0 || i < words.length; i += 330) process.stdout.write(`T336 | ${kind} | ${row.entry.slice(5)} | ${row.name} | ${words.slice(i, i + 330)}\n`); };
const partIn = (list: Obj[], q: string): Obj | undefined => { for (const c of list) { if (c.question_id === q) return c; const d = c.children && partIn(c.children, q); if (d) return d; } };
async function setUp(w: World, one: One, row: Row, first: Obj) {
  const now = structuredClone(first), part = partIn(now.content_json.components, one.q)!; row.before?.(part, now.content_json);
  await w.s.send("PATCH", "/sections/" + one.id, { content_json: now.content_json, dyn: now.dyn });
}

async function find(w: World, row: Row, first: Obj, bad: string[]) {
  const one = w.parts.get(row.entry)!; await setUp(w, one, row, first); const p = await openEditor(w.s, one, 1280);
  try {
    const r = await openRow(p, one, row).catch(e => { bad.push(short(e)); return null; });
    if (r) print("find", row, `says ‘${r.says}’=${r.value} shown ${r.shown} | ${r.options.map(o => o[0] + (o[0] in roles ? "" : "(" + o[1] + ")")).join(" ")}${r.buttons.length ? " | buttons " + r.buttons.join(", ") + " pressed " + r.pressed + " ids " + r.ids : ""}`);
    const seen = await lookAll(w, p, one, row, "both", bad);
    for (const [where, all] of Object.entries(seen)) { const t = things(row, all); print("find", row, `${where}: ${t.length ? t.length + ": " + t.slice(0, 3).map(places).join(" + ") : "NOT THERE"}`);
      if (!t.length && /390|Phone/.test(where)) print("dump", row, `${where}: ` + all.filter(h => h.mine && !/^border-(right|bottom|left)$/.test(h.prop)).slice(0, 40).map(places).join("; ")); }
  } finally { await p.context().close(); }
}

async function walk(w: World, row: Row, first: Obj, bad: string[], notes: string[]) {
  const one = w.parts.get(row.entry)!; await setUp(w, one, row, first); const p = await openEditor(w.s, one, 1280);
  const step = async <T>(name: string, act: () => Promise<T>): Promise<T | undefined> => { try { return await act(); } catch (e) { bad.push(`${name}: ${short(e)}`); return undefined; } };
  try {
    // 1 the start
    const before = await lookAll(w, p, one, row, "both", bad), store0 = await kept(w, one);
    for (const [where, all] of Object.entries(before)) if (!row.late && !things(row, all).length) bad.push(`set-up: ${row.name}: what it colours isn't on ${where}`);
    notes.push("starts as " + [...new Set(Object.values(before).flatMap(a => things(row, a).map(h => hexOf(h.rgb))))].join(" "));
    const plain = await openRow(p, one, row, false), start = await openRow(p, one, row);
    // each choice of a bar: the canvas and the page agree, and no two choices look alike
    if (row.press) { const looks: Record<string, string> = {};
      for (const name of plain.buttons.filter(b => b !== row.press)) await step(`‘${name}’`, async () => {
        await button(p, row, name); const c = await lookAll(w, p, one, row, "canvas", bad); await saveSection(p); await openRow(p, one, row, false);
        const g = await lookAll(w, p, one, row, "page", bad), of = (s: Seen) => Object.values(s).map(a => [...new Set(things(row, a).map(h => hexOf(h.rgb)))].join(" ")), all = [...of(c), ...of(g)];
        if (new Set(all).size !== 1) bad.push(`‘${name}’: canvas ${of(c).join(", ")}, page ${of(g).join(", ")}`); if (Object.values(looks).includes(all[0]!)) bad.push(`‘${name}’ looks like another choice: ${all[0]}`); looks[name] = all[0]!; });
      notes.push("choices " + N(looks)); if (plain.pressed[0]) await step("back to the first choice", async () => { await button(p, row, plain.pressed[0]!); await saveSection(p); }); await openRow(p, one, row); }
    // 2 a theme colour that stands nowhere, 3 a colour of one's own
    const taken = Object.values(before).flat().map(h => h.rgb), prefer = ["success", "error"], free = start.options.map(o => o[0]).filter(v => roles[v] && /^#[0-9a-f]{6}$/i.test(roles[v]!) && !taken.some(c => same(c, numbers(roles[v]!))))
      .sort((a, b) => (prefer.indexOf(b) - prefer.indexOf(a)));
    if (!free.length) bad.push("no theme colour in the list that isn't on the page already: " + start.options.map(o => o[0]).join(" "));
    for (const [step1, value, hex] of [...(free.length ? [["theme colour " + free[0], free[0]!, roles[free[0]!]!]] : []), ["own colour", OWN_STORED, OWN]] as [string, string, string][]) await step(step1, async () => {
      const want = numbers(hex); await openRow(p, one, row); if (value === OWN_STORED) await chooseOwn(p, row); else await choose(p, row, value);
      const now = (await list(p, row))!; if (now.value !== value) bad.push(`${step1}, panel: says ‘${now.says}’ (${now.value})`);
      judge(row, await lookAll(w, p, one, row, "canvas", bad, want), want, step1, bad);
      await saveSection(p); const d = changed(store0, await kept(w, one)), mine = Object.keys(d).filter(k => String(d[k]).toLowerCase() === value);
      if (mine.length !== 1) bad.push(`${step1}, store: ${mine.length ? "stands " + mine.length + " times" : "not stored"}: ${tail(d).slice(0, 200)}`); else if (value === OWN_STORED) notes.push("stored " + tail(d));
      judge(row, await lookAll(w, p, one, row, "page", bad, want), want, step1, bad);
      await reload(p); const again = await openRow(p, one, row); if (again.value !== value) bad.push(`${step1}, panel after the reload: says ‘${again.says}’ (${again.value})`);
      if (value === OWN_STORED) judge(row, await lookAll(w, p, one, row, "canvas", bad, want), want, step1 + " after the reload", bad);
    });
    // 4 back to the theme's
    await step("back", async () => {
      const now = await openRow(p, one, row), home = now.options.find(o => o[0] === start.value && o[1] === start.says) ?? now.options.find(o => o[1] === start.says);
      if (!home) { bad.push(`back, panel: no way back to ‘${start.says}’ (${start.value}) in the list: ${now.options.map(o => o[1]).join(", ").slice(0, 160)}`); await setUp(w, one, row, first); await reload(p); return; }
      await choose(p, row, home[0]); if (row.press && plain.pressed[0]) await button(p, row, plain.pressed[0]); await saveSection(p); await reload(p);
      const end = await openRow(p, one, row, false); if (end.value !== plain.value || end.says !== plain.says || N(end.pressed) !== N(plain.pressed)) bad.push(`back, panel: ‘${plain.says}’ at the start, now ‘${end.says}’ ${end.pressed}`);
      const d = changed(store0, await kept(w, one)); if (Object.keys(d).length) bad.push(`back, store: left over ${tail(d).slice(0, 200)}`);
      const after = await lookAll(w, p, one, row, "both", bad); for (const k of Object.keys(before)) { const own = (l: Hit[]) => k.startsWith("canvas") ? l.filter(h => h.mine && h.prop !== "outline") : l, x = differ(row, own(before[k]!), own(after[k]!)); if (x) bad.push(`back, ${k}: ${x}`); }
    });
  } finally { await p.context().close(); }
}

/** A file: its parts on one stage, one `it` per row. */
export function suite(rows: Row[]) {
  let w: World; const firsts = new Map<string, Obj>();
  beforeAll(async () => { w = await world([...new Set(rows.map(r => r.entry))]);
    // the plans cost less at first: a saving to show and an old price to strike
    const all = await w.s.send("GET", "/dyn/l8/offers").catch(e => { process.stdout.write("T336 | offers | " + short(e) + "\n"); return null; }), items = (Array.isArray(all) ? all : all?.offers ?? all?.items ?? []) as Obj[];
    for (const o of items) { const path = "/dyn/l8/offers/" + (o.id ?? o.public_id), doc = await w.s.send("GET", path).catch(e => { process.stdout.write("T336 | offers | " + short(e) + "\n"); return null; }); const whole = doc?.offer ?? doc; if (!whole?.products) { process.stdout.write("T336 | offers | " + N(doc ?? o).slice(0, 300) + "\n"); continue; }
      delete whole.split; const sale = structuredClone(whole);
      sale.price_lists = [...(sale.price_lists ?? []).filter((l: Obj) => l.kind !== "sale"), { key: "t336_sale", name: "Sale", kind: "sale", items: sale.products.map((x: Obj) => ({ product: x.key, price_cents: Math.round(x.regular_cents * .6) })) }];
      if (await w.s.send("PUT", path, sale).then(() => true, e => { process.stdout.write("T336 | offers | sale: " + String(e?.message ?? e).slice(0, 300) + "\n"); return false; })) continue;
      for (const x of whole.products) x.first_cents = 700;
      await w.s.send("PUT", path, whole).then(() => process.stdout.write("T336 | offers | first price 700\n"), e => process.stdout.write("T336 | offers | " + String(e?.message ?? e).slice(0, 300) + "\n")); }
    for (const [entry, one] of w.parts) { const s = await w.s.send("GET", "/sections/" + one.id); firsts.set(entry, { content_json: s.content_json, dyn: s.dyn }); }
  }, 280_000);
  afterAll(async () => { await w?.close(); });
  for (const row of rows) it(`${row.entry} ${row.name}`, async () => {
    const bad: string[] = [], notes: string[] = [];
    try { if (!w.parts.has(row.entry)) throw new Error("not on the stage: " + w.failed.get(row.entry)); if (FIND) await find(w, row, firsts.get(row.entry)!, bad); else await walk(w, row, firsts.get(row.entry)!, bad, notes); }
    catch (e) { bad.push(short(e)); }
    print("row", row, (bad.length ? "WRONG: " + bad.join(" ;; ") : "ok") + " | " + notes.join(" | "));
    expect(bad).toEqual([]);
  }, 280_000);
}
