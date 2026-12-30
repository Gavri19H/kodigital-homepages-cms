import { runInNewContext } from "node:vm";
import { setTimeout as delay } from "node:timers/promises";
import { expect as screen, type Locator } from "@playwright/test";
import { expect, it } from "vitest";
import { lookPanelRole } from "../src/admin/leadgen/look-panel/model";
import { herePlan } from "../src/admin/leadgen/looks-copy/here";
import { differentHereModule } from "../src/admin/leadgen/looks-copy/studio";
import { fakeDocument, having, one, walk, type FakeNode } from "./helpers/dyn-look-s6-dom";
import { startEditor, type Obj } from "./helpers/dyn-look-p05-editor";
import { openParents, studioControl } from "./helpers/part-style";

const key = "text.letter_spacing";
const car = { choice_source: "vehicle", vehicle_asks: "make" };
const model = { ...car, vehicle_asks: "model" };

// Only the inspector publishes. The selected record still has the original props until collection.
async function mount(type: string, props: Obj, hold = false) {
  const root = fakeDocument().createElement("div"), events: Record<string, () => void> = {};
  const selected = { type, question_id: "q", props }, draft: Obj = { ...selected };
  const page = Object.assign(root.ownerDocument, { activeElement: null as FakeNode | null });
  let pending: Obj[] = [];
  const writes: Obj[] = [];
  const studio = { selected: () => selected, state: () => ({ public_id: "s" }), waiting: () => pending,
    typing() {}, hold(list: Obj[]) { pending = list; }, settle(list: Obj[], _: string, node: Obj) { pending = list; Object.assign(draft, node); },
    draftSection: () => ({ content: { components: [structuredClone(draft)] } }), nameOf: () => type,
    on(event: string, handler: () => void) { events[event] = handler; } };
  const reads: string[] = [];
  let release!: () => void;
  const gate = new Promise<void>(done => { release = done; });
  const fetch = async (_: string, init: { body: string }) => {
    const { role, changes, part, draft: content } = JSON.parse(init.body);
    if (changes) {
      writes.push({ role, changes });
      const section = { public_id: "s", content_json: content, revision: "r" };
      const [request] = herePlan({ section, part, role }, changes);
      return { ok: true, json: async () => ({ node: (request!.body as Obj).content_json.components[0] }) };
    }
    reads.push(role);
    if (hold && reads.length === 1) await gate;
    return { ok: true, json: async () => ({ model: lookPanelRole(role), grey: {},
      values: { [key]: role === "headline" ? 1 : 2 } }) };
  };
  runInNewContext(differentHereModule.script, { window: { fetch, setTimeout, __LG_INSPECTOR__: {
    on(event: string, handler: () => void) { events[event] = handler; },
    module(_: string, impl: any) { impl.mount(root, studio); },
  } } });
  await delay(0);
  const list = () => one(root, "data-here-role");
  const change = async (next: Obj) => { draft.props = next; events.changes?.(); await delay(0); };
  async function pick(role: string) {
    expect(list().children.some(option => option.value === role)).toBe(true);
    list().value = role;
    list().fire("change");
    await delay(0);
  }
  return { root, list, reads, change, release, pick, page, writes, events, draft };
}

it.each([
  ["TextBlock", { role: "heading" }, { role: "helper" }, "headline", "helper_text"],
  ["TextBlock", { role: "body" }, { role: "category_label" }, "body_text", "chip"],
  ["TextBlock", { role: "heading" }, { role: "legal" }, "headline", "legal_text"],
  ["TextBlock", { role: "secure_badge" }, { role: "helper" }, "body_text", "helper_text"],
  ["Stack", {}, { dyn: { scratch: { cover: "brand_primary" } } }, "group_box", "slot"],
  ["CardPanel", {}, { dyn: { scratch: { cover: "brand_primary" } } }, "info_card", "slot"],
  ["TwoButtonYesNo", { dyn: { tick_box: {} } }, {}, "answer_tick", "answer_card"],
  ["Checkout", {}, { mode: "one_tap" }, "answer_card", "answer_tick"],
  ["Checkout", {}, { show: { plans: false } }, "answer_card", "slot"],
  ["Visual", { kind: "ring" }, { kind: "ring", fill: { show: "none" } }, "big_number", "chart_drawing"],
  ["TrustBar", {}, { dyn: { trust_look: { show: "logos" } } }, "body_text", "slot"],
  ["ButtonAnswerGroup", car, model, "answer_card", "input"],
  ["ImageCardAnswerGrid", model, {}, "input", "answer_card"],
  ["NumberRangeQuestion", {}, { slider_type: "from_to" }, "slider", "input"],
  ["Spacer", { variant: "line" }, { variant: "gap" }, "divider", "slot"],
] as const)("draft %s switches %j to %j and back", async (type, before, after, first, second) => {
  const p = await mount(type, before);
  expect(p.list().value).toBe(first);
  await p.change(after);
  expect(p.reads).toContain(second);
  expect([p.list().value, p.list().disabled]).toEqual([second, false]);
  await p.change(before);
  expect([p.list().value, p.list().disabled]).toEqual([first, false]);
});

it("draft kind supersedes an unanswered read and keeps the new rows", async () => {
  const p = await mount("TextBlock", { role: "heading" }, true);
  await p.change({ role: "helper" });
  expect(p.reads).toEqual(["headline", "helper_text"]);
  const row = one(p.root, "data-look-key", key);
  expect(walk(row).some(el => el.tagName === "INPUT" && el.value === "2")).toBe(true);
  p.release();
  await delay(0);
  expect(one(p.root, "data-look-key", key)).toBe(row);
  expect(p.list().value).toBe("helper_text");
});

it.each([["ButtonAnswerGroup", "answer_text"], ["ContinueButton", "button_text"]] as const)(
  "draft edits unrelated to the element keep the manual choice on %s", async (type, chosen) => {
    const p = await mount(type, {});
    p.list().value = chosen;
    p.list().fire("change");
    await delay(0);
    const before = [...p.reads];
    await p.change({ label: "More" });
    expect(p.list().value).toBe(chosen);
    expect(p.reads).toEqual(before);
  });

it.each([
  ["TextBlock", "text", "headline"],
  ["ButtonAnswerGroup", "label", "answer_text"],
  ["CardPanel", "title", "info_card_text"],
  ["CardPanel", "scratch", "slot"],
])("draft %s keeps the cursor, options and rows for 20 letters", async (type, prop, role) => {
  const content = (words: string) => prop === "scratch" ? { dyn: { scratch: { cover: "brand_primary", text: words } } } : { [prop]: words };
  const p = await mount(type, content(""));
  await p.pick(role);
  const list = p.list(), option = list.firstChild, row = having(p.root, "data-look-key")[0]!;
  const input = Object.assign(p.page.createElement("input"), { selectionStart: 0, blur() { p.page.activeElement = null; } });
  p.page.activeElement = input;
  p.reads.length = 0;
  for (const letter of "abcdefghijklmnopqrst") {
    input.value += letter;
    input.selectionStart++;
    await p.change(content(input.value));
    p.events.change!();
    await delay(0);
  }
  expect(p.reads).toEqual([]);
  expect(p.list()).toBe(list);
  expect(list.firstChild).toBe(option);
  expect(list.value).toBe(role);
  expect(having(p.root, "data-look-key")[0]).toBe(row);
  expect(p.page.activeElement).toBe(input);
  expect(input.selectionStart).toBe(20);
});

it.each([
  ["TextBlock", { role: "heading" }, { role: "helper" }, "slot"],
  ["CardPanel", {}, { dyn: { scratch: { cover: "brand_primary" } } }, "slot"],
  ["NumberRangeQuestion", {}, { slider_type: "from_to" }, "slider_handle"],
  ["ButtonAnswerGroup", car, model, "field_label"],
  ["ButtonAnswerGroup", {}, car, "answer_text"],
  ["Visual", { kind: "ring" }, { kind: "ring", fill: { show: "none" } }, "chart_label"],
] as const)("draft %s keeps a still drawn manual choice when the default changes", async (type, before, after, role) => {
  const p = await mount(type, before);
  await p.pick(role);
  const row = having(p.root, "data-look-key")[0]!;
  p.reads.length = 0;
  await p.change(after);
  p.events.change!();
  await delay(0);
  expect(p.list().value).toBe(role);
  expect(p.reads).toEqual([]);
  expect(having(p.root, "data-look-key")[0]).toBe(row);
});

it("draft drops a manually reselected Headline when only Helper is drawn", async () => {
  const p = await mount("TextBlock", { role: "heading" });
  await p.pick("slot");
  await p.pick("headline");
  await p.change({ role: "helper" });
  expect(p.list().value).toBe("helper_text");
});

it.each(["helper", "legal"])("draft switch to %s commits the number on the original element", async role => {
  const p = await mount("TextBlock", { role: "heading" });
  const field = walk(one(p.root, "data-look-key", key)).find(el => el.tagName === "INPUT")!;
  p.page.activeElement = Object.assign(field, { blur() {
    field.fire("change");
    p.page.activeElement = null;
    field.fire("blur");
  } });
  field.value = "4";
  field.fire("input");
  await p.change({ role, text: "Updated" });
  expect(p.writes).toEqual([{ role: "headline", changes: { [key]: 4 } }]);
  expect(p.draft.props).toEqual({ role, text: "Updated" });
  expect(p.draft.look).toEqual({ headline: { [key]: 4 } });
  expect(p.list().value).toBe(role + "_text");
});

const entry = "part-text", words = "Choose a trail.";
async function focus(target: Locator, keyboard: boolean, backwards = false) {
  if (!keyboard) return target.click();
  for (let n = 0; n < 180; n++) {
    if (await target.and(target.page().locator(":focus")).count()) return;
    await target.page().keyboard.press(backwards ? "Shift+Tab" : "Tab");
  }
  throw new Error("Tab did not reach " + target);
}

async function pick(control: Locator, label: string, keyboard = false) {
  if (!keyboard) await openParents(control);
  const list = control.locator("select[data-insp-list]");
  if (await list.isVisible()) {
    await focus(list, keyboard);
    for (const k of label.slice(0, 3).toLowerCase()) await list.page().keyboard.press(k);
    if (!keyboard) await list.page().keyboard.press("Enter");
    await screen(list).toHaveValue(label);
  } else {
    const button = control.locator('[data-insp-option="' + label + '"]:visible');
    await focus(button, keyboard);
    if (keyboard) await button.page().keyboard.press("Enter");
  }
}

it.each(["mouse", "keyboard", "held reply", "undo"])("browser Text via %s", async journey => {
  const editor = await startEditor(), { page } = editor;
  try {
    const keyboard = journey === "keyboard", slow = journey === "held reply";
    const saved = () => editor.part(entry);
    editor.setPart(entry, { type: "TextBlock", question_id: saved().question_id, props: { role: "heading", text: words },
      look: { headline: { [key]: 1, "text.size": 27 }, helper_text: { [key]: 2, "text.size": 15 } } });
    await editor.open(entry, 1280);
    if (slow) await page.evaluate(() => {
      const w = globalThis as any, fetch = w.fetch;
      w.fetch = async (url: string, init: any) => {
        const res = await fetch(url, init);
        if (String(url).endsWith("/looks/plan") && !w.held) {
          const plan = JSON.parse(init.body);
          if (plan.role === "headline" && plan.changes?.["text.letter_spacing"] === 4) {
            w.held = Date.now();
            await new Promise(resolve => w.setTimeout(resolve, 1500));
            w.released = Date.now();
          }
        }
        return res;
      };
    });
    const panel = page.locator('[data-insp-entry="part-text"]:visible').first();
    const kind = panel.locator('[data-insp-control="part-text/content/role"]');
    const tab = (name: string) => panel.locator('[data-insp-tab-btn="' + name + '"]');
    const style = panel.locator('[data-insp-tab="Style"]');
    const picker = style.locator("select[data-here-role]");
    const row = style.locator('[data-look-key="' + key + '"]');
    const field = row.locator('[data-look-input] input[type="number"]');
    async function press(el: Locator, backwards = false) {
      await focus(el, keyboard, backwards);
      if (keyboard) await page.keyboard.press("Enter");
    }
    async function check(role: string, value: number) {
      if (!await style.isVisible()) await press(tab("Style"), true);
      await screen(picker).toHaveValue(role);
      await screen(picker).toBeEnabled();
      await screen(picker.locator("option:checked")).toHaveText(role === "headline" ? "Headline" : "Helper text");
      await screen(field).toHaveValue(String(value));
      const folds = row.locator("xpath=ancestor::details[not(@open)]/summary").filter({ visible: true });
      while (await folds.count()) await press(folds.first());
      await field.waitFor();
    }
    async function type(value: number) {
      await focus(field, keyboard);
      await page.keyboard.press("ControlOrMeta+a");
      await page.keyboard.type(String(value));
      await screen(field).toHaveValue(String(value));
      await page.keyboard.press("Tab");
    }
    async function choose(label: string) {
      await press(tab("Content"), true);
      await kind.waitFor();
      await pick(kind, label, keyboard);
    }
    if (keyboard) await press(tab("Style"));
    else await editor.tab("Style");
    await check("headline", 1);
    await type(4);
    if (slow) await page.waitForFunction(() => (globalThis as any).held);
    await choose("Helper");
    if (slow) expect(await page.evaluate(() => !!(globalThis as any).released)).toBe(false);
    await check("helper_text", 2);
    if (slow) {
      await page.waitForFunction(() => (globalThis as any).released);
      expect(await page.evaluate(() => (globalThis as any).released - (globalThis as any).held)).toBeGreaterThanOrEqual(1490);
      await check("helper_text", 2);
    }
    if (journey === "undo") {
      await page.locator('[data-studio-act="undo"]:visible').first().click();
      await check("headline", 4);
      await choose("Helper");
      await check("helper_text", 2);
    }
    await type(7);
    await editor.save();
    const expected = { headline: { [key]: 4, "text.size": 27 }, helper_text: { [key]: 7, "text.size": 15 } };
    expect(saved()).toMatchObject({ props: { role: "helper" }, look: expected });
    await page.reload();
    await page.locator("[data-preview-show]:visible").first().click();
    const preview = page.frameLocator('[data-overlay-page="phone"] iframe').locator("p.lg-helper").filter({ hasText: words }).first();
    await screen(preview).toHaveCSS("letter-spacing", "7px");
    await screen(preview).toHaveCSS("font-size", "15px");
    if (journey === "mouse") {
      await editor.open(entry, 1280);
      await check("helper_text", 7);
      await choose("Heading");
      await check("headline", 4);
      await editor.save();
      expect(saved()).toMatchObject({ props: { role: "heading" }, look: expected });
    }
  } finally { await editor.stop(); }
}, 120_000);

// The inspector may stay on the original entry or reopen on the new one.
it.each([
  ["part-trust", "content/role", "Helper", "body_text", "helper_text"],
  ["part-trust", "content/show", "Logos", "body_text", "slot"],
  ["part-divider", "content/kind", "Empty space", "divider", "slot"],
  ["part-slider", "style/look", "From – To boxes", "slider", "input"],
  ["part-choice", "content/answers-come-from", "Vehicle database", "answer_card", "answer_card"],
  ["part-picture-answers", "content/answers-come-from", "Vehicle database", "answer_card", "answer_card"],
  ["part-dropdown", "content/answers-come-from", "Vehicle database", "input", "input"],
  ["part-car", "content/this-question-asks-for", "Model", "answer_card", "input"],
  ["part-car", "content/answers-come-from", "Typed choices", "input", "answer_card"],
  ["part-tick-box", "style/look", "Yes / No buttons", "answer_tick", "answer_card"],
  ["part-card", "content/show-the-parts-as", "Scratch to reveal", "info_card", "slot"],
  ["part-group", "content/show-the-parts-as", "Scratch to reveal", "group_box", "slot"],
  ["part-checkout", "show", "Plans", "answer_card", "slot"],
  ["part-checkout", "show", "Payment", "answer_card", "answer_card"],
  ["part-checkout", "mode", "One-tap add-on", "answer_card", "answer_tick"],
  ["part-ring-loader", "content/in-the-middle", "Nothing", "big_number", "chart_drawing"],
] as const)("browser %s %s to %s", async (part, control, label, before, after) => {
  const editor = await startEditor(), { page } = editor;
  try {
    const original = editor.part(part);
    if (part === "part-car") editor.setPart(part, { ...original, type: "ButtonAnswerGroup",
      props: control.endsWith("asks-for") ? { ...car, vehicle_featured_makes: [448] } : model });
    if (part === "part-trust" && label === "Helper")
      editor.setPart(part, { type: "TextBlock", question_id: original.question_id, props: { text: words, role: "reassurance" } });
    await editor.open(part, 1280);
    const panel = page.locator('[data-insp-entry^="part-"]:visible').first();
    const list = panel.locator("select[data-here-role]");
    await screen(list).toHaveValue(before);
    await screen(list).toBeEnabled();
    await editor.tab(control.startsWith("style/") ? "Style" : "Content");
    const start = editor.writes.length;
    if (control === "show") {
      const toggle = panel.locator('[data-checkout-show] [aria-label="' + label + '"]');
      await openParents(toggle);
      await toggle.uncheck();
    } else if (control === "mode") {
      page.once("dialog", dialog => dialog.accept());
      await studioControl(panel.locator("[data-checkout-mode]")).pick(label);
    } else if (part === "part-car" || control.endsWith("answers-come-from")) {
      const group = panel.locator(label === "Model" ? "[data-vehicle-asks-group]" : "[data-vehicle-source-group]");
      await studioControl(group).pick(label);
    } else {
      const field = panel.locator('[data-insp-control="' + part + '/' + control + '"]');
      await openParents(field);
      const select = field.locator("select[data-insp-list]:visible");
      if (await select.count()) await select.selectOption({ label });
      else await field.locator('[data-insp-option="' + label + '"]:visible').click();
    }
    if (!await panel.locator('[data-insp-tab="Style"]').isVisible()) await editor.tab("Style");
    // Changing entry can keep the same primary role. Require a fresh plan even then.
    await expect.poll(() => editor.writes.slice(start).some(w =>
      w.path.endsWith("/looks/plan") && JSON.parse(w.body).role === after)).toBe(true);
    await screen(list).toHaveValue(after);
    await screen(list).toBeEnabled();
    await screen(panel.locator("[data-look-key]").first()).toBeAttached();
  } finally { await editor.stop(); }
}, 90_000);
