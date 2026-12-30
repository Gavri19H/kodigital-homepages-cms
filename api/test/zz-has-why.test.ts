import { readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { builderStyles } from "../src/admin/leadgen/builder-design";
import { listStyles } from "../src/admin/leadgen/builder-list";
import { inspectorLayoutStyles } from "../src/admin/leadgen/inspector/layout";
import { panelPieces } from "../src/admin/leadgen/panel-pieces";
import { sectionViewCss } from "../src/admin/leadgen/studio/section-view";
import { clearTimeout, setTimeout } from "node:timers";
import type { CDPSession, Locator, Page, Request } from "playwright";
import { afterAll, expect, it, vi } from "vitest";
import { startEditor, type Editor } from "./helpers/dyn-look-p05-editor";

vi.hoisted(() => { vi.stubGlobal("__LG_DYN_LANES_OFF__", false); });
afterAll(() => { vi.unstubAllGlobals(); });

const whole = 45 * 60_000;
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

const size = "SMALL";
const email = "part-email", choice = "part-choice", headline = "part-headline";
const core = [headline, "part-text", choice, email, "part-button"];
function section(editor: Editor) {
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
  return { page: editor.page, ids };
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
  await tab.evaluate((el: any) => new Promise<void>(resolve => {
    const frame = el.ownerDocument.defaultView.requestAnimationFrame.bind(el.ownerDocument.defaultView);
    frame(() => frame(() => resolve()));
  }));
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

async function open() {
  for (const route of ["outline", "studio"]) {
    const end = Date.now() + 60_000;
    const starting = startEditor();
    let editor: Editor;
    try { editor = await limit(starting, 60_000); }
    catch (e) {
      void starting.then(late => late.stop()).catch(() => {});
      throw e;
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
      const s = section(editor);
      await limit((async () => {
        await page.addInitScript(() => {
          const w = globalThis as any;
          if (w.top === w) w.__TIDY_SWITCH__ = "BASE";
        });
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
            if (!response || await response.finished()) throw new Error("Failed " + new URL(request.url()).pathname);
          }
          await settle(style);
        } while (answered < pending.length);
        await style.waitFor();
      })(), end - Date.now());
      const probe = await page.evaluate(() => {
        const p = (globalThis as any).__TIDY_PROBE__;
        return p && { name: p.mode, removed: p.removedRules };
      });
      if (probe?.name !== "BASE" || probe.removed) throw new Error("Expected unmodified BASE");
      return { editor, s };
    } catch (e) {
      await limit(editor.stop(), 5000);
      if (route === "studio") throw e;
    } finally { page.off("request", track); }
  }
  throw new Error("Could not open Email");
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
          } while (w.performance.now() - start < 1000);
          return true;
        } finally { observer.disconnect(); }
      }, expectedRole);
      if (stable && await row.isVisible()) return { row, selector };
    }
    await tab.page().waitForTimeout(100);
  }
  throw new Error("missing or unstable " + selectors.join(" or ") + " at " + (expectedRole ?? "Content"));
}

const colours = ["#C2185B", "#27836A", "#5731AD", "#B45226"];
const original = '[data-insp-control$="/style/border-colour"]';
const merged = '[data-look-key="box.border.colour"]';
async function prepare(s: Screen, value: string) {
  const { page } = s;
  const style = await tabFor(s, email, "Style");
  const input = await picker(style).locator('option[value="input"]').count() ? "input" : undefined;
  if (input) await role(style, input);
  const { row, selector } = await reveal(style, [merged, original], input);
  const box = row.locator("input[type=text]:visible").first();
  const more = row.locator("details[data-insp-own]:not([open]) > summary:visible").first();
  if (!await box.isVisible() && await more.isVisible()) await more.click();
  if (!await box.isEditable()) throw new Error("not editable " + selector);
  await box.click();
  await page.keyboard.press("ControlOrMeta+a");
  if (!await box.evaluate((el: any) => el === el.ownerDocument.activeElement)) throw new Error("focus lost " + selector);
  return { value, label: selector + " " + value, async run() {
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

type Result = {
  start: number;
  gap1: number; gap2: number; draft: number | null; tasks: number; max: number; sum: number;
  canvas: number | null; frames: number; probe: number; status: string;
};

// This function runs entirely in the main document, including the clock and
// the stop condition. Only the finished result travels back to the runner.
async function arm({ id, value }: { id: string; value: string }) {
  const event = "keydown";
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
    return JSON.stringify([look?.input?.["box.border.colour"],
      props?.dyn?.field_appearance?.border_colour, part.design_overrides?.border_color]);
  }
  const before = draft();
  if (before === undefined) throw new Error("no draft for " + id);

  // Reuse the target between draws. Avoid layout/geometry polling. A new
  // document or replaced node gets an immediate read, in-place CSS at 10 Hz.
  let frame = doc.getElementById("lg-studio-canvas-frame"), child: any, target: any, next = 0;
  const q = '[data-lg-question="' + id + '"]';
  const selector = "input.lg-input" + q + ", " + q + " input.lg-input";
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
    return style.borderTopColor;
  }
  function readCanvas(t: number) {
    try { return canvas(t); } catch { return undefined; }
  }
  readCanvas(now());
  const rgb = "rgb(" + value.slice(1).match(/../g)!.map(hex => parseInt(hex, 16)).join(", ") + ")";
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
    w.__TIDY_PROBE__?.end();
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
          if (v === rgb) result.canvas = now() - start;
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


async function measure(s: Screen, cdp: CDPSession, mode: string, trial: number) {
  const { page } = s;
  const action = await prepare(s, colours[trial-1]!);
  const dom = await attached(page);
  const probe = await page.evaluateHandle(arm, { id: s.ids[email]!, value: action.value });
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
    const rounds = b.rounds - a.rounds, ms = 1000 * (b.style - a.style);
    if (!rounds) throw new Error("No style recalculations for " + mode);
    log("ROUNDS",mode,1,rounds,round(ms),round(ms/rounds),b.layouts-a.layouts,
      round(1000*(b.layout-a.layout)),round(1000*(b.script-a.script)),
      "Nodes="+a.nodes+"->"+b.nodes,"page="+dom.page+"->"+after.page,"panel="+dom.panel+"->"+after.panel,
      "try="+trial,"window="+round(1000*(b.time-a.time)),"lead="+round(1000*(start-a.time)));
    log("SPEED",mode,size,1,trial,...metrics.map(key => key + "=" +
      (result[key] === null ? "NA" : round(result[key]))),action.label,result.status);
    if (!result.status.startsWith("draft=") || !result.status.toUpperCase().includes(action.value.slice(1))) {
      throw new Error("Missed " + action.label + " " + result.status);
    }
    return { result, rounds, per: ms/rounds, action: action.label, shot: await snapshot(page,email) };
  } finally {
    await probe.evaluate(x => x.stop()).catch(() => {});
    await probe.dispose();
  }
}

const metrics = ["gap1", "gap2", "draft", "tasks", "max", "sum", "canvas", "frames", "probe"] as const;
const round = (ms: number) => Number(ms.toFixed(2));
function median(values: number[]) {
  if (!values.length) return NaN;
  const sorted = [...values].sort((a,b) => a-b);
  return (sorted[Math.floor(sorted.length/2)]! + sorted[Math.floor((sorted.length-1)/2)]!) / 2;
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

const sources = {
  "studio/section-view.ts": sectionViewCss,
  "builder-design.ts": builderStyles.replace(panelPieces, ""),
  "builder-list.ts": listStyles,
  "inspector/layout.ts": inspectorLayoutStyles,
};
const groups = [...Object.keys(sources), "rest"];

// Parse the exported styles in detached sheets. This expands the template
// prefixes and lets Chromium normalize quoting, spacing and nesting identically
// for both sides of the lookup, even in a concatenated <style>.
function inventory(css: Record<string,string>) {
  const w = globalThis as any, doc = w.document;
  const files = new Map<string,string>();
  const entries: { owner: any; index: number; rule: any; selector: string; full: string; group: string }[] = [];
  const sheets = new Set<any>();
  function walk(owner: any, file?: string, parent = "") {
    for (const [index,rule] of Array.from<any>(owner.cssRules).entries()) {
      if (rule.styleSheet) visit(rule.styleSheet);
      let full = parent;
      if (rule instanceof w.CSSStyleRule) {
        const selector: string = rule.selectorText;
        const key = parent + "\n" + rule.cssText;
        if (parent) {
          const scope = ":is(" + parent + ")";
          full = selector.includes("&") ? selector.replaceAll("&", () => scope) : scope + " " + selector;
        } else full = selector;
        if (file) files.set(key,file);
        else entries.push({owner,index,rule,selector,full,group:files.get(key) ?? "rest"});
      }
      if (rule.cssRules?.length) walk(rule,file,full);
    }
  }
  function visit(sheet: any) {
    if (sheets.has(sheet)) return;
    sheets.add(sheet);
    // Fail on an unreadable sheet rather than quietly benchmark a partial E.
    walk(sheet);
  }
  for (const [file,text] of Object.entries(css)) {
    const sheet = new w.CSSStyleSheet();
    sheet.replaceSync(text);
    walk(sheet,file);
  }
  for (const sheet of doc.styleSheets) visit(sheet);

  // Entries are in preorder. When a parent goes out its nested rules go
  // with it. Remove in reverse index order and restore in forward order.
  // Re-resolve descendants by walking the restored tree after insertRule.
  const removed: { owner: any; index: number; text: string }[] = [];
  function restore() {
    while (removed.length) {
      const {owner,index,text} = removed.at(-1)!;
      owner.insertRule(text,index);
      removed.pop();
    }
  }
  const list = entries.map(({selector,full,group},id) => ({id,selector,full,group}));
  function apply(ids: number[]) {
    restore();
    entries.length = 0;
    sheets.clear();
    for (const sheet of doc.styleSheets) visit(sheet);
    if (entries.length !== list.length || entries.some((r,i) => r.full !== list[i]!.full))
      throw new Error("Stylesheet inventory changed between trials");
    const out = new Set(ids.map(id => entries[id]!.rule));
    for (const {owner,index,rule} of entries.slice().reverse()) {
      if (!out.has(rule)) continue;
      let ancestor = rule.parentRule;
      while (ancestor && !out.has(ancestor)) ancestor = ancestor.parentRule;
      if (ancestor) continue;
      const text = rule.cssText;
      owner.deleteRule(index);
      removed.push({owner,index,text});
    }
  }
  return {list,apply,restore};
}

// Only top-level punctuation separates selectors or compounds. Keep e.g.
// :is(a,b), [title="a,b"], ~= and *= intact.
function split(text: string, separator = /,/) {
  const parts: string[] = [];
  let from = 0, depth = 0, quote = "";
  for (let i = 0; i < text.length; i++) {
    const c = text[i]!;
    if (c === "\\") { i++; continue; }
    if (quote) { if (c === quote) quote = ""; continue; }
    if (c === '"' || c === "'") quote = c;
    else if (c === "[" || c === "(") depth++;
    else if (c === "]" || c === ")") depth--;
    else if (!depth && separator.test(c)) {
      parts.push(text.slice(from,i).trim(),c);
      from = i+1;
    }
  }
  parts.push(text.slice(from).trim());
  return parts;
}
const members = (selector: string) => split(selector).filter((_,i) => !(i%2));
function classify(rule: ReturnType<typeof inventory>["list"][number]) {
  const plain = rule.selector.replace(/\[(?:[^\]"']|"[^"]*"|'[^']*')*\]/g,"[]")
    .replace(/:nth-(?:last-)?(?:child|of-type)\([\dn+\s-]+/gi,"(");
  const selectors = members(rule.selector);
  return { ...rule, selectors:selectors.length, relational:selectors.filter(x => x.includes(":has(")).length,
    has:plain.includes(":has("),
    sibling:/[+~]/.test(plain), negative:plain.includes(":not("), universal:plain.includes("*") };
}
type Rule = ReturnType<typeof classify>;

// Match selectors to source lines separately from grouping. Keep newlines
// while expanding the local selector constants used in template literals.
function sourceIndex(rules: Rule[]) {
  const dir = fileURLToPath(new URL("../src/admin/leadgen/",import.meta.url));
  const compact = (s: string) => s.replace(/[\s"']/g,"");
  const texts = new Map<string,{text:string; ends:number[]}>();
  for (const file of readdirSync(dir,{recursive:true,encoding:"utf8"})) {
    if (!file.endsWith(".ts") || file.endsWith(".generated.ts")) continue;
    const text = readFileSync(dir+file,"utf8");
    if (!text.includes(":has(")) continue;
    const vars = new Map<string,string>();
    const expand = (s: string) => s.replace(/\$\{(\w+)\}/g,(all,key) => vars.get(key) ?? all);
    for (const m of text.matchAll(/^const (\w+) = (["'`])([^\n]*?)\2;/gm)) vars.set(m[1]!,expand(m[3]!));
    const lines = expand(text).split("\n").map(compact);
    let offset = 0;
    texts.set(file,{text:lines.join(""),ends:lines.map(line => offset += line.length)});
  }
  return (rule: Rule) => {
    const hits: string[] = [];
    const needle = compact(rule.selector).replace(/\[data-bars-from=\d+\]/g,"[data-bars-from=${from}]") + "{";
    for (const [file,{text,ends}] of texts) {
      if (rule.group !== "rest" && file !== rule.group) continue;
      for (let at=text.indexOf(needle); at>=0; at=text.indexOf(needle,at+1)) {
        hits.push(file+":"+(ends.findIndex(end => end > at)+1));
      }
    }
    if (hits.length > 1) {
      const same = rules.filter(r => r.group === rule.group && r.selector === rule.selector);
      if (same.length === hits.length) return hits[same.indexOf(rule)]!;
    }
    return hits.join(" or ") || rule.group+":unresolved";
  };
}

// Strip balanced relational tests. In :not([hidden],:has(...)) keep the
// independent exclusion. A bare :has() still needs a subject, hence :where(*).
function projections(selector: string) {
  const targets = new Set<string>(), anchors = new Set<string>();
  const marker = ":where(*)";
  function strip(text: string): string {
    let out = "";
    for (let i=0; i<text.length;) {
      const match = /^:(has|not|where|is)\(/.exec(text.slice(i));
      if (!match) { out += text[i++]; continue; }
      const from = i + match[0].length;
      let end = from, depth = 1;
      while (end < text.length && depth) {
        if (text[end] === "(") depth++;
        if (text[end] === ")") depth--;
        end++;
      }
      const inside = text.slice(from,end-1);
      if (match[1] === "has") out += marker;
      else if (!inside.includes(":has(")) out += text.slice(i,end);
      else if (match[1] === "not") {
        const rest = members(inside).filter(s => !s.includes(":has("));
        out += marker + (rest.length ? ":not(" + rest.join(",") + ")" : "");
      } else {
        out += match[0] + members(inside).filter(s => s.includes(":has(")).map(strip).join(",") + ")";
      }
      i = end;
    }
    return out;
  }
  for (const member of members(selector)) {
    if (!member.includes(":has(")) continue;
    const target = strip(member).replace(/::[\w-]+(?:\([^)]*\))?/g,"");
    targets.add(target);
    const parts = split(target,/[\s>~+]/);
    for (let i=0;i<parts.length;i+=2) {
      if (parts[i]!.includes(marker)) anchors.add(parts.slice(0,i+1).join(""));
    }
  }
  return { subjects:[...targets].join(","), anchors:[...anchors].join(",") };
}

// On the first unmeasured warm-up only. Intersections with selector tokens
// are possible invalidations, not proof of an engine-level dependency.
function watchPress() {
  const w = globalThis as any;
  const changed = new Set<string>(), tree = new Set<string>();
  function collect(records: any[]) {
    for (const r of records) {
      if (r.type === "childList") {
        for (const node of [...r.addedNodes,...r.removedNodes]) {
          if (node.nodeType !== 1) continue;
          for (const el of [node,...node.querySelectorAll("*")]) {
            for (const key of el.getAttributeNames()) tree.add("[" + key + "]");
            for (const name of el.classList) tree.add("." + name);
          }
        }
        continue;
      }
      const key = r.attributeName, value = r.target.getAttribute(key);
      if (value === r.oldValue) continue;
      changed.add("[" + key + "]");
      if (key === "class") {
        const before = new Set<string>((r.oldValue || "").split(/\s+/));
        for (const name of r.target.classList) if (!before.delete(name)) changed.add("." + name);
        for (const name of before) if (name) changed.add("." + name);
      }
    }
  }
  const observer = new w.MutationObserver(collect);
  observer.observe(w.document,{subtree:true,attributes:true,attributeOldValue:true,childList:true});
  return () => {
    collect(observer.takeRecords());
    observer.disconnect();
    return { changed:[...changed], tree:[...tree] };
  };
}
type Changes = ReturnType<ReturnType<typeof watchPress>>;
async function explain(page: Page, rules: Rule[], found: Rule[], changes: Changes) {
  if (!found.length) return;
  const locate = sourceIndex(rules);
  for (const rule of found) {
    const query = projections(rule.full);
    const counts = await page.evaluate(({subjects,anchors}) => {
      const doc = (globalThis as any).document, root = doc.querySelector("[data-insp-root]");
      function count(text: string) {
        try {
          const nodes = Array.from<any>(doc.querySelectorAll(text));
          return nodes.length + " panel=" + nodes.filter(el => root.contains(el)).length;
        } catch { return "unresolved " + text; }
      }
      return { subjects:count(subjects), anchors:count(anchors) };
    },query);
    const tokens = new Set(Array.from(rule.full.matchAll(/\[([\w-]+)[^\]]*\]|\.[\w-]+/g),
      m => m[1] ? "[" + m[1] + "]" : m[0]));
    const candidates = (keys: string[]) => keys.filter(k => tokens.has(k)).join(",") || "unknown";
    log("FOUND","#"+rule.id,locate(rule),rule.full,"subjects="+counts.subjects,"anchors="+counts.anchors,
      "possible changed="+candidates(changes.changed),"inserted/removed="+candidates(changes.tree));
  }
}

type Trial = Awaited<ReturnType<typeof measure>>;
type Saving = { rules: Rule[]; gain: number };

async function investigate(s: Screen, deadline: number) {
  const {page} = s;
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Performance.enable");
  const references: Trial[] = [];
  const durations: number[] = [];
  const failures: string[] = [];
  const enough = (sets: number) => deadline-Date.now() > sets*Math.max(35_000, ...durations) + 10_000;

  async function warm(observe = false) {
    const action = await prepare(s,colours[3]!);
    const watcher = observe ? await page.evaluateHandle(watchPress) : undefined;
    await Promise.all([action.run(),page.waitForTimeout(5000)]);
    if (watcher) {
      try { return await watcher.evaluate(stop => stop()); }
      finally { await watcher.dispose(); }
    }
  }
  // Discover sheets after Email and its dynamic controls have been used.
  const started = Date.now();
  const changes = await warm(true);
  const sheet = await page.evaluateHandle(inventory,sources);
  const rules = (await sheet.evaluate(x => x.list)).map(classify);
  const has = rules.filter(r => r.has);
  if (!has.length) throw new Error("No :has rules in document.styleSheets");
  let base = 0, steps = 0;
  async function run(mode: string, out: Rule[], step = false, group = out) {
    const first = mode === "BASE";
    const since = first ? started : Date.now();
    const counts = ["rules="+group.length,"selectors="+group.reduce((n,r) => n+r.selectors,0),
      ":has selectors="+group.reduce((n,r) => n+r.relational,0)];
    if (!first) await sheet.evaluate((x,ids) => x.apply(ids),out.map(r => r.id));
    const trials: Trial[] = [];
    try {
      if (!first) await warm();
      for (let i=0;i<3;i++) {
        const row = await measure(s,cdp,mode,i+1);
        trials.push(row);
        if (first) references.push(row);
        const ref = references[i]!;
        const diff = difference(ref.shot,row.shot) ||
          (ref.action !== row.action ? ref.action+" -> "+row.action : "") ||
          (ref.result.status !== row.result.status ? ref.result.status+" -> "+row.result.status : "");
        log("PANEL",mode,size,1,i+1,diff ? "DIFFERENT "+diff : "SAME");
        if (step && i === 0 && Math.abs(row.per-base) > .30*base) break;
      }
    } catch (err) {
      if (first || page.isClosed()) throw err;
      failures.push(mode);
      log(step ? "STEP" : "SPEED",mode,...counts,"UNAVAILABLE",reason(err));
      return NaN;
    }
    if (trials.length === 3) durations.push(Date.now()-since);
    const mid = (f: (t: Trial) => number) => median(trials.map(f));
    const per = mid(t => t.per);
    if (step) {
      log("STEP",out.map(r => "#"+r.id).join(","),round(per)+" ms/round",mode,...counts,"n="+trials.length,
        ...(out.length === 1 ? [out[0]!.full] : []));
    } else {
      log("SPEED",mode,"median",...counts,"ms/round="+round(per),"rounds="+mid(t => t.rounds),
        "long tasks="+mid(t => t.result.tasks),"sum="+round(mid(t => t.result.sum)),
        "gap="+round(mid(t => t.result.gap1)));
    }
    return per;
  }

  async function bySource(pool: Rule[], residual = false) {
    const savings: Saving[] = [];
    for (const group of groups) {
      const subset = pool.filter(r => r.group === group);
      const mode = (residual ? "E + non-has " : "E ") + group;
      if (!subset.length) {
        log("SPEED",mode,"rules=0","selectors=0","no rules to remove");
        continue;
      }
      if (residual && !enough(2)) break;
      const per = await run(mode,residual ? [...has,...subset] : subset,false,subset);
      if (per < base) savings.push({rules:subset,gain:base-per});
    }
    return savings.sort((a,b) => b.gain-a.gain);
  }

  try {
    base = await run("BASE",[]);
    const residual = await run("E",has);
    const pending = await bySource(has);
    const found: Rule[] = [];

    // Each half is tested alone against the full BASE. Descend the strongest
    // branch first, saving other positive branches for the remaining budget.
    // A step is one measured subset, including the second half of each split.
    while (pending.length) {
      const {rules:branch} = pending.shift()!;
      if (branch.length === 1) { found.push(branch[0]!); continue; }
      if (steps >= 45 || !enough(4)) continue;
      const cut = Math.ceil(branch.length/2);
      const next: Saving[] = [];
      for (const half of [branch.slice(0,cut),branch.slice(cut)]) {
        if (steps >= 45 || !enough(4)) break;
        const per = await run("SEARCH "+(++steps)+" "+half[0]!.group,half,true);
        if (per < base) next.push({rules:half,gain:base-per});
      }
      next.sort((a,b) => b.gain-a.gain);
      pending.push(...next.slice(1));
      pending.sort((a,b) => b.gain-a.gain);
      if (next.length) pending.unshift(next[0]!);
    }
    const selected = new Set(found);
    await run("ADD-BACK only found out",found);
    await run("ADD-BACK only found in",has.filter(r => !selected.has(r)));
    await sheet.evaluate(x => x.apply([]));
    await explain(page,rules,found,changes!);
    // The residual is the time left with :has removed. Keep it out for
    // these source-only tests, counting overlapping selector families once.
    if (residual > 3*1.4) {
      await bySource(rules.filter(r => !r.has && (r.sibling || r.negative || r.universal)),true);
    }
  } finally {
    await sheet.evaluate(x => x.restore());
    if (base) await run("BASE final",[]);
    await sheet.dispose();
    await cdp.detach();
  }
  expect(failures,"Incomplete measurements").toEqual([]);
}

it("isolates expensive CSS rules on SMALL Email border colour (press 1)", async () => {
  const deadline = Date.now() + whole - 12_000;
  const { editor, s } = await open();
  try {
    await limit(investigate(s,deadline),Math.max(1,deadline-Date.now()));
    expect(editor.errors).toEqual([]);
  } finally { await limit(editor.stop(),8000); }
},whole);
