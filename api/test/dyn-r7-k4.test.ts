import { readFileSync } from "node:fs";
import { afterEach, expect, it, vi } from "vitest";
import { renderComponent } from "../src/public/leadgen/components/presets";
import { validateSectionContent, type LeadgenComponentNode } from "../src/public/leadgen/components/content-schema";
import { projectSectionComponents, type LeadgenPublicConfig } from "../src/public/leadgen/config-dto";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import { resolveTokens } from "../src/public/leadgen/designs/theme";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { answerMediaPreviewCss } from "../src/public/leadgen/dynamic/l2/media";
import { photoCardCss } from "../src/public/leadgen/dynamic/l2/answer-cards";
import { choiceLookCss } from "../src/public/leadgen/dynamic/l2/shared/choice-look-css";
import { cardLookCss } from "../src/public/leadgen/dynamic/l5/card-look";
import { conditionMet } from "../src/public/leadgen/runtime/dependencies";
import { dynamicPageCss } from "../src/public/leadgen/serve";
import { withPlainMediaUrls } from "../src/public/templates/responsive-img";
import { parseHtml } from "./helpers/mini-dom";

ensureDynamicRegistered();
afterEach(() => vi.useRealTimers());
const sections: { id: number; content_json: string }[] = JSON.parse(readFileSync(
  new URL("./fixtures/prod-config-fixture/leadgen_sections.json", import.meta.url), "utf8"));
const design = getFunnelDesign();
function parts(id: number): LeadgenComponentNode[] {
  return JSON.parse(sections.find(section => section.id === id)!.content_json).components;
}
function question(id: number, dyn: Record<string, unknown> = {}) {
  const part = parts(id).find(p => p.internal_field)!;
  return { ...part, props: { ...part.props, dyn: { ...part.props?.dyn as object, ...dyn } } };
}
function draw(node: LeadgenComponentNode) {
  const components = projectSectionComponents([node], true);
  const config = { sections: [{ components }] } as LeadgenPublicConfig;
  return {
    component: components[0]!,
    visitor: renderComponent(node, design),
    css: dynamicPageCss(config, null, resolveTokens(design).roles),
    preview: withPlainMediaUrls(() => renderComponent(node, design)),
    canvasCss: answerMediaPreviewCss([node]),
  };
}

it("A7 Walk 23, WF goals and picture rows use answer heights, without overriding a sized answer", () => {
  for (const [id, height, pixels] of [[83,"medium",68],[123,"large",96],[130,"large",96],[97,"medium",68]] as const) {
    const node = { ...question(id), design_overrides: { size: { height } } };
    const { css, canvasCss } = draw(node);
    for (const sheet of [css, canvasCss]) expect(sheet).toContain("min-height:" + pixels + "px!important");
    expect(answerMediaPreviewCss([node], true)).not.toContain("min-height:" + pixels + "px!important");
  }
});
it("A7 Walk 01 can remove the border, add a soft shadow and size the radio circle", () => {
  const node = question(84, { choice_look: { look: "list_circles", no_border: true, shadow: "soft", circle_size: 26 } });
  expect(validateSectionContent({ components: [node] }).errors).toEqual([]);
  expect(draw(node).component.dyn?.choice_look).toMatchObject({ no_border: true, shadow: "soft", circle_size: 26 });
  expect(draw(node).visitor).toContain("--lg-circle-size:26px");
});
it("A6 Walk 01 retains its native emoji when Icon cards become List with circles", () => {
  const node = { ...question(84, { choice_look: { look: "list_circles", circle_side: "right" } }), type: "ButtonAnswerGroup" as const };
  const drawn = draw(node);
  expect(drawn.component.dyn?.answer_media).toMatchObject({ place: "left", items: { community: { kind: "emoji", emoji: "🤝" } } });
  expect(drawn.preview).toContain('data-l2-media="emoji"');
  expect(drawn.preview).toContain('data-l2-circle="right"');
});
it("A6 WF level draws signal icons instead of a text key and keeps the small line", () => {
  const node = { ...question(124, { answer_media: { place: "right", size: "m" } }), type: "IconCardAnswerGrid" as const };
  node.choices = node.choices!.map((choice, i) => ({ ...choice, icon: "signal-" + (i + 1) }));
  expect(validateSectionContent({ components: [node] }).errors).toEqual([]);
  for (const html of [draw(node).visitor, draw(node).preview]) {
    expect(html).toContain('data-signal="1"');
    expect(html).toContain('data-l2-place="right"');
    expect(html).toContain("lg-card-subtitle");
  }
});
it("A6 Walk 11 and WF body type size side photos independently of label bands and tile width", () => {
  const body = question(130, { choice_look: { look: "picture_right" }, answer_media: { place: "right", size: "xl", bleed: true, tile_size: "large" } });
  const legs = question(97, { answer_media: { ...((question(97).props.dyn as Record<string, object>).answer_media), size: "l" } });
  expect(draw(legs).canvasCss).toContain("--lg-picture-size:56px");
  expect(draw(body).canvasCss).toContain("--lg-picture-size:96px");
  expect(draw(body).visitor).toContain('data-l2-bleed=""');
  expect(draw(body).canvasCss).toContain('data-l2-look="picture_right"');
});
it("A6 WF age round rising photos do not draw an extra empty backdrop", () => {
  const drawn = draw(question(119, { answer_style: { look: "round_pop" } }));
  expect(drawn.preview).toContain('data-r6-answer-look="round_pop"');
  expect(drawn.preview).not.toContain("background:var(--lg-dyn-role-surface_wash,#eef1f5)");
  const setting = { picture: "round_pop", label: "pill" };
  const theme = photoCardCss(setting);
  expect(theme).not.toContain("var(--lg-dyn-role-surface_wash");
  expect(theme).toContain("::before{content:none}");
  expect(cardLookCss(setting)).toContain("border-radius:999px");
});
it.each([74, 79, 85, 97])("A8 explicit Filled draws a solid picked answer with white words on section %i", id => {
  const node = question(id);
  Object.assign(node.props, { selected_marker: "wash" });
  const drawn = draw(node);
  for (const sheet of [drawn.css, drawn.canvasCss]) {
    expect(sheet).toContain("background:var(--lg-picked-fill)!important");
    expect(sheet).toContain("color:#fff!important");
  }
  expect(draw(question(id)).canvasCss).not.toContain("--lg-picked-fill");
});
it("A13 Walk 13 accepts Underline on the converted fields and centres the switch", () => {
  const node = question(71, { field_appearance: { look: "underline", underline_weight: 3, underline_colour: "brand_primary",
    unit_position: "beside", unit_size: 20, unit_colour: "text_muted" } });
  Reflect.deleteProperty(node.props.dyn, "number_look");
  node.layout = { align: "center" };
  expect(validateSectionContent({ components: [node] }).errors).toEqual([]);
  const drawn = draw(node);
  expect(drawn.visitor).toContain('data-p03-look="underline"');
  expect(drawn.visitor).toContain('data-l2-align="center"');
  expect(drawn.preview).toContain('data-l2-proxy="ft"');
  expect(drawn.preview).toContain('data-l2-proxy="in"');
  expect(drawn.preview).toContain("--lg-unit-size:20px");
  expect(drawn.preview).toContain("text-align:center;--lg-unit-align:center");
  expect(drawn.preview).toMatch(/\[data-unit-position=beside\] \.l2-digits \{[^}]*justify-content:var\(--lg-unit-align/);
});
it("A14 Walk 16 can draw a filled, large bold dropdown and cap Medium at its container", () => {
  const node = question(78, { field_appearance: { look: "arrow", box_fill: "surface_wash", text_size: 28, text_weight: 700 } });
  node.design_overrides = { size: { width: "m", height: "large" } };
  expect(validateSectionContent({ components: [node] }).errors).toEqual([]);
  const drawn = draw(node);
  for (const html of [drawn.visitor, drawn.preview]) {
    expect(html).toContain("--lg-box-text:28px");
    expect(html).toContain("--lg-box-weight:700");
    expect(html).toContain("var(--lg-dyn-role-surface_wash");
  }
  expect(drawn.preview).toContain("max-width:100%");
  expect(drawn.css).toContain("min-height:calc(1em + 50px)");
  const mediumOnly = draw({ ...question(78), design_overrides: { size: { width: "m" } } });
  for (const sheet of [mediumOnly.css, mediumOnly.canvasCss]) {
    expect(sheet).toContain('data-component-type="DropdownQuestion"');
    expect(sheet).toContain("max-width:100%;min-width:0");
  }
});
it("A15 Walk 17 resolves twelve weeks across New Year without storing today or changing an absent default", () => {
  vi.useFakeTimers().setSystemTime(new Date("2026-12-12T12:00:00Z"));
  const node = parts(79).find(p => p.type === "DateQuestion")!;
  expect(draw(node).component.default_answer).toBeUndefined();
  const edited = { ...node, props: { ...node.props, dyn: { date_look: { default_weeks: 12 } } } };
  const drawn = draw(edited);
  expect(drawn.component.default_answer).toEqual({ value: "2027-03-06", answer_source: "default_applied" });
  expect(parseHtml(drawn.preview).querySelector("input")!.getAttribute("value")).toBe("2027-03-06");
  expect(edited.props.dyn.date_look).toEqual({ default_weeks: 12 });
  expect(validateSectionContent({ components: [parts(79)[2]!, edited] }).errors).toEqual([]);
});
it("A35 Walk 16 compares the saved text bound as a number, preserving the stored condition", () => {
  const nodes = parts(78);
  const original = JSON.stringify(nodes);
  const rule = projectSectionComponents(nodes, true).find(node => node.type === "Stack")!.conditional!;
  expect(rule).toMatchObject({ when: "birthYear", op: "gt", value: 1900 });
  expect(conditionMet(rule as never, { birthYear: "1901" })).toBe(true);
  expect(conditionMet(rule as never, { birthYear: "1900" })).toBe(false);
  expect(JSON.stringify(nodes)).toBe(original);
});

it("A7 A8 a choice's own size and marker outrank the group, with safe CSS selectors", () => {
  const node = question(74);
  Object.assign(node.props, { selected_marker: "wash" });
  node.design_overrides = { size: { height: "large" } };
  node.choices![0]!.style = { size: { custom_px: 80 }, selected_marker: "mark" };
  const sheet = draw(node).canvasCss;
  expect(sheet).toContain(':not([data-lg-choice="sedentary"]){box-sizing:border-box;min-height:96px');
  expect(sheet).toContain(':not([data-lg-choice="sedentary"]):is(.lg-selected');
  node.choices![0]!.value = '</style><script>';
  expect(draw(node).canvasCss).not.toContain("</style>");
});

it("A13 placing a unit beside a big number uses a zero placeholder without supplying an answer", () => {
  const node = question(71, { field_appearance: { unit_position: "beside" }, units: { pair: "kg_lbs", start: "a" } });
  const drawn = draw(node);
  expect(drawn.preview).toContain('data-l2-proxy="value" placeholder="0"');
  expect(drawn.preview).toContain('class="l2-unit-label">kg</span>');
  expect(drawn.component.default_answer).toBeUndefined();
});

it("A15 zero weeks means today and a default outside the calendar limits stays empty", () => {
  vi.useFakeTimers().setSystemTime(new Date("2028-02-29T12:00:00Z"));
  const node = parts(79).find(p => p.type === "DateQuestion")!;
  node.props = { ...node.props, dyn: { date_look: { default_weeks: 0 } } };
  expect(draw(node).component.default_answer?.value).toBe("2028-02-29");
  node.props.min = "+1d";
  expect(draw(node).component.default_answer).toBeUndefined();
  expect(parseHtml(draw(node).preview).querySelector("input")!.getAttribute("value")).toBeNull();
});

it("rejects invalid dimensions, colours, date offsets and unknown signal icons", () => {
  for (const [id, group] of [
    [74, { choice_look: { circle_size: 49 } }], [74, { choice_look: { shadow: "url()" } }],
    [71, { field_appearance: { underline_weight: 0 } }], [71, { field_appearance: { unit_colour: "red" } }],
    [78, { field_appearance: { text_weight: "700" } }], [78, { field_appearance: { text_size: 80 } }],
    [124, { answer_media: { place: "right", size: "l", items: { beginner: { kind: "icon", icon: "signal-4" } } } }],
  ] as const) expect(validateSectionContent({ components: [question(id, group)] }).ok).toBe(false);
  for (const weeks of [-1, 0.5, 10000, "12"]) {
    const date = parts(79).find(p => p.type === "DateQuestion")!;
    date.props = { ...date.props, dyn: { date_look: { default_weeks: weeks } } };
    expect(validateSectionContent({ components: [parts(79)[2]!, date] }).errors.some(error => error.path.includes("default_weeks"))).toBe(true);
  }
});

it("A8 Walk 04 keeps the selected band and tick without a second outline or wash", () => {
  const node = question(85);
  const config = { sections: [{ components: projectSectionComponents([node], true) }] } as LeadgenPublicConfig;
  const setting = { label: "band", selected_band: "accent", selected_tick: true };
  const sheet = dynamicPageCss(config, null, resolveTokens(design).roles, [], "", { card_look: setting });
  expect(sheet).toContain("border-color:transparent;box-shadow:none;background:var(--lg-answer-bg");
  expect(sheet).toContain("background:var(--lg-dyn-role-accent)");
  expect(sheet).toContain(photoCardCss(setting));
  expect(photoCardCss({ label: "band" })).toBe("");
});

it("A6 Walk 04 defaults a right picture to Large in both sheets while preserving the original source until Size is edited", () => {
  const node = question(85, { choice_look: { look: "picture_right" } });
  const drawn = draw(node);
  const plain = draw(question(85, { choice_look: {} }));
  for (const view of ["visitor", "preview"] as const) {
    expect(drawn[view].replace(' data-l2-look="picture_right"', "")).toBe(plain[view]);
    expect(drawn[view]).toContain('data-l2-look="picture_right"');
    expect(drawn[view]).not.toContain("data-l2-tile");
  }
  for (const sheet of [choiceLookCss(), drawn.canvasCss]) {
    expect(sheet).toContain('[data-l2-look="picture_right"]:not([data-l2-size]) > button[data-lg-choice] > .lg-card-img{--lg-l2-size:56px}');
    expect(sheet).toContain("width:var(--lg-l2-size,2rem);height:var(--lg-l2-size,2rem)");
  }
  expect(answerMediaPreviewCss([node], true)).not.toContain("--lg-l2-size:56px");
});

it.each([[85, "l", 56], [130, "s", 24], [130, "m", 32], [130, "l", 56], [130, "xl", 96]] as const)(
  "A6 right-hand pictures on section %i use size %s for both the source and the displayed square", (id, size, px) => {
    const node = question(id, { choice_look: { look: "picture_right" },
      answer_media: { place: "right", size, tile_size: "large", bleed: true } });
    const drawn = draw(node);
    for (const html of [drawn.preview, drawn.visitor]) {
      expect(html).toContain('data-l2-look="picture_right"');
      expect(html).not.toContain('data-l2-tile="large"');
      expect(parseHtml(html).querySelector("img")!.getAttribute("width")).toBe(String(px));
    }
    for (const sheet of [drawn.css, drawn.canvasCss]) {
      expect(sheet).toContain('width:' + px + 'px!important;height:' + px + 'px!important');
      expect(sheet).toContain("padding-right:0!important");
    }
  });

it.each([85, 119])("A6 rising photos on section %i clip to circles above an overlapping pill even after side media", id => {
  const drawn = draw(question(id, { answer_style: { look: "round_pop" },
    answer_media: { place: "right", size: "xl", tile_size: "large" } }));
  expect(drawn.visitor).toContain('data-r6-answer-look="round_pop"');
  expect(drawn.preview).toMatch(/round_pop"\][^{]+>[^{}]*lg-card-img[^{]+\{[^}]*aspect-ratio:1;[^}]*border-radius:50%/);
  expect(drawn.preview).toMatch(/round_pop"\][^{]+>\.lg-card-title\{[^}]*border-radius:999px;[^}]*translateY\(-/);
});

it("A7 Walk 01 soft shadow includes the initially focused choice and accepts an exact radius", () => {
  const node = { ...question(84, { choice_look: { look: "list_circles", no_border: true, shadow: "soft", corner_radius: 16 } }),
    type: "ButtonAnswerGroup" as const };
  const drawn = draw(node);
  for (const sheet of [drawn.css, drawn.canvasCss]) {
    const rule = sheet.split("}").find(r => r.includes("box-shadow:0 2px 10px"));
    expect(rule).toBeTruthy();
    expect(rule).not.toContain(":not(:focus-visible)");
    expect(sheet).toContain("button[data-lg-choice]{border-radius:16px!important}");
  }
  expect(drawn.component.dyn?.choice_look).toMatchObject({ corner_radius: 16 });
  for (const corner_radius of [-1, 80, 1.5, "16"]) {
    expect(validateSectionContent({ components: [question(84, { choice_look: { shadow: "soft", corner_radius } })] }).ok).toBe(false);
  }
});

it("A8 Walk 04 Outline paints just one 2px picked edge without an inset ring", () => {
  const drawn = draw(question(85, { answer_style: { picked: "outline", picked_colour: "accent" } }));
  expect(drawn.visitor).toContain('data-r6-answer-picked="outline"');
  const rule = drawn.preview.split("}").find(r => r.includes('data-r6-answer-picked="outline"') && r.includes("box-shadow:"));
  expect(rule).toContain("border:2px solid var(--lg-r6-picked");
  expect(rule).toContain("box-shadow:none");
  expect(rule).not.toContain("inset");
  expect(rule).toContain(":not([data-r6-own-marker])");
});

it("A13 Walk 13 Small sizes only the single digit field, and Underline defaults to labels beside digits", () => {
  for (const start of ["a", "b"]) {
    const node = question(71, { units: { pair: "cm_ftin", start }, field_appearance: { look: "underline", underline_weight: 3 } });
    Reflect.deleteProperty(node.props.dyn, "number_look");
    node.design_overrides = { size: { width: "s" } };
    const saved = JSON.stringify(node);
    const drawn = draw(node);
    expect(drawn.component.dyn?.field_appearance).toMatchObject({ unit_position: "beside" });
    expect(drawn.preview).toMatch(/class="l2-number"[^>]+data-unit-position="beside"/);
    expect(drawn.preview).toContain('class="l2-unit-label">' + (start === "a" ? "cm" : "ft") + "</span>");
    for (const sheet of [drawn.css, drawn.canvasCss]) {
      expect(sheet).toContain('[data-l2-proxy=value]{flex-basis:84px;width:84px');
    }
    expect(drawn.preview).toContain("flex-basis:80px;width:80px");
    expect(JSON.stringify(node)).toBe(saved);
  }
});

it.each([undefined, "arrow"])("A14 Walk 16 filled Medium overrides the inline 384px width for look %s and keeps errors visible", look => {
  const node = question(78, { field_appearance: { ...(look && { look }), box_fill: "surface_wash", text_size: 28, text_weight: 700 },
    input_look: { text_box: "centre" } });
  node.design_overrides = { size: { width: "m", height: "large" }, corners: "rounded" };
  const drawn = draw(node);
  for (const sheet of [drawn.css, drawn.canvasCss]) {
    expect(sheet).toContain("width:200px!important");
    expect(sheet).toContain("margin-inline:auto");
  }
  expect(drawn.preview).toMatch(/data-lg-box-fill[^{}]+\{[^}]*border-radius:16px!important/);
  expect(drawn.preview).toMatch(/:not\([^{}]*aria-invalid[^{}]*\)\s*\{\s*border-color:transparent!important/);
  expect(draw(question(78)).canvasCss).not.toContain("width:200px!important");
});

it("Y2 A6 WF 03 left-aligned words stay vertically centred next to a right picture", () => {
  const part = question(130, { choice_look: { look: "picture_right" }, answer_media: { place: "right", size: "xl", bleed: true } });
  Object.assign(part.props, { choice_text: { align: "left", emphasis: "strong" } });
  part.design_overrides = { columns: 1, size: { height: "large" } };
  const view = draw(part);
  for (const html of [view.visitor, view.preview]) {
    expect(html).toContain('data-l2-look="picture_right"');
    expect(html).toContain("text-align:left");
    expect(html).toContain("Regular");
  }
  for (const css of [view.css, view.canvasCss]) {
    // choice_text supplies inline align-items:flex-start for a column card. This look uses a row.
    expect(css).toMatch(/\[data-l2-look="picture_right"\][^{}]*button\[data-lg-choice\]\{[^}]*align-items:center!important/);
  }
  const individual = question(130, { choice_look: { look: "picture_right" } });
  expect(draw(individual).canvasCss).toBe(choiceLookCss());
  individual.choices![0]!.style = { align: "right" };
  const right = draw(individual);
  expect(right.visitor).toContain("text-align:right");
  for (const css of [right.css, right.canvasCss]) expect(css).toContain("align-items:center!important");
});

it("Y2 A6 WF 01 a focused rising tile keeps all 170px for the photo and pill", () => {
  const part = question(119, { answer_style: { look: "round_pop" }, answer_media: { tile_size: "large" }, choice_look: { phone_cols: 2 } });
  Object.assign(part.props, { choice_text: { align: "center" } });
  const view = draw(part);
  for (const css of [view.css, view.canvasCss]) {
    const rule = css.split("}").find(r => r.includes('data-r6-answer-look="round_pop"') && r.includes("border-width:0!important"));
    expect(rule).toBeTruthy();
    expect(rule).not.toMatch(/:focus|outline:none/);
    expect(rule).toContain(":not(.lg-error)");
    expect(rule).toContain('aria-checked="false"');
  }
});

it.each([[undefined, 52], ["small", 48], ["medium", 56], ["large", 64]] as const)(
  "Y2 A13 Walk 13 Small width and %s box height size every underlined unit field", (height, px) => {
    const part = question(71, { field_appearance: { look: "underline", unit_position: "beside", unit_size: 20,
      underline_weight: 3, underline_colour: "own_0f1f3d", unit_colour: "own_7a90ab" }, input_look: { text_box: "centre" } });
    Reflect.deleteProperty(part.props.dyn, "number_look");
    part.design_overrides = { size: { width: "s", ...(height && { height }) } };
    const view = draw(part);
    expect(view.preview).toContain("--lg-line-weight:3px");
    for (const css of [view.css, view.canvasCss]) {
      const rule = css.split("}").find(r => r.includes(part.question_id) && r.includes(".l2-digits input.lg-input{"));
      expect(rule).toContain("height:" + px + "px");
      expect(rule).toContain("padding-block:0");
      expect(rule).toContain("line-height:1");
      expect(rule).toContain("box-sizing:border-box");
    }
    expect(draw(question(71)).canvasCss).not.toContain(".l2-digits input.lg-input{");
  });

it("Y2 A14 Walk 16 centres the year inside the 78px touch picker without changing the native picker", () => {
  const part = question(78, { field_appearance: { box_fill: "own_f0f4f8", text_size: 28, text_weight: 700 },
    input_look: { text_box: "centre" } });
  part.design_overrides = { size: { width: "m", height: "large" }, corners: "rounded" };
  const view = draw(part);
  expect(view.visitor).toContain("Year");
  expect(view.visitor).toContain("2008");
  for (const css of [view.css, view.canvasCss]) {
    expect(css).toMatch(/@media\s*\(pointer:coarse\)[^{]*\{[^}]*appearance:base-select[^}]*select[^{}]+data-lg-box-size[^{}]*\{[^}]*display:flex;align-items:center/);
    expect(css).toContain("min-height:calc(1em + 50px)");
  }
});
