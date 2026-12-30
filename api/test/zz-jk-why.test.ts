// Same SMALL fixture, trusted input, five-second window and log columns as zz-tidy-why.
// XR only detaches closed part panels during measurement.
import { Script } from "node:vm";
import { parse } from "postcss";
import admin from "../src/admin/router";
import { builderStyles } from "../src/admin/leadgen/builder-design";
import { listStyles } from "../src/admin/leadgen/builder-list";
import { sectionViewCss } from "../src/admin/leadgen/studio/section-view";
import { inspectorLayoutScript, inspectorLayoutStyles } from "../src/admin/leadgen/inspector/layout";
import { createDb, env } from "./helpers/x06-a2-sqlite";
import { clearTimeout, setTimeout } from "node:timers";
import type { CDPSession, Locator, Page, Request } from "playwright";
import { afterAll, expect, it, vi } from "vitest";
import { startEditor, type Editor } from "./helpers/dyn-look-p05-editor";
import { ready } from "./helpers/page-ready";

vi.hoisted(() => { vi.stubGlobal("__LG_DYN_LANES_OFF__", false); });
afterAll(() => { vi.unstubAllGlobals(); });

const whole = 30 * 60_000;
const defaults = ["BASE", "K", "J", "M", "N", "C2", "BASE", "L", "J2", "N2", "X", "X+K+C2", "BASE"] as const;
type Mode = typeof defaults[number] | "XR";
const variants: Record<Mode, string[]> = {
  BASE: [], XR: [], K: ["K"], J: ["J"], M: ["J","K"], N: ["J","K","C2"], C2: ["C2"],
  L: ["K","C2"], J2: ["J","J2"], N2: ["J","J2","K","C2"], X: ["X"], "X+K+C2": ["X","K","C2"],
};
const selected = process.env.SWITCHES?.split(",").map(s => s.trim()).filter(Boolean).map(name => {
  if (!Object.hasOwn(variants,name) || name === "BASE") throw new Error("Invalid SWITCHES entry " + name);
  return name as Mode;
});
const modes: readonly Mode[] = selected?.length ? ["BASE", ...selected, "BASE"] : defaults;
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

// engine.ts:374,1660,1708. Entries start hidden and are unhidden before
// binding widgets. layout.ts:973 measures only the open entry. A closed
// details WITHIN it still needs its summary, empty state and margins.
const studio = "[data-builder-studio] [data-insp-root] :is([data-insp-entry^=part-],[data-insp-entry=section-settings])";
const part = "[data-builder-studio] [data-insp-entry^=part-]";
const root = "[data-insp-root]";
const entry = root + " [data-insp-entry]";
const openOnly = ":where(:not([hidden]))";
const openAncestor = " :where([data-insp-entry]:not([hidden]))";
const tabs = root + " .studio-tabs";
const colour = "[data-look-input]:has([data-look-control=colour])";
// shell.ts:544,547,600. The row owns the key even when the holder is redrawn.
// Include the second gradient colour, state fills and composite state shadows.
// Each arm of :is costs one attribute, just like the old :has argument.
const plain = ':is([data-look-key$=colour],[data-look-key$=colour2],[data-look-key$=".fill"],[data-look-key$=".shadow"])>[data-look-input]';
const xRule = "[data-builder-studio] " + entry + "[hidden]{content-visibility:hidden}";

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

function sheets(mode: Mode) {
  const on = (flag: string) => variants[mode].includes(flag);
  let section = sectionViewCss, design = builderStyles, layout = inspectorLayoutStyles;
  if (on("K")) section = swap(section, colour, plain);
  if (on("J")) section = swap(section, studio, studio + openOnly);
  if (on("J2")) {
    // builderStyles includes panel-pieces. The other arms of its :is (frame,
    // developer) and the builder-wide selectors must remain untouched.
    design = swap(design, studio, studio + openOnly);
    design = swap(design, part, part + openOnly);
    design = swap(design, tabs, root + openAncestor + " .studio-tabs");
    // Keep non-entry siblings (save notice, changes, developer tools) eligible.
    layout = swap(layout, entry, entry + openOnly);
    layout = layout.replaceAll(/\[data-insp-root\] (?!\[data-insp-entry\])([a-z]*)/g,
      root + " $1:where(:not([data-insp-entry][hidden] *))");
  }
  // builder-design.ts:101 already makes closed panels display:none!important.
  if (on("X")) section += "\n" + xRule;
  return { section, design, layout, script: on("C2") ? repairedC() : inspectorLayoutScript };
}

function emitted(html: string, mode: Mode) {
  const { section, design, layout, script } = sheets(mode);
  // Replace complete exports, including every copy if a sheet is repeated.
  // builder-list has no Studio panel prefix. Its offers-list host is unrelated.
  html = swap(html, builderStyles, design);
  html = swap(html, sectionViewCss, section);
  html = swap(html, inspectorLayoutStyles, layout);
  return swap(html, inspectorLayoutScript, script);
}

// The fixture fulfills routes in-process. Intercept the real response before
// Playwright receives a single byte, retaining the fixture's DB, KV and headers.
async function withEmission<T>(path: string, mode: Mode, load: () => Promise<T>) {
  const request = admin.request.bind(admin);
  let patched = false, error: unknown;
  const spy = vi.spyOn(admin, "request").mockImplementation(async (...args) => {
    const res = await request(...args);
    if (args[0] !== path) return res;
    try {
      const body = emitted(await res.text(), mode);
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

// Browser-free load check. Count rules, not occurrences in a selector list.
it("checks emitted Studio styles and layout script for every switch", async () => {
  const db = createDb();
  try {
    const id = "lgs_00000000000000000000000125";
    db.prepare("INSERT INTO leadgen_sections (public_id,section_name,activity,vertical,headline_text,content_json) VALUES (?,?,?,?,?,?)")
      .run(id,"Small","quote_funnel","finance","Choose a trail.",'{"components":[]}');
    const path = "/admin/leadgen/sections/" + id + "/edit?inspector=2";
    const load = async () => admin.request(path, {}, env(db));
    const response = await withEmission(path,"BASE",load);
    expect(response.status).toBe(200);
    const html = await response.text();
    const count = (css: string, token: string) => {
      let n = 0;
      parse(css).walkRules(rule => { if (rule.selector.includes(token)) n++; });
      return n;
    };
    log("PREFIX","section="+count(sectionViewCss,studio),"design parts="+count(builderStyles,part),
      "design folds="+count(builderStyles,studio),"design tabs="+count(builderStyles,tabs),
      "list entries="+count(listStyles,"[data-insp-entry"),"list emitted="+html.includes(listStyles),
      "layout root="+count(inspectorLayoutStyles,root),"including entry="+count(inspectorLayoutStyles,entry));
    expect(listStyles.includes("[data-insp-entry")).toBe(false);
    const full = sheets("N2");
    expect(count(full.section,studio + openOnly)).toBe(count(sectionViewCss,studio));
    expect(count(full.design,openOnly) + count(full.design,openAncestor)).toBe(19);
    expect(count(full.layout,openOnly) + count(full.layout,":where(:not([data-insp-entry][hidden] *))")).toBe(35);
    const routed = await (await withEmission(path,"N2",load)).text();
    expect([full.section,full.design,full.layout,full.script].every(s => routed.includes(s))).toBe(true);
    for (const mode of Object.keys(variants) as Mode[]) {
      const out = emitted(html, mode);
      const on = (flag: string) => variants[mode].includes(flag);
      expect(out === html, mode).toBe(mode === "BASE" || mode === "XR");
      const scope = studio + (on("J") ? openOnly : "");
      expect(out.includes(scope + " [data-look-input]," + scope + " " + (on("K") ? plain : colour) +
        "{flex:1 0 100%;min-width:0;max-width:100%}"), mode).toBe(true);
      expect(out.includes(colour),mode).toBe(!on("K"));
      expect(out.includes(studio + openOnly), mode).toBe(on("J"));
      expect(out.includes(part + openOnly), mode).toBe(on("J2"));
      expect(out.includes(entry + openOnly), mode).toBe(on("J2"));
      expect(out.includes(xRule), mode).toBe(on("X"));
      expect(out.includes(inspectorLayoutScript), mode).toBe(!on("C2"));
    }
    new Script(repairedC());
  } finally { db.close(); }
}, 30_000);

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
        await page.addInitScript(name => {
          const w = globalThis as any;
          if (w.top === w) w.__TIDY_SWITCH__ = name;
        }, variants[mode].includes("C2") ? "C" : "BASE");
        await page.setViewportSize({ width: 1280, height: 1000 });
        const path = `/admin/leadgen/sections/${ids.sections[email]}/edit?quote_id=${ids.quote}`;
        await withEmission(path,mode,() => page.goto("https://studio.test"+path, {
          waitUntil: route === "outline" ? "load" : "domcontentloaded",
        }));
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
      const probe = await page.evaluate(() => {
        const w = globalThis as any, p = w.__TIDY_PROBE__;
        const closed = Array.from<any>(w.document.querySelectorAll("[data-builder-studio] [data-insp-root] [data-insp-entry][hidden]"));
        const styles = closed.map(el => w.getComputedStyle(el));
        return p && { name: p.mode, removed: p.removedRules, closed: closed.length,
          none: styles.filter(s => s.display === "none").length,
          skipped: styles.filter(s => s.contentVisibility === "hidden").length };
      });
      if (probe?.name !== (variants[mode].includes("C2") ? "C" : "BASE") || probe.removed !== 0)
        throw new Error("unexpected instrumentation " + JSON.stringify(probe));
      log("OPENED", mode, size, route, s.count + " parts", "1280x1000", "closed="+probe.closed,
        "display:none="+probe.none,"content-visibility:hidden="+probe.skipped);
      if (!probe.closed || (variants[mode].includes("X") && probe.skipped !== probe.closed))
        throw new Error("unexpected closed panels " + JSON.stringify(probe));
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

type Press = 1 | 2 | 3;
type Action = { entry: string; label: string; value?: string; event: "pointerdown" | "keydown"; run(): Promise<void> };
const colours = ["#C2185B", "#27836A", "#5731AD"];
const merged = '[data-look-key="box.border.colour"]';
async function prepare(s: Screen, press: Press, i: number): Promise<Action> {
  const { page } = s;
  const entry = press <= 2 ? email : choice;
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
  const input = await picker(style).locator('option[value="input"]').count() ? "input" : undefined;
  if (input) await role(style, input);
  const { row, selector } = await reveal(style, [merged], input);
  if (press === 1) {
    const box = row.locator("input[type=text]:visible").first();
    const more = row.locator("details[data-insp-own]:not([open]) > summary:visible").first();
    if (!await box.isVisible() && await more.isVisible()) await more.click();
    return type(box, colours[i]!, selector);
  }
  return click(row.locator(":scope > button[data-look-reset]:visible"), "Border colour Reset");
}

type Result = {
  start: number; closedReads: number;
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
  const result: Result = { start: -1, closedReads: 0, gap1: 0, gap2: 0, draft: null, tasks: 0, max: 0, sum: 0, canvas: null, frames: 0, probe: 0, status: "" };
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
    return JSON.stringify([props?.dyn?.choice_look?.min_height, look?.answer_card?.["size.min_height"]]);
  }
  const before = draft();
  if (before === undefined) throw new Error("no draft for " + entry);

  // Reuse the target between draws. Avoid layout/geometry polling. A new
  // document or replaced node gets an immediate read, in-place CSS at 10 Hz.
  let frame = doc.getElementById("lg-studio-canvas-frame"), child: any, target: any, next = 0;
  const q = '[data-lg-question="' + id + '"]';
  const selector = press <= 2 ? "input.lg-input" + q + ", " + q + " input.lg-input"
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
    return press <= 2 ? style.borderTopColor : style.minHeight;
  }
  function readCanvas(t: number) {
    try { return canvas(t); } catch { return undefined; } // frame navigating
  }
  const prior = readCanvas(now());
  // Catch direct measurements as well as layoutRead(). Use the same hooks
  // on every visit. Hidden tabs in the active panel aren't closed entries.
  const undo: (() => void)[] = [];
  function instrument(owner: any, keys: string[]) {
    for (const key of keys) {
      const desc = Object.getOwnPropertyDescriptor(owner,key);
      if (!desc?.configurable) continue;
      const field = desc.get ? "get" : "value";
      const wrapped = new Proxy(desc[field], {
        apply(fn, self, args) {
          const el = key === "getComputedStyle" ? args[0] : self;
          if (start >= 0 && el?.closest?.("[data-insp-root] [data-insp-entry][hidden]") && now() < start + 5000)
            result.closedReads++;
          return Reflect.apply(fn,self,args);
        },
      });
      Object.defineProperty(owner,key,{ ...desc, [field]:wrapped });
      undo.push(() => Object.defineProperty(owner,key,desc));
    }
  }
  instrument(w,["getComputedStyle"]);
  instrument(w.Element.prototype,["getClientRects","getBoundingClientRect","checkVisibility",
    "clientWidth","clientHeight","clientTop","clientLeft","scrollWidth","scrollHeight","scrollTop","scrollLeft"]);
  instrument(w.HTMLElement.prototype,["offsetWidth","offsetHeight","offsetTop","offsetLeft","offsetParent","innerText"]);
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
      result.max = Math.max(result.max, item.duration);
      result.sum += item.duration;
    }
  }
  const observer = new w.PerformanceObserver((list: any) => tally(list.getEntries()));
  observer.observe({ type: "longtask" });
  function stop() {
    if (done) return;
    done = true;
    for (const restore of undo) restore();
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

async function measure(s: Screen, press: Press, action: Action, trial: number) {
  const { page, mode } = s, entry = action.entry;
  const config: Probe = { press, entry, id: s.ids[entry]!, event: action.event, value: action.value ?? "" };
  const cdp = await page.context().newCDPSession(page);
  const parked = mode === "XR" ? await page.evaluateHandle(() => {
    const doc = (globalThis as any).document;
    const closed = Array.from<any>(doc.querySelectorAll('[data-insp-root] [data-insp-entry^="part-"][hidden]'));
    if (!closed.length) throw new Error("XR found no closed parts");
    const places = closed.map(el => {
      const marker = doc.createComment("XR");
      el.replaceWith(marker);
      return () => marker.replaceWith(el);
    });
    return () => { for (const restore of places) restore(); };
  }) : undefined;
  try {
    await cdp.send("Performance.enable");
    const dom = await attached(page);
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
      log("ROUNDS",mode,press,rounds,round(ms),rounds ? round(ms/rounds) : "NA",b.layouts-a.layouts,
        round(1000*(b.layout-a.layout)),round(1000*(b.script-a.script)),
        "Nodes="+a.nodes+"->"+b.nodes,"page="+dom.page+"->"+after.page,"panel="+dom.panel+"->"+after.panel,
        "try="+trial,"window="+round(1000*(b.time-a.time)),"lead="+round(1000*(start-a.time)));
      return { result, rounds, per: rounds ? ms/rounds : NaN };
    } finally {
      await probe.evaluate(x => x.stop()).catch(() => {});
      await probe.dispose().catch(() => {});
    }
  } finally {
    await cdp.detach().catch(() => {});
    if (parked) {
      await parked.evaluate(restore => restore());
      await parked.dispose();
    }
  }
}

const metrics = ["gap1", "gap2", "draft", "tasks", "max", "sum", "canvas", "frames", "probe"] as const;
function fields(result: Result) {
  return metrics.map(key => key + "=" + (result[key] === null ? "NA" : round(result[key])));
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

function panelReader(name: string) {
  return (early = false) => {
    const w = globalThis as any, root = w.document.querySelector("[data-insp-root]");
    const owner = root?.querySelector('[data-insp-entry="' + name + '"]:not([hidden])');
    const missing = !owner?.getClientRects().length;
    if (missing && !early) throw new Error("missing visible panel " + name);
    const selector = "[data-look-key],[data-look-preset],[data-insp-control],[data-part-fold],[data-insp-group],[data-insp-tab-btn]";
    function rowName(el: any) {
      const d = el.dataset;
      const key = d.lookKey || d.lookPreset || d.inspControl || d.partFold || d.inspGroup || d.inspTabBtn;
      const label = el.querySelector(":scope > [data-part-caption],:scope > .form-label,:scope > summary")?.textContent.trim();
      return label && label !== key ? label + " (" + key + ")" : String(key);
    }
    const margins: string[] = [];
    const textOwners: Record<string,string> = {};
    const rows: Record<string, string[]> = {}, containers: Record<string, string[]> = {};
    const order: string[] = missing ? ["missing visible panel " + name] : [];
    for (const el of root ? [root,...root.querySelectorAll("*")] : []) {
      if (!el.checkVisibility({ visibilityProperty:true, opacityProperty:true, contentVisibilityAuto:true })) continue;
      const rects = Array.from<any>(el.getClientRects()).filter(r => r.width && r.height)
        .map(r => [r.x,r.y,r.width,r.height]);
      if (!rects.length) continue;
      const row = el.closest(selector);
      const label = row ? rowName(row) : el.closest("[data-insp-tab]")?.dataset.inspTab || name;
      const style = w.getComputedStyle(el);
      if (el.matches("details.lg-insp-group:not([open])[data-after-setting]")) {
        margins.push(label + " margin-top=" + style.marginTop);
      }
      const value = el.localName === "select" ? el.selectedOptions[0]?.label :
        el.localName === "input" || el.localName === "textarea" ? el.value : undefined;
      const text = Array.from<any>(el.childNodes).filter(n => n.nodeType === 3).map(n => n.data.trim()).join("");
      if (row && text) textOwners[text] = label;
      const box = JSON.stringify({ tag:el.localName, marginTop:style.marginTop, rects, value,
        checked:el.checked, disabled:el.disabled, pressed:el.getAttribute("aria-pressed"),
        expanded:el.getAttribute("aria-expanded"), placeholder:el.placeholder, text,
        color:style.color, background:style.backgroundColor, font:style.font, transform:style.textTransform,
        ...(el.hasAttribute("data-look-input") ? {flex:style.flex,minWidth:style.minWidth,maxWidth:style.maxWidth} : {}) });
      ((row ? rows : containers)[label] ??= []).push(box);
      order.push(label);
    }
    if (!order.length && !early) throw new Error("empty panel");
    return { rows, containers, order, text: String(root?.innerText ?? "").split("\n"), textOwners, margins };
  };
}
async function snapshot(page: Page, entry: string) {
  const reader = await page.evaluateHandle(panelReader,entry);
  try { return await reader.evaluate(read => read()); }
  finally { await reader.dispose(); }
}
type Panel = Awaited<ReturnType<typeof snapshot>>;

// Compare by owner before falling back to panel wrappers. Otherwise a missing
// margin produces three anonymous parent heights and hides the actual row.
function differences(base: Panel, after: Panel) {
  const out: string[] = [];
  function change(before?: string, after?: string) {
    if (!before || !after) return before ? "removed" : "added";
    const a = JSON.parse(before), b = JSON.parse(after);
    const key = [...new Set([...Object.keys(a),...Object.keys(b)])]
      .find(k => JSON.stringify(a[k]) !== JSON.stringify(b[k]))!;
    return a.tag + " " + key + " " + JSON.stringify(a[key]) + " -> " + JSON.stringify(b[key]);
  }
  for (const field of ["rows","containers"] as const) {
    const left = base[field], right = after[field];
    for (const name of new Set([...Object.keys(left), ...Object.keys(right)])) {
      const a = left[name] ?? [], b = right[name] ?? [];
      for (let i=0; i<Math.max(a.length,b.length); i++) {
        if (a[i] === b[i]) continue;
        out.push(name + " box[" + i + "] " + change(a[i],b[i]));
        if (out.length === 3) return out;
      }
    }
  }
  for (const field of ["order","text"] as const) {
    const a = base[field], b = after[field];
    for (let i=0; i<Math.max(a.length,b.length); i++) {
      if (a[i] === b[i]) continue;
      const name = field === "order" ? a[i] || b[i] :
        base.textOwners[a[i]?.trim() ?? ""] || after.textOwners[b[i]?.trim() ?? ""] || a[i] || b[i] || "panel";
      out.push(name + " " + field + "[" + i + "] " + JSON.stringify(a[i]) + " -> " + JSON.stringify(b[i]));
      if (out.length === 3) return out;
    }
  }
  return out;
}

type PanelPair = { early: Panel; settled: Panel };
async function switched(s: Screen, entry: string, tab?: string): Promise<PanelPair> {
  const owner = panel(s.page,entry);
  const button = tab ? owner.locator('[data-insp-tab-btn="' + tab + '"]:visible').first() : outline(s,entry);
  // Schedule in capture phase. Playwright may return from click several frames later.
  const reader = await s.page.evaluateHandle(panelReader,entry);
  const pending = await reader.evaluateHandle(read => {
    const w = globalThis as any;
    const early = new Promise<ReturnType<typeof read>>((resolve,reject) => {
      w.addEventListener("click", () => w.requestAnimationFrame(() => {
        try { resolve(read(true)); } catch (e) { reject(e); }
      }), { capture:true, once:true });
    });
    early.catch(() => {});
    return { early };
  });
  try {
    await button.click();
    const early = await limit(pending.evaluate(x => x.early),12_000);
    const active = owner.locator(tab ? '[data-insp-tab="' + tab + '"]' : '[data-insp-tab]:not([hidden])').first();
    await active.waitFor();
    await settle(active);
    if (!await ready(s.page)) throw new Error(entry + " did not settle");
    return { early, settled:await reader.evaluate(read => read()) };
  } finally {
    await pending.dispose();
    await reader.dispose();
  }
}

async function checkPanels(s: Screen, bases: Map<string,PanelPair>, failures: Set<string>) {
  const { mode } = s;
  const steps = [
    ["outline Choice",choice], ["back to Email",email],
    ["Email Content",email,"Content"], ["back to Email Style",email,"Style"],
    ["outline Text","part-text"], ["first Text Style","part-text","Style"],
  ] as const;
  for (const [state,entry,tab] of steps) {
    let pair: PanelPair;
    try { pair = await switched(s,entry,tab); }
    catch (e) {
      log("PANEL",mode,state,"UNAVAILABLE",reason(e));
      failures.add(mode + "/" + state);
      continue;
    }
    if (mode === "BASE") bases.set(state,pair);
    const base = bases.get(state);
    for (const phase of ["early","settled"] as const) {
      const diff = base ? differences(base[phase],pair[phase]) : ["missing BASE"];
      if (diff.length) failures.add(mode + "/" + state + "/" + phase);
      const own = phase === "early" && base ? differences(base.settled,base.early) : [];
      log("PANEL",mode,state,phase,diff.length ? diff.join(" / ") : "SAME",
        ...(own.length ? ["BASE's own early vs settled " + own.join(" / ")] : []));
    }
  }
}

type Measurement = Awaited<ReturnType<typeof measure>>;
type Reference = { panel: Panel; label: string; status: string };
type Trial = Measurement & { same: boolean };
const presses = [1,2,3] as const;
const groups: Press[][] = [[1,2],[3]];

it("measures SMALL Border colour, Reset and Minimum answer height", async () => {
  const deadline = Date.now() + whole - 15_000;
  const remaining = () => Math.max(1,deadline-Date.now());
  const failures = new Set<string>();
  const references = new Map<string,Reference>();
  const bases = new Map<string,PanelPair>(), checked = new Set<Mode>();
  const closed: string[] = [];
  const visits = modes.map(mode => ({ mode, rows: { 1: [] as Trial[], 2: [] as Trial[], 3: [] as Trial[] } }));
  log("UNITS","ms over 5s from trusted input","ROUNDS switch press rounds style-ms ms/round layouts layout-ms script-ms nodes before->after",
    "X adds content-visibility:hidden to display:none","table medians of 3 per press");
  for (const [index,{mode,rows}] of visits.entries()) {
    log("VISIT",index+1,mode);
    // As in 88-release, pair colour with its own Reset. Start the number
    // on a fresh SMALL page so focus, scroll and the draft start identically.
    for (const group of groups) {
      if (remaining() < 10_000) { failures.add("30 minute limit"); break; }
      const opening = open(mode);
      let opened: Awaited<typeof opening>;
      try {
        opened = await limit(opening,remaining());
        if (!opened) throw new Error("could not open " + mode);
        const { editor, s } = opened;
        for (let i=0; i<3; i++) for (const press of group) {
          const key = press + "/" + i, where = [mode,size,press,i+1];
          let phase = "prepare", measured = false;
          try {
            const action = await limit(prepare(s,press,i),Math.min(remaining(),press === 3 ? 65_000 : 35_000));
            phase = action.label;
            const trial = await limit(measure(s,press,action,i+1),Math.min(remaining(),25_000));
            const { result } = trial;
            if (mode === "BASE" || mode === "J")
              closed.push(mode + " visit=" + (index+1) + " press=" + press + " try=" + (i+1) + " reads=" + result.closedReads);
            log("SPEED",...where,...fields(result),phase,result.status);
            measured = true;
            const shot = await limit(snapshot(s.page,action.entry),Math.min(remaining(),12_000));
            if (i === 0 && (!index || mode === "C2")) log("MARGINS",mode,press,...shot.margins);
            if (!index) references.set(key,{panel:shot,label:phase,status:result.status});
            const ref = references.get(key);
            const diff = ref ? differences(ref.panel,shot) : ["missing first BASE"];
            if (ref && ref.label !== phase) diff.push("action " + ref.label + " -> " + phase);
            if (ref && ref.status !== result.status) diff.push(phase + " " + ref.status + " -> " + result.status);
            log("PANEL",...where,diff.length ? "DIFFERENT " + diff.slice(0,3).join(" / ") : "SAME",index ? "vs BASE" : "reference");
            rows[press].push({ ...trial, same: !diff.length });
            if (diff.length || !result.status.startsWith("draft=") || !trial.rounds) failures.add([index+1,mode,press].join("/"));
          } catch (e) {
            failures.add([index+1,mode,press].join("/"));
            log(measured ? "PANEL" : "SPEED",...where,"UNAVAILABLE",phase,reason(e));
            if (/exceeded \d+ ms/.test(String(e)) || s.page.isClosed()) throw e;
          }
        }
        if (group.includes(2) && !checked.has(mode)) {
          checked.add(mode);
          await limit(checkPanels(s,bases,failures),remaining());
        }
        if (editor.errors.length) throw new Error("page errors " + editor.errors.length + " " + editor.errors[0]);
      } catch (e) {
        if (!opened) void opening.then(late => late?.editor.stop()).catch(() => {});
        if (/browserType.launch|Executable doesn't exist/.test(String(e))) throw e;
        failures.add([index+1,mode,group].join("/"));
        log("INCOMPLETE",mode,group.join(","),reason(e));
      } finally {
        if (opened) await limit(opened.editor.stop(),5000).catch(e => log("STOP",mode,reason(e)));
      }
    }
    if (remaining() < 10_000 && index+1 < visits.length) { failures.add("30 minute limit"); break; }
  }
  log("READS CLOSED",...closed);
  for (const press of presses) {
    log("TABLE","SMALL press " + press);
    log("TABLE","switch","gap","long tasks","rounds","ms per round","panel");
    const columns = [(t: Trial) => t.result.gap1, (t: Trial) => t.result.tasks, (t: Trial) => t.rounds, (t: Trial) => t.per];
    const values = visits.map(({rows}) => columns.map(f => rows[press].length === 3 ? median(rows[press].map(f)) : NaN));
    const means = values[0]!.map((v,j) => (v + values.at(-1)![j]!) / 2);
    for (const [index,{mode,rows}] of visits.entries()) {
      const trials = rows[press];
      const cells = values[index]!.map((v,j) => {
        if (!Number.isFinite(v)) return "NA";
        if (!selected?.length) return round(v);
        const mean = means[j]!;
        return round(v) + " (" + (mean > 0 ? round(100*v/mean) + "%" : "NA") + ")";
      });
      log("TABLE",mode,...cells,
        trials.length !== 3 ? "INCOMPLETE " + trials.length + "/3" : trials.every(t => t.same) ? "SAME" : "DIFFERENT");
    }
  }
  expect([...failures],"Incomplete measurements or different panel/draft").toEqual([]);
},whole);
