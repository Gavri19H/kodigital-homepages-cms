// T317.1: every setting of the part Card, from the press in the panel to the visitor's page and back.
import { expect, it } from "vitest";
import { skin, table, type Look, type Obj } from "./helpers/dyn-t317-table";
import { appear, cardColour, coloured, each, olderCorner, pause, solid, strength, textColour, THREE } from "./helpers/dyn-t317-rows";

const CARD: Obj = { type: "CardPanel", props: {} }, T = 280_000;
const SIDES = ["Top", "Right", "Bottom", "Left"];
const edge: Look = (_b, a, _w, word) => { const has = skin(a).border.map((v, i) => v > 0 ? SIDES[i]! : "").filter(Boolean), want = word === "All" ? SIDES : [word]; return has.join() === want.join() ? "" : `the border is on ${has.join(", ") || "no side"}, not on ${want.join(", ")}`; };

it("T317.1 Card ‘Border edge’", async () => { expect(await table([{ part: "Card", setting: "Border edge", tab: "Style", start: CARD, words: THREE, press: "Left", others: each(["Right", "Top", "Bottom", "All"], edge), page: edge, store: ["props"] }])).toEqual([]); }, T);
it("T317.1 Card ‘Card colour’", async () => { expect(await table([cardColour("Card", CARD)])).toEqual([]); }, T);
it("T317.1 Card ‘Strength’", async () => { expect(await table([strength("Card", await coloured(CARD))])).toEqual([]); }, T);
it("T317.1 Card ‘Text colour on the card’", async () => { expect(await table([textColour("Card", await solid(CARD))])).toEqual([]); }, T);
it("T317.1 Card ‘Parts inside appear’", async () => { expect(await table([appear("Card", "Parts inside appear", CARD, THREE)])).toEqual([]); }, T);
it("T317.1 Card ‘Gap between them’", async () => { expect(await table([pause("Card", CARD, THREE)])).toEqual([]); }, T);
it("T317.1 Card ‘Sit on a corner of the part above’ (older fault, back on the list)", async () => { expect(await table([olderCorner("Card", CARD, skin)])).toEqual([]); }, T);
