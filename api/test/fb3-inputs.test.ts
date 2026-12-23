import { chromium } from "playwright";
import { existsSync, readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { LG_DYN_PACKS } from "../src/public/leadgen/dynamic/packs.generated";
import { validateSection } from "../src/public/leadgen/runtime/validation";
import { miniDocument, MiniNode } from "./helpers/mini-dom";
import { expect, it, vi } from "vitest";
import { renderComponent } from "../src/public/leadgen/components/presets";
import { validateSectionContent, type LeadgenComponentNode } from "../src/public/leadgen/components/content-schema";
import { projectSectionComponents, type LeadgenPublicConfig } from "../src/public/leadgen/config-dto";
import { computedStyle, parseDom, rulesFor } from "./helpers/leadgen-visible-paint";
import { funnelChromeCss } from "../src/public/leadgen/designs/default-funnel/styles";
import { answerCardCss } from "../src/public/leadgen/dynamic/l2/answer-cards";
import { boxedFieldCss } from "../src/public/leadgen/dynamic/r6-p03/appearance";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import { resolveTokens } from "../src/public/leadgen/designs/theme";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { answerMediaPreviewCss } from "../src/public/leadgen/dynamic/l2/media";
import { signalSvg } from "../src/public/leadgen/dynamic/l2/shared/signal";
import { fromStored, toStored, convertNumbersInText } from "../src/public/leadgen/dynamic/l2/shared/units-math";
import { dynamicPageCss } from "../src/public/leadgen/serve";
import { withPlainMediaUrls } from "../src/public/templates/responsive-img";

const hasBrowser = existsSync(chromium.executablePath());

vi.hoisted(() => vi.stubGlobal("__LG_DYN_LANES_OFF__", false));
ensureDynamicRegistered();
const sections: { id: number; content_json: string }[] = JSON.parse(readFileSync(
  new URL("./fixtures/prod-config-fixture/leadgen_sections.json", import.meta.url), "utf8"));
const design = getFunnelDesign();
function parts(id: number): LeadgenComponentNode[] {
  return JSON.parse(sections.find(section => section.id === id)!.content_json).components;
}
function question(id: number, dyn: Record<string, unknown>, index = 0) {
  const part = parts(id).filter(p => p.internal_field)[index]!;
  return { ...part, props: { ...part.props, dyn: { ...part.props?.dyn as object, ...dyn } } };
}
function draw(node: LeadgenComponentNode) {
  const components = projectSectionComponents([node], true);
  const config = { sections: [{ components }] } as LeadgenPublicConfig;
  return {
    component: components[0]!,
    visitor: renderComponent(node, design),
    canvas: withPlainMediaUrls(() => renderComponent(node, design)),
    sheets: [answerMediaPreviewCss([node]), dynamicPageCss(config, null, resolveTokens(design).roles)],
  };
}

it("P4.27-colour paints just the right-side icon on the real ButtonAnswerGroup", () => {
  const node = question(124, { choice_look: { look: "picture_right", subtitles: true }, answer_media: { place: "right", size: "m" } });
  node.design_overrides = { iconColor: "own_DC4B4B" };
  node.choices![0]!.icon = "signal-1";
  expect(validateSectionContent({ components: [node] }).errors).toEqual([]);
  const { sheets, canvas } = draw(node);
  expect(canvas).toContain('data-signal="1"');
  expect(canvas).toContain("just starting out");
  for (const css of sheets) expect(css).toContain('> [data-l2-media=icon]{color:#DC4B4B!important}');
});

it("P4.28 offers five-column levels alongside the original three-column signals", () => {
  const node = question(124, { choice_look: { look: "picture_right" }, answer_media: { place: "right", size: "m" } });
  const levels = [1, 3, 5];
  Object.assign(node.props.dyn.answer_media as object, { items: Object.fromEntries(node.choices!.map((choice, i) =>
    [choice.value, { kind: "icon", icon: "signal-5-" + levels[i] }])) });
  expect(validateSectionContent({ components: [node] }).errors).toEqual([]);
  const result = draw(node);
  for (const level of levels) {
    const svg = signalSvg("signal-5-" + level, 32);
    expect(svg?.match(/<rect /g)).toHaveLength(5);
    expect(svg?.match(/opacity="1"/g)).toHaveLength(level);
    expect(result.canvas).toContain(svg);
    expect(JSON.stringify(result.component.dyn)).toContain(JSON.stringify(svg));
  }
  for (const n of [1, 2, 3]) expect(signalSvg("signal-" + n, 24)?.match(/<rect /g)).toHaveLength(3);
  expect(signalSvg("signal-5-20", 24)).toBeUndefined();
});

it("P2.27 keeps the reward photo landscape inside the exact minimum, without changing O7", () => {
  const node = question(80, { choice_look: { look: "picture_right", min_height: 72, picture_width: 72, picture_height: 56 } });
  const { component, sheets } = draw(node);
  expect(component.dyn?.choice_look).toMatchObject(node.props.dyn.choice_look as object);
  for (const css of sheets) {
    expect(css).toContain("width:72px!important;height:56px!important");
    expect(css).toContain("min-height:72px!important");
    expect(css).toContain("padding-block:0!important");
  }
  expect(draw(question(80, {})).sheets[0]).not.toContain("width:72px!important;height:56px");
});

it.each([[97,44,"pills"],[124,84,"picture_right"],[123,80,"picture_right"],[91,80,"list_circles"]] as const)(
  "P4.24/P4.29 section %i supports a %i px minimum with room to wrap", (id, min_height, look) => {
    const node = question(id, { choice_look: { look, min_height } });
    node.design_overrides = { size: { height: "large" } };
    expect(validateSectionContent({ components: [node] }).errors).toEqual([]);
    for (const css of draw(node).sheets) {
      expect(css).toContain("min-height:" + min_height + "px!important");
      expect(css).toContain("height:auto!important");
    }
  });

it("P2.33 styles the one native Email address label and leaves focus and invalid borders available", () => {
  const field_appearance = { look: "label_above", box_fill: "own_FFFFFF", box_height: 56, box_radius: 14, border_width: 2,
    border_colour: "own_0F1F3D", border_opacity: 10, label_size: 13, label_weight: 600, label_colour: "own_0F1F3D" };
  const node = question(99, { field_appearance, label_for_input: true });
  node.design_overrides = { size: { height: "medium" } };
  expect(validateSectionContent({ components: [node] }).errors).toEqual([]);
  const { sheets, component, canvas } = draw(node);
  expect(component.dyn?.field_appearance).toMatchObject(field_appearance);
  expect(canvas.match(/<label\b/g)).toHaveLength(1);
  expect(canvas).toContain("Email address");
  const labelId = canvas.match(/<label class="lg-label" for="([^"]+)"/)?.[1];
  expect(labelId).toBeTruthy();
  expect(canvas).toContain('id="' + labelId + '"');
  for (const css of sheets) {
    for (const declaration of ["background-color:#FFFFFF","height:56px","border-radius:14px","border-width:2px",
      "color-mix(in srgb,#0F1F3D 10%,transparent)", "font-weight:600","font-size:13px","color:#0F1F3D"]) expect(css).toContain(declaration);
    expect(css).toContain(':not(:focus):not([aria-invalid="true"])');
  }
});

it("P2.60 styles all four individual account boxes and preserves the mask, minimum and match", () => {
  const nodes = [0,1,2,3].map(i => question(100, { field_appearance: { look: "box", box_fill: "own_F3F4F6", box_radius: 12 } }, i));
  expect(validateSectionContent({ components: nodes }).errors).toEqual([]);
  for (const [i, node] of nodes.entries()) {
    const { sheets, component } = draw(node);
    for (const css of sheets) {
      expect(css).toContain("background-color:#F3F4F6!important");
      expect(css).toContain("border-radius:12px!important");
    }
    if (i >= 2) expect(component.dyn?.hidden_typing).toMatchObject({ min_length: 8,
      ...(i === 3 && { must_match: "q_" + nodes[2]!.question_id }) });
  }
});

// The paint helper evaluates the frame's mobile and desktop rules. Expand
// the native input arm of :is() with the same specificity for its matcher.
it.each([390, 1280])("P2.27 P2.33 P2.60 resolve box and row sizes against the theme at %ipx", width => {
  const viewport = width <= 480 ? "mobile" : "desktop";
  const chrome = rulesFor(funnelChromeCss(design, ".frame"), viewport);
  const box = rulesFor(boxedFieldCss.replace(":is(input,textarea)", "input").replace(/\s+/g, " "), viewport);
  const overrides = (node: LeadgenComponentNode) => rulesFor(answerCardCss([node]).replaceAll("}", "}\n"), viewport);
  for (const index of [0, 1, 2, 3]) {
    const node = question(100, { field_appearance: { look: "box", box_fill: "own_F3F4F6", box_radius: 12 } }, index);
    const { canvas, visitor } = draw(node);
    for (const html of [canvas, visitor]) {
      const els = parseDom('<main class="frame">' + html + '</main>');
      const input = els.find(el => el.attrs.has("data-lg-input"))!;
      input.attrs.set("data-p03-look", "box"); // r6-p03 decorateComponent
      expect(computedStyle(box, input, els).get("border-radius")?.value).toContain("var(");
      const paint = computedStyle([...chrome, ...box, ...overrides(node)], input, els);
      expect(paint.get("border-radius")?.value).toBe("12px");
      expect(paint.get("background-color")?.value).toBe("#F3F4F6");
    }
  }
  const email = question(99, { field_appearance: { look: "label_above", box_height: 56, box_radius: 14 } });
  email.design_overrides = { size: { height: "medium" } };
  const reward = question(80, { choice_look: { look: "picture_right", min_height: 72, picture_width: 72, picture_height: 56 } });
  for (const mode of ["canvas", "visitor"] as const) {
    const els = parseDom('<main class="frame">' + draw(email)[mode] + draw(reward)[mode] + '</main>');
    const input = els.find(el => el.attrs.has("data-lg-input"))!;
    const options = els.filter(el => el.attrs.has("data-lg-choice"));
    expect(options.length).toBeGreaterThan(0);
    const rules = [...chrome, ...overrides(email), ...overrides(reward)];
    expect(computedStyle(rules, input, els).get("height")?.value).toBe("56px");
    for (const option of options) expect(computedStyle(rules, option, els).get("min-height")?.value).toBe("72px");
  }
});

it("P1.47 shortens just the second switch label, retaining both feet and inches", () => {
  const units = { pair: "cm_ftin", start: "b", switch_label_b: "ft" };
  const node = question(71, { units, field_appearance: { switch_fill: "own_F0F4F8", switch_size: 13, switch_weight: 700 } });
  node.layout = { align: "center" };
  expect(validateSectionContent({ components: [node] }).errors).toEqual([]);
  const { component, canvas, sheets } = draw(node);
  expect(component.dyn?.units).toMatchObject({ ...units, base: "cm", alt: "in" });
  expect(canvas).toContain('aria-pressed="true">ft</button>');
  expect(canvas).toContain('data-l2-proxy="ft"');
  expect(canvas).toContain('data-l2-proxy="in"');
  for (const css of sheets) for (const s of ["background:#F0F4F8", "font-size:13px", "font-weight:700"]) expect(css).toContain(s);
});

it("P4.39 reverses display order only and round trips total inches to the stored cm grid", () => {
  const units = { pair: "cm_ftin", start: "a", height_input: "inches", switch_order: "ba" } as const;
  const node = question(127, { units, field_appearance: { unit_position: "beside", switch_fill: "own_EEE9DC", switch_active: "own_DC4B4B" } });
  expect(validateSectionContent({ components: [node] }).errors).toEqual([]);
  const { component, canvas, sheets } = draw(node);
  expect(component.dyn?.units).toMatchObject({ ...units, base: "cm", alt: "in" });
  expect(canvas).toMatch(/aria-pressed="false">in<\/button>.*aria-pressed="true">cm<\/button>/);
  for (const css of sheets) for (const s of ["background:#EEE9DC","background:#DC4B4B"]) expect(css).toContain(s);
  expect(toStored(units, "b", [70])).toBe(178);
  expect(fromStored(units, "b", 178)).toEqual([70]);
  expect(convertNumbersInText("Maximum 250 cm", units, "b")).toBe("Maximum 98 in");
  expect(draw(question(127, { units: { ...units, start: "b" }, field_appearance: { unit_position: "beside" } })).canvas).not.toContain('data-l2-proxy="ft"');
});

it("P4.15 colours only the unanswered Continue and keeps the enabled colour", () => {
  const button = parts(127).find(n => n.type === "ContinueButton")!;
  const edited = { ...button, props: { ...button.props, dyn: { ...button.props?.dyn as object, button_look: { disabled_fill: "own_F9B3B0" } } } };
  expect(validateSectionContent({ components: [edited] }).errors).toEqual([]);
  const { sheets, component } = draw(edited);
  expect(draw(edited).visitor).toContain('data-component-type="ContinueButton"');
  expect(component.dyn?.button_look).toMatchObject({ disabled_fill: "own_F9B3B0" });
  for (const css of sheets) {
    expect(css).toContain('[aria-disabled="true"]');
    expect(css).toContain("opacity:1!important;background:#F9B3B0!important");
  }
  expect(draw(button).sheets[0]).not.toContain("#F9B3B0");
});

it("WF 35 draws the optional value above the number field only when enabled", () => {
  const units = { pair: "cm_ftin", start: "a", height_input: "inches", switch_order: "ba" };
  const node = question(127, { units, live_value: true, field_appearance: { unit_position: "beside", unit_colour: "own_9396a6", live_value_colour: "own_9396A6" } });
  expect(validateSectionContent({ components: [node] }).errors).toEqual([]);
  const { component, canvas, sheets } = draw(node);
  expect(component.dyn?.live_value).toBe(true);
  expect(miniDocument(canvas).querySelector("[data-l2-live-value]")?.textContent).toBe("0 cm");
  expect(canvas.indexOf("data-l2-live-value")).toBeLessThan(canvas.indexOf("data-l2-proxy"));
  for (const css of sheets) {
    expect(css).toContain("[data-l2-live-value]");
    expect(css).toContain("#9396A6");
  }
  const unchanged = draw(question(127, { units }));
  expect(unchanged.component.dyn).not.toHaveProperty("live_value");
  for (const text of [unchanged.canvas, unchanged.visitor, ...unchanged.sheets]) expect(text).not.toContain("data-l2-live-value");
  for (const invalid of [question(127, { live_value: "true" }), question(99, { live_value: true })]) {
    expect(validateSectionContent({ components: [invalid] }).errors.length).toBeGreaterThan(0);
    expect(draw(invalid).component.dyn?.live_value).toBeUndefined();
  }
});

function liveValueStyles() {
  const tokens = resolveTokens(design, { palette: { text_muted: "#435668" }, typography: { display_size: "xl" } });
  const first = question(127, { live_value: true, units: { pair: "cm_ftin", start: "a" } });
  const second = { ...question(127, { live_value: true, units: undefined, field_appearance: {
    live_value_colour: "own_17624B", live_value_size: 37, live_value_above: 0, live_value_below: 17,
  } }), question_id: "other_number" };
  const nodes = [first, second];
  const config = { sections: [{ components: projectSectionComponents(nodes, true) }] } as LeadgenPublicConfig;
  const visitor = dynamicPageCss(config, null, tokens.roles, [], "", undefined, tokens.design);
  const preview = answerMediaPreviewCss(nodes, false, tokens.design);
  return { tokens, first, visitor, preview };
}

it("inherits the muted role and display scale and validates live values", () => {
  const { tokens, visitor, preview } = liveValueStyles();
  expect(tokens.design.rangeQuestion.valueFontSize).not.toBe(design.rangeQuestion.valueFontSize);
  for (const sheet of [visitor, preview]) {
    expect(sheet).toContain("font-size:" + tokens.design.rangeQuestion.valueFontSize);
    expect(sheet).toContain("var(--lg-dyn-role-text_muted,var(--lg-role-text_muted,#435668))");
  }
  for (const field_appearance of [{ live_value_colour: "red" }, { live_value_size: 161 },
    { live_value_below: -1 }, { live_value_above: 1.5 }]) {
    expect(validateSectionContent({ components: [question(127, { live_value: true, field_appearance })] }).errors.length).toBeGreaterThan(0);
  }
});

it.skipIf(!hasBrowser)("scopes computed live values to just the edited field", async () => {
  const { first, visitor, preview } = liveValueStyles();
  const browser = await chromium.launch({ args: process.env.GITHUB_ACTIONS === "true" ? [] : ["--single-process"] });
  try {
    const page = await browser.newPage({ javaScriptEnabled: false });
    await page.route("**/*", route => route.abort());
    for (const sheet of [visitor, preview]) {
      const css = ":root{--lg-space-md:19px;--lg-space-sm:7px}" + sheet;
      const native = '<input data-component-type="NumberInputQuestion" data-question-id="other_number">';
      const display = '<span data-l2-live-value>2</span>';
      await page.setContent("<style>" + css + "</style>" + draw(first).canvas +
        display + native + display + '<span class="lg-field-box">' + native + "</span>");
      const styles = await page.locator("[data-l2-live-value]").evaluateAll(elements => elements.map(el => {
        const s = (globalThis as any).getComputedStyle(el);
        return [s.color, s.fontSize, s.marginTop, s.marginBottom];
      }));
      expect(styles[0]).toMatchObject(["rgb(67, 86, 104)", expect.any(String), "19px", "7px"]);
      expect(styles.slice(1)).toEqual(Array(2).fill(["rgb(23, 98, 75)", "37px", "0px", "17px"]));
    }
  } finally { await browser.close(); }
});

it("P4.39 switches the built visitor control twice, preserving cm and enforcing both bounds", () => {
  const units = { pair: "cm_ftin", start: "a", height_input: "inches", switch_order: "ba" };
  const node = question(127, { units });
  const { component, visitor } = draw(node);
  const document = miniDocument('<html><head></head><body><main>' + visitor + '</main></body></html>');
  const section = document.querySelector("main")!;
  const input = section.querySelector("[data-lg-input]")!;
  const field = input.getAttribute("data-lg-field")!;
  const saved = { [field]: "171" };
  const appendable = (el: MiniNode) => Object.assign(el, {
    append(...children: (string | MiniNode)[]) {
      children.forEach(child => el.appendChild(typeof child === "string" ? document.createTextNode(child) : child));
    },
  });
  appendable(document.head!);
  document.createElement = tag => {
    const element = appendable(new MiniNode(tag));
    Object.defineProperty(element, "id", { set(value) { element.setAttribute("id", value); } });
    return element;
  };
  Object.assign(input, {
    after(box: MiniNode) { section.appendChild(box); },
    dispatchEvent() { saved[field] = input.value; },
  });
  type Pack = {
    boot(api: object): void;
    decorateComponent(comp: object, input: MiniNode): void;
    screenEnter(index: number, screen: object, section: MiniNode): void;
  };
  const register = vi.fn<(_lane: string, hooks: Pack) => void>();
  const window = Object.assign(new EventTarget(), { __LG_DYN__: { register, actions: {}, vars() {} } });
  runInNewContext(LG_DYN_PACKS["l2-units"]!.js, {
    window, document, Event, CustomEvent, navigator: { language: "en" }, getComputedStyle: () => ({ getPropertyValue: () => "" }),
  });
  const pack = register.mock.calls[0]![1];
  const screen = { components: [component] };
  pack.boot({ config: { sections: [screen] }, answers: () => saved });
  pack.decorateComponent(component, input);
  pack.screenEnter(0, screen, section);
  const live = section.querySelectorAll(".l2-number").at(-1)!;
  const [inch, cm] = live.querySelectorAll("[data-l2-unit]");
  const proxy = () => live.querySelector("[data-l2-proxy]")!;
  const errors = () => validateSection(screen.components, saved, [
    { question_id: component.question_id, visible: true, required_now: true },
  ]);
  expect(inch!.textContent).toBe("in");
  expect(cm!.getAttribute("aria-pressed")).toBe("true");
  inch!.click();
  expect(proxy().value).toBe("67");
  expect(live.querySelectorAll("[data-l2-proxy]")).toHaveLength(1);
  cm!.click();
  expect(proxy().value).toBe("171");
  inch!.click();
  for (const bad of ["", "10", "102"]) {
    proxy().value = bad;
    proxy().fire("input");
    expect(errors(), bad).toHaveLength(1);
  }
  proxy().value = "70";
  proxy().fire("input");
  expect(saved[field]).toBe("178");
  expect(errors()).toEqual([]);
  cm!.click();
  expect(proxy().value).toBe("178");
  expect(errors()).toEqual([]);
});

it("refuses invalid dimensions, switches, and colours before projecting them into a page", () => {
  for (const node of [
    question(99, { field_appearance: { border_opacity: 101 } }),
    question(99, { field_appearance: { box_fill: "#fff;display:none" } }),
    question(99, { field_appearance: { label_weight: 401 } }),
    question(80, { choice_look: { picture_width: -1, picture_height: 500 } }),
    question(124, { choice_look: { min_height: 33.2 } }),
    question(127, { units: { pair: "cm_ftin", start: "a", switch_order: "bad" } }),
    question(127, { units: { pair: "cm_ftin", start: "a", switch_label_b: "x".repeat(25) } }),
  ]) {
    expect(validateSectionContent({ components: [node] }).errors.length).toBeGreaterThan(0);
    const { component, sheets } = draw(node);
    expect(JSON.stringify(component.dyn ?? {})).not.toContain("display:none");
    for (const css of sheets) expect(css).not.toContain("#fff;display:none");
  }
});
