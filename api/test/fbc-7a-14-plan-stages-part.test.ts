import { createContext, runInContext } from "node:vm";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { dynLibraryTiles } from "../src/admin/leadgen/dynamic/slots";
import { validateSectionContent } from "../src/public/leadgen/components/content-schema";
import { renderSectionComponents } from "../src/public/leadgen/components/presets";
import { parseSectionComponents, projectSectionComponents, type LeadgenPublicConfig } from "../src/public/leadgen/config-dto";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { LG_DYN_ENGINE_JS } from "../src/public/leadgen/dynamic/client/dyn-engine.generated";
import { LG_DYN_PACKS } from "../src/public/leadgen/dynamic/packs.generated";
import { __resetDynamicRegistryForTests, dynComponents, packsFor, usesDynamic } from "../src/public/leadgen/dynamic/registry";
import { miniDocument, MiniNode, parseHtml } from "./helpers/mini-dom";

beforeAll(() => {
  vi.stubGlobal("__LG_DYN_LANES_OFF__", false);
  ensureDynamicRegistered();
});
afterAll(() => {
  __resetDynamicRegistryForTests();
  vi.unstubAllGlobals();
});
const stages = [
  { tab: "Begin & learn", picture: "2026/12/one.webp", title: "Start <here>", text: "Read A & B." },
  { tab: "Practice", title: "Try it", text: "Repeat the step." },
  { tab: "Review", picture: "2026/12/three.webp", title: "Look back", text: "Review the result." },
  { tab: "Finish", title: "All done", text: "" },
];
const plan = (props: unknown = { stages }) => ({ type: "PlanStages", question_id: "plan", props });
const errors = (props: unknown) => validateSectionContent({ components: [plan(props)] }).errors;
const saved = (components: unknown[]) => parseSectionComponents(JSON.stringify({ components }));
const markup = (nodes: unknown[]) => renderSectionComponents(saved(nodes), getFunnelDesign());
const publish = (nodes: unknown[]) => projectSectionComponents(saved(nodes));
const rule = { when: "__device", op: "eq", value: "phone" };

it("adds two saveable, picture-free stages from the searchable part library tile", () => {
  const tile = dynLibraryTiles().find(tile => tile.defaultType === "PlanStages");
  expect(tile).toMatchObject({ lane: "plan-stages", label: "Plan stages", dataName: "tabs stages journey transformation next step through" });
  expect(tile!.defaultProps).toEqual({ stages: ["Stage 1", "Stage 2"].map(tab => ({
    tab, title: expect.stringMatching(/\S/), text: expect.stringMatching(/\S/),
  })) });
  expect(errors(tile!.defaultProps)).toEqual([]);
});

it("saves every supported table size and publishes only the authored rows, picked variables and part rule", () => {
  const dyn = { vars: { spans: { goal: { var: "answer:goal" } } } };
  const atLimit = { tab: "🌱".repeat(40), title: "T".repeat(120), text: "x".repeat(600) };
  for (let count = 2; count <= 8; count++) {
    const rows = Array.from({ length: count }, (_, i) => i % 2 ? atLimit : stages[3]!);
    const node = { ...plan({ stages: rows, dyn }), conditional: rule };
    expect(validateSectionContent({ components: [node] }).errors).toEqual([]);
    expect(publish([node])).toEqual([{ type: "PlanStages", question_id: "plan", dyn_id: "plan", props: { stages: rows }, conditional: rule, dyn }]);
  }
  const plain = { type: "TextBlock", question_id: "intro", props: { text: "Intro" } };
  const config = (...pages: unknown[][]) => ({ sections: pages.map(nodes => ({ components: publish(nodes) })) }) as LeadgenPublicConfig;
  expect(usesDynamic(config([plain]))).toBe(false);
  expect(packsFor(config([plain])).first).not.toContain("plan-stages");
  expect(usesDynamic(config([plain], [plan()]))).toBe(true);
  expect(dynComponents().find(part => part.type === "PlanStages")?.packs).toEqual(["l1", "plan-stages"]);
  expect(packsFor(config([plain], [plan()])).later).toContain("plan-stages");
});

type InvalidTable = [name: string, props: unknown, field: string];
function invalidRow(name: string, row: unknown, field = ""): InvalidTable {
  return [name, { stages: [stages[1], row] }, "stages[1]" + field];
}
it.each<InvalidTable>([
  ["missing table", {}, "stages"],
  ["one stage", { stages: stages.slice(0, 1) }, "stages"],
  ["nine stages", { stages: Array(9).fill(stages[0]) }, "stages"],
  ["unknown setting", { stages, extra: true }, "extra"],
  invalidRow("missing row", null),
  invalidRow("missing tab", { title: "Title", text: "" }, ".tab"),
  invalidRow("missing title", { tab: "Tab", text: "" }, ".title"),
  invalidRow("blank tab", { ...stages[0], tab: "  " }, ".tab"),
  invalidRow("non-string text", { ...stages[0], text: null }, ".text"),
  invalidRow("long tab", { ...stages[0], tab: "a".repeat(41) }, ".tab"),
  invalidRow("long title", { ...stages[0], title: "a".repeat(121) }, ".title"),
  invalidRow("long text", { ...stages[0], text: "a".repeat(601) }, ".text"),
  invalidRow("unknown row field", { ...stages[0], colour: "green" }, ".colour"),
  ...["https://example.test/p.jpg", "../p.jpg", "__pending__", "/p.jpg", "p.jpg?q", "p".repeat(301)].map(picture =>
    invalidRow("invalid picture " + picture.slice(0, 30), { ...stages[0], picture }, ".picture")),
])("rejects %s at the authored field", (_name, props, path) => {
  expect(errors(props)).toEqual([expect.objectContaining({ path: "components[0].props." + path, message: expect.stringMatching(/\S+ \S+/) })]);
});

it("server-renders the tab row and a single panel showing the first picture and escaped copy", () => {
  const html = markup([plan()]);
  const host = parseHtml(html).querySelector('[data-lg-dyn="PlanStages"]')!;
  const tabs = host.querySelectorAll('[role="tablist"] [role="tab"]');
  expect(tabs.map(tab => tab.textContent)).toEqual(stages.map(stage => stage.tab));
  expect(tabs.map(tab => tab.getAttribute("aria-selected"))).toEqual(["true", "false", "false", "false"]);
  const panels = host.querySelectorAll('[role="tabpanel"]');
  expect(panels).toHaveLength(1);
  expect(panels[0]!.querySelector("img")!.getAttribute("src")).toBe("/media/2026/12/one.webp");
  expect(panels[0]!.querySelector("h3")!.textContent).toBe(stages[0]!.title);
  expect(panels[0]!.querySelector("p")!.textContent).toBe(stages[0]!.text);
  expect(html).toContain("Start &lt;here&gt;");
  expect(html).toContain("Read A &amp; B.");
});

function visitor(pages: unknown[][], answers: Record<string, string> = {}) {
  const sections = pages.map((nodes, i) => ({ section_index: i, components: publish(nodes) }));
  const document = miniDocument(`<html><body>${pages.map(nodes => "<section>" + markup(nodes) + "</section>").join("")}</body></html>`);
  for (const el of document.root.all()) Object.assign(el, { dataset: { lgDyn: el.getAttribute("data-lg-dyn") } });
  const warn = vi.fn();
  const window = Object.assign(new EventTarget(), { getComputedStyle: () => ({ direction: "ltr" }) });
  const context = createContext({ window, document, CustomEvent, CSS: { escape: String },
    Node: { TEXT_NODE: 3 }, Element: MiniNode, HTMLElement: MiniNode, console: { warn } });
  const runtime = runInContext(LG_DYN_ENGINE_JS + "\nwindow.__LG_DYN__", context);
  for (const name of ["l1", "plan-stages"]) {
    expect(LG_DYN_PACKS[name], name).toBeDefined();
    runInContext(LG_DYN_PACKS[name]!.js, context);
  }
  const hosts = document.querySelectorAll("section");
  runtime.c("boot", { config: { sections }, answers: () => answers, current: () => 0, sectionEl: (i: number) => hosts[i] });
  expect(warn.mock.calls).toEqual([]);
  return { document, runtime, sections, hosts, warn };
}

it("holds Continue for each earlier stage, scrolls the tabs locally and releases on the last", () => {
  const { document, runtime } = visitor([[{ ...plan(), conditional: rule }]]);
  const row = document.querySelector('[role="tablist"]')!;
  const panel = document.querySelector('[role="tabpanel"]')!;
  const tabs = row.querySelectorAll('[role="tab"]');
  expect(row.closest("[data-lg-node]")!.getAttribute("data-lg-node")).toBe("plan");
  // mini-dom has no layout engine. Exercise a 390px scrollport and check the real CSS that confines it.
  const css = document.querySelector("style")!.textContent;
  expect(row.classList.contains("lg-plan-tabs")).toBe(true);
  expect(css).toMatch(/\[data-lg-dyn="PlanStages"\]\s*\{[^}]*min-width:\s*0[^}]*max-width:\s*100%/);
  const rowCss = css.match(/\.lg-plan-tabs\s*\{([^}]+)\}/)![1]!;
  for (const rule of ["display:flex", "flex-wrap:nowrap", "overflow-x:auto", "max-width:100%"]) expect(rowCss).toContain(rule);
  expect(css).toMatch(/\.lg-plan-tabs \[role="tab"\]\s*\{[^}]*max-width:100%[^}]*white-space:nowrap/);
  expect(css).toMatch(/\.lg-plan-panel img\s*\{[^}]*max-width:100%/);
  expect(css).toMatch(/\.lg-plan-panel\s*\{[^}]*overflow-wrap:anywhere/);
  const width = 390, tabWidth = 160;
  const port = Object.assign(row, { clientWidth: width, scrollWidth: tabs.length * tabWidth, scrollLeft: 0 });
  const rect = (left: number, width: number) => ({ left, right: left + width, width, top: 0, bottom: 36, height: 36 });
  row.getBoundingClientRect = () => rect(0, port.clientWidth);
  tabs.forEach((tab, i) => { tab.getBoundingClientRect = () => rect(i * tabWidth - port.scrollLeft, tabWidth); });
  for (let i = 1; i < stages.length; i++) {
    expect(runtime.c("beforeNext", 0)).toBe(false);
    expect(tabs[i]!.getAttribute("aria-selected")).toBe("true");
    expect(panel.querySelector("h3")!.textContent).toBe(stages[i]!.title);
    expect(panel.querySelector("img")?.getAttribute("src")).toBe(stages[i]!.picture && "/media/" + stages[i]!.picture);
    expect(tabs[i]!.getBoundingClientRect().right).toBeLessThanOrEqual(port.clientWidth);
  }
  expect(port.scrollLeft).toBe(port.scrollWidth - width);
  expect(runtime.c("beforeNext", 0)).not.toBe(false);
  tabs[0]!.click();
  expect(panel.querySelector("h3")!.textContent).toBe(stages[0]!.title);
  expect(port.scrollLeft).toBe(0);
  tabs[2]!.click();
  expect(panel.querySelector("p")!.textContent).toBe(stages[2]!.text);
  expect(tabs[2]!.fire("keydown", { key: "ArrowRight" }).defaultPrevented).toBe(true);
  expect(tabs[3]!.focused).toBe(true);
  expect(tabs[3]!.getAttribute("aria-controls")).toBe(panel.id);
  expect(panel.getAttribute("aria-labelledby")).toBe(tabs[3]!.id);
});

it("advances visible parts on a shared screen and ignores hidden, inert and departed parts", () => {
  const { runtime, document, hosts, sections } = visitor([[], [plan()]]);
  const host = document.querySelector('[data-lg-dyn="PlanStages"]')!;
  for (const attr of ["hidden", "inert"]) {
    host.setAttribute(attr, "");
    expect(runtime.c("beforeNext", 0)).not.toBe(false);
    host.removeAttribute(attr);
  }
  expect(runtime.c("beforeNext", 0)).toBe(false);
  runtime.c("screenLeave", 1, sections[1]);
  expect(runtime.c("beforeNext", 0)).not.toBe(false);
  runtime.c("screenEnter", 1, sections[1], hosts[1]);
  expect(host.querySelector('[aria-selected="true"]')!.textContent).toBe(stages[0]!.tab);
});

it("lets L1 fill picked values in the title and text after a tab change and a later answer", () => {
  const question = { type: "TextInput", question_id: "name", question_key: "name", internal_field: "name", props: {} };
  const picked = { vars: { spans: { s1: { var: "answer:name" } } } };
  const rows = [stages[0], { tab: "Next", title: "Hello {{v:s1}}", text: "For {{v:s1}}." }];
  const answers = { name: "Maya" };
  const { document, runtime, warn } = visitor([[question, plan({ stages: rows, dyn: picked })]], answers);
  document.querySelectorAll('[role="tab"]')[1]!.click();
  const panel = document.querySelector('[role="tabpanel"]')!;
  expect(panel.querySelector("h3")!.textContent).toBe("Hello Maya");
  expect(panel.querySelector("p")!.textContent).toBe("For Maya.");
  answers.name = "Sam";
  runtime.c("answer", "name", "Sam");
  expect(panel.querySelector("p")!.textContent).toBe("For Sam.");
  expect(warn.mock.calls).toEqual([]);
});
