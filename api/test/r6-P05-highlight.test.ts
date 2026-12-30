import { existsSync, readFileSync } from "node:fs";
import { runInNewContext, Script } from "node:vm";
import { describe, afterAll, expect, it, vi } from "vitest";
import { generate } from "../scripts/dyn-look/map-gen/generate";
import { NUMBER_SIZE_PX } from "../src/admin/leadgen/inspector/spec/content/part-highlight";
import { partLookEdits, partReadBack, partWithoutEchoes, writePartEdits } from "../src/public/leadgen/look/write-through";
import { dynInspectorGroups, dynLibraryTiles } from "../src/admin/leadgen/dynamic/slots";
import { inspectorClientScript, renderInspectorV2 } from "../src/admin/leadgen/inspector/engine";
import { PENDING_CONTROLS } from "../src/admin/leadgen/inspector/spec/pending";
import { validateSectionContent } from "../src/public/leadgen/components/content-schema";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { savedParts } from "./helpers/catalogue-saved-parts";
import { miniDocument, type MiniNode } from "./helpers/mini-dom";

vi.hoisted(() => { vi.stubGlobal("__LG_DYN_LANES_OFF__", false); });
afterAll(() => vi.unstubAllGlobals());
ensureDynamicRegistered();

const sectionId = "lgs_01M99DK0D4WYCZG2FNCPZHWEQ2";
const inspector = new Script(inspectorClientScript() + "\nwindow.__LG_INSPECTOR__");
function inspectorHtml(quoteId: number | null) {
  return '<html><head></head><body data-section-public-id="' + sectionId + '"><aside id="lg-studio-inspector"></aside>' +
    renderInspectorV2({ live: true, sectionPublicId: sectionId, quoteId }, { entries: ["part-highlight"] }) + '</body></html>';
}
const withFunnel = inspectorHtml(16), fromSections = inspectorHtml(null);
const snapshot = new URL("./fixtures/prod-config-fixture/leadgen_sections.json", import.meta.url);
// The snapshot predates BigNumber. Insert the actual library part after Walk 13's saved question.
const savedContent = existsSync(snapshot)
  ? JSON.parse(readFileSync(snapshot, "utf8")).find((row: { public_id: string }) => row.public_id === sectionId).content_json
  : '{"components":[{"type":"QuestionHeadline","question_id":"q_bound_headline","bind":"section_headline"},{"type":"Subheadline","question_id":"q_bound_subheadline","bind":"section_subheadline"},{"internal_field":"heightCm","answer_type":"number","type":"NumberInputQuestion","question_id":"q_mxdwn3xs_iijc","props":{"label":"Height","min":100,"max":250,"dyn":{"units":{"pair":"cm_ftin","start":"b"},"number_look":{"look":"big"},"choice_look":{"label":"hidden"}}},"required":true},{"type":"ContinueButton","question_id":"q_mxdwn572_dfdd"}]}';

type Part = { type: string; question_id: string; props: Record<string, any>; children?: Part[] };
const tile = { label: "Current height", value: "{{v:h}} cm", icon: "★", spans: { h: { var: "answer:heightCm", format: "whole" } }, rule: { when: "heightCm", op: "gt", value: 140 } };
const stat = (props: Record<string, unknown> = {}): Part => ({
  type: "BigNumber", question_id: "height_summary",
  props: { ...structuredClone(dynLibraryTiles().find(item => item.defaultType === "BigNumber")!.defaultProps), label: "Height summary", ...props },
});
function rejects(props: Record<string, unknown>) {
  const section = JSON.parse(savedContent);
  section.components.splice(3, 0, stat(props));
  expect(validateSectionContent(section).errors).not.toEqual([]);
}
const base = "part-highlight/";
const formats = { number: { var: "answer:heightCm", format: "dec1" }, number_mode: "range", number_to: { var: "answer:heightCm", format: "whole" } };
const catalog = { groups: [{ group: "Answers", items: [{ id: "answer:heightCm", label: "Height" }, { id: "ready:age", label: "Age" }] }], answers: [{ id: "answer:heightCm", label: "Height", kind: "number", type: "number" }],
  ready: [{ id: "ready:age", label: "Age", kind: "number", type: "number" }], settings: { timers: [], calcs: [] },
  rule_fields: [{ internal_field: "heightCm", label: "Height", type: "number", choices: [] }] };

function open(node: Part, options: { sectionsList?: boolean; fetch?: (url: string) => Promise<Response> } = {}) {
  const content: { components: Part[] } = JSON.parse(savedContent);
  content.components.splice(3, 0, node);
  const document = miniDocument(options.sectionsList ? fromSections : withFunnel);
  const groups: Record<string, object> = {};
  const window = { addEventListener() {}, __LG_STUDIO_DYN__: { _groups: groups, group(name: string, group: object) { groups[name] = group; } } };
  let next = 0;
  function findRef(qid: string, list = content.components, parent: Part | null = null, depth = 1): any {
    for (const [index, item] of list.entries()) {
      if (item.question_id === qid) return { node: item, list, index, parent, depth };
      if (item.children) {
        const hit = findRef(qid, item.children, item, depth + 1);
        if (hit) return hit;
      }
    }
    return null;
  }
  const scope = { document, window, selectedNode: () => node, findRef, MAX_DEPTH: 4, newQuestionId: () => "new_stat_" + (++next),
    URL, URLSearchParams, Event, setTimeout, clearTimeout, fetch: options.fetch ?? (async () => Response.json(catalog)) };
  const group = dynInspectorGroups().find(item => item.key === "count_up")!;
  runInNewContext("(function(){" + group.script + "})();", scope);
  const client = inspector.runInNewContext(scope);
  // No whole-funnel look destinations in this part-only fixture.
  client.lookFunnels = async () => [];
  client.studio = { selected: () => node, state: () => ({ public_id: sectionId, content }), on() {},
    select: () => client.select(node), afterModelChange: vi.fn() };
  client.select(node);
  runInNewContext(document.querySelector("script[data-insp-display]")!.textContent, scope);
  const field = (id: string) => document.querySelector('[data-insp-control="' + base + id + '"]')!;
  function control(id: string, selector: string) {
    const element = field(id).querySelector(selector);
    expect(element, id + " " + selector).toBeTruthy();
    return element!;
  }
  function get(id: string, label: string) { return control(id, '[aria-label="' + label + '"]'); }
  function press(id: string, label: string) { control(id, '[data-insp-option="' + label + '"]').click(); }
  function enter(input: MiniNode, value: string) {
    input.value = value;
    input.fire(input.tagName === "SELECT" ? "change" : "input");
  }
  function saved() { return client.collect(node).record.props; }
  function valid() { expect(validateSectionContent(content).errors).toEqual([]); }
  return { client, node, content, field, control, get, press, enter, saved, valid };
}

const styleCases = [
  ["number-size", "number_size", "extra_large", "Extra large", "Large", "large"],
  ["number-weight", "number_weight", "regular", "Regular", "Bold", "bold"],
  ["number-weight", "number_weight", "semi_bold", "Semi-bold", "Black", "black"],
  ["number-weight", "number_weight", "black", "Black", "Extra bold", "extra_bold"],
  ["label-position", "label_position", "above", "Above the number", "Beside it", "beside"],
  ["tile-labels", "tile_labels", "caps_spaced", "CAPITALS, spaced", "Aa", "normal"],
  ["number-colour", "number_colour", "accent", "accent", "success", "success"],
] as const;
it.each(styleCases)("reads, edits and validates %s alone on the Walk 13 stat", (suffix, key, value, displayed, choice, expected) => {
  const id = "style/" + suffix;
  const style = { [key]: value };
  const node = stat({ dyn: { highlight_style: style, count_up: { seconds: 2 } } });
  const ui = open(node);
  expect(PENDING_CONTROLS[base + id]).toBeUndefined();
  expect(ui.client.seedNewPart("BigNumber").dyn?.highlight_style).toBeUndefined();
  expect(ui.client.changes()).toEqual([]);
  expect(JSON.stringify(ui.client.collect(node).record)).toBe(JSON.stringify(node));
  if (key === "number_colour") {
    const select = ui.control(id, "select");
    expect(select.value).toBe(displayed);
    ui.enter(select, choice);
  } else {
    expect(ui.control(id, '[data-insp-option="' + displayed + '"]').getAttribute("aria-pressed")).toBe("true");
    ui.press(id, choice);
  }
  const props = ui.saved();
  expect(props).toEqual({ ...node.props, dyn: { ...node.props.dyn, highlight_style: { [key]: expected } } });
  node.props = props;
  ui.valid();
  node.props.dyn.highlight_style[key] = "invalid";
  expect(validateSectionContent(ui.content).errors).not.toEqual([]);
});

it("reads a saved range, edits its far endpoint, and clears only that endpoint when choosing One number", () => {
  rejects({ number_mode: "interval" });
  rejects({ number_mode: "range", number_to: { num: "185" } });
  const node = stat({ ...formats, number_to: { num: 185 } });
  const ui = open(node), id = "content/number";
  expect(PENDING_CONTROLS[base + id]).toBeUndefined();
  const far = ui.get(id, "End of range");
  expect(far.value).toBe("185");
  expect(ui.client.changes()).toEqual([]);
  ui.enter(far, "199");
  expect(ui.saved()).toEqual({ ...node.props, number_to: { num: 199 } });
  ui.press(id, "One number");
  const { number_to, ...kept } = node.props;
  expect(number_to).toBeDefined();
  expect(ui.saved()).toEqual({ ...kept, number_mode: "one" });
});

it("picks a funnel value for the selected endpoint and retains its format", async () => {
  rejects({ number: { var: "not-a-variable" } });
  const node = stat(formats), ui = open(node), id = "content/or-a-value";
  expect(PENDING_CONTROLS[base + id]).toBeUndefined();
  ui.enter(ui.get(id, "Range endpoint"), "number_to");
  const choose = ui.field(id).querySelectorAll("button").find(b => b.textContent === "+ Value")!;
  choose.click();
  const select = ui.get(id, "Use a value");
  await vi.waitFor(() => expect(select.querySelector('option[value="ready:age"]')).toBeTruthy());
  expect(select.value).toBe("answer:heightCm");
  expect(ui.client.changes()).toEqual([]);
  ui.enter(select, "ready:age");
  expect(ui.saved()).toEqual({ ...node.props, number_to: { var: "ready:age", format: "whole" } });
});

it("keeps a placed funnel's cutoff and includes funnel-wide answers from a rule-only pop-up owner", async () => {
  const node = stat();
  const fetch = vi.fn(async (url: string) => {
    if (url.endsWith("/usage")) return Response.json({ usage: {
      variants: [{ quote_id: 16, quote_public_id: "lgq_placed", position: 4 }],
      rules: [{ link: "/admin/leadgen/quotes/lgq_rule/edit" }],
    } });
    const params = new URL(url, "http://localhost").searchParams;
    const scoped = params.get("section_id") === sectionId && params.get("before") === node.question_id;
    const items = params.get("quote_id") === "lgq_placed" && scoped ? [{ id: "answer:heightCm", label: "Height" }]
      : params.get("quote_id") === "lgq_rule" && !params.has("section_id") && !params.has("before")
        ? [{ id: "answer:goal", label: "Goal weight" }] : [];
    return Response.json({ ...catalog, groups: [{ group: "Answers", items }] });
  });
  const ui = open(node, { sectionsList: true, fetch }), id = "content/or-a-value";
  ui.get(id, "+ Value").click();
  const picker = ui.get(id, "Use a value");
  await vi.waitFor(() => expect(picker.querySelectorAll("option").map(option => option.value))
    .toEqual(expect.arrayContaining(["answer:heightCm", "answer:goal"])));
  expect(ui.client.changes()).toEqual([]);
  ui.enter(picker, "answer:goal");
  expect(ui.saved()).toEqual({ ...node.props, number: { var: "answer:goal" } });
});

it("changes only the format of the selected variable and leaves a typed number untouched", () => {
  rejects({ number: { var: "answer:heightCm", format: "malformed" } });
  const node = stat(formats), ui = open(node), id = "content/written-as";
  expect(PENDING_CONTROLS[base + id]).toBeUndefined();
  const select = ui.control(id, "select");
  expect(select.value).toBe("dec1");
  expect(ui.client.changes()).toEqual([]);
  ui.enter(select, "dec2");
  expect(ui.saved()).toEqual({ ...node.props, number: { var: "answer:heightCm", format: "dec2" } });
  expect(open(stat()).control(id, "select").disabled).toBe(true);
});

it("groups existing and new stat numbers horizontally and preserves the selected stat", async () => {
  const node = stat(formats), ui = open(node), id = "content/several-stats";
  expect(PENDING_CONTROLS[base + id]).toBeUndefined();
  expect(ui.control(id, '[data-insp-option="One"]').getAttribute("aria-pressed")).toBe("true");
  expect(ui.client.changes()).toEqual([]);
  ui.press(id, "Three side by side");
  const group = ui.content.components[3]!;
  expect(group).toMatchObject({ type: "Stack", props: { direction: "horizontal" } });
  expect(group.children![0]).toBe(node);
  expect(group.children!.map(c => c.props.number)).toEqual([formats.number, { num: 150 }, { num: 150 }]);
  expect(new Set(group.children!.map(c => c.question_id)).size).toBe(3);
  ui.valid();
  const drawn = await savedParts([group]);
  expect(drawn.html).toContain("horizontal");
  expect(drawn.html.match(/data-lg-dyn="BigNumber"/g)).toHaveLength(3);
  group.props.direction = "diagonal";
  expect(validateSectionContent(ui.content).errors).not.toEqual([]);
  group.props.direction = "horizontal";
  ui.client.select(node);
  expect(ui.control(id, '[data-insp-option="Three side by side"]').getAttribute("aria-pressed")).toBe("true");
  group.children![1]!.props.label = "Current";
  group.children![2]!.props.label = "Goal";
  ui.press(id, "One");
  expect(ui.content.components.flatMap(c => c.children ?? [c]).filter(c => c.type === "BigNumber")).toHaveLength(3);
});

it("preserves absent storage and the original range after reversing edits", () => {
  const ui = open(stat());
  ui.press("style/number-size", "Large");
  ui.press("style/number-size", "Huge");
  ui.press("content/number", "A range (from – to)");
  ui.press("content/number", "One number");
  expect(ui.saved()).toEqual(ui.node.props);

  const range = open(stat(formats));
  range.press("content/number", "One number");
  range.press("content/number", "A range (from – to)");
  expect(range.saved()).toEqual(range.node.props);
});

it("reverses an unsaved stat insertion exactly and preserves the selected part's placement", () => {
  const node = Object.assign(stat(formats), { layout: { width: "m", align: "end" } });
  const ui = open(node), before = JSON.stringify(ui.content);
  ui.press("content/several-stats", "Three side by side");
  expect(node.layout).toEqual({ width: "m", align: "end" });
  ui.press("content/several-stats", "One");
  expect(JSON.stringify(ui.content)).toBe(before);
});

it("opens the shared rule builder with actual funnel and visitor choices, then commits its own tile", async () => {
  const node = stat({ tiles_under_number: [structuredClone(tile), { label: "Goal", value: "180" }] });
  const fetch = vi.fn(async (url: string) => {
    if (url.endsWith("/usage")) return Response.json({ usage: { variants: [{ quote_public_id: "lgq_first" }, { quote_public_id: "lgq_second" }], rules: [] } });
    if (!url.includes("/l12/flow")) return Response.json(catalog);
    const choices = url.endsWith("lgq_first") ? ["Current"] : ["Current", "Goal"];
    return Response.json({ rule_fields: [...catalog.rule_fields, { group: "question", internal_field: "stage", label: "Stage",
      choices: choices.map(label => ({ label, value: label.toLowerCase() })),
      stored_choices: choices.map(label => ({ label, stored: label.toLowerCase() })) }] });
  });
  const ui = open(node, { sectionsList: true, fetch }), id = "action/show-a-tile-only-when";
  ui.get(id, "Set condition for tile 2").click();
  await vi.waitFor(() => expect(ui.field(id).querySelector("[data-l7-cond-done]")).toBeTruthy());
  const box = ui.field(id).querySelector("#lg-l7-cond")!;
  expect(box.hidden).toBe(false);
  if (!box.querySelector(".lg-rb-field")) box.querySelectorAll("button").find(b => /add condition/i.test(b.textContent))!.click();
  const fields = box.querySelector(".lg-rb-field")!;
  expect(fields.querySelectorAll("option").map(o => o.textContent)).toEqual(expect.arrayContaining(["Height", "Device", "Stage"]));
  expect(ui.client.changes()).toEqual([]);
  ui.enter(fields, "stage");
  const answer = box.querySelector(".lg-rb-answer")!;
  expect(answer.querySelectorAll("option").filter(o => o.textContent === "Current")).toHaveLength(1);
  ui.enter(answer, answer.querySelectorAll("option").find(o => o.textContent === "Goal")!.value);
  box.querySelector("[data-l7-cond-done]")!.click();
  expect(ui.saved().tiles_under_number).toEqual([tile, { label: "Goal", value: "180", rule: { when: "stage", op: "eq", value: "goal" } }]);
});

it("edits a named tile field without dropping its picked spans, rule, or other tiles", () => {
  rejects({ tiles_under_number: [{ label: "Goal", value: [] }] });
  const node = stat({ tiles_under_number: [structuredClone(tile), { label: "Goal", value: "180" }] });
  const ui = open(node), id = "content/tiles-under-the-number";
  expect(PENDING_CONTROLS[base + id]).toBeUndefined();
  const input = ui.get(id, "Tile 1 label");
  expect(input.value).toBe(tile.label);
  expect(ui.client.changes()).toEqual([]);
  ui.enter(input, "Your height");
  expect(ui.saved()).toEqual({ ...node.props, tiles_under_number: [{ ...tile, label: "Your height" }, node.props.tiles_under_number[1]] });
});

it("shows the saved rule for its own tile and removes only that rule", () => {
  rejects({ tiles_under_number: [{ ...tile, rule: { when: "heightCm", op: "unknown" } }] });
  const node = stat({ tiles_under_number: [structuredClone(tile), { label: "Goal", value: "180" }] });
  const ui = open(node), id = "action/show-a-tile-only-when";
  expect(PENDING_CONTROLS[base + id]).toBeUndefined();
  expect(ui.field(id).textContent).toContain("Current height");
  expect(ui.client.changes()).toEqual([]);
  ui.get(id, "Clear condition for tile 1").click();
  const { rule, ...unconditional } = tile;
  expect(rule).toBeDefined();
  expect(ui.saved()).toEqual({ ...node.props, tiles_under_number: [unconditional, node.props.tiles_under_number[1]] });
});

it("shows Speed only as an effective edit on an enabled shared count-up", () => {
  rejects({ dyn: { count_up: { speed: "instant" } } });
  const node = stat({ dyn: { count_up: { speed: "steady", from: 12, seconds: 2 } } });
  const ui = open(node), id = "animation/speed";
  expect(PENDING_CONTROLS[base + id]).toBeUndefined();
  expect(ui.control(id, '[data-insp-option="Steady"]').getAttribute("aria-pressed")).toBe("true");
  expect(ui.client.changes()).toEqual([]);
  ui.press(id, "Slows at the end");
  expect(ui.saved()).toEqual({ ...node.props, dyn: { count_up: { from: 12, seconds: 2, speed: "slows_end" } } });
  const off = open(stat());
  expect(off.control(id, '[data-insp-option="Steady"]').disabled).toBe(true);
  expect(off.saved().dyn).toBeUndefined();
});

it("Tiles appear reads absent as All at once, writes only its own key, and All at once also clears the gap", () => {
  rejects({ dyn: { highlight_style: { tiles_appear: "together" } } });
  rejects({ dyn: { highlight_style: { tile_gap_s: 0.25 } } });
  const id = "animation/tiles-appear", gapId = "animation/gap-between-tiles";
  expect(PENDING_CONTROLS[base + id]).toBeUndefined();
  const fresh = stat(), first = open(fresh);
  expect(first.client.seedNewPart("BigNumber").dyn?.highlight_style).toBeUndefined();
  expect(first.control(id, '[data-insp-option="All at once"]').getAttribute("aria-pressed")).toBe("true");
  expect(first.client.changes()).toEqual([]);
  expect(JSON.stringify(first.client.collect(fresh).record)).toBe(JSON.stringify(fresh));
  first.press(id, "One by one");
  expect(first.saved()).toEqual({ ...fresh.props, dyn: { highlight_style: { tiles_appear: "one_by_one" } } });
  const node = stat({ dyn: { highlight_style: { tiles_appear: "one_by_one", tile_gap_s: 0.6, number_size: "huge" }, count_up: { from: 3 } } });
  const ui = open(node);
  expect(ui.control(id, '[data-insp-option="One by one"]').getAttribute("aria-pressed")).toBe("true");
  expect(ui.control(gapId, "input").value).toBe("0.6");
  ui.press(id, "All at once");
  expect(ui.saved()).toEqual({ ...node.props, dyn: { highlight_style: { number_size: "huge" }, count_up: { from: 3 } } });
});

it("Gap between tiles shows the drawn 0.15, writes only its own key and validates its range", () => {
  const id = "animation/gap-between-tiles";
  expect(PENDING_CONTROLS[base + id]).toBeUndefined();
  const node = stat({ dyn: { highlight_style: { tiles_appear: "one_by_one" } } });
  const ui = open(node);
  const gap = ui.control(id, "input");
  expect(gap.value).toBe("0.15");
  expect(ui.client.changes()).toEqual([]);
  ui.enter(gap, "0.4");
  expect(ui.saved()).toEqual({ ...node.props, dyn: { highlight_style: { tiles_appear: "one_by_one", tile_gap_s: 0.4 } } });
  node.props = ui.saved();
  ui.valid();
  node.props.dyn.highlight_style.tile_gap_s = 9;
  expect(validateSectionContent(ui.content).errors).not.toEqual([]);
});

describe("a named number size and a typed exact one: the last size given wins", () => {
  const sized = (style: Record<string, unknown>) => open(stat({ dyn: { highlight_style: style } }));
  const exact = (ui: ReturnType<typeof open>) => ui.control("style/exact-number-size", "input");
  it.each([["Huge", "huge"], ["Large", "large"]])("pressing %s takes the typed size away", (label, stored) => {
    const ui = sized({ number_size: "extra_large", number_size_px: 22, number_weight: "black" });
    expect(exact(ui).value).toBe("22");
    ui.press("style/number-size", label);
    expect(ui.saved().dyn.highlight_style).toEqual({ number_size: stored, number_weight: "black" });
  });
  it("also the size that is marked already: while a size is typed it is not what the page draws", () => {
    const ui = sized({ number_size: "large", number_size_px: 22 });
    ui.press("style/number-size", "Large");
    expect(ui.saved().dyn.highlight_style).toEqual({ number_size: "large" });
  });
  it("the box is empty at once", () => {
    const ui = sized({ number_size: "large", number_size_px: 22 });
    ui.press("style/number-size", "Huge");
    expect(exact(ui).value).toBe("");
  });
  it("a size typed after the press is kept, and the part is valid", () => {
    const ui = sized({ number_size: "large", number_size_px: 22 });
    ui.press("style/number-size", "Huge");
    ui.enter(exact(ui), "72");
    const style = ui.saved().dyn.highlight_style;
    expect(style).toEqual({ number_size_px: 72 });
    expect(style).not.toHaveProperty("number_size");
    ui.valid();
  });
  it("typed, pressed, typed again: the last one typed is kept", () => {
    const ui = sized({ number_size: "large" });
    ui.enter(exact(ui), "30");
    ui.press("style/number-size", "Huge");
    expect(exact(ui).value).toBe("");
    expect(ui.saved().dyn.highlight_style).toEqual({ number_size: "huge" });
    ui.enter(exact(ui), "72");
    const style = ui.saved().dyn.highlight_style;
    expect(style).toEqual({ number_size_px: 72 });
    expect(style).not.toHaveProperty("number_size");
  });
  it("without a typed size a press writes what it did before", () => {
    const ui = sized({ number_size: "large" });
    ui.press("style/number-size", "Huge");
    expect(ui.saved().dyn.highlight_style).toEqual({ number_size: "huge" });
  });

  // The part as the read-back shows it once the size is a look: button and box name one value.
  describe("stored as a look", () => {
    const { rows } = generate(true);
    function looked(px: number) {
      const stored = { components: [{ ...stat(), look: { big_number: { "text.size": px } } }] };
      const ui = open(structuredClone((partReadBack(stored, rows) as typeof stored).components[0]!));
      const size = () => {
        const sent = { components: [ui.client.collect(ui.node).record] };
        const edits = partLookEdits(stored, sent, rows, true);
        const after = writePartEdits(partWithoutEchoes(stored, sent, rows), edits, rows) as any;
        return after.components[0].look?.big_number?.["text.size"];
      };
      return { ui, size };
    }
    it("the sizes in px are the rule's", () => {
      const row = rows.find(r => r.control === base + "style/number-size")!;
      expect(NUMBER_SIZE_PX).toEqual(Object.fromEntries(Object.entries(row.options).map(([name, look]) => [name, look["text.size"]])));
    });
    it.each([[48, "Large", 32], [48, "Huge", 48], [32, "Huge", 48], [72, "Large", 32], [72, "Huge", 48]])("%i px, pressed %s: %i px in the box and stored", (px, label, want) => {
      const { ui, size } = looked(px);
      ui.press("style/number-size", label);
      expect(exact(ui).value).toBe(String(want));
      expect(size()).toBe(want);
    });
    it.each([["Large", 32], ["Huge", 48]])("typed 30, then pressed %s, then typed 72", (label, want) => {
      const { ui, size } = looked(48);
      ui.enter(exact(ui), "30");
      expect(size()).toBe(30);
      ui.press("style/number-size", label);
      expect(size()).toBe(want);
      ui.enter(exact(ui), "72");
      expect(size()).toBe(72);
    });
    it("emptying the box takes the size away, opening the part changes nothing", () => {
      const { ui, size } = looked(48);
      expect(size()).toBe(48);
      ui.enter(exact(ui), "");
      expect(size()).toBeUndefined();
    });
  });
});

// Every pair of steps, with and without leaving the part in between, not chosen ones: chosen ones missed that a size
// typed back to the opened one was lost. (All sequences of three were run once, 24 Dec: the same result.)
describe("number size: after any short sequence the part has the size given last", () => {
  const landed = generate(true).rows, path = "style/number-size", px: Record<string, number> = NUMBER_SIZE_PX;
  const names = { Large: "large", "Extra large": "extra_large", Huge: "huge" };
  type Start = { style?: Record<string, unknown>; look?: number; rows: typeof landed | null };
  const starts: [string, Start][] = [
    ...[{}, { number_size: "large", number_size_px: 22 }].flatMap(style =>
      [["fields", null], ["fields, rules landed", landed]].map(([how, rows]) => [`${how} ${JSON.stringify(style)}`, { style, rows }] as [string, Start])),
    ...[40, 48].map(look => [`look ${look}`, { look, rows: landed }] as [string, Start]),
  ];
  function outcome(start: Start, steps: string[]) {
    const stored = { components: [{ ...stat(start.style && Object.keys(start.style).length ? { dyn: { highlight_style: start.style } } : {}),
      ...(start.look && { look: { big_number: { "text.size": start.look } } }) }] };
    const shown = start.rows ? partReadBack(stored, start.rows) as typeof stored : stored;
    const ui = open(structuredClone(shown.components[0]!));
    const box = () => ui.control("style/exact-number-size", "input");
    let named = start.style?.number_size as string | undefined;
    let typedExact = false;
    let want: number | undefined = start.look ?? (start.style?.number_size_px as number | undefined) ?? (named ? px[named] : undefined);
    for (const step of steps) {
      if (step === "leave") {
        Object.assign(ui.node, ui.client.collect(ui.node).record);
        ui.client.select(ui.node);
        // T430.md:20–21 — saving a typed size drops the name. Leaving untouched keeps the original pair.
        if (typedExact) named = undefined;
        continue;
      }
      typedExact = false;
      if (step === "reset") { ui.field("style/look-for-the-whole-funnel").querySelector("[data-m02-reset]")!.click(); named = want = undefined; }
      else if (step === "empty") { ui.enter(box(), ""); want = start.look ? undefined : named ? px[named] : undefined; }
      else if (step in names) { ui.press(path, step); named = names[step as keyof typeof names]; want = px[named]; }
      else { ui.enter(box(), step); want = Number(step); typedExact = true; }
    }
    const sent = { components: [ui.client.collect(ui.node).record] } as any;
    const after = (start.rows ? writePartEdits(partWithoutEchoes(stored, sent, start.rows), partLookEdits(stored, sent, start.rows, true), start.rows) : sent) as any;
    const part = after.components[0], style = part.props.dyn?.highlight_style ?? {};
    if (steps.at(-1)! in names && start.look) expect(box().value, steps.join(" > ")).toBe(String(want));
    return { got: part.look?.big_number?.["text.size"] ?? style.number_size_px ?? px[style.number_size] ?? 48, want: want ?? 48 };
  }
  // Not this editor's to repair. Each is an expected failure below, so its repair turns that case red.
  const known: [string, string, string][] = [
    ["S0-0033, the save: the opened size beside a new name counts as unchanged", 'fields, rules landed {"number_size":"large","number_size_px":22}', "Huge > leave > 22"],
    ["S0-0035 (4), the save: after a reset the opened size typed again counts as unchanged", "look 40", "reset > 40"],
    ["S0-0035 (4), the same after leaving the part", "look 40", "reset > leave > 40"],
  ];
  it.each(starts)("%s", (name, start) => {
    const opened = String(start.look ?? start.style?.number_size_px ?? 26);
    // Extra large is the opened size of look 40: a size lost after a reset only shows on one that is not the default.
    const steps = ["Large", ...(start.look ? ["Extra large"] : []), "Huge", opened, "60", "empty", "leave", "reset"];
    const wrong: string[] = [];
    for (const a of steps) for (const b of steps) for (const done of [[a, b], [a, "leave", b]]) {
      if (known.some(([, from, way]) => from === name && way === done.join(" > "))) continue;
      const { got, want } = outcome(start, done);
      if (got !== want) wrong.push(`${done.join(" > ")}: ${got}, not ${want}`);
    }
    expect(wrong).toEqual([]);
  }, 120_000);
  it.fails.each(known)("%s: %s, %s", (_why, from, way) => {
    const { got, want } = outcome(starts.find(([name]) => name === from)![1], way.split(" > "));
    expect(got).toBe(want);
  });
});

// S0, 24 December, a small piece of its own: after "Back to the funnel default" the button of the old value stays marked, and
// pressing it again does nothing. All buttons of this panel share one code (choiceSetting), so every value of the four it reaches is walked;
// the fifth, the animation's speed, is not reached by it (last case).
describe("the button row after the setting was taken away", () => {
  const rows = [
    ["style/number-size", ["highlight_style", "number_size"], { Large: "large", "Extra large": "extra_large" }, "Huge"],
    ["style/number-weight", ["highlight_style", "number_weight"], { Regular: "regular", "Semi-bold": "semi_bold", "Extra bold": "extra_bold", Black: "black" }, "Bold"],
    ["style/label-position", ["highlight_style", "label_position"], { "Above the number": "above", "Beside it": "beside" }, "Under the number"],
    ["style/tile-labels", ["highlight_style", "tile_labels"], { Aa: "normal" }, "CAPITALS, spaced"],
  ] as const;
  const cases = rows.flatMap(([id, at, values, none]) => Object.entries(values).map(([label, stored]) =>
    [id, label, { at, stored, none }] as const));
  const marked = (ui: ReturnType<typeof open>, id: string) =>
    ui.field(id).querySelectorAll("[data-insp-option]").filter(b => b.getAttribute("aria-pressed") === "true").map(b => b.getAttribute("data-insp-option"));
  const start = ([group, key]: readonly [string, string], stored: string) => open(stat({ dyn: { [group]: { [key]: stored } } }));
  const value = (ui: ReturnType<typeof open>, [group, key]: readonly [string, string]) => ui.saved().dyn?.[group]?.[key];
  const reset = (ui: ReturnType<typeof open>) => ui.field("style/look-for-the-whole-funnel").querySelector("[data-m02-reset]")!.click();

  it.each(cases)("%s, %s: the button of what is drawn now is marked", (id, label, { at, stored, none }) => {
    const ui = start(at, stored);
    expect(marked(ui, id)).toEqual([label]);
    reset(ui);
    expect(value(ui, at), "it was taken away").toBeUndefined();
    expect(marked(ui, id)).toEqual([none]);
  });
  it.each(cases)("%s, %s: pressing the old value again stores it", (id, label, { at, stored }) => {
    const ui = start(at, stored);
    reset(ui);
    expect(value(ui, at), "it was taken away").toBeUndefined();
    ui.press(id, label);
    expect(value(ui, at)).toBe(stored);
    expect(marked(ui, id)).toEqual([label]);
    ui.valid();
  });
  it("the animation's speed is not reached: the funnel default, and the animation switched off and on, leave it stored and marked", () => {
    const ui = open(stat({ dyn: { highlight_style: { number_weight: "black" }, count_up: { seconds: 2, speed: "steady" } } }));
    const box = ui.control("animation/count-up-when-shown", 'input[type="checkbox"]');
    for (const step of [() => reset(ui), () => { box.checked = false; box.fire("change"); box.checked = true; box.fire("change"); }]) {
      step();
      expect(ui.saved().dyn.count_up).toEqual({ seconds: 2, speed: "steady" });
      expect(marked(ui, "animation/speed")).toEqual(["Steady"]);
    }
  });
});
