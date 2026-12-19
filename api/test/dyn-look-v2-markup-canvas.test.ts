import { afterEach, describe, expect, it, vi } from "vitest";
import { studioCanvasDocument, studioCanvasFrameSrcdoc } from "../src/admin/leadgen/ui-section-studio";
import type { LeadgenComponentNode as Node, LeadgenSectionContent } from "../src/public/leadgen/components/content-schema";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import * as registry from "../src/public/leadgen/dynamic/registry";
import * as engine from "../src/public/leadgen/look/engine";
import { MAP_ROWS, type MapRow } from "../src/public/leadgen/look/map/index";
import * as reader from "../src/public/leadgen/look/reader";
import { lookSaveRequests, planLookSave } from "../src/public/leadgen/look/save";
import type { Looks } from "../src/public/leadgen/look/shape";

// Inject only the catalogue rows. The frameless canvas can exercise region through the
// placement of answer media, and row through a neighbour with a matching stored row id.
const samples = vi.hoisted(() => [
  { key: "place.row", role: "slot", path: "layout.row",
    value: "with_next", stored: "pair", other: "own", alternate: "solo",
    field: (row: string) => ({ layout: { row } }), stamp: 'class="lg-el-row"' },
  { key: "place.region", role: "answer_card", path: "props.dyn.answer_media.place",
    value: "top", stored: "top", other: "in_card", alternate: "background",
    base: { props: { dyn: { answer_media: { size: "m" } } } },
    field: (place: string) => ({ props: { dyn: { answer_media: { size: "m", place } } } }), stamp: 'data-l2-place="top"' },
  { key: "place.variant", role: "answer_card", path: "props.dyn.choice_look.look",
    value: "list", stored: "list_circles", other: "picture_right", alternate: "picture_right",
    field: (look: string) => ({ props: { dyn: { choice_look: { look } } } }), stamp: 'data-l2-look="list_circles"' },
  { key: "state.picked.marker", role: "answer_card", path: "props.selected_marker",
    value: "tick", stored: "mark", other: "fill", alternate: "wash",
    field: (selected_marker: string) => ({ props: { selected_marker } }), stamp: 'class="lg-check-badge"' },
]);
vi.mock(import("../src/public/leadgen/look/map/index"), async original => ({
  ...await original(),
  MAP_ROWS: samples.map(({ key, role, path, value, stored, other, alternate }): MapRow => ({
    control: `part-choice/${key}`, entry: "part-choice", kind: "look", role, look_kind: "preset", look: [key],
    binding: { owner: "part", path, valueMap: [{ option: value, stored }, { option: other, stored: alternate }] },
    options: { [stored]: { [key]: value }, [alternate]: { [key]: other } }, desktop: false, why: "", owner: "S2",
  })),
}));

const design = getFunnelDesign(null);
const newer = { marker: true, framePacks: 0 };
function pair(id: string, fields: Partial<Node> = {}, look?: Looks): Node[] {
  return [
    { type: "ButtonAnswerGroup", question_id: id, internal_field: id, answer_type: "enum",
      choices: [{ label: "One", value: "one", analytics_id: "one", icon: "shield" },
        { label: "Two", value: "two", analytics_id: "two" }],
      ...fields, props: { defaultValue: "one", ...fields.props }, ...(look && { look }) },
    { type: "TextBlock", question_id: id + "_next", props: { text: "Next" }, layout: { row: "pair" } },
  ];
}
const nested = (children: Node[]): LeadgenSectionContent => ({ components: [{ type: "Stack", question_id: "group", children }] });
const cases = samples.map(({ key, role, value, other, stored, alternate, field, stamp, base = {} }) => ({
  key, stamp, base, look: { [role]: { [key]: value } }, override: { [role]: { [key]: other } },
  padding: { [role]: { "box.pad.top": 3 } },
  old: field(stored), different: field(alternate),
}));

afterEach(() => vi.restoreAllMocks());

describe("Studio canvas markup", () => {
  it("draws each choice exactly like its old field, including the preview styles and selected answer", () => {
    const draw = (components: Node[]) => studioCanvasDocument({ components }, design, undefined, { engine: newer });
    for (const { key, stamp, base, look, old } of cases) {
      const html = draw(pair("q", base, look));
      expect(html, key).toContain(stamp);
      expect(html, key).toContain('data-question-id="q"');
      expect(html, key).toContain('aria-checked="true"');
      expect(html, key).toMatch(/<button\b[^>]*aria-checked="true"[^>]*data-lg-choice="one"/);
      expect(html, key).toBe(draw(pair("q", old)));
    }
  });

  it("inherits the theme in a container, with an old part field above it and a direct part look above both", () => {
    const draw = (children: Node[], looks?: Looks) =>
      studioCanvasFrameSrcdoc(nested(children), design, undefined, { engine: newer, looks });
    for (const { key, base, look, override, padding, old, different } of cases) {
      const frame = draw([...pair("a", base, padding), ...pair("b", different), ...pair("c", old, override)], look);
      expect(frame, key).toBe(draw([...pair("a", old, padding), ...pair("b", different), ...pair("c", different)]));
    }
  });

  it("keeps the original engine and pack inputs, editor tree and save requests, bypassing both classic paths", () => {
    const decide = vi.spyOn(engine, "decideEngine");
    const packs = vi.spyOn(registry, "packsFor");
    const read = vi.spyOn(reader, "markupRecord");
    const config = { sections: [] } as unknown as engine.EngineInput["config"];
    for (const { key, base, look, stamp } of cases) {
      const content = nested(pair("q", base, look));
      const save = () => lookSaveRequests(planLookSave({ scope: "part", targetId: "section", rows: MAP_ROWS,
        current: { section: { content_json: content }, nodePath: [0, 0] },
        role: "answer_card", changes: { "box.pad.top": 5 } }));
      const before = JSON.stringify({ content, requests: save() });
      const bare = nested(pair("q", base));
      vi.clearAllMocks();
      studioCanvasDocument(bare, design, undefined, { engine: newer });
      const inputs = () => JSON.stringify({ decisions: decide.mock.calls, packs: packs.mock.calls });
      const expected = inputs();
      vi.clearAllMocks();
      const html = studioCanvasDocument(content, design, undefined, { engine: newer });
      expect(html, key).toContain(stamp);
      expect(packs).toHaveBeenCalledOnce();
      expect(inputs(), key).toBe(expected);
      expect(decide.mock.invocationCallOrder[0]).toBeLessThan(read.mock.invocationCallOrder[0]!);
      expect(packs.mock.invocationCallOrder[0]).toBeLessThan(read.mock.invocationCallOrder[0]!);
      vi.clearAllMocks();
      expect(studioCanvasDocument(content, design, undefined, { engine: { config, framePacks: 0 } }), key)
        .toBe(studioCanvasDocument(bare, design, undefined, { engine: { config, framePacks: 0 } }));
      expect(decide.mock.calls[0]![0].config).toBe(config);
      expect(studioCanvasDocument(content, design, undefined, { engine: newer }, true), key)
        .toBe(studioCanvasDocument(bare, design, undefined, { engine: newer }, true));
      expect(read).not.toHaveBeenCalled();
      expect(packs).not.toHaveBeenCalled();
      expect(JSON.stringify({ content, requests: save() }), key).toBe(before);
    }
  });
});
