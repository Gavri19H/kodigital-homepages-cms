// T3o / T-d2. Synthetic rows use existing renderer fields so this rule can run before the catalogue is mapped.
import { describe, expect, it } from "vitest";
import { registeredFrameProgressStyle } from "../src/public/leadgen/designs/frames";
import { decideEngine, type EngineInput } from "../src/public/leadgen/look/engine";
import type { MapBinding, MapRow } from "../src/public/leadgen/look/map/index";
import { effectiveLook, oldFieldOf } from "../src/public/leadgen/look/project";
import { markupRecord } from "../src/public/leadgen/look/reader";
import { lookSaveRequests, planLookSave } from "../src/public/leadgen/look/save";
import { LOOK_SHAPE, type LookSpec } from "../src/public/leadgen/look/shape";
import { partLookRows } from "../src/public/leadgen/look/write-through";

function mapping(role: string, key: string, binding: MapBinding, options: MapRow["options"] = {}): MapRow {
  return { control: `${role}/${key}`, entry: binding.owner === "frame" ? "theme-progress" : "part-choice",
    kind: "look", look_kind: Object.keys(options).length ? "preset" : "value", role, look: [key], binding,
    options, desktop: false, why: "", owner: "S2" };
}

const slot = mapping("slot", "place.row", { owner: "part", path: "", owns: ["layout.row"], valueMap: [] },
  { paired: { "place.row": "with_next" } });
const region = mapping("progress_row", "place.region", { owner: "frame", path: "progress.position", valueMap: [
  { option: "Top", stored: "top" }, { option: "Inside", stored: "in_card" },
] });
const variant = mapping("answer_card", "place.variant", { owner: "part", path: "props.dyn.choice_look.look",
  typePaths: { ButtonAnswerGroup: "props.dyn.answer_style.look" }, valueMap: [{ option: "Cards", stored: "tall_cards" }] },
  { tall_cards: { "place.variant": "cards" } });
const label = mapping("progress_label", "place.variant", { owner: "frame", path: "progress.show_label", valueMap: [
  { option: "Show", stored: true }, { option: "Hide", stored: false },
] }, { true: { "place.variant": "label" }, false: { "place.variant": "no_label" } });
const marker = mapping("answer_card", "state.picked.marker", { owner: "part", path: "props.selected_marker", valueMap: [
  { option: "Filled", stored: "wash" }, { option: "Tick", stored: "mark" },
  { option: "Outline", stored: "outline", path: "props.dyn.answer_style.picked" },
] }, { wash: { "state.picked.marker": "fill" }, mark: { "state.picked.marker": "tick" },
  outline: { "state.picked.marker": "outline" } });
const colour = mapping("progress_fill", "box.fill.colour", { owner: "frame", path: "progress.color_role", valueMap: [] });
const part = { type: "ButtonAnswerGroup", question_id: "q", props: {} };
// T81 uses the same picture step for logo and frame-image rows.
const frameItems = { brand_logos: { items: [{ mediaId: "logo" }] }, images: [{ mediaId: "photo" }] };
const samples = [
  { row: mapping("info_card", "box.corner_preset", { owner: "frame", path: "redirect.corners", valueMap: [
    { option: "Rounded", stored: "rounded" },
  ] }), value: "rounded", stored: "rounded" },
  { row: mapping("brand_strip", "size.picture_step", { kind: "widget", owner: "frame", path: "", valueMap: [],
    owns: ["brand_logos.items.$row.size"], fields: [{ role: "brand_strip", key: "size.picture_step", path: "brand_logos.items.$row.size" }] }),
    value: { items: { 0: "l" } }, stored: "l" },
  { row: mapping("frame_image", "size.picture_step", { kind: "widget", owner: "frame", path: "", valueMap: [],
    owns: ["images.$row.size"], fields: [{ role: "frame_image", key: "size.picture_step", path: "images.$row.size" }] }),
    value: { items: { 0: "s" } }, stored: "s" },
  { row: slot, value: "with_next", stored: "paired" },
  { row: region, value: "in_card", stored: "in_card" },
  { row: variant, value: "cards", stored: "tall_cards" },
  { row: label, value: "label", stored: true },
  { row: label, value: "no_label", stored: false },
  { row: marker, value: "outline", stored: "outline" },
  { row: mapping("chart_drawing", "box.bar_colour", { kind: "widget", owner: "part", path: "", valueMap: [],
    owns: ["props.bars.items.$row.colour"], fields: [{ role: "chart_drawing", key: "box.bar_colour", path: "props.bars.items.$row.colour" }] }),
    value: { items: { 0: "#Ab12Cd" } }, stored: "own_Ab12Cd" },
  { row: mapping("chart_drawing", "box.bar_colour_mode", { owner: "part", path: "props.dyn.chart.bar_colour", valueMap: [] }),
    value: "per_bar", stored: "per_bar" },
  { row: mapping("brand_strip", "place.brand_slot", { owner: "frame", path: "brand_logos.slot", valueMap: [] }),
    value: "above_header", stored: "above_header" },
  { row: mapping("brand_strip", "place.frame_align", { owner: "frame", path: "brand_logos.align", valueMap: [] }),
    value: "center", stored: "center" },
  { row: mapping("header_row", "size.row_height", { owner: "frame", path: "header.row_height_px", valueMap: [] }),
    value: 72, stored: 72 },
  { row: mapping("progress_row", "size.row_width", { owner: "frame", path: "progress.width", valueMap: [] }),
    value: "full", stored: "full" },
  { row: mapping("chart_drawing", "place.segment_count", { owner: "part", path: "props.bars.segments.count", valueMap: [] }),
    value: 6, stored: 6 },
  { row: mapping("footer_row", "text.list_style", { kind: "widget", owner: "frame", path: "", valueMap: [],
    owns: ["footer.blocks.$row.list_style"], fields: [{ role: "footer_row", key: "text.list_style", path: "footer.blocks.$row.list_style" }] }),
    value: { items: { 0: "check" } }, stored: "check" },
  { row: mapping("chart_drawing", "place.variant", { owner: "part", path: "props.bars.look", valueMap: [] },
    { segments: { "place.variant": "segments" } }), value: "segments", stored: "segments" },
];

describe("markupRecord", () => {
  it("place.row uses the widget's owned path and the direct choice wins over an old field", () => {
    const node = { ...part, layout: { align: "end", row: "previous" }, look: { slot: { "place.row": "with_next" } } };
    const rows = partLookRows(node, [slot, region]);
    const view = markupRecord(node, node.look, rows);
    expect(view).toEqual({ ...node, layout: { align: "end", row: "paired" } });
    expect(node.layout).toEqual({ align: "end", row: "previous" });
    expect(markupRecord(node, { slot: { "place.row": "own" } }, rows)).toBe(node);
    expect(markupRecord(node, node.look, [{ ...slot, binding: { ...slot.binding, owns: [] } }])).toBe(node);
  });

  it("place.region keeps base and phone destinations separate and ignores unmapped choices", () => {
    const phone = mapping("progress_row", "place.region@phone", { owner: "frame", path: "mobile.progress_position",
      valueMap: [{ option: "Top", stored: "top" }, { option: "Below", stored: "under_header" }] });
    const frame = { progress: { position: "top", style: "bar" } };
    const looks = { progress_row: { "place.region": "in_card", "place.region@phone": "under_header" } };
    expect(markupRecord(frame, looks, [region, phone])).toEqual({
      progress: { position: "in_card", style: "bar" }, mobile: { progress_position: "under_header" },
    });
    expect(markupRecord(frame, { progress_row: { "place.region@phone": "in_card" } }, [region, phone])).toBe(frame);
    expect(markupRecord(frame, looks, [{ ...region, desktop: true }])).toBe(frame);
    expect(frame).toEqual({ progress: { position: "top", style: "bar" } });
  });

  it("place.variant respects the part type, each role's choices and the stored boolean behind a label", () => {
    expect(markupRecord(part, { answer_card: { "place.variant": "cards" } }, [variant])).toEqual({
      ...part, props: { dyn: { answer_style: { look: "tall_cards" } } },
    });
    const frame = { progress: { show_label: true } };
    const looks = { progress_label: { "place.variant": "no_label" } };
    expect(markupRecord(frame, looks, [label])).toEqual({ progress: { show_label: false } });
    expect(markupRecord(frame, { progress_label: { "place.variant": "cards" } }, [label])).toBe(frame);
    expect(markupRecord(frame, { answer_card: { "place.variant": "cards" } }, [label])).toBe(frame);
  });

  it("state.picked.marker switches option paths without leaving a competing marker or losing siblings", () => {
    const node = { ...part, props: { selected_marker: "wash", dyn: { answer_style: { fit: "cover" } } } };
    const before = JSON.stringify(node);
    const view = markupRecord(node, { answer_card: { "state.picked.marker": "outline" } }, [marker]);
    expect(view.props).toEqual({ dyn: { answer_style: { fit: "cover", picked: "outline" } } });
    const tick = markupRecord(view, { answer_card: { "state.picked.marker": "tick" } }, [marker]);
    expect(tick.props).toEqual({ selected_marker: "mark", dyn: { answer_style: { fit: "cover" } } });
    // Only the exceptional destination needs a valueMap entry. The other options still have their home.
    const sparse = { ...marker, binding: { ...marker.binding, valueMap: marker.binding.valueMap.filter(e => e.path) } };
    const filled = markupRecord(view, { answer_card: { "state.picked.marker": "fill" } }, [sparse]);
    expect(filled.props).toEqual(node.props);
    expect(JSON.stringify(node)).toBe(before);
    const hover = mapping("answer_card", "state.hover.marker", marker.binding);
    expect(markupRecord(node, { answer_card: { "state.hover.marker": "outline" } }, [hover])).toBe(node);
  });

  it("inverts the complete shape inventory and leaves unset, unbound and non-markup rows alone", () => {
    const marked = (spec: LookSpec) => typeof spec === "object" && spec.reader === "markup";
    const { values, states, motion } = LOOK_SHAPE;
    const keys = [
      ...Object.entries(values).flatMap(([key, s]) => marked(s) ? [key] : []),
      ...Object.entries(states.values).flatMap(([key, s]) => typeof s === "object" && marked(s)
        ? (s.only_on ?? states.names).map(name => `state.${name}.${key}`) : []),
      ...Object.entries(motion.values).flatMap(([key, s]) => typeof s === "object" && marked(s)
        ? (s.only_on_phase ?? motion.phases).map(name => `motion.${name}.${key}`) : []),
    ];
    expect(keys.sort()).toEqual([...new Set(samples.flatMap(s => s.row.look))].sort());
    for (const { row, value, stored } of samples) {
      const look = { [row.look[0]!]: value }, looks = { [row.role]: look };
      const record = row.binding.owner === "part"
        ? { ...part, props: { bars: { items: [{ label: "First", value: { num: 1 } }] } } }
        : { ...structuredClone(frameItems), progress: {}, footer: { blocks: [{ type: "list", items: ["First"] }] } };
      const view = markupRecord(record, looks, [row]);
      expect(view, row.control).not.toBe(record);
      expect(oldFieldOf(row, view), row.control).toEqual({ stored, look });
      expect(markupRecord(view, looks, [row])).toBe(view);
      const old = row.binding.owner === "part" ? { part: { node: view } } : { funnel: { frame: view } };
      expect(effectiveLook(row.role, { rows: [row], old }), row.control).toEqual(look);
      expect(markupRecord(view, undefined, [row])).toBe(view);
      expect(markupRecord(view, {}, [row])).toBe(view);
      expect(markupRecord(record, looks, [])).toBe(record);
      for (const kind of ["", "content", "behaviour"] as const) {
        expect(markupRecord(record, looks, [{ ...row, kind }])).toBe(record);
      }
    }
    expect(markupRecord(part, { progress_fill: { "box.fill.colour": "accent" } }, [colour])).toBe(part);
  });

  it("T-d2 inversion never reaches the decision or the store", () => {
    for (const { row, value, stored } of samples) {
      const node = structuredClone(part), section = { content_json: { components: [node] } };
      node.props = { bars: { items: [{ label: "First", value: { num: 1 } }] } };
      const frame = { ...structuredClone(frameItems), progress: { style: "bar", color_role: "accent" }, footer: { blocks: [{ type: "list", items: ["First"] }] } };
      const looks = { [row.role]: { [row.look[0]!]: value } };
      const record = row.binding.owner === "part" ? node : frame;
      // The decision and an unrelated save both read the same objects handed to the reader.
      const snapshot = () => {
        const input: EngineInput = { config: { sections: [section.content_json] } as EngineInput["config"],
          themeDyn: null, framePacks: registeredFrameProgressStyle(frame.progress.style)?.packs?.length ?? 0, marker: false };
        const requests = lookSaveRequests(planLookSave(row.binding.owner === "part"
          ? { scope: "part", targetId: "s", rows: [row], current: { section, nodePath: [0] },
            role: "answer_card", changes: { "box.pad.top": 5 } }
          : { scope: "funnel", targetId: "f", rows: [row, colour], current: { theme: {}, frame },
            role: colour.role, changes: { "box.fill.colour": "success" } }));
        return { input: JSON.stringify(input), engine: decideEngine(input), stored: JSON.stringify({ section, frame, looks }),
          requests: JSON.stringify(requests) };
      };
      const before = snapshot();
      const view = markupRecord(record, looks, [row]);
      expect(oldFieldOf(row, view)?.stored, row.control).toBe(stored);
      expect(snapshot(), row.control).toEqual(before);
      if (row === variant) {
        // Planted write-back puts the render-only dyn group on the shared part before the decision.
        Object.assign(record, view);
        const leaked = snapshot();
        expect(leaked.input).not.toBe(before.input);
        expect([before.engine, leaked.engine]).toEqual(["classic", "dyn"]);
        expect(leaked.stored).not.toBe(before.stored);
        expect(leaked.requests).not.toBe(before.requests);
      }
    }
  });
});
