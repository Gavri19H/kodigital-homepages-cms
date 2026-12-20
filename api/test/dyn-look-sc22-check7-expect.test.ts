// Run the actual Check 7 page reader on drawings supplied independently of the save.
import { createContext, runInContext } from "node:vm";
import { describe, expect, it, vi } from "vitest";
import { WIDTHS, checkLoad, checkOf, type LoadInput, type Width } from "../scripts/dyn-look/check7";
import { LOOK_SCOPE, LOOK_SHAPE, roleById, validateLook, type LookValues } from "../src/public/leadgen/look";
import type { MapRow } from "../src/public/leadgen/look/map/index";

const rows = vi.hoisted(() => [] as MapRow[]);
vi.mock(import("../src/public/leadgen/look/map/index"), async original => ({ ...await original(), MAP_ROWS: rows }));

class Box {
  parentElement: Box | null = null;
  children: Box[] = [];
  attrs = new Map<string, string>();
  style = {};
  css: Record<string, string> = {};
  constructor(readonly selector: string, readonly left = 10, readonly width = 320, readonly top = 0) {}
  add(child: Box) { child.parentElement = this; this.children.push(child); return child; }
  matches(s: string) { return s === LOOK_SCOPE || s === this.selector || this.selector.split(/(?=\.)/).includes(s); }
  closest(s: string): Box | null { return this.matches(s) ? this : this.parentElement?.closest(s) ?? null; }
  querySelector(s: string): Box | null {
    return this.children.find(child => child.matches(s)) ?? this.children.map(child => child.querySelector(s)).find(Boolean) ?? null;
  }
  getAttribute(k: string) { return this.attrs.get(k) ?? null; }
  setAttribute(k: string, v: string) { this.attrs.set(k, v); }
  getClientRects() { return this.css.display === "none" ? [] : [{}]; }
  getBoundingClientRect() { return { left: this.left, top: this.top, width: this.width, height: 30 }; }
}

// The content runs from 22 to 302. The asymmetric insets matter to all three alignments.
const padding = { "padding-left": "12px", "padding-right": "28px" };
function picture(left: number) {
  const region = new Box(".lg-frame-region.lg-frame-image");
  Object.assign(region.css, padding);
  region.add(new Box(".lg-frame-image-wrap", left, 80)).add(new Box(".lg-frame-image-img", left, 80));
  return region;
}

function logos(top: number, first = 92, second = 152, grid = false) {
  // Keep DOM order fixed even when the drawn order changes.
  const frame = new Box(".lg-frame");
  frame.add(new Box(".lg-frame-header", 10, 320, 60));
  frame.add(new Box(".lg-frame-slot", 10, 320, 180));
  frame.add(new Box(".lg-frame-footer", 10, 320, 300));
  const region = frame.add(new Box(".lg-frame-region.lg-frame-brand-logos", 10, 320, top));
  Object.assign(region.css, padding);
  const strip = region.add(new Box(".lg-logo-strip", 22, 280, top));
  strip.css = { display: grid ? "grid" : "flex", "column-gap": "20px", "grid-template-columns": grid ? "130px 130px" : "none" };
  strip.add(new Box(".lg-logo-strip-img", first, 40, top));
  strip.add(new Box(".lg-logo-strip-img", second, 80, top));
  return region;
}

function footer(type: string, before = "none") {
  const region = new Box(".lg-frame-region.lg-frame-footer");
  const list = region.add(new Box(".lg-frame-footer2-list"));
  for (let i = 0; i < 2; i++) list.add(new Box("li")).css = {
    display: "list-item", "list-style-type": type, "list-style-image": "none", "::marker:content": "normal", "::before:content": before,
  };
  return region;
}

type Field = { role: string; key: string; path: string };
async function observe(field: Field, width: Width, value: string, before: Box, after: Box, only = false) {
  const { role, key, path } = field;
  // Restrict the binding to one choice for the case where every bound sample matches the baseline.
  rows[0] = {
    entry: "theme-frame", control: "theme-frame/" + path, role, kind: "look", look_kind: "value", look: [key],
    binding: { kind: "widget", owner: "frame", path: "", owns: [path], fields: [field],
      valueMap: only ? [{ option: value, stored: value }] : [] },
    options: {}, desktop: false, why: "", owner: "S2",
  };
  const saves: LookValues[] = [];
  let target: Box;
  const document = {
    body: { appendChild() {} }, createElement: () => ({ style: {}, remove() {} }), getAnimations: () => [],
    querySelectorAll: (s: string) => target.matches(s) || (s === "[data-check7]" && target.attrs.has("data-check7")) ? [target] : [],
    querySelector: (s: string) => s === '[data-check7="0"]' ? target : null,
  };
  const context = createContext({ window: {}, document, innerWidth: width, setTimeout() {},
    getComputedStyle: (box: Box, pseudo?: string) => ({
      getPropertyValue: (p: string) => box.css[pseudo ? pseudo + ":" + p : p] ?? "",
    }),
  });
  const page = { mouse: { move() {} }, route() {}, goto() {}, evaluate: (code: string) => runInContext(code, context) };
  const { results } = await checkLoad({
    role: roleById(role)!, page: page as unknown as LoadInput["page"], first: { [key]: [value] },
    async draw(look) {
      target = before;
      if (look && key in look) {
        saves.push(look);
        target = after;
        // Even a stale redraw can echo the save and set text-align on the outer region.
        target.setAttribute("data-lg-look", JSON.stringify(look));
        if (key === "place.frame_align") target.css["text-align"] = value;
      }
      return "";
    },
  });
  expect(saves).toEqual([{ [key]: value }]);
  expect(validateLook({ [role]: saves[0] }, "theme")).toEqual([]);
  return results.get(key)!;
}

async function exercise(field: Field, width: Width, drawings: Record<string, () => Box>) {
  const { role, key } = field, values = Object.keys(drawings);
  expect(LOOK_SHAPE.values[key]).toMatchObject({ enum_per_role: { [role]: values } });
  expect(checkOf(key)).toMatchObject({ markup: true, samples: expect.arrayContaining(values) });
  const samples = Object.entries(drawings);
  for (const [i, [value, correct]] of samples.entries()) {
    const [, before] = samples[(i + 1) % samples.length]!;
    const [, wrong] = samples.at(i - 1)!;
    const good = await observe(field, width, value, before(), correct());
    expect(good.ok, good.message).toBe(true);
    const bad = await observe(field, width, value, before(), wrong());
    expect(bad.ok, bad.message).toBe(false);
    expect(bad.message).toContain(key);
    expect(bad.message).toContain("but the place draws");
    const same = await observe(field, width, value, correct(), correct(), true);
    expect(same.ok, same.message).toBe(false);
    expect(same.message).toContain("proves nothing");
  }
}

describe("planted frame drawings", () => {
  it("measures place.frame_align on the picture, the logo row and each grid cell", async () => {
    const key = "place.frame_align";
    const brand = { role: "brand_strip", key, path: "brand_logos.align" };
    for (const width of WIDTHS) {
      await exercise({ role: "frame_image", key, path: "images.$row.align" }, width, {
        left: () => picture(22), center: () => picture(122), right: () => picture(222),
      });
      await exercise(brand, width, width === 390 ? {
        left: () => logos(240, 22, 172, true), center: () => logos(240, 67, 197, true), right: () => logos(240, 112, 222, true),
      } : {
        left: () => logos(240, 22, 82), center: () => logos(240), right: () => logos(240, 162, 222),
      });
    }
    const mixed = await observe(brand, 390, "center", logos(240, 22, 172, true), logos(240, 67, 172, true));
    expect(mixed.ok).toBe(false);
    expect(mixed.message).toContain("mixed logo alignments");
  });

  it("measures place.brand_slot against the visible header, section and footer", async () => {
    const field = { role: "brand_strip", key: "place.brand_slot", path: "brand_logos.slot" };
    for (const width of WIDTHS) await exercise(field, width, {
      above_section: () => logos(120), below_section: () => logos(240), above_header: () => logos(0), below_footer: () => logos(360),
    });
    const ambiguous = logos(240);
    ambiguous.parentElement!.querySelector(".lg-frame-footer")!.css.display = "none";
    expect((await observe(field, 1280, "below_section", logos(120), ambiguous)).ok).toBe(false);
    expect((await observe(field, 1280, "above_section", logos(240), logos(170))).ok).toBe(false);
  });

  it("measures text.list_style on list items and requires the visible replacement check", async () => {
    const field = { role: "footer_row", key: "text.list_style", path: "footer.blocks.$row.list_style" };
    for (const width of WIDTHS) await exercise(field, width, {
      unordered: () => footer("disc"), ordered: () => footer("decimal"), check: () => footer("none", '"✓"'),
    });
    const hidden = footer("none", '"✓"');
    hidden.querySelector("li")!.css["::before:visibility"] = "hidden";
    const extra = footer("none", '"✓"');
    extra.querySelector("li")!.css["::marker:content"] = '"•"';
    for (const bad of [footer("none"), footer("disc", '"✓"'), hidden, extra, new Box(".lg-frame-region.lg-frame-footer")]) {
      const result = await observe(field, 390, "check", footer("disc"), bad);
      expect(result.ok, result.message).toBe(false);
      expect(result.message).toContain(field.key);
    }
  });
});
