import { expect, it } from "vitest";
import { renderComponent } from "../src/public/leadgen/components/presets";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import { declareElements, lookCss, partLookSheet, roleById } from "../src/public/leadgen/look";
import { parseHtml } from "./helpers/mini-dom";

const design = getFunnelDesign();
const bp = design.breakpoints;

it("targets only the saved card panel, leaving sibling content free to grow", () => {
  const card = { type: "CardPanel", question_id: "summary", children: [
    { type: "TextBlock", props: { role: "body", text: "Order total" } },
  ] };
  const compact = { ...card, look: { info_card: { "box.fill.colour": "#E3FAEF", "size.height": "96px" } } };
  const other = { ...card, question_id: "details" };
  const panel = parseHtml(renderComponent(compact, design)).querySelector(".lg-card-panel")!;
  const tag = panel.getAttribute("data-lg-look");
  expect(declareElements("part-card").filter(el => el.role === "info_card")).toEqual([
    { role: "info_card", selector: ".lg-card-panel" },
  ]);
  expect(partLookSheet("", [compact, other], bp)).toContain(
    `.lg-card-panel[data-lg-look="${tag}"],[data-lg-look="${tag}"] .lg-card-panel{background-color:#E3FAEF!important;height:96px!important}`);
  expect(renderComponent(other, design)).not.toContain("data-lg-look");
});

it("keeps the TextBlock heading on headline and the paragraph on body text", () => {
  const heading = { type: "TextBlock", props: { role: "heading", text: "Choose a time" },
    look: { headline: { "text.size": 25, "text.weight": 600 } } };
  const el = parseHtml(renderComponent(heading, design)).querySelector("h2.lg-text-heading")!;
  const elements = declareElements("part-text");
  expect(elements.filter(e => e.selector === "h2.lg-text-heading").map(e => e.role)).toEqual(["headline"]);
  expect(elements).toContainEqual({ role: "body_text", selector: "p.lg-text-body:not(.lg-text-list)" });
  const sheet = partLookSheet("", heading, bp);
  expect(sheet).toContain(`h2.lg-text-heading[data-lg-look="${el.getAttribute("data-lg-look")}"]`);
  expect(sheet).toContain("h2.lg-text-heading{font-size:25px!important;font-weight:600!important}");
  expect(sheet).not.toContain(".lg-text-body");
});

it("puts a picture's placement cap on the slot", () => {
  const picture = { type: "ImageBlock", props: { logoMediaId: "sunrise.png" }, look: { slot: { "size.max_width": "s" } } };
  const slot = parseHtml(renderComponent(picture, design)).querySelector(".lg-el")!;
  expect(slot.querySelector(".lg-image-block")).toBeTruthy();
  expect(declareElements("part-picture")).toContainEqual({ role: "slot", selector: ".lg-el" });
  expect(partLookSheet("", picture, bp)).toContain(`.lg-el[data-lg-look="${slot.getAttribute("data-lg-look")}"]`);
  expect(partLookSheet("", picture, bp)).toContain("max-width:300px!important");
});

it("writes the loop variable on the Continue itself", () => {
  const button = { type: "ContinueButton", look: { button: { "motion.loop.effect": "pulse" } } };
  const host = parseHtml(renderComponent(button, design)).querySelector("[data-lg-continue]")!;
  const sheet = partLookSheet("", button, bp);
  expect(sheet).toContain(`.lg-btn.lg-continue[data-lg-look="${host.getAttribute("data-lg-look")}"]`);
  expect(sheet).toContain("--lg-look-motion-loop-effect:pulse!important");
});

it.each([
  { part: "part-slider", selector: ".lg-range", node: { type: "NumberRangeQuestion", props: { step: 1 } } },
  { part: "part-story", selector: '[data-lg-dyn="Story"]', node: { type: "Story", props: { slides: [{ text: "One" }] } } },
])("targets the old $part height root only for explicit slot height", ({ part, selector, node }) => {
  const height = { custom_px: 148 };
  const old = { ...node, design_overrides: { size: { height } } };
  const root = parseHtml(renderComponent(old, design)).querySelector(selector)!;
  expect(root.getAttribute("style")).toContain("min-height:148px;box-sizing:border-box");
  expect(roleById("slot")!.elements).toContainEqual({ part, selector, only: ["size.height"] });
  expect(renderComponent({ ...old, look: { slot: {} } }, design)).toBe(renderComponent(old, design));

  const saved = { ...node, look: { slot: { "size.height": "148px" } } };
  const tag = parseHtml(renderComponent(saved, design)).querySelector(".lg-el")!.getAttribute("data-lg-look");
  const sheet = partLookSheet("", saved, bp);
  expect(sheet).toContain(`${selector}[data-lg-look="${tag}"]`);
  expect(sheet).toContain(`[data-lg-look="${tag}"] ${selector}{height:148px!important}`);
  expect(sheet).not.toMatch(/lg-range-track|data-lg-story-slide/);
});

it("includes a picture's auto-logo without targeting the frame logo in a part look", () => {
  const node = { type: "ImageBlock", props: { source: "auto_logo", logoUrl: "/media/logo.png" } };
  const saved = { ...node, look: { picture: { "size.height": "96px" } } };
  const doc = parseHtml(renderComponent(saved, design));
  const tag = doc.querySelector(".lg-image-block-logo")!.getAttribute("data-lg-look");
  expect(doc.querySelector(".lg-image-block-logo img.lg-logo-img")).toBeTruthy();
  const sheet = partLookSheet("", saved, bp);
  expect(sheet).toContain(`.lg-image-block-logo[data-lg-look="${tag}"] img.lg-logo-img`);
  expect(sheet).not.toContain(".lg-frame-header");
  expect(renderComponent({ ...node, look: { picture: {} } }, design)).toBe(renderComponent(node, design));
});

it("uses only the outer picture for gaps on either side while still sizing its media", () => {
  const before = lookCss("", { picture: { "place.above_after.headline": 17 } }, bp);
  const after = lookCss("", { headline: { "place.above_after.picture": 21 } }, bp);
  expect(before).toContain("margin-top:17px!important");
  expect(after).toContain("margin-top:21px!important");
  for (const gap of [before, after]) {
    expect(gap).toContain(".lg-image-block");
    expect(gap).not.toMatch(/lg-image-block-img|lg-image-block-logo|data-lg-compare/);
  }
  const height = lookCss("", { picture: { "size.height": "96px" } }, bp);
  expect(height).toContain(".lg-image-block-img{height:96px!important}");
  expect(height).toContain("[data-lg-compare]{height:96px!important}");
});
