import { afterEach, expect, it, vi } from "vitest";
import { groups } from "../src/public/leadgen/dynamic/l2/answer-sets";
import { phoneCountryCss } from "../src/public/leadgen/dynamic/l1/phone-country-css";
import { switchCss } from "../src/public/leadgen/dynamic/r6-p03/appearance";
import { answerStyleGroup } from "../src/public/leadgen/dynamic/r6-p01/answer-style";
import { stylePaymentButton } from "../src/public/leadgen/dynamic/l10/client/ui";
import { pickBrowserTemplate, serverFormatContext } from "../src/public/leadgen/dynamic/l11/client/picks";
import { visitorUnitValue } from "../src/public/leadgen/dynamic/l11/shared/picks";
import { cardLookCss } from "../src/public/leadgen/dynamic/l5/card-look";
import { installPlanLookStyle } from "../src/public/leadgen/dynamic/l9/client/style";
import { miniDocument } from "./helpers/mini-dom";

afterEach(() => vi.unstubAllGlobals());

it.each(["visitor_country", "price_country"])("only assigns real countries to %s", name => {
  const read = (value: string) => groups[0]!.project({ true: [{ var: "ready:" + name, value }] }, { type: "TwoButtonYesNo" });
  expect(read(" fr ")).toMatchObject({ true: [{ value: "FR" }] });
  for (const value of ["ZZ", "AA", "UK", "QQ"]) expect(read(value)).toBeUndefined();
});

it("keeps both edges of the phone join square against important corner looks", () => {
  for (const side of ["start", "end"]) for (const edge of ["start", "end"]) {
    expect(phoneCountryCss).toContain("border-" + side + "-" + edge + "-radius:0!important");
  }
});

it("applies switch typography directly to text link buttons", () => {
  expect(switchCss(".field", { switch_size: 16, switch_weight: 600 }))
    .toMatch(/\[data-l2-units\] \[data-l2-unit\]\{[^}]*font-weight:600!important/);
});

it("keeps a styled grid adjacent to its predecessor in previews", () => {
  const html = '<div class="lg-card-grid" data-component-type="ImageCardAnswerGrid"><button></button></div>';
  const result = answerStyleGroup.previewMarkup!({ subtitles: false }, { type: "ImageCardAnswerGrid" }, html);
  expect(result.startsWith('<div class="lg-card-grid"')).toBe(true);
  expect(result).toContain("<style data-r6-answer-style>");
});

it("lets Pay use the Continue chrome without the navigation hook", () => {
  const pay = miniDocument('<button class="lg-dyn-pay-submit"></button>').querySelector("button")!;
  stylePaymentButton(pay as never);
  expect(pay.classList.contains("lg-continue")).toBe(true);
  expect(pay.classList.contains("lg-btn")).toBe(true);
  expect(pay.hasAttribute("data-lg-continue")).toBe(false);
  expect(pay.style.cssText || "").not.toMatch(/padding:|font:|border:/);
});

it("projects the exact unit edit to both in-page and server events", () => {
  vi.stubGlobal("document", { documentElement: { lang: "en" } });
  const question = { type: "NumberInputQuestion", question_id: "q", internal_field: "mass",
    props: {}, dyn: { units: { base: "kg", alt: "lb", factor: 2.205 } } };
  const values: Record<string, unknown> = { "answer:mass": 91, "ready:unit_mass": "alt", "ready:exact_mass": 200 / 2.205 };
  const read = (id: string) => values[id];
  expect(pickBrowserTemplate({ template: "{{v:w}}", spans: { w: { var: "answer:mass", format: "unit_value" } } },
    read, () => question)).toBe(200);
  expect(visitorUnitValue(91, serverFormatContext(91, read, question).unit)).toBe(200);
});

it("lets narrow pills and ribbons wrap only between words", () => {
  const doc = miniDocument("<html><head></head></html>");
  vi.stubGlobal("document", Object.assign(doc, { head: doc.querySelector("head") }));
  installPlanLookStyle();
  const ribbon = doc.getElementById("lg-plan-look-style")!.textContent.match(/\[data-l9-popular\]\{display:block;top:0;[^}]+/)![0];
  for (const css of [cardLookCss({ label: "pill" }), ribbon]) {
    expect(css).toContain("overflow-wrap:normal");
    expect(css).not.toContain("overflow-wrap:anywhere");
  }
});

import { createPayUI } from "../src/public/leadgen/dynamic/l10/client/ui";
import { formatRef } from "../src/public/leadgen/dynamic/l1/client/fill";
import { runInNewContext } from "node:vm";
import { questionCanvasScript } from "../src/public/leadgen/dynamic/r6-p03/canvas";

it("Pay $24.99 and Try again use the theme's button label", () => {
  const doc = miniDocument("<main></main>");
  vi.stubGlobal("document", doc);
  const ui = createPayUI(doc.querySelector("main")! as never, key => key === "pay" ? "Pay $24.99" : "Try again");
  expect(ui.pay.querySelector(".lg-btn-label")?.textContent).toBe("Pay $24.99");
  expect(doc.querySelector(".lg-dyn-pay-retry .lg-btn-label")?.textContent).toBe("Try again");
});

it("echoes 200 lbs on the page when the answer stores 91 kg", () => {
  const values: Record<string, unknown> = { "answer:mass": 91, "ready:unit_mass": "alt", "ready:exact_mass": 200 / 2.205 };
  const component = { type: "NumberInputQuestion", internal_field: "mass", question_id: "q", props: {},
    dyn: { units: { base: "kg", alt: "lbs", factor: 2.205, pair: "kg_lbs" } } };
  const config = { sections: [{ components: [component] }] };
  for (const format of ["unit_visitor", "kg_lbs"]) {
    expect(formatRef("answer:mass", format, id => values[id], config as never)).toBe("200 lbs");
  }
  expect(formatRef("answer:mass", "whole", id => values[id], config as never)).toBe("91");
});

it("the canvas kg and lbs buttons match the same 19px and 600 switch rule as the page", () => {
  const doc = miniDocument('<div id="lg-studio-canvas-render"><span class="lg-field-boxed"><input data-lg-input data-component-type="NumberInputQuestion" data-question-id="mass"></span></div>');
  const input = doc.querySelector("input")!, box = input.parentNode!;
  Object.assign(input, { ownerDocument: doc, matches: () => true });
  Object.assign(box, { insertBefore(node: typeof input, before: typeof input) {
    node.parentNode = box;
    box.childNodes.splice(before ? box.childNodes.indexOf(before) : box.childNodes.length, 0, node);
  } });
  const outer = miniDocument('<iframe id="lg-studio-canvas-frame"></iframe>');
  Object.assign(outer.querySelector("iframe")!, { contentDocument: doc });
  const appearance = { switch_size: 19, switch_weight: 600 };
  const components = [{ type: "NumberInputQuestion", question_id: "mass", props: { dyn: {
    units: { pair: "kg_lbs", switch_look: "text_links" }, field_appearance: appearance,
  } } }];
  runInNewContext(questionCanvasScript, { document: outer, window: {
    __LG_INSPECTOR__: { on() {}, studio: { draftSection: () => ({ content: { components } }) } },
    MutationObserver: class { observe() {} }, requestAnimationFrame(fn: () => void) { fn(); },
  } });
  expect(switchCss("input", appearance)).toMatch(/input \+ .l2-number \[data-l2-units\] \[data-l2-unit\]\{font-size:19px!important;?font-weight:600!important/);
  expect(box.childNodes[1]?.className).toBe("l2-number");
  expect(box.querySelectorAll("[data-l2-units] [data-l2-unit]").map(n => n.textContent)).toEqual(["kg", "lbs"]);
});

it("an overlong pill word gets an ellipsis in a text formatting block", () => {
  const pill = cardLookCss({ label: "pill" });
  expect(pill).toMatch(/\.lg-card-title\{[^}]*display:block;[^}]*overflow:hidden;[^}]*text-overflow:ellipsis/);
});
