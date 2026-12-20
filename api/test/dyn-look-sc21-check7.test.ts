// Run the checker's page functions in Node. Supply the two drawings independently of the save.
import { createContext, runInContext } from "node:vm";
import { describe, expect, it, vi } from "vitest";
import { WIDTHS, checkLoad, checkOf, phaseKeys, type LoadInput, type Width } from "../scripts/dyn-look/check7";
import { FRAME_BRAND_LOGO_LAYOUTS } from "../src/public/leadgen/designs/frames";
import { LOOK_SCOPE, roleById, validateLook, type LookValues } from "../src/public/leadgen/look";
import { rowsFor, type MapBinding, type MapRow } from "../src/public/leadgen/look/map/index";

// Isolate one binding per load, including when another part has a valid row for the same key.
const rows = vi.hoisted(() => [] as MapRow[]);
vi.mock(import("../src/public/leadgen/look/map/index"), async original => ({ ...await original(), MAP_ROWS: rows }));
const brand = rowsFor("theme-frame").find(r => r.control === "theme-frame/logos/layout")!;
const action: MapBinding = { kind: "action", owner: "part", path: "", owns: ["layout.row", "layout.mobile"], valueMap: [] };
const run: MapRow = {
  entry: "part-group", control: "part-group/style/more-placement/side-by-side-with-the-next-part", binding: action,
  kind: "look", look_kind: "value", role: "slot", look: ["place.row"], options: {}, desktop: false, why: "", owner: "S5",
};

class Box {
  attrs = new Map<string, string>();
  children: Box[] = [];
  parentElement: Box | null = null;
  style = {};
  constructor(readonly selector: string, readonly css: Record<string, string> = {}, readonly left = 0, readonly top = 0) {}
  add(child: Box) { child.parentElement = this; this.children.push(child); return child; }
  matches(s: string) {
    return s === this.selector || s === LOOK_SCOPE || !!this.attrs.get("class")?.split(" ").some(name => s === "." + name);
  }
  closest(s: string): Box | null { return this.matches(s) ? this : this.parentElement?.closest(s) ?? null; }
  querySelector(s: string) { return this.children.find(child => child.matches(s)) ?? null; }
  get nextElementSibling(): Box | null { return this.parentElement?.children[this.parentElement.children.indexOf(this) + 1] ?? null; }
  getAttribute(k: string) { return this.attrs.get(k) ?? null; }
  setAttribute(k: string, v: string) { this.attrs.set(k, v); }
  getClientRects() { return this.css.display === "none" ? [] : [{}]; }
  getBoundingClientRect() { return { left: this.left, top: this.top, width: 100, height: 30 }; }
}

function logos(layout: string, width: Width) {
  const region = new Box(".lg-frame-region.lg-frame-brand-logos");
  const strip = region.add(new Box(".lg-logo-strip", width === 1280 && layout === "row"
    ? { display: "flex", "flex-direction": "row", "flex-wrap": "wrap", "overflow-x": "visible" }
    : { display: "grid", "grid-template-columns": width === 390 ? "140px 140px" : "100px 100px 100px 100px" }));
  for (let i = 0; i < 4; i++) strip.add(new Box(".lg-logo-strip-img"));
  return region;
}

function slots(choice: string, width: Width, stacked = width === 390 && choice === "with_next") {
  const group = new Box(choice === "own" ? ".lg-stack" : ".lg-el-row", {
    display: "flex", "flex-direction": stacked ? "column" : "row", "flex-wrap": "nowrap",
  });
  if (choice === "with_next_keep") group.setAttribute("data-mobile", "keep");
  const first = group.add(new Box(".lg-el"));
  first.add(new Box("p"));
  if (choice !== "own") group.add(new Box(".lg-el", {}, stacked ? 0 : 112, stacked ? 42 : 0)).add(new Box("p"));
  return first;
}

async function observe(row: MapRow, width: Width, value: string, before: Box, after: Box, bindings = [row]) {
  rows.splice(0, rows.length, ...bindings);
  const id = row.role, key = row.look[0]!, def = roleById(id)!;
  const saves: LookValues[] = [];
  let target: Box;
  const document = {
    body: { appendChild() {} }, createElement: () => ({ style: {}, remove() {} }), getAnimations: () => [],
    querySelectorAll: (s: string) => target.matches(s) || (s === "[data-check7]" && target.attrs.has("data-check7")) ? [target] : [],
    querySelector: (s: string) => s === '[data-check7="0"]' ? target : null,
  };
  const context = createContext({ window: {}, document, innerWidth: width, setTimeout() {},
    getComputedStyle: (box: Box) => ({ getPropertyValue: (p: string) => box.css[p] ?? "" }),
  });
  let handleDocument: (route: { request(): { url(): string }; fulfill(response: { body: string }): void }) => void;
  const page = {
    mouse: { move() {} },
    route(_match: unknown, handler: typeof handleDocument) { handleDocument = handler; },
    goto(url: string) {
      return handleDocument({ request: () => ({ url: () => url }), fulfill: ({ body }) => page.setContent(body) });
    },
    setContent(_html: string) {},
    evaluate: (code: string) => runInContext(code, context),
  };
  const { results } = await checkLoad({
    role: def, page: page as unknown as LoadInput["page"], first: { [key]: [value] },
    async draw(look) {
      target = before;
      if (look && key in look) {
        saves.push(look);
        target = after;
        target.setAttribute("data-lg-look", JSON.stringify(look));
      }
      return "";
    },
  });
  expect(saves).toEqual([{ [key]: value }]);
  expect(validateLook({ [id]: saves[0] }, "theme")).toEqual([]);
  expect([...results.keys()].sort()).toEqual(phaseKeys(def).keys.sort());
  return results.get(key)!;
}

describe("planted", () => {
  it("distinguishes the two desktop strips, rejects stale CSS and reports the shared phone grid", async () => {
    expect(WIDTHS).toEqual([390, 1280]);
    const samples = checkOf("place.variant")!.samples.filter(v => !validateLook({ brand_strip: { "place.variant": v } }, "theme").length);
    expect(samples.sort()).toEqual([...FRAME_BRAND_LOGO_LAYOUTS].sort());
    for (const width of WIDTHS) for (const choice of FRAME_BRAND_LOGO_LAYOUTS) {
      const other = choice === "row" ? "grid" : "row";
      const check = (after: Box) => {
        after.setAttribute("class", "lg-frame-brand-logos lg-frame-brand-logos--" + choice);
        return observe(brand, width, choice, logos(other, width), after);
      };
      const result = await check(logos(choice, width));
      expect(result.ok, result.message).toBe(width === 1280);
      if (width === 390) expect(result.message).toContain("two columns");
      const stale = await check(logos(other, width));
      expect(stale.ok, stale.message).toBe(false);
      expect(stale.message).toContain("but the place draws");
      const wrong = logos("grid", width);
      wrong.children[0]!.css["grid-template-columns"] = "100px 100px 100px";
      expect((await check(wrong)).ok).toBe(false);
      if (width === 390) expect((await check(logos(choice, 1280))).ok).toBe(false);
    }
    const nowrap = logos("row", 1280);
    nowrap.children[0]!.css["flex-wrap"] = "nowrap";
    expect((await observe(brand, 1280, "row", logos("grid", 1280), nowrap)).ok).toBe(false);
    const onlyGrid = { ...brand, binding: { ...brand.binding, valueMap: [{ option: "Grid", stored: "grid" }] } };
    const same = await observe(onlyGrid, 1280, "grid", logos("grid", 1280), logos("grid", 1280));
    expect(same.ok).toBe(false);
    expect(same.message).toContain("every sample equals");
  });

  it("credits only a complete slot action and retains single homes, option paths and missing-binding failures", async () => {
    for (const width of WIDTHS) {
      const pair = (...bindings: MapRow[]) => observe(run, width, "with_next", slots("own", width), slots("with_next", width), bindings);
      const single = { ...run, binding: { owner: "part", path: "", owns: ["layout.row"], valueMap: [] } };
      const option = { ...run, binding: { owner: "part", path: "", valueMap: [
        { option: "Join", stored: "pair", path: "layout.row" },
      ] }, look_kind: "preset" as const, options: { pair: { "place.row": "with_next" } } };
      for (const row of [run, single, option]) {
        const result = await pair(row);
        expect(result.ok, result.message).toBe(true);
      }
      const invalid: Partial<MapBinding>[] = [
        { owns: ["layout.row", "layout.nudge_x"] }, { owns: ["layout.row"] }, { owns: [] },
        { valueMap: [{ option: "Join", stored: "with_next", path: "layout.mobile" }] },
        { owns: [...action.owns!, "layout.align"] }, { owner: "frame" }, { kind: "widget" }, { path: "layout.row" },
      ];
      for (const bindings of [[], [{ ...run, desktop: true }], [{ ...run, look: ["place.align"] }],
        ...invalid.map(b => [{ ...run, binding: { ...action, ...b } }])]) {
        const missing = await pair(...bindings);
        expect(missing.ok, missing.message).toBe(false);
        expect(missing.message).toContain("no markup binding");
      }
    }
    const wrong = await observe(brand, 1280, "grid", logos("row", 1280), logos("grid", 1280), [{ ...brand, binding: action }]);
    expect(wrong.ok).toBe(false);
    expect(wrong.message).toContain("no markup binding");
  });

  it("requires a kept pair to stay side by side, with the measured slot before a nonempty neighbour", async () => {
    const keep = "with_next_keep";
    expect([...checkOf("place.row")!.samples].sort()).toEqual(["own", "with_next", keep]);
    for (const width of WIDTHS) {
      const check = (after: Box) => observe(run, width, keep, slots("own", width), after);
      const kept = await check(slots(keep, width));
      expect(kept.ok, kept.message).toBe(true);
      const own = await observe(run, width, "own", slots("with_next", width), slots("own", width));
      expect(own.ok, own.message).toBe(true);
      const stacked = slots(keep, width, true);
      const failure = await check(stacked);
      expect(failure.ok).toBe(false);
      expect(failure.message).toContain("but the place draws");
      stacked.parentElement!.css["flex-direction"] = "row";
      expect((await check(stacked)).ok).toBe(false);
      const reversed = slots(keep, width);
      reversed.parentElement!.css.direction = "rtl";
      expect((await check(reversed)).ok).toBe(false);
      const hidden = slots(keep, width);
      hidden.nextElementSibling!.css.display = "none";
      expect((await check(hidden)).ok).toBe(false);
      expect((await check(slots("with_next", width, false))).ok).toBe(false);
      for (const choice of ["with_next", keep]) {
        const pair = slots(choice, width), last = pair.nextElementSibling!;
        const joined = (after: Box) => observe(run, width, choice, slots("own", width), after);
        const terminal = await joined(last);
        expect(terminal.ok).toBe(false);
        expect(terminal.message).toContain("end of shared row");
        last.children.length = 0;
        expect((await joined(pair)).ok).toBe(false);
        const empty = slots(choice, width);
        empty.children.length = 0;
        expect((await joined(empty)).ok).toBe(false);
      }
    }
  });
});
