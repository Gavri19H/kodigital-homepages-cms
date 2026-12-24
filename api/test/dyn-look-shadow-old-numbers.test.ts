// S0-0013 · A shadow pick now stores the theme's step. Saves made before that hold five numbers (the pick's own, or typed
// ones). They stay as stored: the page draws them as before, the editor shows them, and saving another setting keeps them.
// The theme and the funnel's own look: dyn-look-panel.test.ts, "stored before as five numbers".
import { expect, it, onTestFinished } from "vitest";
import { lookCss } from "../src/public/leadgen/look/css";
import { rowsFor } from "../src/public/leadgen/look/map/index";
import { nodesWithOldLooks } from "../src/public/leadgen/look/precedence";
import { saveLooks } from "../src/public/leadgen/look/save";
import type { Looks } from "../src/public/leadgen/look/shape";
import { partReadBack, partWithoutEchoes } from "../src/public/leadgen/look/write-through";
import { makePart } from "./helpers/dyn-look-check7-inputs";
import { markNewerEngine } from "./helpers/dyn-look-engine-marker";
import { ADMIN, FUNNEL, SEC, routerFetch, seed } from "./helpers/dyn-look-s6-apply";

const shadow = (x: number, y: number, blur: number, spread: number, colour: string) =>
  ({ "box.shadow.x": x, "box.shadow.y": y, "box.shadow.blur": blur, "box.shadow.spread": spread, "box.shadow.colour": colour });
type Card = { type: string; props?: { shadow?: string }; look: Looks; unmatched_presets?: string[] };
const css = (node: Card) => lookCss(".x", node.look, { phone: 767, desktop: 1024 } as never);
const CONTROL = "part-card/style/shadow";

it.each([
  ["Large's own numbers", shadow(0, 8, 24, 0, "#1B3A5C14"), /box-shadow:0(px)? 8px 24px/],
  ["typed numbers", shadow(1, 6, 20, 2, "#112233"), /box-shadow:1px 6px 20px 2px/],
])("a card's %s, stored before as five numbers: drawn, shown and kept", async (_, numbers, drawn) => {
  const db = seed();
  onTestFinished(() => db.close());
  await markNewerEngine(db, FUNNEL);
  const node = { ...(makePart("part-card", 1) as unknown as Card), look: { info_card: numbers } };
  db.prepare("UPDATE leadgen_sections SET content_json = ? WHERE public_id = ?").run(JSON.stringify({ components: [node] }), SEC.a);
  const stored = () => JSON.parse((db.prepare("SELECT content_json FROM leadgen_sections WHERE public_id = ?").get(SEC.a) as { content_json: string }).content_json) as { components: [Card] };

  // Drawn: its own numbers, also over a theme that says a step.
  const [page] = nodesWithOldLooks([stored().components[0]], { saved: { info_card: { "box.shadow.step": "sm" } } });
  expect(page!.look.info_card).toEqual(numbers);
  expect(css(page!)).toMatch(drawn);
  expect(css(page!)).not.toContain("--lg-shadow");

  // Shown: the editor's chips read "none of these", never None; the numbers are still in the look it opens.
  const rows = rowsFor("part-card");
  const view = partReadBack(stored(), rows) as { components: [Card] };
  expect(view.components[0].props?.shadow).not.toBe("none");
  expect(view.components[0].unmatched_presets).toContain(CONTROL);
  expect(view.components[0].look.info_card).toEqual(numbers);
  // An editor save that changes nothing sends nothing new for the shadow.
  expect((partWithoutEchoes(stored(), structuredClone(view), rows) as typeof view).components[0].look.info_card).toEqual(numbers);

  // Saved again: another setting is stored beside them, and the shadow is drawn from the same numbers.
  const result = await saveLooks([{ scope: "part", targetId: SEC.a, part: { partType: node.type, partIndex: 0 }, role: "info_card", changes: { "box.border.width": 3 } }] as never,
    { scope: "part", admin: ADMIN, fetch: routerFetch(db) });
  expect(result).toMatchObject({ ok: true, refused: [] });
  expect(stored().components[0].look.info_card).toEqual({ ...numbers, "box.border.width": 3 });
  expect(css(stored().components[0])).toMatch(drawn);
});
