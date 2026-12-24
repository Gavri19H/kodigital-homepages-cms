// Order 192: a Text's own exact size as a browser draws it, in the four places at 390 and 1280, against another size of 30 px on the card
// around it, in the funnel and in the theme. Stored in the older field and typed now. The rules without a browser: dyn-look-192-text-size.
import "../src/admin/router";
import { afterAll, describe, expect, it, vi } from "vitest";
vi.hoisted(() => { vi.stubGlobal("__LG_DYN_LANES_OFF__", false); });
import type { Looks } from "../src/public/leadgen/look/shape";
import { closePages, measure, part, PROPS, ROOT, type Drawing } from "./helpers/dyn-look-p05-draw";
import { lookFixture } from "./helpers/dyn-look-places";

type Obj = Record<string, any>;
const KINDS = [["heading", "headline", /^H2 (.*\.)?lg-text-heading/], ["body", "body_text", /^P (.*\.)?lg-text-body/],
  ["helper", "helper_text", /^P (.*\.)?lg-helper/], ["category_label", "chip", /^DIV (.*\.)?lg-category/]] as const;
const inCard = KINDS.slice(0, 2);
const OTHER = { "text.size": 30 };
function text(serial: number, kind: string, own?: "stored" | { typed: string }): Obj {
  const node = part("part-text", serial) as Obj;
  node.props = { role: kind, text: "Words of this part", ...(own === "stored" && { dyn: { text_look: { size: "small", size_px: 17 } } }) };
  delete node.look; delete node.layout; delete node.design_overrides;
  if (typeof own === "object") node.look = { [own.typed]: { "text.size": 17 } };
  return node;
}
const card = (children: Obj[], look?: Looks): Obj => ({ type: "CardPanel", question_id: "q_card192", props: {}, ...(look && { look }), children });
const size = (drawing: Drawing | null, element: RegExp) => Object.entries(drawing ?? {}).find(([key]) => element.test(key))?.[1][0]?.[PROPS.indexOf("font-size")];
/** The size of each text at every place and width. */
async function sizes(parts: Obj[], texts: Obj[], elements: RegExp[], more: Obj = {}) {
  const read = await measure(texts.map(t => ROOT(t.question_id)), lookFixture({ parts, ...more }));
  expect(Object.keys(read)).toHaveLength(8);
  return Object.fromEntries(Object.entries(read).map(([where, list]) => [where, list.map((d, i) => size(d, elements[i]!))]));
}
const all = (read: Obj, list: string[]) => Object.fromEntries(Object.keys(read).map(where => [where, list]));
const own = (kinds: readonly (typeof KINDS)[number][]) => kinds.flatMap(([kind, role], i) => [text(2 * i + 1, kind, "stored"), text(2 * i + 2, kind, { typed: role })]);
const elements = (kinds: readonly (typeof KINDS)[number][]) => kinds.flatMap(([, , element]) => [element, element]);

afterAll(closePages);
describe("a Text's own exact size is drawn", () => {
  const roles = Object.fromEntries(KINDS.map(([, role]) => [role, OTHER])) as Looks;
  it.each([["theme", { theme: { looks: roles } }], ["funnel", { funnelLooks: roles }]] as [string, Obj][])("over a size of the %s", async (_, levels) => {
    const parts = own(KINDS), read = await sizes(parts, parts, elements(KINDS), levels);
    expect(read).toEqual(all(read, parts.map(() => "17px")));
  }, 300_000);

  const words = { info_card_text: OTHER } as Looks;
  it.each([["on the card itself", words, {}], ["in the theme", undefined, { theme: { looks: words } }], ["in the funnel", undefined, { funnelLooks: words }]] as [string, Looks | undefined, Obj][])(
    "over a size for the words of the card around it, set %s; a text without one takes the card's", async (_, look, levels) => {
      const texts = [...own(inCard), text(9, "heading")], read = await sizes([card(texts, look)], texts, [...elements(inCard), KINDS[0][2]], levels);
      expect(read).toEqual(all(read, ["17px", "17px", "17px", "17px", "30px"]));
    }, 300_000);

  it("in a card also when the same words stand before the card", async () => {
    const texts = [text(1, "heading", { typed: "headline" }), text(2, "heading", { typed: "headline" })], read = await sizes([texts[0]!, card([texts[1]!], words)], texts, [KINDS[0][2], KINDS[0][2]]);
    expect(read).toEqual(all(read, ["17px", "17px"]));
  }, 300_000);
});
