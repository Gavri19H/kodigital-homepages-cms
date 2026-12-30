import { clearTimeout, setTimeout } from "node:timers";
import type { CDPSession, Locator, Page, Request } from "playwright";
import { afterAll, expect, it, vi } from "vitest";
import { fixture, startEditor, type Editor, type Obj } from "./helpers/dyn-look-p05-editor";
import { ready } from "./helpers/page-ready";

vi.hoisted(() => { vi.stubGlobal("__LG_DYN_LANES_OFF__", false); });
afterAll(() => { vi.unstubAllGlobals(); });

const whole = 25 * 60_000;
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
  if (await picker(tab).count()) await tab.locator("select[data-here-role]:enabled").first().waitFor({ state: "attached" });
  await ready(tab.page(), { most: 500 });
}

async function selectPart(s: Screen, entry: string, direct = false) {
  const { page, ids } = s;
  const id = ids[entry]!;
  if (direct) await page.evaluate(q => (globalThis as any).__LG_INSPECTOR__.studio.select(q), id);
  else for (let i = 0; i < 20 && !await panel(page, entry).isVisible(); i++) {
    await outline(s, entry).click();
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
    let loaded: Screen | undefined;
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
        loaded = s;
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
      // A missing Email inspector must not prevent the other measurements.
      if (loaded && route === "studio") {
        log("OPENED", size, route, "Email setup failed", reason(e));
        return { editor, s: loaded };
      }
      log("OPEN FAILED", size, route, reason(e));
    }
    finally { page.off("request", track); page.setDefaultTimeout(5_000); }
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
    else await select.press(to > from ? "ArrowDown" : "ArrowUp");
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

type Press = 1 | 2 | 3 | 4 | 5 | 6;
type Action = { entry: string; label: string; value?: string; event: "pointerdown" | "keydown"; run(): Promise<void> };
const colours = ["#C2185B", "#27836A", "#5731AD", "#B45226"];
const original = '[data-insp-control$="/style/border-colour"]';
const merged = '[data-look-key="box.border.colour"]';
async function prepare(s: Screen, press: Press, i: number): Promise<Action> {
  const { page } = s;
  const entry = press <= 2 ? email : press <= 4 ? choice : press === 5 ? ["part-text", email, headline][i]! : headline;
  async function click(control: Locator, label: string): Promise<Action> {
    await control.click({ trial: true });
    return { entry, label, event: "pointerdown", run: () => control.click() };
  }
  async function type(box: Locator, value: string, path: string): Promise<Action> {
    if (!await box.isEditable()) throw new Error("not editable " + path);
    await box.click();
    await page.keyboard.press(press === 6 ? "ControlOrMeta+End" : "ControlOrMeta+a");
    if (!await box.evaluate((el: any) => el === el.ownerDocument.activeElement)) throw new Error("focus lost " + path);
    return { entry, value, label: path + " " + value, event: "keydown", async run() {
      for (const key of value) await page.keyboard.press(key);
      if (press !== 6) await page.keyboard.press("Tab");
    } };
  }
  if (press === 5) {
    if (await panel(page, entry).isVisible()) throw new Error("already selected " + entry);
    return click(outline(s, entry), "outline " + entry);
  }
  if (press === 6) {
    const content = await tabFor(s, entry, "Content");
    const { row } = await reveal(content, ['[data-insp-control="part-headline/content/headline"] textarea']);
    return type(row, ["bloom", "shade", "frost"][i]!, "Headline");
  }
  const style = await tabFor(s, entry, "Style");
  if (entry === choice) {
    await role(style, "answer_text");
    if (press === 3) {
      const { row } = await reveal(style, ['[data-insp-control$="/minimum-answer-height"] input[type=number]'], "answer_text");
      return type(row, ["140", "162", "184"][i]!, "Answer text / Minimum answer height");
    }
    const id = "part-choice/style/answer-text-size";
    const { row, selector } = await reveal(style, [`[data-look-preset="${id}"]`, `[data-insp-control="${id}"]`], "answer_text");
    const small = row.getByRole("button", { name: "Small", exact: true }).first();
    const label = await small.getAttribute("aria-pressed") === "true" ? "Medium" : "Small";
    return click(row.getByRole("button", { name: label, exact: true }).first(), selector + " " + label);
  }
  const input = await picker(style).locator('option[value="input"]').count() ? "input" : undefined;
  if (input) await role(style, input);
  const { row, selector } = await reveal(style, [original, merged], input);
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
  const { from, to } = await list.evaluate((el: any) => ({
    from: Number(el.selectedIndex),
    to: Array.from<any>(el.options).findIndex(o => !o.hidden && !o.disabled && /^Theme$/i.test(o.label.trim())),
  }));
  if (to < 0) throw new Error("no Theme in Border colour");
  // A closed native menu commits an adjacent option on a single arrow.
  if (Math.abs(to - from) === 1) {
    await list.click();
    await page.keyboard.press("Escape");
    return { entry, label: "Border colour Theme", event: "keydown", run: () => list.press(to < from ? "ArrowUp" : "ArrowDown") };
  }
  return { entry, label: "Border colour Theme" + (to === from ? " (already selected)" : ""), event: "pointerdown", async run() {
    await list.click();
    for (let n = 0; n < Math.abs(from - to); n++) await page.keyboard.press(to < from ? "ArrowUp" : "ArrowDown");
    await page.keyboard.press("Enter");
  } };
}

type Result = {
  gap1: number; gap2: number; draft: number | null; tasks: number; max: number; sum: number;
  canvas: number | null; frames: number; probe: number; status: string;
};
type Probe = { press: Press; id: string; entry: string; event: Action["event"] | "idle"; value: string };

// This function runs entirely in the main document, including the clock and
// the stop condition. Only the finished result travels back to the runner.
async function arm({ press, id, entry, event, value }: Probe) {
  const w = globalThis as any, doc = w.document, api = w.__LG_INSPECTOR__, studio = api.studio;
  const now = () => w.performance.now() as number;
  let start = -1, last = 0, raf = 0, timer = 0, done = false;
  const result: Result = { gap1: 0, gap2: 0, draft: null, tasks: 0, max: 0, sum: 0, canvas: null, frames: 0, probe: 0, status: "" };
  let finish!: (r: Result) => void;
  const finished = new Promise<Result>(resolve => { finish = resolve; });

  // draftSection clones the full tree in both builds. Take just the same
  // selected-node projection, including pending inspector edits. The bound
  // headline lives in headline_text, outside the component itself.
  function draft() {
    const node = studio.selected();
    if (node?.question_id !== id) return undefined;
    if (press === 6) return studio.titleText("headline_text");
    const edit = api.collect(node);
    const part = edit.changed ? edit.record : node;
    const props = part.props, look = part.look;
    if (press <= 2) return JSON.stringify([look?.input?.["box.border.colour"],
      props?.dyn?.field_appearance?.border_colour, part.design_overrides?.border_color]);
    if (press === 3) return JSON.stringify([props?.dyn?.choice_look?.min_height, look?.answer_card?.["size.min_height"]]);
    return JSON.stringify([props?.choice_text?.size, look?.answer_text?.["text.scale"], look?.answer_text?.["text.size"]]);
  }
  const before = press === 5 ? null : draft();
  if (before === undefined) throw new Error("no draft for " + entry);

  // The target panel may already exist, hidden. Observe only that panel,
  // starting when selected, and count a full second without rebuilding it.
  const panelSelector = '[data-insp-entry="' + entry + '"]';
  let current: any, quiet = 0;
  const changes = new w.MutationObserver(() => { quiet = now(); });
  function stable(t: number) {
    if (studio.selected()?.question_id !== id) { quiet = 0; return false; }
    if (!current?.isConnected) {
      current = doc.querySelector(panelSelector + ":not([hidden])");
      if (!current) return false;
      changes.disconnect();
      changes.observe(current, { subtree: true, childList: true, attributes: true, attributeFilter: ["hidden", "disabled", "aria-busy"] });
      quiet = t;
    }
    if (current.hidden || !current.querySelector("[data-insp-tab]:not([hidden])") ||
        current.querySelector('[data-insp-tab="Style"]:not([hidden]) select[data-here-role]:disabled')) {
      quiet = 0;
      return false;
    }
    if (!quiet) quiet = t;
    return t - quiet >= 1000 && current.getClientRects().length > 0;
  }

  // Reuse the target between draws. Avoid layout/geometry polling. A new
  // document or replaced node gets an immediate read, in-place CSS at 10 Hz.
  let frame = doc.getElementById("lg-studio-canvas-frame"), child: any, target: any, next = 0;
  const q = '[data-lg-question="' + id + '"]';
  const selector = press <= 2 ? "input.lg-input" + q + ", " + q + " input.lg-input"
    : press === 6 ? 'h1.lg-headline[data-question-id="' + id + '"]' : q + " [data-lg-choice]";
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
    if (press === 6) return target.textContent;
    const style = d.defaultView.getComputedStyle(target);
    return press <= 2 ? style.borderTopColor : press === 3 ? style.minHeight : style.fontSize;
  }
  function readCanvas(t: number) {
    try { return canvas(t); } catch { return undefined; } // frame navigating
  }
  const prior = press === 5 ? undefined : readCanvas(now());
  const rgb = press === 1 && value ? "rgb(" + value.slice(1).match(/../g)!.map(hex => parseInt(hex, 16)).join(", ") + ")" : "";
  function visible(v: string) {
    if (press === 1) return v === rgb;
    if (press === 3) return v === value + "px";
    if (press === 6) return v.includes(value);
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
    changes.disconnect();
    if (start < 0) result.status = "no trusted " + event;
    else if (press !== 5) {
      try {
        const after = draft();
        result.status = after === undefined ? "lost selection" : after === before ? "unchanged"
          : press === 6 ? (after.includes(value) ? "five letters" : "incomplete text") : "draft=" + after;
      } catch { result.status = "final draft unavailable"; }
    } else result.status = result.draft === null ? "panel not stable" : "stable (includes 1000 ms quiet)";
    finish(result);
  }
  function tick() {
    const t = now();
    if (start >= 0) {
      const gap = t - last;
      if (gap >= result.gap1) { result.gap2 = result.gap1; result.gap1 = gap; }
      else if (gap > result.gap2) result.gap2 = gap;
      result.frames++;
      if (t - start <= 5000) {
        if (result.draft === null) {
          try {
            const v = press === 5 ? stable(t) : draft();
            if (press === 5 ? v : v !== undefined && v !== before) {
              result.draft = now() - start;
              changes.disconnect();
            }
          } catch { /* e.g. a temporarily incomplete number */ }
        }
        if (press !== 5 && result.canvas === null) {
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
    start = now();
    timer = w.setTimeout(stop, 5000);
  }
  // Prime the loop so the first blocked frame spans two real callbacks.
  await new Promise<void>(resolve => w.requestAnimationFrame(() => { tick(); resolve(); }));
  if (event === "idle") begin();
  else w.addEventListener(event, begin, true);
  return { read() { if (start < 0) stop(); return finished; }, stop };
}

async function measure(s: Screen, press: Press, action?: Action) {
  const entry = action?.entry ?? email;
  const config: Probe = { press, entry, id: s.ids[entry]!, event: action?.event ?? "idle", value: action?.value ?? "" };
  const probe = await s.page.evaluateHandle(arm, config);
  try {
    await action?.run();
    const result = await probe.evaluate(x => x.read());
    if (!result.frames) throw new Error(result.status || "no frames");
    return result;
  } catch (e) {
    await probe.evaluate(x => x.stop()).catch(() => {});
    throw e;
  } finally { await probe.dispose(); }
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

async function takeProfile(cdp: CDPSession, action: Action) {
  await cdp.send("Profiler.enable");
  await cdp.send("Profiler.setSamplingInterval", { interval: 500 });
  await cdp.send("Profiler.start");
  const until = Date.now() + 3000;
  await action.run();
  await new Promise<void>(resolve => setTimeout(resolve, Math.max(0, until - Date.now())));
  return (await cdp.send("Profiler.stop")).profile;
}
type Profile = Awaited<ReturnType<typeof takeProfile>>;
type Frame = Profile["nodes"][number]["callFrame"];
function rank(profile: Profile) {
  const nodes = new Map(profile.nodes.map(n => [n.id, n]));
  const parent = new Map<number, number>();
  for (const n of profile.nodes) for (const child of n.children ?? []) parent.set(child, n.id);
  const functions = new Map<string, { frame: Frame; self: number; total: number }>();
  // A function may be reached through many callers. Credit each sample
  // only once to a recursive function, even if it occurs twice on the stack.
  for (const [i, leaf] of (profile.samples ?? []).entries()) {
    const ms = (profile.timeDeltas?.[i] ?? 500) / 1000;
    const seen = new Set<string>();
    for (let id: number | undefined = leaf; id !== undefined; id = parent.get(id)) {
      const frame: Frame | undefined = nodes.get(id)?.callFrame;
      if (!frame || /^\((root|idle|program|garbage collector)\)$/.test(frame.functionName)) continue;
      const key = [frame.scriptId, frame.lineNumber, frame.columnNumber, frame.functionName].join(":");
      if (seen.has(key)) continue;
      seen.add(key);
      const item = functions.get(key) ?? { frame, self: 0, total: 0 };
      if (id === leaf) item.self += ms;
      item.total += ms;
      functions.set(key, item);
    }
  }
  return [...functions.values()];
}

async function profile(s: Screen) {
  const action = await prepare(s, 1, 3);
  const cdp = await s.page.context().newCDPSession(s.page);
  try {
    const data = await takeProfile(cdp, action);
    const functions = rank(data);
    log("PROFILE WINDOW", s.size, 1, 4, action.label, "500 us", ((data.endTime - data.startTime) / 1000).toFixed(1) + " ms");
    // Enabling the debugger can itself change timings. Request script
    // offsets and source only after the last sample has been collected.
    const offsets = new Map<string, number>();
    cdp.on("Debugger.scriptParsed", e => offsets.set(e.scriptId, e.startLine));
    await cdp.send("Debugger.enable");
    const sources = new Map<string, string[]>();
    for (const by of ["self", "total"] as const) {
      const top = functions.filter(f => f[by] > 0).sort((a, b) => b[by] - a[by]).slice(0, 10);
      if (!top.length) log("PROFILE", s.size, 1, 4, by, "no sampled functions");
      for (const [i, item] of top.entries()) {
        const { functionName, scriptId, url, lineNumber, columnNumber } = item.frame;
        const line = lineNumber - (offsets.get(scriptId) ?? 0);
        if (!sources.has(scriptId)) {
          const source = await cdp.send("Debugger.getScriptSource", { scriptId }).catch(() => null);
          sources.set(scriptId, source?.scriptSource.split(/\r?\n/) ?? []);
        }
        const excerpt = sources.get(scriptId)![line]?.slice(0, 60);
        log("PROFILE", s.size, 1, 4, by, i + 1, item[by].toFixed(2) + " ms", functionName || "(anonymous)",
          (url || "(inline)") + ":" + (lineNumber + 1) + ":" + (columnNumber + 1),
          "script " + scriptId + " line " + (line + 1), JSON.stringify(excerpt ?? "(source unavailable)"));
      }
    }
  } finally { await cdp.detach().catch(() => {}); }
}

const presses: Press[] = [1, 2, 3, 4, 5, 6];
it("measures six editor presses at 1280", async () => {
  const missing: Size[] = [];
  const measurements = new Map<string, Result[]>();
  let baseline = false;
  log("UNITS", "ms except task and frame counts", "draft for 5 includes 1000 ms stable", "NA = not observed", "probe = frame sampling work");
  for (const size of ["SMALL", "BIG"] as const) {
    const opened = await open(size).catch(e => { log("OPEN FAILED", size, reason(e)); });
    if (!opened) { missing.push(size); continue; }
    const { editor, s } = opened;
    try {
      if (!baseline) {
        try {
          const result = await limit(measure(s, 1), 10_000);
          log("BASE", size, ...fields([result]), result.status);
          baseline = true;
        } catch (e) { log("BASE FAILED", size, reason(e)); }
      }
      async function trial(press: Press, i: number) {
        let phase = "control";
        try {
          const action = await limit(prepare(s, press, i), 17_000);
          phase = action.label;
          const result = await limit(measure(s, press, action), 10_000);
          log("SPEED", size, press, i + 1, ...fields([result]), phase, result.status);
          const key = size + press;
          if (!measurements.has(key)) measurements.set(key, []);
          measurements.get(key)!.push(result);
        } catch (e) { log("SPEED", size, press, i + 1, "UNAVAILABLE", phase, reason(e)); }
      }
      for (let i = 0; i < 3; i++) { await trial(1, i); await trial(2, i); }
      for (const press of presses.slice(2)) for (let i = 0; i < 3; i++) await trial(press, i);
      await limit(profile(s), 40_000).catch(e => log("PROFILE", size, 1, 4, "UNAVAILABLE", reason(e)));
    } finally { await limit(editor.stop(), 5000).catch(e => log("STOP", size, reason(e))); }
  }
  for (const size of ["SMALL", "BIG"] as const) for (const press of presses) {
    const rows = measurements.get(size + press) ?? [];
    log("MEDIAN", size, press, "n=" + rows.length, ...fields(rows));
  }
  expect(missing, "sections that could not open").toEqual([]);
}, whole);
