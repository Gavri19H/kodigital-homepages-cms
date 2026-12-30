// WC-4 (walk-critical): the Card colour, corner and slide-change controls the walk and walk-fit funnels store,
// driven through the real inspector on the funnels' own saved parts (prod-snapshot-3, quotes 16 and 17).
import { existsSync, readFileSync } from "node:fs";
import { Script } from "node:vm";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { dynInspectorGroups } from "../src/admin/leadgen/dynamic/slots";
import { entryForNode, inspectorClientScript, renderInspectorV2 } from "../src/admin/leadgen/inspector/engine";
import { spec } from "../src/admin/leadgen/inspector/spec/parts-layout";
import { PENDING_CONTROLS } from "../src/admin/leadgen/inspector/spec/pending";
import {
  validateSectionContent, type LeadgenComponentNode, type LeadgenSectionContent,
} from "../src/public/leadgen/components/content-schema";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { miniDocument, type MiniNode } from "./helpers/mini-dom";

vi.hoisted(() => { vi.stubGlobal("__LG_DYN_LANES_OFF__", false); });
afterAll(() => vi.unstubAllGlobals());

const snapshot = new URL("./fixtures/prod-config-fixture/leadgen_sections.json", import.meta.url);
const rows: { section_name: string; content_json: string }[] = existsSync(snapshot) ? JSON.parse(readFileSync(snapshot, "utf8")) : [];
// Trimmed copies of the same saved parts, used only where the snapshot is not on disk.
const fallback: Record<string, LeadgenComponentNode> = {
  q_mxehfpz9_kcfx: { type: "CardPanel", question_id: "q_mxehfpz9_kcfx", props: { dyn: { card_colour: { colour: "brand_primary", strength: "solid" } } },
    children: [{ type: "TextBlock", question_id: "q_mxehfxa3_4e9m", props: { role: "body", text: "App Store" } }] },
  q_mxeg9ooe_auw9: { type: "CardPanel", question_id: "q_mxeg9ooe_auw9", props: { dyn: { card_colour: { colour: "success" } } },
    children: [{ type: "TextBlock", question_id: "q_mxeg9pws_brsm", props: { role: "helper", text: "A healthy, sustainable pace." } }] },
  q_mxeh8owe_jk9q: { type: "Stack", question_id: "q_mxeh8owe_jk9q", props: { dyn: { corner: { at: "top_right" } } },
    children: [{ type: "TextBlock", question_id: "q_mxdxp4n1_pwy", props: { role: "category_label", text: "🎯 Goal reached!" } }] },
  q_mxdxdzzf_28k0: { type: "CardPanel", question_id: "q_mxdxdzzf_28k0",
    props: { dyn: { show_as: { mode: "slides", autoplay_s: 3, transition: "fade", transition_s: 0.3 } } },
    children: [{ type: "TextBlock", question_id: "q_mxdxe23c_ajsc", props: { role: "body", text: "Review" } }] },
  q_mxdycz7a_1vkq: { type: "CardPanel", question_id: "q_mxdycz7a_1vkq", props: { dyn: { show_as: { mode: "slides", autoplay_s: 1.6 } } },
    children: [{ type: "TextBlock", question_id: "q_mxdyd1j5_42lc", props: { role: "heading", text: "By then," } }] },
  q_mxdyq10t_h8xn: { type: "CardPanel", question_id: "q_mxdyq10t_h8xn",
    props: { dyn: { limit: { max: 5, reveal: "one_by_one", ranked: true, colour_by_position: true } } },
    children: [{ type: "TextBlock", question_id: "q_mxdyqenh_dsbc", props: { role: "body", text: "Belly fat" } }] },
  q_mxeg15lv_dp0a: { type: "Stack", question_id: "q_mxeg15lv_dp0a", props: { dyn: { over_picture: { picture: "first", place: "bottom", backing: "card" } } },
    children: [{ type: "ImageBlock", question_id: "q_mxdxtsb8_2mld", props: { logoMediaId: "coach.webp", alt: "Coach" } },
      { type: "TextBlock", question_id: "q_mxeg16lt_2tu6", props: { role: "body", text: "Your coach" } }] },
  q_mxep0kif_l2m7: { type: "Stack", question_id: "q_mxep0kif_l2m7", props: { dyn: { over_picture: { picture: "first" } } },
    children: [{ type: "ImageBlock", question_id: "q_mxdyj2el_14g0", props: { logoMediaId: "week1.webp", alt: "Week 1" } }] },
};
function saved(id: string, screen: string): LeadgenComponentNode {
  const row = rows.find(item => item.section_name === screen);
  if (!rows.length) return structuredClone(fallback[id]!);
  expect(row, screen).toBeDefined();
  const all = (nodes: readonly LeadgenComponentNode[] = []): LeadgenComponentNode[] =>
    nodes.flatMap(n => [n, ...all(n.children as LeadgenComponentNode[] | undefined)]);
  const node = all((JSON.parse(row!.content_json) as LeadgenSectionContent).components).find(n => n.question_id === id);
  expect(node, id).toBeDefined();
  return structuredClone(node!);
}

interface Inspector {
  select(node: LeadgenComponentNode): void;
  collect<T extends LeadgenComponentNode>(node: T): { changed: boolean; record: T };
  changes(): { path: string }[];
  canSave(): boolean;
}

let panels: string;
let client: Script;
beforeAll(() => {
  ensureDynamicRegistered();
  panels = renderInspectorV2({ sectionPublicId: null, quoteId: null, live: true },
    { entries: ["part-card", "part-group", "part-slides"] });
  const card = dynInspectorGroups().find(group => group.key === "card_colour")!;
  client = new Script([card.script, inspectorClientScript(), "window.__LG_INSPECTOR__"].join("\n"));
});

function valid(node: unknown) {
  expect(validateSectionContent({ components: [node] }).errors).toEqual([]);
}

function open(node: LeadgenComponentNode, entry: string) {
  valid(node);
  expect(entryForNode(node)).toBe(entry);
  const before = JSON.stringify(node);
  const document = miniDocument('<html><head></head><body><aside id="lg-studio-inspector"></aside>' + panels + "</body></html>");
  const groups: Record<string, unknown> = {};
  const window = { addEventListener() {}, __LG_STUDIO_DYN__: { _groups: groups, group: (key: string, impl: unknown) => { groups[key] = impl; } } };
  const scope = { document, window, selectedNode: () => node, Event, URL, MutationObserver: class { observe() {} } };
  const api: Inspector = client.runInNewContext(scope);
  api.select(node);
  const panel = document.querySelector('[data-insp-entry="' + entry + '"]')!;
  expect(panel.hidden).toBe(false);
  expect(panel.querySelector("[data-insp-group-error]")?.textContent).toBeUndefined();
  // Opening and saving without an edit writes nothing.
  const untouched = api.collect(node);
  expect(untouched.changed).toBe(false);
  expect(JSON.stringify(untouched.record)).toBe(before);
  expect(api.canSave()).toBe(false);
  const field = (name: string): MiniNode => panel.querySelector('[data-insp-control="' + entry + "/" + name + '"]')!;
  return { api, field, before };
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const dyn = (node: LeadgenComponentNode) => node.props!.dyn as Record<string, any>;
function pressed(field: MiniNode) {
  return field.querySelectorAll('[data-insp-option][aria-pressed="true"]').map(el => el.getAttribute("data-insp-option"));
}
function pick(field: MiniNode, label: string) {
  const button = field.querySelectorAll("[data-insp-option]").find(el => el.getAttribute("data-insp-option") === label);
  expect(button, label).toBeDefined();
  button!.click();
}
function only(before: string, record: LeadgenComponentNode, change: (copy: LeadgenComponentNode) => void) {
  const expected = JSON.parse(before) as LeadgenComponentNode;
  change(expected);
  expect(JSON.stringify(record)).toBe(JSON.stringify(expected));
  valid(record);
}

const bound = [
  "part-card/style/card-colour", "part-card/style/strength", "part-card/style/text-colour-on-the-card",
  "part-group/style/more-placement/sit-on-a-corner-of-the-part-above",
  "part-card/style/more-placement/sit-on-a-corner-of-the-part-above",
  "part-slides/animation/slide-change", "part-slides/animation/wait-before-the-first-slide",
  "part-card/animation/parts-inside-appear", "part-group/animation/parts-inside-appear",
  ...["part-card", "part-group"].flatMap(entry => [entry + "/content/show-the-parts-as",
    ...["over-picture-place", "over-picture-backing", "ranked-list-colour-by-position"]
      .map(field => entry + "/content/settings-for-the-chosen-way/" + field)]),
];

it("binds the walk-critical layout controls and keeps no pending reason for them", () => {
  for (const id of bound) {
    expect(spec.pending, id).not.toContain(id);
    expect(spec.pendingReasons?.[id], id).toBeUndefined();
    expect(PENDING_CONTROLS[id], id).toBeUndefined();
  }
});

it.each([
  ["q_mxehfpz9_kcfx", "Walk 38 paywall"],
  ["q_mxeg9ooe_auw9", "Walk 18 weight_projection"],
])("edits the Card colour group of %s (%s) and writes only card_colour", (id, screen) => {
  const node = saved(id, screen);
  const { api, field, before } = open(node, "part-card");
  const slot = field("style/card-colour").querySelector('[data-insp-widget-slot="dyn-group"]')!;
  const colour = slot.querySelector("#lg-l3-card_colour")!;
  const strength = slot.querySelector("#lg-l3-card_colour_strength")!;
  const stored = (JSON.parse(before) as { props: { dyn: { card_colour: { colour: string; strength?: string } } } }).props.dyn.card_colour;
  expect(colour.value).toBe(stored.colour);
  expect(strength.value).toBe(stored.strength ?? "");

  // Solid <-> Light tint changes only the strength inside the group.
  strength.value = stored.strength ? "" : "solid";
  strength.fire("change");
  const tinted = api.collect(node);
  expect(tinted.changed).toBe(true);
  only(before, tinted.record, copy => {
    dyn(copy).card_colour = strength.value ? { colour: stored.colour, strength: "solid" } : { colour: stored.colour };
  });
  expect(api.changes().map(change => change.path)).toEqual(["props.dyn.card_colour"]);

  // Theme card removes the whole group (no colour, no strength).
  colour.value = "";
  colour.fire("change");
  // C-31 item 4 (X1): removing the group also removes the props.dyn it leaves empty (was: the empty container kept).
  only(before, api.collect(node).record, copy => {
    delete dyn(copy).card_colour;
    if (!Object.keys(dyn(copy)).length) delete copy.props!.dyn;
  });
  expect(JSON.stringify(node)).toBe(before);
});

it("reads the Walk 03 corner and moves it, writing only props.dyn.corner", () => {
  const node = saved("q_mxeh8owe_jk9q", "Walk 03 goals_intro");
  const { api, field, before } = open(node, "part-group");
  const corner = field("style/more-placement/sit-on-a-corner-of-the-part-above");
  expect(corner.getAttribute("aria-disabled")).not.toBe("true");
  expect(pressed(corner)).toEqual(["Top right"]);
  pick(corner, "Bottom left");
  only(before, api.collect(node).record, copy => { dyn(copy).corner = { at: "bottom_left" }; });
  expect(api.changes().map(change => change.path)).toEqual(["props.dyn.corner"]);
  pick(corner, "No");
  only(before, api.collect(node).record, copy => { delete dyn(copy).corner; });
});

it("picking a corner on a pulled-up group also clears pull_up, which the validator refuses beside a corner", () => {
  const node = saved("q_mxeh8owe_jk9q", "Walk 03 goals_intro");
  node.props = { dyn: { pull_up: { step: "md" } } };
  const { api, field, before } = open(node, "part-group");
  const corner = field("style/more-placement/sit-on-a-corner-of-the-part-above");
  expect(pressed(corner)).toEqual(["No"]);
  pick(corner, "Top right");
  only(before, api.collect(node).record, copy => { copy.props!.dyn = { corner: { at: "top_right" } }; });
});

it("reads the Walk 33 slide change, switches it keeping the 0.3 s time, and Funnel default removes both", () => {
  const node = saved("q_mxdxdzzf_28k0", "Walk 33 review_loading");
  const { api, field, before } = open(node, "part-slides");
  const change = field("animation/slide-change");
  expect(pressed(change)).toEqual(["Fade"]);
  pick(change, "Leave upward");
  only(before, api.collect(node).record, copy => { dyn(copy).show_as.transition = "up"; });
  expect(api.changes().map(edit => edit.path)).toEqual(["props.dyn.show_as.transition"]);
  // Re-picking the saved choice writes nothing, and never the time.
  pick(change, "Fade");
  expect(api.collect(node).changed).toBe(false);
  pick(change, "Funnel default");
  only(before, api.collect(node).record, copy => {
    delete dyn(copy).show_as.transition;
    delete dyn(copy).show_as.transition_s;
  });
});

it("sets and clears a slide change on Walk 36, writing only transition", () => {
  const node = saved("q_mxdycz7a_1vkq", "Walk 36 journey_story");
  const { api, field, before } = open(node, "part-slides");
  const change = field("animation/slide-change");
  expect(pressed(change)).toEqual(["Funnel default"]);
  pick(change, "Slide across");
  only(before, api.collect(node).record, copy => { dyn(copy).show_as.transition = "across"; });
  pick(change, "Funnel default");
  expect(api.collect(node).changed).toBe(false);
});

it("sets Walk 36's wait before the first slide to 0.4 s, writing only start_s", () => {
  const node = saved("q_mxdycz7a_1vkq", "Walk 36 journey_story");
  const { api, field, before } = open(node, "part-slides");
  const input = field("animation/wait-before-the-first-slide").querySelector("[data-insp-input]")!;
  expect(input.value).toBe("");
  input.value = "0.4";
  input.fire("input");
  only(before, api.collect(node).record, copy => { (dyn(copy).show_as as Record<string, unknown>).start_s = 0.4; });
  expect(api.changes().map(change => change.path)).toEqual(["props.dyn.show_as.start_s"]);
  pick(field("animation/slide-change"), "Leave upward");
  only(before, api.collect(node).record, copy => {
    Object.assign(dyn(copy).show_as as Record<string, unknown>, { start_s: 0.4, transition: "up" });
  });
});

it("reads Walk 24's ranked card as One by one and turns the reveal off, keeping its limit and ranking", () => {
  const node = saved("q_mxdyq10t_h8xn", "Walk 24 personalized_blockers");
  const { api, field, before } = open(node, "part-card");
  const appear = field("animation/parts-inside-appear");
  expect(pressed(appear)).toEqual(["One by one"]);
  pick(appear, "All at once");
  only(before, api.collect(node).record, copy => { delete dyn(copy).limit.reveal; });
  expect(api.changes().map(edit => edit.path)).toEqual(["props.dyn.limit.reveal"]);
  pick(appear, "One by one");
  expect(api.collect(node).changed).toBe(false);
});

// Slice P08: turning One by one on also writes the catalogue's drawn "Gap between them" (0.2 s on a Group); a saved
// reveal without a gap keeps today's 0.4 s.
it("turns on One by one for a group built by hand, adding only the limit group (reveal and the drawn gap)", () => {
  const node = saved("q_mxeh8owe_jk9q", "Walk 03 goals_intro");
  const { api, field, before } = open(node, "part-group");
  const appear = field("animation/parts-inside-appear");
  expect(pressed(appear)).toEqual(["All at once"]);
  pick(appear, "One by one");
  only(before, api.collect(node).record, copy => { dyn(copy).limit = { reveal: "one_by_one", gap_s: 0.2 }; });
});

it("reads Walk 24's ranked list and switches it to List, removing only the ranking settings", () => {
  const node = saved("q_mxdyq10t_h8xn", "Walk 24 personalized_blockers");
  const { api, field, before } = open(node, "part-card");
  const mode = field("content/show-the-parts-as");
  expect(pressed(mode)).toEqual(["Ranked list"]);
  const colour = field("content/settings-for-the-chosen-way/ranked-list-colour-by-position");
  expect(colour.hidden).toBe(false);
  expect(colour.querySelector("[data-insp-input]")!.checked).toBe(true);
  pick(mode, "Ranked list");
  expect(api.collect(node).changed).toBe(false);
  pick(mode, "List");
  only(before, api.collect(node).record, copy => {
    for (const key of ["ranked", "colour_by_position", "tap_order", "tap_rows"]) delete dyn(copy).limit[key];
  });
});

it("reads Walk 41's over-picture group, moves the content to the middle, then switches it to Steps", () => {
  const node = saved("q_mxeg15lv_dp0a", "Walk 41 coaching_upsell");
  const { api, field, before } = open(node, "part-group");
  const mode = field("content/show-the-parts-as");
  const place = field("content/settings-for-the-chosen-way/over-picture-place");
  const backing = field("content/settings-for-the-chosen-way/over-picture-backing");
  expect(pressed(mode)).toEqual(["Over picture"]);
  expect(pressed(place)).toEqual(["Bottom"]);
  expect(pressed(backing)).toEqual(["Theme card"]);
  pick(place, "Middle");
  only(before, api.collect(node).record, copy => { dyn(copy).over_picture.place = "middle"; });
  expect(api.changes().map(edit => edit.path)).toEqual(["props.dyn.over_picture.place"]);
  pick(mode, "Steps");
  only(before, api.collect(node).record, copy => { delete dyn(copy).over_picture; dyn(copy).steps = {}; });
});

it("adds a Theme card backing to Walk 29's over-picture group, writing only backing", () => {
  const node = saved("q_mxep0kif_l2m7", "Walk 29 expected_results");
  const { api, field, before } = open(node, "part-group");
  pick(field("content/settings-for-the-chosen-way/over-picture-backing"), "Theme card");
  only(before, api.collect(node).record, copy => { dyn(copy).over_picture.backing = "card"; });
});

it("builds Walk 41's look by hand on a plain group: Over picture, then Bottom and Theme card", () => {
  const node = saved("q_mxeg15lv_dp0a", "Walk 41 coaching_upsell");
  delete node.props;
  const { api, field, before } = open(node, "part-group");
  const mode = field("content/show-the-parts-as");
  expect(pressed(mode)).toEqual(["List"]);
  pick(mode, "Over picture");
  pick(field("content/settings-for-the-chosen-way/over-picture-place"), "Bottom");
  pick(field("content/settings-for-the-chosen-way/over-picture-backing"), "Theme card");
  only(before, api.collect(node).record, copy => {
    copy.props = { dyn: { over_picture: { picture: "first", place: "bottom", backing: "card" } } };
  });
});

it("No on a pulled-up group's corner writes nothing", () => {
  const node = saved("q_mxeh8owe_jk9q", "Walk 03 goals_intro");
  node.props = { dyn: { pull_up: { step: "md" } } };
  const { api, field } = open(node, "part-group");
  pick(field("style/more-placement/sit-on-a-corner-of-the-part-above"), "No");
  expect(api.collect(node).changed).toBe(false);
});

// R5-B: the live hand build's raw read of Walk 24's outer Card (B/R4/B2-3/raw-24-card0-before.json), byte-copied.
// The inner Card stores ranked=true, colour_by_position, reveal one_by_one, tap_order and five tap_rows.
const walk24Card = JSON.parse(readFileSync(new URL("./fixtures/r5-b-walk-24-card.json", import.meta.url), "utf8")) as LeadgenComponentNode;

it("shows Walk 24's stored inner Card as Ranked list and One by one, and re-picking them writes nothing", () => {
  const node = structuredClone((walk24Card.children as LeadgenComponentNode[]).find(n => n.question_id === "q_mxdyq10t_h8xn")!);
  expect(dyn(node).limit.tap_order).toBe("answer:q_q_mxdxjicx_k7om");
  const { api, field, before } = open(node, "part-card");
  const mode = field("content/show-the-parts-as");
  const appear = field("animation/parts-inside-appear");
  expect(pressed(mode)).toEqual(["Ranked list"]);
  expect(pressed(appear)).toEqual(["One by one"]);
  expect(field("content/settings-for-the-chosen-way/ranked-list-colour-by-position").querySelector("[data-insp-input]")!.checked).toBe(true);
  pick(mode, "Ranked list");
  pick(appear, "One by one");
  const collected = api.collect(node);
  expect(collected.changed).toBe(false);
  expect(JSON.stringify(collected.record)).toBe(before);
  expect(api.canSave()).toBe(false);
});

it("shows Walk 24's outer Card (no limit group) as List and All at once, writing nothing", () => {
  const node = structuredClone(walk24Card);
  const { api, field, before } = open(node, "part-card");
  expect(pressed(field("content/show-the-parts-as"))).toEqual(["List"]);
  expect(pressed(field("animation/parts-inside-appear"))).toEqual(["All at once"]);
  expect(JSON.stringify(api.collect(node).record)).toBe(before);
});
