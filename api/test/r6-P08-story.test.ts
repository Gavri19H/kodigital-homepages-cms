import { existsSync, readFileSync } from "node:fs";
import { Script } from "node:vm";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { inspectorClientScript, renderInspectorV2 } from "../src/admin/leadgen/inspector/engine";
import { part } from "../src/admin/leadgen/inspector/spec/motion/part-story";
import { dynLibraryTiles } from "../src/admin/leadgen/dynamic/slots";
import { validateSectionContent } from "../src/public/leadgen/components/content-schema";
import { renderSectionComponents } from "../src/public/leadgen/components/presets";
import { parseSectionComponents, projectSectionComponents, type LeadgenPublicConfig } from "../src/public/leadgen/config-dto";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { packsFor } from "../src/public/leadgen/dynamic/registry";
import { withPlainMediaUrls } from "../src/public/templates/responsive-img";
import { miniDocument } from "./helpers/mini-dom";

vi.hoisted(() => vi.stubGlobal("__LG_DYN_LANES_OFF__", false));
afterAll(() => vi.unstubAllGlobals());
type Props = Record<string, unknown>;
type Node = { type: string; question_id: string; props: Props };
const snapshot = new URL("./fixtures/prod-config-fixture/leadgen_sections.json", import.meta.url);
// Walk 33 (88) predates Story. Reuse its actual slide configuration and captions with the registered Story tile.
const savedDeck = { mode: "slides", autoplay_s: 3, transition: "fade", transition_s: 0.3 };
const savedText = '"I never thought walking could change my body this much. In 8 weeks I dropped 18 lbs and my energy is through the roof. Best decision I\'ve made for myself."';
function walk33() {
  if (!existsSync(snapshot)) return { deck: savedDeck, text: savedText };
  const rows: { id: number; content_json: string }[] = JSON.parse(readFileSync(snapshot, "utf8"));
  const content = JSON.parse(rows.find(row => row.id === 88)!.content_json);
  const deck = content.components.find((node: Node) => node.question_id === "q_mxdxdzzf_28k0");
  return { deck: deck.props.dyn.show_as as typeof savedDeck, text: deck.children[0].children[1].props.text as string };
}
const stored = walk33();
const row = { text: stored.text, time: 2.5, picture: "story/intro.jpg" };
const rows = [row, { text: "Sarah M.", time: 3 }];
const entry = "part-story/";
function story(props: Props = {}) { return { type: "Story", question_id: "q_mxdxdzzf_28k0", props: { slides: rows, ...props } }; }
let html: string;
let script: Script;
beforeAll(() => {
  ensureDynamicRegistered();
  html = renderInspectorV2({ live: true, quoteId: null, sectionPublicId: null }, { entries: ["part-story"] });
  script = new Script(inspectorClientScript());
});
function open(node: Node, suffix: string) {
  const document = miniDocument("<main>" + html + "</main>");
  const window = { addEventListener() {} } as { addEventListener(): void; __LG_INSPECTOR__: { select(node: Node): void; collect(node: Node): {record: Node; changed: boolean}; studio: object } };
  script.runInNewContext({ document, window, Event });
  const api = window.__LG_INSPECTOR__;
  api.studio = { selected: () => node, state: () => ({ content: { components: [node] } }), on() {} };
  api.select(node);
  const id = entry + suffix;
  expect(part.bindings[id], id).toBeDefined();
  expect(part.pendingReasons[id], id).toBeUndefined();
  expect(api.collect(node)).toEqual({ record: node, changed: false });
  const field = document.querySelector(`[data-insp-control="${id}"]`)!;
  const pressed = () => field.querySelectorAll('[aria-pressed="true"]').map(item => item.textContent);
  const pick = (option: string) => {
    const button = field.querySelectorAll("button").find(item => item.textContent === option);
    expect(button, option).toBeDefined();
    button!.click();
  };
  const input = () => field.querySelector("[data-insp-input]")!;
  const type = (value: string) => { input().value = value; input().fire("change"); };
  return { field, input, type, pick, pressed, saved: () => api.collect(node).record };
}
function errors(node: Node) { return validateSectionContent({ components: [node] }).errors; }
function publish(node: Node, preview = false) {
  const nodes = parseSectionComponents(JSON.stringify({ components: [node] }));
  const components = projectSectionComponents(nodes);
  const draw = () => renderSectionComponents(nodes, getFunnelDesign());
  const markup = preview ? withPlainMediaUrls(draw) : draw();
  const config = { sections: [{ section_public_id: "walk33", components }] } as LeadgenPublicConfig;
  return { markup, components, packs: packsFor(config).first, host: miniDocument(markup).querySelector('[data-lg-dyn="Story"]')! };
}

it("edits the selected slide text while preserving picture, explicit time, order and the original record", () => {
  const node = story({ dyn: { show_as: stored.deck } });
  const view = open(node, "content/slides");
  const control = view.field.querySelector("[data-p08-column=text]") ?? view.field.querySelector('[aria-label="Text"]');
  expect(control?.value).toBe(row.text);
  control!.value = "New first caption";
  control!.fire("input");
  const next = view.saved();
  expect(next).toEqual({ ...node, props: { ...node.props, slides: [{ ...row, text: "New first caption" }, rows[1]] } });
  expect(errors(next)).toEqual([]);
  expect(errors(story({ slides: [{ ...row, picture: "../invalid" }] }))).not.toEqual([]);
});

it("reads and changes story bars and dots independently, including Nothing and both", () => {
  const node = story({ story_bars: true, dyn: { show_as: stored.deck } });
  const view = open(node, "style/shows-progress-with");
  expect(view.pressed()).toEqual(["Story bars at the top", "Dots"]);
  view.pick("Dots");
  expect(view.pressed()).toEqual(["Story bars at the top"]);
  expect(view.saved()).toEqual(story({ story_bars: true, dyn: { show_as: { ...stored.deck, nav: "swipe" } } }));
  view.pick("Nothing");
  expect(view.pressed()).toEqual(["Nothing"]);
  const next = view.saved();
  expect(next.props.story_bars).toBe(false);
  expect(errors(next)).toEqual([]);
  expect(publish(next, true).host.querySelector("[data-lg-story-bars]")).toBeNull();
  expect(errors(story({ dyn: { show_as: { mode: "slides", nav: "invalid" } } }))).not.toEqual([]);
});
it("sets caption size on the public slide and the canvas independently of the slide rows", () => {
  const node = story();
  const view = open(node, "style/text-size");
  expect(view.pressed()).toEqual(["Large"]);
  view.pick("Extra large");
  const next = view.saved();
  expect(next).toEqual(story({ dyn: { story_settings: { text_size: "extra_large" } } }));
  for (const preview of [false, true]) {
    expect(publish(next, preview).host.querySelector("[data-lg-story-text]")?.getAttribute("style")).toContain("clamp(2.25rem");
  }
  expect(errors(next)).toEqual([]);
  expect(errors(story({ dyn: { story_settings: { text_size: "huge" } } }))).not.toEqual([]);
});
it("uses the saved global dwell for inherited rows, preserving each explicit per-slide time", () => {
  const inherited = [{ text: row.text }, rows[1]];
  const node = story({ slides: inherited, dyn: { show_as: stored.deck } });
  const view = open(node, "animation/each-slide-stays");
  expect(view.input().value).toBe("3");
  view.type("4");
  const next = view.saved();
  expect(next).toEqual(story({ slides: inherited, dyn: { show_as: { ...stored.deck, autoplay_s: 4 } } }));
  expect(errors(next)).toEqual([]);
  expect(JSON.parse(publish(next).host.querySelector("[data-lg-story-deck]")!.getAttribute("data-lg-story-deck")!)).toMatchObject({ times: [4, 3] });
  expect(errors(story({ dyn: { show_as: { mode: "slides", autoplay_s: -1 } } }))).not.toEqual([]);
});
it("loads the saved transition and maps its four choices without rewriting the duration", () => {
  const node = story({ dyn: { show_as: stored.deck } });
  const view = open(node, "animation/slide-change");
  expect(view.pressed()).toEqual(["Fade"]);
  view.pick("Slide across");
  expect(view.saved()).toEqual(story({ dyn: { show_as: { ...stored.deck, transition: "across" } } }));
  view.pick("Funnel default");
  expect(view.saved()).toEqual(story({ dyn: { show_as: { mode: "slides", autoplay_s: 3 } } }));
  expect(errors(story({ dyn: { show_as: { mode: "slides", transition: "bad" } } }))).not.toEqual([]);
});
it("loads and changes the existing transition time without forcing a transition on the first independent edit", () => {
  const view = open(story({ dyn: { show_as: stored.deck } }), "animation/slide-change-takes");
  expect(view.input().value).toBe("0.3");
  view.type("0.7");
  expect(view.saved()).toEqual(story({ dyn: { show_as: { ...stored.deck, transition_s: 0.7 } } }));
  const fresh = open(story(), "animation/slide-change-takes");
  fresh.type("0.4");
  const next = fresh.saved();
  expect(next).toEqual(story({ dyn: { story_settings: { transition_s: 0.4 } } }));
  expect(errors(next)).toEqual([]);
  expect(errors(story({ dyn: { story_settings: { transition_s: 1.01 } } }))).not.toEqual([]);
});
it("loads the wait, accepts zero as no wait, and preserves every other deck setting", () => {
  const node = story({ dyn: { show_as: { ...stored.deck, start_s: 0.6 } } });
  const view = open(node, "animation/wait-before-the-first-slide");
  expect(view.input().value).toBe("0.6");
  view.type("0");
  const next = view.saved();
  expect(next).toEqual(story({ dyn: { show_as: stored.deck } }));
  expect(errors(next)).toEqual([]);
  expect(errors(story({ dyn: { show_as: { mode: "slides", start_s: 21 } } }))).not.toEqual([]);
});
it("loads the looping pack only for a looping Story, including on a slide deck with other settings", () => {
  const node = story({ dyn: { show_as: stored.deck } });
  const view = open(node, "animation/at-the-last-slide");
  expect(view.pressed()).toEqual(["Stop"]);
  view.pick("Loop");
  const next = view.saved();
  expect(next).toEqual(story({ dyn: { show_as: stored.deck, story_settings: { last_slide: "loop" } } }));
  expect(errors(next)).toEqual([]);
  expect(publish(next).packs).toContain("r6-p08-story");
  expect(publish(node).packs).not.toContain("r6-p08-story");
  expect(errors(story({ dyn: { story_settings: { last_slide: "invalid" } } }))).not.toEqual([]);
  expect(dynLibraryTiles().find(tile => tile.defaultType === "Story")?.defaultProps).not.toHaveProperty("dyn.story_settings");
});
it("toggles visitor tap, swipe and pause independently without replacing existing slide settings", () => {
  const node = story({ visitor_can: ["swipe"], dyn: { show_as: stored.deck } });
  const view = open(node, "action/visitor-can");
  expect(view.pressed()).toEqual(["Swipe"]);
  view.pick("Pause while touched");
  expect(view.saved()).toEqual(story({ visitor_can: ["swipe"], dyn: { show_as: { ...stored.deck, pause_while_touched: true } } }));
  view.pick("Tap to skip ahead");
  const next = view.saved();
  expect(next).toEqual(story({ visitor_can: ["tap_skip", "swipe"], dyn: { show_as: { ...stored.deck, pause_while_touched: true } } }));
  expect(errors(next)).toEqual([]);
  expect(errors(story({ visitor_can: ["pause"] }))).not.toEqual([]);
});

it.each([
  ["style/text-size", "text_size", "Large", "large"],
  ["animation/at-the-last-slide", "last_slide", "Stop", "stop"],
] as const)("preserves the exact explicit default when reselecting %s", (suffix, key, label, storedValue) => {
  const node = story({ dyn: { show_as: stored.deck, story_settings: { [key]: storedValue, transition_s: 0.5 } } });
  const view = open(node, suffix);
  expect(view.pressed()).toEqual([label]);
  view.pick(label);
  expect(JSON.stringify(view.saved())).toBe(JSON.stringify(node));
});

it("reselecting the current funnel transition keeps a separately authored duration and other deck fields", () => {
  const node = story({ dyn: { show_as: { mode: "slides", autoplay_s: 3 }, story_settings: { transition_s: 0.7 } } });
  const view = open(node, "animation/slide-change");
  expect(view.pressed()).toEqual(["Funnel default"]);
  view.pick("Funnel default");
  expect(JSON.stringify(view.saved())).toBe(JSON.stringify(node));
});

it("re-entering the current default dwell keeps an explicit three-second value and the other authored deck settings", () => {
  const node = story({ dyn: { show_as: stored.deck } });
  const view = open(node, "animation/each-slide-stays");
  view.type("3");
  expect(JSON.stringify(view.saved())).toBe(JSON.stringify(node));
});

it("gives a Story newly inserted in inspector v2 its catalogue gestures, progress and transition without changing stored rows", () => {
  const document = miniDocument("<main>" + html + "</main>");
  const window = { addEventListener() {} } as { addEventListener(): void; __LG_INSPECTOR__: { seedNewPart(type: string): Props } };
  script.runInNewContext({ document, window, Event });
  const tile = dynLibraryTiles().find(item => item.defaultType === "Story")!.defaultProps!;
  const inserted = story({ ...window.__LG_INSPECTOR__.seedNewPart("Story"), ...structuredClone(tile) });
  expect(open(inserted, "style/shows-progress-with").pressed()).toEqual(["Story bars at the top", "Dots"]);
  expect(open(inserted, "action/visitor-can").pressed()).toEqual(["Tap to skip ahead", "Swipe"]);
  expect(open(inserted, "animation/slide-change").pressed()).toEqual(["Fade"]);
  expect(inserted.props).toHaveProperty("dyn.show_as.transition_s", 0.5);
  expect(inserted.props).not.toHaveProperty("dyn.story_settings");
  expect(inserted.props.slides).toEqual(tile.slides);
  expect(errors(inserted)).toEqual([]);
  const previous = story({ ...tile });
  expect(open(previous, "style/shows-progress-with").pressed()).toEqual(["Dots"]);
  expect(open(previous, "action/visitor-can").pressed()).toEqual(["Swipe"]);
  expect(open(previous, "animation/slide-change").pressed()).toEqual(["Funnel default"]);
});
