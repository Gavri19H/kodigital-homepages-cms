import { isDeepStrictEqual } from "node:util";
import { it } from "vitest";
import type { Locator } from "playwright";
import { editor } from "./t41-stage";
import { phone, world, type Obj, type Tab } from "./dyn-t226-page";
import { byName, check, line, notWhole, openTab, otherWindow, settle, toTop, writes } from "./dyn-t247-pieces";
import { carrier, setup } from "./dyn-t309-table";
import { node, pick, picked, setting } from "./dyn-t333";
import { confirmAll, drawn, TimedRow, visitPage } from "./dyn-t336-waits";
import { openParents, studioControl } from "./part-style";

type Width = 390 | 1280;
type Reading = string | number | boolean;
export type Value = {
  pick: string | number;
  stored: unknown;
  see: Reading;
  panel?: Reading;
  visitor?: Reading;
};
type Measure = { selector?: string; read: string | ((element: Locator) => Promise<Reading>) };
export type SettingCase = {
  part: string; setting: string; tab: string; fold?: string;
  kind: "bar" | "list" | "number" | "colour" | "edge" | "text";
  path: string; values: readonly Value[]; width: Width | readonly Width[];
  canvas: Measure; visitor?: Measure;
  prepare?: (component: Obj) => void;
  reset?: Value & { action: "empty" | "absent" | "button" | "pick" };
  legacy?: Value;
  longest?: Value & { enable: (component: Obj) => void };
  handle?: string;
  otherWindow?: boolean;
};
type Way = "refused" | "offline" | "lost" | "late" | "other" | "twice";
type Run = "values" | "reset" | "legacy" | "longest" | Way;
type Phase = "pick" | "saved" | "reload" | "legacy";
export type View = { page: Tab; canvas: Locator; visitor: Locator; db: TimedRow["w"]["s"]["db"]; id: string };
export type Fault = {
  name: string; run: Run; at: Phase | "lost"; catches: string;
  plant: (view: View) => Promise<void>;
};
type Sample = { panel: Reading; canvas: Reading; stored: unknown; visitor: Reading };
const same = (where: string, actual: unknown, expected: unknown) =>
  check(isDeepStrictEqual(actual, expected), where + " expected " + JSON.stringify(expected), actual);
const ready = "[data-outline-current-section]";
const clickTimeout = 15_000;
const control = (c: SettingCase) =>
  [carrier(c.part), c.tab.toLowerCase(), c.fold, c.setting].filter(Boolean).join("/");
const pathAt = (component: Obj, path: string) => path.split(".").reduce((o, key) => o?.[key], component as any);

class Panel extends TimedRow {
  get spec() { return (this.setting as typeof this.setting & { spec: SettingCase }).spec; }
  override get controlId() { return control(this.spec); }
  override get control() {
    return this.entryBox.locator(`[data-insp-control="${this.controlId}"]`).filter({ visible: true });
  }
  override async open() {
    const { p } = this;
    if (this.spec.tab === "Style") await super.open();
    else await this.openTabControl();
    const mode = this.size === 390 ? "mobile" : "desktop";
    const canvas = p.locator(phone);
    if (await canvas.getAttribute("data-canvas-frame-viewport") !== mode)
      await p.locator(`[data-canvas-switch="${mode}"]`).first().evaluate((e: any) => e.click());
    await p.waitForFunction(({ phone, mode }) => {
      const frame = (globalThis as any).document.querySelector(phone);
      return frame?.contentWindow && (frame.contentWindow.innerWidth >= 900) === (mode === "desktop");
    }, { phone, mode });
    await drawn(p);
  }
  private async openTabControl() {
    const { p, f, entryBox } = this;
    await p.locator(ready).first().waitFor({ state: "attached" });
    await settle(p);
    if (!await entryBox.isVisible()) {
      const target = p.locator(`[data-outline-view="part-${this.entry}"],[data-outline-qid="${f.q}"] [data-outline-row]`).first();
      await target.evaluate((el: any) => el.click());
      await entryBox.waitFor();
    }
    const tabs = `[data-insp-entry="part-${this.part}"] [data-insp-tab-btn]`;
    await openTab(p, tabs, this.spec.tab);
    const field = entryBox.locator(`[data-insp-control="${this.controlId}"]`).first();
    await field.waitFor({ state: "attached" });
    await openParents(field);
    await this.control.waitFor();
    await settle(p);
  }
}

async function drag(r: Panel, px: number) {
  const { p, f, control } = r;
  const custom = control.getByRole("button", { name: /Custom.*drag/i });
  if (await custom.getAttribute("aria-pressed") !== "true") await custom.click();
  await drawn(p);
  const frame = p.frameLocator(phone);
  const edge = frame.locator(r.spec.handle ?? `[data-m04-height-handle="${f.q}"]`).first();
  await edge.scrollIntoViewIfNeeded();
  const rect = await edge.boundingBox();
  check(rect, "height handle", rect);
  const scale = await p.locator(phone).evaluate((e: any) => e.getBoundingClientRect().width / e.offsetWidth);
  const box = target(r, r.spec.canvas);
  const height = await box.evaluate((e: any) => e.getBoundingClientRect().height);
  const x = rect.x + rect.width / 2, y = rect.y + rect.height / 2;
  const sign = await edge.getAttribute("aria-label").then(label => label?.includes("top") ? -1 : 1);
  await p.mouse.move(x, y);
  await p.mouse.down();
  try { await p.mouse.move(x, y + sign * (px - height) * scale, { steps: 8 }); }
  finally { await p.mouse.up(); }
}

async function change(r: Panel, value: Value, action?: NonNullable<SettingCase["reset"]>["action"]) {
  const { control, p } = r, kind = r.spec.kind, word = String(value.pick);
  if (action === "button") await (await byName(control, word)).click();
  else if (action === "absent") {
    const list = control.locator("select").first();
    await list.selectOption(await list.locator("option[data-insp-absent]").evaluate((o: any) => o.value));
  } else if (kind === "edge" && action !== "pick") await drag(r, Number(value.pick));
  else if (kind === "bar" || kind === "edge") await studioControl(control).pick(word);
  else if (kind === "list") await studioControl(control.locator("select").first()).select(word);
  else if (kind === "colour") await pick(r, word);
  else {
    const box = control.locator("input:visible,textarea:visible").first();
    await box.fill(action === "empty" ? "" : word);
    await box.press("Tab");
  }
  await drawn(p);
}

async function panel(r: Panel): Promise<Reading> {
  const kind = r.spec.kind, c = r.control;
  if (kind === "colour") return picked(r);
  if (kind === "list") return c.locator("select").first().inputValue();
  if (kind === "bar" || kind === "edge") {
    const selected = await studioControl(c).selected();
    if (kind === "edge") {
      const note = await c.locator("[data-m04-height-note]").textContent() ?? "";
      if (note.startsWith("Kept:")) return note;
      if (selected[0]?.startsWith("Custom")) return parseInt(note, 10);
    }
    same("panel choice count", selected.length, 1);
    return selected[0]!;
  }
  return c.locator("input:visible,textarea:visible").first().inputValue();
}

function target(r: Panel, how: Measure, visitor?: Tab) {
  const q = r.f.q;
  const css = how.selector ?? `[data-question-id="${q}"],[data-lg-dyn-id="${q}"]`;
  return (visitor ?? r.p.frameLocator(phone)).locator(css.replaceAll("$id", q)).filter({ visible: true }).first();
}
async function measure(el: Locator, how: Measure, whole: boolean, where: string) {
  await el.waitFor();
  await el.evaluate(async (e: any) => {
    const d = e.ownerDocument;
    await d.fonts.ready;
    for (const a of d.getAnimations()) if (a.playState === "running" && Number.isFinite(a.effect.getComputedTiming().endTime)) a.finish();
  });
  await settle(el.page());
  if (whole) {
    await toTop(el);
    await el.scrollIntoViewIfNeeded();
    same(where + " clipping", await notWhole(el), "");
    const overflow = await el.evaluate((e: any) => e.scrollHeight - e.clientHeight);
    check(overflow <= 1, where + " vertical clipping", overflow);
  }
  if (typeof how.read === "function") return how.read(el);
  if (how.read === "text") return (await el.textContent())!.trim();
  const css = await el.evaluate((e: any, key) => e.ownerDocument.defaultView.getComputedStyle(e).getPropertyValue(key), how.read);
  check(css, where + " CSS " + how.read, css);
  return css as string;
}

async function view(r: Panel): Promise<View> {
  const { p, f, w, size } = r, c = r.spec;
  await drawn(p);
  let v = r.visitors.get(size);
  if (!v) {
    v = await visitPage(w.s, f.slug, size);
    r.visitors.set(size, v);
  } else {
    await v.reload();
    await v.locator('#lg-funnel-root[data-lg-ready="1"]').waitFor({ state: "attached" });
  }
  return { page: p, db: w.s.db, id: f.id, canvas: target(r, c.canvas), visitor: target(r, c.visitor ?? c.canvas, v) };
}

async function sample(r: Panel, phase: Phase, want?: Value, fault?: Fault, whole = false): Promise<Sample> {
  const c = r.spec, v = await view(r);
  if (fault?.at === phase) await fault.plant(v);
  const result = {
    panel: await panel(r),
    canvas: await measure(v.canvas, c.canvas, whole, phase + " canvas"),
    stored: pathAt(node(await r.f.read()), c.path),
    visitor: await measure(v.visitor, c.visitor ?? c.canvas, whole, phase + " visitor"),
  };
  if (want) {
    same(phase + " panel", result.panel, want.panel ?? (c.kind === "number" ? String(want.pick) : want.pick));
    same(phase + " canvas", result.canvas, want.see);
    same(phase + " stored", result.stored, want.stored);
    same(phase + " visitor", result.visitor, want.visitor ?? want.see);
  }
  return result;
}

const messages = {
  refused: "Not saved. Try again.", offline: "Save not confirmed. Try again.",
  lost: "Save not confirmed. Try again.", other: "Changed in another window. Copy your change, reload, then save again.",
};
const sent = (r: Panel) => writes(r.p).filter(x => r.mine(x.method, x.path.split("?")[0]!));
// Arm before clicking so a fast navigation during confirmation is observed too.
function watchSave(p: Tab, started: () => boolean) {
  let onLoad!: () => void;
  const loaded = new Promise<void>(resolve => {
    onLoad = () => { if (started()) resolve(); };
  });
  p.on("load", onLoad);
  return {
    wait: () => Promise.race([loaded, line(p, "Saved.").first().waitFor()]),
    stop: () => p.off("load", onLoad),
  };
}

async function send(r: Panel, way: Way | "right", value: Value, fault?: Fault) {
  const { p, replies } = r;
  const start = sent(r).length, at = replies.asked.length;
  if (way === "offline") {
    await p.route(url => r.mine("PATCH", url.pathname), route =>
      route.request().method() === "PATCH" ? route.abort("internetdisconnected") : route.fallback(), { times: 1 });
  }
  if (way === "refused" || way === "lost") replies.way = way;
  if (way === "late" || way === "twice") replies.way = "late";
  const success = way === "right" || way === "late" || way === "twice";
  const requests: string[] = [];
  const listen = (req: import("playwright").Request) => {
    if (r.mine(req.method(), new URL(req.url()).pathname)) requests.push(req.postData() ?? "");
  };
  p.on("request", listen);
  const started = () => requests.length > 0;
  const outcome = watchSave(p, started);
  try {
    if (way === "twice") await r.saveButton.dblclick({ timeout: clickTimeout });
    else await r.saveButton.click({ timeout: clickTimeout });
    await confirmAll(p.getByRole("button", { name: "Save for all", exact: true, includeHidden: true }), async () => started());
    if (way === "twice" || way === "late") {
      await p.waitForFunction(() => (globalThis as any).document.querySelector("#lg-section-save")?.disabled);
      for (const end = Date.now() + 6000; !replies.asked[at]?.status && Date.now() < end;) await settle(p);
      same(way + " held answer", replies.asked[at]?.status, 200);
      // The PATCH has committed but its body is still held. drawn() would
      // wait for that very response. Inspect the DB and the saving UI here.
      same(way + " stored before reply", pathAt(node(await r.f.read()), r.spec.path), value.stored);
      same(way + " waiting", await r.saveButton.isDisabled(), true);
      same(way + " pending sends", requests.length, 1);
      replies.release();
    }
    if (success) {
      await outcome.wait();
      await r.open();
    } else {
      await line(p, messages[way]).first().waitFor();
      if (way === "lost" && fault?.at === "lost") await fault.plant(await view(r));
      await drawn(p);
    }
    same(way + " sends", requests.length, 1);
    const actual = sent(r).slice(start);
    if (way === "other") {
      check(replies.asked[at]?.match, "another window revision", replies.asked[at]?.match);
      check(actual.length === 1 && [409, 412].includes(actual[0]!.status), "conflict", actual.map(x => x.status));
    } else same(way + " responses", actual.map(x => x.status), way === "offline" ? [] :
      [way === "refused" ? 422 : 200]);
    return { requests, actual };
  } finally { outcome.stop(); replies.release(); p.off("request", listen); }
}

async function exercise(r: Panel, run: Run, fault?: Fault) {
  const c = r.spec;
  await r.start(false);
  r.p.setDefaultTimeout(clickTimeout);
  if (run === "legacy") {
    const old = node(r.body), keys = c.path.split("."), last = keys.pop()!;
    keys.reduce((o, k) => o[k] ??= {}, old)[last] = c.legacy!.stored;
    r.w.s.db.prepare("UPDATE leadgen_sections SET content_json = ? WHERE public_id = ?")
      .run(JSON.stringify(r.body.content_json), r.f.id);
    await r.p.reload();
  }
  await r.open();
  const before = await sample(r, "legacy", run === "legacy" ? c.legacy : undefined);
  const first = c.values[0]!, second = c.values[1];
  if (run === "other") {
    check(second, "a distinct other window value", c.values);
    await otherWindow(r.w.s, r.f.edit, r.size, ready, r.mine, async p => {
      p.setDefaultTimeout(clickTimeout);
      const other = new Panel(r.w, r.part, r.setting, r.f, p);
      other.body = r.body;
      await other.open();
      await change(other, second);
    }, async p => {
      const started = () => writes(p).some(x => r.mine(x.method, x.path));
      const outcome = watchSave(p, started);
      try {
        await p.locator("#lg-section-save").click({ timeout: clickTimeout });
        await confirmAll(p.getByRole("button", { name: "Save for all", exact: true }), async () => started());
        await outcome.wait();
      } finally { outcome.stop(); }
    });
  }
  const normal = ["values", "reset", "legacy", "longest"].includes(run);
  const values = run === "values" ? c.values : run === "longest" ? [c.longest!] : run === "reset" ? [first, c.reset!] : [first];
  const results: Sample[] = [before];
  for (const value of values) {
    const prior = results.at(-1)!;
    await change(r, value, value === c.reset ? c.reset.action : undefined);
    const old = run === "other" ? second! : { stored: prior.stored, see: prior.visitor, visitor: prior.visitor };
    results.push(await sample(r, "pick", { ...value, stored: old.stored, visitor: old.visitor ?? old.see }, fault));
    await send(r, normal ? "right" : run as Way, value, fault);
    const refused = run === "refused" || run === "offline" || run === "other";
    const saved = refused ? { ...value, stored: old.stored, visitor: old.visitor ?? old.see } : value;
    results.push(await sample(r, "saved", saved, fault, run === "longest"));
    if (fault?.at === "reload") await fault.plant(await view(r));
    await r.p.reload();
    await r.open();
    const expected = run === "other" ? second : refused ? undefined : value;
    const after = await sample(r, "reload", expected, undefined, run === "longest");
    if (!expected) same("reload original", after, before);
    results.push(after);
  }
  return results;
}

export async function checkSetting(c: SettingCase, width: Width, run: Run = "values", fault?: Fault) {
  check(c.values.length, "at least one pick", c);
  if (run === "other") check(c.values[1] && !isDeepStrictEqual(c.values[0]!.stored, c.values[1].stored),
    "include two distinct picks on one control per screen for the other window", c.values);
  const w = await world([carrier(c.part)]);
  try {
    const f = await setup(w, c.part), p = await editor(w.s, width);
    const options = { ...setting({ prepare: (_, body) => {
      c.prepare?.(node(body));
      if (run === "longest") c.longest!.enable(node(body));
    } }), spec: c };
    return await exercise(new Panel(w, c.part, options, f, p), run, fault);
  } finally { await w.close(); }
}

export function settingChecks(rows: readonly SettingCase[]) {
  const screens = new Set<string>();
  for (const c of rows) for (const width of typeof c.width === "number" ? [c.width] : c.width) {
    const runs: Run[] = ["values"];
    if (c.reset) runs.push("reset");
    if (c.longest) runs.push("longest");
    if (c.legacy) runs.push("legacy");
    const screen = c.part + width;
    const candidates = rows.filter(row => row.part === c.part &&
      (typeof row.width === "number" ? row.width === width : row.width.includes(width)));
    const representative = candidates.find(row => row.values.length >= 2) ?? candidates[0];
    if (!screens.has(screen) && representative === c) {
      screens.add(screen);
      runs.push("refused", "offline", "lost", "late", "twice");
    }
    if (c === (candidates.find(row => row.otherWindow) ?? representative)) runs.push("other");
    for (const run of runs) it(`${control(c)} ${width} ${run}`, async () => {
      await checkSetting(c, width, run);
    }, 60_000);
  }
}

/* ---------- added for T310 and T381 to T388: a setting proven on a stand of its own ---------- */
// checkSetting above builds a world for each run, reads one path of the component and finishes every animation before it measures.
// These orders keep one world for many settings, store in pop-up rules, themes, section options or look keys too, and measure
// animations while they play. Each brings its own stand (editor, page, store); checkStand walks it.
// Each order brings its own set-up and its own measuring of what the setting changes (a computed style, a size, drawn words or
// their order, a played animation). This file presses, saves, reloads and compares. What it demands:
//  - pressed: the panel names the choice, the canvas draws it, and nothing is stored yet;
//  - saved and reloaded: panel, canvas and visitor's page say the same choice; stored once; nothing else of the section changed;
//  - Reset, where the panel gives this row one: panel, drawing and store as before the first press. The panel gives a Reset to a row
//    of the look and to what a card, group, columns or grid stores itself (markStored in inspector/engine.ts), and only while
//    something is set. Any other setting goes back by its own choice, which must then draw what stood before;
//  - an older stored form: the panel names what is drawn, and opening alone rewrites nothing.
// Never compared: whole HTML, ids, data- marks or transforms of the editor. They differ between canvas and page by design.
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
    if (!a.no && !b.no && !alike(a.saw, b.saw)) line.wrong.push("canvas and visitor the same");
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
      // The preview may still be on its way. Three seconds later it has to stand.
      if (first.no || c.wrong(name, value, first.saw, before.canvas, "canvas")) { await new Promise(r => setTimeout(r, 3000)); first = await draw("canvas", name, value); }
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
    if (!reset.button && reset.due && line.stored !== "nothing") line.wrong.push("Reset offered while something is set");
    if (reset.button) await reset.button.evaluate((e: any) => e.click());
    else {
      const back = c.before ?? [...drawn].find(([, d]) => alike(d.canvas, before.canvas) && alike(d.visitor, before.visitor))?.[0];
      // Else the panel's own word from before the first press: an emptied number, or an option this case does not list.
      const word = back ?? before.names[0] ?? "";
      line.step = "back by " + N(word);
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
    for (let i = 0; calm < 3 && i < 60; i++) {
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
