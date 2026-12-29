import { buildSync } from "esbuild";
import { existsSync, readFileSync } from "node:fs";
import { createContext, runInContext, Script } from "node:vm";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { dynLibraryTiles } from "../src/admin/leadgen/dynamic/slots";
import { inspectorClientScript, renderInspectorV2 } from "../src/admin/leadgen/inspector/engine";
import { part } from "../src/admin/leadgen/inspector/spec/motion/part-plan-stages";
import { PENDING_CONTROLS } from "../src/admin/leadgen/inspector/spec/pending";
import { validateSectionContent } from "../src/public/leadgen/components/content-schema";
import { renderSectionComponents } from "../src/public/leadgen/components/presets";
import { projectSectionComponents, parseSectionComponents, type LeadgenPublicConfig } from "../src/public/leadgen/config-dto";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import { withPlainMediaUrls } from "../src/public/templates/responsive-img";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { LG_DYN_ENGINE_JS } from "../src/public/leadgen/dynamic/client/dyn-engine.generated";
import { __resetDynamicRegistryForTests, packsFor } from "../src/public/leadgen/dynamic/registry";
import { miniDocument, miniWindow, MiniNode } from "./helpers/mini-dom";

vi.hoisted(() => { vi.stubGlobal("__LG_DYN_LANES_OFF__", false); });
afterAll(() => { __resetDynamicRegistryForTests(); vi.unstubAllGlobals(); });

type Fields = Record<string, unknown>;
type Stored = { type: string; question_id: string; props?: Fields; children?: Stored[] };
type Stage = { tab: string; picture?: string; title: string; text: string };
const entry = "part-plan-stages";
const snapshot = new URL("./fixtures/prod-config-fixture/leadgen_sections.json", import.meta.url);
// The first two stages from Walk 27, for checkouts without the snapshot export.
const exported = [
  { tab: "Stage 1", title: "Start your plan", picture: "2026/12/07/a1c35b89-96a2-4234-ac2a-dd18e6ddc995.webp",
    text: "Don't say tomorrow or next week again. Start today. We'll give you a challenging but achievable step goal to reach." },
  { tab: "Stage 2", title: "3-day streak", picture: "2026/12/07/e691b461-ab7c-4628-b5c0-16caf3059c87.webp",
    text: "Don't look too far ahead — just turn one win into momentum. Three days in a row is all it takes to feel the shift." },
];
function walk27(): { components: Stored[]; stages: Stage[]; last: string } {
  if (!existsSync(snapshot)) return { components: [], stages: exported, last: "Get Started" };
  const row = (JSON.parse(readFileSync(snapshot, "utf8")) as { id: number; content_json: string }[]).find(r => r.id === 92)!;
  const { components } = JSON.parse(row.content_json) as { components: Stored[] };
  const deck = components.find(n => n.question_id === "q_mxdxj0y8_5mfn")!;
  const display = (deck.props!.dyn as { show_as: { labels: string[]; last_label: string } }).show_as;
  const stages = deck.children!.map((card, i) => {
    const image = card.children!.find(n => n.type === "ImageBlock")!.props!;
    const title = card.children!.find(n => n.props?.role === "heading")!.props!;
    const body = card.children!.find(n => n.props?.role === "body")!.props!;
    return { tab: display.labels[i]!, picture: String(image.logoMediaId), title: String(title.text), text: String(body.text) };
  });
  return { stages, components, last: display.last_label };
}
const walk = walk27();
const plan = (dyn?: Fields): Stored => ({ type: "PlanStages", question_id: "tour", props: {
  stages: structuredClone(walk.stages), ...(dyn && { dyn }),
} });
const settings = {
  show_as: { mode: "slides", transition: "up", transition_s: 0.7, autoplay_s: 3, peek: true,
    continue_through: false, last_label: walk.last },
  plan_stage: { picture_shape: "square", card: "outline", tap_tabs: false },
};
const errors = (node: Stored) => validateSectionContent({ components: [...walk.components, node] }).errors;
const parsed = (node: Stored) => parseSectionComponents(JSON.stringify({ components: [node] }));
const project = (node: Stored) => projectSectionComponents(parsed(node));
const markup = (node: Stored) => renderSectionComponents(parsed(node), getFunnelDesign());
const idFor = (suffix: string) => entry + "/" + suffix;
interface Inspector { select(n: Stored): void; collect(n: Stored): { changed: boolean; record: Stored }; changes(): { path: string }[] }
let script: Script, html: string;
beforeAll(() => {
  ensureDynamicRegistered();
  html = renderInspectorV2({ live: true, quoteId: null, sectionPublicId: null }, { entries: [entry] });
  script = new Script(inspectorClientScript());
});
function editView(node: Stored) {
  const document = miniDocument("<main>" + html + "</main>");
  const window: ReturnType<typeof miniWindow> & { __LG_INSPECTOR__?: Inspector } = miniWindow();
  script.runInNewContext({ document, window, Event });
  const api = window.__LG_INSPECTOR__!;
  Object.assign(api, { studio: { selected: () => node, state: () => ({ content: { components: [...walk.components, node] } }), on() {} } });
  api.select(node);
  return { api, field: (suffix: string) => document.querySelector('[data-insp-control="' + idFor(suffix) + '"]')! };
}
type Case = [suffix: string, group: "show_as" | "plan_stage", field: string, shown: string | boolean, pick: string | boolean, stored: unknown, invalid: unknown];
const cases: Case[] = [
  ["style/picture-shape", "plan_stage", "picture_shape", "Square", "None", "none", "round"],
  ["style/card", "plan_stage", "card", "Outline", "Plain", "plain", "violet"],
  ["animation/stage-change", "show_as", "transition", "Leave upward", "Fade", "fade", "wobble"],
  ["animation/stage-change-takes", "show_as", "transition_s", "0.7", "0.5", 0.5, -2],
  ["animation/auto-play", "show_as", "autoplay_s", "3", "2", 2, -4],
  ["animation/next-stage-peeks-in", "show_as", "peek", true, false, false, "maybe"],
  ["action/continue-goes-through-the-stages-first", "show_as", "continue_through", false, true, true, "maybe"],
  ["action/button-on-the-last-stage", "show_as", "last_label", walk.last, "Show my results", "Show my results", "x".repeat(81)],
  ["action/tapping-a-tab-jumps-to-that-stage", "plan_stage", "tap_tabs", false, true, true, "yes"],
];
it.each(cases)("shows the saved %s, changes its leaf and reloads it", (suffix, group, leaf, shown, pick, stored, bad) => {
  expect(part.bindings[idFor(suffix)]).toBeDefined();
  expect(PENDING_CONTROLS[idFor(suffix)]).toBeUndefined();
  const node = plan(structuredClone(settings));
  const ui = editView(node), field = ui.field(suffix);
  expect(ui.api.changes()).toEqual([]);
  expect(JSON.stringify(ui.api.collect(node).record)).toBe(JSON.stringify(node));
  function read(field: MiniNode) {
    const picked = field.querySelector('[data-insp-option][aria-pressed="true"]');
    if (picked) return picked.getAttribute("data-insp-option");
    const input = field.querySelector("[data-insp-input]")!;
    return typeof shown === "boolean" ? input.checked : input.value;
  }
  expect(read(field)).toBe(shown);
  const chip = field.querySelector('[data-insp-option="' + pick + '"]');
  if (chip) chip.click();
  else {
    const input = field.querySelector("[data-insp-input]")!;
    if (typeof pick === "boolean") { input.checked = pick; input.fire("change"); }
    else { input.value = pick; input.fire("input"); }
  }
  expect(ui.api.changes().map(change => change.path)).toEqual(["props.dyn." + group + "." + leaf]);
  const expected = structuredClone(settings);
  Object.assign(expected[group], { [leaf]: stored });
  const changed = ui.api.collect(node);
  expect(changed).toEqual({ changed: true, record: plan(expected) });
  expect(errors(changed.record)).toEqual([]);
  expect(read(editView(changed.record).field(suffix))).toBe(pick);
  if (leaf === "card" || leaf === "picture_shape") {
    const defaultValue = leaf === "card" ? "filled" : "wide";
    const label = leaf === "card" ? "Filled" : "Wide";
    const explicit = plan({ plan_stage: { [leaf]: defaultValue } });
    const same = editView(explicit);
    same.field(suffix).querySelector('[data-insp-option="' + label + '"]')!.click();
    expect(same.api.changes()).toEqual([]);
    expect(same.api.collect(explicit)).toEqual({ changed: false, record: explicit });
  }
  Object.assign(expected[group], { [leaf]: bad });
  expect(errors(plan(expected)).length).toBeGreaterThan(0);
  const nativeLeaf = leaf === "transition_s" ? "duration_s" : leaf;
  expect(errors(plan({ plan_stage: { [nativeLeaf]: bad } })).length).toBeGreaterThan(0);
});
it("edits a single stage table cell with the real picture and other rows intact", () => {
  const node = plan(), ui = editView(node), field = ui.field("content/stages");
  expect(part.bindings[idFor("content/stages")]).toMatchObject({ kind: "widget", owns: ["props.stages"] });
  expect(PENDING_CONTROLS[idFor("content/stages")]).toBeUndefined();
  expect(ui.api.collect(node)).toEqual({ changed: false, record: node });
  const title = field.querySelectorAll("input").find(input => input.value === walk.stages[0]!.title)!;
  expect(title).toBeDefined();
  title.value = "On the way"; title.fire("input");
  const updated = structuredClone(node);
  (updated.props!.stages as Stage[])[0]!.title = title.value;
  expect(ui.api.collect(node)).toEqual({ changed: true, record: updated });
  expect(errors(updated)).toEqual([]);
  (updated.props!.stages as Stage[])[0]!.picture = "../invalid";
  expect(errors(updated).length).toBeGreaterThan(0);
});
it("edits a new duration independently and preserves a historical duration when choosing the funnel transition", () => {
  const tile = dynLibraryTiles().find(item => item.defaultType === "PlanStages")!;
  expect(tile.defaultProps!.dyn).toBeUndefined();
  const node = plan(), ui = editView(node);
  const duration = ui.field("animation/stage-change-takes").querySelector("[data-insp-input]")!;
  expect(duration.value).toBe("0.4");
  duration.value = "0.7"; duration.fire("input");
  expect(ui.api.collect(node)).toEqual({ changed: true, record: plan({ plan_stage: { duration_s: 0.7 } }) });
  const saved = plan(settings), switcher = editView(saved);
  switcher.field("animation/stage-change").querySelector('[data-insp-option="Funnel default"]')!.click();
  const expected = plan({ ...settings, plan_stage: { ...settings.plan_stage, transition: "theme" } });
  expect(switcher.api.collect(saved)).toEqual({ changed: true, record: expected });
  expect(errors(expected)).toEqual([]);
});
it("restores the section button when a cleared native last label overlays an imported label", () => {
  const saved = plan({ ...settings, plan_stage: { ...settings.plan_stage, last_label: "See my plan" } });
  const suffix = "action/button-on-the-last-stage";
  const ui = editView(saved), input = ui.field(suffix).querySelector("[data-insp-input]")!;
  expect(input.value).toBe("See my plan");
  input.value = ""; input.fire("input");
  const changed = ui.api.collect(saved);
  expect(changed.record).toEqual(plan({ ...settings, plan_stage: { ...settings.plan_stage, last_label: "" } }));
  expect(errors(changed.record)).toEqual([]);
  const cta = walk.components.find(node => node.type === "ContinueButton");
  expect(editView(changed.record).field(suffix).querySelector("[data-insp-input]")!.value).toBe(cta?.props?.label || "Continue");
});
it("draws the authored picture, card and adjacent stage in the server markup used by the visitor and Studio", () => {
  const doc = miniDocument(markup(plan(settings))), panel = doc.querySelector('[role="tabpanel"]')!;
  expect(panel.getAttribute("data-lg-plan-picture")).toBe("square");
  expect(panel.getAttribute("data-lg-plan-card")).toBe("outline");
  expect(panel.querySelectorAll("[data-lg-plan-stage]")).toHaveLength(2);
  const peeking = panel.querySelector("[data-lg-plan-peeking]")!;
  expect(peeking.querySelector("h3")!.textContent).toBe(walk.stages[1]!.title);
  expect(miniDocument(markup(plan({ plan_stage: { picture_shape: "none" } }))).querySelector("img")).toBeNull();
  expect(packsFor({ sections: [{ components: project(plan()) }] } as LeadgenPublicConfig).first).not.toContain("r6-p08-stages");
  expect(packsFor({ sections: [{ components: project(plan(settings)) }] } as LeadgenPublicConfig).first).toContain("r6-p08-stages");
  const canvas = miniDocument(withPlainMediaUrls(() => markup(plan(settings))));
  expect(canvas.querySelector('[data-lg-plan-preview]')!.querySelectorAll('[data-lg-plan-stage]')).toHaveLength(walk.stages.length);
  const themePreview = withPlainMediaUrls(() => markup(plan({ plan_stage: { transition: "theme" } })));
  expect(themePreview).toContain("opacity:var(--lg-dyn-motion-from-opacity,0);transform:var(--lg-dyn-motion-from,none)");
});
function visitor(dyn: Fields) {
  const node = plan(dyn);
  const document = miniDocument('<section data-lg-section="journey">' + markup(node) + '<button data-lg-continue>Original</button></section>');
  const section = document.querySelector("section")!;
  Object.defineProperty(MiniNode.prototype, "dataset", { configurable: true, get() { return { lgDyn: this.getAttribute("data-lg-dyn") }; } });
  const clock = new Map<number, () => void>();
  let seq = 0;
  const window = Object.assign(new EventTarget(), { getComputedStyle: () => ({ direction: "ltr" }),
    setTimeout(fn: () => void) { clock.set(++seq, fn); return seq; }, clearTimeout(id: number) { clock.delete(id); } });
  const context = createContext({ document, window, CSS: { escape: String }, Event, CustomEvent,
    Node: { TEXT_NODE: 3 }, Element: MiniNode, HTMLElement: MiniNode, console });
  const runtime = runInContext(LG_DYN_ENGINE_JS + "\nwindow.__LG_DYN__", context);
  for (const source of ["l3/client/pack-containers.ts", "plan-stages/client/pack.ts", "r6-p08/client/pack-stages.ts"]) {
    const path = "src/public/leadgen/dynamic/" + source;
    if (existsSync(path)) runInContext(buildSync({ entryPoints: [path], bundle: true, format: "iife", write: false }).outputFiles[0]!.text, context);
  }
  const sections = [{ components: project(node) }];
  runtime.c("boot", { config: { sections }, current: () => 0, answers: () => ({}), sectionEl: () => section });
  return { section, runtime, clock, tab: (i: number) => section.querySelectorAll('[role="tab"]')[i]!,
    title: () => section.querySelector('[role="tabpanel"] h3')!.textContent };
}
it("honours tab selection, Continue passthrough, auto-play and the final button label", () => {
  const { runtime, section, tab, title, clock } = visitor(settings);
  expect(section.querySelector("[data-lg-slide-track]")).toBeNull();
  tab(1).click();
  expect(title()).toBe(walk.stages[0]!.title);
  expect(runtime.c("beforeNext", 0)).not.toBe(false);
  for (let i = 1; i < walk.stages.length; i++) {
    const job = [...clock.values()][0]; expect(job).toBeDefined(); job!();
    expect(title()).toBe(walk.stages[i]!.title);
  }
  expect(section.querySelector("[data-lg-continue]")!.textContent).toBe(walk.last);
  runtime.c("screenLeave", 0);
  expect(clock.size).toBe(0);
  expect(section.querySelector("[data-lg-continue]")!.textContent).toBe("Original");
});
