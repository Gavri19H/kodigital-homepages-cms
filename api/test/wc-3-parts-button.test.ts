import { existsSync, readFileSync } from "node:fs";
import { setImmediate } from "node:timers/promises";
import { runInNewContext, Script } from "node:vm";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { dynInspectorGroups } from "../src/admin/leadgen/dynamic/slots";
import { CATALOGUE } from "../src/admin/leadgen/inspector/catalogue.generated";
import { checkConformance, formatProblems } from "../src/admin/leadgen/inspector/conformance";
import { allControlsOf, inspectorClientScript, renderInspectorV2 } from "../src/admin/leadgen/inspector/engine";
import { spec } from "../src/admin/leadgen/inspector/spec/parts-button";
import type { CatalogueControl } from "../src/admin/leadgen/inspector/types";
import { inspectorWidgets } from "../src/admin/leadgen/inspector/widgets";
import { validateSectionContent, type LeadgenComponentNode, type LeadgenSectionContent } from "../src/public/leadgen/components/content-schema";
import { renderContinueButton } from "../src/public/leadgen/components/presets";
import { projectSectionComponents } from "../src/public/leadgen/config-dto";
import { defaultFunnelDesign } from "../src/public/leadgen/designs/default-funnel/tokens";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { L4_EXTRA_ICONS } from "../src/public/leadgen/dynamic/l4/icons";
import { LG_DYN_PACKS } from "../src/public/leadgen/dynamic/packs.generated";
import { ALL_KEYS } from "../src/public/leadgen/dynamic/keys";
import { miniDocument, MiniNode, parseHtml } from "./helpers/mini-dom";

vi.hoisted(() => { vi.stubGlobal("__LG_DYN_LANES_OFF__", false); });

// WC-3: the Button action controls used by the walk (quote 16) and walk-fit (quote 17) funnels.
// Records come from the production snapshot F/prod-snapshot-3; the fixture is a byte copy of their content_json.
type Section = { id: number; public_id: string; section_name: string; content_json: string };
const fixture: { sections: Section[]; screens: { id: string; name: string; popup: boolean }[] } =
  JSON.parse(readFileSync(new URL("./fixtures/wc-3-button-sections.json", import.meta.url), "utf8"));
const snapshot = new URL("./fixtures/prod-config-fixture/leadgen_sections.json", import.meta.url);

const entry = CATALOGUE.find(item => item.id === "part-button")!;
function leaves(controls: readonly CatalogueControl[]): CatalogueControl[] {
  return controls.flatMap(control => control.items ? leaves(control.items) : control.t === "note" ? [] : [control]);
}
const drawn = leaves(entry.controls);
const id = (label: string) => drawn.find(control => control.label === label)!.id;
const rowLabels = [
  "On tap", "Screen", "Link on iPhone", "Link on Android", "Link elsewhere (required)", "Open in", "Pop-up", "Price list",
  "Also close the pop-up", "Then open a pop-up", "Part to scroll to", "Hidden answer to copy", "Value to copy",
  "Label after copying", "Hide the button when there is nothing to copy", "Then go to", "Icon", "Icon position",
];

function dynOf(node: LeadgenComponentNode): Record<string, unknown> {
  return (node.props?.dyn ?? {}) as Record<string, unknown>;
}
function parts(list: readonly LeadgenComponentNode[]): LeadgenComponentNode[] {
  return list.flatMap(node => [node, ...parts(Array.isArray(node.children) ? node.children as LeadgenComponentNode[] : [])]);
}
// The section with this button replaced, at any depth.
function swap(list: readonly LeadgenComponentNode[], qid: string, node: LeadgenComponentNode): LeadgenComponentNode[] {
  return list.map(part => part.question_id === qid ? node
    : Array.isArray(part.children) ? { ...part, children: swap(part.children as LeadgenComponentNode[], qid, node) } : part);
}
const buttons = fixture.sections.flatMap(section => {
  const content: LeadgenSectionContent = JSON.parse(section.content_json);
  return parts(content.components).flatMap(node => node.type === "ContinueButton" && dynOf(node).button_action
    ? [{ section: section.section_name, qid: node.question_id as string, content, original: JSON.stringify(node) }] : []);
});
function button(qid: string) {
  const found = buttons.find(item => item.qid === qid)!;
  return { ...found, node: JSON.parse(found.original) as LeadgenComponentNode };
}
function valid(copy: (typeof buttons)[number], node: LeadgenComponentNode) {
  return validateSectionContent({ ...copy.content, components: swap(copy.content.components, copy.qid, node) }).errors;
}

interface Inspector {
  select(node: LeadgenComponentNode): void;
  collect(node: LeadgenComponentNode): { changed: boolean; record: LeadgenComponentNode };
  changes(): { path: string }[];
}

let script: Script;
const dispatch = Object.getOwnPropertyDescriptor(MiniNode.prototype, "dispatchEvent");
beforeAll(() => {
  ensureDynamicRegistered();
  const group = dynInspectorGroups().find(item => item.key === "button_action")!;
  script = new Script([`(function () { ${group.script} }());`, inspectorClientScript(), "window.__LG_INSPECTOR__"].join("\n"));
  // populate() repaints the copy field's variable chips with a non-bubbling input event.
  Object.defineProperty(MiniNode.prototype, "dispatchEvent", { configurable: true, value: () => true });
});
afterAll(() => {
  vi.unstubAllGlobals();
  if (dispatch) Object.defineProperty(MiniNode.prototype, "dispatchEvent", dispatch);
  else Reflect.deleteProperty(MiniNode.prototype, "dispatchEvent");
});

async function open(copy: (typeof buttons)[number], node: LeadgenComponentNode) {
  const html = renderInspectorV2({ sectionPublicId: null, quoteId: null, live: false }, { entries: [entry.id] });
  const document = miniDocument("<html><body>" + html + "</body></html>");
  const groups: Record<string, unknown> = {};
  const components = swap(copy.content.components, copy.qid, node);
  const state = { content: { components }, continue_mode: "button" };
  function walkTree(list: LeadgenComponentNode[], depth: number, visit: (part: LeadgenComponentNode) => void) {
    for (const part of list) {
      visit(part);
      if (Array.isArray(part.children)) walkTree(part.children as LeadgenComponentNode[], depth + 1, visit);
    }
  }
  const fetch = vi.fn(async (url: string) => Response.json(url.includes("checkout-sources")
    ? { offers: [{ price_lists: [{ key: "exit_discount", name: "Exit offer prices" }, { key: "full_price", name: "Full price" }] }] }
    : { screens: fixture.screens, secrets: [] }));
  const context = {
    document, selectedNode: () => node, state, walkTree, fetch, URL, URLSearchParams, Event, console,
    window: { addEventListener() {}, __LG_STUDIO_DYN__: { _groups: groups, group(key: string, editor: unknown) { groups[key] = editor; } }, location: { search: "?quote_id=16" } },
  };
  const inspector: Inspector = script.runInNewContext(context);
  Object.assign(inspector, { studio: { state: () => state, selected: () => node, on() {} } });
  inspector.select(node);
  await setImmediate();
  await setImmediate();
  const panel = document.querySelector(`[data-insp-entry="${entry.id}"]`)!;
  const row = (label: string) => panel.querySelector(`[data-insp-control="${id(label)}"]`)!;
  return { inspector, row, fetch };
}
function input(row: MiniNode): MiniNode {
  return row.querySelectorAll("select, input").find(el => !el.hasAttribute("data-insp-input"))!;
}
function set(el: MiniNode, value: string, type = "change") {
  el.value = value;
  el.fire(type);
}
const action = (node: LeadgenComponentNode) => dynOf(node).button_action as Record<string, unknown>;

it("binds all 18 Button action and icon controls through the Studio's Button action editor", () => {
  const ids = rowLabels.map(id);
  expect(new Set(ids).size).toBe(18);
  const binding = spec.bindings[id("On tap")];
  expect(binding).toEqual({
    kind: "widget", owner: "part", widget: "dyn-group", config: { groupKey: "button_action" },
    covers: ids, owns: ["props.dyn.button_action", "props.dyn.copy_secret"],
  });
  for (const control of ids) {
    expect(spec.pending, control).not.toContain(control);
    expect(spec.pendingReasons?.[control], control).toBeUndefined();
  }
  const claims = Object.entries(spec.bindings).flatMap(([bound, item]) => item.kind === "widget" ? [bound, ...item.covers] : [bound]);
  expect([...new Set([...claims, ...spec.pending])].sort()).toEqual([...allControlsOf(spec.entries)].sort());
});

it("passes the engine conformance checks on the walk and walk-fit Button records", () => {
  const problems = checkConformance({ catalogue: [entry], specs: [spec], keys: ALL_KEYS, widgets: inspectorWidgets(), liveSections: fixture.sections });
  expect(problems, formatProblems(problems)).toEqual([]);
});

it("uses the production snapshot's own Button records", () => {
  expect(buttons.map(item => item.qid)).toHaveLength(25);
  if (!existsSync(snapshot)) return;
  const live: { id: number; content_json: string }[] = JSON.parse(readFileSync(snapshot, "utf8"));
  for (const section of fixture.sections) expect(live.find(row => Number(row.id) === section.id)?.content_json).toBe(section.content_json);
});

it.each(buttons.map(item => [item.section, item.qid] as const))("%s %s: open and save writes nothing, a no-op action change keeps the bytes", async (_section, qid) => {
  const copy = button(qid);
  const { inspector, row } = await open(copy, copy.node);
  expect(inspector.collect(copy.node)).toEqual({ changed: false, record: copy.node });
  const tap = input(row("On tap"));
  expect(tap.value).toBe(action(copy.node).do);
  tap.fire("change");
  await setImmediate();
  const saved = inspector.collect(copy.node);
  expect(JSON.stringify(saved.record)).toBe(copy.original);
  expect(valid(copy, saved.record)).toEqual([]);
});

it("draws every row with its label, the catalogue's wording of the actions and only the chosen action's settings", async () => {
  const copy = button("q_mxdyayfx_joze");
  const { row } = await open(copy, copy.node);
  for (const label of rowLabels) {
    const field = row(label);
    expect(field.getAttribute("data-insp-covered-by") ?? id("On tap"), label).toBe(id("On tap"));
    // The approved Button names this row "Action"; the catalogue's word for it is "On tap".
    expect(field.textContent.replace(/\s+/g, " "), label).toContain(({
      "On tap": "Action", "Then open a pop-up": "Next pop-up",
      "Hidden answer to copy": "Copy answer", "Part to scroll to": "Scroll target",
    } as Record<string, string>)[label] ?? label);
    expect(field.querySelectorAll("[data-insp-input]"), label).toEqual([]);
    expect(field.querySelectorAll("label.form-label").map(el => el.textContent), label).toEqual([]);
  }
  expect(input(row("On tap")).querySelectorAll("option").map(option => option.textContent)).toEqual([
    "Go to the next screen", "Skip a screen", "Go to a chosen screen", "Open a link", "Copy a value", "Open a pop-up",
    "Close the pop-up", "Apply a price list", "Scroll to a part",
  ]);
  const shown = rowLabels.filter(label => !row(label).hidden);
  expect(shown).toEqual(["On tap", "Link on iPhone", "Link on Android", "Link elsewhere (required)", "Open in", "Icon", "Icon position"]);
  expect(input(row("Link on iPhone")).getAttribute("placeholder")).toBe("https://…");
  expect(row("Icon").querySelectorAll("[data-insp-option]").map(chip => [chip.getAttribute("data-insp-option"), chip.getAttribute("aria-pressed")]))
    .toEqual([["None", "false"], ["Arrow →", "false"], ["Lock", "false"], ["Check", "false"], ["App Store", "false"], ["Google Play", "true"], ["More icons…", "false"]]);
  expect(row("Icon position").querySelector('[aria-pressed="true"]')?.getAttribute("data-insp-option")).toBe("Before the label");
  expect(row("Open in").querySelector('[aria-pressed="true"]')?.getAttribute("data-insp-option")).toBe("Same tab");
});

it.each([
  ["Walk 43 Open in", "q_mxdyawrw_jxsm", async (row: (label: string) => MiniNode) => row("Open in").querySelector('[data-insp-option="New tab"]')!.click(), { new_tab: true }],
  ["Walk 43 Link on iPhone", "q_mxdyawrw_jxsm", async (row: (label: string) => MiniNode) => set(input(row("Link on iPhone")), "https://apps.apple.com/app/move-club", "input"),
    { links: { ios: "https://apps.apple.com/app/move-club", android: "https://download.move-club.co/", other: "https://download.move-club.co/" } }],
  ["Walk 43 Link on Android", "q_mxdyawrw_jxsm", async (row: (label: string) => MiniNode) => set(input(row("Link on Android")), "/android", "input"),
    { links: { ios: "https://download.move-club.co/", android: "/android", other: "https://download.move-club.co/" } }],
  ["Walk 43 Link elsewhere", "q_mxdyawrw_jxsm", async (row: (label: string) => MiniNode) => set(input(row("Link elsewhere (required)")), "/get-app", "input"),
    { links: { ios: "https://download.move-club.co/", android: "https://download.move-club.co/", other: "/get-app" } }],
  ["Walk 43 Icon", "q_mxdyayfx_joze", async (row: (label: string) => MiniNode) => row("Icon").querySelector('[data-insp-option="App Store"]')!.click(),
    { icon: { name: "apple", place: "left" } }],
  ["Walk 43 Icon position", "q_mxdyayfx_joze", async (row: (label: string) => MiniNode) => row("Icon position").querySelector('[data-insp-option="After the label"]')!.click(),
    { icon: { name: "google-play", place: "right" } }],
  ["Walk 43 Value to copy", "q_mxdyb3hf_i8wy", async (row: (label: string) => MiniNode) => set(input(row("Value to copy")), "Email: {{v:s1}}", "input"),
    { copy: { text: "Email: {{v:s1}}", spans: { s1: { var: "ready:account_email" } } } }],
  ["Walk 43 Label after copying", "q_mxdyb3hf_i8wy", async (row: (label: string) => MiniNode) => set(input(row("Label after copying")), "Copied!", "input"), { copied_label: "Copied!" }],
  ["Walk 43 Hide when empty", "q_mxeg6ke0_77er", async (row: (label: string) => MiniNode) => { const box = input(row("Hide the button when there is nothing to copy")); box.checked = false; box.fire("change"); },
    { hide_when_empty: false }],
  ["Walk 38 Screen", "q_mxdxcanu_c5iq", async (row: (label: string) => MiniNode) => set(input(row("Screen")), fixture.screens.find(screen => screen.name === "Walk 40 create_account")?.id ?? ""),
    { screen: fixture.screens.find(screen => screen.name === "Walk 40 create_account")?.id }],
  ["WF 13 Pop-up", "q_mxer5f67_aizi", async (row: (label: string) => MiniNode) => set(input(row("Pop-up")), "lgs_01M9AXWGR3GEG0SGXSNT83X0CP"), { popup: "lgs_01M9AXWGR3GEG0SGXSNT83X0CP" }],
  ["Walk P1 Price list", "q_mxdxw2k3_gbvc", async (row: (label: string) => MiniNode) => set(input(row("Price list")), "full_price"), { list: "full_price" }],
  ["Walk P2 Also close", "q_mxdykr1h_cz1u", async (row: (label: string) => MiniNode) => { const box = input(row("Also close the pop-up")); box.checked = false; box.fire("change"); },
    { close_popup: false }],
  ["Walk P2 Then go to", "q_mxdykr1h_cz1u", async (row: (label: string) => MiniNode) => set(input(row("Then go to")), fixture.screens.find(screen => screen.name === "Walk 39 payment")!.id),
    { then_screen: fixture.screens.find(screen => screen.name === "Walk 39 payment")!.id }],
  ["WF P3 Then open a pop-up", "q_mxeqq8ex_gich", async (row: (label: string) => MiniNode) => set(input(row("Then open a pop-up")), "lgs_01M9AXWGR3GEG0SGXSNT83X0CP"),
    { then_popup: "lgs_01M9AXWGR3GEG0SGXSNT83X0CP" }],
] as const)("%s: editing one control writes only that setting", async (_name, qid, act, patch) => {
  const copy = button(qid);
  const { inspector, row } = await open(copy, copy.node);
  await act(row);
  await setImmediate();
  const saved = inspector.collect(copy.node);
  expect(saved.changed).toBe(true);
  const dyn = { ...dynOf(copy.node), button_action: { ...action(copy.node), ...patch } };
  expect(saved.record).toEqual({ ...copy.node, props: { ...copy.node.props, dyn } });
  expect(inspector.changes().map(change => change.path)).toEqual(["props.dyn.button_action"]);
  expect(valid(copy, saved.record)).toEqual([]);
});

it("WF 13 Part to scroll to lists the screen's parts and saves only the picked part", async () => {
  const copy = button("q_mxeqvfyu_38i1");
  const { inspector, row } = await open(copy, copy.node);
  const pick = input(row("Part to scroll to"));
  expect(pick.value).toBe("q_mxeqm86s_8hy0");
  const other = pick.querySelectorAll("option").map(option => option.value).find(value => value && value !== "q_mxeqm86s_8hy0")!;
  set(pick, other);
  const saved = inspector.collect(copy.node);
  expect(saved.record).toEqual({ ...copy.node, props: { ...copy.node.props, dyn: { button_action: { do: "scroll", part: other } } } });
  expect(valid(copy, saved.record)).toEqual([]);
});

it("changing On tap clears the previous action's fields and keeps the icon", async () => {
  const offer = button("q_mxdxw2k3_gbvc");
  const first = await open(offer, offer.node);
  set(input(first.row("On tap")), "popup_close");
  expect(first.row("Price list").hidden).toBe(true);
  expect(first.row("Then go to").hidden).toBe(false);
  expect(first.inspector.collect(offer.node).record.props?.dyn).toEqual({ button_action: { do: "popup_close" } });

  const app = button("q_mxdyayfx_joze");
  const second = await open(app, app.node);
  set(input(second.row("On tap")), "popup_close");
  const saved = second.inspector.collect(app.node);
  expect(saved.record.props?.dyn).toEqual({ button_action: { do: "popup_close", icon: { name: "google-play", place: "left" } } });
  expect(valid(app, saved.record)).toEqual([]);
});

it("Then go to stays hidden while a follow-up pop-up is chosen and while a link opens in the same tab", async () => {
  const reward = button("q_mxeqq8ex_gich");
  const { row } = await open(reward, reward.node);
  expect(row("Then open a pop-up").hidden).toBe(false);
  expect(row("Then go to").hidden).toBe(true);
  set(input(row("Then open a pop-up")), "");
  expect(row("Then go to").hidden).toBe(false);
  expect(input(row("Then go to")).querySelector("option")?.textContent).toBe("Stay here");

  const app = button("q_mxdyawrw_jxsm");
  const link = await open(app, app.node);
  expect(link.row("Then go to").hidden).toBe(true);
  link.row("Open in").querySelector('[data-insp-option="New tab"]')!.click();
  expect(link.row("Then go to").hidden).toBe(false);
  expect(link.row("Open in").querySelector('[aria-pressed="true"]')?.getAttribute("data-insp-option")).toBe("New tab");
});

it("Walk 43 hidden answer keeps copy_secret, hides Value to copy and saves untouched settings byte for byte", async () => {
  const copy = button("q_mxeg6ke0_77er");
  const { inspector, row } = await open(copy, copy.node);
  expect(input(row("Hidden answer to copy")).value).toBe("answer:password");
  expect(row("Value to copy").hidden).toBe(true);
  set(input(row("Label after copying")), "Copied");
  const saved = inspector.collect(copy.node);
  expect(JSON.stringify(saved.record)).toBe(copy.original);
});

it("More icons… opens the full icon list and a rarer icon saves with its position", async () => {
  const copy = button("q_mxdyayfx_joze");
  const { inspector, row } = await open(copy, copy.node);
  const list = row("Icon").querySelector("select")!;
  expect(list.hidden).toBe(true);
  row("Icon").querySelector('[data-insp-option="More icons…"]')!.click();
  expect(list.hidden).toBe(false);
  set(list, "star");
  expect(row("Icon").querySelector('[aria-pressed="true"]')?.getAttribute("data-insp-option")).toBe("More icons…");
  const saved = inspector.collect(copy.node);
  expect(action(saved.record).icon).toEqual({ name: "star", place: "left" });
  expect(valid(copy, saved.record)).toEqual([]);
});

it("Arrow → saves the arrow icon and the visitor's Button pack draws it beside the label", async () => {
  const copy = button("q_mxdyawrw_jxsm");
  const { inspector, row } = await open(copy, copy.node);
  const arrow = row("Icon").querySelector('[data-insp-option="Arrow →"]')!;
  expect(arrow.disabled).toBe(false);
  arrow.click();
  expect(row("Icon position").hidden).toBe(false);
  const saved = inspector.collect(copy.node);
  const dyn = { button_action: { ...action(copy.node), icon: { name: "arrow-right", place: "left" } } };
  expect(saved.record).toEqual({ ...copy.node, props: { ...copy.node.props, dyn } });
  expect(valid(copy, saved.record)).toEqual([]);

  // The worker projects the glyph; the generated L4 pack inserts it into the rendered Button.
  const published = projectSectionComponents([saved.record])[0]!;
  expect(published.dyn?.button_action).toMatchObject({ icon_svg: L4_EXTRA_ICONS["arrow-right"], icon_place: "left" });
  const document = miniDocument(`<main><section>${renderContinueButton(saved.record, defaultFunnelDesign)}</section></main>`);
  const rendered = document.querySelector("button")!;
  const label = rendered.querySelector(".lg-btn-label") ?? rendered;
  const insert = vi.fn();
  Object.assign(label, { insertAdjacentHTML: insert });
  const register = vi.fn<(lane: string, hooks: { boot(engine: unknown): void; decorateComponent(comp: unknown, el: MiniNode): void }) => void>();
  runInNewContext(LG_DYN_PACKS.l4!.js, { window: { __LG_DYN__: { register, emit: vi.fn(), actions: {} } }, document, Event });
  const hooks = register.mock.calls[0]![1];
  hooks.boot({ config: { sections: [{ section_public_id: "walk-43" }] }, answers: () => ({}), current: () => 0,
    sectionEl: () => document.querySelector("section"), goTo: vi.fn(), next: vi.fn() });
  hooks.decorateComponent(published, rendered);
  expect(insert.mock.calls[0]).toEqual([label === rendered ? "afterbegin" : "beforebegin",
    `<span class="lg-l4-icon" aria-hidden="true">${L4_EXTRA_ICONS["arrow-right"]}</span>`]);
  const svg = parseHtml(L4_EXTRA_ICONS["arrow-right"]!).querySelector("svg")!;
  expect([svg.getAttribute("width"), svg.getAttribute("viewBox"), svg.getAttribute("fill")]).toEqual(["20", "0 0 24 24", "currentColor"]);
});
