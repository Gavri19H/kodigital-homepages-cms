import { clearTimeout, setTimeout } from "node:timers";
import type { Locator, Page } from "playwright";
import { afterAll, expect, it, vi } from "vitest";
import { startEditor, type Editor } from "./helpers/dyn-look-p05-editor";
import { ready } from "./helpers/page-ready";

vi.hoisted(() => { vi.stubGlobal("__LG_DYN_LANES_OFF__", false); });
afterAll(() => { vi.unstubAllGlobals(); });

const cases = [
  ["part-picture-answers", "Picture cards"], // ImageCardAnswerGrid
  ["part-multi-select", "Multi-select"],    // MultiChoiceCardGroup
  ["part-choice", "Choice"],                // ButtonAnswerGroup
] as const;
const prefix = process.env.SEEN_AS ?? "local";
const original = '[data-insp-control$="/minimum-answer-height"] input[type=number]';
const minimum = '[data-look-key="size.min_height"] [data-look-input] input[type=number]';

// Bound even reads that have no Playwright timeout of their own.
async function limit<T>(work: Promise<T>): Promise<T> {
  let alarm: NodeJS.Timeout;
  const timeout = new Promise<never>((_, reject) => {
    alarm = setTimeout(() => reject(new Error("timed out after 5 s")), 5_000);
  });
  try { return await Promise.race([work, timeout]); }
  finally { clearTimeout(alarm!); }
}

async function attempt<T>(where: string, work: () => Promise<T>) {
  try { return await limit(work()); }
  catch (error) { console.warn(`${prefix} | ${where} | ${String(error).split("\n")[0]}`); }
}

async function openStyle(editor: Editor, entry: string, stored: "none" | 120) {
  // The fixture includes a fixed card height, picture height and a Large step.
  // Start with just the question and its invented choices, without competing writers.
  const node = editor.part(entry);
  delete node.look;
  delete node.design_overrides;
  delete node.layout;
  node.props = stored === "none" ? {} : { dyn: { choice_look: { min_height: stored } } };
  editor.setPart(entry, node);
  await limit(editor.open(entry, 1280));
  const style = editor.page.locator(`[data-insp-entry="${entry}"]:visible [data-insp-tab="Style"]`).first();
  if (!await limit(style.isVisible())) await limit(editor.tab("Style"));
  await limit(style.waitFor({ state: "visible" }));
  return style;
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
      const group = el.closest('[role="group"], [data-insp-form], [data-look-control]');
      if (!/height/i.test([path, label, nativeLabel, aria, el.name, group?.getAttribute("aria-label")].join(" "))) continue;
      const parents = [];
      for (let p = el.parentElement; p && p !== root; p = p.parentElement) {
        if (p.matches("details")) parents.unshift(clean(p.querySelector(":scope > summary")?.textContent));
        if (p.dataset.lookTab) parents.unshift(clean(p.querySelector("[data-look-tab-label]")?.textContent || p.dataset.lookTab));
      }
      const where = ["Style", roleName && "Different here > " + roleName, ...parents].filter(Boolean).join(" > ");
      const shown = visible(el);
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
      const face = visible(title) ? title : caption(look);
      const printed = visible(face) ? clean(face.textContent) : "";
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

async function explore(style: Locator, id: string) {
  const page = style.page();
  const seen = new Set<string>();
  const targets = new Map<string, { role: string; where: string; selector: string }>();
  function emit(line: string) {
    if (seen.has(line)) return;
    seen.add(line);
    console.log(prefix + " " + line);
  }
  async function inspect(action: string) {
    const rows = await attempt(id + " | " + action, () => read(style));
    if (!rows?.length) {
      emit(`SEEN | ${id} | Style > ${action} | no height field found | — | visible no | enabled no`);
      return;
    }
    const hasLabel = rows.some(r => r.shown && /minimum answer height/i.test(r.printed));
    for (const r of rows) {
      const where = r.where + (r.path ? " [" + r.path + "]" : "");
      const value = r.value + (r.detail ? " (" + r.detail + ")" : "");
      const name = r.printed && !r.name.startsWith(r.printed) ? r.printed + " / " + r.name : r.name;
      emit(`SEEN | ${id} | ${where} | ${name} | ${value} | visible ${r.shown ? "yes" : "no"} | enabled ${r.enabled ? "yes" : "no"}`);
      if (!hasLabel && r.answer && r.shown) emit(`ALTERNATIVE | ${id} | ${where} | ${name} | ${value}`);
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
    const data = jpeg.toString("base64");
    if (data.length > 60_000) continue;
    console.log([`PIC-BEGIN ${name}`, ...data.match(/.{1,1000}/g)!, "PIC-END"].join("\n"));
    return;
  }
}

it("reads minimum answer height through the visible Style controls", async () => {
  const editor = await limit(startEditor());
  const { page } = editor;
  const missing: string[] = [];
  try {
    page.setDefaultTimeout(4_000);
    page.setDefaultNavigationTimeout(4_500);
    // Leave the typed draft behind when navigating to the next fixture.
    page.on("dialog", dialog => {
      void (dialog.type() === "beforeunload" ? dialog.accept() : dialog.dismiss()).catch(() => {});
    });
    for (const [entry, part] of cases) for (const stored of ["none", 120] as const) {
      const id = `${part} | stored ${stored}`;
      let style: Locator;
      try { style = await openStyle(editor, entry, stored); }
      catch (error) {
        missing.push(id);
        console.warn(`${prefix} | ${id} | open | ${String(error).split("\n")[0]}`);
        console.log(`${prefix} SEEN | ${id} | Style unavailable | — | — | visible no | enabled no`);
        console.log(`${prefix} SET | ${id} | NO VISIBLE PATH | draft unavailable`);
        continue;
      }
      let path = "NO VISIBLE PATH";
      try { path = await explore(style, id); }
      catch (error) { console.warn(`${prefix} | ${id} | ${String(error).split("\n")[0]}`); }
      const result = await attempt(id + " | draft", () => draft(page, editor.part(entry).question_id));
      console.log(`${prefix} SET | ${id} | ${path} | ${result ?? "draft unavailable"}`);
    }
    // Reopen the unseeded case for one picture per part after all six readings.
    for (const [entry, part] of cases) {
      const id = part + " | picture";
      const style = await attempt(id, () => openStyle(editor, entry, "none"));
      if (!style) continue;
      await attempt(id, () => settled(style));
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
    expect(missing).toEqual([]);
  } finally {
    await attempt("stop", () => editor.stop());
  }
}, 300_000);
