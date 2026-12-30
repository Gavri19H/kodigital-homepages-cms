// Works on the source left by lay.sh. Compare reads files only, even with browsers installed.
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { Script } from "node:vm";
import { inspectorLayoutScript } from "../src/admin/leadgen/inspector/layout";
import { differentHereModule } from "../src/admin/leadgen/looks-copy/studio";
import { clearTimeout, setTimeout } from "node:timers";
import type { Locator, Page, Request } from "playwright";
import { afterAll, expect, it, vi } from "vitest";
import { fixture, startEditor, type Editor, type Obj } from "./helpers/dyn-look-p05-editor";
import { ready } from "./helpers/page-ready";

vi.hoisted(() => { vi.stubGlobal("__LG_DYN_LANES_OFF__", false); });
afterAll(() => { vi.unstubAllGlobals(); });

const size = process.env.SIZE ?? "SMALL";
if (size !== "SMALL" && size !== "BIG") throw new Error("SIZE must be SMALL or BIG");
const label = process.env.LABEL ?? "BASE";
const root = process.env.SNAP_DIR ?? "test-results/redraw";
const comparing = process.env.SNAP_COMPARE;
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

async function open(size: Size) {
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
        await page.goto(url, { waitUntil: route === "outline" ? "load" : "domcontentloaded" });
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

// Keep every node (including closed entries), and read style only for boxes that are drawn.
// Return one string to avoid transferring hundreds of thousands of Playwright object handles.
function panelJSON() {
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
      attrs: Object.fromEntries(el.getAttributeNames().sort().map((k: string) => [k, el.getAttribute(k)])) };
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
async function snapshot(editor: Editor, file: string) {
  const page = editor.page;
  await page.evaluate(async () => { await (globalThis as any).document.fonts.ready; });
  // A different editor frame can still have a timer. Require two identical
  // panel reads in that case. Never blur or move focus just to take a shot.
  const end = Date.now() + 20_000;
  let last: string | undefined;
  do {
    const quiet = await ready(page, { most: 2000 });
    const raw = await page.evaluate(panelJSON);
    if (quiet || raw === last) {
      writeFileSync(join(folder(label), file), normalized(raw, editor.ids));
      return;
    }
    last = raw;
  } while (Date.now() < end);
  throw new Error("Panel did not settle for " + file);
}

it("parses the page scripts and checks snapshot comparison without Chromium", () => {
  for (const script of [inspectorLayoutScript, differentHereModule.script]) new Script(script);
  for (const fn of [arm, panelJSON]) new Script("(" + fn.toString() + ")");
  const ids = { quote: "first-id", sections: { first: "section-id" }, offers: {}, funnel: "funnel-id", variant: "variant-id", theme: "theme-id" };
  const a = normalized('["first-id","section-id","lg-m07-qwerty-1"]', ids);
  const b = normalized('["second-id","section-id","lg-m07-abcdef-1"]', { ...ids, quote: "second-id" });
  expect(differences(JSON.parse(a), JSON.parse(b))).toEqual([]);
  expect(differences({ nodes: [1,2,3,4] }, { nodes: [4,3,2,1] })).toHaveLength(3);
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

const browsers = process.env.PLAYWRIGHT_BROWSERS_PATH;
const offline = !!browsers && browsers !== "0" && existsSync(browsers) && !readdirSync(browsers).length;
it.skipIf(offline || comparing !== undefined)("measures three tries and records the whole inspector", async () => {
  mkdirSync(folder(label), { recursive: true });
  const failures: string[] = [];
  const results = new Map<Press, Result[]>();
  for (let i = 0; i < 3; i++) for (const group of groups) {
    const opened = await open(size);
    if (!opened) throw new Error("Could not open " + size);
    const { editor, s } = opened;
    try {
      for (const press of group) {
        const action = await limit(prepare(s, press, i), press === 3 ? 65_000 : 35_000);
        await snapshot(editor, state(press, i, "START"));
        const result = await measure(s, press, action);
        log("SPEED", label, size, press, i + 1, ...fields(result), action.label, result.status);
        await snapshot(editor, state(press, i, "AFTER"));
        if (!result.status.startsWith("draft=")) failures.push([press, i + 1, result.status].join("/"));
        const rows = results.get(press) ?? [];
        rows.push(result);
        results.set(press, rows);
      }
    } catch (e) {
      failures.push([group.join("+"), i + 1, reason(e)].join("/"));
      log("UNAVAILABLE", label, size, failures.at(-1));
    } finally { await editor.stop(); }
  }
  for (const [press, rows] of results) {
    const median = (metric: "gap1" | "sum") => rows.map(row => row[metric]).sort((a,b) => a-b)[1];
    log("MEDIAN", label, size, press, "n=" + rows.length, "gap1=" + median("gap1"), "sum=" + median("sum"));
  }
  expect(failures).toEqual([]);
}, 45 * 60_000);
