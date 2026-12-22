import { createContext, runInContext } from "node:vm";
import { expect, it } from "vitest";
import { checkLoad, WIDTHS, type LoadInput, type Width } from "../scripts/dyn-look/check7";
import { LOOK_SCOPE, roleById, type LookValues } from "../src/public/leadgen/look";

const layout = "place.layout", columns = "place.columns";
const two = "150px 150px", three = "100px 100px 100px";

// Run the page reader on a ring that starts as a grid. Plant its tracks independently of the requested count.
async function observe(width: Width, tracks: string, ignoreRow = false) {
  const saves: LookValues[] = [];
  const attrs = new Map<string, string>();
  const ring = {
    style: {}, matches: (s: string) => s === LOOK_SCOPE, querySelector: () => null, getClientRects: () => [{}],
    getAttribute: (k: string) => attrs.get(k) ?? null,
    setAttribute: (k: string, v: string) => attrs.set(k, v),
  };
  const document = {
    body: { appendChild() {} }, createElement: () => ({ style: {}, remove() {} }), getAnimations: () => [],
    querySelectorAll: (s: string) => s === "div.lg-dyn-visual--ring" ? [ring] : [],
    querySelector: (s: string) => s === '[data-check7="0"]' ? ring : null,
  };
  let css: Record<string, string>;
  const context = createContext({ window: {}, document, innerWidth: width, setTimeout() {},
    getComputedStyle: () => ({ getPropertyValue: (p: string) => css[p] ?? "" }),
  });
  const page = { mouse: { move() {} }, route() {}, goto() {}, evaluate: (code: string) => runInContext(code, context) };
  const { results } = await checkLoad({
    role: roleById("chart_drawing")!, page: page as unknown as LoadInput["page"],
    async draw(look) {
      attrs.clear();
      if (look) saves.push(look);
      css = look?.[layout] === "row" && !ignoreRow
        ? { display: "flex", "flex-direction": "row" }
        : { display: "grid", "grid-template-columns": look && columns in look ? tracks : two };
      return "";
    },
  });
  return { saves, layout: results.get(layout)!, columns: results.get(columns)! };
}

it.each(WIDTHS)("keeps the scored row and measures columns in a separate grid save at %i", async width => {
  const good = await observe(width, three);
  expect(good.layout.ok, good.layout.message).toBe(true);
  expect(good.columns.ok, good.columns.message).toBe(true);
  expect(good.saves.filter(s => layout in s && !(columns in s))).toEqual([
    expect.objectContaining({ [layout]: "row", "place.gap": expect.any(Number) }),
  ]);
  expect(good.saves.filter(s => columns in s)).toEqual([{ [layout]: "grid", [columns]: 3 }]);

  const wrong = await observe(width, two);
  expect(wrong.columns.ok).toBe(false);
  expect(wrong.columns.message).toContain('saved place.columns = 3, so grid-template-columns should be "3 columns", but the place draws "2 columns"');
});

it("keeps a failed row observation when the grid input draws correctly", async () => {
  const stale = await observe(390, three, true);
  expect(stale.layout.ok).toBe(false);
  expect(stale.layout.message).toContain('should be "flex row", but the place draws "grid"');
  expect(stale.columns.ok, stale.columns.message).toBe(true);
});
