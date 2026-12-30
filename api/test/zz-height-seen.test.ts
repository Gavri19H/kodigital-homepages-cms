import { clearTimeout, setTimeout } from "node:timers";
import type { ConsoleMessage, Locator, Page, Request } from "playwright";
import { afterAll, expect, it, vi } from "vitest";
import { startEditor, type Editor } from "./helpers/dyn-look-p05-editor";
import { ready } from "./helpers/page-ready";

vi.hoisted(() => { vi.stubGlobal("__LG_DYN_LANES_OFF__", false); });
const wholeTest = 20 * 60_000;
afterAll(() => { vi.unstubAllGlobals(); }, wholeTest);

const cases = [
  ["part-picture-answers", "Picture cards"], // ImageCardAnswerGrid
  ["part-multi-select", "Multi-select"],    // MultiChoiceCardGroup
  ["part-choice", "Choice"],                // ButtonAnswerGroup
] as const;
const prefix = process.env.SEEN_AS ?? "local";
const opening = 60_000;
const reading = 4_000;
const original = '[data-insp-control$="/minimum-answer-height"] input[type=number]';
const minimum = '[data-look-key="size.min_height"] [data-look-input] input[type=number]';

// Bound even reads that have no Playwright timeout of their own.
async function limit<T>(work: Promise<T>, ms = 5_000): Promise<T> {
  let alarm: NodeJS.Timeout;
  const timeout = new Promise<never>((_, reject) => {
    alarm = setTimeout(() => reject(new Error(`timed out after ${ms} ms`)), ms);
  });
  try { return await Promise.race([work, timeout]); }
  finally { clearTimeout(alarm!); }
}

async function attempt<T>(where: string, work: () => Promise<T>) {
  try { return await limit(work()); }
  catch (error) { console.warn(`${prefix} | ${where} | ${String(error).split("\n")[0]}`); }
}

async function openStyle(entry: string, stored: "none" | 120, id: string) {
  const started = Date.now();
  for (const route of ["outline", "studio"]) {
    // The fixture binds routing and editor actions to its page. Replace both on failure.
    const end = Date.now() + opening;
    const starting = startEditor();
    let editor: Editor;
    try { editor = await limit(starting, opening); }
    catch (error) {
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
      const qid = preparePart(editor, entry, stored);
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
      if (route === "studio") await diagnose(editor, entry, stored, id, consoleErrors);
    } finally {
      await attempt(id + " | stop", () => editor.stop());
    }
  }
}

async function diagnose(editor: Editor, entry: string, stored: "none" | 120, id: string, consoleErrors: string[]) {
  const { page } = editor;
  console.log(`${prefix} | ${id} | ${page.url()} | page errors ${JSON.stringify(editor.errors)} | console errors ${JSON.stringify(consoleErrors)}`);
  const visible = await attempt(id + " | inspector", () => page.locator(
    "[data-insp-entry]:visible, [data-insp-tab-btn]:visible, [data-insp-tab]:visible, [role=tab]:visible"
  ).evaluateAll(nodes => nodes.map((el: any) => el.dataset.inspEntry ? "entry " + el.dataset.inspEntry
    : el.dataset.inspTab ? "panel " + el.dataset.inspTab : "tab " + (el.dataset.inspTabBtn || el.innerText))));
  console.log(`${prefix} | ${id} | visible tabs and entries ${JSON.stringify(visible ?? "unavailable")}`);
  const photo = await attempt(id + " | full page", () => fullPage(page, entry + "-open-" + stored));
  if (photo) console.log(photo);
}

function preparePart(editor: Editor, entry: string, stored: "none" | 120) {
  // The fixture includes a fixed card height, picture height and a Large step.
  // Start with just the question and its invented choices, without competing writers.
  const node = editor.part(entry);
  delete node.look;
  delete node.design_overrides;
  delete node.layout;
  node.props = stored === "none" ? {} : { dyn: { choice_look: { min_height: stored } } };
  editor.setPart(entry, node);
  return node.question_id;
}

async function read(style: Locator) {
  return style.evaluateAll(nodes => {
    const root = nodes[0] as any;
    if (!root) return [];
    const clean = (s: string) => (s || "").replace(/\s+/g, " ").trim();
    const visible = (el: any) => {
      if (!el || el.closest("[data-insp-empty]")) return false;
      const box = el.getBoundingClientRect();
      const style = (globalThis as any).getComputedStyle(el);
      return box.width > 0 && box.height > 0 && style.display !== "none" &&
        style.visibility === "visible" && Number(style.opacity) > 0;
    };
    const picker = root.querySelector("select[data-here-role]");
    const role = picker?.value || "";
    const roleName = picker?.selectedOptions[0]?.label || "";
    const rows = [];
    for (const el of root.querySelectorAll("input, select, textarea, button, [role=spinbutton]")) {
      const owner = el.closest("[data-insp-control],[data-look-key],[data-look-preset]");
      const look = el.closest("[data-look-key],[data-look-preset]");
      const caption = (row: any) => row?.querySelector(":scope > .form-label,:scope > [data-part-caption],:scope > span:first-child:not([data-look-control])");
      const title = caption(owner);
      const aria = el.getAttribute("aria-label");
      const nativeLabel = clean(el.labels?.[0]?.firstChild?.textContent);
      const label = clean(title?.textContent || nativeLabel || aria || el.name || el.textContent);
      const path = [owner?.dataset.inspControl, look?.dataset.lookPreset, look?.dataset.lookEditing || look?.dataset.lookKey,
        el.dataset.path, el.dataset.inspPath, el.dataset.inspUnmappedPath, el.closest("[data-path]")?.dataset.path].filter(Boolean).join(" ");
      if (el.matches("[data-look-desktop], [data-look-reset]")) continue;
      const group = el.closest('[role="group"], [data-insp-form], [data-look-control]');
      const text = [path, label, nativeLabel, aria, group?.getAttribute("aria-label"), caption(look)?.textContent].join(" ");
      if (!/height|minimum/i.test(text)) continue;
      const shown = visible(el);
      if (!/answer[\s_-]+height|minimum|card[\s_-]+height/i.test(text) && !(shown && /height/i.test(text))) continue;
      const face = visible(title) ? title : caption(look);
      const printed = visible(face) ? clean(face.textContent) : "";
      const parents = [];
      for (let p = el.parentElement; p && p !== root; p = p.parentElement) {
        if (p.matches("details")) parents.unshift(clean(p.querySelector(":scope > summary")?.textContent));
        if (p.dataset.lookTab) parents.unshift(clean(p.querySelector("[data-look-tab-label]")?.textContent || p.dataset.lookTab));
      }
      const where = ["Style", roleName && "Different here > " + roleName, ...parents].filter(Boolean).join(" > ");
      const enabled = !el.matches(":disabled") && !el.closest('[aria-disabled=true],[inert]') && !el.readOnly;
      const button = el.tagName === "BUTTON";
      // A row of chips is one field. A responsive list can coexist with its hidden chips.
      const chips = el.matches("button[aria-pressed]:not([data-look-desktop])")
        ? Array.from<any>(el.parentElement.querySelectorAll(":scope > button[aria-pressed]:not([data-look-desktop])"))
          .filter(b => visible(b) === shown && b.matches(":disabled") === el.matches(":disabled")) : [];
      if (chips.length && chips[0] !== el) continue;
      const choices = el.options ? Array.from(el.options, (o: any) => clean(o.label)) : chips.map(b => clean(b.textContent));
      const help = el.nextElementSibling?.matches(".form-help") ? clean(el.nextElementSibling.textContent) : "";
      const limits = el.min || el.max ? [el.min, el.max].join("–") : help;
      const detail = choices.length ? "choices " + choices.join(", ") : limits;
      const value = chips.length ? chips.filter(b => b.getAttribute("aria-pressed") === "true").map(b => clean(b.textContent)).join(", ") || '""'
        : button ? el.getAttribute("aria-pressed") ?? el.getAttribute("aria-checked") ?? "button"
        : el.type === "checkbox" || el.type === "radio" ? String(el.checked) : el.value || el.getAttribute("aria-valuenow") || '""';
      const words = clean(chips.length ? group?.getAttribute("aria-label") : button ? el.textContent || aria : aria);
      const name = label + (words && words !== label ? " / " + words : "");
      const legacy = owner?.dataset.inspControl?.endsWith("/minimum-answer-height");
      const target = el.type === "number" && shown && enabled && (legacy ? "legacy" :
        role === "answer_card" && look?.dataset.lookKey === "size.min_height" && el.closest("[data-look-input]") ? "look" : "");
      rows.push({ role, where, path, name, value, detail, shown, enabled, printed, target,
        answer: (!button || chips.length > 0) && (!!legacy || /answer-height|card-height|more-style\/height/.test(path) ||
          role === "answer_card" && /size\.(min_)?height/.test(path)) });
    }
    return rows;
  });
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

async function groups(style: Locator, id: string, inspect: (action: string) => Promise<void>) {
  // Live's look tabs are mutually exclusive. Re-query after each click for nested folds.
  const toggles = style.locator("details:not([open]) > summary:visible, button[data-look-tab-toggle]:visible");
  const visited = new Set<string>();
  for (;;) {
    const list = await attempt(id, () => toggles.evaluateAll(nodes => nodes.map((el: any, index) => ({
      index, name: String(el.querySelector("[data-look-tab-label]")?.textContent || el.innerText).trim(),
      key: el.dataset.lookTabToggle || el.parentElement.dataset.inspGroup || el.parentElement.dataset.partFold || el.innerText,
      open: el.getAttribute("aria-expanded") === "true",
    }))));
    for (const item of list ?? []) if (item.open) visited.add(item.key);
    const next = list?.find(item => !visited.has(item.key));
    if (!next) break;
    visited.add(next.key);
    await attempt(id + " | " + next.name, async () => {
      await toggles.nth(next.index).click();
      await ready(style.page(), { most: 350 });
    });
    await inspect(next.name);
  }
}

async function explore(style: Locator, id: string, pictureEntry?: string) {
  const page = style.page();
  const seen = new Set<string>();
  const targets = new Map<string, { role: string; where: string; selector: string }>();
  async function inspect(action: string) {
    const rows = await attempt(id + " | " + action, () => read(style));
    if (!rows?.length) return;
    const hasLabel = rows.some(r => r.shown && /minimum answer height/i.test(r.printed));
    for (const r of rows) {
      const where = r.where + (r.path ? " [" + r.path + "]" : "");
      const value = r.value + (r.detail ? " (" + r.detail + ")" : "");
      const name = r.printed && !r.name.startsWith(r.printed) ? r.printed + " / " + r.name : r.name;
      // The part's own controls repeat under every role. Look keys are role-specific.
      const key = [r.path.startsWith("part-") ? "" : r.role, r.path || r.where, r.name].join("|");
      const observation = key + "|" + r.shown;
      if (!seen.has(observation)) {
        seen.add(observation);
        console.log(`${prefix} SEEN | ${id} | ${where} | ${name} | ${value} | visible ${r.shown ? "yes" : "no"} | enabled ${r.enabled ? "yes" : "no"}`);
        if (!hasLabel && r.answer && r.shown) console.log(`${prefix} ALTERNATIVE | ${id} | ${where} | ${name} | ${value}`);
      }
      if (r.target) targets.set(r.target + r.role, { role: r.role, where: r.where + " > " + name,
        selector: r.target === "legacy" ? original : minimum });
    }
  }
  await attempt(id + " | plan", () => settled(style));
  await inspect("open");
  await groups(style, id, inspect);
  const roles = await attempt(id, () => pickerOf(style).locator("option").evaluateAll(opts =>
    opts.map((o: any) => ({ value: String(o.value), name: String(o.label), current: !!o.selected }))));
  for (const role of roles ?? []) {
    if (role.current) continue; // already read, including its folds
    const action = "Different here > " + role.name;
    await attempt(id + " | " + action, () => choose(style, role.value));
    await inspect(action);
    await groups(style, id, inspect);
  }

  if (pictureEntry) await capture(style, pictureEntry, id);

  // Prefer the original binding. An exact card height, a picture height and a
  // step called Custom are not the minimum. Recheck visibility after switching.
  for (const target of [...targets.values()].sort((a, b) => Number(a.selector === minimum) - Number(b.selector === minimum))) {
    const used = await attempt(id + " | " + target.where, async () => {
      if (target.role) await choose(style, target.role);
      const field = style.locator(target.selector).first();
      const parents = field.locator("xpath=ancestor::details[not(@open)]/summary").filter({ visible: true });
      for (let i = 0; i < 10 && await parents.count(); i++) await parents.first().click();
      const tab = field.locator("xpath=ancestor::*[@data-look-tab]/*[@data-look-tab-toggle]").filter({ visible: true });
      if (!await field.isVisible() && await tab.count()) await tab.first().click();
      if (!await field.isVisible() || !await field.isEditable()) return;
      await field.click();
      await page.keyboard.press("ControlOrMeta+a");
      await page.keyboard.type("140");
      await page.keyboard.press("Tab");
      await ready(page, { most: 900 });
      return target.where;
    });
    if (used) return used;
  }
  return "NO VISIBLE PATH";
}

async function draft(page: Page, qid: string) {
  return page.evaluate(qid => {
    const section = (globalThis as any).__LG_INSPECTOR__.studio.draftSection();
    const part = section.content.components.find((p: any) => p.question_id === qid);
    if (!part) throw new Error("Part missing in draft");
    const keys: Record<string, unknown> = {};
    function visit(value: any, path: string) {
      if (value && typeof value === "object") {
        for (const [key, child] of Object.entries(value)) visit(child, path ? path + "." + key : key);
      } else if (/^140(?:px)?$/.test(String(value))) keys[path] = value;
    }
    visit(section, "");
    return JSON.stringify({ choice_look: part.props?.dyn?.choice_look ?? null,
      answer_card: part.look?.answer_card ?? null, size: part.design_overrides?.size ?? null, keys140: keys });
  }, qid);
}

function pictureLines(name: string, jpeg: Buffer) {
  const data = jpeg.toString("base64");
  if (data.length > 60_000) return;
  return [`PIC-BEGIN ${name}`, ...data.match(/.{1,1000}/g)!, "PIC-END"].join("\n");
}

async function fullPage(page: Page, name: string) {
  const image = await page.screenshot({ fullPage: true, scale: "css" });
  const { default: sharp } = await import("sharp");
  // Keep the whole screen, including the outline. Even the encoded log stays small.
  for (const size of [1280, 960, 720, 480, 240, 120]) {
    const jpeg = await sharp(image).resize(size, size, { fit: "inside", withoutEnlargement: true }).jpeg({ quality: 50 }).toBuffer();
    const lines = pictureLines(name, jpeg);
    if (lines) return lines;
  }
  throw new Error("Full-page picture exceeds 60 KB");
}

async function picture(page: Page, name: string, focus: Locator) {
  const panel = page.locator(".studio-cell-inspector:visible").first();
  const found = await focus.isVisible();
  if (found) await focus.evaluate(el => (el as any).scrollIntoView({ block: "center", behavior: "instant" }));
  const box = await panel.boundingBox(), target = found ? await focus.boundingBox() : null, screen = page.viewportSize();
  if (!box || !screen) return;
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
}

async function capture(style: Locator, entry: string, id: string) {
  const page = style.page();
  const field = style.locator(original).first();
  await attempt(id, async () => {
    if (!await field.isVisible() && await pickerOf(style).locator('option[value="answer_text"]').count())
      await choose(style, "answer_text");
    const parents = field.locator("xpath=ancestor::details[not(@open)]/summary").filter({ visible: true });
    for (let i = 0; i < 10 && await parents.count(); i++) await parents.first().click();
    await ready(page, { most: 500 });
  });
  await attempt(id, () => picture(page, entry + "-1280", field));
}

it("reads minimum answer height through the visible Style controls", async () => {
  const missing: string[] = [];
  for (const [entry, part] of cases) {
    for (const stored of ["none", 120] as const) {
      const id = `${part} | stored ${stored}`;
      const opened = await openStyle(entry, stored, id);
      if (!opened) {
        missing.push(id);
        console.log(`${prefix} SET | ${id} | NO VISIBLE PATH | draft unavailable`);
        continue;
      }
      const { editor, style, qid } = opened;
      try {
        let path = "NO VISIBLE PATH";
        try { path = await explore(style, id, stored === "none" ? entry : undefined); }
        catch (error) { console.log(`${prefix} | ${id} | ${String(error)}`); }
        const result = await attempt(id + " | draft", () => draft(editor.page, qid));
        console.log(`${prefix} SET | ${id} | ${path} | ${result ?? "draft unavailable"}`);
      } finally {
        await attempt(id + " | stop", () => editor.stop());
      }
    }
  }
  expect(missing).toEqual([]);
}, wholeTest);
