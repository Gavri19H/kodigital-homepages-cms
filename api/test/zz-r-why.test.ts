// Works on the source left by lay.sh. Compare reads files only, even with browsers installed.
// HAS=marks freezes each fresh page after prepare. WORK replays the first
// inputs on fresh instrumented pages, outside all SPEED and SNAP samples.
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { list, parse } from "postcss";
import admin from "../src/admin/router";
import { Script } from "node:vm";
import { inspectorLayoutScript } from "../src/admin/leadgen/inspector/layout";
import { differentHereModule } from "../src/admin/leadgen/looks-copy/studio";
import { clearTimeout, setTimeout } from "node:timers";
import type { CDPSession, Locator, Page, Request } from "playwright";
import { afterAll, expect, it, vi } from "vitest";
import { fixture, startEditor, type Editor, type Obj } from "./helpers/dyn-look-p05-editor";
import { createDb, env } from "./helpers/x06-a2-sqlite";
import { markOlderEngine } from "./helpers/dyn-look-engine-marker";
import { loadFixture } from "./helpers/dyn-look-p05-fixture-load";
import { makeKvStub } from "./helpers/leadgen-analytics-harness";
import { ready } from "./helpers/page-ready";

vi.hoisted(() => { vi.stubGlobal("__LG_DYN_LANES_OFF__", false); });
afterAll(() => { vi.unstubAllGlobals(); });

const size = process.env.SIZE ?? "SMALL";
if (size !== "SMALL" && size !== "BIG") throw new Error("SIZE must be SMALL or BIG");
const marks = process.env.HAS === "marks";
const label = process.env.LABEL ?? "BASE";
const root = process.env.SNAP_DIR ?? "test-results/redraw";
const comparing = process.env.SNAP_COMPARE;
const browsers = process.env.PLAYWRIGHT_BROWSERS_PATH;
const offline = !!browsers && browsers !== "0" && existsSync(browsers) && !readdirSync(browsers).length;
const prefix = process.env.SEEN_AS ?? "local";
function log(kind: string, ...fields: unknown[]) {
  process.stdout.write([prefix + " " + kind, ...fields].map(x => String(x).replace(/[\r\n]+/g, " ")).join(" | ") + "\n");
}
const reason = (e: unknown) => String(e).split("\n").slice(0, 3).join(" ").slice(0, 350);
async function limit<T>(work: Promise<T>, ms: number): Promise<T> {
  let timer: NodeJS.Timeout;
  const alarm = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error("exceeded " + ms + " ms")), ms);
  });
  try { return await Promise.race([work, alarm]); }
  finally { clearTimeout(timer!); }
}

type Size = "SMALL" | "BIG";
const email = "part-email", choice = "part-choice", headline = "part-headline";
const core = [headline, "part-text", choice, email, "part-button"];
function section(editor: Editor, size: Size) {
  // P05 has one example per screen. Keep each part once, without repeating
  // the surrounding headlines and Next buttons. Retain the fixture's IDs.
  const extra = Object.keys(editor.ids.sections).filter(k => k.startsWith("part-") && !core.includes(k));
  const entries = size === "SMALL" ? core : [...core.slice(0, 4), ...extra, "part-button"];
  const ids: Record<string, string> = {};
  const screens = fixture().screens;
  const components = entries.map(entry => {
    // These two screens have another bound subheadline at index 1. A
    // section can bind it only once, so use their example body text.
    const popup = entry === "part-popup" || entry === "part-exit-offer";
    const node: Obj = popup
      ? (screens.find(x => x.entry === entry)!.section.content_json as Obj).components[2]
      : editor.part(entry);
    ids[entry] = node.question_id;
    if (core.includes(entry)) {
      delete node.look;
      delete node.layout;
      delete node.design_overrides;
      node.props = entry === "part-text" ? { role: "body", text: "Choose a trail." }
        : entry === "part-button" ? { label: "Continue" } : {};
    }
    if (entry === choice) node.choices = ["Mist", "Pine", "Fern", "Brook"].map((label, i) => ({
      label, value: "option_" + (i + 1), analytics_id: "option_" + (i + 1),
    }));
    return node;
  });
  editor.db.prepare("UPDATE leadgen_sections SET content_json = ? WHERE public_id = ?")
    .run(JSON.stringify({ components }), editor.ids.sections[email]!);
  return { page: editor.page, size, ids, count: components.length };
}
type Screen = ReturnType<typeof section>;
const panel = (page: Page, entry: string) => page.locator(`[data-insp-entry="${entry}"]:visible`).first();
const outline = (s: Screen, entry: string) =>
  s.page.locator(`[data-outline-qid="${s.ids[entry]}"] [data-outline-row]:visible`).first();
const picker = (style: Locator) => style.locator("select[data-here-role]").first();

async function settle(tab: Locator) {
  if (await picker(tab).count()) {
    // idlePanel defers the reply while a form field has focus.
    await tab.evaluate((el: any) => {
      const field = el.ownerDocument.activeElement;
      if (el.contains(field) && field.matches("input,textarea,select,[contenteditable]")) field.blur();
    });
    await tab.locator("select[data-here-role]:enabled").first().waitFor({ state: "attached", timeout: 15_000 });
  }
  await ready(tab.page(), { most: 500 });
}

async function selectPart(s: Screen, entry: string, direct = false) {
  const { page, ids } = s;
  const id = ids[entry]!;
  if (direct) await page.evaluate(q => (globalThis as any).__LG_INSPECTOR__.studio.select(q), id);
  else for (let i = 0; i < 20 && !await panel(page, entry).isVisible(); i++) {
    const line = outline(s, entry);
    if (await line.isVisible()) await line.click();
    else await page.evaluate(q => (globalThis as any).__LG_INSPECTOR__.studio.select(q), id);
    if (!await panel(page, entry).isVisible()) await page.waitForTimeout(100);
  }
  await page.waitForFunction(q => (globalThis as any).__LG_INSPECTOR__.studio.selected()?.question_id === q, id);
  await panel(page, entry).waitFor();
}
async function tabFor(s: Screen, entry: string, name: string) {
  await selectPart(s, entry);
  const owner = panel(s.page, entry);
  const tab = owner.locator(`[data-insp-tab="${name}"]`).first();
  if (!await tab.isVisible()) await owner.locator(`[data-insp-tab-btn="${name}"]:visible`).first().click();
  await tab.waitFor();
  await settle(tab);
  return tab;
}

async function open(size: Size, work: boolean) {
  for (const route of ["outline", "studio"]) {
    const end = Date.now() + 60_000;
    const starting = startEditor();
    let editor: Editor;
    try { editor = await limit(starting, 60_000); }
    catch (e) {
      log("OPEN FAILED", size, route, reason(e));
      void starting.then(late => late.stop()).catch(() => {});
      if (/browserType.launch|Executable doesn't exist/.test(String(e))) break;
      continue;
    }
    const { page, ids } = editor;
    const pending: Request[] = [];
    const track = (r: Request) => {
      const path = new URL(r.url()).pathname;
      if (path.endsWith("/looks/plan") || path.endsWith("/quotes/" + ids.quote)) pending.push(r);
    };
    page.on("request", track);
    page.setDefaultTimeout(15_000);
    page.setDefaultNavigationTimeout(60_000);

    try {
      const s = section(editor, size);
      await limit((async () => {
        await page.setViewportSize({ width: 1280, height: 1000 });
        const url = `https://studio.test/admin/leadgen/sections/${ids.sections[email]}/edit?quote_id=${ids.quote}`;
        const navigate = () => page.goto(url, { waitUntil: route === "outline" ? "load" : "domcontentloaded" });
        if (work) await workPage(page,url,navigate);
        else await navigate();
        await page.waitForFunction(id => {
          const studio = (globalThis as any).__LG_INSPECTOR__?.studio;
          return !!studio?.select && studio.state().public_id === id;
        }, ids.sections[email]!);
        await selectPart(s, email, route === "studio");
        const style = await tabFor(s, email, "Style");
        let answered = 0;
        do {
          await settle(style);
          while (answered < pending.length) {
            const request = pending[answered++]!;
            const response = await request.response();
            if (!response || await response.finished()) log("REQUEST FAILED", size, new URL(request.url()).pathname);
          }
          await settle(style);
        } while (answered < pending.length);
        await style.waitFor();
      })(), end - Date.now());
      log("OPENED", size, route, s.count + " parts", "1280x1000");
      return { editor, s };
    } catch (e) {
      log("OPEN FAILED", size, route, reason(e));
    }
    finally { page.off("request", track); page.setDefaultTimeout(12_000); }
    await limit(editor.stop(), 5000).catch(e => log("STOP", size, reason(e)));
  }
}

async function role(style: Locator, value: string) {
  const select = picker(style);
  const bar = style.locator("select[data-here-role] + [data-choice-bar]:visible").first();
  await style.locator("select[data-here-role]:enabled").first().waitFor({ state: "attached" });
  const items = await select.locator("option").evaluateAll(nodes =>
    nodes.map((o: any) => ({ label: String(o.label), value: String(o.value) })));
  const to = items.findIndex(o => o.value === value);
  if (to < 0) throw new Error("missing role " + value);
  for (let i = 0; i < items.length; i++) {
    const from = await select.evaluate((el: any) => Number(el.selectedIndex));
    if (from === to) return;
    if (await bar.isVisible()) await bar.getByRole("button", { name: items[to]!.label, exact: true }).click();
    else {
      // A hidden picker can still own the role. Selecting by value avoids
      // waiting on the disabled intermediate roles during an arrow sequence.
      await select.selectOption({ value }, { force: true });
    }
    await settle(style);
  }
  throw new Error("role did not settle on " + value);
}

// Re-resolve after a plan reply. Even a remove/reinsert of the same input
// restarts the quiet period. Disconnect before starting any measurement.
async function reveal(tab: Locator, selectors: string[], expectedRole?: string) {
  const end = Date.now() + 12_000;
  while (Date.now() < end) {
    for (const selector of selectors) {
      const row = tab.locator(selector + ":not([data-insp-empty] *)").first();
      if (!await row.count()) continue;
      const toggles = row.locator("xpath=ancestor::details[not(@open)]/summary")
        .or(row.locator("xpath=ancestor::*[@data-look-tab]/*[@data-look-tab-toggle][@aria-expanded='false']"))
        .filter({ visible: true });
      for (let n = 0; n < 8 && !await row.isVisible() && await toggles.count(); n++) await toggles.first().click();
      if (!await row.isVisible()) continue;
      await row.scrollIntoViewIfNeeded();
      const stable = await row.evaluate(async (el: any, role) => {
        const w = el.ownerDocument.defaultView, start = w.performance.now();
        const tab = el.closest("[data-insp-tab]");
        let removed = false;
        const observer = new w.MutationObserver((records: any[]) => {
          if (records.some(r => Array.from<any>(r.removedNodes).some(n => n.contains(el)))) removed = true;
        });
        observer.observe(tab, { childList: true, subtree: true });
        try {
          do {
            await new Promise(w.requestAnimationFrame.bind(w));
            const list = tab.querySelector("select[data-here-role]");
            if (removed || !el.isConnected || !el.getClientRects().length ||
                (role && (list?.value !== role || list.disabled))) return false;
          } while (w.performance.now() - start < (role === "answer_text" ? 1500 : 1000));
          return true;
        } finally { observer.disconnect(); }
      }, expectedRole);
      if (stable && await row.isVisible()) return { row, selector };
    }
    const size = tab.locator('details[data-part-fold="Size"]:not([open]) > summary:visible')
      .or(tab.locator('button[data-look-tab-toggle][aria-expanded=false]:visible').filter({ hasText: /^\s*Size\b/ })).first();
    if (expectedRole === "answer_text" && await size.isVisible()) await size.click();
    else await tab.page().waitForTimeout(100);
  }
  throw new Error("missing or unstable " + selectors.join(" or ") + " at " + (expectedRole ?? "Content"));
}

async function choiceStyle(s: Screen, press: Press, i: number) {
  const { page } = s;
  const where = [label, size, press, i + 1];
  const owner = panel(page, choice);
  const style = owner.locator('[data-insp-tab="Style"]').first();
  const enabled = style.locator("select[data-here-role]:enabled").first();
  const started = Date.now();
  let stage = "select Choice", tabAt = 0, pickerAt = 0, recovered = false;
  const seconds = (from: number) => ((Date.now() - from) / 1000).toFixed(3) + "s";
  page.setDefaultTimeout(30_000);
  try {
    await selectPart(s, choice);
    stage = "Style tab";
    if (!await style.isVisible()) await owner.locator('[data-insp-tab-btn="Style"]:visible').first().click();
    await style.waitFor({ timeout: 30_000 });
    tabAt = Date.now();
    stage = "enabled role picker";
    try {
      await enabled.waitFor({ state: "attached", timeout: 5000 });
    } catch (e) {
      const state = await style.evaluate((el: any) => {
        const list = el.querySelector("select[data-here-role]");
        const field = el.ownerDocument.activeElement;
        const inside = field?.closest("[data-insp-entry]") === el.closest("[data-insp-entry]");
        return { picker: list ? list.value : "absent", disabled: list?.disabled,
          status: el.querySelector("[data-look-status]")?.textContent,
          focus: field?.tagName, row: field?.closest("[data-insp-control]")?.dataset.inspControl,
          canBlur: inside && field.matches("input,textarea,select,[contenteditable]") };
      }).catch(() => null);
      log("CHOICE", ...where, stage, seconds(tabAt), "TIMEOUT", JSON.stringify(state));
      if (!state) throw e;
      if (!state.canBlur || !state.disabled) {
        await enabled.waitFor({ state: "attached", timeout: 25_000 });
      } else {
        stage = "picker after blur";
        const blurAt = Date.now();
        await page.evaluate(() => (globalThis as any).document.activeElement.blur());
        await enabled.waitFor({ state: "attached", timeout: 5000 });
        log("CHOICE", ...where, "enabled after blur in " + seconds(blurAt), "consistent with idlePanel waiting for focus to leave");
        recovered = true;
      }
    }
    pickerAt = Date.now();
    stage = "choose answer_text";
    await ready(page, { most: 500 });
    await role(style, "answer_text");
    log("CHOICE", ...where, "to Style=" + (tabAt - started) / 1000 + "s",
      "picker=" + (pickerAt - tabAt) / 1000 + "s", "role=" + seconds(pickerAt), "total=" + seconds(started),
      recovered ? "required blur probe" : pickerAt - tabAt > 5000 ? "slow picker" : "picker ready within 5s");
    return style;
  } catch (e) {
    log("CHOICE", ...where, "blocked at " + stage, "total=" + seconds(started), reason(e));
    throw e;
  } finally { page.setDefaultTimeout(12_000); }
}

const round = (ms: number) => Number(ms.toFixed(2));

type Press = 1 | 2 | 3 | "number";
type Action = { entry: string; label: string; value?: string; event: "pointerdown" | "keydown"; run(): Promise<void> };
const colours = ["#C2185B", "#27836A", "#5731AD"];
const original = '[data-insp-control$="/style/border-colour"]';
const merged = '[data-look-key="box.border.colour"]';
async function prepare(s: Screen, press: Press, i: number): Promise<Action> {
  const { page } = s;
  const entry = press === 3 ? choice : email;
  async function click(control: Locator, label: string): Promise<Action> {
    await control.click({ trial: true });
    return { entry, label, event: "pointerdown", run: () => control.click() };
  }
  async function type(box: Locator, value: string, path: string): Promise<Action> {
    if (!await box.isEditable()) throw new Error("not editable " + path);
    await box.click();
    await page.keyboard.press("ControlOrMeta+a");
    if (!await box.evaluate((el: any) => el === el.ownerDocument.activeElement)) throw new Error("focus lost " + path);
    return { entry, value, label: path + " " + value, event: "keydown", async run() {
      for (const key of value) await page.keyboard.press(key);
      await page.keyboard.press("Tab");
      // Tab may land in another editable field, indefinitely holding the
      // answer in idlePanel. Always finish outside fields for this probe.
      await page.evaluate(() => {
        const field = (globalThis as any).document.activeElement;
        if (field?.matches("input,textarea,select,[contenteditable]")) field.blur();
      });
    } };
  }
  const style = entry === choice ? await choiceStyle(s,press,i) : await tabFor(s, entry, "Style");
  if (press === 3) {
    const { row } = await reveal(style, ['[data-insp-control$="/minimum-answer-height"] input[type=number]'], "answer_text");
    return type(row, ["140", "162", "184"][i]!, "Answer text / Minimum answer height");
  }
  // Prefer the look control, as in 211. Older screens can also expose the original.
  const input = await picker(style).locator('option[value="input"]').count() ? "input" : undefined;
  if (input) await role(style, input);
  if (press === "number") {
    // #3 is the original Choice field. Also exercise a number that uses lookTabs.set directly.
    const { row } = await reveal(style, ['[data-look-key="box.border.width"] input[type=number]'], input);
    return type(row, ["7", "11", "14"][i]!, "Email / Border width");
  }
  const { row, selector } = await reveal(style, [merged, original], input);
  if (press === 1) {
    const box = row.locator("input[type=text]:visible").first();
    const more = row.locator("details[data-insp-own]:not([open]) > summary:visible").first();
    if (!await box.isVisible() && await more.isVisible()) await more.click();
    return type(box, colours[i]!, selector);
  }
  if (selector === merged) return click(row.locator(":scope > button[data-look-reset]:visible"), "Border colour Reset");
  const bar = row.locator("[data-choice-bar]:visible").first();
  if (await bar.isVisible()) return click(bar.getByRole("button", { name: /^Theme$/i }), "Border colour Theme");
  const list = row.locator("select:visible").first();
  const to = await list.evaluate((el: any) => Array.from<any>(el.options).findIndex(o =>
    !o.hidden && !o.disabled && (o.hasAttribute("data-insp-absent") || /^Theme(?:$|:)/i.test(o.label.trim()))));
  if (to < 0) throw new Error("no Theme in Border colour");
  return nativePick(list,to,"Border colour Theme");

  async function nativePick(list: Locator, index: number, label: string): Promise<Action> {
    const { from, first, last } = await list.evaluate((el: any) => {
      const indices = Array.from<any>(el.options).filter(o => !o.disabled && !o.hidden).map(o => o.index);
      return { from: Number(el.selectedIndex), first: indices[0], last: indices.at(-1) };
    });
    if (from === index) throw new Error(label + " already selected");
    const key = first === index ? "Home" : last === index ? "End" :
      Math.abs(index-from) === 1 ? index < from ? "ArrowUp" : "ArrowDown" : "";
    if (key) {
      await list.focus();
      return { entry, label, event:"keydown", run: () => page.keyboard.press(key) };
    }
    return { entry, label, event:"pointerdown", async run() {
      await list.click();
      for (let n = 0; n < Math.abs(from-index); n++) await page.keyboard.press(index < from ? "ArrowUp" : "ArrowDown");
      await page.keyboard.press("Enter");
    } };
  }
}

type Result = {
  start: number;
  gap1: number; gap2: number; draft: number | null; tasks: number; max: number; sum: number;
  canvas: number | null; frames: number; probe: number; status: string;
};
type Probe = { press: Press; id: string; entry: string; event: Action["event"]; value: string };

// This function runs entirely in the main document, including the clock and
// the stop condition. Only the finished result travels back to the runner.
async function arm({ press, id, entry, event, value }: Probe) {
  const w = globalThis as any, doc = w.document, api = w.__LG_INSPECTOR__, studio = api.studio;
  const now = () => w.performance.now() as number;
  let start = -1, last = 0, raf = 0, timer = 0, done = false;
  const result: Result = { start: -1, gap1: 0, gap2: 0, draft: null, tasks: 0, max: 0, sum: 0, canvas: null, frames: 0, probe: 0, status: "" };
  let finish!: (r: Result) => void;
  const finished = new Promise<Result>(resolve => { finish = resolve; });

  // Same selected-node draft projection as the press-speed probe.
  function draft() {
    const node = studio.selected();
    if (node?.question_id !== id) return undefined;
    const edit = api.collect(node);
    const part = edit.changed ? edit.record : node;
    const props = part.props, look = part.look;
    if (press === "number") return JSON.stringify([look?.input?.["box.border.width"], props?.dyn?.field_appearance?.border_width]);
    if (press <= 2) return JSON.stringify([look?.input?.["box.border.colour"],
      props?.dyn?.field_appearance?.border_colour, part.design_overrides?.border_color]);
    return JSON.stringify([props?.dyn?.choice_look?.min_height, look?.answer_card?.["size.min_height"]]);
  }
  const before = draft();
  if (before === undefined) throw new Error("no draft for " + entry);

  // Reuse the target between draws. Avoid layout/geometry polling. A new
  // document or replaced node gets an immediate read, in-place CSS at 10 Hz.
  let frame = doc.getElementById("lg-studio-canvas-frame"), child: any, target: any, next = 0;
  const q = '[data-lg-question="' + id + '"]';
  const selector = press !== 3 ? "input.lg-input" + q + ", " + q + " input.lg-input"
    : q + " [data-lg-choice]";
  function canvas(t: number): string | undefined {
    if (!frame?.isConnected) frame = doc.getElementById("lg-studio-canvas-frame");
    const d = frame?.contentDocument;
    if (!d || d.readyState === "loading") return;
    if (d !== child || !target?.isConnected) {
      if (child === d && !target && t < next) return;
      child = d;
      target = d.querySelector(selector);
    } else if (t < next) return;
    next = t + 100;
    if (!target) return;
    const style = d.defaultView.getComputedStyle(target);
    return press === "number" ? style.borderTopWidth : press === 3 ? style.minHeight : style.borderTopColor;
  }
  function readCanvas(t: number) {
    try { return canvas(t); } catch { return undefined; } // frame navigating
  }
  const prior = readCanvas(now());
  const rgb = press === 1 && value ? "rgb(" + value.slice(1).match(/../g)!.map(hex => parseInt(hex, 16)).join(", ") + ")" : "";
  function visible(v: string) {
    if (press === 1) return v === rgb;
    if (press === 3 || press === "number") return v === value + "px";
    return !!prior && v !== prior;
  }

  function tally(entries: any[]) {
    if (start < 0) return;
    for (const item of entries) {
      // The task dispatching the first input started before our capture handler.
      if (item.startTime + item.duration <= start || item.startTime >= start + 5000) continue;
      result.tasks++;
      result.max = Math.max(result.max, item.duration);
      result.sum += item.duration;
    }
  }
  const observer = new w.PerformanceObserver((list: any) => tally(list.getEntries()));
  observer.observe({ type: "longtask" });
  function stop() {
    if (done) return;
    done = true;
    w.removeEventListener(event, begin, true);
    w.cancelAnimationFrame(raf);
    w.clearTimeout(timer);
    tally(observer.takeRecords());
    observer.disconnect();
    if (start >= 0 && last < start+5000) {
      const tail = Math.min(now(),start+5000)-last;
      if (tail > result.gap1) { result.gap2 = result.gap1; result.gap1 = tail; }
      else result.gap2 = Math.max(result.gap2,tail);
    }
    if (start < 0) result.status = "no trusted " + event;
    else {
      try {
        const after = draft();
        if (after !== undefined && after !== before && result.draft === null && now()-start <= 5000) result.draft = now()-start;
        result.status = after === undefined ? "lost selection" : after === before ? "unchanged"
          : "draft=" + after;
      } catch { result.status = "final draft unavailable"; }
    }
    finish(result);
  }
  function tick() {
    const t = now();
    if (start >= 0) {
      const gap = Math.max(0,Math.min(start+5000,t) - last);
      if (gap >= result.gap1) { result.gap2 = result.gap1; result.gap1 = gap; }
      else if (gap > result.gap2) result.gap2 = gap;
      result.frames++;
      if (t - start <= 5000) {
        if (result.draft === null) {
          try {
            const v = draft();
            if (v !== undefined && v !== before) {
              result.draft = now() - start;
            }
          } catch { /* e.g. a temporarily incomplete number */ }
        }
        if (result.canvas === null) {
          const v = readCanvas(t);
          if (v && visible(v)) result.canvas = now() - start;
        }
      }
      result.probe += now() - t;
    }
    last = t;
    raf = w.requestAnimationFrame(tick);
  }
  function begin(e?: any) {
    if (start >= 0 || (e && !e.isTrusted)) return;
    result.start = last = start = now();
    timer = w.setTimeout(stop, 5000);
  }
  // Start the frame clock before dispatch, then clip gaps to the press.
  await new Promise<void>(resolve => w.requestAnimationFrame(() => { tick(); resolve(); }));
  w.addEventListener(event, begin, true);
  return { finished, check() { if (start < 0) stop(); }, stop };
}


async function measure(s: Screen, press: Press, action: Action) {
  const probe = await s.page.evaluateHandle(arm, {
    press, entry: action.entry, id: s.ids[action.entry]!, event: action.event, value: action.value ?? "",
  });
  try {
    const [result] = await Promise.all([
      probe.evaluate(x => x.finished),
      action.run().then(() => probe.evaluate(x => x.check())),
    ]);
    if (result.start < 0 || !result.frames) throw new Error(result.status);
    return result;
  } finally {
    await probe.evaluate(x => x.stop()).catch(() => {});
    await probe.dispose();
  }
}
const metrics = ["gap1", "gap2", "draft", "tasks", "max", "sum", "canvas", "frames", "probe"] as const;
function fields(result: Result) {
  return metrics.map(key => key + "=" + (result[key] === null ? "NA" : round(result[key])));
}

// Fourth try only. Patch the two modules in the in-process edit response.
// A row reaches data-look-editing once per rebuild, even if a renderer retries.
// A plan can replace the whole set of rows without ever calling redraw().
function workScripts() {
  let here: string = differentHereModule.script, layout: string = inspectorLayoutScript;
  const unique = (s: string, re: RegExp) => [...s.matchAll(re)].length === 1;
  const row = /row\.setAttribute\("data-look-editing",\s*\[key\(\)\]/g;
  const kept = /if\s*\(signature !== undefined && previous === signature\)\s*return;/g;
  const bar = /bar\.choiceOwner\s*=\s*select;/g;
  const tidy = /function tidy\(([^)]*)\)\s*\{/g;
  const redraw = /function redraw\(\)\s*\{/g;
  const mount = /\bdraw\(tabs,\s*\{/g;
  const mountEnd = /\},\s*shell\);(?=\s*picker\.disabled)/g;
  const can = { rebuilt: unique(here,row), kept: unique(here,kept), bars: unique(layout,bar),
    tidy: unique(layout,tidy), redraw: unique(here,redraw), mount: unique(here,mount) && unique(here,mountEnd) };
  const w = "window.__rWhy";
  if (can.rebuilt) here = here.replace(row, m => w+'.count("rebuilt"); '+m);
  if (can.kept) here = here.replace(kept, m => m.replace("return;", '{ '+w+'.count("kept"); return; }'));
  if (can.bars) layout = layout.replace(bar, m => m+' '+w+'.count("bars");');
  if (can.tidy) layout = layout.replace(tidy, (_, args) =>
    'function tidy('+args+') { return '+w+'.span("tidy", tidyOriginal, this, arguments); } function tidyOriginal('+args+') {');
  if (can.redraw) here = here.replace(redraw, m =>
    m+' return '+w+'.span(down ? "held" : "redraw", redrawOriginal, this, arguments); } function redrawOriginal() {')
    .replace(/field\.addEventListener\("blur",\s*function\(\)\s*\{(?=\s*if \(editing === field\))/,
      'field.addEventListener("blur", function lookBlur() {');
  if (can.mount) here = here.replace(mount, w+'.span("mount", draw, undefined, [tabs, {')
    .replace(mountEnd, '}, shell]);');
  return { here, layout, can };
}
type Capabilities = ReturnType<typeof workScripts>["can"];

function instrument(html: string, scripts: ReturnType<typeof workScripts>) {
  for (const [from,to] of [[differentHereModule.script,scripts.here],[inspectorLayoutScript,scripts.layout]] as const) {
    if (!html.includes(from)) throw new Error("Missing work module in edit response");
    html = html.replaceAll(from, () => to);
  }
  // Give anonymous preview continuations names so they survive in Error.stack.
  return html.replace(/\.then\(function \(reply\) \{(?=\s*if \(version !== renderVersion\))/g,
    ".then(function previewReply(reply) { ");
}

async function workPage(page: Page, url: string, navigate: () => Promise<unknown>) {
  const scripts = workScripts();
  await page.addInitScript(installWork, scripts.can);
  const path = url.slice(new URL(url).origin.length);
  const request = admin.request.bind(admin);
  let patched = false, error: unknown;
  const spy = vi.spyOn(admin,"request").mockImplementation(async (...args) => {
    const res = await request(...args);
    if (args[0] !== path) return res;
    try {
      const body = instrument(await res.text(), scripts);
      const headers = new Headers(res.headers);
      headers.delete("content-length");
      patched = true;
      return new Response(body, {status:res.status,headers});
    } catch (e) {
      error = e;
      return new Response("Work instrumentation failed", {status:500});
    }
  });
  try {
    await navigate();
    if (error) throw error;
    if (!patched) throw new Error("Missing work page");
  } finally { spy.mockRestore(); }
}

type Span = { kind: "redraw" | "held" | "mount" | "tidy"; at: number; end: number; stack: string };
type Work = { rebuilt: number; kept: number; bars: number; spans: Span[]; can: Capabilities };
function installWork(can: Capabilities) {
  const w = globalThis as any;
  let start = -Infinity, data: Work;
  const elapsed = () => w.performance.now() - start;
  w.__rWhy = {
    arm(event: string) {
      start = -Infinity;
      data = { can, rebuilt:0, kept:0, bars:0, spans:[] };
      w.addEventListener(event, function begin(e: any) {
        if (!e.isTrusted) return;
        w.removeEventListener(event,begin,true);
        start = w.performance.mark("r-why-press").startTime;
      }, true);
    },
    count(key: "rebuilt" | "kept" | "bars") {
      if (elapsed() < 5000) data[key]++;
    },
    span(kind: Span["kind"], fn: Function, self: unknown, args: any) {
      if (elapsed() >= 5000) return fn.apply(self,args);
      const stack = kind === "tidy" ? "" : new Error().stack ?? "";
      const span = {kind,stack,at:elapsed(),end:0};
      data.spans.push(span);
      try { return fn.apply(self,args); }
      finally { span.end = elapsed(); }
    },
    finish() { start = -Infinity; return data; },
  };
}

function callers(stack: string) {
  return stack.split("\n").slice(2).map(line => /^\s*at (?:async )?(?:\w+\.)*([\w$]+) \(/.exec(line)?.[1])
    .filter((name): name is string => !!name && name !== "redraw");
}
function caller(frames: string[]) {
  // A reply or a focus handler can itself call set(). Look for the enclosing
  // cause before attributing a bare set to the press.
  for (const frame of frames) {
    if (frame === "released") return "release of hold";
    if (/^(load|settle|refreshReset|planReply)$/.test(frame)) return "plan reply";
    if (/^(previewReply|paintNow|paintCanvas|acceptCanvasPaint)$/.test(frame)) return "preview reply";
    if (/focus|blur/i.test(frame)) return "focus";
  }
  return frames.some(frame => /^(set|pick|done)$/.test(frame)) ? "own press" : "other";
}

type Interval = { at: number; end: number };
type TraceEvent = { name:string; ph:string; pid:number; tid:number; ts:number; dur?:number; args?:Obj };
const styleNames = ["UpdateLayoutTree","RecalculateStyles","RecalcStyle"];
function styleRounds(events: TraceEvent[], anchor: TraceEvent, frame: string) {
  const stack: TraceEvent[] = [], rounds: Interval[] = [];
  for (let e of events) {
    if (e.pid !== anchor.pid || e.tid !== anchor.tid) continue;
    if (e.ph === "B") { stack.push(e); continue; }
    if (e.ph === "E") {
      const begin = stack.pop();
      if (!begin) continue;
      e = {...begin, dur:e.ts-begin.ts};
    }
    const owner = e.args?.beginData?.frame ?? e.args?.data?.frame;
    if (!styleNames.includes(e.name) || e.dur === undefined || (owner && owner !== frame)) continue;
    const at = (e.ts-anchor.ts)/1000;
    rounds.push({at,end:at+e.dur/1000});
  }
  return rounds.sort((a,b) => a.at-b.at);
}

// Match only the first following round and pass before another draw. The
// round can be inside tidy. Report wall time through both, never add twice.
function describeWork(data: Work, styles: Interval[], plans: number, previews: number) {
  const {can,spans} = data, na = "n/a";
  const tidy = spans.filter(x => x.kind === "tidy");
  const draws = spans.filter(x => x.kind !== "tidy");
  const duration = (s?: Interval) => s ? round(s.end-s.at) : na;
  const details = draws.map((d,i) => {
    const bound = draws[i+1]?.at ?? 5000;
    const follows = (s: Interval) => s.at >= d.end && s.at < bound;
    const style = styles.find(follows), pass = tidy.find(follows);
    const frames = callers(d.stack);
    return { kind:d.kind, cause:caller(frames), via:frames.slice(0,5).join(" <- ") || na,
      atMs:round(d.at), selfMs:duration(d),
      styleMs:duration(style), tidyMs:duration(pass),
      throughStyleMs:style ? round(style.end-d.at) : na,
      throughTidyMs:pass ? round(pass.end-d.at) : na,
      throughMs:style && pass ? round(Math.max(style.end,pass.end)-d.at) : na };
  });
  return ["rebuilt="+(can.rebuilt ? data.rebuilt : na), "kept="+(can.kept ? data.kept : na),
    "bars="+(can.bars ? data.bars : na), "tidy="+(can.tidy ? tidy.length : na),
    "planReplies="+plans, "previewReplies="+previews,
    "redraws="+(can.redraw ? JSON.stringify(details) : na)];
}

async function countWork(s: Screen, press: Press, action: Action) {
  const page = s.page, cdp: CDPSession = await page.context().newCDPSession(page);
  const events: TraceEvent[] = [], plans: number[] = [], previews: number[] = [];
  try {
    const {frameTree} = await cdp.send("Page.getFrameTree");
    await cdp.send("Network.enable");
    cdp.on("Network.responseReceived", ({timestamp,response}) => {
      const path = new URL(response.url).pathname;
      if (path.endsWith("/looks/plan")) plans.push(timestamp);
      if (path.endsWith("/sections/preview")) previews.push(timestamp);
    });
    cdp.on("Tracing.dataCollected", ({value}: {value:unknown[]}) => {
      for (const e of value as TraceEvent[]) if (e.name === "r-why-press" || styleNames.includes(e.name) ||
          e.ph === "B" || e.ph === "E") events.push(e);
    });
    await cdp.send("Tracing.start", {transferMode:"ReportEvents",traceConfig:{
      includedCategories:["devtools.timeline","blink.user_timing"],excludedCategories:["*"]}});
    let lost: boolean, result: Result;
    try {
      await page.evaluate(event => (globalThis as any).__rWhy.arm(event),action.event);
      result = await measure(s,press,action);
    } finally {
      const done = new Promise<boolean>(resolve => cdp.once("Tracing.tracingComplete", e => resolve(e.dataLossOccurred)));
      await cdp.send("Tracing.end");
      lost = await limit(done,15_000);
    }
    const data: Work = await page.evaluate(() => (globalThis as any).__rWhy.finish());
    const anchor = events.find(e => e.name === "r-why-press");
    if (!anchor || lost) throw new Error("Missing press mark or incomplete work trace");
    // CDP Network timestamps are monotonic seconds, trace timestamps microseconds.
    const replies = (times: number[]) => times.filter(t => t*1e6 >= anchor.ts && t*1e6 < anchor.ts+5e6).length;
    const fields = describeWork(data,styleRounds(events,anchor,frameTree.frame.id),replies(plans),replies(previews));
    return {fields,status:result.status};
  } finally { await cdp.detach(); }
}

// H mode from zz-h-why.test.ts, without its historical selector groups or test registration.
// Query complete arguments before writing any marks. Keep the same marks through Reset.
type Weight = [number,number,number];
type Has = { start:number; end:number; arg:string; weight:Weight };
// One selector arm. The lexer consumes strings, escapes and comments before
// interpreting punctuation. Locations refer to the unmodified CSSOM string.
function inspect(text: string) {
  const found: Has[] = [];
  let depth = 0, pos = 0;
  const ident = /(?:[-\w\u0080-\uFFFF]|\\(?:[\da-fA-F]{1,6}\s?|[^\n]))+/y;
  const fail = (): never => { throw new Error("unparsable at "+pos+" in "+text); };
  function name() {
    ident.lastIndex = pos;
    const value = ident.exec(text)?.[0] ?? fail();
    pos += value.length;
    return value;
  }
  function skip(end: string) {
    while (pos < text.length) {
      const c = text[pos++]!;
      if (c === end) return;
      if (c === "\\") pos++;
      else if (end !== '"' && end !== "'") {
        if (c === '"' || c === "'") skip(c);
        if (c === "(") skip(")");
      }
    }
    fail();
  }
  function scan(nested: boolean): Weight {
    let best: Weight = [0,0,0], w: Weight = [0,0,0];
    function finish() {
      if ((w[0]-best[0] || w[1]-best[1] || w[2]-best[2]) > 0) best = w;
      w = [0,0,0];
    }
    function add(a: Weight) { w[0]+=a[0]; w[1]+=a[1]; w[2]+=a[2]; }
    while (pos < text.length) {
      const start = pos, c = text[pos++]!;
      if (c === ")") { if (!nested) fail(); finish(); return best; }
      if (c === ",") { finish(); continue; }
      if (c === "/" && text[pos] === "*") {
        const end = text.indexOf("*/",pos+1);
        if (end < 0) fail();
        pos = end+2;
        continue;
      }
      if (/[\s>+~|]/.test(c)) continue;
      if (c === "*" || c === "&") continue;
      if (c === "#" || c === ".") { name(); w[c === "#" ? 0 : 1]++; continue; }
      if (c === "[") {
        skip("]");
        w[1]++;
        continue;
      }
      if (c !== ":") {
        pos--; name();
        if (text[pos] !== "|") w[2]++;
        continue;
      }
      const pseudo = text[pos] === ":";
      if (pseudo) pos++;
      const kind = name().toLowerCase();
      const element = pseudo || ["before","after","first-letter","first-line"].includes(kind);
      const fn = text[pos] === "(";
      if (!fn || !["has","not","is","where"].includes(kind)) w[element ? 2 : 1]++;
      if (!fn) continue;
      const from = ++pos;
      if (kind === "has") {
        if (depth) fail();
        depth++;
        const weight = scan(true);
        depth--;
        const arg = text.slice(from,pos-1);
        if (list.comma(arg).some(x => !x) || !arg.trim()) fail();
        found.push({ start,end:pos,arg,weight });
        add(weight);
      } else if (["is","not","where","host","host-context","slotted"].includes(kind)) {
        const weight = scan(true);
        if (kind !== "where") add(weight);
      } else if (/^nth-(last-)?child$/.test(kind) && /^[^()]*?\s+of\s+/i.test(text.slice(pos))) {
        pos += /^[^()]*?\s+of\s+/i.exec(text.slice(pos))![0].length;
        add(scan(true));
      } else skip(")");
    }
    if (nested) fail();
    finish();
    return best;
  }
  const weight = scan(false);
  return { found, weight };
}

// :where supplies a zero-weight test when the argument has no class units.
// Each :is(*,...) always matches, contributing exactly one ID or type.
function marker(attr: string, [ids,classes,types]: Weight) {
  const test = "["+attr+"]";
  return (classes ? test.repeat(classes) : ":where("+test+")") +
    ":is(*,#h-weight)".repeat(ids) + ":is(*,h-weight)".repeat(types);
}
function plan(selectors: string[]) {
  const args = new Map<string,string>();
  const output = selectors.map(selector => list.comma(selector).map(arm => {
    if (!/:has\(/i.test(arm)) return arm;
    const { found, weight } = inspect(arm);
    let result = arm;
    for (const part of found.reverse()) {
      if (!args.has(part.arg)) args.set(part.arg,"data-h-"+args.size);
      result = result.slice(0,part.start)+marker(args.get(part.arg)!,part.weight)+result.slice(part.end);
    }
    const after = inspect(result);
    if (after.found.length || String(after.weight) !== String(weight)) throw new Error("specificity changed: "+result);
    return result;
  }).join(", "));
  return { output, marks:[...args] };
}

function sheets() {
  const w = globalThis as any, doc = w.document, seen = new Set<any>();
  const entries: { rule:any; original:string }[] = [];
  function visit(sheet: any) {
    if (seen.has(sheet)) return;
    seen.add(sheet);
    try { walk(sheet); }
    catch (e) { throw new Error("Unreadable stylesheet "+(sheet.href ?? "inline")+" "+e); }
  }
  function walk(owner: any) {
    for (const rule of owner.cssRules) {
      if (rule.styleSheet) visit(rule.styleSheet);
      if (rule instanceof w.CSSStyleRule && /:has\(/i.test(rule.selectorText))
        entries.push({ rule,original:rule.selectorText });
      if (rule.cssRules) walk(rule);
    }
  }
  for (const sheet of [...doc.styleSheets,...doc.adoptedStyleSheets]) visit(sheet);
  return {
    selectors:entries.map(e=>e.original),
    read:()=>entries.map(e=>String(e.rule.selectorText)),
    apply({output,marks}: Pick<ReturnType<typeof plan>,"output"|"marks">) {
      const errors: string[] = [];
      const sets = marks.map(([arg,attr]) => {
        try {
          if (doc.querySelector("["+attr+"]")) throw new Error("existing "+attr);
          return Array.from<any>(doc.querySelectorAll(":has("+arg+")"));
        } catch (e) { errors.push(":has("+arg+") "+e); return []; }
      });
      if (errors.length) return errors;
      for (const [i,nodes] of sets.entries()) for (const node of nodes) node.setAttribute(marks[i]![1],"");
      for (const [i,{rule,original}] of entries.entries()) {
        const next = output[i]!;
        if (next === original) continue;
        try {
          rule.selectorText = next;
          // CSSOM can silently reject the assignment or a forgiving list arm.
          const tokens = (s: string) => s.match(/data-h-\d+|:has\(/gi)?.join(",") ?? "";
          if (tokens(rule.selectorText) !== tokens(next)) throw new Error("CSSOM returned "+rule.selectorText);
        } catch (e) {
          rule.selectorText = original;
          errors.push(original+" -> "+next+" "+e);
        }
      }
      return errors;
    },
  };
}

async function freeze(page: Page) {
  let ignored: string[] = [];
  for (const frame of page.frames()) {
    const handle = await frame.evaluateHandle(sheets);
    try {
      const selectors = await handle.evaluate(x => x.selectors);
      const changes = plan(selectors);
      if (frame === page.mainFrame()) ignored = changes.marks.map(([,attr]) => attr);
      if (!selectors.length) continue;
      const errors = await handle.evaluate((x,args) => x.apply(args), changes);
      if (errors.length) throw new Error(errors.join(" / "));
      const actual = await handle.evaluate(x => x.read());
      const weights = (text:string) => list.comma(text).map(s => inspect(s).weight.join(",")).join("/");
      for (const [i,selector] of actual.entries()) {
        if (inspect(selector).found.length || weights(selector) !== weights(selectors[i]!))
          throw new Error("Incomplete freeze or changed specificity " + selector);
      }
    } finally { await handle.dispose(); }
  }
  if (!ignored.length) throw new Error("No main document :has selectors");
  return ignored;
}

// Keep every node (including closed entries), and read style only for boxes that are drawn.
// Return one string to avoid transferring hundreds of thousands of Playwright object handles.
function panelJSON(ignore: string[] = []) {
  const markers = new Set(ignore);
  const w = globalThis as any, doc = w.document, active = doc.activeElement;
  const roots = Array.from<any>(doc.querySelectorAll("[data-insp-root]"));
  const nodes: any[] = [];
  let focus: any = null, drawn = 0;
  function boxes(node: any) {
    return Array.from<any>(node.getClientRects()).map(b => [b.x, b.y, b.width, b.height]);
  }
  function properties(css: any) {
    return Object.fromEntries(Array.from<string>(css).sort().map(name => [name, css.getPropertyValue(name)]));
  }
  function visit(el: any, parent: number) {
    const index = nodes.length;
    if (el.nodeType !== 1) {
      const node: any = { parent, type: el.nodeType, text: el.nodeValue };
      if (el.nodeType === 3 && el.length) {
        const range = doc.createRange();
        range.selectNodeContents(el);
        const rects = boxes(range);
        if (rects.length) node.rects = rects;
      }
      nodes.push(node);
      return;
    }
    const row: any = { parent, tag: el.localName,
      attrs: Object.fromEntries(el.getAttributeNames().filter((name: string) => !markers.has(name)).sort().map((k: string) => [k, el.getAttribute(k)])) };
    nodes.push(row);
    if (el === active) focus = { index, start: el.selectionStart, end: el.selectionEnd, direction: el.selectionDirection };
    if (el.matches("input,textarea,select,button,option,output,progress,meter")) row.value = el.value;
    for (const key of ["checked","indeterminate","disabled","selected","selectedIndex","readOnly"])
      if (typeof el[key] === "boolean" || typeof el[key] === "number") row[key] = el[key];
    if ("disabled" in el) row.effectiveDisabled = el.matches(":disabled");
    const rects = boxes(el);
    if (rects.length) {
      drawn++;
      row.rects = rects;
      row.client = [el.clientWidth, el.clientHeight];
      row.scroll = [el.scrollLeft, el.scrollTop, el.scrollWidth, el.scrollHeight];
      const css = w.getComputedStyle(el);
      row.style = properties(css);
      const pseudos = ["::before", "::after"];
      if (css.display === "list-item") pseudos.push("::marker");
      if (el.matches(":placeholder-shown")) pseudos.push("::placeholder");
      for (const pseudo of pseudos) {
        const style = w.getComputedStyle(el, pseudo);
        if (pseudo === "::marker" || pseudo === "::placeholder" || !["normal", "none"].includes(style.content))
          row[pseudo] = properties(style);
      }
    }
    for (const child of (el.localName === "template" ? el.content : el).childNodes) visit(child, index);
  }
  for (const el of roots) visit(el, -1);
  if (!drawn) throw new Error("No drawn inspector");
  if (!focus) {
    const outside = [];
    for (let el = active; el; el = el.parentElement)
      outside.push([el.localName, el.id, el.parentElement && Array.from(el.parentElement.children).indexOf(el)]);
    focus = { outside };
  }
  return JSON.stringify({ focus, nodes });
}

// Keep references consistent across attributes, option values, text and CSS URLs.
// Named fixture IDs stay distinguishable even when two controls exchange values.
function normalized(raw: string, ids: Editor["ids"]) {
  const known = new Map<string, string>();
  for (const [name, value] of Object.entries(ids)) {
    if (typeof value === "string") known.set(value, "@" + name);
    else for (const [entry, id] of Object.entries<string>(value)) known.set(id, "@" + name + "/" + entry);
  }
  for (const [id, name] of known) raw = raw.replaceAll(id, name);
  const seen = new Map<string, string>();
  return raw.replace(/lg[a-z]+_[0-9A-HJKMNP-TV-Z]{26}|[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}|lg-m07-[a-z0-9]{6}-|(?:ft|img)_\d{13}_\d{1,5}|(?:q|row)_[a-z0-9]{8}_[a-z0-9]{1,4}/gi, id => {
    if (!seen.has(id)) seen.set(id, "@generated" + seen.size);
    return seen.get(id)!;
  });
}

function differences(a: any, b: any) {
  const result: string[] = [];
  const sample = (v: any) => (JSON.stringify(v) ?? "(absent)").slice(0, 160);
  function visit(left: any, right: any, path: string) {
    if (left === right || result.length === 3) return;
    if (left && right && typeof left === "object" && typeof right === "object" && Array.isArray(left) === Array.isArray(right)) {
      for (const key of new Set([...Object.keys(left), ...Object.keys(right)])) {
        visit(left[key], right[key], path + (Array.isArray(left) ? "[" + key + "]" : "." + key));
        if (result.length >= 3) break;
      }
    } else result.push(path + " " + sample(left) + " -> " + sample(right));
  }
  visit(a, b, "panel");
  return result;
}

const groups = [[1, 2], [3], ["number"]] as const;
const phases = ["START", "AFTER"] as const;
function folder(name: string) {
  if (!name || /[/\\]/.test(name) || name === "." || name === "..") throw new Error("Expected a snapshot label");
  return join(root, name);
}
const state = (press: Press, i: number, phase: string, layout: string = size) => [layout, press, i + 1, phase].join("-") + ".json";
async function stablePanel(page: Page, file: string, ignore: string[]) {
  await page.evaluate(async () => { await (globalThis as any).document.fonts.ready; });
  // A different editor frame can still have a timer. Require two identical
  // panel reads in that case. Never blur or move focus just to take a shot.
  const end = Date.now() + 20_000;
  let last: string | undefined;
  do {
    const quiet = await ready(page, { most: 2000 });
    const raw = await page.evaluate(panelJSON, ignore);
    if (quiet || raw === last) return raw;
    last = raw;
  } while (Date.now() < end);
  throw new Error("Panel did not settle for " + file);
}

async function snapshot(editor: Editor, file: string, ignore: string[]) {
  const raw = await stablePanel(editor.page, file, ignore);
  writeFileSync(join(folder(label), file), normalized(raw, editor.ids));
}

async function checkMarks(editor: Editor, file: string, save: boolean) {
  const {page} = editor;
  const before = await stablePanel(page, file, []);
  const ignore = await freeze(page);
  const after = await stablePanel(page, file, ignore);
  if (before !== after) {
    const diff = differences(JSON.parse(before), JSON.parse(after));
    log("PANEL", label, file, "DIFFERENT", ...diff);
    throw new Error("HAS=marks changed the starting panel");
  }
  log("PANEL", label, file, "SAME");
  if (save) writeFileSync(join(folder(label), file), normalized(after, editor.ids));
  return ignore;
}

it("parses the page scripts and checks snapshot comparison without Chromium", () => {
  for (const script of [inspectorLayoutScript, differentHereModule.script]) new Script(script);
  for (const fn of [arm, panelJSON, installWork, sheets]) new Script("(" + fn.toString() + ")");
  const ids = { quote: "first-id", sections: { first: "section-id" }, offers: {}, funnel: "funnel-id", variant: "variant-id", theme: "theme-id" };
  const a = normalized('["first-id","section-id","lg-m07-qwerty-1"]', ids);
  const b = normalized('["second-id","section-id","lg-m07-abcdef-1"]', { ...ids, quote: "second-id" });
  expect(differences(JSON.parse(a), JSON.parse(b))).toEqual([]);
  expect(differences({ nodes: [1,2,3,4] }, { nodes: [4,3,2,1] })).toHaveLength(3);
});

it.skipIf(!offline || comparing !== undefined)("checks the hooks and specificity against this source's edit response without Chromium", async () => {
  const scripts = workScripts();
  new Script(scripts.here);
  new Script(scripts.layout);
  expect(scripts.can).toEqual({ rebuilt:true, kept:differentHereModule.script.includes("previous === signature"),
    bars:inspectorLayoutScript.includes("function listBar("), tidy:true, redraw:true, mount:true });
  expect(scripts.here).toContain("function lookBlur()");
  const db = createDb();
  try {
    const bindings = {...env(db),CACHE:makeKvStub().kv};
    Object.assign(bindings.MEDIA,{get:async () => null});
    const ids = await loadFixture(async (method,path,body) => {
      const response = await admin.request("/api/admin/leadgen"+path,{
        method, headers:{"content-type":"application/json"}, body:body === undefined ? undefined : JSON.stringify(body),
      },bindings);
      return {status:response.status,text:await response.text()};
    },fixture(),id => markOlderEngine(db,id));
    const path = "/admin/leadgen/sections/"+ids.sections[email]+"/edit?quote_id="+ids.quote;
    const res = await admin.request(path,{},bindings);
    expect(res.status).toBe(200);
    const html = instrument(await res.text(),scripts);
    expect(html.includes("function previewReply(")).toBe(true);
    const selectors: string[] = [];
    for (const m of html.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi,"").matchAll(/<style\b[^>]*>([\s\S]*?)<\/style>/gi)) {
      parse(m[1]!).walkRules(r => { if (/:has\(/i.test(r.selector)) selectors.push(r.selector); });
    }
    expect(selectors.length).toBeGreaterThan(0);
    const p = plan(selectors);
    expect(p.output.join("\n")).not.toMatch(/:has\(/i);
    expect(p.marks.length).toBeGreaterThan(0);
  } finally { db.close(); }
}, 60_000);

it("attributes calls by stack and does not double count style inside tidy", () => {
  const stack = (name: string) => "Error\n    at Object.span (test:1:1)\n    at redraw (test:2:1)\n    at "+name+" (test:3:1)";
  expect(["set","released","load","previewReply","HTMLInputElement.lookBlur","unknown"].map(x => caller(callers(stack(x)))))
    .toEqual(["own press","release of hold","plan reply","preview reply","focus","other"]);
  expect(caller(["set","previewReply"])).toBe("preview reply");
  const anchor = {name:"r-why-press",pid:1,tid:2,ts:10000,ph:"I"};
  const style = {...anchor,name:"UpdateLayoutTree",ts:15000,ph:"X",dur:2000};
  const rounds = styleRounds([style,{...style,tid:3},{...style,args:{beginData:{frame:"child"}}}],anchor,"main");
  expect(rounds).toEqual([{at:5,end:7}]);
  const data: Work = {can:{rebuilt:true,kept:false,bars:false,tidy:true,redraw:true,mount:true},
    rebuilt:2,kept:0,bars:0,spans:[
      {kind:"held",at:0,end:1,stack:stack("set")},
      {kind:"redraw",at:2,end:3,stack:stack("released")},
      {kind:"tidy",at:4,end:10,stack:""},
    ]};
  const line = describeWork(data,rounds,1,2);
  expect(line.slice(0,6)).toEqual(["rebuilt=2","kept=n/a","bars=n/a","tidy=1","planReplies=1","previewReplies=2"]);
  expect(JSON.parse(line[6]!.slice("redraws=".length))).toMatchObject([
    {cause:"own press",throughMs:"n/a"},
    {cause:"release of hold",atMs:2,selfMs:1,styleMs:2,tidyMs:6,throughMs:8},
  ]);
});

it.skipIf(comparing === undefined)("compares every saved panel state", () => {
  const labels = comparing!.split(",").map(s => s.trim());
  if (labels.length !== 2) throw new Error("Use SNAP_COMPARE=a,b");
  const dirs = labels.map(folder);
  const sizes = process.env.SIZE ? [size] : ["SMALL", "BIG"].filter(layout =>
    dirs.some(dir => readdirSync(dir).some(file => file.startsWith(layout + "-") && file.endsWith(".json"))));
  expect(sizes.length, "no snapshots in " + dirs.join(", ")).toBeGreaterThan(0);
  const missing: string[] = [];
  for (const layout of sizes) for (let i = 0; i < 3; i++) for (const group of groups)
    for (const press of group) for (const phase of phases) {
    const file = state(press, i, phase, layout);
    const paths = dirs.map(dir => join(dir, file));
    const absent = paths.filter(path => !existsSync(path));
    if (absent.length) {
      missing.push(...absent);
      log("SNAP", ...labels, file, "MISSING", ...absent);
      continue;
    }
    const [a, b] = paths.map(path => readFileSync(path, "utf8"));
    const diff = a === b ? [] : differences(JSON.parse(a!), JSON.parse(b!));
    log("SNAP", ...labels, file, ...(diff.length ? ["DIFFERENT", ...diff] : ["SAME"]));
  }
  expect(missing).toEqual([]);
}, 120_000);

it.skipIf(offline || comparing !== undefined)("measures three tries, records the inspector and counts work on a fourth try", async () => {
  mkdirSync(folder(label), { recursive: true });
  const failures: string[] = [];
  const results = new Map<Press, Result[]>();
  // A later group can still fail its START comparison. Publish no measurements
  // at all in that case, including those from an earlier page.
  const output: [string,...unknown[]][] = [];
  function report(kind: string, ...fields: unknown[]) {
    if (marks) output.push([kind,...fields]);
    else log(kind,...fields);
  }
  for (let i = 0; i < 4; i++) for (const group of groups) {
    const work = i === 3;
    const opened = await open(size, work);
    if (!opened) throw new Error("Could not open " + size);
    const { editor, s } = opened;
    let ignore: string[] = [];
    try {
      for (const press of group) {
        const action = await limit(prepare(s, press, work ? 0 : i), press === 3 ? 65_000 : 35_000);
        const file = state(press,i,"START");
        if (marks && press === group[0]) ignore = await checkMarks(editor,file,!work);
        else if (!work) await snapshot(editor,file,ignore);
        if (work) {
          const counted = await countWork(s,press,action);
          report("WORK", label, size, press, i+1, ...counted.fields, action.label, counted.status);
          if (!counted.status.startsWith("draft=")) failures.push([press,i+1,counted.status].join("/"));
          continue;
        }
        const result = await measure(s, press, action);
        report("SPEED", label, size, press, i + 1, ...fields(result), action.label, result.status);
        await snapshot(editor, state(press, i, "AFTER"), ignore);
        if (!result.status.startsWith("draft=")) failures.push([press, i + 1, result.status].join("/"));
        const rows = results.get(press) ?? [];
        rows.push(result);
        results.set(press, rows);
      }
    } catch (e) {
      failures.push([group.join("+"), i + 1, reason(e)].join("/"));
      log("UNAVAILABLE", label, size, failures.at(-1));
      if (marks) throw e;
    } finally { await editor.stop(); }
  }
  for (const row of output) log(...row);
  for (const [press, rows] of results) {
    const median = (metric: "gap1" | "sum") => rows.map(row => row[metric]).sort((a,b) => a-b)[1];
    log("MEDIAN", label, size, press, "n=" + rows.length, "gap1=" + median("gap1"), "sum=" + median("sum"));
  }
  expect(failures).toEqual([]);
}, 45 * 60_000);
