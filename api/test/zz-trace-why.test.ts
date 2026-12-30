// Throwaway SMALL comparison. TRACE_SET=BASE|C2|LIVE (LIVE uses the overlaid src).
// The fixture, C2 repair and trusted controls are private to zz-jk-why; keep
// their relevant parts here so importing a test never registers other runs.
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { join } from "node:path";
import { frameElementCss } from "../src/admin/leadgen/studio/frame-element";
import { list, parse } from "postcss";
import admin from "../src/admin/router";
import { builderStyles } from "../src/admin/leadgen/builder-design";
import { sectionViewCss } from "../src/admin/leadgen/studio/section-view";
import { inspectorLayoutScript, inspectorLayoutStyles } from "../src/admin/leadgen/inspector/layout";
import { clearTimeout, setTimeout } from "node:timers";
import type { CDPSession, Locator, Page, Request } from "playwright";
import { afterAll, expect, it, vi } from "vitest";
import { startEditor, type Editor } from "./helpers/dyn-look-p05-editor";
import { ready } from "./helpers/page-ready";

vi.hoisted(() => { vi.stubGlobal("__LG_DYN_LANES_OFF__", false); });
afterAll(() => { vi.unstubAllGlobals(); });

const whole = 25 * 60_000;
const deadline = Date.now() + whole - 15_000;
const remaining = () => Math.max(1, deadline - Date.now());
type Mode = "BASE" | "C2" | "LIVE";
const requested = process.env.TRACE_SET ?? (process.env.SEEN_AS === "live" ? "LIVE" : "BASE");
if (requested !== "BASE" && requested !== "C2" && requested !== "LIVE") throw new Error("Expected TRACE_SET=BASE, C2 or LIVE");
const mode: Mode = requested;
const live = mode === "LIVE";
if (!live && process.env.SEEN_AS === "live") throw new Error("Use TRACE_SET=LIVE for live source");
const prefix = process.env.TRACE_NAME ?? (live ? "live" : (process.env.SEEN_AS ?? "release"));
function log(kind: string, ...fields: unknown[]) {
  process.stdout.write([prefix + " " + kind, mode, ...fields].map(x => String(x).replace(/[\r\n]+/g, " ")).join(" | ") + "\n");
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

function swap(text: string, from: string, to: string) {
  if (!text.includes(from)) throw new Error("Missing source " + from.slice(0,90));
  return text.replaceAll(from, () => to);
}

// C excluded the fold itself via closest('details:not([open])'). In particular
// the painted(previousSibling) test at layout.ts:1039 never set data-after-setting
// on closed folds. panel-pieces.ts:27 assigns 6px per such boundary. Email
// loses Size and Shadow (after open Border), Choice loses Colour (after Size).
// Keep structural tests live (including empty -> populated). Defer row work
// until reveal. The existing MutationObserver processes open/hidden before
// paint. Include changes to the other visibility flags in the same delivery.
function repairedC() {
  let script = swap(inspectorLayoutScript, "'hidden','open','style'",
    "'hidden','open','aria-hidden','data-insp-off','data-insp-empty','data-studio-blank','style'");
  // filled() and hasSetting() decide what can open. They must also see rows
  // that were empty on the previous pass, including controls in inactive tabs.
  for (const prefix of ["[data-insp-control]:not([data-insp-control$=", "details[data-insp-group],details[data-part-fold]"]) {
    script = swap(script, "scan(entry, '" + prefix, "entry.querySelectorAll('" + prefix);
  }
  return swap(script, "if (context.closest(concealed)) return false;", `if (el.matches('details')) context = el.parentElement;
        if (el.matches('details > summary')) context = el.parentElement.parentElement;
        if (context.closest(concealed)) return false;`);
}

// Only C2 replaces the inline layout script. No CSS or DOM changes.
async function withEmission<T>(path: string, load: () => Promise<T>) {
  const request = admin.request.bind(admin);
  let patched = false, error: unknown;
  const spy = vi.spyOn(admin, "request").mockImplementation(async (...args) => {
    const res = await request(...args);
    if (args[0] !== path) return res;
    try {
      const body = swap(await res.text(), inspectorLayoutScript, repairedC());
      patched = true;
      const headers = new Headers(res.headers);
      headers.delete("content-length");
      return new Response(body, { status: res.status, headers });
    } catch (e) {
      error = e;
      return new Response("Variant failed", { status: 500 });
    }
  });
  try {
    const result = await load();
    if (error) throw error;
    if (!patched) throw new Error("Missed edit response " + path);
    return result;
  } finally { spy.mockRestore(); }
}

const size = "SMALL";
const email = "part-email", choice = "part-choice", headline = "part-headline";
const core = [headline, "part-text", choice, email, "part-button"];
function section(editor: Editor, mode: Mode) {
  const ids: Record<string, string> = {};
  const components = core.map(entry => {
    const node = editor.part(entry);
    ids[entry] = node.question_id;
    delete node.look;
    delete node.layout;
    delete node.design_overrides;
    node.props = entry === "part-text" ? { role: "body", text: "Choose a trail." }
      : entry === "part-button" ? { label: "Continue" } : {};
    if (entry === choice) node.choices = ["Mist", "Pine", "Fern", "Brook"].map((label, i) => ({
      label, value: "option_" + (i + 1), analytics_id: "option_" + (i + 1),
    }));
    return node;
  });
  editor.db.prepare("UPDATE leadgen_sections SET content_json = ? WHERE public_id = ?")
    .run(JSON.stringify({ components }), editor.ids.sections[email]!);
  return { page: editor.page, mode, ids, count: components.length };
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

async function open(mode: Mode) {
  for (const route of ["outline", "studio"]) {
    const end = Math.min(deadline, Date.now() + 60_000);
    if (remaining() < 5000) throw new Error("25 minute limit");
    const starting = startEditor();
    let editor: Editor;
    try { editor = await limit(starting, 60_000); }
    catch (e) {
      log("OPEN FAILED", mode, size, route, reason(e));
      void starting.then(late => late.stop()).catch(() => {});
      if (/browserType.launch|Executable doesn't exist/.test(String(e))) throw e;
      continue;
    }
    const { page, ids } = editor;
    scriptSources.clear();
    page.on("response", response => {
      if (response.request().resourceType() === "script" && response.ok())
        scriptSources.set(response.url(), response.text().then(text => text.split(/\r?\n/)).catch(() => []));
    });
    const pending: Request[] = [];
    const track = (r: Request) => {
      const path = new URL(r.url()).pathname;
      if (path.endsWith("/looks/plan") || path.endsWith("/quotes/" + ids.quote)) pending.push(r);
    };
    page.on("request", track);
    page.setDefaultTimeout(15_000);
    page.setDefaultNavigationTimeout(60_000);
    try {
      const s = section(editor, mode);
      await limit((async () => {
        if (!live) await page.addInitScript(name => {
          const w = globalThis as any;
          if (w.top === w) w.__TIDY_SWITCH__ = name;
        }, mode === "C2" ? "C" : "BASE");
        await page.setViewportSize({ width: 1280, height: 1000 });
        const path = `/admin/leadgen/sections/${ids.sections[email]}/edit?quote_id=${ids.quote}`;
        const load = () => page.goto("https://studio.test" + path, {
          waitUntil: route === "outline" ? "load" : "domcontentloaded",
        });
        const response = await (mode === "C2" ? withEmission(path, load) : load());
        if (!response?.ok()) throw new Error("edit response failed");
        documentLines = (await response.text()).split("\n");
        scriptSources.set(response.url(), Promise.resolve(documentLines));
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
      if (!live && !await page.evaluate(name => {
        const probe = (globalThis as any).__TIDY_PROBE__;
        return probe?.mode === name && probe.removedRules === 0;
      }, mode === "C2" ? "C" : "BASE")) throw new Error("unexpected switch or removed rules");
      log("OPENED", size, route, s.count + " parts", "1280x1000");
      return { editor, s };
    } catch (e) {
      log("OPEN FAILED", mode, size, route, reason(e));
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
  const { page, mode } = s;
  const where = [mode, size, press, i + 1];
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

type Press = 1 | 2 | 3;
type Action = { entry: string; label: string; value?: string; event: "pointerdown" | "keydown"; run(): Promise<void> };
const colours = ["#C2185B", "#27836A"];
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
  // a79bca325 has the original colour control. Its reset is Theme
  // (zz-tidy-why), either a visible choice bar or a native select.
  const input = await picker(style).locator('option[value="input"]').count() ? "input" : undefined;
  if (input) await role(style, input);
  const { row, selector } = await reveal(style, live ? [merged,original] : [merged], input);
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

type Pass = "plain" | "timeline" | "selectors" | "triggers";
const mark = "SMALL-trusted-input";
const windows = [1500, 5000];

// The first trusted input, not the round trip to Node, starts both clocks.
// No geometry reads, polling of the draft or wrapping of DOM methods.
function arm({ event, id, marker, press }: { event: string; id: string; marker: string; press: Press }) {
  const w = globalThis as any, api = w.__LG_INSPECTOR__;
  const now = () => w.performance.now() as number;
  function draft() {
    const node = api.studio.selected();
    if (node?.question_id !== id) throw new Error("lost selection");
    const edit = api.collect(node), part = edit.changed ? edit.record : node;
    if (press === 3) return JSON.stringify([part.props?.dyn?.choice_look?.min_height,part.look?.answer_card?.["size.min_height"]]);
    return JSON.stringify([part.look?.input?.["box.border.colour"],
      part.props?.dyn?.field_appearance?.border_colour, part.design_overrides?.border_color]);
  }
  const before = draft(), frames: number[] = [], tasks: number[][] = [];
  let start = -1, raf = 0, timer = 0;
  let finish!: () => void;
  const finished = new Promise<void>(resolve => { finish = resolve; });
  function tally(entries: any[]) {
    for (const e of entries) tasks.push([e.startTime, e.duration]);
  }
  const observer = marker ? null : new w.PerformanceObserver((list: any) => tally(list.getEntries()));
  observer?.observe({ type: "longtask" });
  function tick() {
    frames.push(now() - start);
    raf = w.requestAnimationFrame(tick);
  }
  function begin(e: any) {
    if (!e.isTrusted || start >= 0) return;
    start = now();
    if (marker) w.performance.mark(marker);
    else raf = w.requestAnimationFrame(tick);
    timer = w.setTimeout(finish, 5000);
  }
  w.addEventListener(event, begin, true);
  return {
    async read() {
      if (start < 0) throw new Error("no trusted " + event);
      await finished;
      if (observer) tally(observer.takeRecords());
      return { frames, tasks: tasks.map(([t, d]) => [t! - start, d!] as const), changed: draft() !== before };
    },
    stop() {
      w.removeEventListener(event, begin, true);
      w.cancelAnimationFrame(raf);
      w.clearTimeout(timer);
      observer?.disconnect();
      finish();
    },
  };
}

function speed(frames: number[], tasks: (readonly [number, number])[], end: number) {
  let last = 0, gap = 0;
  for (const t of [...frames, end]) {
    gap = Math.max(gap, Math.min(end, t) - last);
    if (t >= end) break;
    last = t;
  }
  const lengths = tasks.map(([t, d]) => Math.min(t+d, end) - Math.max(t, 0)).filter(d => d > 0);
  return { gap, count: lengths.length, max: Math.max(0, ...lengths), sum: lengths.reduce((a,b) => a+b, 0) };
}

// Names are from the installed 147.0.7727.15 DevTools frontend. In particular,
// selector_stats.selector_timings needs blink.debug AND invalidationTracking.
// The CPU profile carries sampleTraceId -> node links on recent Chromium.
const base = ["devtools.timeline", "disabled-by-default-devtools.timeline",
  "disabled-by-default-devtools.timeline.invalidationTracking", "blink.user_timing"];
const categories = {
  timeline: [...base, "disabled-by-default-devtools.timeline.stack", "toplevel", "v8", "v8.execute",
    "disabled-by-default-v8.cpu_profiler"],
  triggers: base,
  selectors: [...base, "disabled-by-default-blink.debug"],
};
type Data = Record<string, any>;
type Ev = { name: string; pid: number; tid: number; ts: number; dur?: number; ph?: string;
  cat?: string; args?: Data; id?: string };
const data = (e: Ev): Data => e.args?.beginData ?? e.args?.data ?? e.args ?? {};
const until = (e: Ev) => e.ts + (e.dur ?? 0);
const styleNames = ["UpdateLayoutTree", "RecalcStyle", "RecalculateStyles"];
const invalidations = ["StyleRecalcInvalidationTracking", "ScheduleStyleInvalidationTracking",
  "StyleInvalidatorInvalidationTracking", "LayoutInvalidationTracking"];
const tasks = ["RunTask", "ThreadControllerImpl::RunTask", "ThreadControllerImpl::DoWork", "TaskQueueManager::ProcessTaskFromWorkQueue"];
const expected = [...styleNames, "Layout", "SelectorStats", ...invalidations, "ScheduleStyleRecalculation",
  "InvalidateLayout", ...tasks, "FunctionCall", "Profile", "ProfileChunk"];
const ms = (us: number) => (us / 1000).toFixed(3);
type Report = (kind: string, ...fields: unknown[]) => void;

class TraceLoss extends Error {}
async function record(cdp: CDPSession, pass: keyof typeof categories, run: () => Promise<void>, print: Report, retry: boolean) {
  const events: Ev[] = [], names = new Map<string,string>();
  const { categories: available } = await cdp.send("Tracing.getCategories");
  const includedCategories = categories[pass];
  print("CATEGORIES", includedCategories.join(","), "unlisted="+includedCategories.filter(k => !available.includes(k)).join(","));
  function collect({ value }: { value: unknown[] }) {
    for (const e of value as Ev[]) {
      names.set(e.name, e.cat ?? "?");
      // One press in memory. Discard unrelated categories and large payloads
      // immediately, particularly in the slow selector pass.
      if (e.name === mark || (pass === "triggers" ? e.name?.startsWith("SMALL-write-") ||
          e.name === invalidations[0] || styleNames.includes(e.name) || e.ph === "B" || e.ph === "E" :
          pass === "selectors" ? e.name === "SelectorStats" :
          expected.includes(e.name) || e.ph === "B" || e.ph === "E" || kind(e.name))) events.push(e);
    }
  }
  cdp.on("Tracing.dataCollected", collect);
  try {
    await cdp.send("Tracing.start", { transferMode: "ReportEvents",
      traceConfig: { traceBufferSizeInKb:(retry ? 512 : 200)*1024, includedCategories, excludedCategories: ["*"], recordMode: "recordUntilFull" } });
    let lost = false;
    let failure: unknown;
    try { await run(); }
    catch (e) { failure = e; }
    finally {
      const done = new Promise<boolean>(resolve => cdp.once("Tracing.tracingComplete", e => resolve(e.dataLossOccurred)));
      await cdp.send("Tracing.end");
      lost = await done;
    }
    print("EVENTS", expected.filter(k => names.has(k)).map(k => k+"@"+names.get(k)).join(" "), "dataLoss="+lost);
    const anchor = events.find(e => e.name === mark);
    if (!anchor || lost) {
      print("UNUSABLE", !anchor ? "missing trusted input mark" : "trace buffer loss", "observed="+[...names.keys()].sort().join(","));
      throw new TraceLoss(lost ? "trace buffer loss" : "missing trusted input mark");
    }
    if (failure) throw failure;
    return { anchor, events, names: [...names.keys()].sort() };
  } finally { cdp.off("Tracing.dataCollected", collect); }
}

type Trace = Awaited<ReturnType<typeof record>>;
function mainThread({ events, anchor }: Trace) {
  const main: Ev[] = [], stack: Ev[] = [];
  // Pair B/E in thread order before sorting X events, which can arrive late.
  for (const e of events) {
    if (e.pid !== anchor.pid || e.tid !== anchor.tid) continue;
    if (e.ph === "B") stack.push(e);
    else if (e.ph === "E") {
      const start = stack.pop();
      if (start) main.push({ ...start, dur: e.ts-start.ts, args: { ...start.args, ...e.args } });
    } else main.push(e);
  }
  return main.sort((a,b) => a.ts-b.ts || until(b)-until(a));
}

// Locate definitions in the source actually under test (including an overlay).
// Inline scripts have document positions. Use nearby emitted lines to resolve
// duplicate function names. Keep ambiguous results explicit.
let documentLines: string[] = [];
const scriptSources = new Map<string,Promise<string[]>>();
const sourceLines = new Map<string,string[]>();
type Def = { file: string; line: number; column: number; lines: string[] };
const defs = new Map<string, Def[]>(), cssFiles = new Map<string, Set<string>>();
const cssKey = (s: string) => s.replace(/["']/g,"").replace(/\s*([>+~,=])\s*/g,"$1")
  .replace(/\(\s+/g,"(").replace(/\s+\)/g,")").replace(/\s+/g," ").trim();
function addCss(selector: string, file: string) {
  for (const text of [selector, ...list.comma(selector)]) {
    const key = cssKey(text);
    if (!cssFiles.has(key)) cssFiles.set(key, new Set());
    cssFiles.get(key)!.add(file);
  }
}
function indexSources() {
  if (defs.size) return;
  const root = fileURLToPath(new URL("../src/", import.meta.url));
  for (const dir of ["admin", "public/leadgen", "leadgen"]) {
    for (const path of readdirSync(join(root,dir), { recursive: true, encoding:"utf8" })) {
      if (!/\.(ts|css)$/.test(path) || /\.(generated|bundle)\.ts$/.test(path)) continue;
      const file = join(dir,path), lines = readFileSync(join(root,file),"utf8").split("\n");
      lines.forEach((text,i) => {
        if (text.length > 16000) return;
        for (const m of text.matchAll(/\bfunction\s+([\w$]+)\s*\(|\b([\w$]+)\s*[:=]\s*(?:async\s+)?(?:function\s*\(|\([^)]*\)\s*=>)/g)) {
          const name = (m[1] ?? m[2])!;
          if (!defs.has(name)) defs.set(name, []);
          defs.get(name)!.push({ file, line:i+1, column:m.index!+1, lines });
        }
        // Literal CSS in other modules, including the editor shell.
        for (const m of text.matchAll(/(?:^|[}\x60])\s*([.#a-z*:\[][^{}`]+)\{[^{}]*:[^{}]*\}/g)) {
          if (!m[1]!.includes("function ")) addCss(m[1]!, file);
        }
      });
    }
  }
  // Index expanded template expressions and selector lists as Blink sees them.
  for (const [file, css] of [
    ["builder-design.ts",builderStyles], ["studio/section-view.ts",sectionViewCss],
    ["inspector/layout.ts",inspectorLayoutStyles], ["studio/frame-element.ts",frameElementCss],
  ] as const) {
    parse(css).walkRules(rule => {
      const panel = file === "builder-design.ts" && rule.selector.startsWith("[data-builder] :is(#lg-quote-editor .lg-tpl2-right .lg-el-fold,");
      addCss(rule.selector, "admin/leadgen/"+(panel ? "panel-pieces.ts" : file));
    });
  }
}
function own(f: Data | undefined): string | undefined {
  if (!f) return;
  const name = String(f.functionName || f.name || "").split(".").at(-1)!;
  if (!/^[\w$]+$/.test(name)) return;
  const url = String(f.url ?? "");
  if (url && !/^(https:\/\/studio\.test\/|about:srcdoc|\/|.*\.ts$)/.test(url)) return;
  let matches = defs.get(name) ?? [];
  if (!matches.length && !url.startsWith("https://studio.test/")) return;
  const line = Number(f.lineNumber ?? -1) + (f.profile ? 1 : 0);
  const column = Number(f.columnNumber ?? -1) + (f.profile ? 1 : 0);
  if (matches.length > 1 && line > 0) {
    const nearby = documentLines.slice(Math.max(0,line-3), line+2).map(s => s.trim()).filter(s => s.length > 12);
    const scores = matches.map(d => {
      const context = d.lines.slice(d.line-1,d.line+20).join("\n");
      return nearby.filter(s => context.includes(s)).length;
    });
    const high = Math.max(...scores);
    matches = matches.filter((_,i) => scores[i] === high);
  }
  const source = matches.length === 1 ? matches.map(d => d.file+":"+d.line+":"+d.column)[0]
    : matches.length ? "ambiguous("+matches.slice(0,3).map(d => d.file+":"+d.line).join(",")+")" : "unmapped";
  return name+" edit:"+line+":"+column+" -> "+source;
}

function location(f: Data) {
  const url = String(f.url ?? "");
  const lines = sourceLines.get(url);
  const label = own(f);
  if (!label && !(lines && url.startsWith("https://studio.test/"))) return;
  const line = Number(f.lineNumber ?? -1) + (f.profile ? 1 : 0);
  const column = Number(f.columnNumber ?? -1) + (f.profile ? 1 : 0);
  const name = f.functionName || f.name || "(anonymous)";
  const file = url.replace(/^https:\/\/studio\.test/, "") || "(no URL)";
  let snippet = "";
  if (lines && line > 0 && column > 0 && lines[line-1] != null) {
    snippet = lines[line-1]!.slice(column-1,column+79);
    for (let i=line; snippet.length < 80 && i < lines.length; i++)
      snippet += " "+lines[i]!.slice(0,79-snippet.length);
  }
  return name+" "+file+":"+line+":"+column+(snippet ? " "+snippet : "")+
    (label && !lines ? " -> "+label.split(" -> ")[1] : "");
}

// ProfileChunk events may be emitted on a different thread. Join to the
// renderer Profile by id and pid. Parent links and trace_ids span chunks.
function cpu(trace: Trace, main: Ev[]) {
  const nodes = new Map<number, Data>(), links = new Map<string, number>();
  const samples: { ts: number; id: number }[] = [];
  const profile = main.find(e => e.name === "Profile");
  let clock = profile?.ts ?? 0;
  for (const e of trace.events) {
    if (!profile || e.pid !== profile.pid || e.id !== profile.id || e.name !== "ProfileChunk") continue;
    const chunk = data(e), p = chunk.cpuProfile;
    if (!p) continue;
    for (const node of p.nodes ?? []) nodes.set(node.id, node);
    for (const [key,value] of Object.entries(p.trace_ids ?? {})) links.set(key, Number(value));
    for (const [i,id] of (p.samples ?? []).entries()) {
      clock += chunk.timeDeltas?.[i] ?? 0;
      samples.push({ ts: clock, id });
    }
  }
  samples.sort((a,b) => a.ts-b.ts);
  const cache = new Map<number,string[]>();
  function stack(id?: number): string[] {
    if (!id) return [];
    if (cache.has(id)) return cache.get(id)!;
    const labels = new Set<string>();
    for (let n = nodes.get(id); n; n = nodes.get(n.parent)) {
      const label = own({ ...n.callFrame, profile:true });
      if (label) labels.add(label);
    }
    const result = [...labels];
    cache.set(id,result);
    return result;
  }
  function frames(e: Ev): Data[] {
    const d = data(e);
    const frames = d.stackTrace ?? e.args?.stackTrace ?? e.args?.data?.stackTrace;
    return Array.isArray(frames) ? frames : frames?.callFrames ?? [];
  }
  function sampleId(e: Ev) {
    return data(e).sampleTraceId ?? e.args?.sampleTraceId ?? e.args?.data?.sampleTraceId;
  }
  function caller(e: Ev, detail = false) {
    for (const f of frames(e)) {
      const label = detail ? location(f) : own(f);
      if (label) return label;
    }
    const id = links.get(String(sampleId(e)));
    if (!detail) return stack(id)[0];
    for (let n = id && nodes.get(id); n; n = nodes.get(n.parent)) {
      const label = location({ ...n.callFrame, profile:true });
      if (label) return label;
    }
  }
  return { samples, stack, caller, hasStack:(e: Ev) => frames(e).length > 0 || sampleId(e) != null };
}

function selectors(events: Ev[], print: Report, missing: Report) {
  type Row = { selector: string; sheet: string; us: number; attempts: number; matches: number };
  const rows = new Map<string, Row>();
  let total = 0, attempts = 0, matches = 0;
  for (const e of events) {
    if (e.name !== "SelectorStats") continue;
    const stats = e.args?.selector_stats ?? data(e);
    for (const t of stats.selector_timings ?? stats.selectorTimings ?? []) {
      const us = Number(t["elapsed (us)"] ?? t.elapsedUs);
      if (!t.selector || !Number.isFinite(us)) continue;
      const selector = String(t.selector), sheet = String(t.style_sheet_id ?? t.styleSheetId ?? "?");
      const key = sheet+"\n"+selector;
      const row = rows.get(key) ?? { selector, sheet, us:0, attempts:0, matches:0 };
      const a = Number(t.match_attempts ?? t.matchAttempts ?? 0), m = Number(t.match_count ?? t.matchCount ?? 0);
      total += us; attempts += a; matches += m;
      row.us += us; row.attempts += a; row.matches += m;
      rows.set(key,row);
    }
  }
  if (!rows.size) return missing("SELECTORS", "SelectorStats.selector_stats.selector_timings");
  const top = [...rows.values()].sort((a,b) => b.us-a.us).slice(0,40);
  print("SELECTORS","ms","attempts","matches","file","selector");
  for (const r of top) {
    const files = cssFiles.get(cssKey(r.selector));
    print("SELECTORS", ms(r.us), r.attempts, r.matches, files ? [...files].join(",") : "unmapped sheet "+r.sheet, r.selector);
  }
  print("SELECTORS","TOTAL",ms(total),attempts,matches,"selectors="+rows.size,"top40 ms="+ms(top.reduce((s,r) => s+r.us,0)));
}

function causes(events: Ev[], print: Report, missing: Report) {
  const rows = new Map<string,{ count:number; nodes:Set<number> }>();
  const scheduled = new Map<string, Set<string>>();
  const all = new Set<number>(), hasNodes = new Set<number>();
  let count = 0, hasCount = 0;
  for (const e of events) {
    if (!invalidations.includes(e.name)) continue;
    const d = data(e);
    const reason = d.reason || e.name.replace("InvalidationTracking", "");
    let change = d.changedClass ? "."+d.changedClass : d.changedAttribute ? "@"+d.changedAttribute :
      d.changedPseudo ? ":"+d.changedPseudo : d.changedId ? "#id" : d.extraData || d.selectorPart || "";
    // A scheduled set and its eventual hits are different kinds of events.
    // Retain the set link when Blink supplies it. Never infer :has from a
    // coincident mutation, or expand a subtree into an invented node count.
    const id = (key: unknown) => d.frame+"/"+key;
    if (change && d.invalidationSet != null) {
      const key = id(d.invalidationSet);
      if (!scheduled.has(key)) scheduled.set(key,new Set());
      scheduled.get(key)!.add(change);
    }
    if (!change && Array.isArray(d.invalidationList)) {
      const linked = new Set<string>();
      for (const set of d.invalidationList)
        for (const item of scheduled.get(id(set.id ?? set.invalidationSet)) ?? []) linked.add(item);
      if (linked.size) change = [...linked].sort().join(",");
    }
    const tag = String(d.nodeName ?? "").match(/^<?([#\w:-]+)/)?.[1]?.toLowerCase() ?? "?";
    const has = /:has\b/i.test(reason+" "+change) ||
      d.selectors?.some((s: Data) => /:has\(/.test(s.selector));
    const key = [has ? ":has" : "-", reason, change || "-", tag, e.name.replace("InvalidationTracking","")].join(" | ");
    const row = rows.get(key) ?? { count:0, nodes:new Set<number>() };
    count++; row.count++;
    if (has) hasCount++;
    if (d.nodeId) {
      row.nodes.add(d.nodeId); all.add(d.nodeId);
      if (has) hasNodes.add(d.nodeId);
    }
    rows.set(key,row);
  }
  if (!count) return missing("CAUSES", invalidations.join("/"));
  print("CAUSES","events","unique nodes","has","reason","change","kind","stage");
  for (const [key,r] of [...rows].sort((a,b) => b[1].count-a[1].count).slice(0,40))
    print("CAUSES",r.count,r.nodes.size || "?",key);
  print("CAUSES","TOTAL",count,all.size,"groups="+rows.size,":has events="+hasCount,":has nodes="+hasNodes.size);
}

const blank = () => ({ script:0, style:0, layout:0, paint:0, other:0 });
type Split = ReturnType<typeof blank>;
const split = (s: Split) => Object.values(s).map(ms).join(" | ");
const scriptEvents = ["FunctionCall","EvaluateScript","EvaluateModule","RunMicrotasks","V8.Execute","v8.callFunction","JSFrame"];
const triggers = ["EventDispatch","TimerFire","FireAnimationFrame","FireIdleCallback","RunMicrotasks",
  "FireAnimationFrame::callback","XHRLoad","XHRReadyStateChange","ResourceReceiveResponse","ParseHTML",
  "BeginMainThreadFrame","UpdateLayerTree","ScheduleStyleRecalculation","AnimationFrame::Render","RunPostTaskCallback"];
function kind(name: string): keyof Split | undefined {
  if (styleNames.includes(name)) return "style";
  if (name === "Layout") return "layout";
  if (["PrePaint","Paint","PaintImage","CompositeLayers","Layerize","Commit","UpdateLayerTree","RasterTask"].includes(name)) return "paint";
  if (scriptEvents.includes(name)) return "script";
  if (tasks.includes(name) || triggers.includes(name)) return "other";
}
function trigger(e: Ev) {
  const d = data(e);
  return [e.name,d.type,d.timerId,d.functionName].filter(x => x != null).join(" ");
}
const rounds = () => ({ style:0, styleUs:0, elements:0, layout:0, layoutUs:0 });
type Round = ReturnType<typeof rounds>;
const cost = (r: Round) => r.styleUs+r.layoutUs;
type Task = { start:number; duration:number; trigger:string; split:Split };

function mutation(d: Data) {
  if (d.changedClass != null) return "class "+d.changedClass;
  if (d.changedAttribute != null) return "attribute "+d.changedAttribute;
  if (d.changedId != null) return "attribute id";
  const reason = String(d.reason ?? "");
  if (/class/i.test(reason)) return "class "+(d.extraData ?? "");
  if (/attribute/i.test(reason)) return "attribute "+(d.extraData ?? "");
  if (/text|character data/i.test(reason)) return "text";
  if (/child|node (added|removed|inserted)/i.test(reason)) return "child nodes";
  return reason || "write unknown";
}

const frameOf = (e: Ev) => String(data(e).frame ?? e.args?.frame ?? e.args?.data?.frame ?? "?");
// Consume only the latest preceding signal for this frame and kind. A
// stackless signal supersedes older writes. Ignore hits inside the flush.
function precedingWrites(main: Ev[]) {
  const pending = new Map<string,Ev>(), busyUntil = new Map<string,number>();
  const writers = new Map<Ev,Ev>();
  for (const e of main) {
    const round = styleNames.includes(e.name) || e.name === "Layout";
    if (!round && !invalidations.includes(e.name) && e.name !== "ScheduleStyleRecalculation" &&
        e.name !== "InvalidateLayout") continue;
    const layout = ["Layout","LayoutInvalidationTracking","InvalidateLayout"].includes(e.name);
    const key = (layout ? "layout/" : "style/")+frameOf(e);
    if (round) {
      const prior = pending.get(key);
      if (prior && prior.ts < e.ts) writers.set(e,prior);
      pending.delete(key);
      busyUntil.set(key,Math.max(busyUntil.get(key) ?? 0,until(e)));
    } else if (e.ts >= (busyUntil.get(key) ?? 0)) pending.set(key,e);
  }
  return writers;
}

function writerReader(writers: Map<Ev,Ev>, profile: ReturnType<typeof cpu>, print: Report) {
  const table = "WRITER, READER";
  const groups = () => ({ "read after own write":rounds(), "read after other cause (writer unknown)":rounds(),
    "unforced (frame)":rounds() });
  const frames = new Map<string,ReturnType<typeof groups>>([["ALL",groups()]]);
  const pairs = new Map<string,{ writer:string; reader:string; count:number; us:number; elements:number }>();
  function add(e: Ev, kind: "style" | "layout", forced: boolean, us: number, elements: number) {
    const prior = writers.get(e);
    const site = forced && prior ? profile.caller(prior,true) : undefined;
    const group = !forced ? "unforced (frame)" : site ? "read after own write" : "read after other cause (writer unknown)";
    const frame = frameOf(e);
    if (!frames.has(frame)) frames.set(frame,groups());
    for (const id of ["ALL",frame]) {
      const row = frames.get(id)![group];
      row[kind]++;
      row[kind === "style" ? "styleUs" : "layoutUs"] += us;
    }
    if (!forced) return;
    const writer = (site ?? "writer unknown")+(prior ? " ["+mutation(data(prior))+"]" : "");
    const reader = profile.caller(e,true) ?? "reader unknown";
    const key = writer+"\n"+reader;
    const pair = pairs.get(key) ?? { writer, reader, count:0, us:0, elements:0 };
    pair.count++; pair.us += us; pair.elements += elements;
    pairs.set(key,pair);
  }
  function report() {
    print(table,"frame","cause","rounds","ms","style n","style ms","layout n","layout ms");
    for (const [frame,rows] of frames) for (const [cause,r] of Object.entries(rows))
      print(table,frame,cause,r.style+r.layout,ms(cost(r)),r.style,ms(r.styleUs),r.layout,ms(r.layoutUs));
    print(table,"writer","reader","rounds","ms","elements");
    for (const p of [...pairs.values()].sort((a,b) => b.us-a.us).slice(0,30))
      print(table,p.writer,p.reader,p.count,ms(p.us),p.elements);
  }
  return { add,report };
}

// Sweep exclusive time on one renderer thread. Keep the pre-press ancestors
// for attribution, but charge only the intersection with this window.
function timeline(events: Ev[], start: number, end: number, profile: ReturnType<typeof cpu>, print: Report, missing: Report,
  pairs: ReturnType<typeof writerReader>) {
  const total = blank(), longest: Task[] = [], forced = new Map<string,Round>(), unforced = rounds();
  const functions = new Map<string,{ self:number; total:number }>();
  const taskName = tasks.find(name => events.some(e => e.name === name && e.dur));
  const active: Ev[] = [];
  let task: Task | undefined, taskEvent: Ev | undefined, position = start, sample = 0;
  function addScript(names: string[], elapsed: number) {
    names.forEach((name,i) => {
      const row = functions.get(name) ?? { self:0, total:0 };
      if (!i) row.self += elapsed;
      row.total += elapsed;
      functions.set(name,row);
    });
  }
  function scriptTime(from: number, to: number) {
    // Approximate sampled self/inclusive JS time only within script slices.
    // Never bill a style/layout flush to the JS function which forced it.
    while (sample < profile.samples.length && profile.samples[sample]!.ts <= from) sample++;
    if (!profile.samples.length) {
      const labels = active.slice().reverse().map(e => own(data(e))).filter((v): v is string => !!v);
      addScript([...new Set(labels)], to-from);
      return;
    }
    while (sample < profile.samples.length) {
      const point = profile.samples[sample]!;
      const left = Math.max(from,profile.samples[sample-1]?.ts ?? from);
      if (left >= to) break;
      addScript(profile.stack(point.id), Math.min(point.ts,to)-left);
      if (point.ts >= to) break;
      sample++;
    }
  }
  function advance(boundary: number) {
    while (active.length) {
      const inner = active.at(-1)!;
      const to = Math.min(boundary,until(inner));
      if (position < to && (task || !taskName)) {
        // Dispatch/timer wrappers do not supersede a more specific parent.
        const owner = active.slice().reverse().find(e => kind(e.name) !== "other");
        const bucket = owner ? kind(owner.name)! : "other";
        total[bucket] += to-position;
        if (task) task.split[bucket] += to-position;
        if (bucket === "script") scriptTime(position,to);
      }
      position = Math.max(position,to);
      if (until(inner) > boundary) break;
      active.pop();
      if (inner === taskEvent) { task = undefined; taskEvent = undefined; }
    }
    position = Math.max(position,boundary);
  }
  for (const e of events) {
    const bucket = kind(e.name);
    if (!bucket || (!e.dur && bucket !== "other")) continue;
    advance(Math.max(start,e.ts));
    if (e.name === taskName && !task && e.dur) {
      taskEvent = e;
      task = { start:e.ts-start, duration:Math.min(end,until(e))-Math.max(start,e.ts), trigger:"", split:blank() };
      longest.push(task);
    }
    if (task && !tasks.includes(e.name)) {
      if (!task.trigger) task.trigger = trigger(e);
      else if (e.name === "FunctionCall" && data(e).functionName && !task.trigger.includes(" -> ") &&
          !task.trigger.startsWith("FunctionCall")) task.trigger += " -> "+data(e).functionName;
    }
    if (bucket === "style" || bucket === "layout") {
      const caller = profile.caller(e);
      const js = active.filter(a => kind(a.name) === "script").reverse();
      const label = caller ?? js.map(a => own(data(a)) ?? profile.caller(a)).find(Boolean);
      const d = data(e);
      const byScript = !!label || !!js.length || profile.hasStack(e);
      const key = label ?? "script (unresolved)";
      const r = byScript ? forced.get(key) ?? rounds() : unforced;
      const elapsed = Math.min(end,until(e))-Math.max(start,e.ts);
      const elements = Number(e.args?.endData?.elementCount ?? d.elementCount ?? e.args?.elementCount ??
        (bucket === "layout" ? d.dirtyObjects : undefined) ?? 0);
      pairs.add(e,bucket,byScript,elapsed,elements);
      if (bucket === "style") {
        r.style++; r.styleUs += elapsed;
        r.elements += elements;
      } else { r.layout++; r.layoutUs += elapsed; }
      if (byScript) forced.set(key,r);
    }
    if (e.dur) active.push(e);
  }
  advance(end);
  if (!taskName) missing("WHERE","RunTask");
  if (Object.values(total).some(Boolean)) {
    print("WHERE","start ms","trigger","busy ms","script","style","layout","paint","other");
    print("WHERE","ALL",longest.length+" tasks",ms(Object.values(total).reduce((a,b) => a+b)),split(total));
    for (const t of longest.sort((a,b) => b.duration-a.duration).slice(0,5))
      print("WHERE",ms(t.start),t.trigger || taskName,ms(t.duration),split(t.split));
  } else missing("WHERE","task durations");
  if (forced.size || unforced.style || unforced.layout) {
    print("FORCED","style n","style ms","restyled","layout n","layout ms","caller (inclusive rounds)");
    function row(name: string, r: Round) { print("FORCED",r.style,ms(r.styleUs),r.elements,r.layout,ms(r.layoutUs),name); }
    const sorted = [...forced].sort((a,b) => cost(b[1])-cost(a[1]));
    for (const [name,r] of sorted.slice(0,40)) row(name,r);
    if (sorted.length > 40) {
      const rest = rounds();
      for (const [,r] of sorted.slice(40))
        for (const k of Object.keys(rest) as (keyof Round)[]) rest[k] += r[k];
      row("other forced callers ("+(sorted.length-40)+")",rest);
    }
    row("unforced (frame)",unforced);
  } else missing("FORCED","style/layout durations");
  if (!functions.size) return missing("SCRIPT","own JS frames");
  print("SCRIPT","self ms","total ms",profile.samples.length ? "sampled JS, by self" : "FunctionCall fallback, by self");
  for (const [name,f] of [...functions].sort((a,b) => b[1].self-a[1].self || b[1].total-a[1].total).slice(0,25))
    print("SCRIPT",ms(f.self),ms(f.total),name);
}

type Write = { change:string; target:string; stack:string };
// Only the extra triggers pass wraps DOM writes. Blink's "Affected by :has()"
// names an affected ancestor, often without any change on that node. Bracket
// native setters/methods on the trace clock and drain our own observer
// synchronously, so the stack is the writer's, never the observer callback's.
function watchWrites() {
  const w = globalThis as any;
  const writes: Record<number,Write> = {}, undo: (()=>void)[] = [];
  const observer = new w.MutationObserver(()=>{});
  observer.observe(w.document,{subtree:true,attributes:true,attributeOldValue:true,childList:true,characterData:true});
  let next = 0;
  const tag = (node:any) => String(node.localName || node.nodeName).toLowerCase();
  function describe(records:any[], fallback:string, self:any) {
    const changes = new Set<string>(), targets = new Set<string>();
    for (const r of records) {
      targets.add(tag(r.target));
      if (r.type === "attributes") {
        const name = r.attributeName;
        if (name !== "class") changes.add("attribute "+name);
        else {
          const tokens = (s:string|null) => new Set((s ?? "").split(/\s+/).filter(Boolean));
          const before = tokens(r.oldValue), after = tokens(r.target.getAttribute("class"));
          for (const c of before) if (!after.has(c)) changes.add("class -"+c);
          for (const c of after) if (!before.has(c)) changes.add("class +"+c);
          if (!changes.size) changes.add("attribute class");
        }
      } else if (r.type === "childList") {
        for (const n of r.removedNodes) changes.add("removed "+tag(n));
        for (const n of r.addedNodes) changes.add("added "+tag(n));
      } else changes.add("character data");
    }
    return { change:[...changes].join(", ") || "property "+fallback,
      target:[...targets].join(", ") || (self?.nodeName ? tag(self) : "?") };
  }
  function wrap(proto:any, names:string[]) {
    for (const key of names) {
      const desc = Object.getOwnPropertyDescriptor(proto,key);
      if (!desc?.configurable) continue;
      const field = desc.set ? "set" : "value";
      if (typeof desc[field] !== "function") continue;
      const proxy = new Proxy(desc[field],{
        apply(fn,self,args) {
          if (self?.nodeType && !self.isConnected && !args.some(x=>x?.isConnected))
            return Reflect.apply(fn,self,args);
          observer.takeRecords();
          const id = ++next;
          w.performance.mark("SMALL-write-b"+id);
          try { return Reflect.apply(fn,self,args); }
          finally {
            w.performance.mark("SMALL-write-e"+id);
            const records = observer.takeRecords();
            const stack = (new Error().stack ?? "").split("\n").slice(2)
              .filter(line=>line.includes("studio.test/") || line.includes("about:srcdoc"))
              .map(line=>line.trim().replace(/https:\/\/studio\.test\/[^)\s]*?(\:\d+:\d+\)?$)/,"edit$1"))
              .slice(0,5).join(" <- ");
            writes[id] = {...describe(records,key,self),stack:stack || "writer unknown"};
          }
        },
      });
      Object.defineProperty(proto,key,{...desc,[field]:proxy});
      undo.push(()=>Object.defineProperty(proto,key,desc));
    }
  }
  wrap(w.Node.prototype,["appendChild","removeChild","insertBefore","replaceChild","textContent","nodeValue"]);
  wrap(w.Element.prototype,["append","prepend","before","after","replaceWith","remove","replaceChildren",
    "insertAdjacentElement","insertAdjacentHTML","insertAdjacentText","innerHTML","outerHTML","className","id",
    "setAttribute","setAttributeNS","removeAttribute","removeAttributeNS","toggleAttribute"]);
  wrap(w.CharacterData.prototype,["data","remove","replaceWith","replaceData","appendData"]);
  wrap(w.DOMTokenList.prototype,["add","remove","toggle","replace","value"]);
  wrap(w.HTMLElement.prototype,["innerText","outerText","hidden","inert","tabIndex"]);
  wrap(w.CSSStyleDeclaration.prototype,["setProperty","removeProperty","cssText"]);
  for (const owner of [w.HTMLDetailsElement,w.HTMLInputElement,w.HTMLButtonElement,w.HTMLSelectElement,
    w.HTMLOptionElement,w.HTMLTextAreaElement,w.HTMLFieldSetElement])
    wrap(owner.prototype,["open","checked","disabled","selected","selectedIndex","value","required","readOnly","label","type"]);
  return { writes, stop() { observer.disconnect(); for (const restore of undo.reverse()) restore(); } };
}

// Attribute only synchronous hits within a native write. If several writes
// precede one style round, show it once per distinct row. Rows overlap,
// so their milliseconds must not be added. Never carry work across frames.
function hasTriggers(events:Ev[], writes:Record<number,Write>, start:number, end:number, print:Report) {
  const table = "HAS TRIGGERS";
  const active:number[] = [];
  type Row = Write & {events:number; rounds:number; us:number};
  const rows = new Map<string,Row>(), pending = new Map<string,Set<Row>>();
  let hits = 0, unknown = 0;
  for (const e of events) {
    const match = /^SMALL-write-([be])(\d+)$/.exec(e.name);
    if (match) {
      const id = Number(match[2]);
      if (match[1] === "b") active.push(id);
      else {
        const i = active.lastIndexOf(id);
        if (i >= 0) active.splice(i,1);
      }
      continue;
    }
    const frame = frameOf(e);
    if (styleNames.includes(e.name)) {
      const waiting = pending.get(frame);
      if (waiting && e.dur) {
        for (const row of waiting) {
          row.rounds++;
          row.us += Math.max(0,Math.min(end,until(e))-Math.max(e.ts,start));
        }
        pending.delete(frame);
      }
      continue;
    }
    if (e.name !== "StyleRecalcInvalidationTracking" || !/:has\b/i.test(String(data(e).reason))) continue;
    hits++;
    const write = writes[active.at(-1) ?? -1];
    if (!write) unknown++;
    const info = write ?? {change:"unlinked",target:"?",stack:"writer unknown"};
    const key = JSON.stringify(info);
    let row = rows.get(key);
    if (!row) { row = {...info,events:0,rounds:0,us:0}; rows.set(key,row); }
    row.events++;
    if (!pending.has(frame)) pending.set(frame,new Set());
    pending.get(frame)!.add(row);
  }
  print(table,"7","change","on","writer stack","events","following style rounds","ms (shared rounds overlap)");
  for (const r of [...rows.values()].sort((a,b)=>b.us-a.us || b.events-a.events).slice(0,30))
    print(table,r.change,r.target,r.stack,r.events,r.rounds,ms(r.us));
  print(table,"TOTAL","style :has events="+hits,"unlinked="+unknown,"groups="+rows.size);
}


function evaluate(trace: Trace, pass: keyof typeof categories, print: Report, writes:Record<number,Write> = {}) {
  const main = mainThread(trace), start = trace.anchor.ts, profile = cpu(trace,main);
  const writers = pass === "timeline" ? precedingWrites(main) : new Map<Ev,Ev>();
  for (const window of windows) {
    const end = start+window*1000;
    const events = main.filter(e => e.ts < end && (e.ts >= start || until(e) > start));
    const report: Report = (table,...fields) => print(table,window+"ms",...fields);
    const unavailable: string[] = [];
    const missing: Report = (table,...fields) => { unavailable.push(table+" "+fields.join(" ")); };
    if (pass === "triggers") hasTriggers(events,writes,start,end,report);
    else if (pass === "selectors") selectors(events,report,missing);
    else {
      for (const name of ["Layout",...invalidations.slice(0,2),"ProfileChunk"])
        if (!(name === "ProfileChunk" ? profile.samples.length : events.some(e => e.name === name))) unavailable.push(name);
      if (!events.some(e => styleNames.includes(e.name))) unavailable.push(styleNames.join("/"));
      const pairs = writerReader(writers,profile,report);
      timeline(events,start,end,profile,report,missing,pairs);
      causes(events,report,missing);
      pairs.report();
    }
    if (unavailable.length) report("MISSING",unavailable.join(", "),"observed="+trace.names.join(","));
  }
}

it("checks the SMALL trace evaluator without launching Chromium", () => {
  indexSources();
  if (mode === "C2") expect(repairedC() !== inspectorLayoutScript).toBe(true);
  expect(speed([75,410,1600],[[-5,60],[1490,200],[1600,100]],1500)).toEqual({gap:1090,count:2,max:55,sum:65});
  const event = (name: string, ts: number, dur = 0, args: Data = {}): Ev =>
    ({ name, ts, dur, args, pid:1, tid:2, ph:dur ? "X" : "I" });
  const anchor = event(mark,1000);
  const fn = (functionName: string) => ({ functionName, lineNumber:8, columnNumber:1, url:"https://studio.test/edit" });
  const stat = (t: number) => event("SelectorStats",t,0,{ selector_stats:{ selector_timings:[
    { selector:"[data-insp-root] [data-insp-empty]:has(input, select, textarea, button, dialog, [role=dialog])", "elapsed (us)":125, match_attempts:4, match_count:2, style_sheet_id:"1" },
  ] } });
  const events = [
    anchor, event("RunTask",500,10500), event("EventDispatch",600,9400,{data:{type:"keydown"}}),
    event("FunctionCall",800,8200,{data:fn("listBar")}),
    event("UpdateLayoutTree",2000,3000,{beginData:{sampleTraceId:42},endData:{elementCount:71}}),
    event("Layout",5100,1000,{ beginData:{stackTrace:[fn("gone"),fn("listBar")]} }),
    event("ScheduleStyleInvalidationTracking",11500,0,{data:{frame:"main",changedClass:"open",stackTrace:[fn("togglePanel")]}}),
    event("UpdateLayoutTree",12000,750,{beginData:{frame:"main",stackTrace:[fn("measurePanel")]},endData:{elementCount:9}}),
    event("UpdateLayoutTree",14000,250,{beginData:{frame:"main"}}),
    event("Paint",9000,1000), event("RunTask",1500500,2000), event("Layout",1500500,2000),
    event("StyleRecalcInvalidationTracking",2050,0,{data:{reason:"Affected by :has()",nodeName:"DIV.foo",nodeId:3}}),
    event("ScheduleStyleInvalidationTracking",2000,0,{data:{changedClass:"foo",nodeName:"INPUT",nodeId:4}}),
    event("Profile",100), {...event("ProfileChunk",6000000,0,{data:{cpuProfile:{nodes:[
      {id:1,callFrame:fn("listBar")},{id:2,parent:1,callFrame:fn("filled")}],
      trace_ids:{"42":2},samples:[2,1]},timeDeltas:[4900,4000]}}),tid:8},
    stat(2000), stat(1501000), {...event("RunTask",1000,35000),pid:2},
  ];
  const trace = { events,anchor,names:[...new Set(events.map(e => e.name))] };
  const lines: string[] = [], collect: Report = (...fields) => { lines.push(fields.join(" | ")); };
  const snippet = "panel.classList.add('open');".padEnd(80,"x");
  sourceLines.set("https://studio.test/edit",[...Array(7).fill(""),snippet+"cut"]);
  try { evaluate(trace,"timeline",collect); }
  finally { sourceLines.clear(); }
  evaluate(trace,"selectors",collect);
  const trigger = (t:number,frame="main")=>event("StyleRecalcInvalidationTracking",t,0,{data:{frame,reason:"Affected by :has()"}});
  evaluate({anchor,names:[],events:[
    anchor,event("SMALL-write-b1",1100),trigger(1200),trigger(1250),event("SMALL-write-e1",1300),
    event("UpdateLayoutTree",1400,3000,{beginData:{frame:"other"}}),
    event("UpdateLayoutTree",4500,750,{beginData:{frame:"main"}}),trigger(6000),
    event("UpdateLayoutTree",6500,250,{beginData:{frame:"main"}}),
  ]},"triggers",collect,{1:{change:"attribute hidden",target:"button",stack:"togglePanel <- paint"}});
  const result = lines.join("\n");
  expect(result).toContain("HAS TRIGGERS | 1500ms | attribute hidden | button | togglePanel <- paint | 2 | 1 | 0.750");
  expect(result).toContain("HAS TRIGGERS | 5000ms | unlinked | ? | writer unknown | 1 | 1 | 0.250");
  expect(result).toContain("WHERE | 1500ms | -0.500 | EventDispatch keydown -> listBar | 10.000 | 4.000 | 3.000 | 1.000 | 1.000 | 1.000");
  expect(result).toContain("FORCED | 1500ms | 1 | 3.000 | 71 | 0 | 0.000 | filled edit:9:2 -> admin/leadgen/inspector/layout.ts:");
  expect(result).toContain("1 | 1.000 | gone edit:8:1");
  expect(result).toContain("FORCED | 5000ms | 1 | 0.250 | 0 | 1 | 2.000 | unforced");
  expect(result).toContain("WRITER, READER | 1500ms | main | read after own write | 1 | 0.750");
  expect(result).toContain("WRITER, READER | 1500ms | ALL | read after other cause (writer unknown) | 2 | 4.000");
  expect(result).toContain("WRITER, READER | 1500ms | main | unforced (frame) | 1 | 0.250");
  expect(result).toContain("togglePanel /edit:8:1 "+snippet+" [class open] | measurePanel /edit:8:1 "+snippet+" | 1 | 0.750 | 9");
  expect(result).toContain("writer unknown | gone /edit:8:1");
  expect(result).toContain("SCRIPT | 1500ms | 3.000 | 4.000 | listBar");
  expect(result).toContain("CAUSES | 1500ms | 1 | 1 | :has | Affected by :has() | - | div");
  expect(result).toContain("SELECTORS | 1500ms | 0.125 | 4 | 2 | admin/leadgen/inspector/layout.ts");
  expect(result).toContain("SELECTORS | 1500ms | TOTAL | 0.125 | 4 | 2");
  expect(result).toContain("SELECTORS | 5000ms | TOTAL | 0.250 | 8 | 4");
  const paired = mainThread({anchor,names:[],events:[
    {...event("RecalcStyle",2000),ph:"B"}, {...event("",2500,0,{endData:{elementCount:5}}),ph:"E"},
  ]});
  expect(paired[0]).toMatchObject({name:"RecalcStyle",dur:500,args:{endData:{elementCount:5}}});
  evaluate({events:[anchor],anchor,names:[mark,"UnknownEvent"]},"selectors",collect);
  expect(lines.at(-1)).toContain("MISSING | 5000ms | SELECTORS");
  evaluate({events:[anchor],anchor,names:[mark,"UnknownEvent"]},"timeline",collect);
  expect(lines.at(-1)).toContain("observed="+mark+",UnknownEvent");
},30_000);

async function measure(s: Screen, pass: Pass, press: Press, trial: number, action: Action, retry:boolean, cdp?: CDPSession) {
  const print: Report = (kind,...fields) => log(kind,size,press,trial,pass,...fields);
  print("PRESS",action.label,retry ? "retry 512 MiB" : "first");
  const probe = await s.page.evaluateHandle(arm,{ event:action.event,id:s.ids[action.entry]!,press,marker:pass === "plain" ? "" : mark });
  const watcher = pass === "triggers" ? await s.page.evaluateHandle(watchWrites) : undefined;
  async function run() {
    await action.run();
    const result = await probe.evaluate(p => p.read());
    if (pass === "plain") for (const window of windows) {
      const r = speed(result.frames,result.tasks,window);
      print("SPEED",window+"ms","gap="+r.gap.toFixed(1),"long tasks="+r.count,
        "max="+r.max.toFixed(1),"sum="+r.sum.toFixed(1));
    }
    if (!result.changed) throw new Error(action.label+" draft unchanged");
  }
  try {
    if (pass === "plain") await run();
    else {
      const trace = await record(cdp!,pass,run,print,retry);
      if (pass === "timeline") {
        sourceLines.clear();
        for (const [url,lines] of scriptSources) sourceLines.set(url,await lines);
      }
      const writes = watcher ? await watcher.evaluate(x=>x.writes) : {};
      evaluate(trace,pass,print,writes);
    }
  } finally {
    await watcher?.evaluate(x=>x.stop()).catch(()=>{});
    await watcher?.dispose().catch(()=>{});
    await probe.evaluate(p => p.stop()).catch(() => {});
    await probe.dispose().catch(() => {});
  }
}

// A fresh fixture also restores the input value after a lost recording.
// Reproduce press 1 for Reset outside the trace, including its settling time.
async function attempt(pass:Pass,press:Press,i:number,retry:boolean) {
  const opening = open(mode);
  const opened = await limit(opening,remaining()).catch(error => {
    void opening.then(late => late?.editor.stop()).catch(() => {});
    throw error;
  });
  if (!opened) throw new Error("Could not open SMALL");
  const {editor,s} = opened;
  try {
    await limit((async () => {
      const browser = s.page.context().browser()!;
      log("PASS",pass,press,i+1,"Chromium "+browser.version());
      if (press === 2) {
        const colour = await prepare(s,1,i);
        await colour.run();
        await s.page.waitForTimeout(5000);
      }
      const action = await limit(prepare(s,press,i),press === 3 ? 65_000 : 35_000);
      const cdp = pass === "plain" ? undefined : await browser.newBrowserCDPSession();
      try { await limit(measure(s,pass,press,i+1,action,retry,cdp),90_000); }
      finally { await cdp?.detach().catch(()=>{}); }
      if (editor.errors.length) throw new Error(editor.errors.length+" page errors");
    })(),remaining());
  } finally { await limit(editor.stop(),5000).catch(e=>log("STOP",pass,press,i+1,reason(e))); }
}

async function repeatLoss(run:(retry:boolean)=>Promise<void>, print:Report) {
  try { await run(false); }
  catch (e) {
    if (!(e instanceof TraceLoss)) throw e;
    print("RETRY",reason(e),"512 MiB");
    await run(true);
  }
}

it("retries loss once and excludes damaged traces", async () => {
  const tries:boolean[] = [];
  for (const persistent of [true,false]) {
    const result = repeatLoss(async retry=>{
      tries.push(retry);
      if (!retry || persistent) throw new TraceLoss("loss");
    },()=>{});
    if (persistent) await expect(result).rejects.toThrow(TraceLoss);
    else await expect(result).resolves.toBeUndefined();
  }
  expect(tries).toEqual([false,true,false,true]);
});

// Explicitly empty Playwright directory is the offline Vitest load check.
const folder = process.env.PLAYWRIGHT_BROWSERS_PATH;
const offline = !!folder && folder !== "0" && existsSync(folder) && !readdirSync(folder).length;
it.skipIf(offline)("measures SMALL Border colour, Reset and Minimum answer height twice per pass", async () => {
  indexSources();
  const omitted:string[] = [], failed:string[] = [];
  for (const pass of ["plain","timeline","selectors","triggers"] as const) {
    for (let i=0; i<2; i++) for (const press of [1,2,3] as const) {
      const print:Report = (kind,...fields)=>log(kind,size,press,i+1,pass,...fields);
      try {
        await repeatLoss(async retry=>{
          if (remaining()<10_000) throw new Error("25 minute limit");
          await attempt(pass,press,i,retry);
        },print);
      } catch (e) {
        const label = [pass,press,i+1].join("/");
        (e instanceof TraceLoss ? omitted : failed).push(label);
        print("EXCLUDED",reason(e));
      }
    }
  }
  log("SUMMARY","trace loss="+(omitted.join(",") || "none"),"failed="+(failed.join(",") || "none"));
  expect(failed,"Non-trace errors after collecting all passes").toEqual([]);
},whole);
