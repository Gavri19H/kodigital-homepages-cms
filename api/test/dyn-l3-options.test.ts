import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { toFunnelId, toFunnelVariantId, toQuoteId } from "../src/leadgen/funnel";
import { mintPublicId } from "../src/leadgen/ids";
import { validateSectionContent, type LeadgenComponentNode } from "../src/public/leadgen/components/content-schema";
import {
  parseSectionComponents, projectSectionComponents, toPublicComponent, type LeadgenPublicConfig,
} from "../src/public/leadgen/config-dto";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import * as l3 from "../src/public/leadgen/dynamic/l3";
import { compareOption } from "../src/public/leadgen/dynamic/l3/options";
import {
  __resetDynamicRegistryForTests, dynOptionGroups, packsFor, registerDynamicLanes,
} from "../src/public/leadgen/dynamic/registry";
import { MEDIA_PENDING_REF } from "../src/public/view-models/media-url";

type PartType = LeadgenComponentNode["type"];
type Fields = Record<string, unknown>;

const containers = ["Stack", "GridContainer", "Columns", "CardPanel"] as const;
const video = "2026/12/07/clip.webm";
const right = "2026/12/07/after.png";
const comparison = {
  right, start: 75, left_caption: "Then {{v:year}}", left_label: "{{v:pace}}",
  right_caption: "Now {{v:today}}", right_label: "{{v:goal}}",
  spans: {
    year: { var: "answer:year" }, pace: { var: "answer:pace" },
    today: { var: "ready:today", format: "date" }, goal: { var: "calc:goal" },
  },
};
const slides = {
  mode: "slides", nav: "tabs", peek: true, autoplay_s: 1.25, labels: ["Start", "", "Finish"], continue_through: true,
};
const fixtures = [
  { key: "count_up", pack: "l3", types: ["TextBlock", "QuestionHeadline", "Subheadline"], additionalTypes: ["Visual", "Rating", "BigNumber"], // contract part-big-number, L6b-13
    value: { from: -3.5, seconds: 2.75 } },
  { key: "media", pack: "l3", types: ["ImageBlock"], value: { kind: "video", video, loop: false } },
  // R5: Compare has its own pack.
  { key: "compare", pack: "l3-compare", types: ["ImageBlock"], value: comparison },
  // R3: the collapsible container has its own pack; Show as loads both.
  // FULL-INT: R6 slices widen stored option groups through extendDynOptionGroupTypes (S0) from their own lanes:
  // show_as + Reviews (P11); limit + InPageProgress (P12); pull_up + GetApp/InPageProgress/PlanStages/Rating/Story/Timer
  // (M05), Visual (P10), Reviews (P11), LoadingSteps (P12); steps + InPageProgress (P12). Pinned in registration order.
  { key: "show_as", pack: ["l3-containers", "l3-fold"], types: containers, additionalTypes: ["Story", "PlanStages", "Reviews"], value: slides }, // contract K6a-24, L6a-39; PlanStages: P08 (r6-p08/stages.ts)
  { key: "limit", pack: "l3-layout", types: containers,
    additionalTypes: ["ButtonAnswerGroup", "IconCardAnswerGrid", "ImageCardAnswerGrid", "MultiChoiceCardGroup", "InPageProgress"],
    value: { max: 7, reveal: "one_by_one", gap_s: 0.25 } },
  { key: "stick", pack: "l3-stick", types: [...containers, "ContinueButton"],
    additionalTypes: ["LegalNote", "Timer"], value: { to: "bottom" } }, // contract K6a-18, L6a-22; gap L1-G4-17, L6a-37
  { key: "pull_up", pack: null, types: containers,
    additionalTypes: ["GetApp", "InPageProgress", "PlanStages", "Rating", "Story", "Timer", "Visual", "Reviews", "LoadingSteps"],
    value: { step: "md" } },
  { key: "over_picture", pack: "l3-picture", types: containers, value: { picture: "first" } },
  { key: "clamp", pack: "l3", types: ["TextBlock"], value: { max: 160, unit: "characters", more: "more", less: "less" } },
  { key: "corner", pack: "l3-place", types: containers, value: { at: "top_right" } },
  { key: "steps", pack: "l3-place", types: containers, additionalTypes: ["InPageProgress"], value: { colour: "success" } },
  // T5 G11: Scratch to reveal has its own pack.
  { key: "scratch", pack: "l3-scratch", types: containers, value: { cover: "success", text: "Scratch to get your gift!", popup: "woohoo1" } },
  // T9 (d): Card colour is drawn by the server on the Card part; no pack.
  // R7 K6 (A4): a Group (Stack) can carry the card colour too.
  { key: "card_colour", pack: null, types: ["CardPanel"], additionalTypes: ["Stack"], value: { colour: "success" } },
] satisfies { key: string; pack: string | string[] | null; types: readonly PartType[]; additionalTypes?: string[]; value: Fields }[];

function part(type: PartType, dyn?: Fields, props: Fields = {}): LeadgenComponentNode {
  const copy = ["TextBlock", "QuestionHeadline", "Subheadline"].includes(type) ? { text: "Day 12" } : {};
  return { type, question_id: type.toLowerCase(), props: { ...copy, ...props, ...(dyn && { dyn }) } };
}

function definition(key: string) {
  const group = dynOptionGroups().find(group => group.lane === "l3" && group.key === key);
  if (!group) throw new Error(`Missing registered L3 group ${key}`);
  return group;
}

function expectIssue(node: LeadgenComponentNode, key: string, field = "") {
  const path = `components[0].props.dyn.${key}${field && "." + field}`;
  const { ok, errors } = validateSectionContent({ components: [node] });
  expect(ok).toBe(false);
  expect(errors).toContainEqual(expect.objectContaining({ path, message: expect.stringMatching(/\S/) }));
}

beforeEach(() => {
  __resetDynamicRegistryForTests();
  ensureDynamicRegistered();
});
afterEach(__resetDynamicRegistryForTests);

describe("registered L3 options on existing parts", () => {
  it("registers the L3 groups", () => {
    const keys = dynOptionGroups().filter(group => group.lane === "l3").map(group => group.key);
    // contract A17, L6a-08. These three options render on the server and have no projection fixture.
    // contract C03, L6a-15. Every part can override the section gap.
    // contract part-divider, L6a-16. A line divider can pick a theme colour.
    // contract K6a-04, L6a-20. Headline looks render through server attributes.
    // contract K6a-07, L6a-30. Words appear (Typed out) is its own Text part group.
    expect(keys.sort()).toEqual([...fixtures.map(row => row.key), "picture_radius_px", "highlight", "icon_list", "label_for_input", "spacing", "divider_look", "text_look", "text_motion"].sort());
  });

  for (const { key, pack, types, additionalTypes = [], value } of fixtures) {
    const expected = key === "count_up" ? { ...value, on: true } : value;

    it(`saves and projects ${key} on each supported part`, () => {
      const group = definition(key);
      expect(group.forTypes).toEqual([...types, ...additionalTypes]);
      expect(group.packs).toEqual(pack === null ? [] : [pack].flat());
      for (const type of types) {
        const node = part(type, { [key]: value });
        expect(group.validate(value, node)).toEqual([]);
        expect(validateSectionContent({ components: [node] }).errors).toEqual([]);
        const projected = group.project(value, node);
        expect(projected).toStrictEqual(expected);
        expect(projected).not.toBe(value);
        expect(toPublicComponent(node).dyn?.[key]).toStrictEqual(expected);
      }
    });

    it(`rejects malformed or unknown ${key} fields and publishes only usable fields`, () => {
      for (const malformed of [null, [], "on", 1]) {
        const node = part(types[0]!, { [key]: malformed });
        expectIssue(node, key);
        expect(toPublicComponent(node).dyn).toBeUndefined();
      }
      const extra = "extra_field";
      const mixed = part(types[0]!, { [key]: { ...value, [extra]: true } });
      expectIssue(mixed, key, extra);
      expect(toPublicComponent(mixed).dyn?.[key]).toStrictEqual(expected);
      const noUsableFields = part(types[0]!, { [key]: { [extra]: true } });
      expect(toPublicComponent(noUsableFields).dyn).toBeUndefined();
    });

    it(`rejects ${key} on an unsupported part at the save gate`, () => {
      const node = part("Spacer", { [key]: value });
      expectIssue(node, key);
      expect(toPublicComponent(node).dyn).toBeUndefined();
    });
  }
});

describe("field paths and ranges", () => {
  const invalid: [string, PartType, Fields, string][] = [
    ["limit", "Stack", { min: 0 }, "min"], ["limit", "Stack", { min: 51 }, "min"],
    ["limit", "Stack", { min: 3, max: 2 }, "min"], ["limit", "Stack", { ranked: "on" }, "ranked"],
    ["limit", "Stack", { colour_by_position: true }, "colour_by_position"],
    ["pull_up", "Stack", { step: "24px" }, "step"],
    ["show_as", "Stack", { mode: "collapsible", last_label: "Go" }, "last_label"],
    ["over_picture", "Stack", { picture: "last" }, "picture"],
    ["show_as", "Stack", { mode: "slides", last_label: "x".repeat(81) }, "last_label"],
    ["count_up", "TextBlock", { from: NaN }, "from"],
    ["count_up", "TextBlock", { from: -Infinity }, "from"],
    ["count_up", "TextBlock", { seconds: "2" }, "seconds"],
    ["count_up", "TextBlock", { seconds: 0.29 }, "seconds"],
    ["count_up", "TextBlock", { seconds: 10.01 }, "seconds"],
    ["media", "ImageBlock", { kind: "picture" }, "kind"],
    ["media", "ImageBlock", { kind: "video" }, "video"],
    ["media", "ImageBlock", { kind: "video", video: " " }, "video"],
    ["media", "ImageBlock", { kind: "video", video: MEDIA_PENDING_REF }, "video"],
    ["media", "ImageBlock", { kind: "video", video: "https://example.test/clip.webm" }, "video"],
    ["media", "ImageBlock", { kind: "moving", loop: 1 }, "loop"],
    ["compare", "ImageBlock", {}, "right"],
    ["compare", "ImageBlock", { right: " " }, "right"],
    ["compare", "ImageBlock", { right, start: 4 }, "start"],
    ["compare", "ImageBlock", { right, start: 95.1 }, "start"],
    ["compare", "ImageBlock", { right, start: 49.5 }, "start"],
    ["compare", "ImageBlock", { right, spans: [] }, "spans"],
    ["compare", "ImageBlock", { right, left_label: "{{v:s}}", spans: { s: { var: 42 } } }, "spans.s.var"],
    ["compare", "ImageBlock", { right, left_label: "{{v:s}}", spans: { s: { var: "pace" } } }, "spans.s.var"],
    ["compare", "ImageBlock", { right, left_label: "{{v:s}}", spans: { s: { var: "answer:s", format: 1 } } }, "spans.s.format"],
    ["show_as", "Stack", { mode: "list" }, "mode"],
    ["show_as", "Stack", { mode: "slides", nav: "other" }, "nav"],
    ["show_as", "Stack", { mode: "slides", peek: 1 }, "peek"],
    ["show_as", "Stack", { mode: "slides", autoplay_s: 0.9 }, "autoplay_s"],
    ["show_as", "Stack", { mode: "slides", autoplay_s: 30.1 }, "autoplay_s"],
    ["show_as", "Stack", { mode: "slides", labels: "one" }, "labels"],
    ["show_as", "Stack", { mode: "slides", labels: Array(13).fill("") }, "labels"],
    ["show_as", "Stack", { mode: "slides", labels: ["one", "x".repeat(41)] }, "labels[1]"],
    ["show_as", "Stack", { mode: "slides", continue_through: "on" }, "continue_through"],
    ["show_as", "Stack", { mode: "collapsible", first_open: 1 }, "first_open"],
    ["show_as", "Stack", { mode: "collapsible", single_open: null }, "single_open"],
    ["limit", "Stack", {}, "max"],
    ["limit", "Stack", { max: 0 }, "max"],
    ["limit", "Stack", { max: 51 }, "max"],
    ["limit", "Stack", { max: 2.5 }, "max"],
    ["limit", "Stack", { reveal: "all" }, "reveal"],
    ["limit", "Stack", { max: 5, gap_s: 1 }, "gap_s"],
    ["limit", "Stack", { reveal: "one_by_one", gap_s: 0.09 }, "gap_s"],
    ["limit", "Stack", { reveal: "one_by_one", gap_s: 5.01 }, "gap_s"],
    ["stick", "ContinueButton", { to: "left" }, "to"],
  ];
  it.each(invalid)("rejects %s on %s with %j at %s", (key, type, value, field) => {
    expectIssue(part(type, { [key]: value }), key, field);
  });

  it("accepts the inclusive endpoints and alternate display choices", () => {
    const valid: [string, PartType, Fields[]][] = [
      ["count_up", "TextBlock", [0.3, 10].map(seconds => ({ seconds }))],
      ["compare", "ImageBlock", [5, 95].map(start => ({ right, start }))],
      ["show_as", "Columns", ["tabs", "dots", "arrows", "swipe"].map(nav => ({ mode: "slides", nav }))],
      ["show_as", "Stack", [0, 1, 30].map(autoplay_s => ({ mode: "slides", autoplay_s }))],
      ["show_as", "CardPanel", [{ mode: "slides", labels: Array(12).fill("x".repeat(40)) }]],
      ["show_as", "Stack", [{ mode: "collapsible", first_open: true, single_open: true }]],
      ["limit", "GridContainer", [1, 50].map(max => ({ max }))],
      ["limit", "CardPanel", [0.1, 5].map(gap_s => ({ reveal: "one_by_one", gap_s }))],
      ["stick", "ContinueButton", ["top", "bottom"].map(to => ({ to }))],
    ];
    for (const [key, type, values] of valid) {
      for (const value of values) expect(validateSectionContent({ components: [part(type, { [key]: value })] }).errors).toEqual([]);
    }
  });

  it("rejects media on an automatic logo and compare on a video", () => {
    for (const kind of ["moving", "video"]) {
      const node = part("ImageBlock", { media: { kind, video } }, { source: "auto_logo" });
      expectIssue(node, "media", "kind");
      expect(toPublicComponent(node).dyn).toBeUndefined();
    }
    const logo = part("ImageBlock", { compare: comparison }, { source: "auto_logo" });
    expectIssue(logo, "compare");
    expect(toPublicComponent(logo).dyn).toBeUndefined();
    const media = { kind: "video", video };
    const node = part("ImageBlock", { compare: comparison, media }, { source: "media" });
    expectIssue(node, "compare");
    expect(toPublicComponent(node).dyn).toStrictEqual({ media });
    const moving = { kind: "moving" };
    const pictures = part("ImageBlock", { compare: comparison, media: moving }, { source: "media" });
    expect(validateSectionContent({ components: [pictures] }).errors).toEqual([]);
    expect(toPublicComponent(pictures).dyn).toStrictEqual(pictures.props?.dyn);
  });

  it("rejects every setting for the other display mode, including explicitly stored defaults", () => {
    for (const [mode, other] of [
      ["collapsible", { nav: "dots", peek: false, autoplay_s: 0, labels: [], continue_through: false }],
      ["slides", { first_open: false, single_open: false }],
    ] as const) {
      const node = part("Stack", { show_as: { mode, ...other } });
      for (const key of Object.keys(other)) expectIssue(node, "show_as", key);
      expect(toPublicComponent(node).dyn?.show_as).toStrictEqual({ mode });
    }
  });
});

describe("public projection", () => {
  it("preserves the count-up switch through the public config and pack reader", async () => {
    const { countUpIsOn } = await vi.importActual<{ countUpIsOn(value: unknown): boolean }>(
      "../src/public/leadgen/dynamic/l3/client/parts",
    );
    for (const count_up of [{}, { from: 0, seconds: 1.5 }, { from: -2, seconds: 1.5 }]) {
      const node = part("TextBlock", { count_up });
      expect(validateSectionContent({ components: [node] }).errors).toEqual([]);
      const publicValue = toPublicComponent(node).dyn?.count_up;
      const expected = Object.fromEntries(Object.entries(count_up).filter(([key, value]) => value !== (key === "from" ? 0 : 1.5)));
      expect(publicValue).toStrictEqual({ on: true, ...expected });
      expect(countUpIsOn(publicValue)).toBe(true);
    }
    const unmarked = part("TextBlock");
    for (const off of [toPublicComponent(unmarked).dyn?.count_up, {}, { on: false }, { on: 1 }]) {
      expect(countUpIsOn(off)).toBe(false);
    }
    expectIssue(part("TextBlock", { count_up: { on: true } }), "count_up", "on");
  });

  it("drops default fields while keeping the option that needs the pack", () => {
    const cases: [string, PartType, Fields, Fields][] = [
      ["media", "ImageBlock", { kind: "video", video }, { loop: true }],
      ["compare", "ImageBlock", { right }, { start: 50, spans: {} }],
      ["show_as", "Stack", { mode: "slides" }, { nav: "dots", autoplay_s: 0, peek: false, labels: [], continue_through: false }],
      ["show_as", "CardPanel", { mode: "collapsible" }, { first_open: false, single_open: false }],
      ["limit", "Columns", { reveal: "one_by_one" }, { gap_s: 0.4 }],
    ];
    for (const [key, type, retained, defaults] of cases) {
      const value = { ...retained, ...defaults };
      const node = part(type, { [key]: value });
      expect(definition(key).validate(value, node)).toEqual([]);
      expect(toPublicComponent(node).dyn?.[key]).toStrictEqual(retained);
    }
  });

  it("publishes usable settings from old data and omits groups missing their required fields", () => {
    const usable = [
      ["count_up", "TextBlock", { from: -1 }, { seconds: 12 }],
      ["media", "ImageBlock", { kind: "moving" }, { loop: 1 }],
      ["compare", "ImageBlock", { right }, { start: -5 }],
      ["show_as", "Stack", { mode: "collapsible", first_open: true }, { single_open: "yes" }],
      ["limit", "CardPanel", { max: 2 }, { gap_s: 3 }],
    ] as const;
    for (const [key, type, valid, invalid] of usable) {
      const node = part(type, { [key]: { ...invalid, ...valid } });
      expect(toPublicComponent(node).dyn?.[key]).toStrictEqual(key === "count_up" ? { ...valid, on: true } : valid);
    }
    const missing = [
      ["count_up", "TextBlock", { from: "2" }], ["media", "ImageBlock", { kind: "video", loop: false }],
      ["compare", "ImageBlock", { left_label: "Before" }], ["show_as", "Stack", { nav: "tabs" }],
      ["limit", "Columns", { gap_s: 0.4 }], ["stick", "ContinueButton", {}],
    ] as const;
    for (const [key, type, value] of missing) {
      expect(toPublicComponent(part(type, { [key]: value })).dyn).toBeUndefined();
    }
  });

  it("checks all four compare texts and publishes only variable entries used by those texts", () => {
    const key = "compare";
    for (const field of ["left_caption", "left_label", "right_caption", "right_label"]) {
      const atLimit = "x".repeat(120);
      const node = part("ImageBlock", { [key]: { right, [field]: atLimit } });
      expect(validateSectionContent({ components: [node] }).errors).toEqual([]);
      expect(toPublicComponent(node).dyn).toStrictEqual(node.props?.dyn);
      expectIssue(part("ImageBlock", { [key]: { right, [field]: atLimit + "x" } }), key, field);
    }

    const unexpected = "private_field";
    const stored = {
      ...comparison,
      spans: {
        ...comparison.spans, pace: { ...comparison.spans.pace, [unexpected]: "draft" },
        unused: { var: "answer:unused" }, BAD: { var: "ready:today" },
      },
      left_label: comparison.left_label + " {{v:BAD}}",
    };
    const node = part("ImageBlock", { [key]: stored });
    for (const field of [`spans.pace.${unexpected}`, "spans.unused", "spans.BAD"]) expectIssue(node, key, field);
    const expected = { ...comparison, left_label: stored.left_label };
    const projected = toPublicComponent(node).dyn?.[key];
    expect(projected).toStrictEqual(expected);
    expect(stored.spans.pace[unexpected]).toBe("draft");
  });

  it("copies a valid labels array and nested spans, including a token named __proto__", () => {
    const key = "__proto__";
    const spans = { [key]: { var: "answer:pace" } };
    const compare = { right, left_label: `{{v:${key}}} {{v:${key}}}`, spans };
    const image = part("ImageBlock", { compare });
    expect(validateSectionContent({ components: [image] }).errors).toEqual([]);
    const projected = compareOption.project(compare, image);
    expect(projected).toStrictEqual(compare);
    expect(Object.hasOwn(projected?.spans ?? {}, key)).toBe(true);
    expect(toPublicComponent(image).dyn?.compare).toStrictEqual(projected);
    const show_as = { ...slides, labels: [...slides.labels] };
    const layout = toPublicComponent(part("Stack", { show_as }));
    const original = structuredClone({ compare, show_as });
    spans[key].var = "ready:today";
    show_as.labels.push("Extra");
    expect(projected).toStrictEqual(original.compare);
    expect(layout.dyn?.show_as).toStrictEqual(original.show_as);
  });

  it("keeps plain saved component bytes identical with and without L3 registration", () => {
    const types = new Set(fixtures.flatMap(row => [...row.types]));
    const nodes = parseSectionComponents(JSON.stringify({ components: [...types].map(type => part(type)) }));
    const bytes = () => JSON.stringify(nodes.map((node, index) => toPublicComponent(node, index)));
    __resetDynamicRegistryForTests();
    registerDynamicLanes([]);
    expect(validateSectionContent({ components: nodes }).errors).toEqual([]);
    const before = bytes();
    __resetDynamicRegistryForTests();
    registerDynamicLanes([l3]);
    expect(validateSectionContent({ components: nodes }).errors).toEqual([]);
    expect(bytes()).toBe(before);
  });

  it("selects the text pack for count-up and the container pack for a later slide layout", () => {
    const show_as = { mode: "slides" };
    const layout = { ...part("Stack", { show_as }), children: [part("TextBlock")] };
    const saved = { components: [layout] };
    expect(validateSectionContent(saved).errors).toEqual([]);
    const components = projectSectionComponents(parseSectionComponents(JSON.stringify(saved)));
    expect(components.find(node => node.type === layout.type)?.dyn?.show_as).toStrictEqual(show_as);
    const textSection: LeadgenPublicConfig["sections"][number] = {
      section_index: 0, section_public_id: mintPublicId("section"), headline: "Day 12", continue_mode: "button",
      address_validation_enabled: false, section_mapping_version: 1, answer_mapping_version: "0",
      components: [toPublicComponent(part("TextBlock", { count_up: {} }))],
    };
    const config: LeadgenPublicConfig = {
      quote_id: toQuoteId(mintPublicId("quote")), funnel_id: toFunnelId(mintPublicId("funnel")),
      funnel_variant_id: toFunnelVariantId(mintPublicId("funnel_variant")), funnel_name: "Quote", content_version: 1,
      funnel_design_id: "default", design_tokens: {}, section_order_hash: "", ga4_measurement_id: null,
      funnel_ab_test_id: "", funnel_ab_test_revision: 0, variant_label: "A", traffic_allocation_bp: 10000,
      assignment_reason: "single_control",
      sections: [textSection, { ...textSection, section_index: 1, section_public_id: mintPublicId("section"), components }],
    };
    const { first, later } = packsFor(config);
    expect(first).toContain("l3");
    expect(first).not.toContain("l3-containers");
    expect(later).toContain("l3-containers");
    expect(later).not.toContain("l3");
  });
});

it.each([
  ["pack", "parts", "partHooks"],
  ["pack-containers", "containers", "containerHooks"],
])("%s loads independently and registers only its own hooks in order", async (entry, source, list) => {
  const client = "../src/public/leadgen/dynamic/l3/client/";
  try {
    vi.stubGlobal("window", {});
    await vi.importActual(client + entry);
    vi.resetModules();
    const register = vi.fn();
    vi.stubGlobal("window", { __LG_DYN__: { register } });
    const hookModule = await vi.importActual<Record<string, unknown[]>>(client + source);
    await vi.importActual(client + entry);
    expect(register.mock.calls).toEqual(hookModule[list]!.map(hooks => ["l3", hooks]));
  } finally {
    vi.unstubAllGlobals();
    vi.resetModules();
  }
});

describe("text gap options: count up in turn, highlight, shorten (rows 8, 10, 14)", () => {
  it("saves and projects in_turn, clamp and highlight on a TextBlock", () => {
    const node = part("TextBlock", {
      count_up: { in_turn: true }, clamp: { max: 160, unit: "characters" }, highlight: { words: ["x"] },
    });
    expect(validateSectionContent({ components: [node] }).errors).toEqual([]);
    const dyn = toPublicComponent(node).dyn;
    expect(dyn?.count_up).toStrictEqual({ on: true, in_turn: true });
    expect(dyn?.clamp).toStrictEqual({ max: 160, unit: "characters" });
    expect(dyn).not.toHaveProperty("highlight");
  });

  it("keeps lines as the default unit and drops an unticked in_turn", () => {
    const node = part("TextBlock", { count_up: { in_turn: false, from: 2 }, clamp: { max: 3, unit: "lines", more: "More", less: "Less" } });
    expect(validateSectionContent({ components: [node] }).errors).toEqual([]);
    const dyn = toPublicComponent(node).dyn;
    expect(dyn?.count_up).toStrictEqual({ on: true, from: 2 });
    expect(dyn?.clamp).toStrictEqual({ max: 3, more: "More", less: "Less" });
  });

  it("rejects in_turn that is not on/off, a clamp without a usable max, and an empty highlight", () => {
    expectIssue(part("TextBlock", { count_up: { in_turn: "yes" } }), "count_up", "in_turn");
    expectIssue(part("TextBlock", { clamp: { max: 0 } }), "clamp", "max");
    expectIssue(part("TextBlock", { clamp: { unit: "lines" } }), "clamp", "max");
    expectIssue(part("TextBlock", { clamp: { max: 3, unit: "words" } }), "clamp", "unit");
    expectIssue(part("TextBlock", { clamp: { max: 3, more: "" } }), "clamp", "more");
    expectIssue(part("TextBlock", { highlight: { words: [] } }), "highlight", "words");
    expectIssue(part("TextBlock", { highlight: { words: [" "] } }), "highlight", "words");
    // contract E03, L6a-20. Subheadline now accepts highlights. Spacer still rejects them.
    expect(validateSectionContent({ components: [part("Subheadline", { highlight: { words: ["x"] } })] }).errors).toEqual([]);
    expectIssue(part("Spacer", { highlight: { words: ["x"] } }), "highlight");
    expect(toPublicComponent(part("TextBlock", { clamp: { max: 0 } })).dyn).toBeUndefined();
  });

  it("loads the text pack for a shortened text and no pack for a highlight", () => {
    expect(definition("clamp").packs).toEqual(["l3"]);
    expect(definition("highlight").packs).toEqual([]);
  });
});
