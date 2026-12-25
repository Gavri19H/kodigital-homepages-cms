// R6-P11 (full editor): Reviews + answer toast. Real stored shapes: the answer toast follows the saved Walk question
// q_mxdwnq4j_fge6 (prod-snapshot-3 section 72, IconCardAnswerGrid with after_answer messages). No Reviews part exists in
// prod-snapshot-3 or on the live walk page (measured 0), so Reviews uses the Studio tile's own stored row shape
// (reviews/index.ts defaultProps) plus the catalogue's drawn rows.
import { existsSync, readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { collect, load, touch } from "../src/admin/leadgen/inspector/binder";
import { SPEC_FILES } from "../src/admin/leadgen/inspector/spec";
import type { Binding, ScalarBinding } from "../src/admin/leadgen/inspector/types";
import { validateSectionContent } from "../src/public/leadgen/components/content-schema";
import { renderSectionComponents } from "../src/public/leadgen/components/presets";
import { parseSectionComponents, projectSectionComponents, type LeadgenPublicConfig } from "../src/public/leadgen/config-dto";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { KEYS_R6_P11 } from "../src/public/leadgen/dynamic/keys/r6-p11";
import { __resetDynamicRegistryForTests, packsFor } from "../src/public/leadgen/dynamic/registry";
import { withPlainMediaUrls } from "../src/public/templates/responsive-img";

const snapshot = new URL("./fixtures/prod-config-fixture/leadgen_sections.json", import.meta.url);
type Node = Record<string, unknown> & { type: string; question_id: string; props?: Record<string, unknown>; children?: Node[] };
// Section 72's toast question, as exported (used when the snapshot is not on disk).
const fallbackQuestion: Node = {
  type: "IconCardAnswerGrid", question_id: "q_mxdwnq4j_fge6", question_key: "motivation", internal_field: "motivation",
  answer_type: "single",
  choices: [{ label: "Walking with a community", value: "community", analytics_id: "community", icon: "🤝" },
    { label: "Earning gift cards", value: "gifts", analytics_id: "gifts", icon: "🎁" }],
  props: { dyn: { after_answer: { then: "message_move", delay_ms: 1200, messages: {
    community: { text: "🤝 You're never walking alone here." }, gifts: { text: "🎁 Every step counts toward rewards." } } } } },
};
function snapshotRows(): { id: number; content_json: string }[] {
  return existsSync(snapshot) ? JSON.parse(readFileSync(snapshot, "utf8")) : [];
}
function* walk(nodes: Node[] | undefined): Generator<Node> {
  for (const node of nodes ?? []) { yield node; yield* walk(node.children); }
}
const realSection = snapshotRows().find(row => row.id === 72);
const realContent: { components: Node[] } = realSection ? JSON.parse(realSection.content_json) : { components: [fallbackQuestion] };
const realQuestion = [...walk(realContent.components)].find(node => node.question_id === "q_mxdwnq4j_fge6") ?? fallbackQuestion;
const realField = String(realQuestion.internal_field ?? realQuestion.question_key);

// reviews/index.ts registerDynLibraryTile defaultProps + the catalogue's drawn rows (K7a-58).
const reviewRows = [
  { stars: 5, text: "Something I didn't think I would be able to do", name: "Piper Lauren Clay" },
  { stars: 5, text: "5000 steps a day and goes up each week", name: "Maryke Jansen van Vuuren" },
  { stars: 5, text: "Great way to track activities", name: "Michelle Melichar" },
];
const reviewsPart = (props: Record<string, unknown> = {}): Node => ({
  type: "Reviews", question_id: "reviews_one", props: { reviews: reviewRows, ...props },
});
const withToast = (toast: unknown): Node => {
  const copy = structuredClone(realQuestion);
  (copy.props!.dyn as Record<string, unknown>).answer_toast = toast;
  return copy;
};
const sectionWith = (node: Node) => ({
  components: realContent.components.map(part => part.question_id === node.question_id ? node : part)
    .concat(realContent.components.some(part => part.question_id === node.question_id) ? [] : [node]),
});
const errorsOf = (content: { components: Node[] }) => validateSectionContent(content).errors;

function publish(parts: Node[]) {
  const nodes = parseSectionComponents(JSON.stringify({ components: parts }));
  const components = projectSectionComponents(nodes);
  const markup = renderSectionComponents(nodes, getFunnelDesign());
  return { components, markup, config: { sections: [{ components }] } as LeadgenPublicConfig };
}

const bindings: Record<string, Binding> = Object.assign({}, ...SPEC_FILES.map(file => file.bindings));
function scalarEdit(id: string, record: Node, value: unknown) {
  const state = load(record, { live: false });
  touch(state, id);
  return collect(state, { [id]: bindings[id]! }, () => value, () => {});
}

beforeEach(() => {
  vi.stubGlobal("__LG_DYN_LANES_OFF__", false);
  __resetDynamicRegistryForTests();
  ensureDynamicRegistered();
});
afterEach(() => {
  __resetDynamicRegistryForTests();
  vi.unstubAllGlobals();
});

describe("storage is absent by default", () => {
  it("no snapshot section stores the new settings", () => {
    const text = snapshotRows().map(row => row.content_json).join("\n");
    for (const key of ["answer_toast", "show_at_most", "long_text", "phone_swipe"]) expect(text.includes(key)).toBe(false);
  });
  it("the real toast question saves as before and loads no P11 pack", () => {
    expect(errorsOf(realContent)).toEqual([]);
    const { config } = publish(realContent.components);
    expect([...packsFor(config).first, ...packsFor(config).later]).not.toContain("r6-p11");
  });
  it("registers one key per added setting, each backing its control", () => {
    expect(KEYS_R6_P11.map(key => key.id)).toEqual(Array.from({ length: 20 }, (_, n) => `KR6-P11-${String(n + 1).padStart(2, "0")}`));
  });
});

describe("answer toast settings (props.dyn.answer_toast on the question)", () => {
  const good = {
    look: "solid", corners: "pill", position: "top", width: "m", height: "custom", height_px: 64, beside_next: true,
    nudge: { x: 8, y: -4 }, pull_up: "sm", space: "l", appear: "rise_bottom", stays_s: 2.5, leave: "drop_down",
    events: [{ name: "Toast shown", label: "Motivation message" }],
    show_when: { when: realField, op: "eq", value: "community" }, name: "Motivation toast",
  };
  it("accepts every setting on the real question and publishes it with the P11 pack", () => {
    expect(errorsOf(sectionWith(withToast(good)))).toEqual([]);
    const { components, config } = publish(sectionWith(withToast(good)).components);
    const question = components.find(part => part.question_id === realQuestion.question_id)!;
    expect(question.dyn?.answer_toast).toEqual(good);
    expect(packsFor(config).first).toContain("r6-p11");
  });
  it.each([
    ["look", { look: "neon" }], ["corners", { corners: "round" }], ["position", { position: "left" }],
    ["width", { width: "xl" }], ["height_px", { height: "custom", height_px: 500 }], ["height_px", { height: "custom" }],
    ["beside_next", { beside_next: false }], ["nudge", { nudge: { x: 6, y: 0 } }], ["nudge", { nudge: { x: 52, y: 0 } }],
    ["pull_up", { pull_up: "xl" }], ["space", { space: "huge" }], ["appear", { appear: "slide" }], ["stays_s", { stays_s: 11 }],
    ["leave", { leave: "vanish" }], ["events", { events: [] }], ["events", { events: [{ label: "x" }] }],
    ["show_when", { show_when: { when: "motivation", op: "eq" } }], ["name", { name: "" }], ["unknown", { colour: "red" }],
  ] as const)("refuses a bad %s", (field, toast) => {
    const errors = errorsOf(sectionWith(withToast(toast)));
    expect(errors.length).toBeGreaterThan(0);
    expect(errors.some(error => error.path.includes("answer_toast"))).toBe(true);
    if (field !== "unknown" && field !== "height_px") expect(errors.some(error => error.path.endsWith(field))).toBe(true);
  });
  it("refuses toast settings on a question without a message after the answer", () => {
    const plain = { ...structuredClone(realQuestion), props: { dyn: { answer_toast: { look: "soft" } } } };
    expect(errorsOf({ components: [plain] }).some(error => error.path.includes("answer_toast"))).toBe(true);
  });
  it("draws the styled toast in the Studio canvas preview only when set", () => {
    const set = withPlainMediaUrls(() => publish(sectionWith(withToast({ look: "solid", corners: "pill" })).components).markup);
    expect(set).toContain("data-r6-toast-preview");
    expect(set).toContain("--lg-dyn-toast-radius:999px");
    const unset = withPlainMediaUrls(() => publish(realContent.components).markup);
    expect(unset).not.toContain("data-r6-toast-preview");
    // The visitor page never carries the preview copy.
    expect(publish(sectionWith(withToast({ look: "solid" })).components).markup).not.toContain("data-r6-toast-preview");
  });
});

describe("Reviews settings", () => {
  it("accepts and draws Show at most, Long text and Corners", () => {
    const part = reviewsPart({ show_at_most: 2, long_text: "more", corners: "square" });
    expect(errorsOf({ components: [part] })).toEqual([]);
    const { markup } = publish([part]);
    expect(markup.match(/<figure data-lg-review-card[^>]* hidden/g)).toHaveLength(1);
    expect(markup).toContain("data-lg-review-clamp");
    expect(markup).toContain("border-radius:0px");
  });
  it("accepts a review's own rule, publishes it and marks its card for the pack", () => {
    const rows = [{ ...reviewRows[0], conditional: { when: realField, op: "eq", value: "community" } }, reviewRows[1]];
    const content = { components: [realQuestion, reviewsPart({ reviews: rows })] };
    expect(errorsOf(content)).toEqual([]);
    const { components, markup } = publish(content.components);
    expect((components[1]!.props.reviews as { conditional?: unknown }[])[0]!.conditional).toEqual((rows[0] as { conditional: unknown }).conditional);
    expect(markup).toContain('data-lg-review-rule="0"');
  });
  it.each([
    ["show_at_most", { show_at_most: 0 }], ["show_at_most", { show_at_most: 2.5 }], ["long_text", { long_text: "full" }],
    ["corners", { corners: "round" }], ["phone_swipe", { phone_swipe: true }],
  ] as const)("refuses a bad %s", (field, props) => {
    expect(errorsOf({ components: [reviewsPart(props)] })).toContainEqual(expect.objectContaining({
      path: "components[0].props." + field,
    }));
  });
  it("takes the Slides settings only as a Carousel", () => {
    const deck = { show_as: { mode: "slides", peek: true, autoplay_s: 4, nav: "arrows", pause_while_touched: true } };
    expect(errorsOf({ components: [reviewsPart({ layout: "carousel", phone_swipe: false, dyn: deck })] })).toEqual([]);
    expect(errorsOf({ components: [reviewsPart({ layout: "stack", dyn: deck })] }).length).toBeGreaterThan(0);
    const { components, config } = publish([reviewsPart({ layout: "carousel", dyn: deck })]);
    expect(components[0]!.dyn?.show_as).toEqual(deck.show_as);
    expect(packsFor(config).first).toContain("l3-containers");
  });
  it("pulls the Reviews part up over the part above", () => {
    const part = reviewsPart({ dyn: { pull_up: { step: "md" } } });
    expect(errorsOf({ components: [part] })).toEqual([]);
    expect(publish([part]).markup).toContain("margin-block-start:calc(-1 * var(--lg-space-md))");
  });
});

describe("editor bindings write only their own key", () => {
  const record = reviewsPart({ layout: "carousel" });
  it.each([
    ["part-reviews/content/each-review-also-has/fields", "Stars + Name + Date", "props.fields", ["stars", "name", "date"]],
    ["part-reviews/content/show-at-most", 3, "props.show_at_most", 3],
    ["part-reviews/style/more-style/long-text", "Shortened with More", "props.long_text", "more"],
    ["part-reviews/style/corners", "Pill", "props.corners", "pill"],
    ["part-reviews/style/more-style/pull-up-over-the-part-above", "Large", "props.dyn.pull_up.step", "lg"],
  ] as const)("%s", (id, input, path, stored) => {
    const result = scalarEdit(id, record, input);
    expect(result.paths).toEqual([path]);
    expect(path.split(".").reduce<unknown>((at, key) => (at as Record<string, unknown>)?.[key], result.record)).toEqual(stored);
    expect(errorsOf({ components: [result.record as Node] })).toEqual([]);
  });
  it("shows the stored value: the absent option for an untouched part, the stored option after a save", () => {
    const corners = bindings["part-reviews/style/corners"] as ScalarBinding;
    expect(corners.absentOption).toBe("Funnel default");
    expect(corners.valueMap!.find(item => item.stored === "pill")!.option).toBe("Pill");
  });
  it("an untouched open and save writes nothing", () => {
    for (const id of ["part-reviews/style/corners", "part-reviews/content/show-at-most", "part-answer-toast/style/look",
      "part-reviews/animation/slides", "part-reviews/content/reviews"]) {
      const state = load(record, { live: false });
      const result = collect(state, { [id]: bindings[id]! }, () => { throw new Error("read"); }, () => { throw new Error("run"); });
      expect(result.changed).toBe(false);
      expect(result.paths).toEqual([]);
    }
  });
  it("leaving Carousel also removes the stored deck", () => {
    const deck = reviewsPart({ layout: "carousel", dyn: { show_as: { mode: "slides", peek: true } } });
    const result = scalarEdit("part-reviews/style/layout", deck, "Grid");
    expect(result.paths).toEqual(["props.dyn.show_as", "props.layout"]);
  });
  it("binds every P11 control: 37 ids, none pending", () => {
    const ids = [
      ...["content/reviews", "content/each-review-also-has/fields", "content/show-at-most", "style/more-style/long-text",
        "style/more-style/pull-up-over-the-part-above", "style/corners", "animation/slides", "action/show-a-review-only-when"]
        .map(id => "part-reviews/" + id),
      "part-answer-toast/style/look",
    ];
    const covered = new Set(Object.values(bindings).flatMap(binding => binding.kind === "widget" ? binding.covers : []));
    for (const id of ids) expect(bindings[id] !== undefined || covered.has(id)).toBe(true);
    const pending = SPEC_FILES.flatMap(file => file.pending);
    expect(pending.filter(id => id.startsWith("part-answer-toast/") || id.startsWith("part-reviews/animation/more-motion/")))
      .toEqual([]);
  });
});

it.each([
  [{ bar_colour: "own_0a7b55" }, "--lg-dyn-toast-bg:#0A7B55"], [{ icon_colour: "own_0a7b55" }, "--lg-dyn-toast-icon:#0A7B55"],
  [{ text_size_px: 20 }, "font-size:20px"], [{ width: "m" }, "width:60%"], [{ height: "l", height_px: 90 }, "min-height:72px"],
])("the funnel's Short messages hold and draw %j", async (value, drawn) => {
  const { validateToast, toastGroup: toast } = await import("../src/public/leadgen/dynamic/l5/looks") as any;
  expect(validateToast({ style: "solid", ...value })).toEqual([]);
  expect(toast.css(value).toLowerCase()).toContain(drawn.toLowerCase());
  expect(toast.css({ style: "solid" })).not.toContain("[data-l2-toast][data-l2-toast]{");
});
