// P3a structured-placement SAVE-TIME validation (register PC-2 / D1 / R-B).
// Proves the node.layout contract in content-schema.ts: shape/enum/clamp
// per-node + the sibling-level row-grouping rules (contiguity, max-3,
// frame-scope). Accept cases carry ZERO errors; reject cases surface the
// `invalid_placement` code with a path (a save endpoint turns any error into a
// 400 — this is that gate's evidence).
import { describe, expect, it } from "vitest";
import { LEADGEN_PLACEMENT_EXCLUDED_TYPES, validateSectionContent } from "../src/public/leadgen/components/content-schema";
import type { LeadgenComponentNode } from "../src/public/leadgen/components/content-schema";

const codesOf = (r: ReturnType<typeof validateSectionContent>): string[] => r.errors.map((e) => e.code);
const content = (components: unknown[]): { components: unknown[] } => ({ components });

// Minimal, otherwise-valid nodes (verified accepted below without layout).
const text = (id: string, layout?: unknown): LeadgenComponentNode =>
  ({ type: "TextBlock", question_id: id, props: { role: "body", text: "t" }, ...(layout ? { layout } : {}) }) as LeadgenComponentNode;
const field = (id: string, layout?: unknown): LeadgenComponentNode =>
  ({ type: "FreeTextQuestion", question_id: id, internal_field: id, ...(layout ? { layout } : {}) }) as LeadgenComponentNode;

describe("P3a placement validation — accept", () => {
  it("a row of 2 contiguous same-row siblings (align + width) validates clean", () => {
    const r = validateSectionContent(
      content([text("a", { row: "r1", align: "start" }), field("b", { row: "r1", width: "m" })]),
    );
    expect(r.errors).toEqual([]);
  });

  it("a row of 3 + a lone centered box + a nudged element (in range) validates clean", () => {
    const r = validateSectionContent(
      content([
        text("a", { row: "r1" }),
        text("b", { row: "r1" }),
        field("c", { row: "r1", width: { custom_px: 320 } }),
        field("d", { width: "m", align: "center" }),
        field("e", { nudge_x: 48, nudge_y: -48 }),
      ]),
    );
    expect(r.errors).toEqual([]);
  });

  it("a lone element carrying a row-id (no contiguous partner) is harmless", () => {
    expect(validateSectionContent(content([field("solo", { row: "r1" }), text("x")])).errors).toEqual([]);
  });

  it("a node WITHOUT layout still validates (regression) and an empty layout {} is a no-op", () => {
    expect(validateSectionContent(content([field("a"), text("b")])).errors).toEqual([]);
    expect(validateSectionContent(content([field("a", {})])).errors).toEqual([]);
  });

  it("a container may be a row member", () => {
    const stack = { type: "Stack", question_id: "st", children: [text("c1")], layout: { row: "r1" } };
    const r = validateSectionContent(content([stack, text("t2", { row: "r1" })]));
    expect(r.errors).toEqual([]);
  });

  it("CONDUCTOR FIX regression: ContinueButton/AutoAdvanceButton WITHOUT layout still validate clean", () => {
    const cont = { type: "ContinueButton", question_id: "cont", props: { label: "Continue" } };
    const auto = { type: "AutoAdvanceButton", question_id: "auto" };
    expect(validateSectionContent(content([text("a"), cont])).errors).toEqual([]);
    expect(validateSectionContent(content([text("b"), auto])).errors).toEqual([]);
  });
});

describe("P3a placement validation — reject (invalid_placement)", () => {
  it("non-contiguous row (id reappears after a gap) is unrenderable", () => {
    const r = validateSectionContent(content([text("a", { row: "r1" }), text("b"), text("c", { row: "r1" })]));
    expect(codesOf(r)).toContain("invalid_placement");
    // Re-minted for M5: "contiguous" rewritten to operator copy ("a row can't
    // be drawn with a gap in it") — pin the new wording, same split-run claim.
    expect(r.errors.some((e) => /split into \d+ separate groups/.test(e.message))).toBe(true);
  });

  it("a row with 4 members exceeds the 2-3 slot model", () => {
    const r = validateSectionContent(
      content([text("a", { row: "r1" }), text("b", { row: "r1" }), text("c", { row: "r1" }), text("d", { row: "r1" })]),
    );
    expect(codesOf(r)).toContain("invalid_placement");
    expect(r.errors.some((e) => /at most 3/.test(e.message))).toBe(true);
  });

  it("layout on a frame-scope component (ProgressBar) is rejected", () => {
    const pb = { type: "ProgressBar", question_id: "p", props: { mode: "percent", percent: 50 }, layout: { align: "center" } };
    expect(codesOf(validateSectionContent(content([pb, text("t")])))).toContain("invalid_placement");
  });

  it("a nudge outside [-48, 48] is rejected", () => {
    expect(codesOf(validateSectionContent(content([field("a", { nudge_x: 49 })])))).toContain("invalid_placement");
    expect(codesOf(validateSectionContent(content([field("a", { nudge_y: -49 })])))).toContain("invalid_placement");
    expect(codesOf(validateSectionContent(content([field("a", { nudge_x: 12.5 })])))).toContain("invalid_placement");
  });

  it("a bad align / width / row-id / unknown key is rejected", () => {
    expect(codesOf(validateSectionContent(content([field("a", { align: "middle" })])))).toContain("invalid_placement");
    expect(codesOf(validateSectionContent(content([field("a", { width: "xxl" })])))).toContain("invalid_placement");
    expect(codesOf(validateSectionContent(content([field("a", { width: { custom_px: 99 } })])))).toContain("invalid_placement"); // below the 200 floor
    expect(codesOf(validateSectionContent(content([field("a", { row: "has spaces!" })])))).toContain("invalid_placement");
    expect(codesOf(validateSectionContent(content([field("a", { bogus: 1 })])))).toContain("invalid_placement");
    expect(codesOf(validateSectionContent(content([field("a", "not-an-object")])))).toContain("invalid_placement");
  });

  it("row-grouping is enforced INSIDE a container's children too", () => {
    const stack = {
      type: "Stack",
      question_id: "st",
      children: [text("c1", { row: "r1" }), text("c2"), text("c3", { row: "r1" })], // non-contiguous inside children
    };
    expect(codesOf(validateSectionContent(content([stack])))).toContain("invalid_placement");
  });

  // -------------------------------------------------------------------------
  // CONDUCTOR FIX (post-P3a-dispatch, surfaced by P3b): ContinueButton /
  // AutoAdvanceButton are catalog scope:"unit" (would otherwise be placement-
  // eligible) but their POSITION is Quote-Builder-owned (§8.5b/§11.5 continue-
  // placement model) — layout is rejected on both regardless of shape.
  // -------------------------------------------------------------------------
  it("layout on ContinueButton is rejected — named ownership message, not the generic frame-scope one", () => {
    const cont = { type: "ContinueButton", question_id: "cont", props: { label: "Continue" }, layout: { align: "center" } };
    const r = validateSectionContent(content([text("a"), cont]));
    expect(codesOf(r)).toContain("invalid_placement");
    const msg = r.errors.find((e) => e.code === "invalid_placement" && e.path.endsWith(".layout"))?.message ?? "";
    expect(msg, "message names Quote Builder ownership, not the frame-scope wording").toMatch(/Quote Builder/);
    expect(msg).not.toMatch(/funnel-frame component/);
  });

  it("layout on AutoAdvanceButton is rejected — same ownership message", () => {
    const auto = { type: "AutoAdvanceButton", question_id: "auto", layout: { row: "r1", nudge_x: 10 } };
    const r = validateSectionContent(content([text("a", { row: "r1" }), auto]));
    expect(codesOf(r)).toContain("invalid_placement");
    const msg = r.errors.find((e) => e.code === "invalid_placement" && e.path.endsWith(".layout"))?.message ?? "";
    expect(msg).toMatch(/Quote Builder/);
  });

  it("even a bare empty layout ({}) is rejected on an excluded type (presence alone is the violation)", () => {
    const cont = { type: "ContinueButton", question_id: "cont", props: { label: "Continue" }, layout: {} };
    expect(codesOf(validateSectionContent(content([text("a"), cont])))).toContain("invalid_placement");
  });

  // C-13 (a row on the Button) and C-26 (Button fine-tune): ContinueButton also takes a row id and a nudge; it still
  // refuses an alignment, an out-of-range or fractional nudge and a malformed row id. AutoAdvanceButton takes nothing.
  it("keeps both buttons excluded from Studio placement; ContinueButton takes a width, a row (C-13) and a nudge (C-26)", () => {
    expect([...LEADGEN_PLACEMENT_EXCLUDED_TYPES].sort()).toEqual(["AutoAdvanceButton", "ContinueButton"]);
    const validateButton = (layout: Record<string, unknown>, type = "ContinueButton") =>
      validateSectionContent(content([text("a"), { type, question_id: "b", layout }]));

    for (const width of ["s", "m", "l", "full", { custom_px: 320 }]) {
      expect(validateButton({ width }).errors).toEqual([]);
    }
    for (const [width, path] of [
      ["xxl", "components[1].layout.width"],
      [320, "components[1].layout.width"],
      [{ custom_px: 100 }, "components[1].layout.width.custom_px"],
    ] as const) {
      expect(validateButton({ width }).errors).toEqual([
        expect.objectContaining({ code: "invalid_placement", path }),
      ]);
    }
    for (const placement of [{ row: "r1" }, { nudge_x: 4 }, { nudge_y: -48 }, { nudge_x: 48, nudge_y: 4 }]) {
      expect(validateButton(placement).errors).toEqual([]);
      expect(validateButton({ width: "m", ...placement }).errors).toEqual([]);
    }
    for (const placement of [{ align: "center" }, { nudge_x: 52 }, { nudge_y: 4.5 }, { nudge_x: "4" }, { row: "bad id!" }]) {
      expect(codesOf(validateButton(placement))).toContain("invalid_placement");
      expect(codesOf(validateButton({ width: "m", ...placement }))).toContain("invalid_placement");
    }
    for (const placement of [{ row: "r1" }, { nudge_x: 4 }]) {
      expect(codesOf(validateButton(placement, "AutoAdvanceButton"))).toContain("invalid_placement");
    }
    expect(codesOf(validateButton({ width: "m" }, "AutoAdvanceButton"))).toContain("invalid_placement");
  });
});
