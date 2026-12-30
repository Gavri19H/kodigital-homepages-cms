import { runInNewContext } from "node:vm";
import { setTimeout as delay } from "node:timers/promises";
import { expect as screen, type Locator } from "@playwright/test";
import { expect, it } from "vitest";
import { lookPanelRole } from "../src/admin/leadgen/look-panel/model";
import { herePlan } from "../src/admin/leadgen/looks-copy/here";
import { differentHereModule } from "../src/admin/leadgen/looks-copy/studio";
import { inspectorClientScript, renderInspectorV2 } from "../src/admin/leadgen/inspector/engine";
import { miniDocument } from "./helpers/mini-dom";
import { PART_ENTRIES } from "../src/public/leadgen/look/save";
import { fakeDocument, having, one, walk, type FakeNode } from "./helpers/dyn-look-s6-dom";
import { startEditor, type Editor, type Obj } from "./helpers/dyn-look-p05-editor";
import { openParents, studioControl } from "./helpers/part-style";

const key = "text.letter_spacing", entry = "part-text", words = "Choose a trail.";
const car = { choice_source: "vehicle", vehicle_asks: "make" };
const model = { ...car, vehicle_asks: "model" };

// Only the inspector publishes. The selected record still has the original props until collection.
async function mount(type: string, props: Obj, hold = false) {
  const root = fakeDocument().createElement("div"), events: Record<string, (event?: any) => void> = {};
  const selected = { type, question_id: "q", props }, draft: Obj = { ...selected }, other = { ...selected, question_id: "b" };
  const page = Object.assign(root.ownerDocument, { activeElement: null as FakeNode | null });
  let current = selected, pending: Obj[] = [];
  const writes: Obj[] = [], reads: string[] = [], plans: Obj[] = [];
  const studio = { selected: () => current, state: () => ({ public_id: "s" }), waiting: () => pending,
    select(id: string) { current = id === "q" ? selected : other; events.select!(); },
    typing() {}, hold(list: Obj[]) { pending = list; }, settle(list: Obj[], _: string, node: Obj) { pending = list; Object.assign(draft, node); },
    draftSection: () => ({ content: { components: structuredClone([draft, other]) } }), nameOf: () => type,
    on(event: string, handler: () => void) { events[event] = handler; } };
  let release!: () => void;
  const gate = new Promise<void>(done => { release = done; });
  const fetch = async (_: string, init: { body: string }) => {
    const { role, changes, part, draft: content } = JSON.parse(init.body);
    plans.push({ role, props: content.components[0].props, changes });
    if (changes) {
      writes.push({ role, changes });
      if (changes[key] === 9) return { ok: false, status: 400, json: async () => ({ refused: [{ key, reason: "Bad value" }] }) };
      const section = { public_id: "s", content_json: content, revision: "r" };
      const [request] = herePlan({ section, part, role }, changes);
      return { ok: true, json: async () => ({ node: (request!.body as Obj).content_json.components[0] }) };
    }
    reads.push(role);
    if (hold && reads.length === 1) await gate;
    return { ok: true, json: async () => ({ model: lookPanelRole(role), grey: {}, values: { [key]: role === "headline" ? 1 : 2 } }) };
  };
  runInNewContext(differentHereModule.script, { window: { fetch, setTimeout, __LG_INSPECTOR__: {
    on: studio.on, module(_: string, impl: any) { impl.mount(root, studio); },
  } } });
  await delay(0);
  const list = () => one(root, "data-here-role"), row = () => one(root, "data-look-key", key);
  const change = async (next: Obj) => { draft.props = next; events.changes?.(); await delay(0); };
  async function pick(role: string) {
    expect(list().children.map(option => option.value)).toContain(role);
    list().value = role; list().fire("change");
    await delay(0);
  }
  async function edit(value: string, blur = true) {
    const field = walk(row()).find(el => el.tagName === "INPUT")!;
    field.value = value;
    const blurField = () => { field.fire("change"); page.activeElement = null; field.fire("blur"); };
    page.activeElement = Object.assign(field, { blur: blurField });
    field.fire("input");
    if (blur) blurField();
    await delay(0);
  }
  async function save() {
    let wait: Promise<unknown> | undefined, reason = "";
    const event = { wait(p: Promise<unknown>) { wait = p; }, cancel(message: string) { reason = message; } };
    events["before-save"]!(event);
    if (wait) { await wait; events["before-save"]!(event); }
    await delay(0);
    return reason;
  }
  return { root, list, row, reads, change, release, pick, writes, plans, events, draft, studio, edit, save };
}

// Columns after the default are Make, Model, Scratch, Sticky and Tick box.
it("checks the opening element for all 304 part and property combinations", async () => {
  const base: Record<string, string> = {
    Stack: "group_box - - slot pinned_bar", QuestionHeadline: "headline", Subheadline: "sub_line", TextBlock: "headline",
    TrustBar: "body_text", LogoStrip: "body_text", LegalNote: "legal_text", BigNumber: "big_number", ImageBlock: "picture",
    Table: "body_text", Spacer: "divider", GridContainer: "slot - - - pinned_bar", Columns: "slot - - - pinned_bar",
    CardPanel: "info_card - - slot pinned_bar", LoadingSteps: "chart_label", Visual: "none", Rating: "big_number",
    Reviews: "review_card", Timer: "big_number", PlanStages: "chart_label", Story: "picture", Checkout: "answer_card - chip",
    GetApp: "button", ButtonAnswerGroup: "answer_card - input", IconCardAnswerGrid: "answer_card - input",
    ImageCardAnswerGrid: "answer_card - input", MultiChoiceCardGroup: "answer_card - unit_switch",
    TwoButtonYesNo: "answer_card - field_label - - answer_tick", DropdownQuestion: "input", SearchableDropdownQuestion: "input",
    NumberInputQuestion: "input", NumberRangeQuestion: "slider", DateQuestion: "input", EmailInputQuestion: "input",
    PhoneInputQuestion: "input", NameFieldsGroup: "input", AddressAutocompleteQuestion: "input", ZIPInputQuestion: "input",
    FreeTextQuestion: "input", CurrencyInputQuestion: "input", QuestionGrid: "group_box", InPageProgress: "slot", ContinueButton: "button",
  };
  expect(new Set(Object.keys(PART_ENTRIES).map(k => k.split(/[?:]/)[0]))).toEqual(new Set(Object.keys(base)));
  let checked = 0;
  async function check(type: string, props: Obj, expected: string) {
    const { root } = await mount(type, props);
    expect.soft(having(root, "data-here-role")[0]?.value ?? "none", type + JSON.stringify(props)).toBe(expected);
    checked++;
  }
  const common = [{}, car, model, { dyn: { scratch: { cover: "brand_primary" } } }, { dyn: { stick: {} } }, { dyn: { tick_box: {} } }];
  for (const [type, columns] of Object.entries(base)) {
    const roles = columns.split(" ");
    for (const [i, props] of common.entries())
      await check(type, props, type === "Spacer" ? "slot" : roles[i] && roles[i] !== "-" ? roles[i] : roles[0]!);
  }
  for (const variant of [undefined, "line", "gap"]) await check("Spacer", { variant }, variant === "line" ? "divider" : "slot");
  for (const show of ["badges", "logos", "both"]) await check("TrustBar", { dyn: { trust_look: { show } } }, show === "logos" ? "slot" : "body_text");
  const logos = { dyn: { trust_look: { show: "logos" } } };
  await check("LogoStrip", {}, "body_text");
  await check("LogoStrip", logos, "slot");
  for (const [role, expected] of Object.entries({ heading: "headline", subheading: "body_text", body: "body_text", helper: "helper_text",
    category_label: "chip", legal: "legal_text", reassurance: "body_text", secure_badge: "body_text", highlight: "body_text" })) {
    await check("TextBlock", { role }, expected);
    await check("TextBlock", { role, ...logos }, ["reassurance", "secure_badge"].includes(role) ? "slot" : expected);
  }
  for (const kind of ["ring", "line", "bars", "cycle", "scale"]) {
    await check("Visual", { kind }, kind === "ring" ? "big_number" : "chart_drawing");
    await check("Visual", { kind, fill: { show: "none" } }, "chart_drawing");
  }
  for (const slider_type of [undefined, "from_to", "radial", "stepper"])
    await check("NumberRangeQuestion", { slider_type }, !slider_type || slider_type === "stepper" ? "slider" : "input");
  for (const show of [undefined, { payment: false }, { plans: false, payment: false }]) await check("Checkout", { show }, "answer_card");
  await check("Checkout", { show: { plans: false } }, "slot");
  for (const show of [undefined, { plans: false }]) await check("Checkout", { mode: "one_tap", show }, "answer_tick");
  expect(checked).toBe(304);
}, 30_000);

it.each([
  ["Columns", {}, "slot", "slot group_box"],
  ["InPageProgress", {}, "slot", "slot progress_track"],
  ["Timer", {}, "big_number", "big_number slot pinned_bar"],
  ["Stack", { dyn: { show_as: { mode: "slides" } } }, "slot", "slot slide_control"],
  ["TwoButtonYesNo", { dyn: { tick_box: {} } }, "answer_tick", "field_label error_text answer_tick slot answer_picture"],
  ["TwoButtonYesNo", model, "field_label", "field_label error_text answer_list answer_card answer_text answer_tick slot answer_picture"],
  ["MultiChoiceCardGroup", model, "unit_switch", "field_label error_text answer_list answer_card answer_text answer_tick unit_switch slot answer_picture"],
  ["ImageBlock", { dyn: { compare: {} } }, "picture", "picture slot compare_handle compare_label"],
  ["Rating", {}, "big_number", "big_number slot rating_mark rating_avatar"],
  ["Reviews", {}, "review_card", "review_card review_text slot review_byline"],
] as const)("%s %j opens on %s with new elements last", async (type, props, opening, order) => {
  const { list } = await mount(type, props);
  expect(list().children.map(option => option.value)).toEqual(order.split(" "));
  expect(list().value).toBe(opening);
});

it.each([
  ["TextBlock", { role: "heading" }, { role: "helper" }, "headline", "helper_text", "slot"],
  ["TextBlock", { role: "body" }, { role: "category_label" }, "body_text", "chip"],
  ["TextBlock", { role: "heading" }, { role: "legal" }, "headline", "legal_text"],
  ["TextBlock", { role: "secure_badge" }, { role: "helper" }, "body_text", "helper_text"],
  ["Stack", {}, { dyn: { scratch: { cover: "brand_primary" } } }, "group_box", "slot"],
  ["CardPanel", {}, { dyn: { scratch: { cover: "brand_primary" } } }, "info_card", "slot", "slot"],
  ["TwoButtonYesNo", { dyn: { tick_box: {} } }, {}, "answer_tick", "answer_card"],
  ["Checkout", {}, { mode: "one_tap" }, "answer_card", "answer_tick"],
  ["Checkout", {}, { show: { plans: false } }, "answer_card", "slot"],
  ["Visual", { kind: "ring" }, { kind: "ring", fill: { show: "none" } }, "big_number", "chart_drawing", "chart_label"],
  ["TrustBar", {}, { dyn: { trust_look: { show: "logos" } } }, "body_text", "slot"],
  ["ButtonAnswerGroup", car, model, "answer_card", "input", "field_label"],
  ["ButtonAnswerGroup", {}, car, "answer_card", "answer_card", "answer_text"],
  ["ImageCardAnswerGrid", model, {}, "input", "answer_card"],
  ["NumberRangeQuestion", {}, { slider_type: "from_to" }, "slider", "input", "slider_handle"],
  ["Spacer", { variant: "line" }, { variant: "gap" }, "divider", "slot"],
] as const)("draft %s switches %j to %j and back", async (type, before, after, first, second, manual?: string) => {
  const p = await mount(type, before);
  expect(p.list().value).toBe(first);
  await p.change(after);
  expect(p.reads).toContain(second);
  expect([p.list().value, p.list().disabled]).toEqual([second, false]);
  await p.change(before);
  expect([p.list().value, p.list().disabled]).toEqual([first, false]);
  if (!manual) return;
  await p.pick(manual);
  const row = having(p.root, "data-look-key")[0]!, count = p.reads.length;
  await p.change(after);
  expect([p.list().value, p.reads.length]).toEqual([manual, count]);
  expect(having(p.root, "data-look-key")[0]).toBe(row);
});

it("draft kind supersedes an unanswered read and keeps the new rows", async () => {
  const p = await mount("TextBlock", { role: "heading" }, true);
  await p.change({ role: "helper" });
  expect(p.reads).toEqual(["headline", "helper_text"]);
  const row = p.row();
  expect(walk(row).some(el => el.tagName === "INPUT" && el.value === "2")).toBe(true);
  p.release();
  await delay(0);
  expect(p.row()).toBe(row);
  expect(p.list().value).toBe("helper_text");
});

it("typing 20 letters reads once per change and never on changes alone", async () => {
  const p = await mount("TextBlock", { text: "" });
  for (let n = 0; n < 20; n++) {
    await p.change({ text: "a".repeat(n + 1) });
    expect(p.reads).toHaveLength(n + 1);
    p.events.change!();
    await delay(0);
  }
  expect(p.reads.slice(1)).toHaveLength(20);
});

it("an incomplete draft leaves the picker and rows alone", async () => {
  const p = await mount("TextBlock", { role: "heading" }), row = p.row();
  p.studio.draftSection = () => { throw Error("unfinished field"); };
  await p.change({ role: "helper" });
  p.events.change!();
  expect([p.list().value, p.reads]).toEqual(["headline", ["headline"]]);
  expect(p.row()).toBe(row);
});

it("Tick box keeps Answer picture last after a refused Answer card on Yes/No", async () => {
  const p = await mount("TwoButtonYesNo", {});
  await p.pick("answer_card");
  await p.edit("9");
  expect(await p.save()).toContain("Bad value");
  await p.change({ dyn: { tick_box: {} } });
  const order = () => p.list().children.map(option => option.value);
  expect(order()).toEqual(["field_label", "error_text", "answer_tick", "slot", "answer_card", "answer_picture"]);
  // Hold planning until Save sees both edits, just like edits made while a previous save finishes.
  let resume!: () => void;
  const gate = new Promise<void>(resolve => { resume = resolve; });
  Object.assign(p.studio, { saving: () => gate });
  await p.pick("answer_tick");
  await p.edit("4");
  await p.pick("answer_card");
  await p.edit("3");
  const before = p.writes.length;
  expect(p.studio.waiting()).toHaveLength(2);
  const saved = p.save();
  resume();
  expect(await saved).toBe("");
  expect(p.writes.slice(before)).toEqual(expect.arrayContaining([
    { role: "answer_tick", changes: { [key]: 4 } },
    { role: "answer_card", changes: { [key]: 3 } },
  ]));
  expect(p.draft.look.answer_tick[key]).toBe(4);
  expect(p.draft.look.answer_card[key]).toBe(3);
  expect(p.draft.props).toEqual({ dyn: { tick_box: {} } });
});

it("Save reveals a refused Heading after switching to Helper until Reset clears it", async () => {
  const p = await mount("TextBlock", { role: "heading" });
  await p.edit("9");
  await p.change({ role: "helper" });
  p.events.change!();
  for (let i = 0; i < 3; i++) {
    expect(await p.save()).toContain("Bad value");
    expect(p.list().value).toBe("headline");
    expect(one(p.root, "data-look-status").textContent).toContain("Bad value");
  }
  one(p.row(), "data-look-reset").fire("click");
  expect(await p.save()).toBe("");
  expect(p.studio.waiting()).toEqual([]);
  expect(p.writes.at(-1)).toEqual({ role: "headline", changes: { [key]: null } });
});

it.each([
  ["Legal", "TextBlock", { role: "heading" }, { role: "legal" }, "headline", "legal_text"],
  ["Reassurance", "TextBlock", { role: "heading" }, { role: "reassurance" }, "headline", "body_text"],
  ["Secure badge", "TextBlock", { role: "heading" }, { role: "secure_badge" }, "headline", "body_text"],
  ["Card to Scratch", "CardPanel", {}, { dyn: { scratch: { cover: "brand_primary" } } }, "info_card", "slot"],
  ["Choice to Car", "ButtonAnswerGroup", {}, car, "answer_picture", "answer_card"],
  ["Car to Dropdown", "DropdownQuestion", car, {}, "answer_text", "input"],
] as const)("Save shows the refused element after %s and accepts its correction", async (_, type, from, to, role, current) => {
  const p = await mount(type, from);
  const choices = () => p.list().children.map(option => option.value);
  if (p.list().value !== role) await p.pick(role);
  await p.edit("9");
  await p.change(to);
  expect(choices()).toContain(role);
  p.events.change!();
  await delay(0);
  expect(choices()).toContain(role);
  await p.pick(current);
  expect(await p.save()).toContain("Bad value");
  expect(p.list().value).toBe(role);
  expect(one(p.root, "data-look-status").textContent).toContain("Bad value");
  expect(p.plans.filter(plan => plan.role === role).at(-1)).toStrictEqual({ role, props: from, changes: undefined });
  await p.edit("3");
  expect(await p.save()).toBe("");
  p.events.saved!();
  await delay(0);
  expect(p.studio.waiting()).toEqual([]);
  expect(p.draft.props).toEqual(to);
  expect(p.draft.look).toEqual({ [role]: { [key]: 3 } });
  expect(choices()).not.toContain(role);
  expect(p.list().value).toBe(current);
  await p.edit("4");
  expect(p.draft.look).toEqual({ [role]: { [key]: 3 }, [current]: { [key]: 4 } });
});

it("Back opens the last refusal, Reset removes just that option and Undo restores the draft list", async () => {
  const p = await mount("TextBlock", { role: "heading" });
  await p.edit("9");
  await p.pick("chip");
  await p.edit("9");
  await p.change({ role: "legal" });
  p.studio.select("b");
  await delay(0);
  p.studio.select("q");
  await delay(0);
  const options = () => p.list().children.map(option => option.value);
  expect(options()).toEqual(["legal_text", "slot", "link", "headline", "chip"]);
  expect(p.list().value).toBe("chip");
  expect(one(p.root, "data-look-status").textContent).toContain("Bad value");
  one(p.row(), "data-look-reset").fire("click");
  await delay(0);
  expect(options()).toEqual(["legal_text", "slot", "link", "headline"]);
  expect(await p.save()).toContain("Bad value");
  expect(p.list().value).toBe("headline");
  // Restore the history snapshot with no waiting edits while the draft is still Legal.
  p.studio.hold([]);
  p.events.change!();
  await delay(0);
  expect(options()).toEqual(["legal_text", "slot", "link"]);
  expect(p.list().value).toBe("legal_text");
  expect(one(p.root, "data-look-status").textContent).toBe("");
  expect(await p.save()).toBe("");
});

it("two Buttons keep separate choices and Save stays on the corrected Answer text", async () => {
  const p = await mount("ButtonAnswerGroup", {});
  await p.pick("answer_text");
  await p.edit("9");
  p.studio.select("b");
  await delay(0);
  expect(p.list().value).toBe("answer_card");
  expect(await p.save()).toContain("Bad value");
  expect(p.list().value).toBe("answer_text");
  await p.edit("3");
  expect(await p.save()).toBe("");
  p.events.saved!();
  await delay(0);
  expect(p.list().value).toBe("answer_text");
  expect(p.draft.look).toEqual({ answer_text: { [key]: 3 } });
});

it.each(["helper", "legal"])("draft switch to %s commits the number on the original element", async role => {
  const p = await mount("TextBlock", { role: "heading" });
  await p.pick("headline");
  await p.edit("4", false);
  await p.change({ role, text: "Updated" });
  expect(p.writes).toEqual([{ role: "headline", changes: { [key]: 4 } }]);
  expect(p.draft.props).toEqual({ role, text: "Updated" });
  expect(p.draft.look).toEqual({ headline: { [key]: 4 } });
  expect(p.list().value).toBe(role + "_text");
});

function switchText(role: string, look: Obj, label: string) {
  const node = { type: "TextBlock", question_id: "q", props: { role, text: words }, look };
  const document = miniDocument(renderInspectorV2({ live: true, sectionPublicId: null, quoteId: null }, { entries: [entry] }));
  const api = runInNewContext(inspectorClientScript() + "\nwindow.__LG_INSPECTOR__", {
    window: { addEventListener() {} }, document, selectedNode: () => node,
  });
  api.populate(entry, node);
  document.querySelector('[data-insp-control="part-text/content/role"] [data-insp-option="' + label + '"]')!.click();
  return api.collect(node).record;
}

it.each(["text.size", "text.size@phone", "text.size@desktop", undefined])("Body to Kicker and back with Kicker %s", key => {
  const body = key ? { "text.size": 17, "text.size@desktop": 23 } : { "text.size": 17 };
  const look = key ? { body_text: body, chip: { [key]: 12 } } : { body_text: body };
  const next = switchText("body", look, "Kicker");
  expect(next.props.role).toBe("category_label");
  expect(next.look).toEqual(key ? look : { chip: body });
  expect(switchText("category_label", next.look, "Body").look).toEqual(look);
});

async function focus(target: Locator, keyboard: boolean, backwards = false) {
  if (!keyboard) return target.click();
  for (let n = 0; n < 180; n++) {
    if (await target.and(target.page().locator(":focus")).count()) return;
    await target.page().keyboard.press(backwards ? "Shift+Tab" : "Tab");
  }
  throw new Error("Tab did not reach " + target);
}

// setup-dyn-lanes triples action and locator limits on CI.
const wait = 5_000;
async function logState({ page, errors }: Editor) {
  const controls = await page.locator([
    '[data-studio-topbar] .builder-context > summary', '[data-studio-act="undo"]',
    '[data-insp-entry]:visible [data-insp-tab-btn]', '[data-insp-entry]:visible [data-here-role]',
    '[data-insp-entry]:visible [data-insp-control$="/this-question-asks-for"]', '[data-vehicle-asks-group]',
    '[data-look-status]:visible', '[role=alert]:visible',
  ].join(",")).evaluateAll(nodes => nodes.map((el: any) => ({
    tag: el.outerHTML.split(">")[0], value: el.value, text: el.textContent.trim().slice(0, 120),
    visible: el.checkVisibility(), closed: el.closest("details:not([open])")?.querySelector("summary")?.textContent,
    hidden: el.closest("[hidden]")?.outerHTML.split(">")[0],
  }))).catch(String);
  console.error("Studio state", JSON.stringify({ url: page.url(), viewport: page.viewportSize(), controls, errors }));
}

it.each([390, 1280])("browser part openings and manual Progress track at %ipx", async width => {
  const editor = await startEditor();
  try {
    for (const [entry, opening, added] of [
      ["part-columns", "slot", "group_box"],
      ["part-timer", "big_number", "pinned_bar"],
      ["part-slides", "slot", "slide_control"],
      ["part-tick-box", "answer_tick", "answer_picture"],
      ["part-multi-select", "unit_switch", "answer_picture"],
      ["part-yes-no", "field_label", "answer_picture"],
      ["part-in-page-progress", "slot", "progress_track"],
    ] as const) {
      if (entry === "part-multi-select" || entry === "part-yes-no")
        editor.setPart(entry, { ...editor.part(entry), props: model });
      await editor.open(entry, width);
      const panel = editor.page.locator(`[data-insp-entry="${entry}"]:visible`);
      const picker = panel.locator("select[data-here-role]");
      await screen(picker).toHaveValue(opening);
      await screen(picker).toBeEnabled();
      if (!await panel.locator('[data-insp-tab="Style"]').isVisible()) await editor.tab("Style");
      await screen(picker.locator("option").last()).toHaveAttribute("value", added);
      if (entry !== "part-in-page-progress") continue;
      const sizes = panel.locator('[data-look-key="text.size"],[data-look-key="text.scale"]');
      await screen(sizes).toHaveCount(0);
      await openParents(picker);
      await screen(picker).toBeVisible();
      await picker.selectOption(added);
      await screen(picker).toBeEnabled();
      await screen(picker).toHaveValue(added);
      await screen(panel.locator('[data-look-key="size.height"]')).toBeAttached();
      await screen(sizes).toHaveCount(0);
    }
  } finally { await editor.stop(); }
}, 120_000);

it.each(["mouse", "keyboard", "held reply", "undo"])("browser Text via %s", async journey => {
  const editor = await startEditor(), { page } = editor;
  try {
    if (journey === "undo") page.setDefaultTimeout(wait);
    const keyboard = journey === "keyboard", slow = journey === "held reply";
    const saved = () => editor.part(entry);
    editor.setPart(entry, { type: "TextBlock", question_id: saved().question_id, props: { role: "heading", text: words },
      look: { headline: { [key]: 1, "text.size": 27 }, helper_text: { [key]: 2, "text.size": 15 } } });
    await editor.open(entry, 1280);
    if (slow) await page.evaluate(() => {
      const w = globalThis as any, fetch = w.fetch;
      w.fetch = async (url: string, init: any) => {
        const res = await fetch(url, init);
        const plan = String(url).endsWith("/looks/plan") && JSON.parse(init.body);
        if (!w.held && plan.role === "headline" && plan.changes?.["text.letter_spacing"] === 4) {
          w.held = Date.now();
          await new Promise(resolve => w.setTimeout(resolve, 1500));
          w.released = Date.now();
        }
        return res;
      };
    });
    const panel = page.locator('[data-insp-entry="part-text"]:visible').first();
    const kind = panel.locator('[data-insp-control="part-text/content/role"]');
    const tab = (name: string) => panel.locator('[data-insp-tab-btn="' + name + '"]');
    const style = panel.locator('[data-insp-tab="Style"]'), picker = style.locator("select[data-here-role]");
    const row = style.locator('[data-look-key="' + key + '"]'), field = row.locator('[data-look-input] input[type="number"]');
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
      if (!keyboard) return studioControl(kind).pick(label);
      const list = kind.locator("select[data-insp-list]");
      if (!await list.isVisible()) return press(kind.locator('[data-insp-option="' + label + '"]:visible'));
      await focus(list, true);
      for (const k of label.slice(0, 3).toLowerCase()) await page.keyboard.press(k);
      await screen(list).toHaveValue(label);
    }
    await press(tab("Style"));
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
      const menu = page.locator("[data-studio-topbar] .builder-context");
      const more = menu.locator('summary[title="More actions"]');
      if (await menu.getAttribute("open") === null) await more.click();
      await menu.locator('[data-studio-act="undo"]:visible').click();
      if (await menu.getAttribute("open") !== null) await more.click();
      await check("headline", 4);
      await choose("Helper");
      await check("helper_text", 2);
    }
    await type(7);
    await editor.save();
    const expected = { headline: { [key]: 4, "text.size": 27 }, helper_text: { [key]: 7, "text.size": 15 } };
    expect(saved()).toMatchObject({ props: { role: "helper" }, look: expected });
    await page.reload({ timeout: journey === "undo" ? wait : undefined });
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
  } catch (error) {
    await logState(editor);
    throw error;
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
    if (label === "Model") page.setDefaultTimeout(wait);
    const original = editor.part(part);
    if (part === "part-car") editor.setPart(part, { ...original, type: "ButtonAnswerGroup",
      props: control.endsWith("asks-for") ? { ...car, vehicle_featured_makes: [448] } : model });
    if (part === "part-trust" && label === "Helper")
      editor.setPart(part, { type: "TextBlock", question_id: original.question_id, props: { text: words, role: "reassurance" } });
    await editor.open(part, 1280);
    const panel = page.locator('[data-insp-entry^="part-"]:visible').first(), list = panel.locator("select[data-here-role]");
    await screen(list).toHaveValue(before);
    await screen(list).toBeEnabled();
    await editor.tab(control.startsWith("style/") ? "Style" : "Content");
    const start = editor.writes.length;
    if (control === "show") {
      const toggle = panel.locator('[data-checkout-show] [aria-label="' + label + '"]');
      await openParents(toggle);
      await toggle.uncheck();
    } else {
      // The Content row drives the vehicle widget. Its original asks group is hidden in Answers come from.
      const selector = control === "mode" ? "[data-checkout-mode]"
        : control.endsWith("answers-come-from") ? "[data-vehicle-source-group]" : '[data-insp-control="' + part + '/' + control + '"]';
      await studioControl(panel.locator(selector)).pick(label);
      if (control === "mode") {
        const confirm = page.getByRole("dialog", { name: "Switch to One-tap?", exact: true });
        await confirm.getByRole("button", { name: "Switch", exact: true }).click();
        await screen(confirm).toBeHidden();
      }
    }
    if (!await panel.locator('[data-insp-tab="Style"]').isVisible()) await editor.tab("Style");
    // Changing entry can keep the same primary role. Require a fresh plan even then.
    await expect.poll(() => editor.writes.slice(start).some(w =>
      w.path.endsWith("/looks/plan") && JSON.parse(w.body).role === after), { timeout: label === "Model" ? wait : undefined }).toBe(true);
    await screen(list).toHaveValue(after);
    await screen(list).toBeEnabled();
    await screen(panel.locator("[data-look-key]").first()).toBeAttached();
  } catch (error) {
    await logState(editor);
    throw error;
  } finally { await editor.stop(); }
}, 90_000);
