import { beforeAll, describe, expect, it } from "vitest";
import {
  LOOK_SCOPE, lookAttrs, lookCss, mergeThemeLooks, partLookSheet, themeLookSheet, type Looks, type LookValues,
} from "../src/public/leadgen/look/index";

// Reuse I4's normalisation of scoped selectors, declarations and container blocks without collecting its tests.
let i4: typeof import("./dyn-look-i4-four-places.test");
beforeAll(async () => { i4 = await import("./dyn-look-i4-four-places.test"); }, 120_000);

const BP = { desktopMin: "760px", mobileMax: "490px" };
const blocks = ["", "@container lg-page (min-width: 760px) ", "@container lg-page (max-width: 490px) "];
const selector = "p.lg-subheadline";
const read = (css: string) => i4.lookDeclarations(`<style>${css}</style>`, "sub_line", [selector]);

function fourPlaces(saved: Looks, funnel: Looks, part: Looks) {
  const looks = { saved, funnel, breakpoints: BP };
  const components = [{ look: part }];
  const nodes = [{ children: [{ look: part }] }];
  const tag = `[data-lg-look="${lookAttrs({ look: part })["data-lg-look"]}"]`;
  const visitor = (sections: { components: typeof components }[]) =>
    themeLookSheet(LOOK_SCOPE, looks, BP) + partLookSheet(LOOK_SCOPE, sections.flatMap(section => section.components), BP);
  const sheets = {
    page: visitor([{ components }]),
    canvas: themeLookSheet(LOOK_SCOPE, { saved: mergeThemeLooks(saved, funnel) }, BP) +
      partLookSheet(LOOK_SCOPE, nodes, BP),
    // A framed preview already has the visitor's theme sheet before it adds the draft parts.
    preview: visitor([]) + partLookSheet(LOOK_SCOPE, nodes, looks.breakpoints),
    play: themeLookSheet(LOOK_SCOPE, looks, looks.breakpoints) + partLookSheet(LOOK_SCOPE, nodes, looks.breakpoints),
  };
  const maps = Object.fromEntries(Object.entries(sheets).map(([place, css]) => [place, read(css)]));
  expect(i4.declarationDifferences(maps)).toEqual([]);
  return { sheets, maps, page: maps.page!, tag };
}

function checkPasses(values: LookValues, expected: [string, string, string], suffix = "") {
  const look = { sub_line: values };
  const { page, tag } = fourPlaces(look, {}, look);
  for (const [i, block] of blocks.entries()) {
    for (const target of [selector, selector + tag, `${tag} ${selector}`]) {
      const key = `sub_line: ${block}${target}${suffix}`;
      expect(page.get(key), key).toBe(expected[i]);
    }
  }
}

describe("box and size declarations in the page, canvas, preview and Play sheets", () => {
  it("restricts box.border.sides and restores the stored border when the sides change", () => {
    checkPasses({
      "box.border.width": 3, "box.border.style": "dashed", "box.border.colour": "#123456",
      "box.border.sides": "top", "box.border.sides@desktop": "all", "box.border.sides@phone": "bottom",
    }, [
      "border-bottom-style:none!important;border-color:#123456!important;border-left-style:none!important;" +
        "border-right-style:none!important;border-style:dashed!important;border-width:3px!important",
      "border-style:dashed!important",
      "border-left-style:none!important;border-right-style:none!important;border-style:dashed!important;border-top-style:none!important",
    ]);
    // If the design supplies the style, switching sides must restore the saved width without imposing a style.
    checkPasses({
      "box.border.width": 2, "box.border.sides": "bottom", "box.border.sides@desktop": "top", "box.border.sides@phone": "all",
    }, [
      "border-left-width:0!important;border-right-width:0!important;border-top-width:0!important;border-width:2px!important",
      "border-bottom-width:0!important;border-left-width:0!important;border-right-width:0!important;border-width:2px!important",
      "border-width:2px!important",
    ]);
  });

  it("lets box.visible hide a layout and restore it without overriding the hidden attribute", () => {
    checkPasses({
      "place.layout": "grid", "box.visible": false, "box.visible@desktop": true, "place.layout@phone": "row",
    }, ["display:none", "display:grid", "display:none"], ":not([hidden])");
    checkPasses({ "box.visible": true, "box.visible@desktop": false, "box.visible@phone": false },
      ["display:revert", "display:none", "display:none"], ":not([hidden])");
    const titles = themeLookSheet(LOOK_SCOPE, { saved: { answer_text: { "box.visible": false, "size.width@desktop": "80px" } } }, BP);
    expect(titles).toContain("width:80px!important");
    expect(titles).not.toContain("display:inline-block");
  });

  it("leaves a date input's inline display:none in control when the part requests visible", () => {
    // mountDateLook replaces the native .lg-input and sets aria-hidden, without setting hidden.
    const part = { look: { input: { "box.visible": true } } };
    const tag = `[data-lg-look="${lookAttrs(part)["data-lg-look"]}"]`;
    const css = themeLookSheet(LOOK_SCOPE, { saved: { input: { "box.visible": false } } }, BP) +
      partLookSheet(LOOK_SCOPE, [part], BP);
    const rules = i4.lookDeclarations(`<style>${css}</style>`, "input", [".lg-input"]);
    for (const target of [`.lg-input${tag}`, `${tag} .lg-input`]) {
      expect(rules.get(`input: ${target}:not([hidden])`)).toBe("display:revert");
    }
  });

  it("turns only a fixed element's matching spacing into a safe-area inset", () => {
    const elements = [
      { part: "page", selector: ".lower", fixedEdge: "bottom" as const },
      { part: "page", selector: ".upper", fixedEdge: "top" as const },
      { part: "page", selector: ".inline" },
    ];
    const roles = [{ id: "sub_line" as const, label: "Message", owner: "S3" as const, elements }];
    expect(themeLookSheet(LOOK_SCOPE, undefined, BP, { roles })).toBe("");
    const saved = { sub_line: { "place.above": 12, "place.below": 24 } };
    const css = lookCss(LOOK_SCOPE, saved, BP, { roles });
    expect(css).toBe(
      `${LOOK_SCOPE} .lower{bottom:max(24px,env(safe-area-inset-bottom))!important}` +
      `${LOOK_SCOPE} .upper{top:max(12px,env(safe-area-inset-top))!important}` +
      `${LOOK_SCOPE} .inline{margin-top:12px!important;margin-bottom:24px!important}`);
    const resets = themeLookSheet(LOOK_SCOPE, { saved }, BP, { roles }).slice(css.length);
    expect(resets).toContain(".inline");
    expect(resets).not.toMatch(/\.(lower|upper)/);
  });

  it("maps size.box_sizing to the content and border boxes", () => {
    checkPasses({ "size.box_sizing": "border", "size.box_sizing@desktop": "content", "size.box_sizing@phone": "content" },
      ["box-sizing:border-box!important", "box-sizing:content-box!important", "box-sizing:content-box!important"]);
  });

  it("writes size.basis in pixels including zero without resetting other flex properties", () => {
    checkPasses({ "size.basis": 120, "size.basis@desktop": 2000, "size.basis@phone": 0 },
      ["flex-basis:120px!important", "flex-basis:2000px!important", "flex-basis:0px!important"]);
  });

  it("keeps funnel and part precedence, detects a dropped declaration and leaves unset values alone", () => {
    const { sheets, maps, page, tag } = fourPlaces({
      sub_line: { "box.border.sides": "bottom", "box.border.style": "solid", "box.visible": false,
        "place.layout": "row", "size.box_sizing": "content", "size.basis": 80 },
    }, { sub_line: { "box.visible": true, "size.basis": 140, "box.border.style@desktop": "dotted" } },
    { sub_line: { "size.box_sizing": "border", "size.basis@phone": 16 } });
    expect(page.get(`sub_line: ${selector}`)).toBe("border-left-style:none!important;border-right-style:none!important;" +
      "border-style:solid!important;border-top-style:none!important;box-sizing:content-box!important;" +
      "flex-basis:140px!important;flex-direction:row!important");
    expect(page.get(`sub_line: ${selector}:not([hidden])`)).toBe("display:flex");
    expect(page.get(`sub_line: ${blocks[1]}${selector}`)).toBe("border-left-style:none!important;border-right-style:none!important;" +
      "border-style:dotted!important;border-top-style:none!important");
    expect(page.get(`sub_line: ${selector}${tag}`)).toBe("box-sizing:border-box!important");
    expect(page.get(`sub_line: ${blocks[2]}${tag} ${selector}`)).toBe("flex-basis:16px!important");
    const dropped = sheets.preview.replace("flex-basis:140px!important", "");
    expect(dropped).not.toBe(sheets.preview);
    expect(i4.declarationDifferences({ ...maps, preview: read(dropped) })).toEqual([expect.stringContaining(`${selector}: preview`)]);

    const invalid = { sub_line: { "box.border.sides": "left", "box.visible": "false", "size.box_sizing@phone": "auto", "size.basis@desktop": -1 } };
    for (const sheet of Object.values(fourPlaces(invalid, {}, invalid).sheets)) expect(sheet).toBe("");
    expect(themeLookSheet(LOOK_SCOPE, { saved: { sub_line: { "box.border.width": 2, "place.layout": "grid" } } }, BP))
      .toBe(`${LOOK_SCOPE} ${selector}{border-width:2px!important}${LOOK_SCOPE} ${selector}:not([hidden]){display:grid}`);
  });
});
