import { performance } from "node:perf_hooks";
import { clearTimeout, setTimeout } from "node:timers";
import type { Locator, Page, Request } from "playwright";
import { afterAll, expect, it, vi } from "vitest";
import { startEditor, type Editor } from "./helpers/dyn-look-p05-editor";
import { ready } from "./helpers/page-ready";

vi.hoisted(() => { vi.stubGlobal("__LG_DYN_LANES_OFF__", false); });
const wholeTest = 20 * 60_000;
afterAll(() => { vi.unstubAllGlobals(); }, wholeTest);

const cases = [
  ["part-picture-answers", "Picture cards", "answer_text", "Answer text"],
  ["part-choice", "Choice", "answer_text", "Answer text"],
  ["part-choice", "Choice", "answer_card", "Answer card"],
  ["part-choice", "Choice", "answer_list", "Answer list"],
  ["part-multi-select", "Multi-select", "answer_text", "Answer text"],
  ["part-picture-answers", "Picture cards", "answer_text", "Answer text", "FAST"],
] as const;
type Log = (...fields: unknown[]) => void;
const seconds = (ms: number) => (ms / 1000).toFixed(3) + " s";
const errorText = (error: unknown) => String(error).replace(/\s+/g, " ");

const prefix = process.env.SEEN_AS ?? "local";
const opening = 60_000;
const reading = 30_000;
const original = '[data-insp-control$="/minimum-answer-height"] input[type=number]';
const minimum = '[data-look-key="size.min_height"] [data-look-input] input[type=number]';

// Bound even reads that have no Playwright timeout of their own.
async function limit<T>(work: Promise<T>, ms: number): Promise<T> {
  let alarm: NodeJS.Timeout;
  const timeout = new Promise<never>((_, reject) => {
    alarm = setTimeout(() => reject(new Error(`timed out after ${ms} ms`)), ms);
  });
  try { return await Promise.race([work, timeout]); }
  finally { clearTimeout(alarm!); }
}

function preparePart(editor: Editor, entry: string) {
  // The fixture includes a fixed card height, picture height and a Large step.
  // Start with just the question and its invented choices, without competing writers.
  const node = editor.part(entry);
  delete node.look;
  delete node.design_overrides;
  delete node.layout;
  node.props = {};
  editor.setPart(entry, node);
  return node.question_id as string;
}

const pickerOf = (style: Locator) => style.locator("select[data-here-role]").first();
async function settled(style: Locator) {
  const picker = pickerOf(style);
  if (await picker.count()) await style.locator("select[data-here-role]:enabled").first().waitFor({ state: "attached" });
  await ready(style.page(), { most: 500 });
}

// Keep both 60 s opening routes and the plan/funnel barrier from zz-height-seen.
async function openStyle(entry: string, log: Log) {
  for (const route of ["outline", "studio"]) {
    // The fixture binds routing and editor actions to its page. Replace both on failure.
    const end = Date.now() + opening;
    const starting = startEditor();
    let editor: Editor;
    try { editor = await limit(starting, opening); }
    catch (error) {
      log(route, "start", errorText(error));
      if (/browserType\.launch|Executable doesn't exist/.test(String(error))) throw error;
      void starting.then(late => late.stop()).catch(() => {});
      continue;
    }
    const { page, ids } = editor;
    const panel = page.locator(`[data-insp-entry="${entry}"]:visible`).first();
    const tab = panel.locator('[data-insp-tab-btn="Style"]:visible').first();
    const style = panel.locator('[data-insp-tab="Style"]').first();
    const errors: string[] = [];
    page.on("console", msg => {
      if (msg.type() === "error") { errors.push(msg.text()); log("CONSOLE ERROR", JSON.stringify(msg.text())); }
    });
    page.on("pageerror", error => log("PAGE ERROR", JSON.stringify(error.message)));
    const requests: Request[] = [];
    const track = (request: Request) => {
      const path = new URL(request.url()).pathname;
      if (path.endsWith("/looks/plan") || path.endsWith(`/quotes/${ids.quote}`)) requests.push(request);
    };
    page.on("request", track);
    page.setDefaultNavigationTimeout(opening);
    let stage = "prepare";
    function step<T>(name: string, work: () => Promise<T>) {
      stage = name;
      const ms = end - Date.now();
      if (ms <= 0) throw new Error("Opening exceeded 60 s");
      page.setDefaultTimeout(ms);
      return limit(work(), ms);
    }
    try {
      const qid = preparePart(editor, entry);
      if (route === "outline") {
        // P05 opens from the quote and presses the question's Layers row.
        await step("open section and select outline row", () => editor.open(entry, 1280));
      } else {
        // Bypass both the load event and the outline's click listener.
        await step("viewport", () => page.setViewportSize({ width: 1280, height: 1000 }));
        const url = `https://studio.test/admin/leadgen/sections/${ids.sections[entry]}/edit?quote_id=${ids.quote}`;
        await step("open section", () => page.goto(url, { waitUntil: "domcontentloaded" }));
      }
      await step("wait for Studio", () => page.waitForFunction(() => !!(globalThis as any).__LG_INSPECTOR__?.studio?.select));
      if (route === "studio") {
        await step("select " + qid, () => page.evaluate(id => (globalThis as any).__LG_INSPECTOR__.studio.select(id), qid));
      }
      await step("verify " + qid, () => page.waitForFunction(
        id => (globalThis as any).__LG_INSPECTOR__.studio.selected()?.question_id === id, qid));
      await step("show " + entry, () => panel.waitFor({ state: "visible" }));
      await step("wait for Style tab", () => tab.waitFor({ state: "visible" }));
      if (!await step("check Style", () => style.isVisible())) {
        await step("press Style", () => route === "outline" ? tab.click()
          : tab.evaluate((el: any) => el.click()));
      }
      await step("wait for Style panel", () => style.waitFor({ state: "visible" }));
      // Capture requests before navigation, including fast replies and plans triggered by the quote.
      await step("wait for plan and funnel", async () => {
        let answered = 0;
        do {
          await settled(style);
          while (answered < requests.length) {
            const request = requests[answered++]!;
            const response = await request.response();
            if (!response || await response.finished()) throw new Error(`Failed to load ${request.url()}`);
          }
          await settled(style);
        } while (answered < requests.length);
      });
      await step("confirm Style", () => style.waitFor({ state: "visible" }));
      log("OPENED", route, "stored none", qid);
      return { editor, entry, panel, style, qid, errors, log };
    } catch (error) {
      log(route, stage, errorText(error));
    } finally {
      page.setDefaultTimeout(reading);
      page.setDefaultNavigationTimeout(reading);
      page.off("request", track);
    }
    await limit(editor.stop(), reading);
  }
  throw new Error("Could not open Style");
}
type Opened = Awaited<ReturnType<typeof openStyle>>;

// Use the list itself (one real key at a time) or the visible buttons that replace it.
// Only intermediate arrows wait for the previous plan. FAST can race the last one.
async function choose(style: Locator, role: string) {
  const picker = pickerOf(style);
  const bar = style.locator("select[data-here-role] + [data-choice-bar]:visible");
  await picker.or(bar).filter({ visible: true }).first().waitFor({ state: "visible" });
  const options = await picker.locator("option").evaluateAll(nodes =>
    nodes.map((o: any) => ({ value: String(o.value), name: String(o.label) })));
  const to = options.findIndex(o => o.value === role);
  if (to < 0) throw new Error("Missing option " + role);
  for (let i = 0; i < options.length; i++) {
    await style.locator("select[data-here-role]:enabled").first().waitFor({ state: "attached" });
    const from = await picker.evaluate((p: any) => p.selectedIndex as number);
    if (from === to) return; // Includes live's original field on Answer card.
    if (await bar.isVisible()) {
      await bar.getByRole("button", { name: options[to]!.name, exact: true }).click();
    } else {
      await picker.waitFor({ state: "visible" });
      await picker.press(to > from ? "ArrowDown" : "ArrowUp");
    }
    if (await picker.inputValue() === role) return;
  }
  throw new Error("Could not choose " + role);
}

// Never use the minimum of the text or list itself. The empty Choice card can
// expose the look input instead of the original field with the same caption.
function boxes(style: Locator, role: string) {
  const visible = (selector: string) => style.locator(selector + ":visible:not([data-insp-empty] *)");
  const field = visible(original);
  return role === "answer_card" ? field.or(visible(minimum)) : field;
}

async function findBox(style: Locator, role: string, fast: boolean) {
  const end = performance.now() + reading;
  await choose(style, role);
  const picker = pickerOf(style);
  const target = boxes(style, role).first();
  const size = style.locator('details[data-part-fold="Size"]:not([open]) > summary:visible')
    .or(style.locator('button[data-look-tab-toggle][aria-expanded=false]:visible')
      .filter({ hasText: /^\s*Size\b/ })).first();
  while (performance.now() < end) {
    if (!fast) await style.locator("select[data-here-role]:enabled").first().waitFor({ state: "attached" });
    if (await picker.inputValue() !== role) throw new Error("Role changed before typing");
    // A closed Size hides the box, so open it before starting the visibility clock.
    if (!await target.isVisible()) {
      if (await size.isVisible()) await size.click();
      else await style.page().waitForTimeout(40);
      continue;
    }
    const box = await target.elementHandle();
    if (!box) continue;
    const info = await box.evaluate(async (el: any, { role, fast }) => {
      const win = el.ownerDocument.defaultView;
      const tab = el.closest("[data-insp-tab]");
      const start = win.performance.now();
      const picker = tab?.querySelector("select[data-here-role]");
      // A shortcut may be removed and reinserted even within a single frame.
      let removed = false;
      const observer = new win.MutationObserver((records: any[]) => {
        for (const record of records) for (const node of record.removedNodes)
          if (node === el || node.contains(el)) removed = true;
      });
      if (!fast) observer.observe(el.ownerDocument, { childList: true, subtree: true });
      try {
        for (;;) {
          if (removed || !el.isConnected || !tab?.contains(el) || !picker?.isConnected ||
              picker.value !== role || (!fast && picker.disabled) || el.closest("[data-insp-empty],[inert]") ||
              el.matches(":disabled") || el.readOnly || !el.checkVisibility({ visibilityProperty: true, opacityProperty: true }) ||
              !el.getBoundingClientRect().width || !el.getBoundingClientRect().height) return null;
          const elapsed = win.performance.now() - start;
          if (fast || elapsed >= 1500) return {
            field: el.closest("[data-insp-control]")?.dataset.inspControl ?? el.closest("[data-look-key]")?.dataset.lookKey,
            role: picker.value, loading: picker.disabled, stableMs: Math.round(elapsed), value: el.value,
          };
          await new Promise(resolve => win.requestAnimationFrame(resolve));
        }
      } finally { observer.disconnect(); }
    }, { role, fast });
    if (info) return { box, info };
    await box.dispose();
  }
  throw new Error("No visible minimum answer height in time");
}

async function prepare(style: Locator, role: string, fast = false) {
  try { return await limit(findBox(style, role, fast), reading); }
  catch (error) { throw new Error("NOT THERE | " + role + " | " + errorText(error)); }
}

async function currentBox(style: Locator, role: string) {
  return boxes(style, role).evaluateAll(nodes => {
    const box = nodes[0] as any;
    if (!box) return { value: "NOT THERE", connected: false };
    const picker = box.closest("[data-insp-tab]")?.querySelector("select[data-here-role]");
    const active = box.ownerDocument.activeElement;
    return { value: box.value, connected: box.isConnected, role: picker?.value, loading: picker?.disabled,
      focus: active?.closest("[data-insp-control]")?.dataset.inspControl ??
        active?.closest("[data-look-key]")?.dataset.lookKey ?? active?.tagName };
  });
}

async function draft(page: Page, qid: string) {
  return page.evaluate(id => {
    const section = (globalThis as any).__LG_INSPECTOR__.studio.draftSection();
    const part = section.content.components.find((p: any) => p.question_id === id);
    if (!part) throw new Error("Part missing in draft");
    const keys140: Record<string, unknown> = {};
    function visit(value: unknown, path: string) {
      if (value && typeof value === "object") {
        for (const [key, child] of Object.entries(value)) visit(child, path ? path + "." + key : key);
      } else if (/^140(?:px)?$/.test(String(value))) keys140[path] = value;
    }
    visit(section, "");
    return { choice_look: part.props?.dyn?.choice_look ?? null, keys140, answer_card: part.look?.answer_card ?? null };
  }, qid);
}

// Take the first reading immediately after leaving the field. Keep the 250 ms
// ticks relative to that action, without adding the cost of every draft read.
async function poll(page: Page, qid: string) {
  const start = performance.now();
  let next = 0;
  for (;;) {
    const value = await draft(page, qid);
    const elapsed = performance.now() - start;
    if (value.choice_look?.min_height === 140) return { when: seconds(elapsed), value };
    if (next === 15_000 || elapsed >= 15_000) return { when: "NEVER", value };
    next = Math.min(15_000, 250 * (1 + Math.floor(elapsed / 250)));
    await page.waitForTimeout(Math.max(0, start + next - performance.now()));
  }
}

// Choose real whitespace inside the inspector, away from labels and clickable rows.
async function clickEmpty(page: Page) {
  const point = await page.evaluate(() => {
    const w = globalThis as any, doc = w.document;
    const area = [...doc.querySelectorAll(".studio-cell-inspector")].find(el => el.checkVisibility()).getBoundingClientRect();
    for (let y = Math.max(0, area.top) + 8; y < Math.min(w.innerHeight, area.bottom) - 8; y += 8) {
      for (let x = area.left + 6; x < Math.min(w.innerWidth, area.right) - 8; x += 6) {
        const el = doc.elementFromPoint(x, y);
        if (!el?.matches("div,section,aside,main,fieldset,form,details") ||
            el.closest("a,label,button,summary,[role=button],[tabindex],[contenteditable],[data-insp-control]") ||
            w.getComputedStyle(el).cursor === "pointer") continue;
        if ([...el.childNodes].some((n: any) => n.nodeType === 3 && n.textContent.trim())) continue;
        if (([[4, 0], [-4, 0], [0, 4], [0, -4]] as const).every(([a, b]) =>
          doc.elementFromPoint(x + a, y + b) === el)) return { x, y };
      }
    }
    throw new Error("No empty spot in inspector");
  });
  await page.mouse.click(point.x, point.y);
}

async function typeAndRead(opened: Opened, role: string, mode: "FIRST" | "FAST" | "SECOND" | "MOUSE") {
  const { editor: { page }, style, qid, log } = opened;
  const slow = mode === "SECOND" || mode === "MOUSE";
  const { box, info } = await prepare(style, role, mode === "FAST");
  log("READY", mode, info);
  // Keep this handle even after a redraw. Keyboard events go to whatever
  // actually has focus, without Playwright refocusing between digits.
  const events = await box.evaluateHandle((el: any) => {
    const seen: string[] = [];
    for (const name of ["input", "change", "blur"]) {
      el.addEventListener(name, () => seen.push(name + "=" + el.value), { passive: true, capture: true });
    }
    return seen;
  });
  await box.click();
  if (slow) await page.waitForTimeout(1000);
  await page.keyboard.press("ControlOrMeta+a");
  for (const key of "140") await page.keyboard.press(key);
  const typed = await box.evaluate((el: any) => ({
    value: el.value, connected: el.isConnected, focused: el.ownerDocument.activeElement === el,
  }));
  log("TYPED", JSON.stringify(typed.value), "connected " + typed.connected, "focused " + typed.focused, mode);
  if (slow) await page.waitForTimeout(3000);
  if (mode === "MOUSE") await clickEmpty(page);
  else await page.keyboard.press("Tab");
  const { when, value } = await poll(page, qid);
  const fresh = await currentBox(style, role);
  const old = await box.evaluate((el: any) => ({ connected: el.isConnected, focused: el.ownerDocument.activeElement === el }));
  log("DRAFT", when, value, "box", fresh, "original", old, "events", await events.jsonValue(), mode);
  await events.dispose();
  await box.dispose();
  return when;
}

const saveButton = "#lg-section-save";
async function saveState(page: Page) {
  const button = page.locator(saveButton);
  return await button.isVisible() && await button.isEnabled() ? "enabled" : "disabled";
}

function sentPart(request: Request, qid: string) {
  const payload = request.postDataJSON();
  const content = payload?.content_json;
  const tree = typeof content === "string" ? JSON.parse(content) : content;
  const part = tree?.components?.find((node: any) => node.question_id === qid);
  return { keys: Object.keys(part ?? {}), choice_look: part?.props?.dyn?.choice_look ?? null, part: part ?? null };
}

async function save(opened: Opened) {
  const { editor, qid, entry, log } = opened;
  const { page, ids } = editor;
  const state = await saveState(page);
  if (state === "disabled") {
    log("SAVE", state, "no PATCH");
    return false;
  }
  // Let the fixture's router write the section with all original headers.
  // Intercept only delivery of its actual answer, never the plan or a GET.
  const path = "/api/admin/leadgen/sections/" + ids.sections[entry];
  const mine = (url: URL) => url.pathname === path;
  let release!: () => void, signal!: (request: Request) => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  const held = new Promise<Request>(resolve => { signal = resolve; });
  await page.route(mine, route => {
    const request = route.request();
    if (request.method() === "PATCH") {
      const fulfill = route.fulfill.bind(route);
      route.fulfill = async options => {
        signal(request);
        await gate;
        return fulfill(options);
      };
    }
    return route.fallback();
  });
  // editor.save handles Save for all, the successful PATCH and the page load.
  page.setDefaultTimeout(opening);
  page.setDefaultNavigationTimeout(opening);
  const saving = editor.save();
  try {
    const request = await limit(Promise.race([held, saving.then(() => {
      throw new Error("Save finished without a held section PATCH");
    })]), opening);
    log("SAVE", state, sentPart(request, qid), "reply held");
    release();
    await limit(saving, opening);
    return true;
  } finally {
    release();
    await page.unroute(mine);
    page.setDefaultTimeout(reading);
    page.setDefaultNavigationTimeout(reading);
  }
}

async function afterSave(opened: Opened, role: string, saved: boolean) {
  const { editor: { page }, qid, panel, style, log } = opened;
  if (saved) {
    await page.waitForFunction(() => !!(globalThis as any).__LG_INSPECTOR__?.studio?.selected);
    if (!await panel.isVisible()) {
      await page.locator('[data-outline-qid="' + qid + '"] [data-outline-row]:visible').first().click();
    }
    await panel.waitFor({ state: "visible" });
    await page.waitForFunction(id => (globalThis as any).__LG_INSPECTOR__.studio.selected()?.question_id === id, qid);
    if (!await style.isVisible()) await panel.locator('[data-insp-tab-btn="Style"]:visible').first().click();
    await style.waitFor({ state: "visible" });
    await settled(style);
    // A saved number may now be shown by a different input in the same role.
    try { await (await prepare(style, role)).box.dispose(); }
    catch (error) { log("AFTER", errorText(error)); }
  }
  log("AFTER", "box", await currentBox(style, role), "draft", await draft(page, qid), "Save " + await saveState(page));
}

async function run(opened: Opened, role: string, fast: boolean) {
  const { log, editor: { page } } = opened;
  const when = await typeAndRead(opened, role, fast ? "FAST" : "FIRST");
  const incomplete: string[] = [];
  let saved = false;
  try { saved = await save(opened); }
  catch (error) {
    log("SAVE", "enabled", errorText(error));
    incomplete.push("Save");
  }
  try { await afterSave(opened, role, saved); }
  catch (error) {
    log("AFTER", errorText(error));
    incomplete.push("after Save");
  }
  if (when === "NEVER") {
    for (const mode of ["SECOND", "MOUSE"] as const) {
      try {
        // Tab may have landed in another field, holding a pending panel load.
        // Record the baseline so a 140 left by an earlier try is identifiable.
        if (await pickerOf(opened.style).isDisabled()) await clickEmpty(page);
        log(mode, "before", await draft(page, opened.qid));
        const result = await typeAndRead(opened, role, mode);
        log(mode, result, "Save " + await saveState(page));
      } catch (error) {
        log(mode, errorText(error));
        incomplete.push(mode);
      }
    }
  }
  if (incomplete.length) throw new Error("Could not complete " + incomplete.join(", "));
}

it("traces typed minimum answer heights from the visible box through the section Save", async () => {
  const missing: string[] = [];
  for (const [i, [entry, part, role, label, speed]] of cases.entries()) {
    const start = performance.now();
    const id = [prefix, i + 1, part, label, speed ?? "settled"].join(" | ");
    const log: Log = (...fields) => {
      const line = fields.map(v => typeof v === "string" ? v : JSON.stringify(v)).join(" | ");
      process.stdout.write([id, seconds(performance.now() - start), line].join(" | ") + "\n");
    };
    log("START");
    try {
      const opened = await openStyle(entry, log);
      try { await run(opened, role, speed === "FAST"); }
      finally {
        await limit(opened.editor.stop(), reading);
        log("ERRORS", { page: opened.editor.errors, console: opened.errors });
      }
    } catch (error) {
      if (/browserType\.launch|Executable doesn't exist/.test(String(error))) throw error;
      log("INCOMPLETE", errorText(error));
      missing.push(id + " | " + errorText(error));
    }
  }
  // NEVER, alternate keys, disabled Save and lost values are observations.
  expect(missing).toEqual([]);
}, wholeTest);
