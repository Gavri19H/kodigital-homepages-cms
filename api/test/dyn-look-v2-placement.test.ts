import { isDeepStrictEqual } from "node:util";
import { parse } from "postcss";
import { describe, expect, it } from "vitest";
import { studioCanvasDocument } from "../src/admin/leadgen/ui-section-studio";
import admin from "../src/admin/router";
import type { LeadgenSectionContent } from "../src/public/leadgen/components/content-schema";
import { projectSectionComponents, type LeadgenPublicConfig } from "../src/public/leadgen/config-dto";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import { resolveTokens, THEME_RECORD_ROLE_KEYS } from "../src/public/leadgen/designs/theme";
import { LEADGEN_THEMES_KV_KEY } from "../src/public/leadgen/designs/theme-store";
import { LOOK_SCOPE, LOOK_SHAPE, lookCss, partLookSheet, themeLookSheet, type LookValues } from "../src/public/leadgen/look";
import { lookSideCss } from "../src/public/leadgen/look/css";
import { dynamicPageCss } from "../src/public/leadgen/serve";
import { buildEnv, makeFakeDb } from "./helpers/admin-test-kit";
import { makeKvStub } from "./helpers/leadgen-analytics-harness";

const design = getFunnelDesign();
const bp = design.breakpoints;
const phone = `@container lg-page (max-width: ${bp.mobileMax})`;
const desktop = `@container lg-page (min-width: ${bp.desktopMin})`;
const draw = (values: LookValues, role = "headline") => lookCss(".root", { [role]: values }, bp, {
  roles: [{ id: role, label: role, owner: "S2", elements: [{ part: "part-headline", selector: ".item" }],
    states: { hover: "&:hover" } }],
});

// Keep the selector (including the part tag), breakpoint and priority, ignoring unrelated page chrome.
function declarations(css: string): string[] {
  const out: string[] = [];
  parse(css).walkRules(rule => {
    if (!rule.selector.startsWith(LOOK_SCOPE + " ") || !rule.selector.includes("h1.lg-headline")) return;
    const block = rule.parent?.type === "atrule" ? `@${rule.parent.name} ${rule.parent.params} ` : "";
    rule.walkDecls(d => {
      out.push(`${block}${rule.selector} ${d.prop}:${d.value}${d.important ? "!important" : ""}`);
    });
  });
  return out.sort();
}

async function checkPlaces(key: string, value: string | number | boolean) {
  const saved = { headline: { [key]: value } };
  const content: LeadgenSectionContent = { components: [{
    type: "QuestionHeadline", question_id: "title", props: { text: "Title" },
    look: { headline: { [key + "@desktop"]: value } },
  }] };
  const config = { sections: [{ components: projectSectionComponents(content.components) }] } as LeadgenPublicConfig;
  const tokens = resolveTokens(design);
  const { kv, store } = makeKvStub();
  store.set(LEADGEN_THEMES_KV_KEY, JSON.stringify({ sample: {
    id: "sample", name: "Sample", looks: saved,
    roles: Object.fromEntries(THEME_RECORD_ROLE_KEYS.map(k => [k, "#345678"])),
    typography: { headline_font: "Inter", body_font: "Inter", base_px: 16 },
    controls: { field_height: "medium", button_size: "m", corners: "rounded" },
  } }));
  // Framed Preview adds draft parts to the visitor sheet. Play draws both levels in the unit's own sheet.
  async function preview(options: Record<string, unknown>) {
    const response = await admin.request("/api/admin/leadgen/sections/preview", {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ content_json: content, engine: "dyn", theme_id: "sample", ...options }),
    }, buildEnv(makeFakeDb().db, kv));
    expect(response.status).toBe(200);
    return (await response.json() as { preview: { css: string } }).preview.css;
  }
  const canvas = studioCanvasDocument(content, design, undefined, { ...tokens, looks: saved, engine: { marker: true, framePacks: 0 } });
  const sheets = {
    page: dynamicPageCss(config, null, tokens.roles, [], "", undefined, design, { saved }),
    canvas: /^<style>([\s\S]*?)<\/style>/.exec(canvas)![1]!,
    preview: await preview({ frame_context: { default: true }, studio_preview: true }),
    play: await preview({ studio_play: true, runtime: true }),
  };
  const theme = themeLookSheet(LOOK_SCOPE, { saved }, bp);
  const part = partLookSheet(LOOK_SCOPE, content.components, bp);
  expect(theme).toContain(`${LOOK_SCOPE} h1.lg-headline{`);
  expect(part).toContain("[data-lg-look=");
  expect(part).toContain(desktop);
  const expected = declarations(theme + part);
  const differences = (places: typeof sheets) => Object.entries(places)
    .filter(([, css]) => !isDeepStrictEqual(declarations(css), expected)).map(([place]) => place);
  expect(differences(sheets), key).toEqual([]);
  if (key === "place.offset_x") {
    const dropped = sheets.preview.replace(`translate:${value}px 0px!important`, "");
    expect(differences({ ...sheets, preview: dropped })).toEqual(["preview"]);
  }
}

describe("v2 placement", () => {
  it("place.offset_x translates horizontally and resets on phones without a phone key", () => {
    expect(draw({ "place.offset_x": -48 })).toBe(".root .item{translate:-48px 0px!important}" +
      "body:has(.root){container:lg-page / inline-size!important}" + phone + "{.root .item{translate:none!important}}");
    expect(draw({ "place.offset_x": 49, "place.offset_x@phone": -49 })).toBe("");
  });

  it("place.offset_y translates vertically, including a phone-only value and explicit zero", () => {
    expect(draw({ "place.offset_y@phone": 48 })).toBe("body:has(.root){container:lg-page / inline-size!important}" +
      phone + "{.root .item{translate:0px 48px!important}}");
    expect(draw({ "place.offset_y": 0, "place.left@phone": 3 })).toContain(
      phone + "{.root .item{margin-left:3px!important;translate:none!important}}");
    expect(draw({ "place.offset_y@desktop": -7 })).not.toContain(phone);
  });

  it("place.self aligns the element on both axes", () => {
    for (const align of ["start", "center", "end", "stretch"]) {
      expect(draw({ "place.self": align })).toBe(`.root .item{justify-self:${align}!important;align-self:${align}!important}`);
    }
  });

  it("place.content_align moves the contents and their text together", () => {
    for (const [align, flex] of [["left", "flex-start"], ["center", "center"], ["right", "flex-end"]] as const) {
      const values = { "place.content_align": align };
      expect(draw(values, "button")).toBe(`.root .item{justify-content:${flex}!important;text-align:${align}!important}`);
      expect(draw(values, "info_card")).toBe(`.root .item{align-items:${flex}!important;text-align:${align}!important}`);
      const answers = lookCss(LOOK_SCOPE, { answer_card: values }, bp);
      expect(answers).toContain(`.lg-btn-answer[data-lg-choice]{justify-content:${flex}!important`);
      expect(answers).toMatch(new RegExp(`\\.lg-card\\[data-lg-choice\\]\\{[^}]*align-items:${flex}!important`));
    }
    const stacked = draw({ "place.content_align": "right", "place.layout": "row", "place.layout@phone": "stack" });
    expect(stacked.split(phone)[1]).toContain("align-items:flex-end!important");
  });

  it("place.bleed reaches the inline edges and can be switched off without changing vertical gaps", () => {
    const css = draw({ "place.above": 13, "place.below": 9, "place.bleed": true, "place.bleed@phone": false });
    expect(css).toContain("margin-top:13px!important;margin-bottom:9px!important");
    expect(css).toContain("margin-inline:calc(50% - 50cqi)!important");
    expect(css).toContain("width:100cqi!important");
    expect(css).toContain("padding-inline:0!important");
    expect(css.split(phone)[1]).toContain("margin-inline:0!important");
    const picture = draw({ "place.bleed": true, "place.order": "before", "place.order@desktop": "after" }, "answer_picture");
    const edge = "calc(-1 * var(--lg-l2-side-pad,var(--lg-space-md)))";
    expect(picture).not.toContain("100cqi");
    expect(picture).toContain(`margin-inline:${edge} auto!important`);
    expect(picture.split(desktop)[1]).toContain(`margin-inline:auto ${edge}!important`);
    expect(draw({ "place.bleed": true }, "answer_picture")).toContain("min-width:calc(100% + 2 * var(--lg-l2-side-pad,");
    const column = draw({ "box.pad.left": 16, "place.bleed": true }, "column");
    expect(column).toContain("padding-left:16px!important");
    expect(column).toContain("padding-right:0!important");
    expect(column).not.toContain("padding-inline:");
    const gaps = { "place.above": 13, "place.below": 9, "place.above_after.sub_line": 7 };
    const side = (extra: LookValues) => lookSideCss(LOOK_SCOPE, { headline: { ...gaps, ...extra } }, bp);
    expect(side({})).toContain("@scope");
    expect(side({ "place.bleed": true, "place.order": "before", "place.offset_y": 2 })).toBe(side({}));
    expect(draw({ "place.left": 5 })).toBe(".root .item{margin-left:5px!important}");
  });

  it("place.order reorders siblings or changes their stacking order", () => {
    for (const [order, index] of [["before", -1], ["after", 1]] as const) {
      expect(draw({ "place.order": order })).toContain(`order:${index}!important`);
    }
    for (const [layer, index] of [["behind", -1], ["above", 1]] as const) {
      const css = draw({ "place.order": layer });
      expect(css).toContain("position:relative!important");
      expect(css).toContain(`z-index:${index}!important`);
    }
    const switched = draw({ "place.order": "behind", "place.order@phone": "after" });
    expect(switched.split(phone)[1]).toContain("order:1!important;z-index:auto!important");
  });

  it("composes axes with scale, inherits only on desktop and compares all six keys in the four places", async () => {
    const base = { "place.offset_x": 17, "place.offset_y": -8, "state.hover.scale": 1.12 };
    const css = draw({ ...base, "place.offset_x@desktop": 3, "place.offset_y@phone": 9 });
    expect(css).toContain(".root .item{translate:17px -8px!important}.root .item:hover{transform:scale(1.12)!important}");
    expect(css).toContain(desktop + "{.root .item{translate:3px -8px!important}}");
    expect(css).toContain(phone + "{.root .item{translate:0px 9px!important}}");
    expect(draw({ ...base, "place.offset_x@phone": -5 })).toContain(phone + "{.root .item{translate:-5px 0px!important}}");
    expect(draw({ ...base, "place.offset_x@phone": 0, "place.offset_y@phone": -3 }))
      .toContain(phone + "{.root .item{translate:0px -3px!important}}");
    expect(draw({ "place.row": "own", "place.region": "top", "place.variant": "buttons" }, "answer_card")).toBe("");
    const samples = { "place.offset_x": 17, "place.offset_y": -8, "place.self": "stretch",
      "place.content_align": "right", "place.bleed": true, "place.order": "behind" };
    for (const [key, value] of Object.entries(samples)) {
      expect(LOOK_SHAPE.values).toHaveProperty([key]);
      await checkPlaces(key, value);
    }
  });
});
