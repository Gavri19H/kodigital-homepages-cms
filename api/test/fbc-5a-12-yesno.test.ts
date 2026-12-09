import { fileURLToPath } from "node:url";
import { runInNewContext } from "node:vm";
import { afterAll, beforeAll, expect, it } from "vitest";
import { buildDynamicPacks } from "../scripts/build-leadgen-runtime";
import { validateSectionContent, type LeadgenComponentNode } from "../src/public/leadgen/components/content-schema";
import { leadgenIconSvg } from "../src/public/leadgen/components/icons.generated";
import { renderComponent, renderTwoButtonYesNo } from "../src/public/leadgen/components/presets";
import { projectSectionComponents, type LeadgenPublicConfig, type PublicSectionComponent } from "../src/public/leadgen/config-dto";
import { defaultFunnelDesign } from "../src/public/leadgen/designs/default-funnel/tokens";
import * as l2 from "../src/public/leadgen/dynamic/l2";
import { answerMediaPreviewCss } from "../src/public/leadgen/dynamic/l2/media";
import { mediaCss } from "../src/public/leadgen/dynamic/l2/shared/media-markup";
import { __resetDynamicRegistryForTests, dynOptionGroups, packsFor, registerDynamicLanes, usesDynamic } from "../src/public/leadgen/dynamic/registry";
import { mediaUrl } from "../src/public/view-models/media-url";
import { visiblePage } from "./helpers/leadgen-visible-paint";
import { parseHtml, type MiniNode } from "./helpers/mini-dom";

let packs: Awaited<ReturnType<typeof buildDynamicPacks>>;
beforeAll(async () => {
  registerDynamicLanes([l2]);
  packs = await buildDynamicPacks(fileURLToPath(new URL("../src/public/leadgen/dynamic", import.meta.url)));
});
afterAll(__resetDynamicRegistryForTests);

const option = (key: string) => dynOptionGroups().find(group => group.key === key)!;
const items = { true: { kind: "emoji", emoji: "✅" }, false: { kind: "emoji", emoji: "❌" } };
function yesNo(dyn?: Record<string, unknown>, labels = {}): LeadgenComponentNode {
  return {
    type: "TwoButtonYesNo", question_id: "q_watch", question_key: "has_watch", internal_field: "watch",
    answer_type: "boolean", props: { label: "Do you own a watch?", ...labels, ...(dyn && { dyn }) },
  };
}
const choice: LeadgenComponentNode = {
  type: "ButtonAnswerGroup", question_id: "q_walk", internal_field: "walk", answer_type: "enum",
  choices: [{ value: "daily", label: "Every day", analytics_id: "daily_walk" }],
};
const errors = (node: LeadgenComponentNode) => validateSectionContent({ components: [node] }).errors;
const configFor = (node: LeadgenComponentNode) =>
  ({ sections: [{ components: projectSectionComponents([node]) }] }) as LeadgenPublicConfig;

it.each([[undefined, "s", 24], ["l", "l", 48]] as const)(
  "projects library icons and described pictures with saved size %s", (size, projectedSize, px) => {
    const photo = "2026/12/watch.png";
    const value = { place: "right", ...(size && { size }), items: {
      true: { kind: "icon", icon: "shield" }, false: { kind: "picture", media: photo, alt: "Watch face" },
    } };
    const node = yesNo({ answer_media: value });
    const saved = JSON.stringify(node);
    const media = option("answer_media");
    expect(errors(node)).toEqual([]);
    expect(media.validate(value, node)).toEqual([]);
    const projected = { place: "right", size: projectedSize, items: {
      true: { kind: "icon", svg: leadgenIconSvg("shield", px) },
      false: { kind: "picture", src: mediaUrl(photo), alt: "Watch face" },
    } };
    expect(media.project(value, node)).toEqual(projected);
    expect(projectSectionComponents([node])[0]!.dyn).toEqual({ answer_media: projected });
    expect(media.serverAttrs!(value, node)).toEqual({ "data-l2-place": "right", "data-l2-size": projectedSize });
    expect(answerMediaPreviewCss([{ type: "Stack", children: [node] }])).toBe(mediaCss());
    expect(packsFor(configFor(node)).first).toEqual(["l2-media"]);
    expect(JSON.stringify(node)).toBe(saved);
    const { group, decorate } = visitor(node);
    decorate();
    const icon = group.querySelector('[data-lg-choice="true"] .lg-l2-media svg');
    const image = group.querySelector('[data-lg-choice="false"] .lg-l2-media img');
    expect(icon?.getAttribute("width")).toBe(String(px));
    expect(image?.getAttribute("src")).toBe(mediaUrl(photo));
    expect(image?.getAttribute("alt")).toBe("Watch face");
  },
);

it.each([
  ["true", { kind: "emoji", emoji: "🐶".repeat(17) }, {}, "Yes", "emoji"],
  ["false", { kind: "icon", icon: "missing-icon" }, {}, "No", "icon"],
  ["false", { kind: "picture", media: "2026/12/watch.png" }, { noLabel: "No watch" }, "No watch", "alt"],
  ["true", { kind: "icon", icon: "missing-icon" }, { yesLabel: "I do" }, "I do", "icon"],
] as const)("names the drawn answer for an invalid %s item (%s)", (key, item, labels, label, field) => {
  const value = { place: "left", items: { [key]: item } };
  const node = yesNo({ answer_media: value }, labels);
  expect(errors(node)).toMatchObject([{
    code: "invalid_answer_media", path: expect.stringContaining(`answer_media.items.${key}.${field}`),
    message: expect.stringContaining(`“${label}”`),
  }]);
  expect(option("answer_media").project(value, node)).toBeUndefined();
});

it.each([
  [{ place: "top" }, "place"], [{ place: "background" }, "place"],
  [{ place: "left", tile_size: "large" }, "tile_size"], [{ place: "right", size: null }, "size"],
] as const)("refuses invalid Yes / No media settings %j", (settings, field) => {
  const value = { ...settings, items };
  const node = yesNo({ answer_media: value });
  expect(errors(node)).toMatchObject([{ code: "invalid_answer_media", path: expect.stringContaining(`answer_media.${field}`) }]);
  expect(option("answer_media").serverAttrs!(value, node)).toEqual({});
  expect(answerMediaPreviewCss([node])).toBe("");
});

it("uses only the saved boolean values, even if the node carries a choices array", () => {
  const value = { place: "left", items: { yes: items.true, no: items.false } };
  const node = { ...yesNo({ answer_media: value }), choices: [{ label: "Yes", value: "yes", analytics_id: "yes" }] };
  expect(option("answer_media").validate(value, node).map(issue => issue.path)).toEqual(["items.yes", "items.no"]);
  expect(option("answer_media").project(value, node)).toBeUndefined();
});

it("keeps None free of media attributes, CSS and packs", () => {
  const node = yesNo({ answer_media: { place: "left", items: {} } });
  expect(errors(node)).toEqual([]);
  expect(renderComponent(node, defaultFunnelDesign)).toBe(renderTwoButtonYesNo(yesNo(), defaultFunnelDesign));
  expect(answerMediaPreviewCss([node])).toBe("");
  expect(packsFor(configFor(node)).first).toEqual([]);
});

it("reports both button settings on a tick box and omits both from the page", () => {
  const media = { place: "left", items };
  const look = { order: "no_first" };
  const node = yesNo({ tick_box: { must_tick: false }, answer_media: media, choice_look: look });
  expect(errors(node)).toMatchObject([
    { code: "invalid_answer_media", message: expect.stringMatching(/tick box/i) },
    { code: "invalid_choice_look", path: expect.stringContaining("choice_look.order"), message: expect.stringMatching(/tick box/i) },
  ]);
  expect(projectSectionComponents([node])[0]!.dyn).toEqual({ tick_box: { must_tick: false } });
  expect(option("answer_media").serverAttrs!(media, node)).toEqual({});
  expect(option("choice_look").serverAttrs!(look, node)).toEqual({});
  expect(answerMediaPreviewCss([node])).toBe("");
});

it("rejects unknown orders and order on Choice without losing a valid layout setting", () => {
  const group = option("choice_look");
  for (const [node, order] of [[yesNo(), "shuffled"], [choice, "no_first"]] as const) {
    const value = { label: "hidden", order };
    expect(errors({ ...node, props: { dyn: { choice_look: value } } })).toMatchObject([
      { code: "invalid_choice_look", path: expect.stringContaining("choice_look.order") },
    ]);
    expect(group.project(value, node)).toEqual({ label: "hidden" });
    expect(group.serverAttrs!(value, node)).toEqual({ "data-l2-label": "hidden" });
  }
});

it("preserves existing Choice media and layout validation, projection and attribute bytes", () => {
  const media = { place: "top", size: "m", items: { daily: items.true } };
  const look = { label: "hidden", phone_cols: 2, subtitles: true };
  const node = { ...choice, props: { dyn: { answer_media: media, choice_look: look } } };
  expect(errors(node)).toEqual([]);
  for (const [key, value, attrs] of [
    ["answer_media", media, { "data-l2-place": "top", "data-l2-size": "m" }],
    ["choice_look", look, { "data-l2-label": "hidden", "data-l2-phone-cols": "2", "data-l2-subtitles": "" }],
  ] as const) {
    const group = option(key);
    expect(JSON.stringify(group.validate(value, node))).toBe("[]");
    expect(JSON.stringify(group.project(value, node))).toBe(JSON.stringify(value));
    expect(JSON.stringify(group.serverAttrs!(value, node))).toBe(JSON.stringify(attrs));
  }
  expect(option("answer_media").validate({ ...media, size: undefined }, node)).toMatchObject([{ path: "size" }]);
});

// Supply the DOM operations the two built packs use on the real preset elements.
function insertBefore(parent: MiniNode, child: MiniNode, reference: MiniNode | null) {
  if (!reference) return parent.appendChild(child);
  if (child === reference) return child;
  child.parentNode?.removeChild(child);
  parent.childNodes.splice(parent.childNodes.indexOf(reference), 0, child);
  child.parentNode = parent;
  return child;
}

function visitor(node: LeadgenComponentNode) {
  const group = parseHtml(renderTwoButtonYesNo(node, defaultFunnelDesign)).querySelector(".lg-yesno")!;
  Object.assign(group, {
    insertBefore: (child: MiniNode, before: MiniNode) => insertBefore(group, child, before),
    toggleAttribute(key: string, on: boolean) { if (on) group.setAttribute(key, ""); else group.removeAttribute(key); },
  });
  Object.assign(group.style, {
    getPropertyValue: (key: string) => group.style[key] ?? "",
    setProperty: (key: string, value: string) => { group.style[key] = value; },
  });
  for (const button of group.querySelectorAll("button")) {
    Object.assign(button, {
      insertAdjacentHTML(position: string, html: string) {
        expect(["afterbegin", "beforeend"]).toContain(position);
        insertBefore(button, parseHtml(html).children[0]!, position === "afterbegin" ? button.firstChild : null);
      },
    });
  }
  type Decorate = (comp: PublicSectionComponent, el: MiniNode) => void;
  const hooks: Decorate[] = [];
  for (const name of ["l2-choice", "l2-media"]) {
    runInNewContext(packs[name]!.js, {
      window: { __LG_DYN__: { register(key: string, hook: { decorateComponent: Decorate }) {
        expect(key).toBe(name);
        hooks.push(hook.decorateComponent);
      } } },
      document: { createElement: () => ({}), head: { append() {} } },
      getComputedStyle: () => ({ paddingTop: "8px", paddingLeft: "12px", paddingRight: "12px" }),
    });
  }
  const component = projectSectionComponents([node])[0]!;
  return { group, decorate: () => hooks.forEach(hook => hook(component, group)) };
}

it.each([
  ["left", "no_first"], ["right", "no_first"], ["left", "yes_first"], ["right", "yes_first"], ["left", undefined],
] as const)("places each emoji on the %s with order %s in the built packs", (place, order) => {
  const node = yesNo({ answer_media: { place, items }, ...(order && { choice_look: { order } }) });
  const { group, decorate } = visitor(node);
  const [yes, no] = group.querySelectorAll("button");
  const expected = order === "no_first" ? [no!, yes!] : [yes!, no!];
  decorate();
  decorate();
  const buttons = group.querySelectorAll("button");
  expect(buttons.map(button => button.getAttribute("data-lg-choice"))).toEqual(expected.map(button => button.getAttribute("data-value")));
  buttons.forEach((button, index) => expect(button).toBe(expected[index]));
  expect(group.getAttribute("data-l2-order")).toBe(order === "no_first" ? order : null);
  expect(group.getAttribute("data-l2-place")).toBe(place);
  for (const [button, label, key] of [[yes!, "Yes", "true"], [no!, "No", "false"]] as const) {
    expect(button.getAttribute("data-value")).toBe(key);
    expect(button.hasAttribute("tabindex")).toBe(false);
    expect(button.querySelectorAll(".lg-l2-media")).toHaveLength(1);
    expect(button.textContent).toBe(place === "left" ? items[key].emoji + label : label + items[key].emoji);
  }
  expect(group.getAttribute("data-question-key")).toBe(node.question_key);
  expect(group.getAttribute("data-internal-field")).toBe(node.internal_field);
});

it.each(["no_first", "yes_first"])("saves %s and paints the script-free preview in that order", order => {
  const look = { order };
  const node = yesNo({ choice_look: look });
  expect(errors(node)).toEqual([]);
  const group = option("choice_look");
  expect(group.project(look, node)).toEqual(look);
  expect(group.serverAttrs!(look, node)).toEqual(order === "no_first" ? { "data-l2-order": order } : {});
  expect(packsFor(configFor(node)).first).toEqual(["l2-choice"]);
  const html = renderComponent(node, defaultFunnelDesign);
  const buttons = visiblePage(answerMediaPreviewCss([node]), html).visible.filter(el => el.tag === "button");
  const byOrder = buttons.sort((a, b) => Number(a.style.get("order")?.value ?? 0) - Number(b.style.get("order")?.value ?? 0));
  expect(byOrder.map(button => button.el.attrs.get("data-lg-choice"))).toEqual(order === "no_first" ? ["false", "true"] : ["true", "false"]);
});

it("leaves an existing Yes / No byte-identical even when a neighbouring question loads the packs", () => {
  const node = yesNo();
  expect(errors(node)).toEqual([]);
  expect(renderComponent(node, defaultFunnelDesign)).toBe(renderTwoButtonYesNo(node, defaultFunnelDesign));
  expect(answerMediaPreviewCss([node])).toBe("");
  expect(usesDynamic(configFor(node))).toBe(false);
  expect(packsFor(configFor(node))).toEqual({ first: [], later: [] });
  const { group, decorate } = visitor(node);
  const original = [group.innerHTML, ...group.attrs];
  decorate();
  expect([group.innerHTML, ...group.attrs]).toEqual(original);
});
