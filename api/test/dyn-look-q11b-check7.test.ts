// Execute Check 7's page reader against independently planted l6 drawings.
import { createContext, runInContext } from "node:vm";
import { describe, expect, it } from "vitest";
import { checkLoad, checkOf, phaseKeys, WIDTHS, type LoadInput, type Width } from "../scripts/dyn-look/check7";
import { LOOK_SCOPE, roleById, validateLook, type LookValues } from "../src/public/leadgen/look";

const role = roleById("chart_drawing")!;
const variant = "place.variant", count = "place.segment_count", gap = "place.gap", corners = "box.corners.all";
const mode = "box.bar_colour_mode", colour = "box.bar_colour";
const blue = "rgb(20, 40, 120)", green = "rgb(60, 160, 80)", red = "rgb(180, 40, 80)", gold = "rgb(220, 180, 0)";
const empty = "rgb(230, 230, 230)";
const plain = [green, gold, blue];
const samples = { [count]: 5, [gap]: 7, [corners]: 6 };
const hostStyle = {
  "row-gap": "7px", "column-gap": "7px", "--lg-dyn-visuals-segment-gap": "7px", "--lg-dyn-visuals-segment-corners": "6px",
  ...Object.fromEntries(["top-left", "top-right", "bottom-left", "bottom-right"].map(c => [`border-${c}-radius`, "6px"])),
};

class Box {
  children: Box[] = [];
  parentElement: Box | null = null;
  attrs = new Map<string, string>();
  style: Record<string, string> = {};
  constructor(readonly selector: string, readonly css: Record<string, string> = {}, public left = 0, public top = 0) {}
  add(child: Box) { this.children.push(child); child.parentElement = this; return child; }
  matches(s: string) { return s === LOOK_SCOPE || this.selector === s || (s === "[data-lg-dyn-filled]" && this.attrs.has("data-lg-dyn-filled")); }
  closest(s: string): Box | null { return this.matches(s) ? this : this.parentElement?.closest(s) ?? null; }
  querySelector(s: string): Box | null {
    return this.children.find(b => b.matches(s)) ?? this.children.map(b => b.querySelector(s)).find(Boolean) ?? null;
  }
  getClientRects() { return this.css.display === "none" ? [] : [{}]; }
  getBoundingClientRect() { return { left: this.left, top: this.top, width: 20, height: 10 }; }
  getAttribute(k: string) { return this.attrs.get(k) ?? null; }
  setAttribute(k: string, v: string) { this.attrs.set(k, v); }
}

function cells(track: Box, selector: string, n: number, fill: string, up = false) {
  Object.assign(track.css, { display: "flex", "flex-direction": up ? "column-reverse" : "row", "column-gap": "7px", "row-gap": "7px" });
  for (let i = 0; i < n; i++) {
    const cell = track.add(new Box(selector, { "border-radius": "6px", "background-color": i < 2 ? fill : empty },
      up ? 0 : 27 * i, up ? 100 - 17 * i : 0));
    if (i < 2 && selector === "[data-lg-dyn-bar-seg]") cell.setAttribute("data-lg-dyn-filled", "");
  }
}

function bars(fills = plain, n = 0, up = false) {
  const root = new Box("div.lg-dyn-visual--bars", {
    "--lg-dyn-role-brand_primary": blue, "--lg-dyn-role-success": green, "--lg-dyn-role-accent": gold, "--lg-dyn-role-error": red,
  });
  const chart = root.add(new Box("[data-lg-dyn-bars]", { display: "flex" }));
  for (const colour of fills) {
    const row = chart.add(new Box("div"));
    const label = new Box("div", { color: red });
    if (!up) row.add(label);
    const track = row.add(new Box("div", { display: "flex", "background-color": n ? "transparent" : empty }));
    const fill = track.add(new Box("div", { "background-color": n ? "transparent" : colour }));
    if (n) cells(fill, "[data-lg-dyn-bar-seg]", n, colour, up);
    if (up) row.add(label);
  }
  return root;
}

function scale(kind: "smooth" | "one_colour" | "blocks", n = 5) {
  const root = new Box("div.lg-dyn-visual--scale");
  const track = root.add(new Box("[data-lg-dyn-scale-chart]")).add(new Box("[data-lg-dyn-scale-bar]", {
    "background-image": kind === "smooth" ? `linear-gradient(to right, ${green} 0%, ${red} 100%)` : "none",
    "background-color": kind === "blocks" ? "transparent" : blue,
  }));
  track.add(new Box("[data-lg-dyn-scale-marker]", { "background-color": gold }));
  if (kind === "blocks") cells(track, "[data-lg-dyn-scale-block]", n, green);
  return root;
}

async function observe(before: Box[], after: Box[], first: LookValues = {}, width: Width = 390) {
  const saves: LookValues[] = [];
  let targets: Box[];
  const document = {
    body: { appendChild() {} }, createElement: () => ({ style: {}, css: {}, remove() {} }), getAnimations: () => [],
    querySelectorAll: (s: string) => targets.filter(b => b.matches(s) || (s === "[data-check7]" && b.attrs.has("data-check7"))),
    querySelector: (s: string) => targets.find(b => s === `[data-check7="${b.attrs.get("data-check7")}"]`) ?? null,
  };
  const context = createContext({ window: {}, document, innerWidth: width, setTimeout() {},
    getComputedStyle: (b: Box) => ({ getPropertyValue: (p: string) => b.css[p] ?? b.style[p] ?? "" }),
  });
  const page = { mouse: { move() {} }, route() {}, goto() {}, evaluate: (code: string) => runInContext(code, context) };
  const { results } = await checkLoad({
    role, page: page as unknown as LoadInput["page"],
    first: Object.fromEntries(Object.entries({ ...samples, ...first }).map(([k, v]) => [k, [v]])),
    async draw(look) {
      targets = look ? after : before;
      if (look) {
        saves.push(look);
        for (const host of after) {
          // Even a stale drawing can carry the right host CSS and the entire requested look.
          host.setAttribute("data-lg-look", JSON.stringify(look));
          Object.assign(host.css, { ...hostStyle, ...host.css });
        }
      }
      return "";
    },
  });
  expect([...results.keys()].sort()).toEqual(phaseKeys(role).keys.sort());
  for (const look of saves) expect(validateLook({ chart_drawing: look }, colour in look ? "part" : "theme")).toEqual([]);
  return {
    saves,
    check(key: string, ok: boolean) {
      const result = results.get(key)!;
      expect(result.message).toContain(key);
      expect(result.ok, result.message).toBe(ok);
      if (!ok) expect(result.message).toMatch(/but the place draws|proves nothing|no chart_drawing element/);
      return result.message;
    },
  };
}

describe("chart_drawing measured in the page", () => {
  it("distinguishes both bar drawings and all three scale tracks, ignoring the marker", async () => {
    const drawings = { continuous: () => bars(), segments: () => bars(plain, 5), smooth: () => scale("smooth"),
      blocks: () => scale("blocks"), one_colour: () => scale("one_colour") };
    expect(checkOf(variant)?.samples).toEqual(expect.arrayContaining(Object.keys(drawings)));
    for (const width of WIDTHS) for (const [value, draw] of Object.entries(drawings)) {
      const other = value === "continuous" ? drawings.segments : value === "segments" ? drawings.continuous
        : value === "smooth" ? drawings.blocks : drawings.smooth;
      const good = await observe([other()], [draw()], { [variant]: value }, width);
      good.check(variant, true);
      expect(good.saves).toContainEqual(value === "segments" || value === "blocks"
        ? { [variant]: value, [count]: 5 } : { [variant]: value });
      const stale = await observe([other()], [other()], { [variant]: value }, width);
      expect(stale.check(variant, false)).toContain("proves nothing");
    }
  });

  it("measures count per track, every adjacent gap and every cell radius in both modes", async () => {
    for (const up of [false, true]) {
      const before = () => [bars(), scale("smooth")];
      const after = () => [bars(plain, 5, up), scale("blocks")];
      const good = await observe(before(), after());
      for (const key of [variant, count, gap, corners]) good.check(key, true);
      for (const value of ["segments", "blocks"]) {
        expect(good.saves).toContainEqual({ [variant]: value, ...samples });
      }
      for (const kind of ["bars", "scale"]) for (const key of [count, gap, corners]) {
        const wrong = after();
        const row = wrong[0]!.querySelector("[data-lg-dyn-bars]")!.children.at(-1)!;
        const track = kind === "bars" ? row.querySelector("[data-lg-dyn-bar-seg]")!.parentElement!
          : wrong[1]!.querySelector("[data-lg-dyn-scale-bar]")!;
        const last = track.children.at(-1)!;
        if (key === count) last.parentElement!.children.pop();
        if (key === gap) { if (kind === "bars" && up) last.top--; else last.left++; }
        if (key === corners) last.css["border-radius"] = "1px";
        (await observe(before(), wrong)).check(key, false);
      }
    }
  });

  it("rejects host-only changes, unpainted tracks and missing cells", async () => {
    const stale = await observe([bars(), scale("smooth")], [bars(), scale("smooth")]);
    for (const key of [count, gap, corners]) stale.check(key, false);
    const blank = scale("one_colour");
    blank.querySelector("[data-lg-dyn-scale-bar]")!.css["background-color"] = "rgba(0, 0, 0, 0)";
    (await observe([scale("smooth")], [blank], { [variant]: "one_colour" })).check(variant, false);
    const hidden = bars(plain, 5);
    hidden.querySelector("[data-lg-dyn-bar-seg]")!.css.visibility = "hidden";
    (await observe([bars()], [hidden])).check(count, false);
    const missing = await observe([new Box("div.lg-dyn-visual--ring")], [new Box("div.lg-dyn-visual--ring")]);
    for (const key of [variant, count, gap, corners, mode, colour]) missing.check(key, false);
  });

  it("retains the host comparisons and rejects an unchanged drawing for every chart key", async () => {
    const host = bars(plain, 5);
    host.css["column-gap"] = "2px";
    host.css["border-top-right-radius"] = "0px";
    const bad = await observe([bars()], [host]);
    expect(bad.check(gap, false)).toContain("column-gap");
    expect(bad.check(corners, false)).toContain("border-top-right-radius");
    const same = await observe([bars(plain, 5)], [bars(plain, 5)]);
    for (const key of [variant, count, gap, corners, mode, colour]) expect(same.check(key, false)).toContain("proves nothing");
  });

  it("requires a visible fill pattern, including the intermediate colour by position", async () => {
    const patterns = { one: [blue, blue, blue], position: [blue, "rgb(40, 100, 100)", green], per_bar: [gold, red, blue] };
    expect(checkOf(mode)?.samples).toEqual(expect.arrayContaining(Object.keys(patterns)));
    for (const [value, fills] of Object.entries(patterns)) {
      const good = await observe([bars()], [bars(fills)], { [mode]: value });
      good.check(mode, true);
      expect(good.saves).toContainEqual(value === "per_bar"
        ? { [mode]: value, [colour]: { items: { 0: "accent", 1: "error" } } } : { [mode]: value });
      const wrong = await observe([bars()], [bars([blue, gold, green])], { [mode]: value });
      wrong.check(mode, false);
    }
    const mix = "color(srgb 0.156863 0.392157 0.392157)";
    (await observe([bars()], [bars([blue, mix, green], 5)], { [mode]: "position" })).check(mode, true);
    (await observe([bars()], [bars([blue])], { [mode]: "one" })).check(mode, false);
  });

  it("reads filled cells and continuous fills in row order, rejecting swaps, broadcasts and missing fills", async () => {
    const items = { 0: "#B42850", 1: "#DCB400" };
    for (const n of [0, 5]) {
      const good = await observe([bars()], [bars([red, gold, blue], n)], { [colour]: { items } });
      good.check(colour, true);
      expect(good.saves).toContainEqual({ [mode]: "per_bar", [colour]: { items } });
      for (const fills of [[gold, red, blue], [red, red, red], [red]]) {
        (await observe([bars()], [bars(fills, n)], { [colour]: { items } })).check(colour, false);
      }
    }
    const mixed = bars([red, gold, blue], 5);
    mixed.querySelector("[data-lg-dyn-bar-seg]")!.css["background-color"] = green;
    (await observe([bars()], [mixed], { [colour]: { items } })).check(colour, false);
    const second = { [colour]: { items: { 1: "error" } } };
    (await observe([bars()], [bars([green, red, blue])], second)).check(colour, true);
    (await observe([bars()], [bars([red, red, red])], second)).check(colour, false);
    const defaults = bars(["rgb(39, 101, 145)", "rgb(181, 23, 158)", blue]);
    (await observe([bars()], [defaults])).check(colour, true);
  });
});
