import { expect, it } from "vitest";
import { renderComponent } from "../src/public/leadgen/components/presets";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import { declareElements, lookCss, partLookSheet, roleById, themeLookSheet } from "../src/public/leadgen/look";
import { parseHtml } from "./helpers/mini-dom";

const design = getFunnelDesign();
const bp = design.breakpoints;

it("uses the progress fill inside a timed Continue without tagging an unstyled button", () => {
  const button = { type: "ContinueButton", question_id: "next", props: { label: "Next" } };
  const empty = { ...button, look: { progress_fill: {} } };
  expect(renderComponent(empty, design)).toBe(renderComponent(button, design));
  expect(partLookSheet("", empty, bp)).toBe("");
  expect(declareElements("part-button")).toContainEqual({
    role: "progress_fill", selector: "[data-l4-fill]", within: "button",
  });

  const saved = { progress_fill: { "box.fill.colour": "#13579B" } };
  const theme = themeLookSheet("", { saved }, bp);
  expect(theme).toContain(":where(.lg-btn.lg-continue) [data-l4-fill]{background-color:#13579B!important}");
  expect(theme).toContain(" [data-lg-progress-fill]{background-color:#13579B!important}");
  const local = { ...button, look: { progress_fill: {
    "box.fill.type": "gradient", "box.fill.colour": "#223344", "box.fill.colour2": "#667788",
  } } };
  const tag = parseHtml(renderComponent(local, design)).querySelector("[data-lg-continue]")!.getAttribute("data-lg-look");
  const sheet = partLookSheet("", local, bp);
  expect(sheet).toContain(`:where(.lg-btn.lg-continue)[data-lg-look="${tag}"] [data-l4-fill]`);
  expect(sheet).toContain("background-image:linear-gradient(180deg, #223344, #667788)!important");
  expect(sheet).not.toContain("[data-lg-progress-fill]");
});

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

it("styles an open select on either dropdown without styling the search field", () => {
  const saved = { input: { "state.open.fill": "#123456" } };
  const state = declareElements("part-dropdown").find(el => el.role === "input")!.states?.open;
  expect(state).toBe(".lg-input.lg-dropdown:open");
  for (const type of ["DropdownQuestion", "SearchableDropdownQuestion"]) {
    const node = { type, question_id: "period", props: { choices: [{ value: "day", label: "Day" }] } };
    const doc = parseHtml(renderComponent(node, design));
    expect(doc.querySelectorAll(".lg-input.lg-dropdown").map(el => el.tagName)).toEqual(["SELECT"]);
    expect(renderComponent({ ...node, look: { input: {} } }, design)).toBe(renderComponent(node, design));
  }
  expect(themeLookSheet("", { saved }, bp)).toContain(`${state}{background-color:#123456!important}`);
});

it("limits a group's open state to the body next to its own expanded toggle", () => {
  const open = '[data-lg-fold-toggle][aria-expanded="true"] + [data-lg-fold-body]';
  const fold = declareElements("part-foldout").find(el => el.role === "group_box");
  expect(fold?.states?.open).toBe(open);
  expect(declareElements("part-group").find(el => el.role === "group_box")?.states?.open).toBeUndefined();
  const node = { type: "Stack", props: { dyn: { show_as: { mode: "collapsible" } } } };
  const saved = { ...node, look: { group_box: { "state.open.fill": "#321123" } } };
  const tag = parseHtml(renderComponent(saved, design)).querySelector(".lg-stack")!.getAttribute("data-lg-look");
  const sheet = partLookSheet("", saved, bp);
  expect(sheet).toContain(`[data-lg-look="${tag}"] ${open}{background-color:#321123!important}`);
  expect(sheet).not.toMatch(/lg-stack|lg-qgrid|lg-range/);
  expect(renderComponent({ ...node, look: { group_box: {} } }, design)).toBe(renderComponent(node, design));
});

it("uses active pinning on parts and the sticky class on the progress frame", () => {
  const saved = { pinned_bar: { "state.stuck.fill": "#123456" } };
  const sheet = themeLookSheet("", { saved }, bp);
  expect(sheet).toContain(".lg-continue[data-lg-stick][data-lg-stick-active]");
  expect(sheet).toContain(".lg-stack[data-lg-stick][data-lg-stick-active]");
  expect(sheet).toContain(".lg-frame-progress.lg-frame-progress--sticky{background-color:#123456!important}");
  expect(partLookSheet("", { look: saved }, bp)).not.toContain(".lg-frame-progress");
  expect(themeLookSheet("", { saved: { pinned_bar: {} } }, bp)).toBe("");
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

it("preserves photo layouts and lets ordinary answers take the saved row direction", () => {
  const answers = roleById("answer_card")!.elements;
  const pictures = answers.filter(el => el.ownLayout);
  expect(pictures.length).toBeGreaterThan(0);
  const layout = lookCss("", { answer_card: { "place.layout": "row" } }, bp);
  const fill = lookCss("", { answer_card: { "box.fill.colour": "#123456" } }, bp);
  for (const el of pictures) {
    expect(el.selector).toContain("[data-l2-look=picture_right]");
    expect(el.selector).toContain("[data-l2-tile]");
    expect(layout).not.toContain(el.selector + "{");
    expect(layout).not.toContain(el.selector + ":not([hidden]){");
    expect(fill).toContain(el.selector + "{background-color:#123456!important}");
  }
  for (const el of answers.filter(el => !el.ownLayout)) {
    expect(layout).toContain(el.selector + "{flex-direction:row!important}");
  }
  expect(themeLookSheet("", { saved: { answer_card: {}, picture: {} } }, bp)).toBe("");
});
