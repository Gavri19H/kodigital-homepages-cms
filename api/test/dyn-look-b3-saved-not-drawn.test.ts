// Cards built by hand, "saved, but not drawn" (REQUESTS records 2942 and 2967): what is set under "Different here" is drawn on the
// visitor page as in the editor, at 390 and 1280.
//   card 014: a Number with the look Underline and a unit switch: number size, the field's inner space, the switch's colours;
//             and, the same mistake, the switch of an answer question with units;
//   card 025: an Icon list's "Space above" stands above the part, never inside its first row.
import { afterAll, describe, expect, it } from "vitest";
import { PROPS, ROOT, closePages, measure, part, type Drawing } from "./helpers/dyn-look-p05-draw";
import { lookFixture } from "./helpers/dyn-look-places";
import { hasSqlite } from "./helpers/x06-a2-sqlite";

type Obj = Record<string, any>;
const TIMEOUT = 300_000, EVERYWHERE = ["page", "canvas", "preview", "play"].flatMap(place => [390, 1280].map(width => `${place} ${width}`));
const css = (values: string[], prop: string) => values[PROPS.indexOf(prop)]!;
/** The part's elements whose name matches, in every place and width; an element that isn't drawn anywhere fails. */
async function drawn(node: Obj, name: RegExp, props: string[], shown: (values: string[]) => boolean = () => true, box?: string) {
  const beside = part("part-text", 2) as Obj; // with a second part on the screen the whole box around the first is measured
  const all = await measure([ROOT(node.question_id), ROOT(beside.question_id), ...box ? [box] : []], lookFixture({ parts: [node, beside] })) as Record<string, (Drawing | null)[]>;
  return Object.fromEntries(EVERYWHERE.map(where => {
    const found = Object.entries(all[where]?.[box ? 2 : 0] ?? {}).filter(([key]) => name.test(key)).flatMap(([, list]) => list).filter(shown);
    return [where, found.length ? found.map(values => props.map(p => css(values, p)).join(" ")) : ["not drawn"]];
  }));
}
const same = (value: string[]) => Object.fromEntries(EVERYWHERE.map(where => [where, value]));

describe.skipIf(!hasSqlite)("what is set under Different here is drawn in the editor and on the page", () => {
  afterAll(closePages);

  describe.each([["with the look Underline", { look: "underline" }], ["without a look", {}]])("a Number with a unit switch, %s", (_name, appearance) => {
    const number = (look: Obj): Obj => {
      const node = part("part-number", 1) as Obj;
      Object.assign(node.props.dyn, { units: { pair: "kg_lbs", start: "a", switch_label_b: "lbs" }, field_appearance: appearance });
      return { ...node, look };
    };
    const visible = (values: string[]) => css(values, "display") !== "none";
    it("number size and the field's inner space", async () => {
      expect(await drawn(number({ input: { "text.size": 44, "box.pad.top": 5, "box.pad.bottom": 5 } }), /^INPUT .*lg-input/, ["font-size", "padding-top", "padding-bottom"], visible))
        .toEqual(same(["44px 5px 5px"]));
    }, TIMEOUT);
    it("the field's border, corners and fill, also in the second unit", async () => {
      const look = { input: { "box.border.width": 3, "box.border.colour": "#123456", "box.corners.all": 7, "box.fill.colour": "#fedcba" } };
      for (const start of ["a", "b"]) {
        const node = number(look); node.props.dyn.units.start = start;
        const plain = number(look); delete plain.props.dyn.units; // the same Number without a switch: the yardstick
        expect.soft(await drawn(node, /^INPUT .*lg-input/, ["border-top-width", "border-top-color", "border-top-left-radius", "background-color"], visible), start)
          .toEqual(await drawn(plain, /^INPUT .*lg-input/, ["border-top-width", "border-top-color", "border-top-left-radius", "background-color"], visible));
      }
    }, TIMEOUT);
    it("the unit switch's fill and text colour", async () => {
      expect(await drawn(number({ unit_switch: { "box.fill.colour": "#123456", "text.colour": "#fedcba" } }), /^BUTTON /, ["background-color", "color"]))
        .toEqual(same(["rgb(18, 52, 86) rgb(254, 220, 186)", "rgb(18, 52, 86) rgb(254, 220, 186)"]));
    }, TIMEOUT);
    it("a unit button without a set size keeps the lowest size it has today", async () => {
      const lowest = _name === "without a look" ? "auto auto" : "80px 36px";
      expect(await drawn(number({ unit_switch: { "text.colour": "#fedcba" } }), /^BUTTON /, ["min-width", "min-height"])).toEqual(same([lowest, lowest]));
    }, TIMEOUT);
    it("a unit button narrower and lower than the look's lowest size: the set value counts", async () => {
      expect(await drawn(number({ unit_switch: { "size.width": "76px", "size.height": "30px" } }), /^BUTTON /, ["width", "height", "min-width", "min-height"]))
        .toEqual(same(Array(2).fill("76px 30px 0px 0px"))); // the helper reads the set size, so the lowest one is read beside it
    }, TIMEOUT);
  });

  it.each(["above_answers", "under_headline"])("the switch of an answer question with units, %s: fill and text colour", async switch_place => {
    const node = part("part-choice", 1) as Obj;
    Object.assign(node.props.dyn ??= {}, { choice_units: { pair: "kg_lbs", start: "a", labels: {}, switch_place } });
    // The switch stands before the question, not in it. The editor's own drawings show no such switch.
    const got = await drawn({ ...node, look: { unit_switch: { "box.fill.colour": "#123456", "text.colour": "#fedcba" } } }, /^BUTTON $/, ["background-color", "color"], undefined, "[data-l2-choice-units]");
    const both = ["rgb(18, 52, 86) rgb(254, 220, 186)", "rgb(18, 52, 86) rgb(254, 220, 186)"], none = ["not drawn"];
    expect(got).toEqual(Object.fromEntries(EVERYWHERE.map(where => [where, /^(page|play)/.test(where) ? both : none])));
  }, TIMEOUT);

  it("the country picker of a Phone: the field's border and fill, and it keeps its own width", async () => {
    const node = part("part-phone", 1) as Obj, props = ["border-top-width", "border-top-color", "background-color", "width"];
    Object.assign((node.props ??= {}).dyn ??= {}, { phone_country: { country: { picker: "flag_and_code", starts_in: "united_states", countries_offered: [{ iso: "US", pattern: "nanp" }, { iso: "IL", pattern: "il" }] } } });
    const plain = await drawn(node, /^SELECT /, props);
    const all = await drawn({ ...node, look: { input: { "box.border.width": 3, "box.border.colour": "#123456", "box.fill.colour": "#fedcba", "size.width": "100%" } } }, /^SELECT /, props);
    for (const where of EVERYWHERE) if (plain[where]![0] !== "not drawn") expect.soft(all[where]![0], where).toBe(`3px rgb(18, 52, 86) rgb(254, 220, 186) ${plain[where]![0]!.split(" ").at(-1)}`);
  }, TIMEOUT);

  it.each([["without a look", {}], ["with the look Cards", { icon_list_style: { look: "cards" } }]])("an Icon list's Space above changes no row, %s", async (_name, style) => {
    const list = (look?: Obj): Obj => { const node = part("part-iconlist", 1) as Obj; Object.assign(node.props.dyn, style); return { ...node, ...(look && { look }) }; };
    const rows = (node: Obj) => drawn(node, /^SPAN .*lg-text-li/, ["margin-top", "padding-top", "padding-bottom"]), box = (node: Obj) => drawn(node, /^DIV .*lg-el( |$)/, ["margin-top"]);
    const spaced = list({ slot: { "place.above": 40 } }), before = await rows(list()), after = await rows(spaced), above = await box(spaced);
    console.log("ICON LIST", _name, JSON.stringify({ before, after, above }));
    expect({ rows: after, above }).toEqual({ rows: before, above: same(["40px"]) });
  }, TIMEOUT);
});
