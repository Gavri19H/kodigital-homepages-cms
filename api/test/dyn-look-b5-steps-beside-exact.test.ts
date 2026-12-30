// B5-1, second half (P01's answer, REQUESTS line 2730): the size steps of a Text have no look value in the map, so the rule over
// exclusive_pairs can't see them and "Role" stayed marked beside an exact size. The link is a field of the map row, `draws`
// (the look key a control draws by its old field), never the words of a design text.
//   Rule    made-up rows: which steps a number field overrules.
//   Panel   the real panel, with the field put on the two rows of Text here: works before P01's rows have it.
// The real editor with the real map: dyn-look-b5-text-kind-exact-size (its own file: the rows changed here may be cached).
import { Script } from "node:vm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { inspectorClientScript, overruledSteps, renderInspectorV2 } from "../src/admin/leadgen/inspector/engine";
import { MAP_ROWS } from "../src/public/leadgen/look/map/index";
import { miniDocument } from "./helpers/mini-dom";

type Obj = Record<string, any>;
const SIZE = "part-text/style/size", EXACT = "part-text/style/exact-size";

describe("Rule", () => {
  const row = (control: string, more: Obj): Obj => ({ control, entry: "part-a", kind: "", look_kind: "", role: "body_text", look: [], options: {}, desktop: false,
    binding: { kind: "scalar", owner: "part", path: "props." + control, valueMap: [] }, ...more });
  const steps = (control: string, more: Obj = {}) => { const r = row(control, more); r.binding.valueMap = [{ option: "Small", stored: "s" }]; return r; };
  const of = (...rows: Obj[]) => overruledSteps(rows as never);
  const size = { draws: ["text.size"] };

  it("the same property of the same part, on either side the new field or a look value", () => {
    expect(of(steps("size", size), row("px", size))).toEqual({ size: ["props.px"] });
    expect(of(steps("size", size), row("px", { kind: "look", look_kind: "value", look: ["text.size"] }))).toEqual({ size: ["props.px"] });
    expect(of(steps("height", { kind: "look", look_kind: "preset", options: { s: { "size.min_height": 44 } } }), row("px", { draws: ["size.height"] })), "the rival key").toEqual({ height: ["props.px"] });
    expect(of(steps("size", size), row("px", { kind: "look", look_kind: "value", look: ["text.size"], role: "headline", role_by_node: { body: "body_text" } })), "a role per kind of text (P01-A3E)").toEqual({ size: ["props.px"] });
  });
  it("not another property, role or part, and not a pair the read-back already names", () => {
    expect(of(steps("size", size), row("weight", { draws: ["text.weight"] }), row("label", { ...size, role: "field_label" }), row("other", { ...size, entry: "part-b" }), row("silent", {}))).toEqual({});
    expect(of(steps("size", { kind: "look", look_kind: "preset", options: { s: { "text.size": 14 } } }), row("px", { kind: "look", look_kind: "value", look: ["text.size"] }))).toEqual({});
  });
});

describe("Panel", () => {
  const rows = [SIZE, EXACT].map(id => MAP_ROWS.find(r => r.control === id) as Obj), had = rows.map(r => r.draws);
  beforeAll(() => rows.forEach(r => { r.draws = ["text.size"]; }));
  afterAll(() => rows.forEach((r, i) => { if (had[i] === undefined) delete r.draws; else r.draws = had[i]; }));
  const part = (look?: Obj) => ({ type: "TextBlock", question_id: "q_one", props: { role: "body", text: "Made-up words", ...(look && { dyn: { text_look: look } }) } }) as Obj;
  function open(record: Obj) {
    const document = miniDocument(renderInspectorV2({ live: false, quoteId: null, sectionPublicId: null }, { entries: ["part-text"] })), window = { addEventListener() {} } as Obj;
    new Script(inspectorClientScript()).runInNewContext({ window, document, selectedNode: () => record });
    window.__LG_INSPECTOR__.populate("part-text", record);
    const chips = () => document.querySelector(`[data-insp-control="${SIZE}"]`)!.querySelectorAll("[data-insp-option]");
    return { marked: () => chips().filter(el => el.getAttribute("aria-pressed") === "true").map(el => el.getAttribute("data-insp-option")),
      pick: (label: string) => chips().find(el => el.getAttribute("data-insp-option") === label)!.click(),
      collect: () => window.__LG_INSPECTOR__.collect(record) as { record: Obj; changed: boolean } };
  }

  it.each([[undefined, ["Role"]], [{ size: "large" }, ["Large"]], [{ size_px: 17 }, []], [{ size: "large", size_px: 17 }, []]] as [Obj | undefined, string[]][])(
    "stored %j marks %j, and opening it changes nothing", (look, marked) => {
      const ui = open(part(look));
      expect(ui.marked()).toEqual(marked);
      expect(ui.collect()).toEqual({ record: part(look), changed: false });
    });
  it.each([["Large", { size: "large" }], ["Small", { size: "small" }]])("picking %s, also the stored one, takes the exact size away", (label, look) => {
    const ui = open(part({ size: "large", size_px: 17 }));
    ui.pick(label);
    expect(ui.collect().record.props.dyn.text_look).toEqual(look);
  });
});
