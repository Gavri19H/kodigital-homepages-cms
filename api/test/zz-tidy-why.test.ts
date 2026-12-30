import { clearTimeout, setTimeout } from "node:timers";
import type { CDPSession, Locator, Page, Request } from "playwright";
import { afterAll, expect, it, vi } from "vitest";
import { startEditor, type Editor } from "./helpers/dyn-look-p05-editor";
import { ready } from "./helpers/page-ready";

vi.hoisted(() => { vi.stubGlobal("__LG_DYN_LANES_OFF__", false); });
afterAll(() => { vi.unstubAllGlobals(); });

const whole = 45 * 60_000;
const modes = ["BASE", "A", "C", "D", "E", "G", "H", "F", "I", "E+F", "B", "BASE-warm"] as const;
type Mode = typeof modes[number];
const prefix = process.env.SEEN_AS ?? "local";
const live = prefix === "live";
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
    const end = Date.now() + 60_000;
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
        }, mode === "BASE-warm" ? "BASE" : mode);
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
      if (live) { log("OPENED",mode,size,route,"live source"); return {editor,s}; }
      const probe = await page.evaluate(() => {
        const p = (globalThis as any).__TIDY_PROBE__;
        return p && { name: p.mode, removed: p.removedRules };
      });
      if (probe?.name !== (mode === "BASE-warm" ? "BASE" : mode) || (mode.startsWith("E") && !probe.removed))
        throw new Error("missing instrumentation or no selectors removed " + JSON.stringify(probe));
      log("OPENED", mode, size, route, "removed :has selectors=" + probe.removed, s.count + " parts", "1280x1000");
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

type Press = 1 | 2 | 3 | 4 | 7;
type Action = { entry: string; label: string; value?: string; event: "pointerdown" | "keydown"; run(): Promise<void> };
const colours = ["#C2185B", "#27836A", "#5731AD", "#B45226"];
const original = '[data-insp-control$="/style/border-colour"]';
const merged = '[data-look-key="box.border.colour"]';
async function prepare(s: Screen, press: Press, i: number): Promise<Action> {
  const { page } = s;
  const entry = press <= 2 ? email : press === 7 ? headline : choice;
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
  if (press === 7) {
    const id = "part-headline/style/alignment";
    const { row } = await reveal(style, [`[data-insp-control="${id}"]`, `[data-look-preset="${id}"]`, '[data-look-key="text.align"]']);
    const label = i === 1 ? "Left" : "Right";
    const button = row.locator(`[data-insp-option="${label}"]:visible`).or(row.getByRole("button",{name:label,exact:true})).first();
    if (await button.isVisible()) return click(button, "Headline Alignment " + label);
    const list = row.locator("select:visible").first();
    const index = await list.evaluate((el:any, word) => Array.from<any>(el.options).findIndex(o => o.label === word),label);
    if (index < 0) throw new Error("no Alignment " + label);
    return nativePick(list,index,"Headline Alignment " + label);
  }
  if (entry === choice) {
    if (press === 3) {
      const { row } = await reveal(style, ['[data-insp-control$="/minimum-answer-height"] input[type=number]'], "answer_text");
      return type(row, ["140", "162", "184"][i]!, "Answer text / Minimum answer height");
    }
    const id = "part-choice/style/answer-text-size";
    const { row, selector } = await reveal(style, [`[data-look-preset="${id}"]`, `[data-insp-control="${id}"]`], "answer_text");
    const list = row.locator("select[data-insp-list]:visible").first();
    if (await list.isVisible()) {
      const {index,label} = await list.evaluate((el:any) => {
        const label = el.selectedOptions[0]?.label === "Small" ? "Medium" : "Small";
        return {index:Array.from<any>(el.options).findIndex(o => o.label === label),label};
      });
      if (index < 0) throw new Error("no Answer text size "+label);
      return nativePick(list,index,selector+" "+label);
    }
    const small = row.getByRole("button", { name: "Small", exact: true }).first();
    const label = await small.getAttribute("aria-pressed") === "true" ? "Medium" : "Small";
    return click(row.getByRole("button", { name: label, exact: true }).first(), selector + " " + label);
  }
  const input = await picker(style).locator('option[value="input"]').count() ? "input" : undefined;
  if (input) await role(style, input);
  const { row, selector } = await reveal(style, live ? [original] : [merged, original], input);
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

type Counts = {
  times: number[]; busy: number; ownRecords: number; otherRecords: number; suppressed: number;
  spans: [number, number][]; census: number; processed: number;
  causes: Record<string,number>; callbacks: Record<string,number>;
  ownTop: Record<string,number>; otherTop: Record<string,number>; inside: Record<string,number>;
  reads: Record<string,[number,number,number]>; hits: number;
  parked: number; reused: number; rangeHits: number; made: number; removed: number; equal: number; rows: number; drawn: number;
};
type Result = {
  counts?: Counts; start: number; applied: number[];
  longTasks: [number, number][];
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
  const result: Result = { start: -1, applied: [], longTasks: [], gap1: 0, gap2: 0, draft: null, tasks: 0, max: 0, sum: 0, canvas: null, frames: 0, probe: 0, status: "" };
  let finish!: (r: Result) => void;
  const finished = new Promise<Result>(resolve => { finish = resolve; });

  // Same selected-node draft projection as the press-speed probe.
  function draft() {
    const node = studio.selected();
    if (node?.question_id !== id) return undefined;
    const edit = api.collect(node);
    const part = edit.changed ? edit.record : node;
    const props = part.props, look = part.look;
    if (press <= 2) return JSON.stringify([look?.input?.["box.border.colour"],
      props?.dyn?.field_appearance?.border_colour, part.design_overrides?.border_color]);
    if (press === 7) return JSON.stringify([part.layout?.align, look?.headline?.["text.align"], look?.slot?.["place.align"], part.design_overrides?.align]);
    if (press === 3) return JSON.stringify([props?.dyn?.choice_look?.min_height, look?.answer_card?.["size.min_height"]]);
    return JSON.stringify([props?.choice_text?.size, look?.answer_text?.["text.scale"], look?.answer_text?.["text.size"]]);
  }
  const before = draft();
  if (before === undefined) throw new Error("no draft for " + entry);

  // Reuse the target between draws. Avoid layout/geometry polling. A new
  // document or replaced node gets an immediate read, in-place CSS at 10 Hz.
  let frame = doc.getElementById("lg-studio-canvas-frame"), child: any, target: any, next = 0;
  const q = '[data-lg-question="' + id + '"]';
  const selector = press <= 2 ? "input.lg-input" + q + ", " + q + " input.lg-input"
    : press === 7 ? 'h1.lg-headline[data-lg-node="' + id + '"],h1.lg-headline' : q + " [data-lg-choice]";
  function canvas(t: number): string | undefined {
    if (!frame?.isConnected) frame = doc.getElementById("lg-studio-canvas-frame");
    const d = frame?.contentDocument;
    if (!d || d.readyState === "loading") return;
    if (d !== child || !target?.isConnected) {
      if (child === d && !target && t < next) return;
      child = d;
      target = d.querySelector(selector);
      if (press === 4) target = target?.querySelector(".lg-card-title,.lg-tscard-title") || target;
    } else if (t < next) return;
    next = t + 100;
    if (!target) return;
    const style = d.defaultView.getComputedStyle(target);
    return press <= 2 ? style.borderTopColor : press === 3 ? style.minHeight : press === 7 ? style.textAlign : style.fontSize;
  }
  function readCanvas(t: number) {
    try { return canvas(t); } catch { return undefined; } // frame navigating
  }
  const prior = readCanvas(now());
  const rgb = press === 1 && value ? "rgb(" + value.slice(1).match(/../g)!.map(hex => parseInt(hex, 16)).join(", ") + ")" : "";
  function visible(v: string) {
    if (press === 1) return v === rgb;
    if (press === 3) return v === value + "px";
    return !!prior && v !== prior;
  }

  function tally(entries: any[]) {
    if (start < 0) return;
    for (const item of entries) {
      // The task dispatching the first input started before our capture handler.
      if (item.startTime + item.duration <= start || item.startTime >= start + 5000) continue;
      result.tasks++;
      result.longTasks.push([Math.max(start,item.startTime), Math.min(start+5000,item.startTime+item.duration)]);
      result.max = Math.max(result.max, item.duration);
      result.sum += item.duration;
    }
  }
  const observer = new w.PerformanceObserver((list: any) => tally(list.getEntries()));
  observer.observe({ type: "longtask" });
  // A plan can be applied and followed by seconds of synchronous work
  // before the next animation frame. Record the actual studio handoff too.
  const settlePart = studio.settle;
  if (settlePart) studio.settle = function (...args: any[]) {
    if (start >= 0 && args[1] === id && args[2]) result.applied.push(now()-start);
    return settlePart.apply(this,args);
  };
  function stop() {
    if (done) return;
    done = true;
    w.removeEventListener(event, begin, true);
    w.cancelAnimationFrame(raf);
    w.clearTimeout(timer);
    tally(observer.takeRecords());
    observer.disconnect();
    if (settlePart) studio.settle = settlePart;
    result.counts = w.__TIDY_PROBE__?.end();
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
    w.__TIDY_PROBE__?.begin(start);
  }
  // Start the frame clock before dispatch, then clip gaps to the press.
  await new Promise<void>(resolve => w.requestAnimationFrame(() => { tick(); resolve(); }));
  w.addEventListener(event, begin, true);
  return { finished, check() { if (start < 0) stop(); }, stop };
}

async function performanceMetrics(cdp: CDPSession) {
  const { metrics } = await cdp.send("Performance.getMetrics");
  const get = (name: string) => {
    const metric = metrics.find(m => m.name === name);
    if (!metric) throw new Error("missing CDP metric " + name);
    return metric.value;
  };
  return { origin:get("NavigationStart"), time:get("Timestamp"), rounds:get("RecalcStyleCount"),
    style:get("RecalcStyleDuration"), layouts:get("LayoutCount"), layout:get("LayoutDuration"),
    script:get("ScriptDuration"), nodes:get("Nodes") };
}

// CDP Nodes includes detached nodes and other documents. Count attached DOM
// nodes separately, outside the performance interval, including text nodes.
async function attached(page: Page) {
  return page.evaluate(() => {
    const doc = (globalThis as any).document;
    function count(root: any) {
      if (!root) return 0;
      const walker = doc.createTreeWalker(root);
      let n = 1;
      while (walker.nextNode()) n++;
      return n;
    }
    return { page: count(doc), panel: count(doc.querySelector("[data-insp-root]")) };
  });
}

type Plan = { sent: number; kind: string; answer?: number; end?: number; status?: number | string };
function trackPlans(cdp: CDPSession) {
  const plans = new Map<string, Plan>();
  cdp.on("Network.requestWillBeSent", ({ requestId, timestamp, request }) => {
    if (request.method !== "POST" || !new URL(request.url).pathname.endsWith("/looks/plan")) return;
    let kind = "unknown";
    try {
      const body = JSON.parse(request.postData ?? "");
      kind = [body.part?.questionId,body.role,body.changes ? "edit "+JSON.stringify(body.changes) : "read"].join(" ");
    } catch { /* post data omitted */ }
    plans.set(requestId,{sent:timestamp,kind});
  });
  cdp.on("Network.responseReceived", ({ requestId, timestamp, response }) => {
    const plan = plans.get(requestId);
    if (plan) { plan.answer = timestamp; plan.status = response.status; }
  });
  cdp.on("Network.loadingFinished", ({ requestId, timestamp }) => {
    const plan = plans.get(requestId);
    if (plan) plan.end = timestamp;
  });
  cdp.on("Network.loadingFailed", ({ requestId, errorText }) => {
    const plan = plans.get(requestId);
    if (plan) plan.status = errorText;
  });
  return plans;
}

async function measure(s: Screen, press: Press, action: Action, trial: number, profile = false) {
  const { page, mode } = s, entry = action.entry;
  const config: Probe = { press, entry, id: s.ids[entry]!, event: action.event, value: action.value ?? "" };
  const cdp = await page.context().newCDPSession(page);
  try {
    await cdp.send("Performance.enable");
    await cdp.send("Network.enable");
    const plans = trackPlans(cdp);
    const dom = await attached(page);
    if (profile) {
      await cdp.send("Profiler.enable");
      await cdp.send("Profiler.setSamplingInterval", { interval: 500 });
      await cdp.send("Profiler.start");
    }
    const probe = await page.evaluateHandle(arm, config);
    try {
      const a = await performanceMetrics(cdp);
      // Read as soon as the five-second timer fires even if Playwright is
      // still waiting on the last keyboard event or post-click work.
      const [result,b] = await Promise.all([
        probe.evaluate(x => x.finished).then(async result => [result,await performanceMetrics(cdp)] as const),
        action.run().then(() => probe.evaluate(x => x.check())),
      ]).then(([row]) => row);
      if (result.start < 0) throw new Error(result.status);
      const start = a.origin + result.start/1000;
      const after = await attached(page);
      const rounds = b.rounds-a.rounds, ms = 1000*(b.style-a.style);
      const where = [mode,press,trial];
      log(profile ? "PROFILE ROUNDS" : "ROUNDS",mode,press,rounds,round(ms),rounds ? round(ms/rounds) : "NA",b.layouts-a.layouts,
        round(1000*(b.layout-a.layout)),round(1000*(b.script-a.script)),
        "Nodes="+a.nodes+"->"+b.nodes,"page="+dom.page+"->"+after.page,"panel="+dom.panel+"->"+after.panel,
        "try="+trial,"window="+round(1000*(b.time-a.time)),"lead="+round(1000*(start-a.time)));
      const relative = (t?: number) => t === undefined ? "NA" : round((t-start)*1000);
      const requests = [...plans.values()].filter(r => r.sent >= start-.001 && r.sent < start+5);
      const applied = result.applied.map(round).join(",") || "NA";
      const draft = result.draft === null ? "NA" : round(result.draft);
      const line = profile ? "PROFILE PLAN" : "PLAN";
      if (!requests.length) log(line,...where,"no plan request","settle="+applied,"draft seen="+draft);
      for (const r of requests) log(line,...where,r.kind,"sent="+relative(r.sent),"answer="+relative(r.answer),
        "body="+relative(r.end),"status="+(r.status ?? "pending"),"settle="+applied,"draft seen="+draft);
      if (profile) await outside(cdp,a.origin,result,mode,press,requests);
      return result;
    } finally {
      await probe.evaluate(x => x.stop()).catch(() => {});
      await probe.dispose().catch(() => {});
    }
  } finally { await cdp.detach().catch(() => {}); }
}

const metrics = ["gap1", "gap2", "draft", "tasks", "max", "sum", "canvas", "frames", "probe"] as const;
function fields(rows: Result[]) {
  return metrics.map(key => {
    const values = rows.map(r => r[key]).filter((n): n is number => n !== null).sort((a, b) => a - b);
    const n = values.length, mid = Math.floor(n / 2);
    const median = n ? (values[mid]! + values[Math.floor((n - 1) / 2)]!) / 2 : null;
    return key + "=" + (median === null ? "NA" : Number(median.toFixed(2))) +
      (n < rows.length && rows.length > 1 ? ` (${n}/${rows.length})` : "");
  });
}

// The old trace stopped at select[data-here-role]:enabled. Keep tab,
// picker and role waits separate. Intervene only after the full timeout.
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

const round = (ms: number) => Number(ms.toFixed(2));
function median(values: number[]) {
  if (!values.length) return NaN;
  const sorted = [...values].sort((a,b) => a-b);
  return (sorted[Math.floor(sorted.length/2)]! + sorted[Math.floor((sorted.length-1)/2)]!) / 2;
}
function common(map: Record<string,number>) {
  return Object.entries(map).sort((a,b) => b[1]-a[1]).slice(0,5).map(([k,n]) => k+"="+n).join(",") || "-";
}
function counts(c: Counts, tasks: Result["longTasks"]) {
  const entries = (map: Record<string,number>) => Object.entries(map).map(([k,v]) => k+"="+round(v)).join(" ");
  const times = c.times;
  // Top-level tidy spans do not overlap. Clip straddling long tasks here,
  // while SPEED preserves the old probe's whole-task duration.
  let outsideTasks = 0;
  for (const [lo,hi] of tasks) {
    outsideTasks += hi-lo;
    for (const [a,b] of c.spans) outsideTasks -= Math.max(0,Math.min(b,hi)-Math.max(a,lo));
  }
  return ["runs="+times.length, "starts "+entries(c.causes), "callbacks "+entries(c.callbacks),
    "suppressed="+c.suppressed, "own records="+c.ownRecords+" "+common(c.ownTop),
    "other records="+c.otherRecords+" "+common(c.otherTop),
    "median="+(times.length ? round(median(times)) : "NA"), "longest="+round(Math.max(0,...times)),
    "sum="+round(times.reduce((a,b) => a+b,0)), "OUTSIDE wall="+round(5000-c.busy),
    "OUTSIDE in long tasks="+round(outsideTasks),entries(c.inside), ...Object.entries(c.reads).map(([key,v]) => key+"="+v.join("/")),
    "after-write candidates="+Object.values(c.reads).reduce((n,v) => n+v[1],0), "cache hits="+c.hits,
    "parked="+c.parked+" reused="+c.reused+" rangeHits="+c.rangeHits,
    "bars made="+c.made+" removed="+c.removed+" EQUAL="+c.equal,
    "rows looked at="+c.rows+" drawn="+c.drawn+" processed="+c.processed+" census ms="+round(c.census)];
}

// Geometry is read once, after stop. Check all rendered boxes, even below
// the scroll viewport. Include visible form state that innerText omits.
async function snapshot(page: Page, entry: string) {
  return page.evaluate(name => {
    const w = globalThis as any;
    const root = w.document.querySelector("[data-insp-root]");
    const owner = root?.querySelector('[data-insp-entry="' + name + '"]:not([hidden])');
    if (!owner || !owner.getClientRects().length) throw new Error("missing visible panel " + name);
    const boxes: string[] = [];
    for (const el of [root,...root.querySelectorAll("*")]) {
      if (!el.checkVisibility({ visibilityProperty: true, opacityProperty: true, contentVisibilityAuto: true })) continue;
      const rects = Array.from<any>(el.getClientRects()).filter(r => r.width && r.height)
        .map(r => [r.x,r.y,r.width,r.height]);
      if (!rects.length) continue;
      const data = el.dataset || {};
      const key = data.inspControl ?? data.lookKey ?? data.lookPreset ?? data.inspTab ?? data.inspTabBtn;
      const value = el.localName === "select" ? el.selectedOptions[0]?.label : el.localName === "input" || el.localName === "textarea" ? el.value : undefined;
      boxes.push(JSON.stringify([el.localName, key, rects, value, el.checked, el.disabled,
        el.getAttribute("aria-pressed"), el.getAttribute("aria-expanded"), el.placeholder]));
    }
    if (!boxes.length) throw new Error("empty panel");
    return { text: String(root.innerText).split("\n"), boxes };
  },entry);
}
type Panel = Awaited<ReturnType<typeof snapshot>>;
function difference(base: Panel, after: Panel) {
  for (const field of ["text","boxes"] as const) {
    const old = base[field], next = after[field];
    for (let i=0; i<Math.max(old.length,next.length); i++) {
      if (old[i] !== next[i]) return field+"["+i+"] "+JSON.stringify(old[i])+" -> "+JSON.stringify(next[i]);
    }
  }
  return "";
}

// Chrome CPU samples use monotonic microseconds, NavigationStart seconds,
// trusted event performance.now() milliseconds. Clip to the same five seconds.
async function outside(cdp: CDPSession, origin: number, result: Result, mode: Mode, press: Press, requests: Plan[]) {
  const { profile } = await cdp.send("Profiler.stop");
  const from = origin*1e6 + result.start*1000, to = from + 5e6;
  const nodes = new Map(profile.nodes.map(n => [n.id,n]));
  const parents = new Map<number,number>();
  for (const n of profile.nodes) for (const child of n.children ?? []) parents.set(child,n.id);
  type Frame = typeof profile.nodes[number]["callFrame"];
  const totals = new Map<string,{ frame: Frame; self: number; total: number }>();
  const named = new Map(["paintOrder","paint","settle","fitOutlineRows","look rows after answer","hereTabs","arrange","redraw"]
    .map((k): [string,{self:number;total:number}] => [k,{self:0,total:0}]));
  const reply = Math.min(...requests.filter(r => r.kind.includes(" edit ")).map(r => r.answer ?? Infinity))*1e6;
  // Many unrelated callbacks are called load. Only count the one whose
  // subtree actually enters the look panel renderer.
  const renderers = new Set(["hereTabs","lookTabs","arrange"]);
  const lookLoads = new Set<number>();
  for (const n of profile.nodes) {
    if (!renderers.has(n.callFrame.functionName)) continue;
    for (let id = parents.get(n.id); id !== undefined; id = parents.get(id)) {
      if (nodes.get(id)?.callFrame.functionName === "load") { lookLoads.add(id); break; }
    }
  }
  let at = profile.startTime, busy = 0, idle = 0, inside = 0, other = 0;
  for (const [i,leaf] of (profile.samples ?? []).entries()) {
    const prev = at;
    at += profile.timeDeltas?.[i] ?? 500;
    const ms = (Math.min(to,at)-Math.max(from,prev))/1000;
    if (ms <= 0) continue;
    const stack: Frame[] = [];
    let inLookLoad = false;
    for (let id: number | undefined = leaf; id !== undefined; id = parents.get(id)) {
      if (lookLoads.has(id)) inLookLoad = true;
      const frame = nodes.get(id)?.callFrame;
      if (frame) stack.push(frame);
    }
    if (stack.some(f => f.functionName === "tidy" || f.functionName === "tidyBody")) { inside += ms; continue; }
    if (stack[0]?.functionName === "(idle)") { idle += ms; continue; }
    // Group the whole synchronous post-plan load (release, draw and
    // arrange). No time waiting on fetch and no double-counting recursion.
    const names = new Set(stack.map(f => f.functionName));
    const drawing = at >= reply && (inLookLoad || stack.some(f => renderers.has(f.functionName)));
    for (const [name,times] of named) {
      const rows = name === "look rows after answer";
      if (rows ? !drawing : !names.has(name)) continue;
      times.total += ms;
      if (rows ? lookLoads.has(leaf) || renderers.has(stack[0]!.functionName) : stack[0]?.functionName === name)
        times.self += ms;
    }
    const seen = new Set<string>();
    for (const f of stack) {
      if (/^\((root|idle|program|garbage collector)\)$/.test(f.functionName)) continue;
      const key = [f.scriptId,f.lineNumber,f.columnNumber,f.functionName].join(":");
      if (seen.has(key)) continue;
      seen.add(key);
      const item = totals.get(key) ?? { frame:f, self:0, total:0 };
      if (f === stack[0]) item.self += ms;
      item.total += ms;
      totals.set(key,item);
    }
    if (seen.size) busy += ms; else other += ms;
  }
  if (busy+idle+inside+other < 4900) log("PROFILE SHORT",mode,press,round(busy+idle+inside+other));
  log("OUTSIDE", mode, size, press, "sampled functions="+round(busy), "program/GC="+round(other),
    "idle="+round(idle), "inside tidy="+round(inside), "wall outside="+round(5000-result.counts!.busy));
  for (const [name,t] of named) log("OUTSIDE",mode,press,name,"self="+round(t.self),"total="+round(t.total));
  for (const {frame:f,self,total} of totals.values()) {
    if (f.functionName === "paint" || f.functionName === "settle")
      log("OUTSIDE SITE",mode,press,f.functionName,"self="+round(self),"total="+round(total),
        (f.url || "inline")+"#"+f.scriptId+":"+(f.lineNumber+1)+":"+(f.columnNumber+1));
  }
  if (!heavy.has(mode)) return;
  // Resolve anonymous callbacks only after the last sample.
  const offsets = new Map<string,number>(), sources = new Map<string,string[]>();
  cdp.on("Debugger.scriptParsed", e => offsets.set(e.scriptId,e.startLine));
  await cdp.send("Debugger.enable").catch(() => {});
  for (const by of ["total","self"] as const) {
    const top = [...totals.values()].filter(f => f[by]>0).sort((a,b) => b[by]-a[by]).slice(0,8);
    for (const [i,f] of top.entries()) {
      const { functionName, url, scriptId, lineNumber, columnNumber } = f.frame;
      if (!functionName && !sources.has(scriptId)) {
        const src = await cdp.send("Debugger.getScriptSource",{scriptId}).catch(() => null);
        sources.set(scriptId,src?.scriptSource.split(/\r?\n/) ?? []);
      }
      const line = lineNumber - (offsets.get(scriptId) ?? 0);
      log("OUTSIDE TOP",mode,press,by,i+1,"self="+round(f.self),"total="+round(f.total),functionName || "(anonymous)",
        (url || "inline")+"#"+scriptId+":"+(lineNumber+1)+":"+(columnNumber+1),
        functionName ? "" : sources.get(scriptId)?.[line]?.trim().slice(0,120) ?? "");
    }
  }
}

const heavy = new Set<Mode>(["BASE","F","I","E+F"]);
const cases = ["save","switch and return","switch and save"] as const;
type Kept = typeof cases[number];

function colour(part: any) {
  return part?.look?.input?.["box.border.colour"] ?? part?.props?.dyn?.field_appearance?.border_colour
    ?? part?.design_overrides?.border_color ?? "(absent)";
}

async function kept(editor: Editor, s: Screen, which: Kept) {
  const {page,ids} = s, value = colours[0]!, id = ids[email]!;
  const saving = which !== "switch and return";
  let unlock!: () => void;
  const gate = new Promise<void>(done => { unlock = done; });
  let edits = 0, sent = "(no PATCH)", draft = "(unknown)", row = "(unknown)", saved = !saving;
  let timing: { switchMs?: number; saveMs?: number; selected: boolean } | undefined;
  let problem = "";
  const path = "/api/admin/leadgen/sections/"+editor.ids.sections[email];
  try {
    const action = await prepare(s,1,0);
    if (!action.label.startsWith(merged)) throw new Error("missing merged colour control");
    await page.route("**/looks/plan*", async route => {
      const body = route.request().postDataJSON();
      if (body.part?.questionId === id && body.changes?.["box.border.colour"]?.toUpperCase() === value) {
        edits++;
        await gate;
      }
      await route.fallback().catch(() => {});
    });
    // Stay in the final input task. A Playwright round trip to find and
    // click the button can itself take seconds while observers are busy.
    await page.evaluate(({other,which,value}) => {
      const w = globalThis as any, doc = w.document, studio = w.__LG_INSPECTOR__.studio;
      const field = doc.activeElement, now = () => w.performance.now();
      const t: any = w.__kept = { selected: which === "save" };
      field.addEventListener("input", () => {
        if (field.value.toUpperCase() !== value) return;
        const typed = now();
        w.addEventListener("input", () => {
          // Save itself blurs the focused field in before-save. A part
          // change, like clicking the outline, leaves the field first.
          if (which !== "save") {
            field.blur();
            t.switchMs = now()-typed;
            studio.select(other);
            t.selected = studio.selected()?.question_id === other;
          }
          if (which !== "switch and return") {
            const button = doc.getElementById("lg-section-save");
            w.addEventListener("click", (e:any) => { if (e.target === button) t.saveMs = now()-typed; },{once:true,capture:true});
            button.click();
          }
        }, {once:true});
      }, {capture:true, once:true});
    }, {other:ids[headline]!,which,value});
    const patch = saving ? page.waitForResponse(res => res.request().method() === "PATCH" &&
      new URL(res.url()).pathname === path,{timeout:25_000}).catch(() => null) : null;
    const reloaded = saving ? page.waitForEvent("domcontentloaded",{timeout:35_000}).then(() => true,() => false) : null;
    await page.keyboard.insertText(value);
    timing = await page.evaluate(() => (globalThis as any).__kept);
    unlock();
    if (patch) {
      const all = page.locator("[data-insp-save-all]:visible").first();
      if (await Promise.race([patch.then(() => false),all.waitFor({timeout:20_000}).then(() => true,() => false)]))
        await all.click();
      const response = await patch;
      if (response?.ok()) {
        const status = page.locator("[data-insp-save-status]:visible").filter({hasText:/^Saved\.$/});
        await Promise.race([reloaded,status.waitFor({timeout:35_000}).catch(() => false)]);
        await page.waitForLoadState("load",{timeout:40_000});
        saved = await status.waitFor({timeout:12_000}).then(() => true,() => false);
      } else problem = "PATCH "+(response?.status() ?? "missing");
    } else await page.waitForTimeout(5000);
    await page.waitForFunction(() => {
      const api = (globalThis as any).__LG_INSPECTOR__?.studio;
      return api && !api.waiting().length;
    },undefined,{timeout:12_000}).catch(() => { problem += " pending"; });
    draft = colour(await page.evaluate(id => (globalThis as any).__LG_INSPECTOR__.studio.draftSection()
      .content.components.find((part: any) => part.question_id === id),id));
    const style = await tabFor(s,email,"Style");
    await role(style,"input");
    const control = await reveal(style,[merged],"input");
    row = await control.row.locator("input[type=text]:visible").first().inputValue();
  } catch (e) { problem += " "+reason(e); }
  finally { unlock(); }
  const writes = editor.writes.filter(w => w.method === "PATCH" && w.path === path);
  if (writes.length) {
    const content = JSON.parse(writes[0]!.body).content_json;
    sent = colour((typeof content === "string" ? JSON.parse(content) : content)?.components?.find((x:any) => x.question_id === id));
  }
  const matches = (v:string) => String(v).replace(/^own_/,"#").toUpperCase() === value;
  const fast = timing?.selected && (which === "save" || (timing.switchMs ?? Infinity) <= 200)
    && (!saving || (timing.saveMs ?? Infinity) <= 200);
  if (!fast) problem += " missed action or >200ms";
  if (!edits) problem += " no matching colour plan";
  const ok = !problem && saved && matches(draft) && matches(row) &&
    (saving ? writes.length === 1 && matches(sent) : !writes.length);
  log("KEPT",which,ok ? "yes" : "no","sent="+sent,"draft="+draft,"row="+row,"PATCHes="+writes.length,
    "edit plans="+edits,"timing="+JSON.stringify(timing),"saved="+(saving ? saved : "not requested"),problem);
  return !!ok;
}

type Run = { result: Result; panel: Panel; action: string };
const keyOf = (mode: Mode, press: Press, i: number) => [mode,press,i].join("/");
const activeModes: readonly Mode[] = live ? ["BASE"] : modes;
const forPress = (press: Press) => activeModes.filter(m => press !== 7 || m === "BASE" || m === "F");
function brings(runs: Map<string,Run>, failures: Set<string>, press: Press) {
  const rows = (mode: Mode) => [0,1,2].flatMap(i => runs.get(keyOf(mode,press,i))?.result ?? []);
  const pct = (value: number, base: number) => base && Number.isFinite(value) ? round(100*value/base)+"%" : "NA";
  log("BRINGS","press "+press,"switch","gap ms","long task sum ms","gap % of BASE","sum % of BASE","n","panel gate");
  for (const mode of forPress(press)) {
    const list = rows(mode), base = rows("BASE").slice(0,list.length);
    const gap = median(list.map(r => r.gap1)), tasks = median(list.map(r => r.sum));
    const full = list.length >= 2 && list.length === base.length &&
      !failures.has(mode+"/"+press) && !failures.has("BASE/"+press);
    log("BRINGS",press,mode,list.length ? round(gap) : "NA",list.length ? round(tasks) : "NA",
      full ? pct(gap,median(base.map(r => r.gap1))) : "NA",
      full ? pct(tasks,median(base.map(r => r.sum))) : "NA",list.length,full ? "SAME" : "REJECT");
  }
}

it("measures why the SMALL inspector blocks after each press", async () => {
  const began = Date.now(), deadline = began+whole-15_000;
  const runs = new Map<string,Run>(), failures = new Set<string>();
  const remaining = () => Math.max(1,deadline-Date.now());
  const profiles = live ? [] : [...heavy,...modes.filter(m => !heavy.has(m) && m !== "BASE-warm")];
  const groups: Press[][] = live ? [[1,2],[7]] : [[1,2],[3],[4],[7]];
  const jobs = groups.flatMap(presses => forPress(presses[0]!).map(mode => ({mode,presses})));
  const opens: number[] = [], trials: number[] = [];
  let reduced = false;
  log("UNITS","ms over 5s from trusted input","reads=actual/after any write/first since write",
    "starts=mixed for both, B first callback wins","inclusive helpers overlap","rows=control/key/preset at entry",
    "EQUAL=replacement same owner key and final outerHTML","OUTSIDE wall includes idle","BRINGS=paired medians vs first BASE",
    "PLAN relative ms, settle=studio handoff, draft seen=frame observation","ROUNDS switch press rounds style-ms ms/round layouts layout-ms script-ms nodes before->after");
  async function visit(mode: Mode, task: (editor: Editor,s: Screen) => Promise<void>) {
    const t = Date.now();
    if (remaining() < 10_000) throw new Error("45 minute budget exhausted");
    const opening = open(mode);
    const opened = await limit(opening,remaining()).catch(e => {
      void opening.then(late => late?.editor.stop()).catch(() => {});
      throw e;
    });
    if (!opened) throw new Error("could not open "+mode);
    opens.push(Date.now()-t);
    const {editor,s} = opened;
    try {
      await limit(task(editor,s),remaining());
      if (editor.errors.length) throw new Error("page errors "+editor.errors.length+" "+editor.errors[0]);
    } finally { await limit(editor.stop(),5000).catch(e => log("STOP",mode,reason(e))); }
  }

  for (const [index,{mode,presses}] of jobs.entries()) {
    try {
      await visit(mode,async (_editor,s) => {
        if (!live && !reduced && trials.length >= 2) {
          const rest = jobs.slice(index);
          const estimate = Date.now()-began + (rest.length-1+cases.length+profiles.length)*median(opens)
            + (rest.reduce((sum,j) => sum+3*j.presses.length,0)+2*profiles.length)*median(trials)
            + cases.length*25_000 + profiles.length*6000;
          if (estimate > 35*60_000) {
            reduced = true;
            log("BUDGET","projected "+round(estimate/60000)+" minutes, two tries from "+mode+" press "+presses[0]);
          }
        }
        const n = reduced && presses[0] !== 7 ? 2 : 3;
        for (let i=0; i<n; i++) for (const press of presses) {
          const where = [mode,size,press,i+1], key = keyOf(mode,press,i), t = Date.now();
          let phase = "prepare", measured = false;
          try {
            const action = await limit(prepare(s,press,i),press === 3 || press === 4 ? 65_000 : 35_000);
            phase = action.label;
            const result = await limit(measure(s,press,action,i+1),25_000);
            log("SPEED",...where,...fields([result]),phase,result.status);
            measured = true;
            if (result.counts) log("COUNT",...where,...counts(result.counts,result.longTasks));
            else if (!live) throw new Error("no tidy counts");
            const shot = await limit(snapshot(s.page,action.entry),12_000);
            runs.set(key,{result,panel:shot,action:phase});
            const base = runs.get(keyOf("BASE",press,i));
            const diff = !base ? "missing BASE" : difference(base.panel,shot) ||
              (base.action !== phase ? "action "+base.action+" -> "+phase : "") ||
              (base.result.status !== result.status ? "draft "+base.result.status+" -> "+result.status : "");
            log("PANEL",...where,diff ? "DIFFERENT "+diff : "SAME",mode === "BASE" ? "reference" : "vs BASE");
            if (diff || !result.status.startsWith("draft=")) failures.add(mode+"/"+press);
            trials.push(Date.now()-t);
          } catch (e) {
            failures.add(mode+"/"+press);
            log(measured ? "PANEL" : "SPEED",...where,"UNAVAILABLE",phase,reason(e));
            // Never let a timed-out Playwright operation type into the next trial.
            if (/exceeded \d+ ms/.test(String(e))) throw e;
          }
        }
      });
    } catch (e) {
      if (/browserType.launch|Executable doesn't exist/.test(String(e))) throw e;
      log("INCOMPLETE",mode,presses.join(","),reason(e));
      for (const press of presses) failures.add(mode+"/"+press);
    }
    if (jobs[index+1]?.presses !== presses) for (const press of presses) brings(runs,failures,press);
    if (remaining() < 10_000 && index+1 < jobs.length) { failures.add("45 minute budget exhausted"); break; }
  }
  if (!live) for (const which of cases) {
    try {
      await visit("BASE",async (editor,s) => {
        if (!await kept(editor,s,which)) failures.add("KEPT "+which);
      });
    } catch (e) { log("KEPT",which,"no",reason(e)); failures.add("KEPT "+which); }
  }
  // Reset triggers a second read and load() after settle, unlike a plain
  // colour change. Replay both outside the speed trials.
  for (const mode of profiles) {
    try {
      log("PROFILE",mode,"presses 1 and 2","sampled ms excluding tidy","paint/settle aggregated by name");
      await visit(mode, async (_editor,s) => {
        for (const press of [1,2] as const) {
          const action = await limit(prepare(s,press,0),35_000);
          const result = await limit(measure(s,press,action,1,true),40_000);
          if (!result.status.startsWith("draft=")) failures.add("profile "+mode+"/"+press);
        }
      });
    } catch (e) { log("PROFILE FAILED",mode,reason(e)); failures.add("profile "+mode); }
  }
  log("DONE",runs.size+" trials",round((Date.now()-began)/60000)+" minutes","rejected="+[...failures].join(","));
  expect([...failures],"incomplete or changed panel, draft, retention or profile").toEqual([]);
}, whole);
