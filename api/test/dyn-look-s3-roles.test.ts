// S3 session test (CONTRACT §10.5 name; not a rule test). Each S3 text role declares its element on every part type
// that draws it (scout table, state/S3/spec.md "M1 role table", re-checked at 8f862743), and a role with nothing stored
// draws exactly today's page (empty look sheet; draw-api v1 §3). Interface: draw-api v1 (draft 2026-12-17).
import { describe, expect, it, vi } from "vitest";
import { groups as unitGroups } from "../src/public/leadgen/dynamic/l2/units";
import { MiniNode, parseHtml } from "./helpers/mini-dom";

const { hooks: unitHooks } = await vi.importActual<{
  hooks: { decorateComponent(component: object, element: MiniNode): void };
}>("../src/public/leadgen/dynamic/l2/client/units");

/** role → part types (catalogue ids) that draw it. headline is S2's role (CR-S3-2 adds part-text's heading). */
export const DRAWN_BY: Record<string, string[]> = {
  headline: ["part-headline", "part-text"],
  sub_line: ["part-subheadline"],
  body_text: ["part-text", "part-iconlist", "part-table", "part-trust"],
  helper_text: ["part-text"],
  legal_text: ["part-legal", "part-text"],
  highlight: ["part-headline", "part-subheadline", "part-text"],
  big_number: ["part-highlight", "part-timer", "part-rating", "part-ring-loader"],
  chart_label: ["part-line-chart", "part-bars-chart", "part-scale", "part-cycle", "part-ring-loader", "part-plan-stages", "part-loading-steps"],
  chart_drawing: ["part-line-chart", "part-bars-chart", "part-scale", "part-cycle", "part-ring-loader"],
  // addendum A1 (slice S3-16 scout at G1): every question part draws `.lg-label` (labelLine presets.ts:3668) and the
  // auto error slot `p.lg-error` (autoErrorSlot :555); the ValidationError part (part-older) draws `p.lg-error` too.
  field_label: ["part-address", "part-amount", "part-car", "part-choice", "part-contact", "part-date", "part-dropdown", "part-email",
    "part-free-text", "part-multi-select", "part-name", "part-number", "part-phone", "part-picture-answers", "part-question-group",
    "part-slider", "part-tick-box", "part-yes-no", "part-zip"],
  error_text: ["part-address", "part-amount", "part-car", "part-choice", "part-contact", "part-date", "part-dropdown", "part-email",
    "part-free-text", "part-multi-select", "part-name", "part-number", "part-phone", "part-picture-answers", "part-question-group",
    "part-slider", "part-tick-box", "part-yes-no", "part-zip", "part-older"],
};

type Declared = { role: string; selector: string }[];

export function missing(table: Record<string, string[]>, declare: (part: string) => Declared): string[] {
  return Object.entries(table).flatMap(([role, parts]) =>
    parts.filter(p => !declare(p).some(d => d.role === role && d.selector.trim() !== "")).map(p => `${role} not declared on ${p}`));
}

describe("dyn-look-s3-roles", () => {
  describe("each role declares its element on every part type that draws it", () => {
    it("planted: dropping one part type from a role is caught", () => {
      const fake = (p: string): Declared => (p === "part-legal" ? [] : [{ role: "legal_text", selector: ".x" }]);
      expect(missing({ legal_text: ["part-legal", "part-text"] }, fake)).toEqual(["legal_text not declared on part-legal"]);
    });
    for (const [role, parts] of Object.entries(DRAWN_BY)) it(role, async () => {
      const { declareElements } = await import("../src/public/leadgen/look/index");
      expect(missing({ [role]: parts }, declareElements)).toEqual([]);
    });
  });

  describe("default theme look of the role draws byte-identical to today", () => {
    const bp = { desktopMin: "768px" };
    it("planted: one stored value changes the sheet", async () => {
      const { lookCss } = await import("../src/public/leadgen/look/index");
      expect(lookCss("#lg-funnel-root", { headline: { "text.size": 17 } }, bp)).not.toBe(""); // headline: S2's role, declared at G1
    });
    for (const role of Object.keys(DRAWN_BY).filter(r => r !== "headline")) it(role, async () => {
      const { lookCss, lookAttrs } = await import("../src/public/leadgen/look/index");
      expect(lookCss("#lg-funnel-root", { [role]: {} }, bp)).toBe("");
      expect(lookAttrs({ look: {} })).toEqual({});
    });
  });

  it("field_label targets the unit suffix in both number writers and no other question part", async () => {
    const { declareElements } = await import("../src/public/leadgen/look/index");
    const dyn = { units: { pair: "kg_lbs", start: "a" }, field_appearance: { look: "box", unit_position: "beside" } };
    const question = { type: "NumberInputQuestion", internal_field: "mass", props: { dyn } };
    const input = '<input data-lg-input type="number" value="1">';
    const preview = unitGroups.find(group => group.key === "units")!.previewMarkup!;
    const server = parseHtml(preview(dyn.units, question, input));
    const client = parseHtml(input);
    Object.assign(client.querySelector("input")!, { after: (node: MiniNode) => client.appendChild(node) });
    class UnitNode extends MiniNode {
      append(...nodes: MiniNode[]) { nodes.forEach(node => this.appendChild(node)); }
    }
    vi.stubGlobal("document", { createElement: (tag: string) => new UnitNode(tag) });
    vi.stubGlobal("window", { __LG_DYN__: { actions: {} }, dispatchEvent() {} });
    try {
      unitHooks.decorateComponent({ ...question, dyn }, client);
    } finally {
      vi.unstubAllGlobals();
    }

    const suffix = "span.l2-unit-label";
    const labels = declareElements("part-number").filter(element => element.role === "field_label");
    expect(labels.map(element => element.selector)).toContain(suffix);
    for (const [writer, root] of Object.entries({ server, client })) {
      const matches = labels.flatMap(element => root.querySelectorAll(element.selector));
      expect(matches.map(node => [node.tagName, node.className, node.textContent]), writer)
        .toEqual([["SPAN", "l2-unit-label", "kg"]]);
    }
    for (const part of DRAWN_BY.field_label!) {
      if (part !== "part-number") expect(declareElements(part).map(element => element.selector), part).not.toContain(suffix);
    }
  });

  it("chart_label targets each generated caption and annotation only on the parts that draw it", async () => {
    const { declareElements, ROLES } = await import("../src/public/leadgen/look/index");
    const writers: Record<string, string[]> = {
      "data-lg-dyn-message": DRAWN_BY.chart_drawing!,
      "data-lg-ring-caption": ["part-ring-loader"],
      "data-lg-dyn-line-running": ["part-line-chart"],
      "data-lg-dyn-line-callout": ["part-line-chart"],
    };
    const parts = new Set([...DRAWN_BY.chart_label!, ...ROLES.flatMap(role => role.elements.map(element => element.part))]);
    for (const part of parts) {
      const elements = declareElements(part);
      for (const [attribute, drawnBy] of Object.entries(writers)) {
        const matches = elements.filter(element => element.selector.includes(`[${attribute}]`));
        expect(matches.map(element => [element.role, element.selector]), `${part} ${attribute}`)
          .toEqual(drawnBy.includes(part) ? [["chart_label", `div[${attribute}]`]] : []);
      }
    }
  });
});
