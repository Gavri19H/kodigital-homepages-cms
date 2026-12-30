// The long form of setting-check.ts (commit e46d00e8e, checkStand and what it needs) for T387 and T388, kept apart from
// Internal A's short file. What it demands of every setting:
//  - pressed: the panel names the choice, the canvas draws it, and nothing is stored yet;
//  - saved and reloaded: panel, canvas and visitor's page say the same choice; stored once; nothing else of the section changed;
//  - Reset, or the way back by its own choice where the panel gives this row no Reset: panel, drawing and store as before;
//  - an older stored form: the panel names what is drawn, and opening alone rewrites nothing.
// Contract X95: a movement is asked of the visitor's page, the canvas is asked for the finished picture (`moves`).
import { isDeepStrictEqual } from "node:util";
import type { Locator } from "playwright";
import type { Obj } from "./dyn-t226-page";
import { settle } from "./dyn-t247-pieces";
import { editor, play, type Stage } from "./t41-stage";

/** A machine on GitHub gets three times the time. No limit here decides right or wrong, it only ends a wait for something that never comes. */
export const PATIENCE = process.env.CI ? 45_000 : 15_000;

/** Bring the row in sight: tab by tab, fold by fold. A tab where it stays hidden is stepped over. */
export async function showRow(entry: Locator, control: string, first: string[], still: () => Promise<unknown>): Promise<Seat | undefined> {
  const rows = entry.locator(`[data-insp-control="${control}"]`), inSight = rows.filter({ visible: true });
  if (await inSight.count()) return;
  const tabs = await entry.locator("[data-insp-tab-btn]").filter({ visible: true })
    .evaluateAll((es: any[]) => [...new Set(es.map(e => e.getAttribute("data-insp-tab-btn") as string))]);
  const looked: string[] = [];
  for (const tab of [...first.filter(t => tabs.includes(t)), ...tabs.filter(t => !first.includes(t))]) {
    const button = entry.locator(`[data-insp-tab-btn="${tab}"]`).filter({ visible: true }).first();
    if (await button.getAttribute("aria-selected") !== "true") { await button.click(); await still(); }
    for (let i = 0; i < 8 && !await inSight.count(); i++) {
      const fold = rows.locator("xpath=ancestor::details[not(@open)]/summary").filter({ visible: true }).first();
      if (!await fold.count()) break;
      await fold.click(); await still();
    }
    if (await inSight.count()) return;
    const there = await entry.locator("[data-insp-control]").filter({ visible: true }).evaluateAll((es: any[]) => es.map(e => e.getAttribute("data-insp-control").replace(/^[^/]*\//, "")));
    looked.push(tab + (await rows.count() ? " (row there but hidden)" : " (no such row)") + " shows " + (there.slice(0, 14).join(", ") || "nothing"));
  }
  // The panel takes an older row out of sight where a newer one of the same name stands: a person finds it by that name, in
  // whatever tab and fold it is. Folds are opened by a click, one at a time, and shut again when the row isn't in them.
  const name = await rows.count() ? await captionOf(rows.first()) : "";
  if (name) for (const tab of [...first.filter(t => tabs.includes(t)), ...["Style", "Animation"].filter(t => !first.includes(t) && tabs.includes(t))]) {
    const button = entry.locator(`[data-insp-tab-btn="${tab}"]`).filter({ visible: true }).first();
    if (await button.getAttribute("aria-selected") !== "true") { await button.click(); await still(); }
    const folds = entry.locator("details>summary").filter({ visible: true });
    let fold = "";
    for (let i = -1; i < await folds.count(); i++) {
      const at = folds.nth(Math.max(i, 0)), shut = i >= 0 && await at.evaluate((e: any) => !e.parentElement.open);
      if (shut) { fold = (await at.innerText()).trim(); await at.click(); await still(); }
      const key = await newerRow(entry, name);
      if (key) return { key, name, where: tab + (fold ? " > " + fold : "") };
      if (shut) { await at.click(); await still(); }
    }
  }
  throw Error("NOT OFFERED " + control + (name ? " (" + name + ")" : "") + ". Looked at: " + (looked.join("; ") || "no tab stands"));
}
/** Where a person finds a setting whose older row is out of sight. */
export interface Seat { key: string; name: string; where: string }
const captionOf = (row: Locator): Promise<string> => row.evaluate((e: any) => (e.querySelector(".form-label")?.textContent ?? "").replace(/\s+/g, " ").trim());
const newerRow = (entry: Locator, name: string): Promise<string> => entry.locator("[data-look-key]").filter({ visible: true }).evaluateAll((es: any[], name) =>
  es.find(e => (e.querySelector("[data-part-caption]")?.textContent ?? "").replace(/\s+/g, " ").trim() === name)?.getAttribute("data-look-key") ?? "", name);

/** Play on the section's own page, in a tab of its own: what is stored now, played. */
export async function inPlay<T>(s: Stage, one: { edit: string; funnel: string }, width: number, before: (page: any) => Promise<unknown>, look: (frame: any) => Promise<T>) {
  const p = await editor(s, width);
  try {
    p.setDefaultTimeout(PATIENCE);
    await before(p);
    const url = new URL(one.edit, "https://one.test");
    const { frame, stop } = await play(p, url.pathname.split("/sections/")[1]!.split("/")[0]!, url.searchParams.get("quote_id")!, one.funnel, width);
    try { return await look(frame); } finally { stop(); }
  } finally { await p.context().close(); }
}

/** Planted faults, dyn-t387-2-plants.test.ts only: each runs inside the test's own world, just before the thing it falsifies is read. */
export interface Plant {
  panel?: (row: Locator) => Promise<unknown>; canvas?: (frame: any) => Promise<unknown>; visitor?: (page: any) => Promise<unknown>;
  /** the record right after the Save, right before the reload, and after the way back */
  saved?: () => Promise<unknown>; reloading?: () => Promise<unknown>;
}
export type Choice = string | number | boolean | null;
export interface Drawn { saw: string; /** why it is wrong or could not be measured */ no?: string }
export interface Stand {
  control(): Locator;
  /** the panel's own name(s) of what stands; left out: read by `shown` */
  names?(): Promise<string[]>;
  /** left out: pressed by `press` */
  press?(name: string): Promise<unknown>;
  settle(): Promise<unknown>;
  /** before a press, when the last measuring opened, scratched or closed the part on the canvas */
  fresh?(): Promise<unknown>;
  body(): Promise<Obj>;
  saveButton(): Locator;
  save(): Promise<unknown>;
  /** the editor loaded again, with the setting in sight */
  reload(): Promise<unknown>;
  /** stored without the panel, as an older editor left it */
  put(body: Obj): Promise<unknown>;
  /** the editor's own Undo and Redo, where the case asks for them */
  act?(op: "undo" | "redo"): Promise<unknown>;
  canvas(name: string, value: Choice): Promise<Drawn>;
  visitor(name: string, value: Choice): Promise<Drawn>;
}
export interface Check {
  id: string; control: string; width: number; choices: Record<string, Choice>;
  /** where the setting may be stored, whole paths in the body; the first is the older form */
  owners: string[];
  /** a companion that goes with it by design (a pixel number beside "custom") */
  along?: RegExp;
  /** the stored value of a choice, when it is not the choice's value; undefined: any one value */
  stores?: (value: Choice) => unknown;
  /** what the choice must draw; "" is right, else the words after "expected" */
  wrong: (name: string, value: Choice, saw: string, before: string, side: "canvas" | "visitor") => string;
  alike?: (canvas: string, visitor: string) => boolean;
  /** choices that must not draw the same as each other */
  differ?: boolean;
  older?: { name: string; body: (clean: Obj) => Obj };
  /** a movement: the canvas is asked for the finished picture only and is not compared with the visitor's page */
  moves?: boolean;
  /** the panel has to name one of the choices before the first press */
  named?: boolean;
  /** choices that must stand in the record even when they draw what stood before */
  explicit?: string[];
  /** the panel's name before the first press, when nothing is marked there */
  before?: string;
}
const equal = isDeepStrictEqual, N = JSON.stringify, brief = (e: unknown) => String(e instanceof Error ? e.message : e).replace(/\s+/g, " ").replace(/Call log:.*?((?:- )?[^-]*(?:intercept|not visible|not stable|not enabled)[^-]*).*/, "$1").slice(0, 200);
export const read = (o: any, path: string) => path.split(".").reduce((a, k) => a?.[k], o);
export function put(o: Obj, path: string, value: unknown) {
  const keys = path.split("."), last = keys.pop()!;
  if (value === null || value === undefined) { const at = read(o, keys.join(".")); if (at) delete at[last]; return o; }
  keys.reduce((a, k) => a[k] ??= {}, o)[last] = value; return o;
}

/** The names the panel gives to what stands: a visible switch, pressed button, list or number. Several pressed: joined with +. */
export const shown = (c: Locator) => c.evaluate((root: any) => {
  const seen = (e: any) => e.getClientRects().length && e.checkVisibility({ checkVisibilityCSS: true });
  const all = (s: string) => [...root.querySelectorAll(s)].filter(seen), out: string[] = [];
  const box = root.querySelector("input[type=checkbox]");
  if (box && (seen(box) || !all("select,[data-insp-option],[data-look-chip]").length)) return [box.checked ? "On" : "Off"];
  const said = (b: any) => [b.getAttribute("data-insp-option"), b.getAttribute("data-look-chip"), b.getAttribute("data-r6p09-option"), b.getAttribute("aria-label"),
    (b.matches("input") ? b.closest("label") ?? b : b).innerText?.trim()].filter(Boolean);
  const on = all("[aria-pressed=true],[aria-checked=true],[aria-selected=true],input[type=radio]:checked,button.active,button.is-active,button.btn-primary")
    .filter(b => !b.matches("[data-look-desktop],[data-look-reset]"));
  if (on.length === 1) out.push(...said(on[0]));
  if (on.length > 1) out.push(on.map(b => said(b)[0]).join("+"));
  if (!on.length) for (const s of all("select").slice(0, 1)) out.push(s.value, s.selectedOptions[0]?.textContent.trim() ?? "", s.value.replace(/^own_/, "#"));
  if (!on.length && !out.length) for (const i of all("input:not([type=radio]):not([type=hidden])").slice(0, 1)) out.push(i.value);
  return out;
}) as Promise<string[]>;

export async function press(c: Locator, name: string) {
  const visible = { visible: true }, quoted = N(name);
  if (/^(own_|#)/.test(name)) {
    const hex = c.locator("[data-insp-hex]").first();
    if (!await hex.isVisible()) await c.locator("[data-insp-own] > :is(button,summary)").first().click();
    await hex.fill("#" + name.replace(/^(own_|#)/, "")); await hex.press("Tab"); return;
  }
  const box = c.locator("input[type=checkbox]").first();
  // Only On and Off are said to a switch: a row of several fields may hold a hidden one besides its list.
  if (["On", "Off"].includes(name) && await box.count()) { if (await box.isChecked() !== (name === "On")) await box.click(); return; }
  const button = name === "" ? null : c.locator(["data-insp-option", "data-look-chip", "data-r6p09-option"].map(a => `[${a}=${quoted}]`).join(","))
    .or(c.getByRole("button", { name, exact: true })).filter(visible).first();
  if (button && await button.count()) {
    if (await button.isDisabled()) throw Error("the panel holds " + quoted + " back (greyed)");
    await button.click(); return;
  }
  const list = c.locator("select").filter(visible).first();
  if (await list.count()) {
    const at = await list.evaluate((e: any, n: string) => [...e.options].findIndex(o => !o.disabled && (o.value === n || o.textContent.trim() === n)), name);
    if (at >= 0) { await list.selectOption({ index: at }); return; }
  }
  const field = c.locator("input:not([type=radio]):not([type=hidden])").filter(visible).first();
  if (await field.count() && (name === "" || Number.isFinite(Number(name)))) { await field.fill(name); await field.press("Tab"); return; }
  throw Error("the panel does not offer " + quoted + "; it offers " + N((await c.innerText()).replace(/\s+/g, " ").slice(0, 160)));
}

/** The Reset of this row, and whether the panel's rule owes one while something is set. */
export async function resetOf(c: Locator) {
  const button = c.locator("[data-look-reset],[data-insp-reset],[data-frame-reset],button[aria-label^='Reset'],button[title^='Reset']")
    .or(c.getByRole("button", { name: /^(Reset\b|↺)/ })).filter({ visible: true }).first();
  const due = await c.evaluate((e: any) => !!(e.closest("[data-look-key]") || e.querySelector("[data-look-key]")) ||
    /^part-(card|group|columns|grid)\/style\//.test(e.getAttribute("data-insp-control") ?? ""));
  return { button: await button.count() ? button : null, due };
}

/** Every changed leaf of the section. Emptied groups count as nothing. */
export function delta(a: any, b: any, path = "", out: Record<string, unknown> = {}) {
  if (equal(a, b)) return out;
  const group = (x: any) => x !== null && typeof x === "object";
  if ((group(a) || a === undefined) && (group(b) || b === undefined)) {
    const keys = new Set([...Object.keys(a ?? {}), ...Object.keys(b ?? {})]);
    if (!keys.size && b !== undefined) out[path] = b;
    for (const k of keys) delta(a?.[k], b?.[k], path ? path + "." + k : k, out);
  } else out[path] = b;
  return out;
}
export function storedOnce(c: Pick<Check, "owners" | "along" | "stores">, clean: Obj, now: Obj, name: string, value: Choice, stood: boolean) {
  const changed = Object.entries(delta(clean, now)).filter(([k, v]) => !(v && typeof v === "object" && !Object.keys(v).length && !c.owners.includes(k)));
  const old = changed.filter(([k]) => c.owners.some(o => k === o || k.startsWith(o + "."))), look = changed.filter(([k]) => /\.look\.[^.]+\./.test(k) && !old.some(([o]) => o === k));
  const others = changed.filter(e => !old.includes(e) && !look.includes(e) && !c.along?.test(e[0]));
  const wrong: string[] = [], tail = (k: string) => k.replace("content_json.components.1.", "");
  if (others.length) wrong.push("nothing else changed, but " + others.slice(0, 3).map(([k, v]) => tail(k) + "=" + N(v)?.slice(0, 60)).join(", ") + " did");
  const places = new Set(old.map(([k]) => c.owners.find(o => k === o || k.startsWith(o + "."))));
  if (places.size + (look.length ? 1 : 0) > 1) wrong.push("stored once, not at " + [...old, ...look].map(([k]) => tail(k)).join(" and "));
  if (!changed.length && value !== null && !stood) wrong.push(N(name) + " stored");
  if (!look.length && old.length) {
    const want = c.stores ? c.stores(value) : value, place = [...places][0]!, saw = read(now, place) ?? null;
    if (want !== undefined && !equal(saw, want) && !(stood && saw === null)) wrong.push(tail(place) + "=" + N(want));
  }
  return { saw: changed.map(([k, v]) => tail(k) + "=" + N(v)?.slice(0, 60)).join(" ") || "nothing", wrong };
}

/** SETTING_TIMES=1 prints where the time of a setting goes. */
function timed(s: Stand) {
  const spent: Record<string, number[]> = {};
  const it = Object.fromEntries(Object.entries(s).map(([k, f]) => [k, k === "control" || k === "saveButton" ? f : async (...a: unknown[]) => {
    const t = Date.now(); try { return await (f as any)(...a); } finally { (spent[k] ??= []).push(Date.now() - t); } }])) as unknown as Stand;
  return { it, tell: (id: string) => process.stdout.write(id + " ms " + N(Object.fromEntries(Object.entries(spent).map(([k, v]) => [k, v.length + "x" + Math.round(v.reduce((a, b) => a + b) / v.length)]))) + "\n") };
}
export async function checkStand(c: Check, stand: Stand): Promise<string[]> {
  if (!process.env.SETTING_TIMES) return walk(c, stand);
  const { it, tell } = timed(stand);
  try { return await walk(c, it); } finally { tell(c.id + " " + c.control + " " + c.width); }
}
async function walk(c: Check, s: Stand): Promise<string[]> {
  const red: string[] = [], alike = c.alike ?? ((a, b) => a === b);
  let clean: Obj = {}, before = { names: [] as string[], canvas: "", visitor: "" };
  const line = { step: "", panel: "?", stored: "?", canvas: "?", visitor: "?", wrong: [] as string[] };
  const begin = (step: string) => Object.assign(line, { step, panel: "?", stored: "?", canvas: "?", visitor: "?", wrong: [] });
  const end = () => { if (line.wrong.length) red.push(`${c.control} ${line.step} | panel ${line.panel} | stored ${line.stored} | canvas ${line.canvas} | visitor ${line.visitor} | expected ${[...new Set(line.wrong)].join("; ")}`.replace(/\s+/g, " ")); };
  const names = async () => { const all = await (s.names?.() ?? shown(s.control())); line.panel = N(all[0] ?? ""); return all; };
  const says = (all: string[], name: string) => all.includes(name) || !all.length && name === "" ||
    name !== "" && all.some(a => a !== "" && Number(a) === Number(name));
  const draw = async (side: "canvas" | "visitor", name: string, value: Choice) => {
    const d = await s[side](name, value).catch(e => ({ saw: "?", no: brief(e) } as Drawn));
    line[side] = d.saw + (d.no ? " (" + d.no + ")" : ""); return d;
  };
  const judge = (side: "canvas" | "visitor", d: Drawn, name: string, value: Choice, when = "") => {
    const w = d.no ?? c.wrong(name, value, d.saw, before[side], side);
    if (w) line.wrong.push(`${side}${when} ${w}`);
  };
  const both = async (name: string, value: Choice) => {
    const [a, b] = await Promise.all([draw("canvas", name, value), draw("visitor", name, value)]);
    if (!c.moves && !a.no && !b.no && !alike(a.saw, b.saw)) line.wrong.push("canvas and visitor the same");
    return [a, b] as const;
  };
  const save = async () => { if (await s.saveButton().isEnabled()) await s.save(); return s.body(); };
  const drawn = new Map<string, { canvas: string; visitor: string }>();

  begin("before the first press");
  clean = await s.body();
  try {
    before.names = await names();
    const stands = Object.keys(c.choices).find(n => says(before.names, n)) ?? null;
    if (stands !== null) c.before ??= stands;
    else if (c.named) line.wrong.push("panel one of " + N(Object.keys(c.choices)));
    const [a, b] = await both(stands ?? "", stands === null ? null : c.choices[stands]!);
    before = { ...before, canvas: a.saw, visitor: b.saw };
    for (const [side, d] of [["canvas", a], ["visitor", b]] as const)
      if (stands !== null) judge(side, d, stands, c.choices[stands]!); else if (d.no) line.wrong.push(side + " measured: " + d.no);
  } catch (e) { line.wrong.push(brief(e)); end(); return red; }
  end();

  // A real change first, then what stood before, and an explicit choice last so that Reset has something to take away.
  const all = Object.keys(c.choices), changes = all.filter(n => n !== c.before), order = [...changes];
  if (c.before !== undefined && all.includes(c.before)) order.splice(1, 0, c.before);
  if (order.length > 1 && (order.at(-1) === c.before || c.choices[order.at(-1)!] === null)) order.push(changes.find(n => c.choices[n] !== null) ?? changes[0]!);
  for (const name of order) {
    const value = c.choices[name]!, stood = name === c.before;
    begin("pressed " + N(name));
    try {
      const held = await s.body();
      await s.fresh?.();
      await (s.press?.(name) ?? press(s.control(), name));
      await s.settle();
      if (!says(await names(), name)) line.wrong.push("panel " + N(name) + " at the press");
      let first = await draw("canvas", name, value);
      // The preview may still be on its way: looked at again until it stands.
      for (const until = Date.now() + PATIENCE / 3; Date.now() < until && (first.no || c.wrong(name, value, first.saw, before.canvas, "canvas"));) {
        await new Promise(r => setTimeout(r, 250)); first = await draw("canvas", name, value);
      }
      judge("canvas", first, name, value, " before Save");
      if (!equal(held, await s.body())) line.wrong.push("nothing stored before Save");
      if (s.act && drawn.size === 0) for (const op of ["undo", "redo"] as const) {
        await s.act(op); await s.settle();
        const now = await names(), seen = await draw("canvas", name, value), want = op === "undo" ? before.canvas : first.saw;
        if (op === "undo" ? !equal(now, before.names) : !says(now, name)) line.wrong.push("panel after " + op + " " + N(op === "undo" ? before.names[0] ?? "" : name));
        if (!alike(seen.saw, want)) line.wrong.push("canvas after " + op + " " + want + ", saw " + seen.saw);
      }
      const body = await save(), store = storedOnce(c, clean, body, name, value, stood);
      line.stored = store.saw; line.wrong.push(...store.wrong);
      if (c.explicit?.includes(name) && store.saw === "nothing") line.wrong.push(N(name) + " stored");
      await s.reload();
      if (!says(await names(), name)) line.wrong.push("panel " + N(name) + " after Save and reload");
      const [a, b] = await both(name, value);
      judge("canvas", a, name, value); judge("visitor", b, name, value);
      if (!first.no && !a.no && !alike(first.saw, a.saw)) line.wrong.push("canvas as before Save: " + first.saw);
      if (c.differ && !a.no && !b.no) for (const [other, d] of drawn) if (other !== name && !equal(c.choices[other], value))
        for (const side of ["canvas", "visitor"] as const) if (d[side] === (side === "canvas" ? a : b).saw) line.wrong.push(side + " different from " + N(other));
      drawn.set(name, { canvas: a.saw, visitor: b.saw });
    } catch (e) { line.wrong.push(brief(e)); end(); line.wrong = []; await s.reload().catch(() => {}); }
    end();
  }

  begin("Reset");
  try {
    line.stored = Object.keys(delta(clean, await s.body())).join(" ") || "nothing";
    await s.fresh?.();
    const reset = await resetOf(s.control());
    let target = c.before ?? "";
    if (!reset.button && reset.due && line.stored !== "nothing") line.wrong.push("Reset offered while something is set");
    if (reset.button) await reset.button.evaluate((e: any) => e.click());
    else {
      const back = c.before ?? [...drawn].find(([, d]) => alike(d.canvas, before.canvas) && alike(d.visitor, before.visitor))?.[0];
      // Else the panel's own word from before the first press: an emptied number, or an option this case does not list.
      const word = back ?? before.names[0] ?? "";
      line.step = "back by " + N(word); target = word;
      await (s.press?.(word) ?? press(s.control(), word)).catch(e => { throw Error(`a way back: the panel gives no Reset and ${brief(e)} (before: panel ${N(before.names[0] ?? "")}, canvas ${before.canvas}, visitor ${before.visitor})`); });
    }
    await s.settle();
    const body = await save();
    const left = Object.entries(delta(clean, body)).filter(([k, v]) => reset.button ? !(v && typeof v === "object") : !c.owners.some(o => k.startsWith(o)) && !/\.look\./.test(k) && !c.along?.test(k) && !(v && typeof v === "object"));
    line.stored = Object.keys(delta(clean, body)).join(" ") || "nothing";
    if (left.length) line.wrong.push("stored as before the first press");
    await s.reload();
    const now = await names();
    if (reset.button && c.before !== undefined ? !says(now, c.before) : reset.button && !equal(now, before.names)) line.wrong.push("panel " + N(before.names[0] ?? ""));
    if (!reset.button && !says(now, target)) line.wrong.push("panel " + N(target));
    const [a, b] = await both(c.before ?? "", c.before === undefined ? null : c.choices[c.before] ?? null);
    for (const [side, d] of [["canvas", a], ["visitor", b]] as const) if (d.no && !reset.button || !alike(d.saw, before[side])) line.wrong.push(side + " " + before[side]);
  } catch (e) { line.wrong.push(brief(e)); }
  end();

  const name = c.older?.name ?? changes.find(n => c.choices[n] !== null && c.choices[n] !== false && c.choices[n] !== "none") ?? changes[0]!, value = c.choices[name]!;
  begin("older form " + c.owners[0]!.replace("content_json.components.1.", "") + "=" + N(value));
  try {
    const old = c.older?.body(structuredClone(clean)) ?? put(structuredClone(clean), c.owners[0]!, c.stores?.(value) ?? value);
    await s.put(old); const held = await s.body();
    await s.reload();
    if (!says(await names(), name)) line.wrong.push("panel " + N(name));
    const [a, b] = await both(name, value);
    judge("canvas", a, name, value); judge("visitor", b, name, value);
    const fresh = drawn.get(name);
    if (fresh && !a.no && !b.no && (!alike(fresh.canvas, a.saw) || !alike(fresh.visitor, b.saw))) line.wrong.push(`drawn as when pressed: ${fresh.canvas} / ${fresh.visitor}`);
    if (!equal(held, await s.body())) line.wrong.push("opening rewrites nothing");
    line.stored = Object.entries(delta(clean, held)).map(([k, v]) => k.replace("content_json.components.1.", "") + "=" + N(v)).join(" ").slice(0, 200);
  } catch (e) { line.wrong.push(brief(e)); }
  end();
  // Written past the open editor: whoever presses next loads the editor anew first.
  await s.put(clean).catch(e => { red.push(c.control + " put back: " + brief(e)); });
  return red;
}

/** Let the canvas draw the present draft: its preview is asked for a moment after a press, so flush it and wait for the answer. */
const open = new WeakMap<object, Set<unknown>>();
export function canvasDone(p: any) {
  if (!open.has(p)) {
    const busy = new Set<unknown>(); open.set(p, busy);
    p.on("request", (r: any) => { if (["fetch", "xhr"].includes(r.resourceType())) busy.add(r); });
    // A request cut by a reload never ends: the new page starts from nothing.
    p.on("framenavigated", (f: any) => { if (f === p.mainFrame()) { busy.clear(); p.busy?.clear(); } });
    for (const end of ["requestfinished", "requestfailed"]) p.on(end, (r: any) => busy.delete(r));
  }
  const busy = open.get(p)!;
  return async () => {
    // Drawn = nothing on its way and the canvas's own document the same three times running (it is replaced after the answer).
    let last = "", calm = 0;
    for (const until = Date.now() + PATIENCE; calm < 3 && Date.now() < until;) {
      const now = await p.evaluate(() => {
        const w = globalThis as any; w.__LG_INSPECTOR__?.studio?.flushCanvas?.();
        const d = w.document.querySelector("#lg-studio-canvas-frame")?.contentDocument;
        return d?.readyState === "complete" && d.body ? d.body.innerHTML + d.querySelectorAll("style").length : "";
      }).catch(() => "");
      calm = now && now === last && !busy.size ? calm + 1 : 0; last = now;
      if (calm < 3) await p.waitForTimeout(150);
    }
    await settle(p);
  };
}

/** The stand of a session built on Row (dyn-t309-table): one editor, one section, its own two ways of measuring. */
export function rowStand(s: { p: any; control: Locator; saveButton: Locator; f: { read(): Promise<Obj> }; save(reopen: boolean): Promise<unknown>; reload(): Promise<unknown>; seed(b: Obj): Promise<unknown> },
  settle: () => Promise<unknown>, canvas: Stand["canvas"], visitor: Stand["visitor"], more: Partial<Stand> = {}): Stand {
  const canvasStands = canvasDone(s.p);
  return { control: () => s.control.first(), settle: async () => { await settle(); await canvasStands(); }, body: () => s.f.read(), saveButton: () => s.saveButton, save: () => s.save(false),
    reload: () => s.reload(), put: b => s.seed(b), canvas: async (name, value) => { await canvasStands(); return canvas(name, value); }, visitor, ...more };
}
/** A measurer that answers in one string and marks a failure with "!". */
export const said = (saw: string): Drawn => saw.startsWith("!") ? { saw, no: saw.slice(1) } : { saw };
