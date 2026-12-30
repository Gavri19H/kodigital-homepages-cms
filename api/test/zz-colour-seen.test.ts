import { clearTimeout, setTimeout } from "node:timers";
import type { ConsoleMessage, Locator, Page, Request } from "playwright";
import { afterAll, expect, it, vi } from "vitest";
import { startEditor, type Editor } from "./helpers/dyn-look-p05-editor";
import { ready } from "./helpers/page-ready";

vi.hoisted(() => { vi.stubGlobal("__LG_DYN_LANES_OFF__", false); });
const wholeTest = 30 * 60_000;
afterAll(() => { vi.unstubAllGlobals(); }, wholeTest);

const cases = [
  ["part-email", "Email", "EmailInputQuestion"],
  ["part-free-text", "Free text", "FreeTextQuestion"],
] as const;
const colour = "#C2185B";
const prefix = process.env.SEEN_AS ?? "local";
const opening = 60_000;
const reading = 4_000;

// Bound even reads that have no Playwright timeout of their own.
async function limit<T>(work: Promise<T>, ms = 5_000): Promise<T> {
  let alarm: NodeJS.Timeout;
  const timeout = new Promise<never>((_, reject) => {
    alarm = setTimeout(() => reject(new Error(`timed out after ${ms} ms`)), ms);
  });
  try { return await Promise.race([work, timeout]); }
  finally { clearTimeout(alarm!); }
}

async function attempt<T>(where: string, work: () => Promise<T>, ms = 5_000) {
  try { return await limit(work(), ms); }
  catch (error) { console.warn(`${prefix} | ${where} | ${String(error).split("\n")[0]}`); }
}

async function openStyle(entry: string, id: string) {
  const started = Date.now();
  for (const route of ["outline", "studio"]) {
    // The fixture binds routing and editor actions to its page. Replace both on failure.
    const end = Date.now() + opening;
    const starting = startEditor();
    let editor: Editor;
    try { editor = await limit(starting, opening); }
    catch (error) {
      if (String(error).includes("Executable doesn't exist")) throw error;
      console.warn(`${prefix} | ${id} | ${route} | start | ${String(error)}`);
      void starting.then(late => late.stop()).catch(() => {});
      continue;
    }
    const { page, ids } = editor;
    const panel = page.locator(`[data-insp-entry="${entry}"]:visible`).first();
    const tab = panel.locator('[data-insp-tab-btn="Style"]:visible').first();
    const style = panel.locator('[data-insp-tab="Style"]').first();
    const consoleErrors: string[] = [];
    const collect = (msg: ConsoleMessage) => {
      if (msg.type() === "error") consoleErrors.push(msg.text());
    };
    const requests: Request[] = [];
    const track = (request: Request) => {
      const path = new URL(request.url()).pathname;
      if (path.endsWith("/looks/plan") || path.endsWith(`/quotes/${ids.quote}`)) requests.push(request);
    };
    page.on("console", collect);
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
      await step("viewport", () => page.setViewportSize({ width: 1280, height: 1000 }));
      const url = `https://studio.test/admin/leadgen/sections/${ids.sections[entry]}/edit?quote_id=${ids.quote}`;
      // Same two routes as the height reading. editor.open assumes a headline before the question.
      await step("open section", () => page.goto(url, { waitUntil: route === "outline" ? "load" : "domcontentloaded" }));
      if (route === "outline") await step("select outline row", () => pickPart(page, qid, panel));
      await step("wait for Studio", () => page.waitForFunction(() => !!(globalThis as any).__LG_INSPECTOR__?.studio?.select));
      if (route === "studio") {
        await step("select " + qid, () => page.evaluate(id => (globalThis as any).__LG_INSPECTOR__.studio.select(id), qid));
      }
      await step("verify " + qid, () => page.waitForFunction(
        id => (globalThis as any).__LG_INSPECTOR__.studio.selected()?.question_id === id, qid));
      await step("show " + entry, () => panel.waitFor({ state: "visible" }));
      await step("wait for Style tab", () => tab.waitFor({ state: "visible" }));
      if (!await step("check Style", () => style.isVisible())) {
        await step("press Style", () => tab.click());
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
      }).catch(error => console.warn(`${prefix} | ${id} | plan and funnel | ${String(error).split("\n")[0]}`));
      if (!await style.isVisible()) await step("confirm Style", () => style.waitFor({ state: "visible" }));
      console.log(`${prefix} OPENED | ${id} | ${((Date.now() - started) / 1000).toFixed(2)} s | ${route}`);
      return { editor, style, qid };
    } catch (error) {
      console.log(`${prefix} | ${id} | ${route} | ${stage} | ${error instanceof Error ? error.stack ?? error.message : String(error)}`);
    } finally {
      page.setDefaultTimeout(reading);
      page.setDefaultNavigationTimeout(reading);
      page.off("console", collect);
      page.off("request", track);
    }
    try {
      if (route === "studio") await diagnose(editor, id, consoleErrors);
    } finally {
      await attempt(id + " | stop", () => editor.stop());
    }
  }
}

async function diagnose(editor: Editor, id: string, consoleErrors: string[]) {
  const { page } = editor;
  console.log(`${prefix} | ${id} | ${page.url()} | page errors ${JSON.stringify(editor.errors)} | console errors ${JSON.stringify(consoleErrors)}`);
  const visible = await attempt(id + " | inspector", () => page.locator(
    "[data-insp-entry]:visible, [data-insp-tab-btn]:visible, [data-insp-tab]:visible, [role=tab]:visible"
  ).evaluateAll(nodes => nodes.map((el: any) => el.dataset.inspEntry ? "entry " + el.dataset.inspEntry
    : el.dataset.inspTab ? "panel " + el.dataset.inspTab : "tab " + (el.dataset.inspTabBtn || el.innerText))));
  console.log(`${prefix} | ${id} | visible tabs and entries ${JSON.stringify(visible ?? "unavailable")}`);
}

function preparePart(editor: Editor, entry: string): string {
  // The P05 funnel is already on the look engine. Remove the fixture's two
  // border overrides, opacity, animation and the surrounding example parts.
  const node = editor.part(entry);
  delete node.look;
  delete node.design_overrides;
  delete node.layout;
  node.props = {};
  editor.db.prepare("UPDATE leadgen_sections SET content_json = ? WHERE public_id = ?")
    .run(JSON.stringify({ components: [node] }), editor.ids.sections[entry]!);
  return node.question_id;
}

async function pickPart(page: Page, qid: string, panel: Locator) {
  const row = page.locator(`[data-outline-qid="${qid}"] [data-outline-row]:visible`).first();
  for (let i = 0; i < 20 && !await panel.isVisible(); i++) {
    await row.click();
    if (!await panel.isVisible()) await page.waitForTimeout(100);
  }
}

const pickerOf = (style: Locator) => style.locator("select[data-here-role]").first();
async function settled(style: Locator) {
  const picker = pickerOf(style);
  if (await picker.count()) await style.locator("select[data-here-role]:enabled").first().waitFor({ state: "attached" });
  await ready(style.page(), { most: 500 });
}

// A native Different here list can be replaced visually by its adjacent button bar.
// Use the visible control only. Each native arrow can cause a fresh plan to load.
async function choose(style: Locator, role: string) {
  const picker = pickerOf(style);
  const bar = style.locator("select[data-here-role] + [data-choice-bar]:visible");
  const options = await limit(picker.locator("option").evaluateAll(opts =>
    opts.map((o: any) => ({ value: o.value, name: o.label }))));
  const to = options.findIndex(o => o.value === role);
  if (to < 0) throw new Error("Missing role " + role);
  for (let step = 0; step < options.length; step++) {
    const from = await limit(picker.evaluate((el: any) => el.selectedIndex as number));
    if (from === to) return;
    if (await limit(bar.isVisible())) {
      await limit(bar.getByRole("button", { name: options[to]!.name, exact: true }).click());
    } else {
      await limit(picker.click());
      await limit(style.page().keyboard.press("Escape"));
      await limit(picker.press(to > from ? "ArrowDown" : "ArrowUp"));
    }
    await limit(settled(style));
    if (await limit(picker.inputValue()) === role) return;
    if (await limit(picker.inputValue()) === options[from]?.value) break;
  }
  throw new Error("Could not select " + role);
}

function pictureLines(name: string, jpeg: Buffer) {
  const data = jpeg.toString("base64");
  if (data.length > 49_800) return;
  return [`PIC-BEGIN ${name}`, ...data.match(/.{1,1000}/g)!, "PIC-END"].join("\n");
}

async function picture(page: Page, name: string, focus: Locator) {
  const panel = page.locator(".studio-cell-inspector:visible").first();
  const found = await focus.isVisible();
  if (found) await focus.evaluate(el => (el as any).scrollIntoView({ block: "center", behavior: "instant" }));
  const box = await panel.boundingBox(), target = found ? await focus.boundingBox() : null, screen = page.viewportSize();
  if (!box || !screen) throw new Error("Inspector not visible");
  const x = Math.max(0, box.x), width = Math.min(screen.width, box.x + box.width) - x;
  const top = Math.max(0, box.y), bottom = Math.min(screen.height, box.y + box.height);
  const center = target ? target.y + target.height / 2 : (top + bottom) / 2;
  for (let height = bottom - top; height >= 80; height = Math.floor(height * 0.75)) {
    const y = Math.max(top, Math.min(center - height / 2, bottom - height));
    const jpeg = await page.screenshot({ type: "jpeg", quality: 45, scale: "css", clip: { x, y, width, height } });
    const lines = pictureLines(name, jpeg);
    if (!lines) continue;
    console.log(lines);
    return;
  }
  throw new Error("Picture exceeds 50 KB");
}


const exact = '[data-insp-control$="/style/border-colour"]';
const look = '[data-look-key="box.border.colour"]';
const hexBox = 'input[type=text]:visible';
const saveButton = "#lg-section-save";
type Opened = NonNullable<Awaited<ReturnType<typeof openStyle>>>;
type Edit = "1" | "2" | "2b" | "3";

async function reveal(style: Locator) {
  if (await pickerOf(style).locator('option[value="input"]').count()) await choose(style, "input");
  // Live has a separate Style field and a Box preset. Follow the actual Border
  // colour field when present. In the merged inspector its old copy is hidden.
  const original = style.locator(exact).first();
  const merged = style.locator(look).first();
  for (const row of [original, merged]) {
    const parents = row.locator("xpath=ancestor::details[not(@open)]/summary").filter({ visible: true });
    for (let i = 0; i < 8 && !await row.isVisible() && await parents.count(); i++) await parents.first().click();
    const tab = row.locator("xpath=ancestor::*[@data-look-tab]/*[@data-look-tab-toggle]").filter({ visible: true });
    if (!await row.isVisible() && await tab.count()) await tab.first().click();
    if (await row.isVisible()) {
      await row.scrollIntoViewIfNeeded();
      return row;
    }
  }
  return merged;
}

// Record the trusted event in capture phase. A handler can replace the entire
// row, change its disclosure or move focus before Playwright's click resolves.
async function press(control: Locator, id: string, step: Edit) {
  const page = control.page();
  const marker = `${prefix} PATH | ${id} | ${step} | `;
  const capture = await page.evaluateHandle(rows => {
    const win = globalThis as any;
    let clicked = "";
    function record(event: any) {
      if (!event.isTrusted) return;
      const el = event.target.closest("input,select,summary,button") || event.target;
      const row = el.closest(rows);
      if (!row) return;
      const path = [row.closest("[data-insp-tab]")?.dataset.inspTab];
      const role = row.closest("[data-insp-tab]")?.querySelector("select[data-here-role]");
      if (row.dataset.lookKey) path.push(role?.selectedOptions[0]?.label);
      const groups = [];
      for (let box = el.parentElement; box && !box.hasAttribute("data-insp-tab"); box = box.parentElement) {
        if (box.matches("details")) groups.unshift(box.querySelector(":scope > summary")?.innerText);
        if (box.matches("[data-look-tab]")) groups.unshift(box.querySelector("[data-look-tab-label]")?.innerText);
      }
      const caption = row.querySelector(":scope > [data-part-caption],.form-label,:scope > span:not([data-here-dot],[data-look-input])");
      path.push(...groups, caption?.innerText, "[" + (row.dataset.inspControl || row.dataset.lookEditing || row.dataset.lookKey) + "]",
        el.getAttribute("aria-label") || el.innerText || el.tagName);
      clicked = path.filter(Boolean).join(" > ").replace(/\s+/g, " ");
    }
    // A native popup may swallow the release. Keep the press on its select.
    win.addEventListener("pointerdown", record, true);
    win.addEventListener("click", record, true);
    return () => {
      win.removeEventListener("pointerdown", record, true);
      win.removeEventListener("click", record, true);
      return clicked;
    };
  }, exact + "," + look);
  try {
    await control.click();
  } finally {
    const path = await capture.evaluate(finish => finish());
    await capture.dispose();
    if (path) console.log(marker + path);
  }
}

async function edit(row: Locator, id: string, step: Edit) {
  const page = row.page();
  if (step === "2b") {
    const reset = row.locator(":scope > button[data-look-reset]:visible");
    if (!await reset.isVisible()) {
      console.log(`${prefix} NO RESET | ${id} | ${step}`);
      return false;
    }
    if (!await reset.isEnabled()) throw new Error("Reset disabled");
    await press(reset, id, step);
    return true;
  }
  if (step !== "2") {
    const field = row.locator(hexBox).first();
    const more = row.locator("details[data-insp-own]:not([open]) > summary:visible").first();
    if (!await field.isVisible() && await more.isVisible()) await press(more, id, step);
    if (!await field.isVisible() || !await field.isEditable()) throw new Error("custom hex box unavailable");
    await press(field, id, step);
    if (!await field.evaluate((el: any) => el.ownerDocument.activeElement === el)) throw new Error("hex box lost focus");
    await page.keyboard.press("ControlOrMeta+a");
    await page.keyboard.type(colour);
    await page.keyboard.press("Tab");
    return true;
  }

  const bar = row.locator("[data-choice-bar]:visible").first();
  if (await bar.isVisible()) {
    const theme = bar.getByRole("button", { name: /^Theme$/i });
    if (!await theme.isVisible() || !await theme.isEnabled()) throw new Error("Theme button unavailable");
    await press(theme, id, step);
    return true;
  }
  const select = row.locator("select:visible").first();
  if (!await select.isVisible() || !await select.isEnabled()) throw new Error("colour list unavailable");
  const { from, to, last } = await select.evaluate((el: any) => ({
    from: Number(el.selectedIndex), last: el.options.length - 1,
    to: Array.from<any>(el.options).findIndex(o => !o.hidden && !o.disabled && /^Theme$/i.test(o.label.trim())),
  }));
  if (to < 0) throw new Error("Theme entry unavailable");
  // A custom hex can already have Theme selected. Confirm that very entry.
  // Going via another colour or dispatching change would mask a no-op.
  await press(select, id, step);
  if (from === to) {
    await page.keyboard.press("Enter");
    return true;
  }
  // Live appends the custom entry immediately after Theme. With the menu
  // closed the adjacent arrow commits even on headless Chromium.
  if (Math.abs(to - from) === 1) {
    await page.keyboard.press("Escape");
    await select.press(to < from ? "ArrowUp" : "ArrowDown");
    return true;
  }
  if (to === 0) await page.keyboard.press("Home");
  else if (to === last) await page.keyboard.press("End");
  else for (let i = 0; i < Math.abs(to - from); i++) await page.keyboard.press(to < from ? "ArrowUp" : "ArrowDown");
  await page.keyboard.press("Enter");
  return true;
}

function borderKeys(node: any) {
  if (!node) return "part unavailable";
  const keys: Record<string, unknown> = {};
  function visit(value: any, path: string) {
    if (value && typeof value === "object") {
      for (const [key, child] of Object.entries(value)) visit(child, path ? path + "." + key : key);
    } else if (/border.*colou?r|colou?r.*border/i.test(path)) keys[path] = value;
  }
  visit(node, "");
  return JSON.stringify(keys);
}

const canvasField = (qid: string) => `input.lg-input[data-lg-question="${qid}"], [data-lg-question="${qid}"] input.lg-input`;

// Poll the draft independently of the inspector. A redraw can take longer
// than the edit, and unrelated changes elsewhere in the section don't count.
async function draft(page: Page, qid: string) {
  const part = await page.evaluate(id => (globalThis as any).__LG_INSPECTOR__?.studio
    ?.draftSection()?.content?.components?.find((n: any) => n.question_id === id), qid);
  return part ? borderKeys(part) : undefined;
}

async function changed(page: Page, qid: string, before: string) {
  const started = Date.now(), end = started + 15_000;
  for (;;) {
    const current = await draft(page, qid);
    if (current !== undefined && current !== before) return `${((Date.now() - started) / 1000).toFixed(2)} s`;
    const left = end - Date.now();
    if (left <= 0) return "NEVER";
    await page.waitForTimeout(Math.min(80, left));
  }
}

async function waitCanvas(page: Page, qid: string, want?: string) {
  // A mismatch is an observation. Keep the actual paint even on timeout.
  await limit(page.waitForFunction(({ selector, want }) => {
    const doc = (globalThis as any).document.querySelector("#lg-studio-canvas-frame")?.contentDocument;
    const field = doc?.querySelector(selector);
    if (!field?.getClientRects().length) return false;
    const paint = doc.defaultView.getComputedStyle(field).borderColor;
    return !!paint && (!want || paint === want);
  }, { selector: canvasField(qid), want }, { polling: 80, timeout: 5_000 }), 5_000).catch(() => {});
}

// Chromium paints a colour input inside a closed user-agent shadow root.
// Inspect the actual swatch under its centre, with the picker value as a fallback.
async function nativePaint(page: Page, { x, y }: { x: number; y: number }) {
  const session = await page.context().newCDPSession(page);
  try {
    const { backendNodeId } = await session.send("DOM.getNodeForLocation", { x, y, includeUserAgentShadowDOM: true });
    const { object } = await session.send("DOM.resolveNode", { backendNodeId });
    const { result } = await session.send("Runtime.callFunctionOn", {
      objectId: object.objectId, returnByValue: true,
      functionDeclaration: `function () {
        const host = this.getRootNode().host;
        return host?.type === "color" ? getComputedStyle(this).backgroundColor : "";
      }`,
    });
    return String(result.value || "");
  } finally { await session.detach(); }
}

// Resolve the locator anew on each poll. Check identity again in the same
// browser turn as the snapshot, so a replacement can't inherit the wait.
async function stableRow(row: Locator) {
  const end = Date.now() + 20_000;
  const check = await row.page().evaluateHandle(() => {
    const win = globalThis as any;
    let previous: any, since = 0;
    // A detached row can be reinserted between two polls with the same identity.
    const observer = new win.MutationObserver((records: any[]) => {
      if (records.some(r => Array.from<any>(r.removedNodes).some(n => n.contains(previous)))) {
        previous = undefined;
        observer.disconnect();
      }
    });
    return (box: any) => {
      if (!box?.isConnected || box !== previous) {
        observer.disconnect();
        previous = box?.isConnected ? box : undefined;
        if (previous) observer.observe(win.document, { childList: true, subtree: true });
        since = Date.now();
        return false;
      }
      if (Date.now() - since < 1_000) return false;
      observer.disconnect();
      return true;
    };
  });
  try {
    while (Date.now() < end) {
      if (await limit(row.evaluateAll((nodes, ready) => ready(nodes[0]), check), end - Date.now())) return check;
      await row.page().waitForTimeout(Math.min(80, Math.max(0, end - Date.now())));
    }
    throw new Error("Border colour row did not stay connected for 1 s within 20 s");
  } catch (error) {
    await check.evaluate(ready => ready(null)).catch(() => {});
    await check.dispose();
    throw error;
  }
}

async function read(row: Locator, qid: string) {
  const check = await stableRow(row);
  const seen = await row.evaluateAll((nodes, { qid, selector, saveButton, check }) => {
    const win = globalThis as any;
    const box: any = nodes[0];
    if (!check(box)) throw new Error("Border colour row replaced before reading");
    const visible = (e: any) => !!e && !e.closest("[data-insp-empty]") && e.getBoundingClientRect().width > 0 &&
      e.getBoundingClientRect().height > 0 && e.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true });
    const find = (s: string) => Array.from<any>(box?.querySelectorAll(s) || []).find(visible);
    const hex = find("input[type=text]");
    const list = find("select");
    const bar = find("[data-choice-bar]");
    const selected = bar ? find('[data-choice-bar] button[aria-pressed="true"]')?.innerText
      : list?.selectedOptions[0]?.label;
    const swatch = find("[data-insp-swatch],[data-look-spot],input[type=color]");
    const rect = swatch?.getBoundingClientRect();
    const doc = win.document.querySelector("#lg-studio-canvas-frame")?.contentDocument;
    const field = doc?.querySelector(selector);
    const part = win.__LG_INSPECTOR__?.studio?.draftSection()?.content?.components?.find((n: any) => n.question_id === qid);
    const save = win.document.querySelector(saveButton);
    const words = [];
    // innerText on a select can include its entire menu. Read only the selected entry.
    if (visible(box)) {
      const walker = win.document.createTreeWalker(box, 4);
      for (let t; (t = walker.nextNode());) {
        const el = t.parentElement;
        if (!el.closest("select,option,[data-choice-bar],script,style") && visible(el)) words.push(t.textContent);
      }
      if (hex && !hex.value) words.push(hex.placeholder);
    }
    return {
      words: words.join(" ").replace(/\s+/g, " ").trim() || "(row not visible)",
      list: selected?.trim() || (bar || list ? "(none selected)" : "(not visible)"),
      hex: hex ? hex.value || "(empty)" : "(not visible)",
      dot: !!find("[data-here-dot]"), reset: !!find(":scope > button[data-look-reset]"),
      swatch: swatch ? win.getComputedStyle(swatch).backgroundColor : "(not visible)",
      native: swatch?.type === "color" ? { value: String(swatch.value),
        x: Math.floor(rect.x + rect.width / 2), y: Math.floor(rect.y + rect.height / 2) } : null,
      part, canvas: field?.getClientRects().length ? String(doc.defaultView.getComputedStyle(field).borderColor) : "",
      enabled: visible(save) && !save.matches(':disabled,[aria-disabled=true],[inert] *'),
    };
  }, { qid, selector: canvasField(qid), saveButton, check }).finally(() => check.dispose());
  const yes = (b: boolean) => b ? "yes" : "no";
  let spot = seen.swatch;
  if (seen.native) {
    const paint = await nativePaint(row.page(), seen.native).catch(() => "");
    spot = paint ? `${paint} (${seen.native.value})` : `picker ${seen.native.value} (host background ${seen.swatch})`;
  }
  const line = [seen.words, "LIST " + seen.list, "hex " + seen.hex, "dot " + yes(seen.dot), "Reset " + yes(seen.reset), "swatch " + spot,
    "draft " + borderKeys(seen.part), "canvas " + (seen.canvas || "(field unavailable)"), "Save enabled " + yes(seen.enabled)].join(" | ");
  return { line, canvas: seen.canvas, enabled: seen.enabled };
}

async function save(opened: Opened, entry: string, id: string) {
  const { editor, qid, style } = opened;
  const { page, ids } = editor;
  const path = "/api/admin/leadgen/sections/" + ids.sections[entry];
  let sent = false;
  const report = (request: Request) => {
    if (request.method() !== "PATCH" || new URL(request.url()).pathname !== path) return;
    sent = true;
    let keys = "part unavailable";
    try {
      const content = request.postDataJSON()?.content_json;
      const tree = typeof content === "string" ? JSON.parse(content) : content;
      const part = tree?.components?.find((n: any) => n.question_id === qid);
      if (part) keys = JSON.stringify(part);
    } catch { /* Keep the rest of a malformed request out of the log. */ }
    console.log(`${prefix} SENT | ${id} | ${keys}`);
  };
  page.on("request", report);
  page.setDefaultTimeout(opening);
  page.setDefaultNavigationTimeout(opening);
  try {
    // The fixture's Save also handles the visible "all" confirmation.
    await limit(editor.save(), opening);
  } catch (error) {
    console.warn(`${prefix} | ${id} | Save | ${String(error).split("\n")[0]}`);
  } finally {
    page.off("request", report);
    page.setDefaultTimeout(reading);
    page.setDefaultNavigationTimeout(reading);
  }
  if (!sent) console.log(`${prefix} SENT | ${id} | no section PATCH`);
  // Save can load a new document. Read that editor, without opening a fresh fixture.
  const panel = page.locator(`[data-insp-entry="${entry}"]:visible`).first();
  await attempt(id + " | after Save", async () => {
    await pickPart(page, qid, panel);
    if (!await style.isVisible()) await panel.locator('[data-insp-tab-btn="Style"]:visible').first().click();
    await style.waitFor({ state: "visible" });
    await settled(style);
  });
}

async function observe(opened: Opened, entry: string, id: string) {
  const { editor: { page }, style, qid } = opened;
  const email = entry === "part-email";
  let row = await attempt(id + " | Border colour", () => reveal(style)) ?? style.locator(look).first();
  const pink = "rgb(194, 24, 91)";
  async function show(step: string, expected?: string, timing?: string) {
    await waitCanvas(page, qid, expected);
    const seen = await attempt(id + " | " + step, () => read(row, qid), 25_000);
    const line = seen?.line ?? "LIST unavailable | hex unavailable | reading unavailable";
    console.log(`${prefix} COLOUR | ${id} | ${step} | ${line}${timing ? " | draft changed " + timing : ""}`);
    if (email && seen) await attempt(id + " | picture " + step, () => picture(page, "part-email-1280-" + step, row));
    return seen;
  }

  const before = await show("0");
  const baseline = before?.canvas;
  let last = before;
  for (const step of ["1", "2", "2b", "3"] as const) {
    const where = id + " | " + step;
    let timing = "NEVER";
    try {
      const check = await limit(stableRow(row), 20_000);
      await check.dispose();
      const prior = await attempt(where + " | draft", () => draft(page, qid));
      if (await limit(edit(row, id, step))) {
        if (prior === undefined) {
          console.warn(`${prefix} | ${where} | no draft to compare`);
          timing = "unavailable";
        } else {
          timing = await attempt(where + " | draft change", () => changed(page, qid, prior), 15_500) ?? "unavailable";
        }
      }
    } catch (error) {
      console.log(`${prefix} NO VISIBLE CONTROL | ${where} | ${String(error).split("\n")[0]}`);
    }
    last = await show(step, step === "2" || step === "2b" ? baseline : pink, timing);
  }
  const button = page.locator(saveButton);
  if (!await limit(button.isVisible())) {
    console.log(`${prefix} NO VISIBLE CONTROL | ${id} | Save | ${last?.line ?? "(row unavailable)"}`);
    return;
  }
  if (!await limit(button.isEnabled())) {
    console.log(`${prefix} SENT | ${id} | Save disabled`);
    return;
  }
  await save(opened, entry, id);
  row = await attempt(id + " | reveal after Save", () => reveal(style)) ?? row;
  await show("Save", last?.canvas);
}

it("reads Border colour on the field before, between and after visible edits", async () => {
  const missing: string[] = [];
  for (const [entry, name, type] of cases) {
    const id = `${name} (${type})`;
    // startEditor creates a fresh page and database for every part.
    const opened = await openStyle(entry, id).catch(error => {
      console.warn(`${prefix} | ${id} | open | ${String(error)}`);
    });
    if (!opened) {
      missing.push(id);
      console.log(`${prefix} NO VISIBLE CONTROL | ${id} | Style unavailable`);
      continue;
    }
    try { await observe(opened, entry, id); }
    catch (error) {
      console.warn(`${prefix} | ${id} | ${String(error)}`);
    } finally {
      await attempt(id + " | stop", () => opened.editor.stop());
    }
  }
  expect(missing).toEqual([]);
}, wholeTest);
