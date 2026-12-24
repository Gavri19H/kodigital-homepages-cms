// The rule for a new part when no place was named (studio/end-slot.ts), without a browser. The presses are in studio-new-part-place.
import { describe, expect, it } from "vitest";
import * as rule from "../src/admin/leadgen/studio/end-slot";

type Obj = Record<string, any>;
const t = (id: string, more: Obj = {}): Obj => ({ type: "TextBlock", id, props: { role: "body", text: id }, ...more });
const b = (id: string, more: Obj = {}): Obj => ({ type: "ContinueButton", id, ...more });
const box = (id: string, children: Obj[], more: Obj = {}, type = "CardPanel"): Obj => ({ type, id, children, ...more });
const links = (text: string, words: string[]): Obj => t("links", { props: { role: "body", text, dyn: { linked_words: { links: words.map(w => ({ words: w, url: "/x" })) } } } });
const shape = (nodes: Obj[]): string => nodes.map(n => n.id + (n.children ? `[${shape(n.children)}]` : "")).join(" ");
const put = (list: Obj[], levels = 4): string => { const at = rule.endSlot(list, null, levels); at.list.splice(at.index, 0, { id: "NEW" }); return shape(list); };

describe("where a part lands when no place was named", () => {
  it.each<[string, Obj[], string]>([
    ["before the button", [t("a"), b("n")], "a NEW n"],
    ["into the one card that is the screen", [box("c", [t("a"), b("n")])], "c[a NEW n]"],
    ["two cards one under the other, each with a button: after them", [box("c", [t("a"), b("n")]), box("d", [t("x"), b("m")])], "c[a n] d[x m] NEW"],
    ["two cards side by side: after both", [box("c", [t("a"), b("n")], { layout: { row: "r" } }), box("d", [t("x"), b("m")], { layout: { row: "r" } })], "c[a n] d[x m] NEW"],
    ["a card side by side with a text: after both", [t("a", { layout: { row: "r" } }), box("d", [t("x"), b("m")], { layout: { row: "r" } })], "a d[x m] NEW"],
    ["a last card with a condition: after it, never hidden with it", [t("a"), box("d", [t("x"), b("m")], { conditional: { when: "q", op: "eq", value: "1" } })], "a d[x m] NEW"],
    ["a card with a condition inside the one card: after the one card", [box("c", [t("a"), box("d", [t("x"), b("m")], { conditional: {} })])], "c[a d[x m]] NEW"],
    ["a button above and a card with a button: after the card", [b("n"), box("d", [t("x"), b("m")])], "n d[x m] NEW"],
    ["two columns, each with a button: after them", [box("cols", [box("l", [t("a"), b("n")]), box("r", [t("x"), b("m")])], {}, "Columns")], "cols[l[a n] r[x m]] NEW"],
    ["a picture and a column with the button: in that column", [box("cols", [t("a"), box("r", [t("x"), b("m")])], {}, "Columns")], "cols[a r[x NEW m]]"],
    ["a line that is only links under the button", [t("a"), b("n"), links("Privacy · Terms", ["Privacy", "Terms"])], "a NEW n links"],
    ["a text that is tapped as a whole under the button", [t("a"), b("n"), t("skip", { props: { role: "body", text: "Maybe later", dyn: { button_action: { do: "skip" } } } })], "a NEW n skip"],
    ["a text with a link in it is content", [t("a"), b("n"), links("Read our Terms before you go on", ["Terms"])], "a n links NEW"],
    ["an ordinary text under the button is content", [t("a"), b("n"), t("x")], "a n x NEW"],
  ])("%s", (_name, list, wanted) => { expect(put(list)).toBe(wanted); });

  it("a new Card stays outside the one card (no level may be entered)", () => {
    expect(put([box("c", [t("a"), b("n")])], 0)).toBe("c[a n] NEW");
  });

  it("a mouse beside the parts gets the place at its height, never between two parts side by side", () => {
    const tops = [{ ref: "a", middle: 100 }, { ref: "b", row: "r", middle: 200 }, { ref: "c", row: "r", middle: 220 }, { ref: "n", middle: 300 }];
    expect([50, 150, 210, 250, 301, 900].map(y => rule.placeAtHeight(tops, y))).toEqual([
      { ref: "a", where: "before" }, { ref: "b", where: "before" }, { ref: "b", where: "before" }, { ref: "n", where: "before" }, { ref: "n", where: "after" }, { ref: "n", where: "after" }]);
    expect(rule.placeAtHeight([], 10)).toBeNull();
  });
});
