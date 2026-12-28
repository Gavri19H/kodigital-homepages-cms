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
  const load = success ? p.waitForEvent("load").then(() => true, () => false) : undefined;
  try {
    if (way === "twice") await r.saveButton.dblclick();
    else await r.saveButton.click();
    await confirmAll(p.getByRole("button", { name: "Save for all", exact: true, includeHidden: true }), async () => !!requests.length);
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
      check(await load, "editor load after Save", sent(r).slice(start).map(x => x.status));
      await line(p, "Saved.").first().waitFor();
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
  } finally { replies.release(); p.off("request", listen); }
}

async function exercise(r: Panel, run: Run, fault?: Fault) {
  const c = r.spec;
  await r.start(false);
  r.p.setDefaultTimeout(7000);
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
      const other = new Panel(r.w, r.part, r.setting, r.f, p);
      other.body = r.body;
      await other.open();
      await change(other, second);
    }, async p => {
      const load = p.waitForEvent("load").then(() => true, () => false);
      await p.locator("#lg-section-save").click();
      await confirmAll(p.getByRole("button", { name: "Save for all", exact: true }), async () => !!writes(p).some(x => r.mine(x.method, x.path)));
      check(await load, "other window load", writes(p).length);
      await line(p, "Saved.").first().waitFor();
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
      runs.push("refused", "offline", "lost", "late", "other", "twice");
    }
    for (const run of runs) it(`${control(c)} ${width} ${run}`, async () => {
      await checkSetting(c, width, run);
    }, 60_000);
  }
}
