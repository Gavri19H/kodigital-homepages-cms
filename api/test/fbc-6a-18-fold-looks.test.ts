import { runInNewContext } from "node:vm";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { buildDynamicRuntime } from "../scripts/build-leadgen-runtime";
import { validateSectionContent, type LeadgenComponentNode } from "../src/public/leadgen/components/content-schema";
import { renderComponent } from "../src/public/leadgen/components/presets";
import { toPublicComponent, type LeadgenPublicConfig, type PublicSectionComponent } from "../src/public/leadgen/config-dto";
import { funnelChromeCss } from "../src/public/leadgen/designs/default-funnel/styles";
import { defaultFunnelDesign } from "../src/public/leadgen/designs/default-funnel/tokens";
import * as l3 from "../src/public/leadgen/dynamic/l3";
import { LG_DYN_PACKS } from "../src/public/leadgen/dynamic/packs.generated";
import { __resetDynamicRegistryForTests, packsFor, registerDynamicLanes, usesDynamic } from "../src/public/leadgen/dynamic/registry";
import { visiblePage } from "./helpers/leadgen-visible-paint";
import { miniDocument, type MiniNode } from "./helpers/mini-dom";

type Fields = Record<string, unknown>;
const collapsible = { mode: "collapsible" };
const defaults = { open_sign: "arrow", opening: "smooth", fold_look: "lines" };
let pack: string;

beforeAll(async () => {
  __resetDynamicRegistryForTests();
  registerDynamicLanes([l3]);
  pack = (await buildDynamicRuntime()).packs["l3-fold"]!.js;
});
afterAll(__resetDynamicRegistryForTests);

function faq(show_as?: Fields, id = "faq", type: "Stack" | "CardPanel" = "Stack"): LeadgenComponentNode {
  return {
    type, question_id: id, ...(show_as && { props: { dyn: { show_as } } }),
    children: [1, 2].map(n => ({
      type: "Stack", question_id: `${id}_item${n}`, children: [
        { type: "TextBlock", question_id: `${id}_title${n}`, props: { role: "heading", text: `Question ${n}?` } },
        { type: "TextBlock", question_id: `${id}_answer${n}`, props: { role: "body", text: `Answer ${n}.` } },
      ],
    })),
  };
}

function visit(nodes: LeadgenComponentNode[], { reduced = false, themeReduce = "", script = pack } = {}) {
  const html = nodes.map(node => renderComponent(node, defaultFunnelDesign)).join("");
  const document = miniDocument(`<html><head></head><body><section>${html}</section></body></html>`);
  Object.assign(document, { createElementNS: (_namespace: string, tag: string) => document.createElement(tag) });
  const section = document.querySelector("section")!;
  const initialHtml = section.innerHTML;
  type Hooks = {
    decorateComponent(component: PublicSectionComponent, el: MiniNode): void;
    screenEnter(index: number, section: object, el: MiniNode): void;
  };
  const register = vi.fn<(lane: string, hooks: Hooks) => void>();
  const emit = vi.fn();
  runInNewContext(script, { document, window: {
    __LG_DYN__: { register, emit },
    matchMedia: (query: string) => ({ matches: reduced && query === "(prefers-reduced-motion: reduce)" }),
    getComputedStyle: () => ({ getPropertyValue: (key: string) => key === "--lg-dyn-motion-reduce" ? themeReduce : "" }),
  } });
  const hooks = register.mock.calls[0]![1];
  const components = nodes.map(node => toPublicComponent(node));
  components.forEach((component, i) => hooks.decorateComponent(component, section.children[i]!));
  const paint = (themeCss = "") => visiblePage(themeCss + "\n" + document.head!.textContent, document.body!.innerHTML).visible;
  return { document, section, hooks, emit, components, initialHtml, paint };
}

describe("Fold-out settings", () => {
  it.each([defaults, { open_sign: "plus_minus", opening: "instant", fold_look: "cards" }, { fold_look: "plain" }])(
    "validates and projects the picked fields %j", fields => {
      const settings = { ...collapsible, ...fields };
      const node = faq(settings);
      expect(validateSectionContent({ components: [node] }).errors).toEqual([]);
      expect(toPublicComponent(node).dyn?.show_as).toStrictEqual(settings);
    });

  it.each([["open_sign", "Open sign"], ["opening", "Opening"], ["fold_look", "Look"]] as const)(
    "rejects %s in Slides and reports an invalid choice in Fold-out", (key, label) => {
      for (const settings of [{ mode: "slides", [key]: defaults[key] }, { ...collapsible, [key]: "other" }]) {
        const node = faq(settings);
        const { errors } = validateSectionContent({ components: [node] });
        expect(errors).toEqual([expect.objectContaining({
          path: `components[0].props.dyn.show_as.${key}`, message: expect.stringContaining(label),
        })]);
        if (settings.mode === "slides") expect(errors[0]!.message).toContain("collapsible mode");
        expect(toPublicComponent(node).dyn?.show_as).toStrictEqual({ mode: settings.mode });
      }
    });

  it("keeps the shipped projection, DOM and CSS for a legacy fold and the same look for explicit defaults", () => {
    const node = faq(collapsible);
    expect(JSON.stringify(toPublicComponent(node).dyn?.show_as)).toBe('{"mode":"collapsible"}');
    const shipped = visit([node], { script: LG_DYN_PACKS["l3-fold"]!.js });
    const legacy = visit([node]);
    const seeded = visit([faq({ ...collapsible, ...defaults })]);
    for (const state of ["closed", "open", "closed again"]) {
      for (const page of [legacy, seeded]) expect(page.document.root.innerHTML).toBe(shipped.document.root.innerHTML);
      if (state !== "closed again") {
        for (const page of [shipped, legacy, seeded]) page.section.querySelector("button")!.click();
      }
    }
    expect(legacy.section.querySelector("svg path")!.getAttribute("d")).toBe("m6 9 6 6 6-6");
    expect(legacy.document.head!.children.map(style => style.id)).toEqual(["lg-l3-fold"]);
  });

  it("leaves an ordinary Stack on the classic path", () => {
    const page = visit([faq()]);
    const config = { sections: [{ components: page.components }] } as LeadgenPublicConfig;
    expect(usesDynamic(config)).toBe(false);
    expect(packsFor(config)).toEqual({ first: [], later: [] });
    expect(page.section.innerHTML).toBe(page.initialHtml);
    expect(page.document.head!.innerHTML).toBe("");
  });

  it("draws a stationary plus or minus on click, single-open changes and section re-entry", () => {
    const page = visit([faq({ ...collapsible, open_sign: "plus_minus", single_open: true, first_open: true })]);
    const toggles = page.section.querySelectorAll("[data-lg-fold-toggle]");
    function check(openIndex: number) {
      toggles.forEach((toggle, i) => {
        const expanded = i === openIndex;
        expect(toggle.getAttribute("aria-expanded")).toBe(String(expanded));
        expect(page.document.getElementById(toggle.getAttribute("aria-controls")!)!.hidden).toBe(!expanded);
        const sign = toggle.querySelector("svg")!;
        expect(sign.getAttribute("aria-hidden")).toBe("true");
        expect(sign.querySelector("path")!.getAttribute("d")).toBe(expanded ? "M5 12h14" : "M5 12h14M12 5v14");
      });
      for (const sign of page.paint().filter(el => el.tag === "svg")) {
        expect(sign.style.get("transform")?.value ?? "none").toBe("none");
      }
    }
    check(0);
    toggles[1]!.click();
    check(1);
    toggles[1]!.click();
    check(-1);
    page.hooks.screenEnter(0, {}, page.section);
    check(0);
    expect(page.emit.mock.calls).toEqual([["collapsible_opened", { part: "faq", index: 1, text: "Question 2?" }]]);
  });

  it.each([
    ["instant", false, "", false], ["instant", true, "0", false],
    ["smooth", false, "", true], ["smooth", true, "1", false], ["smooth", true, "0", false],
  ] as const)("applies %s opening with reduced motion %s and theme %s", (opening, reduced, themeReduce, animate) => {
    const page = visit([faq({ ...collapsible, opening })], { reduced, themeReduce });
    const root = page.section.children[0]!;
    const toggle = root.querySelector("button")!;
    const body = root.querySelector("[data-lg-fold-body]")!;
    const layout = vi.spyOn(body, "getBoundingClientRect");
    const getAnimations = vi.fn(() => []);
    Object.assign(body, { getAnimations });
    toggle.click();
    expect(root.getAttribute("data-lg-fold-motion")).toBe(String(animate));
    expect(body.hidden).toBe(false);
    const bodyStyle = page.paint().find(el => el.el.attrs.get("id") === body.id)!.style;
    expect(bodyStyle.get("transition")?.value ?? "none").toBe(animate ? "grid-template-rows 300ms ease" : "none");
    expect(layout).toHaveBeenCalledTimes(animate ? 1 : 0);
    toggle.click();
    expect(getAnimations).toHaveBeenCalledTimes(animate ? 1 : 0);
    expect(body.hidden).toBe(true);
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
  });

  it("gives every card a themed fill, edge and gap, and removes dividers only from Cards and Plain", () => {
    const page = visit([
      faq({ ...collapsible, fold_look: "cards" }, "cards", "CardPanel"),
      faq({ ...collapsible, fold_look: "plain" }, "plain"),
      faq(collapsible, "lines"),
    ]);
    const painted = page.paint("section{--lg-dyn-role-card_background:#ffeedb;--lg-dyn-role-border:#765431;--lg-dyn-ink-on-page_background:#243345;--lg-space-sm:13px}");
    const style = (attr: string, value: string) => painted.find(el => el.el.attrs.get(attr) === value)!.style;
    const cards = style("data-question-id", "cards");
    expect(cards.get("display")?.value).toMatch(/grid|flex/);
    expect(cards.get("gap")?.value).toBe("13px");
    for (const root of page.section.children) {
      const look = root.getAttribute("data-question-id");
      root.children.forEach((item, i) => {
        const shell = style("data-question-id", item.getAttribute("data-question-id")!);
        const toggle = style("id", item.querySelector("button")!.id);
        if (look === "cards") {
          expect(shell.get("background")?.value).toBe("#ffeedb");
          expect(shell.get("border")?.value).toBe("1px solid #765431");
        } else {
          expect(["none", "transparent", undefined]).toContain(shell.get("background")?.value);
          expect(["none", "0", undefined]).toContain(shell.get("border")?.value);
        }
        if (look === "lines" && i > 0) {
          expect(toggle.get("border-block-start")?.value).toBe("1px solid #243345");
        } else {
          expect(["none", "0", undefined]).toContain(toggle.get("border-block-start")?.value);
        }
      });
    }
    page.section.setAttribute("data-funnel-design", "default-funnel");
    page.section.children[0]!.hidden = true;
    const desktopChrome = funnelChromeCss(defaultFunnelDesign).split("\n@media")[0]!;
    expect(page.paint(desktopChrome).some(el => el.el.attrs.get("data-question-id") === "cards")).toBe(false);
  });
});
