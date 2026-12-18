// S3 session test (CONTRACT §10.5 name; not a rule test). Each S3 text role declares its element on every part type
// that draws it (scout table, state/S3/spec.md "M1 role table", re-checked at 8f862743), and a role with nothing stored
// draws exactly today's page (empty look sheet; draw-api v1 §3). Interface: draw-api v1 (draft 2026-12-17).
import { describe, expect, it } from "vitest";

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
});
