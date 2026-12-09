import { runInNewContext } from "node:vm";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { buildDynamicRuntime } from "../scripts/build-leadgen-runtime";
import { validateSectionContent, type LeadgenComponentNode } from "../src/public/leadgen/components/content-schema";
import { renderComponent, renderSectionComponents } from "../src/public/leadgen/components/presets";
import { parseSectionComponents, projectSectionComponents, toPublicComponent, type LeadgenPublicConfig, type PublicSectionComponent } from "../src/public/leadgen/config-dto";
import { funnelChromeCss } from "../src/public/leadgen/designs/default-funnel/styles";
import { defaultFunnelDesign as design } from "../src/public/leadgen/designs/default-funnel/tokens";
import * as l3 from "../src/public/leadgen/dynamic/l3";
import * as l6 from "../src/public/leadgen/dynamic/l6";
import { __resetDynamicRegistryForTests, dynOptionGroups, packsFor, registerDynamicLanes, usesDynamic } from "../src/public/leadgen/dynamic/registry";
import { visiblePage } from "./helpers/leadgen-visible-paint";
import { miniDocument, type MiniNode } from "./helpers/mini-dom";

let packs: Awaited<ReturnType<typeof buildDynamicRuntime>>["packs"];
beforeAll(async () => {
  __resetDynamicRegistryForTests();
  registerDynamicLanes([l3, l6]);
  packs = (await buildDynamicRuntime()).packs;
});
afterAll(__resetDynamicRegistryForTests);

const text = (question_id: string): LeadgenComponentNode => ({ type: "TextBlock", question_id, props: { text: question_id } });
const button: LeadgenComponentNode = { type: "ContinueButton", question_id: "next" };
const above: LeadgenComponentNode = { type: "Subheadline", question_id: "above", props: { text: "Above" } };
const control = "Space above and below (overrides the section gap)";
const steps = [
  ["none", "0px", "0px"], ["xs", "var(--lg-space-xs)", design.spacer.sizeXs],
  ["s", "var(--lg-space-sm)", design.spacer.sizeS], ["m", "var(--lg-space-md)", design.spacer.sizeM],
  ["l", "var(--lg-space-lg)", design.spacer.sizeL], ["xl", "var(--lg-space-xl)", design.spacer.sizeXl],
] as const;

function spacing(part: LeadgenComponentNode, space_above_below?: unknown): LeadgenComponentNode {
  return { ...part, props: { ...part.props, dyn: { spacing: space_above_below === undefined ? {} : { space_above_below } } } };
}
function image(settings: Record<string, unknown>): LeadgenComponentNode {
  return { type: "ImageBlock", question_id: "comparison", props: {
    source: "media", logoMediaId: "pictures/before.webp", alt: "Before",
    dyn: { compare: { right: "pictures/after.webp", ...settings } },
  } };
}
function config(nodes: LeadgenComponentNode[]) {
  return { sections: [{ components: projectSectionComponents(nodes) }] } as LeadgenPublicConfig;
}

type Hooks = {
  decorateSection?(section: object, el: MiniNode): void;
  decorateComponent?(part: PublicSectionComponent, el: MiniNode): void;
  answer?(key: string, value: unknown): void;
};
type Layout = { display: string; rowGap: string; gridTemplateColumns?: string; flexDirection?: string };

// Supply the CSSOM and container tracks that the mini DOM doesn't lay out.
// The part tree, facing margins, selected packs and decoration all come from the product.
function mount(nodes: LeadgenComponentNode[], pack: string, layout: Record<string, Layout> = {}) {
  expect(validateSectionContent({ components: nodes }).errors).toEqual([]);
  const html = renderSectionComponents(nodes, design);
  const document = miniDocument(`<html><head></head><body><section>${html}</section></body></html>`);
  const section = document.querySelector("section")!;
  for (const el of [section, ...section.all()]) {
    for (const entry of (el.getAttribute("style") ?? "").split(";")) {
      const colon = entry.indexOf(":");
      if (colon !== -1) el.style[entry.slice(0, colon).trim()] = entry.slice(colon + 1).trim();
    }
    function setProperty(name: string, value: string, priority?: string) {
      if (value) el.style[name] = value + (priority ? "!" + priority : "");
      else delete el.style[name];
      el.setAttribute("style", Object.entries(el.style).map(([key, css]) => key + ":" + css).join(";"));
    }
    Object.defineProperties(el.style, {
      setProperty: { value: setProperty },
      getPropertyValue: { value: (name: string) => (el.style[name] ?? "").replace(/\s*!important$/, "") },
      getPropertyPriority: { value: (name: string) => el.style[name]?.endsWith("!important") ? "important" : "" },
      removeProperty: { value: (name: string) => setProperty(name, "") },
    });
    const siblings = el.parentNode!.children;
    Object.assign(el, {
      parentElement: el.parentNode, previousElementSibling: siblings[siblings.indexOf(el) - 1] ?? null,
      nextElementSibling: siblings[siblings.indexOf(el) + 1] ?? null,
      firstElementChild: el.children[0] ?? null, lastElementChild: el.children.at(-1) ?? null,
      matches: (selector: string) => el.closest(selector) === el,
      getClientRects: () => el.hidden ? [] : [el.getBoundingClientRect()],
    });
  }
  const getComputedStyle = (el: MiniNode) => ({
    display: "block", position: "static", marginTop: "0px", rowGap: "normal",
    flexWrap: "nowrap", ...layout[el.className],
  });
  const register = vi.fn<(lane: string, hooks: Hooks) => void>();
  const values: Record<string, unknown> = {};
  const window = { __LG_DYN__: { register, vars: (ref: string) => values[ref] }, getComputedStyle,
    addEventListener: vi.fn<(name: string, fn: () => void) => void>() };
  runInNewContext(packs[pack]!.js, { window, document, getComputedStyle, requestAnimationFrame: (fn: () => void) => fn() });
  const hooks = register.mock.calls[0]![1];
  const parts = projectSectionComponents(nodes);
  hooks.decorateSection?.({ components: parts }, section);
  function part(id: string) { return section.querySelector(`[data-question-id="${id}"]`)!; }
  for (const component of parts) hooks.decorateComponent?.(component, part(component.question_id!));
  return { document, section, part, hooks, values, window };
}

function margin(el: MiniNode, edge: "top" | "bottom"): string | undefined {
  const logical = edge === "top" ? "start" : "end";
  const css = el.style["margin-" + edge] ?? el.style["margin-block-" + logical] ?? el.style["margin-block"];
  return css?.replace(/\s*!important$/, "").trim();
}

describe("Space above and below", () => {
  it.each(steps)("saves %s on part roots and uses the Spacer's step", (step, length, size) => {
    const nodes = [spacing(text("copy"), step), spacing(button, step), {
      type: "Columns" as const, question_id: "columns", children: [spacing(text("inside"), step), text("second")],
    }];
    expect(validateSectionContent({ components: nodes }).errors).toEqual([]);
    expect(dynOptionGroups().find(group => group.key === "spacing")?.forTypes).toBe("*");
    const doc = miniDocument(renderSectionComponents(nodes, design));
    for (const id of ["copy", "next", "inside"]) {
      const root = doc.querySelector(`[data-question-id="${id}"]`)!;
      expect(root.getAttribute("style")).toContain("margin-block:" + length);
    }
    expect(doc.querySelector(".lg-columns")!.getAttribute("style")).toBeNull();
    expect(renderComponent(nodes[0]!, design)).toContain("margin-block:" + length);
    if (step !== "none") {
      expect(renderComponent({ type: "Spacer", question_id: "gap", props: { size: step } }, design)).toContain("height:" + size);
      const token = length.slice("var(--lg-space-".length, -1) as keyof typeof design.spacing;
      expect(design.spacing[token]).toBe(size);
    }
    expect(packsFor(config(nodes)).first).toContain("l3-place");
  });

  it("keeps Section gap byte-identical and loads no placement pack", () => {
    const bare = [text("copy"), button];
    const empty = bare.map(node => spacing(node));
    expect(validateSectionContent({ components: empty }).errors).toEqual([]);
    expect(renderSectionComponents(empty, design)).toBe(renderSectionComponents(bare, design));
    expect(JSON.stringify(config(empty))).toBe(JSON.stringify(config(bare)));
    expect(usesDynamic(config(empty))).toBe(false);
    expect(packsFor(config(empty)).first).not.toContain("l3-place");
  });

  it("projects spacing on a registered dynamic part and loads placement with its section", () => {
    const rating = { type: "Rating", question_id: "stars", props: {
      stars: 4, show: "stars_avatar", avatar: { letter: "4" }, dyn: { spacing: { space_above_below: "s" } },
    } };
    expect(validateSectionContent({ components: [rating] }).errors).toEqual([]);
    const node = toPublicComponent(rating);
    expect(node.dyn?.spacing).toEqual({ space_above_below: "s" });
    const root = miniDocument(renderComponent(rating, design)).querySelector('[data-lg-dyn="Rating"]')!;
    expect(root.getAttribute("style")).toContain("margin-block:var(--lg-space-sm)!important");
    const saved = config(parseSectionComponents(JSON.stringify({ components: [rating] })));
    const split = packsFor({ ...saved, sections: [...config([]).sections, ...saved.sections] });
    expect(split.first).not.toContain("l3-place");
    expect(split.later).toContain("l3-place");
  });

  it.each(steps)("replaces both facing margins for %s between a subheadline and Continue", (step, length) => {
    const { part } = mount([above, spacing(text("copy"), step), button], "l3-place");
    expect(margin(part("above"), "bottom")).toBe("0px");
    expect(margin(part("copy"), "top")).toBe(length);
    expect(margin(part("copy"), "bottom")).toBe(length);
    expect(margin(part("next"), "top")).toBe("0px");
  });

  it.each(["desktop", "mobile"] as const)("overrides the actual %s section floor and both neighbours' own margins", viewport => {
    const nodes = [above, text("copy"), button];
    const css = funnelChromeCss(design, "section");
    function stylesFor(html: string) {
      const page = visiblePage(css, html, viewport);
      return (id: string) => page.visible.find(item => item.el.attrs.get("data-question-id") === id)!.style;
    }
    const original = stylesFor(`<section>${renderSectionComponents(nodes, design)}</section>`);
    expect(original("copy").get("margin-top")?.value).toBe(viewport === "mobile" ? design.spacing.stackMobile : design.spacing.stack);
    expect(original("above").get("margin")?.value).toContain("30px");
    expect(original("next").get("margin-top")?.value).toBe("26px");
    for (const [step, , size] of steps) {
      const { document } = mount([above, spacing(text("copy"), step), button], "l3-place");
      const rendered = stylesFor(document.root.innerHTML);
      expect([rendered("above").get("margin-bottom")?.value, rendered("copy").get("margin-top")?.value,
        rendered("copy").get("margin-bottom")?.value, rendered("next").get("margin-top")?.value]).toEqual(["0px", size, size, "0px"]);
    }
  });

  it("uses the following part's override once when two different choices meet", () => {
    const { part } = mount([spacing(above, "xl"), spacing(text("copy"), "none"), button], "l3-place");
    expect(margin(part("above"), "top")).toBe("var(--lg-space-xl)");
    expect(margin(part("above"), "bottom")).toBe("0px");
    expect(margin(part("copy"), "top")).toBe("0px");
    expect(margin(part("copy"), "bottom")).toBe("0px");
  });

  it("replaces the lone placement wrapper's floor and its neighbour's wrapped margin", () => {
    const { part } = mount([{ ...above, layout: { width: "m" } }, spacing({ ...text("copy"), layout: { width: "s" } }, "xs"), button], "l3-place");
    const slot = part("copy").parentNode!;
    expect(slot.className).toBe("lg-el");
    expect(margin(slot, "top")).toBe("var(--lg-space-xs)");
    expect(margin(slot, "bottom")).toBe("var(--lg-space-xs)");
    expect(margin(part("above"), "bottom")).toBe("0px");
    expect(margin(part("next"), "top")).toBe("0px");
  });

  it("removes a larger Stack or Columns row gutter only at the overridden joints", () => {
    for (const type of ["Stack", "Columns"] as const) {
      const parent = { type, question_id: "layout", children: [above, spacing(text("copy"), "none"), button, text("footer")] };
      const layout = type === "Stack"
        ? { display: "flex", flexDirection: "column", rowGap: "32px" }
        : { display: "grid", gridTemplateColumns: "390px", rowGap: "16px" };
      const { part, section } = mount([parent], "l3-place", { [type === "Stack" ? "lg-stack" : "lg-columns"]: layout });
      expect(section.querySelector("[data-component-type=" + type + "]")!.style["row-gap"]).toBe("0px!important");
      expect(margin(part("above"), "bottom")).toBe("0px");
      expect(margin(part("next"), "top")).toBe("0px");
      for (const edge of ["top", "bottom"] as const) {
        expect(margin(part("copy"), edge)).toBe("0px");
      }
      expect(margin(part("footer"), "top")).toBe(layout.rowGap);
    }
  });

  it("clears the row's outer floor and the stacked slots' mobile gutter", () => {
    const member = (id: string) => ({ ...text(id), layout: { row: "pair" } });
    const layout = { display: "flex", rowGap: "12px", flexDirection: "column" };
    const { part, section, window } = mount([above, spacing(member("copy"), "xs"), member("other"), button], "l3-place", { "lg-el-row": layout });
    const slot = part("copy").parentNode!;
    expect(slot.parentNode).toBe(section.querySelector(".lg-el-row"));
    expect(margin(part("above"), "bottom")).toBe("0px");
    expect(margin(slot.parentNode!, "top")).toBe("0px");
    expect(margin(slot, "top")).toBe("var(--lg-space-xs)");
    expect(margin(slot, "bottom")).toBe("var(--lg-space-xs)");
    expect(slot.parentNode!.style["row-gap"]).toBe("0px!important");
    expect(margin(part("other").parentNode!, "top")).toBe("0px");
    expect(margin(part("next"), "top")).toBeUndefined();
    layout.flexDirection = "row";
    window.addEventListener.mock.calls.find(([name]) => name === "resize")![1]();
    expect(slot.parentNode!.style["row-gap"]).toBeUndefined();
    expect(slot.parentNode!.style["column-gap"]).toBeUndefined();
    expect(margin(slot.parentNode!, "bottom")).toBe("0px");
    expect(margin(slot, "bottom")).toBe("var(--lg-space-xs)");
    expect(margin(part("next"), "top")).toBe("0px");
  });

  it("replaces the shared gutter across a multi-column row without adding it back in the other column", () => {
    const cols: LeadgenComponentNode = { type: "Columns", question_id: "columns", children: [
      text("one"), text("two"), spacing(text("three"), "xs"), text("four"),
    ] };
    const { section, part } = mount([cols], "l3-place", {
      "lg-columns": { display: "grid", gridTemplateColumns: "200px 200px", rowGap: "32px" },
    });
    expect(section.querySelector(".lg-columns")!.style["row-gap"]).toBe("0px!important");
    expect(margin(part("three"), "top")).toBe("var(--lg-space-xs)");
    expect(margin(part("four"), "top") ?? "").not.toContain("32px");
  });

  it("restores the native Columns gutter when the two stacked parts share a desktop row", () => {
    const layout = { display: "grid", gridTemplateColumns: "390px", rowGap: "16px" };
    const parent: LeadgenComponentNode = { type: "Columns", question_id: "columns", children: [spacing(text("one"), "m"), text("two")] };
    const { section, part, window } = mount([parent], "l3-place", { "lg-columns": layout });
    expect(section.querySelector(".lg-columns")!.style["row-gap"]).toBe("0px!important");
    expect(margin(part("two"), "top")).toBe("0px");
    layout.gridTemplateColumns = "320px 320px";
    window.addEventListener.mock.calls.find(([name]) => name === "resize")![1]();
    expect(section.querySelector(".lg-columns")!.style["row-gap"]).toBeUndefined();
    expect(margin(part("two"), "top")).toBeUndefined();
  });

  it("keeps a question label and its helper inside the spaced part", () => {
    const question: LeadgenComponentNode = { type: "EmailInputQuestion", question_id: "email", internal_field: "email",
      props: { label: "Email", helper: "Used for your quote" } };
    const { part } = mount([above, spacing(question, "xs"), button], "l3-place");
    const box = part("email").closest(".lg-field-boxed")!;
    expect(box.querySelector(".lg-label")).toBeTruthy();
    expect(box.querySelector(".lg-field-help")).toBeTruthy();
    expect(margin(box, "top")).toBe("var(--lg-space-xs)");
    expect(margin(box, "bottom")).toBe("var(--lg-space-xs)");
    expect(margin(part("above"), "bottom")).toBe("0px");
    expect(margin(part("next"), "top")).toBe("0px");
  });
});

describe("Before / after Look", () => {
  const captions = { left_label: "Before", right_label: "After", left_chips: ["Starting"], right_chips: ["{{v:goal}}"],
    spans: { goal: { var: "answer:goal" } }, gradient: true };

  it("draws two equal columns, each with its own picture, live labels and chips, and no drag", () => {
    const node = image({ ...captions, look: "side_by_side", handle_hint: "wiggles_until_first_touch",
      rows_under_pictures: [{ label: "Week", left: "1", right: "6", shown_as: "text" }] });
    expect(packsFor(config([node])).first).toContain("l3-compare");
    const { document, part, hooks, values } = mount([node], "l3-compare");
    const host = part("comparison");
    const pictures = host.querySelectorAll("img");
    expect(pictures).toHaveLength(2);
    const [left, right] = pictures.map(img => img.parentNode!);
    expect(left).not.toBe(right);
    expect(left!.parentNode).toBe(right!.parentNode);
    expect(pictures[0]!.getAttribute("srcset")).toBeTruthy();
    expect(pictures.map(img => img.getAttribute("src")?.split("/").at(-1))).toEqual(["before.webp", "after.webp"]);
    expect(pictures.map(img => img.getAttribute("draggable"))).toEqual(["false", "false"]);
    values["answer:goal"] = "Finished";
    hooks.answer!("goal", "Finished");
    for (const [i, pane] of [left!, right!].entries()) {
      expect(pane.querySelector("[data-lg-compare-label]")!.textContent).toBe(i ? "After" : "Before");
      expect(pane.querySelector("[data-lg-compare-chips]")!.textContent).toBe(i ? "Finished" : "Starting");
      expect(pane.querySelector("[data-lg-compare-shade]")).toBeTruthy();
    }
    const { visible } = visiblePage(document.head!.textContent, host.innerHTML);
    expect(visible.some(el => el.style.get("display")?.value === "grid" &&
      el.style.get("grid-template-columns")?.value.replace(/\s/g, "") === "repeat(2,minmax(0,1fr))" &&
      el.el.attrs.has("data-lg-compare"))).toBe(true);
    expect(host.querySelector("[role=slider]")).toBeNull();
    expect(host.querySelector("[data-lg-compare-handle]")).toBeNull();
    expect(host.querySelector("[data-lg-compare-hint]")).toBeNull();
    expect(host.querySelector("[data-lg-compare-rows]")?.textContent).toBe("Week16");
    expect(host.all().some(el => el.listeners.has("pointerdown"))).toBe(false);
  });

  it("draws identical slider markup, styles and pointer controls for Drag handle and absent Look", () => {
    const old = mount([image(captions)], "l3-compare");
    const slider = mount([image({ ...captions, look: "slider" })], "l3-compare");
    expect(slider.document.root.innerHTML).toBe(old.document.root.innerHTML);
    expect(slider.section.querySelector("[role=slider]")?.getAttribute("aria-valuenow")).toBe("50");
    expect(slider.section.querySelector("[data-lg-compare]")!.listeners.has("pointerdown")).toBe(true);
  });
});

it("names each control at the invalid field and omits invalid values from the public settings", () => {
  for (const [node, field, label] of [[spacing(text("copy"), "section"), "spacing.space_above_below", control],
    [image({ look: "split" }), "compare.look", "Look"]] as const) {
    expect(validateSectionContent({ components: [node] }).errors).toContainEqual(expect.objectContaining({
      path: "components[0].props.dyn." + field, message: expect.stringContaining(label),
    }));
    expect(toPublicComponent(node).dyn ?? {}).not.toHaveProperty(field);
  }
  const incomplete = image({ right: "", look: "split" });
  expect(validateSectionContent({ components: [incomplete] }).errors).toEqual(expect.arrayContaining([
    expect.objectContaining({ path: "components[0].props.dyn.compare.look", message: expect.stringContaining("Look") }),
    expect.objectContaining({ path: "components[0].props.dyn.compare.right" }),
  ]));
});
