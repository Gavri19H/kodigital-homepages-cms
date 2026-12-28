// T317.1: every setting of the part Group, from the press in the panel to the visitor's page and back.
import { expect, it } from "vitest";
import { clear, columns, ground, skin, table, type Look, type Obj, type Snap } from "./helpers/dyn-t317-table";
import { apart, appear, cardColour, coloured, corner, each, gap, pause, solid, strength, textColour, THREE, TWO } from "./helpers/dyn-t317-rows";

const GROUP: Obj = { type: "Stack", props: {} }, CARDED: Obj = { type: "Stack", props: { background: "card" } }, BESIDE: Obj = { type: "Stack", props: { direction: "horizontal" } }, T = 280_000;
const bare = (s: Snap) => clear(skin(s).bg) && skin(s).img === "none", own = apart(ground, "ground");
const back: Look = (b, a, w, word) => word === "None" ? ground(a) === ground(b) ? "" : `a ground stays: ${ground(a)}` : bare(a) ? `no ground is drawn for ‘${word}’` : ground(a) === ground(b) ? `the ground stays ${ground(b)}` : own(b, a, w, word);
const beside = (a: Snap, n: number) => columns(a) === n ? "" : `${columns(a)} beside each other, not ${n}`;
/** Side by side on a wide window; on phones they stand below each other until ‘On phones’ says otherwise. */
const direction: Look = (_b, a, w, word) => beside(a, word === "Side by side" && w >= 768 ? 2 : 1);
const phones: Look = (_b, a, w, word) => beside(a, w >= 768 || word === "Keep side by side" ? 2 : 1);

it("T317.1 Group ‘Background’", async () => { expect(await table([{ part: "Group", setting: "Background", tab: "Style", start: GROUP, words: THREE, press: "Card", others: each(["Soft wash", "None"], back), page: back, store: ["props"] }])).toEqual([]); }, T);
it("T317.1 Group ‘Card colour’", async () => { expect(await table([cardColour("Group", CARDED)])).toEqual([]); }, T);
it("T317.1 Group ‘Strength’", async () => { expect(await table([strength("Group", await coloured(CARDED))])).toEqual([]); }, T);
it("T317.1 Group ‘Text colour on the card’", async () => { expect(await table([textColour("Group", await solid(CARDED))])).toEqual([]); }, T);
it("T317.1 Group ‘Direction’", async () => { expect(await table([{ part: "Group", setting: "Direction", tab: "Style", start: GROUP, words: TWO, press: "Side by side", others: { "Top to bottom": direction }, page: direction, store: ["props.direction"] }])).toEqual([]); }, T);
it("T317.1 Group ‘On phones’", async () => { expect(await table([{ part: "Group", setting: "On phones", tab: "Style", start: BESIDE, words: TWO, press: "Keep side by side", says: "Side by side", others: { Stack: phones }, page: phones, store: ["props.mobile"] }])).toEqual([]); }, T);
it("T317.1 Group ‘Space between parts’", async () => { expect(await table([gap("Group", "Space between parts", GROUP, THREE, ["props.gap"])])).toEqual([]); }, T);
it("T317.1 Group ‘Parts inside appear’", async () => { expect(await table([appear("Group", "Parts inside appear", GROUP, THREE)])).toEqual([]); }, T);
it("T317.1 Group ‘Gap between them’", async () => { expect(await table([pause("Group", GROUP, THREE)])).toEqual([]); }, T);
it("T317.1 Group ‘Sit on a corner of the part above’", async () => { expect(await table([corner("Group", GROUP)])).toEqual([]); }, T);
