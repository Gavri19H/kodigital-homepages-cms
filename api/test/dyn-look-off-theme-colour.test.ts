import { runInNewContext, Script } from "node:vm";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import "../src/admin/router";
import { CATALOGUE } from "../src/admin/leadgen/inspector/catalogue.generated";
import { kindsSource } from "../src/admin/leadgen/look-panel/kinds/index";
import { lookPanelRole, type LookControl } from "../src/admin/leadgen/look-panel/model";
import { lookTabs } from "../src/admin/leadgen/look-panel/shell";
import { hereTabs } from "../src/admin/leadgen/looks-copy/here-panel";
import { rowsFor } from "../src/public/leadgen/look/map/index";
import { declareElements } from "../src/public/leadgen/look/roles";
import { PART_ENTRIES } from "../src/public/leadgen/look/save";
import { renderComponent } from "../src/public/leadgen/components/presets";
import { defaultFunnelDesign } from "../src/public/leadgen/designs/default-funnel/tokens";
import { nodesWithOldLooks } from "../src/public/leadgen/look/precedence";
import { partLookSheet, themeLookSheet } from "../src/public/leadgen/look/css";
import * as engine from "../src/admin/leadgen/inspector/engine";
import { inspectorLayoutScript } from "../src/admin/leadgen/inspector/layout";
import { ownColoursScript } from "../src/admin/leadgen/inspector/own-colours";
import { renderSectionStudio, SECTION_STUDIO_SCRIPT } from "../src/admin/leadgen/ui-section-studio";
import { markNewerEngine } from "./helpers/dyn-look-engine-marker";
import { ADMIN, FUNNEL, SEC, routerFetch, seed } from "./helpers/dyn-look-s6-apply";
import { miniDocument, MiniNode } from "./helpers/mini-dom";
import { call, type SqliteDb } from "./helpers/x06-a2-sqlite";

const pink = "#C2185B", blue = "#1234AB";
const success = "success", danger = "error";
const labels = { [success]: "Success", [danger]: "Error" };
const parts = [
  { entry: "part-email", role: "input", key: "box.border.colour",
    node: { type: "EmailInputQuestion", internal_field: "email", props: { label: "Email" } } },
  { entry: "part-button", role: "button", key: "box.fill.colour",
    node: { type: "ContinueButton", props: { label: "Next" } } },
  { entry: "part-yes-no", role: "answer_card", key: "box.fill.colour",
    node: { type: "TwoButtonYesNo", internal_field: "answer", answer_type: "boolean", props: { label: "Continue?", yesLabel: "Yes", noLabel: "No" } } },
];
const choice = { entry: "part-choice", role: "answer_card", key: "box.border.colour",
  node: { type: "ButtonAnswerGroup", internal_field: "pick", answer_type: "enum",
    choices: [{ label: "One", value: "one", analytics_id: "one" }, { label: "Two", value: "two", analytics_id: "two" }], props: {} } };
type Part = typeof parts[number] | typeof choice;
let db: SqliteDb;
beforeAll(async () => {
  db = seed();
  await markNewerEngine(db, FUNNEL);
});
afterAll(() => db?.close());

// The merged Style panel moves the original rows and reads their data attributes.
Object.defineProperties(MiniNode.prototype, {
  dataset: { get(this: MiniNode) { return new Proxy({}, { get: (_, key: string) =>
    this.getAttribute("data-" + key.replace(/[A-Z]/g, c => "-" + c.toLowerCase())) ?? undefined }); } },
  parentElement: { get(this: MiniNode) { return this.parentNode; } },
  firstElementChild: { get(this: MiniNode) { return this.children[0] ?? null; } },
  nextElementSibling: { get(this: MiniNode) { const list = this.parentNode?.children ?? []; return list[list.indexOf(this) + 1] ?? null; } },
  before: { value(this: MiniNode, node: MiniNode) { this.parentNode!.insertBefore(node, this); } },
  after: { value(this: MiniNode, node: MiniNode) { const list = this.parentNode!.children; this.parentNode!.insertBefore(node, list[list.indexOf(this) + 1] ?? null); } },
  prepend: { value(this: MiniNode, node: MiniNode) { this.insertBefore(node, this.firstChild); } },
  add: { value(this: MiniNode, option: MiniNode) { this.appendChild(option); } },
  dispatchEvent: { value(this: MiniNode, event: Event) { return !this.fire(event.type).defaultPrevented; } },
});

// The inspector crew owns the picker guard at layout.ts:720.
const layout = new Script(inspectorLayoutScript.slice(inspectorLayoutScript.indexOf("    var roles ="),
  inspectorLayoutScript.indexOf("    var wordsFor =")).replace(
    "box.matches('[data-look-control=colour]') && !select.inspectorColours",
    "box.matches('[data-look-control=colour]') && !code.readOnly && !select.inspectorColours",
  ) + "\ncolourBox");

// In a narrow rail layout mirrors the Border buttons in a second, separate list.
const mirror = new Script(inspectorLayoutScript.slice(inspectorLayoutScript.indexOf("    function mirror("),
  inspectorLayoutScript.indexOf("    function shapeRadios(")) + "\nmirror");

const section = "/api/admin/leadgen/sections/" + SEC.a;
// Boot the real page with just the inspector entries in use. Plans and Save go
// through the admin router backed by the in-memory synthetic fixture.
async function page(p: Part, node: Record<string, unknown> = { ...p.node, question_id: "q_test" }, early?: (entry: MiniNode) => void,
  extra?: "part-button" | "theme-progress") {
  const view = { public_id: SEC.a, section_name: "Example", status: "draft", activity: "", vertical: "",
    headline_text: "", subheadline_text: null, continue_mode: "button", address_validation_enabled: false, content: { components: [node] } };
  if (extra === "part-button") view.content.components.push({ ...parts[1]!.node, question_id: "q_other" });
  const render = engine.renderInspectorV2;
  const spy = vi.spyOn(engine, "renderInspectorV2").mockImplementationOnce(ctx => render(ctx, { entries: extra ? [p.entry, extra] : [p.entry] }));
  let html: string;
  try {
    html = renderSectionStudio(view as never, { status: "ok", publishable: true, required_fields_total: 0, required_mapped_total: 0,
      required_missing_total: 0 }, "", false, 0, false, [], { live: false, sectionPublicId: view.public_id, quoteId: null });
  } finally { spy.mockRestore(); }
  const document = miniDocument(`<html><body>${html}<script id="lg-section-data" type="application/json">${JSON.stringify(view)}</script></body></html>`);
  Object.assign(document, { createComment: () => new MiniNode("#comment", 8, document) });
  const entry = document.querySelector(`[data-insp-entry="${p.entry}"]`)!;
  const plans: { changes: Record<string, unknown>; node: any }[] = [];
  let hold: { ready(): void; reply: Promise<number> } | undefined;
  async function held(press: () => void) {
    let release!: (status?: number) => void, ready!: () => void;
    const requested = new Promise<void>(resolve => { ready = resolve; });
    hold = { ready, reply: new Promise(resolve => { release = (status = 200) => resolve(status); }) };
    press();
    expect(studio.waiting().length).toBeGreaterThan(0);
    await requested;
    return release;
  }
  const route = routerFetch(db);
  const patches: Response[] = [];
  let resume!: () => void;
  const loading = new Promise<void>(resolve => { resume = resolve; });
  let requests = 0;
  const fetch = async (path: string, init: any) => {
    requests++;
    if (path === section + "/usage") return route(ADMIN + path, init);
    if (path === section && init.method === "PATCH") {
      const response = await route(ADMIN + path, init);
      patches.push(response.clone());
      return response;
    }
    if (!path.endsWith("/looks/plan")) return new Promise(() => {});
    const body = JSON.parse(init.body);
    const { status, json } = await call(db, "POST", path, body);
    if (early && body.role === p.role && !body.changes) await loading;
    if (body.changes) plans.push({ changes: body.changes, node: json.node });
    if (body.changes && hold) {
      const gate = hold;
      hold = undefined;
      gate.ready();
      const result = await gate.reply;
      if (result !== 200) return Response.json({}, { status: result });
    }
    return Response.json(json, { status });
  };
  const window = { location: { search: "?inspector=2" }, addEventListener() {}, fetch, Event,
    setTimeout(fn: () => void, ms: number) { if (!ms) setImmediate(fn); }, clearTimeout() {} };
  const stop = SECTION_STUDIO_SCRIPT.indexOf("  // --- first paint");
  const inspector = runInNewContext(SECTION_STUDIO_SCRIPT.slice(0, stop) + `
    selectComponent("q_test");
    historyReset();
    inspectorApi.funnelContext = () => ({ public_id: "${FUNNEL}" });
    mountStudioModule("different-here");
    return inspectorApi; }());`, {
    document, window, URL, URLSearchParams, Event, setTimeout() {}, clearTimeout() {}, fetch,
  });
  const studio = inspector.studio;
  const colourBox = layout.runInNewContext({ document, window, root: document.querySelector("[data-insp-root]") });
  const row = () => entry.querySelector(`[data-look-key="${p.key}"]`)!;
  const draft = () => studio.draftSection().content.components[0];
  function read() {
    const box = row().querySelector("[data-look-control=colour]")!;
    colourBox(box, {});
    return state(row());
  }
  async function settle() {
    await vi.waitFor(() => {
      expect(studio.waiting()).toHaveLength(0);
      expect(entry.querySelector("[data-here-role]")?.disabled).toBe(false);
      expect(entry.querySelector("[data-here-role]")?.value).toBe(p.role);
      expect(row()).toBeTruthy();
    }, { interval: 5, timeout: 3000 });
    read();
  }
  if (early) {
    await new Promise(resolve => setImmediate(resolve));
    early(entry);
    resume();
  }
  await settle();
  entry.querySelector('[data-insp-tab-btn="Style"]')!.click();
  function role(value: keyof typeof labels, key = p.key) {
    const target = entry.querySelector(`[data-look-key="${key}"]`)!;
    target.closest("details")?.setAttribute("open", "");
    const box = target.querySelector("[data-look-control=colour]")!;
    colourBox(box, {});
    const list = box.querySelector("select")!;
    expect(list.closest("[hidden],[disabled],[inert]")).toBeNull();
    expect(box.querySelector("input[type=color]")).toBeNull();
    expect(state(target).own).toBe(0);
    choose(target, labels[value]);
    expect(list.value).toBe(value);
  }
  function pick(label: string) {
    read();
    choose(row(), label);
  }
  async function pressSave() {
    document.getElementById("lg-section-save")!.click();
    await vi.waitFor(() => expect(patches.length, [document.getElementById("lg-section-error")?.textContent,
      document.querySelector("[data-insp-save-status]")?.textContent].join(" ")).toBe(1), { interval: 10 });
    const reply = patches[0]!;
    expect(reply.status, await reply.text()).toBe(200);
    const saved = await call(db, "GET", section + "?look_view=1");
    expect(saved.status).toBe(200);
    const content = saved.json.content_json;
    return (typeof content === "string" ? JSON.parse(content) : content).components;
  }
  const save = async () => (await pressSave())[0];
  return { held, row, draft, role, read, pick, settle, save, pressSave, patches, studio, plans, entry, document, inspector,
    requests: () => requests };
}

function state(row: MiniNode) {
  const box = row.querySelector("[data-look-control=colour]");
  const options = box?.querySelectorAll("option") ?? [];
  const code = box?.querySelector("input[type=text]");
  return {
    selected: options.find(o => o.selected)?.textContent,
    own: options.filter(o => o.textContent.startsWith("Off theme")).length,
    code: code?.value ?? "",
    dot: !!row.querySelector("[data-here-dot]"),
    reset: !row.querySelector("[data-look-reset]")!.hidden,
  };
}

// A native list does not fire change when its current option is picked again.
function choose(row: MiniNode, label: string) {
  const list = row.querySelector("[data-look-control=colour] select")!;
  const option = list.querySelectorAll("option").find(o => o.textContent === label)!;
  expect(option, "Missing colour option " + label).toBeDefined();
  if (option.selected) return;
  list.value = option.value;
  list.fire("change");
}

const own = (code: string) => ({ selected: "Off theme · " + code, own: 1, code, dot: true, reset: true });
const empty = { selected: "Theme", own: 0, code: "", dot: false, reset: false };
const picked = (role: keyof typeof labels) => ({ ...empty, selected: labels[role], dot: true, reset: true });
const value = (p: Part, node: any, suffix = "") => node.look?.[p.role]?.[p.key + suffix];
function stored(p: Part, node: any, code?: string) {
  expect(value(p, node)).toBe(code);
  expect(node.design_overrides?.border_color).toBeUndefined();
  const old = p.entry === "part-email" ? node.props.dyn?.field_appearance?.border_colour
    : p.entry === "part-button" ? node.design_overrides?.buttonBackground : node.props.dyn?.choice_look?.card_colour;
  expect(old).toBe(code?.startsWith("#") ? "own_" + code.slice(1) : code);
}

describe.each(parts)("$entry $key", p => {
  function legacy(desktop = false) {
    const old = "own_" + pink.slice(1);
    const original = p.entry === "part-email" ? { props: { ...p.node.props, dyn: { field_appearance: { border_colour: old } } } }
      : p.entry === "part-button" ? { design_overrides: { buttonBackground: old } }
      : { props: { ...p.node.props, dyn: { choice_look: { card_colour: old } } } };
    const values = { [p.key]: pink, ...(desktop ? { [p.key + "@desktop"]: blue } : {}) };
    return page(p, { ...p.node, ...original, question_id: "q_test", look: { [p.role]: values } });
  }

  it("shows a saved code, clears only Desktop and reopens the base code after Save", async () => {
    const a = await legacy(true);
    expect(a.read()).toEqual(own(pink));
    a.row().querySelector("[data-look-desktop]")!.click();
    expect(a.read()).toEqual(own(blue));
    a.pick("Theme");
    const clearedDesktop = a.read();
    await a.settle();
    expect(value(p, a.draft(), "@desktop")).toBeUndefined();
    stored(p, a.draft(), pink);
    const saved = await a.save();
    expect(value(p, saved, "@desktop")).toBeUndefined();
    stored(p, saved, pink);
    const opened = await page(p, saved);
    expect(opened.read()).toEqual(own(pink));
    opened.pick("Theme");
    await opened.settle();
    stored(p, opened.draft());
    expect(opened.studio.undo()).toBe(true);
    await opened.settle();
    expect(opened.read()).toEqual(own(pink));
    opened.pick("Theme");
    await opened.settle();
    stored(p, await opened.save());
    expect(clearedDesktop).toEqual(empty);
  });

  it("shows the role, dot and Reset on entry and after reopening a save", async () => {
    const a = await page(p);
    a.role(success);
    expect.soft(a.read()).toEqual(picked(success));
    await a.settle();
    stored(p, a.draft(), success);
    const opened = await page(p, await a.save());
    expect(opened.read()).toEqual(picked(success));
    opened.pick("Theme");
    await opened.settle();
    stored(p, await opened.save());
  });

  it("choosing Theme clears immediately and Undo restores the code and entry", async () => {
    const a = await legacy();
    expect(a.read()).toEqual(own(pink));
    a.pick("Theme");
    expect(a.read()).toEqual(empty);
    expect(a.studio.waiting()[0].edits).toEqual({ [p.key]: null });
    await a.settle();
    stored(p, a.draft());
    a.studio.undo();
    await a.settle();
    stored(p, a.draft(), pink);
    expect(a.read()).toEqual(own(pink));
  });

  it.each([["Theme", success], ["Theme", danger], ["Reset", success], ["Reset", danger]] as const)(
    "success → %s → %s survives save", async (action, next) => {
      const a = await page(p);
      a.role(success);
      await a.settle();
      if (action === "Reset") a.row().querySelector("[data-look-reset]")!.click();
      else a.pick(action);
      expect(a.read()).toEqual(empty);
      await a.settle();
      stored(p, a.draft());
      a.role(next);
      await a.settle();
      stored(p, a.draft(), next);
      stored(p, await a.save(), next);
    });

  it("Accent replaces the code and removes its option", async () => {
    const a = await legacy();
    expect(a.read()).toEqual(own(pink));
    a.pick("Accent");
    expect(a.read()).toEqual({ ...empty, selected: "Accent", dot: true, reset: true });
    await a.settle();
    expect(value(p, a.draft())).toBe("accent");
  });

  it("Desktop Theme leaves the base role intact", async () => {
    const a = await page(p);
    a.role(success);
    await a.settle();
    const toggle = () => a.row().querySelector("[data-look-desktop]")!.click();
    toggle();
    expect(a.read()).toEqual(empty);
    if (p.entry === "part-email") expect(a.row().querySelectorAll("button").find(b => b.textContent === "Theme")?.hidden).toBe(true);
    a.role(danger);
    await a.settle();
    expect.soft(a.read()).toEqual(picked(danger));
    expect(value(p, a.draft(), "@desktop")).toBe(danger);
    a.pick("Theme");
    expect(a.read()).toEqual(empty);
    await a.settle();
    expect(value(p, a.draft(), "@desktop")).toBeUndefined();
    toggle();
    expect(a.read()).toEqual(picked(success));
    stored(p, a.draft(), success);
  });
});

function borderTheme(a: Page, p: Part) {
  const preset = a.entry.querySelector(`[data-look-preset="${p.entry}/style/border"]`)!;
  preset.closest("details")?.setAttribute("open", "");
  const chip = preset.querySelectorAll("button").find(b => b.textContent === "Theme")!;
  expect(chip.closest("[hidden],[disabled]")).toBeNull();
  return chip;
}

it("Email Border Theme clears success while its answer is still out", async () => {
  const p = parts[0]!, a = await page(p);
  const release = await a.held(() => a.role(success));
  expect(a.read()).toEqual(picked(success));
  borderTheme(a, p).click();
  expect(a.read()).toEqual(empty);
  release();
  await new Promise(resolve => setImmediate(resolve));
  await a.settle();
  stored(p, a.draft());
  expect(a.read()).toEqual(empty);
});

it.each(["list", "chip"])("Email Theme %s clears both original border fields on an older part", async via => {
  const p = parts[0]!;
  const a = await page(p, { ...p.node, question_id: "q_test", design_overrides: { border_color: "accent" },
    props: { ...p.node.props, dyn: { field_appearance: { border_colour: "own_C2185B" } } } });
  expect(a.read().code).toBe(pink);
  if (via === "chip") borderTheme(a, p).click();
  else a.pick("Theme");
  expect(a.read()).toEqual(empty);
  await a.settle();
  stored(p, a.draft());
  stored(p, await a.save());
});

it.each([success, danger] as const)("Email ignores a late Theme reply after picking %s", async next => {
  const p = parts[0]!, a = await page(p);
  a.role(success);
  await a.settle();
  const release = await a.held(() => a.pick("Theme"));
  expect(a.read()).toEqual(empty);
  await vi.waitFor(() => expect(a.plans.at(-1)?.changes[p.key]).toBeNull());
  a.role(next);
  release();
  await a.settle();
  stored(p, a.draft(), next);
  stored(p, await a.save(), next);
});

describe.each([parts[0]!, choice])("$entry Border shortcut", p => {
  it("keeps Redo and Save unchanged when Theme is already selected", async () => {
    const a = await page(p);
    a.role(danger, "box.fill.colour");
    await a.settle();
    expect(a.studio.undo()).toBe(true);
    await a.settle();
    const save = a.document.getElementById("lg-section-save")!;
    expect(save.disabled).toBe(true);
    const chip = borderTheme(a, p);
    expect(chip.getAttribute("aria-pressed")).toBe("true");
    const before = a.requests();
    chip.click();
    expect.soft(a.studio.waiting()).toHaveLength(0);
    expect.soft(save.disabled).toBe(true);
    await new Promise(resolve => setImmediate(resolve));
    expect.soft(a.requests()).toBe(before);
    expect.soft(a.read()).toEqual(empty);
    expect.soft(save.disabled).toBe(true);
    expect.soft(a.document.querySelector('[data-studio-act="undo"]')!.disabled).toBe(true);
    expect(a.studio.redo()).toBe(true);
    await a.settle();
    expect(a.draft().look[p.role]["box.fill.colour"]).toBe(danger);
  });

  it.each([success, danger] as const)("the visible Theme button cannot replay its clear over %s", async next => {
    const a = await page(p);
    a.role(success);
    await a.settle();
    const id = p.entry + "/style/border";
    const original = a.entry.querySelector(`[data-insp-control="${id}"] [data-insp-option=Theme]`)!;
    let forwarded = 0;
    original.addEventListener("click", () => forwarded++);
    expect(original.closest("[hidden]")).toBeTruthy();
    borderTheme(a, p).click();
    expect.soft(forwarded).toBe(0);
    expect.soft(a.read()).toEqual(empty);
    await a.settle();
    expect(value(p, a.draft())).toBeUndefined();
    a.role(next);
    await a.settle();
    expect(value(p, a.plans.at(-1)!.node)).toBe(next);
    expect(value(p, a.draft())).toBe(next);
    expect(value(p, await a.save())).toBe(next);
  });
});

it("the narrow Border preset list dispatches Theme to the same button", async () => {
  const p = parts[0]!, a = await page(p);
  a.role(success);
  await a.settle();
  const bar = a.row().querySelector("[data-look-control=chips]")!;
  const document = bar.ownerDocument!;
  function Option(label: string, value: string) {
    const opt = document.createElement("option");
    opt.textContent = label;
    opt.value = value;
    return opt;
  }
  mirror.runInNewContext({ document, Option, tidy() {} })(bar, bar.querySelectorAll("button"), true);
  const list = bar.querySelector("[data-insp-list]")!;
  expect(list.value).not.toBe("Theme");
  list.value = "Theme";
  list.fire("change");
  expect(a.read()).toEqual(empty);
  await a.settle();
  a.role(danger);
  await a.settle();
  stored(p, a.draft(), danger);
});

type Page = Awaited<ReturnType<typeof page>>;
const email = parts[0]!;
function correct(row: MiniNode, text: string) {
  const code = row.querySelector("[data-look-control=colour] input[type=text]")!;
  code.closest("details")?.setAttribute("open", "");
  expect(code.closest("[hidden],[disabled],[inert]")).toBeNull();
  expect(code.readOnly).toBe(false);
  code.value = text;
  code.fire("input");
  code.fire("change");
}

it("keeps the release 1 four-digit Button drawing with and without a competing theme fill", () => {
  const node = { type: "ContinueButton", question_id: "q_test", props: { label: "Next" },
    design_overrides: { buttonBackground: "#aBcD" } } as const;
  const saved = { button: { "box.fill.colour": "#EE1111" } };
  const bp = defaultFunnelDesign.breakpoints;
  expect(themeLookSheet(".root", { saved }, bp)).toContain("background-color:#EE1111!important");
  for (const levels of [{}, { saved }]) {
    const nodes = nodesWithOldLooks([node], levels);
    expect(renderComponent(nodes[0]!, defaultFunnelDesign)).toContain("--lg-btn-bg:#aBcD");
    expect(partLookSheet(".root", nodes, bp, { levels })).toBe("");
  }
});

async function correctButtonOverride(code: string) {
  const button = parts[1]!;
  const a = await page(button, { ...button.node, question_id: "q_test", design_overrides: { buttonBackground: code } });
  expect(a.read()).toEqual(own("#AABBCCDD"));
  correct(a.row(), "#1234ab");
  await a.settle();
  expect(a.read()).toEqual(own(blue));
  a.role(success, "text.colour");
  await a.settle();
  const saved = await a.save();
  stored(button, saved, blue);
  expect(saved.look.button["text.colour"]).toBe(success);
  a.pick("Theme");
  await a.settle();
  expect(a.read()).toEqual(empty);
  stored(button, a.draft());
  expect(a.draft().look.button["text.colour"]).toBe(success);
  expect(a.row().querySelector("input[type=text]")?.readOnly).toBe(true);
}

it("opens stored Button override #aaBBccDD for correction and removal", () => correctButtonOverride("#aaBBccDD"));
it("opens stored Button override #aBcD for correction and removal", () => correctButtonOverride("#aBcD"));

it("reads transparent Button fill and its source without rewriting it on a text edit", async () => {
  const button = parts[1]!;
  const node = { ...button.node, question_id: "q_test", design_overrides: { buttonBackground: "#1230" } };
  const { status, json } = await call(db, "POST", "/api/admin/leadgen/looks/plan", {
    scope: "part", targetId: SEC.a, funnelId: FUNNEL, role: button.role, draft: { components: [node] },
    part: { partType: node.type, partIndex: 0 }, changes: { "text.colour": success },
  });
  expect(status).toBe(200);
  expect(json.values).toMatchObject({ [button.key]: "#11223300" });
  expect(json.sources).toMatchObject({ [button.key]: { from: "old", level: "part", control: "part-button/style/colour" } });
  expect(json.node).toMatchObject({ design_overrides: node.design_overrides, look: { button: { "text.colour": success } } });
});

function typeContent(entry: MiniNode, field: string, text: string) {
  entry.querySelector('[data-insp-tab-btn="Content"]')!.click();
  const input = entry.querySelector(`[data-insp-control="part-email/content/${field}"] [data-insp-input]`)!;
  input.closest("details")?.setAttribute("open", "");
  expect(input.closest("[hidden],[disabled],[inert]")).toBeNull();
  input.focus();
  input.value = text;
  input.fire("input");
  input.fire("change");
  input.blur();
  return input;
}

// Only during the opening request is the original Theme button still visible.
// This leaves a real touched preset and its exact field behind the loaded row.
async function beforeStyle(edit?: (entry: MiniNode) => void, p: Part = email) {
  const first = await page(p);
  first.role(success);
  await first.settle();
  const opened = await page(p, await first.save(), entry => {
    edit?.(entry);
    entry.querySelector('[data-insp-tab-btn="Style"]')!.click();
    const original = entry.querySelector(`[data-insp-control="${p.entry}/style/border"] [data-insp-option=Theme]`)!;
    expect(entry.querySelector("[data-here-role]")?.disabled).toBe(true);
    expect(entry.querySelector('[data-look-key="box.border.colour"]')).toBeNull();
    original.closest("details")?.setAttribute("open", "");
    expect(original.closest("[hidden],[disabled],[inert]")).toBeNull();
    original.click();
  });
  expect(opened.read()).toEqual(empty);
  return opened;
}

it("Email opened on success, original Theme while Style loads, then a role in the loaded list", async () => {
  const opened = await beforeStyle(entry => typeContent(entry, "question-label", "Revised label"));
  opened.role(danger);
  await opened.settle();
  expect(value(email, opened.plans.at(-1)!.node)).toBe(danger);
  expect(opened.draft().props.label).toBe("Revised label");
  stored(email, opened.draft(), danger);
  stored(email, await opened.save(), danger);
});

describe("held plan", () => {
  async function colourThenText() {
    const a = await page(email);
    const release = await a.held(() => a.role(success));
    typeContent(a.entry, "placeholder", "Type here");
    expect(a.draft().props.placeholder).toBe("Type here");
    release();
    await a.settle();
    stored(email, a.draft(), success);
    expect(a.draft().props.placeholder).toBe("Type here");
    return a;
  }

  it("a) text typed after the request is in the draft and Save", async () => {
    const a = await colourThenText();
    const saved = await a.save();
    stored(email, saved, success);
    expect(saved.props.placeholder).toBe("Type here");
  });

  it.each(["correct", "remove"])("b) %s a stored border and correct a stored fill within 200 ms in one Save", async action => {
    const fill = "box.fill.colour";
    const a = await page(email, { ...email.node, question_id: "q_test",
      look: { input: { [email.key]: "#112233", [fill]: "#445566" } } });
    expect(a.read()).toEqual(own("#112233"));
    const fillRow = () => a.entry.querySelector(`[data-look-key="${fill}"]`)!;
    expect(state(fillRow())).toEqual(own("#445566"));
    const start = performance.now();
    const release = await a.held(() => correct(fillRow(), blue));
    if (action === "remove") a.pick("Theme");
    else correct(a.row(), pink);
    expect(performance.now() - start).toBeLessThan(200);
    release();
    await a.settle();
    for (const node of [a.draft(), await a.save()]) {
      stored(email, node, action === "remove" ? undefined : pink);
      expect(node.look.input[fill]).toBe(blue);
    }
  });

  it("b) two rows within 200 ms keep both colours", async () => {
    const a = await page(email);
    const start = performance.now();
    const release = await a.held(() => a.role(success));
    a.role(danger, "box.fill.colour");
    expect(performance.now() - start).toBeLessThan(200);
    release();
    await a.settle();
    for (const node of [a.draft(), await a.save()]) {
      stored(email, node, success);
      expect(node.look.input["box.fill.colour"]).toBe(danger);
    }
  });

  it("c) selecting a second part and pressing Save waits for the first", async () => {
    const a = await page(email, undefined, undefined, "part-button");
    const release = await a.held(() => a.role(success));
    a.studio.select("q_other");
    expect(a.studio.selected().question_id).toBe("q_other");
    const saving = a.pressSave();
    expect(a.studio.sectionSaveBusy()).toBe(true);
    expect(a.patches).toHaveLength(0);
    release();
    const [one, two] = await saving;
    stored(email, one, success);
    expect(two).toMatchObject({ question_id: "q_other", props: { label: "Next" } });
  });

  async function pickSuccessAgain(a: Page) {
    const release = await a.held(() => a.role(success));
    expect(value(email, a.plans.at(-1)!.node)).toBe(success);
    release();
    await a.settle();
    stored(email, a.draft(), success);
  }

  async function listTheme() {
    const a = await page(email);
    const release = await a.held(() => a.role(success));
    release();
    await a.settle();
    a.pick("Theme");
    await a.settle();
    stored(email, a.draft());
    return a;
  }

  it("d) success → Theme in the list → success", async () => {
    const a = await listTheme();
    await pickSuccessAgain(a);
    stored(email, await a.save(), success);
  });

  it("d) success → original Theme during load → success", async () => {
    const a = await beforeStyle(entry => typeContent(entry, "placeholder", "Type here"));
    await pickSuccessAgain(a);
    stored(email, await a.save(), success);
  });

  it("d) the original card Border Theme cannot clear a later success either", async () => {
    const a = await beforeStyle(undefined, choice);
    const release = await a.held(() => a.role(success));
    release();
    await a.settle();
    expect(value(choice, a.draft())).toBe(success);
  });

  it("e) one Undo after a takes back only the text", async () => {
    const a = await colourThenText();
    expect(a.studio.undo()).toBe(true);
    await a.settle();
    expect(a.draft().props.placeholder).toBeUndefined();
    stored(email, a.draft(), success);
  });

  it("e) one Undo after d returns to Theme", async () => {
    const a = await beforeStyle();
    await pickSuccessAgain(a);
    expect(a.studio.undo()).toBe(true);
    await a.settle();
    stored(email, a.draft());
    expect(a.read()).toEqual(empty);
    expect(a.studio.undo()).toBe(true);
    await a.settle();
    stored(email, a.draft(), success);
  });

  it("e) one Undo of the last success in the list leaves Theme even after its reply", async () => {
    const a = await listTheme();
    const release = await a.held(() => a.role(success));
    expect(a.studio.undo()).toBe(true);
    release();
    await a.settle();
    stored(email, a.draft());
    expect(a.read()).toEqual(empty);
  });

  it.each(["missing", "error"])("f) %s answer leaves the picked value in the row and pending", async outcome => {
    const a = await page(email);
    const release = await a.held(() => a.role(success));
    if (outcome === "error") {
      release(500);
      await vi.waitFor(() => expect(a.document.querySelector("[data-look-retry]")).toBeTruthy());
    }
    if (outcome === "missing") a.document.getElementById("lg-section-save")!.click();
    await new Promise(resolve => setImmediate(resolve));
    expect(a.patches).toHaveLength(0);
    expect(a.studio.waiting()[0].edits).toEqual({ [email.key]: success });
    expect(a.read()).toEqual(picked(success));
    if (outcome === "error") {
      a.document.querySelector("[data-look-retry]")!.click();
      await a.settle();
      stored(email, a.draft(), success);
    }
  });

  it("g) a half typed number stays in the same panel until finished", async () => {
    const a = await page(email);
    const release = await a.held(() => a.role(success));
    const field = a.entry.querySelector('[data-look-key="box.corners.all"] input[type=number]')!;
    field.closest("details")?.setAttribute("open", "");
    expect(field.closest("[hidden],[disabled]")).toBeNull();
    field.focus();
    field.value = "1";
    field.fire("input");
    release();
    await vi.waitFor(() => expect(a.studio.waiting()).toHaveLength(0));
    stored(email, a.draft(), success);
    expect((a.document as { activeElement?: unknown }).activeElement === field && a.entry.contains(field)).toBe(true);
    expect(field.value).toBe("1");
    field.value = "12";
    field.fire("input");
    field.blur();
    field.fire("change");
    await a.settle();
    const saved = await a.save();
    stored(email, saved, success);
    expect(saved.look.input["box.corners.all"]).toBe(12);
  });

  it("h) the frame keeps its progress label toggle", async () => {
    const a = await page(email, undefined, undefined, "theme-progress");
    const release = await a.held(() => a.role(success));
    const frame = { progress: { style: "bar", show_label: true } };
    a.studio.select(null);
    a.inspector.populate("theme-progress", frame, { owner: "frame" });
    const toggle = a.document.querySelector('[data-insp-control="theme-progress/look/show-the-label-e-g-step-2-of-5"] [data-insp-input]')!;
    expect(toggle.checked).toBe(true);
    toggle.checked = false;
    toggle.fire("change");
    release();
    await vi.waitFor(() => expect(a.studio.waiting()).toHaveLength(0));
    expect(a.inspector.collect(frame).record.progress.show_label).toBe(false);
    stored(email, a.draft(), success);
  });

  it.each(["plain", "after original Theme"])("i) replays the same part's Content text (%s)", async situation => {
    const a = situation === "plain" ? await page(email) : await beforeStyle();
    const release = await a.held(() => a.role(danger));
    const label = typeContent(a.entry, "question-label", "New label");
    // A retry already echoes the text in its reply. Observe the real field as well:
    // select must still collect the touched value before writing the incoming record.
    const select = vi.spyOn(a.inspector, "select");
    const reads = vi.spyOn(label, "value", "get");
    const writes = vi.spyOn(label, "value", "set");
    release();
    await a.settle();
    expect(a.draft().props.label).toBe("New label");
    expect.soft(value(email, a.draft())).toBe(danger);
    const start = select.mock.invocationCallOrder[0]!;
    const end = writes.mock.invocationCallOrder.find(n => n > start)!;
    expect.soft(reads.mock.invocationCallOrder.some(n => start < n && n < end),
      "collect the touched label before repopulating it").toBe(true);
    const saved = await a.save();
    expect(saved.props.label).toBe("New label");
    stored(email, saved, danger);
  });
});

function colourIn(control: LookControl): boolean {
  return control.kind === "colour" || (control.kind === "switch" && control.alts.some(colourIn)) ||
    (control.kind === "object" && Object.values(control.fields).some(colourIn));
}

function buttonColour(shadow = false) {
  const model = lookPanelRole("button", rowsFor("part-button"));
  const key = shadow ? "state.hover.shadow" : "box.fill.colour";
  const saved = shadow ? { x: 0, y: 1, blur: 2, spread: 0, colour: "#BADBAD80" } : "#AB12CD";
  const document = miniDocument('<div data-builder-studio><div data-insp-entry="part-button"><fieldset></fieldset></div></div>');
  const host = document.querySelector("fieldset")!;
  const colourTools = runInNewContext(ownColoursScript + "\ncolourTools", { document, Event });
  const colourBox = layout.runInNewContext({ document, window: { __LG_INSPECTOR__: { colourTools } }, root: host });
  const onChange = vi.fn();
  hereTabs(host, { role: "button", model, kinds: runInNewContext("(" + kindsSource() + ")"),
    view: { values: { [key]: saved }, grey: { [key]: "#654321" }, dots: [key] }, onChange }, lookTabs);
  const row = host.querySelector(`[data-look-key="${key}"]`)!;
  function box() {
    const field = row.querySelector("[data-look-control=colour]")!;
    colourBox(field, {});
    return field;
  }
  function edit(text: string) {
    const code = box().querySelector("input[type=text]")!;
    code.value = text;
    code.fire("input");
    code.fire("change");
  }
  return { key, row, box, edit, onChange };
}

it("corrects a stored Button fill, then Theme permits only theme choices", () => {
  const { key, row, box, edit, onChange } = buttonColour();
  expect(box().querySelector("input[type=text]")).toMatchObject({ value: "#AB12CD", readOnly: false });
  expect(box().querySelector("input[type=color]")).not.toBeNull();
  edit("#31abef");
  expect(onChange).toHaveBeenCalledWith(key, "#31ABEF");
  expect(box().querySelector("input[type=text]")?.value).toBe("#31ABEF");
  expect(state(row)).toEqual(own("#31ABEF"));
  choose(row, "Theme");
  expect(onChange).toHaveBeenLastCalledWith(key, null);
  expect(box().querySelector("input[type=text]")).toMatchObject({ value: "", readOnly: true, placeholder: "Theme" });
  expect(state(row)).toEqual(empty);
  expect(box().querySelector("input[type=color]")).toBeNull();
  expect(box().querySelector("[data-look-spot]")?.style.backgroundColor).toBe("#654321");
  onChange.mockClear();
  edit("#123456");
  expect(onChange).not.toHaveBeenCalled();
  choose(row, "Accent");
  expect(onChange).toHaveBeenCalledWith(key, "accent");
  expect(box().querySelector("input[type=text]")).toMatchObject({ value: "", readOnly: true, placeholder: "Accent" });
  expect(box().querySelector("input[type=color]")).toBeNull();
});

it("clearing the corrected code resets the whole custom state shadow", () => {
  const { key, edit, onChange } = buttonColour(true);
  edit("#bbccdd80");
  expect(onChange).toHaveBeenCalledWith(key, { x: 0, y: 1, blur: 2, spread: 0, colour: "#BBCCDD80" });
  edit("");
  expect(onChange).toHaveBeenLastCalledWith(key, null);
});

it("all part colour lists, including the colour inside each custom state shadow", () => {
  const kinds = runInNewContext("(" + kindsSource() + ")");
  const entries = new Set(Object.values(PART_ENTRIES));
  const mapped = new Set<string>(), failures: string[] = [], labelFailures: string[] = [];
  let count = 0, nested = 0, roles = 0;
  for (const entry of entries) for (const role of new Set(declareElements(entry).map(e => e.role))) {
    roles++;
    const rows = rowsFor(entry), model = lookPanelRole(role, rows);
    const document = miniDocument(`<div data-builder-studio><div data-insp-entry="${entry}"><fieldset></fieldset></div></div>`);
    const host = document.querySelector("fieldset")!;
    const colourBox = layout.runInNewContext({ document, window: {}, root: host });
    // Keep the role's presets, but omit unrelated number and text inputs from this sweep.
    for (const tab of model.tabs) tab.keys = tab.keys.filter(k => colourIn(k.control));
    const keys = model.tabs.flatMap(t => t.keys);
    const shadow = { x: 0, y: 1, blur: 2, spread: 0, colour: pink + "80" };
    const values = Object.fromEntries(keys.map(k => [k.key, k.control.kind === "colour" ? pink : shadow]));
    const changes: Record<string, unknown> = {};
    hereTabs(host, { role, model, kinds, view: { values, grey: {}, dots: Object.keys(values) },
      onChange(key, v) { changes[key] = v; } }, lookTabs);
    for (const { key, control } of keys) {
      const row = host.querySelector(`[data-look-key="${key}"]`)!;
      const box = row.querySelector("[data-look-control=colour]")!;
      colourBox(box, {});
      const before = state(row);
      choose(row, "Theme");
      const after = row.querySelector("[data-look-control=colour]");
      if (after) colourBox(after, {});
      const cleared = state(row);
      const code = control.kind === "colour" ? pink : shadow.colour;
      if (before.selected !== own(code).selected || before.own !== 1 || before.code !== code ||
          changes[key] !== null || cleared.own || cleared.code || cleared.dot || cleared.reset) failures.push([entry, role, key].join("/"));
      const selected = after ? cleared.selected : box.querySelectorAll("option").find(o => o.selected)?.textContent;
      if (selected !== "Theme" || (!after && control.kind === "colour")) labelFailures.push([entry, role, key].join("/"));
      count++;
      if (control.kind !== "colour") nested++;
      for (const r of rows) if (r.kind === "look" && r.role === role && r.look.includes(key)) mapped.add(r.control);
    }
  }
  const catalogue = CATALOGUE.filter(e => e.kind === "part").flatMap(e => e.controls.filter(c => c.t === "color"));
  const outside = catalogue.filter(c => !mapped.has(c.id)).map(c => c.id);
  console.log({ parts: entries.size, roles, count, nested, catalogue: catalogue.length, outside: outside.length });
  console.log("Catalogue colours outside the look list\n" + outside.join("\n"));
  expect({ count, nested }).toEqual({ count: 1969, nested: 175 });
  expect(failures.length, failures.slice(0, 8).join(", ")).toBe(0);
  expect(labelFailures.length, "After clear: " + labelFailures.slice(0, 8).join(", ")).toBe(0);
}, 30_000);
