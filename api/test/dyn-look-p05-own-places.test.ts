// The rule of helpers/p05-own/places.ts, on planted drawings: what must turn red does, and noise does not.
import { expect, it } from "vitest";
import { DERIVED, knownPlaces, missingIn, placeFaults, type Pair } from "./helpers/p05-own/places";
import { chosenFaults, NOTHING_CHOSEN } from "./helpers/p05-own/nothing-chosen";
import { MAP_ROWS } from "../src/public/leadgen/look/map/index";

const el = (css: object, name = "div.x") => ({ "": name, color: "black", "margin-top": "0px", width: "300px", ...css }) as Record<string, string>;
const pair = (before: object[], after: object[], same = JSON.stringify(before) === JSON.stringify(after)): Pair => ({ count: [before.length, after.length], css: after.map((a, i) => [el(before[i] ?? {}), el(a)]), same });

it("a setting the canvas doesn't draw is named, whole or by the one style that stays", () => {
  const page = pair([{}], [{ color: "red", "margin-top": "8px" }]);
  expect(missingIn(page, pair([{}], [{}]))).toEqual(["nothing changes"]);
  expect(missingIn(page, pair([{}], [{ "margin-top": "8px" }]))).toEqual(["color stays on div.x"]);
  expect(missingIn(pair([{}], [{}, {}]), pair([{}], [{ color: "red" }]))).toEqual(["an element does not come or go"]);
});
it("a place that draws it is quiet, whatever else is different there", () => {
  const page = pair([{}], [{ "margin-top": "8px", width: "310px" }]);
  expect(missingIn(page, pair([{ width: "90px", color: "blue" }], [{ width: "91px", color: "blue", "margin-top": "4px" }]))).toEqual([]);
  expect(missingIn(page, pair([{ width: "90px" }], [{ width: "90px", "margin-top": "8px" }])), "a size that follows").toEqual([]);
  expect(missingIn(pair([{}], [{}]), pair([{}], [{}])), "nothing on the page, nothing asked").toEqual([]);
  expect(missingIn(page, pair([{}, {}], [{ color: "red" }, {}])), "other elements there: only the whole part is asked").toEqual([]);
});
it("what a setting itself writes is never noise", () => {
  for (const p of ["color", "font-size", "margin-top", "padding-left", "row-gap", "border-top-width", "background-color", "text-align", "display", "flex-direction", "transform", "opacity"]) expect(DERIVED.test(p), p).toBe(false);
  for (const p of ["width", "min-height", "transform-origin", "-webkit-locale", "::beforewidth", "left"]) expect(DERIVED.test(p), p).toBe(true);
});
it("the list may only shrink", () => {
  const known = { a: ["canvas 390"] };
  expect(placeFaults("a", ["canvas 390: nothing changes"], known)).toEqual([]);
  expect(placeFaults("a", ["canvas 390: nothing changes", "preview 390: nothing changes"], known)).toEqual(["preview 390 does not draw what the page draws: nothing changes"]);
  expect(placeFaults("b", ["canvas 1280: color stays on div.x"], known)).toHaveLength(1);
  expect(placeFaults("a", [], known)).toEqual(["canvas 390 draws it now: take it off fixtures/dyn-look-own-places.json"]);
});
it("the list names settings of the map and places that exist", () => {
  for (const [control, places] of Object.entries(knownPlaces())) {
    expect(MAP_ROWS.some(r => r.control === control), control).toBe(true);
    for (const p of places) expect(p).toMatch(/^(canvas|preview|play) (390|1280)$/);
  }
});
it("sixteen settings show nothing chosen while nothing is stored, and a pick of them is stored", () => {
  expect(NOTHING_CHOSEN.size).toBe(16);
  for (const control of NOTHING_CHOSEN) {
    expect(MAP_ROWS.some(r => r.control === control), control).toBe(true);
    expect(chosenFaults(control, true, false)).toEqual([]);
    expect(chosenFaults(control, false, false)).toEqual(["the panel shows it as chosen while nothing is stored"]);
    expect(chosenFaults(control, true, true)).toEqual(["a pick of it stores nothing"]);
  }
  expect(chosenFaults("part-text/style/size", false, true), "any other setting may show its default").toEqual([]);
});
