// S6-a3 — the pure proposer: theme rules first, an exception only where a card breaks a rule.
// All fixtures are synthetic (made-up roles, cards and values).
//
// Planted violations (each must turn this file red):
//   1. Emit an exception for a card that matches the rule            -> test 1 red.
//   2. Emit rules/exceptions in the order a Map built from the input
//      happens to hold them (no final sort)                            -> test 2 red.
//   3. Always emit a "desktop" rule, even when 1280 equals 390         -> test 3 red.
//   4. Always keep the per-kind gap rule, never the pair-gap rules     -> test 4 red.
//   5. Stop dropping content / follow-on rows (only-in-*, pos.x.*,
//      part "content")                                                 -> test 5 red.
//   6. Emit a card-level exception when the card's elements disagree  -> test 1 red.
//   7. (a5) Adapter emits a key not in the shape (skip its shape check)
//      -> validateProposalV1 issues != []                              -> test 6 red.
//
// a3b: an exception may name the element (`item`, falling back to `el`) when one card's elements
// of a role need different values. c05's 9px row in test 2 now yields an element-level exception.
import { describe, expect, it } from "vitest";
import { toV1 } from "../src/admin/leadgen/looks-copy/adapt";
import { propose, stableStringify } from "../src/admin/leadgen/looks-copy/propose";
import { validateProposalV1 } from "../src/admin/leadgen/looks-copy/proposal-schema";
import type { LookShape, Observation } from "../src/admin/leadgen/looks-copy/types";

function row(o: Partial<Observation>): Observation {
  return {
    funnel: "f-demo",
    width: 390,
    origCard: "c01",
    oursCard: "c01",
    part: "part-x",
    el: "el-1",
    role: "part-x › title",
    prop: "type.size",
    orig: "12px",
    ours: "10px",
    ...o,
  };
}

const allVisible = { visible: () => true };

describe("S6-a3 propose: theme rules first, exceptions only where a card breaks a rule", () => {
  it("1. five cards share a gap and one differs -> one rule plus one exception for the differing card only", () => {
    const rows: Observation[] = ["c01", "c02", "c03", "c04", "c05"].map((c) =>
      row({ origCard: c, oursCard: c, role: "part-x › title (below label)", prop: "space.above", orig: "12px" }),
    );
    rows.push(row({ origCard: "c06", oursCard: "c06", role: "part-x › title (below label)", prop: "space.above", orig: "20px", ours: "10px" }));

    const p = propose(rows, allVisible);
    expect(p.rules).toEqual([
      { role: "part-x › title", prop: "space.above", value: "12px", width: "all", cards: 5, covered: 5, of: 6 },
    ]);
    expect(p.exceptions).toEqual([
      { card: "c06", role: "part-x › title", prop: "space.above", value: "20px", width: 390 },
    ]);

    // Known-invisible difference (orig != ours and not visible) -> no exception.
    const hidden = propose(rows, { visible: (r) => r.origCard !== "c06" });
    expect(hidden.exceptions).toEqual([]);

    // orig === ours is never "known-invisible": the rule would change it, so the exception stays.
    const same = rows.map((r) => (r.origCard === "c06" ? { ...r, ours: r.orig } : r));
    expect(propose(same, { visible: () => false }).exceptions).toEqual([
      { card: "c06", role: "part-x › title", prop: "space.above", value: "20px", width: 390 },
    ]);

    // a3b: c07 has two elements of the role, one on the rule and one off -> one exception naming that element.
    // c08's two elements both differ with the same value -> one card-level exception, no item.
    const els: Observation[] = ["c01", "c02", "c03"].map((c) => row({ origCard: c, oursCard: c, orig: "16px" }));
    els.push(row({ origCard: "c07", oursCard: "c07", el: "el-1", item: "Hello", orig: "16px" }));
    els.push(row({ origCard: "c07", oursCard: "c07", el: "el-2", item: "Small print", orig: "9px" }));
    els.push(row({ origCard: "c08", oursCard: "c08", el: "el-1", item: "Hello", orig: "22px" }));
    els.push(row({ origCard: "c08", oursCard: "c08", el: "el-2", item: "Small print", orig: "22px" }));
    const pe = propose(els, allVisible);
    expect(pe.rules).toEqual([
      { role: "part-x › title", prop: "type.size", value: "16px", width: "all", cards: 4, covered: 4, of: 7 },
    ]);
    expect(pe.exceptions).toEqual([
      { card: "c07", role: "part-x › title", prop: "type.size", value: "9px", width: 390, item: "Small print" },
      { card: "c08", role: "part-x › title", prop: "type.size", value: "22px", width: 390 },
    ]);
    expect(pe.exceptions[1]).not.toHaveProperty("item");
  });

  it("2. the same rows in two different orders give byte-identical output", () => {
    const rows: Observation[] = [];
    for (const w of [390, 1280]) {
      for (const c of ["c01", "c02", "c03", "c04"]) {
        rows.push(row({ width: w, origCard: c, role: "part-z › title", prop: "type.size", orig: w === 390 ? "18px" : "24px" }));
        rows.push(row({ width: w, origCard: c, role: "part-a › body", prop: "type.weight", orig: c === "c04" ? "700" : "400" }));
        rows.push(row({ width: w, origCard: c, role: "part-m › note (below title)", prop: "space.above", orig: c === "c02" ? "9px" : "10px" }));
      }
    }
    // A card whose own rows tie (one "10px", one "9px") takes the smallest string.
    rows.push(row({ origCard: "c05", role: "part-m › note (below title)", prop: "space.above", orig: "9px" }));
    rows.push(row({ origCard: "c05", role: "part-m › note (below title)", prop: "space.above", orig: "10px" }));

    const a = propose(rows, allVisible);
    const b = propose([...rows].reverse(), allVisible);

    expect(stableStringify(b)).toBe(stableStringify(a));
    expect(a.rules.map((r) => `${r.role}|${r.prop}|${r.width}`)).toEqual([
      "part-a › body|type.weight|all",
      "part-m › note|space.above|all",
      "part-z › title|type.size|all",
      "part-z › title|type.size|desktop",
    ]);
    expect(a.exceptions.map((e) => `${e.role}|${e.card}|${e.width}`)).toEqual([
      "part-a › body|c04|390",
      "part-a › body|c04|1280",
      "part-m › note|c02|390",
      "part-m › note|c05|390",
      "part-m › note|c02|1280",
    ]);
    expect(a.exceptions.find((e) => e.card === "c05")).toEqual({
      card: "c05", role: "part-m › note", prop: "space.above", value: "9px", width: 390, item: "el-1",
    });
    expect(stableStringify({ b: 1, a: { d: [{ z: 1, y: 2 }], c: "x" } })).toBe('{"a":{"c":"x","d":[{"y":2,"z":1}]},"b":1}');
  });

  it("3. a desktop value appears only when 1280 differs from 390", () => {
    const cards = ["c01", "c02", "c03"];
    // (a) same value at both widths -> one "all" rule, counts summed over widths.
    const same = [390, 1280].flatMap((w) => cards.map((c) => row({ width: w, origCard: c, orig: "18px" })));
    expect(propose(same, allVisible)).toEqual({
      rules: [{ role: "part-x › title", prop: "type.size", value: "18px", width: "all", cards: 6, covered: 6, of: 6 }],
      exceptions: [],
    });

    // (b) different values -> "all" (phone value) + "desktop" (widest value); a card off the desktop rule is an exception at 1280.
    const diff = [
      ...cards.map((c) => row({ width: 390, origCard: c, orig: "18px" })),
      ...cards.map((c) => row({ width: 1280, origCard: c, orig: "24px" })),
      row({ width: 1280, origCard: "c04", orig: "18px" }),
    ];
    expect(propose(diff, allVisible)).toEqual({
      rules: [
        { role: "part-x › title", prop: "type.size", value: "18px", width: "all", cards: 3, covered: 3, of: 3 },
        { role: "part-x › title", prop: "type.size", value: "24px", width: "desktop", cards: 3, covered: 3, of: 4 },
      ],
      exceptions: [{ card: "c04", role: "part-x › title", prop: "type.size", value: "18px", width: 1280 }],
    });
  });

  it("4. pair-gap rules beat the per-kind rule when they cover more; per-kind is kept when they cover no more", () => {
    const gap = (card: string, kind: string, orig: string) =>
      row({ origCard: card, role: `part-y › body (below ${kind})`, prop: "space.above", orig });
    // Gaps differ by the preceding kind: 8px after a title, 24px after an image.
    const byKind = ["c01", "c02", "c03"].flatMap((c) => [gap(c, "title", "8px"), gap(c, "image", "24px")]);
    byKind.push(gap("c04", "title", "12px"));
    expect(propose(byKind, allVisible)).toEqual({
      rules: [
        { role: "part-y › body", prop: "space.above_after.image", value: "24px", width: "all", cards: 3, covered: 3, of: 3 },
        { role: "part-y › body", prop: "space.above_after.title", value: "8px", width: "all", cards: 3, covered: 3, of: 4 },
      ],
      exceptions: [{ card: "c04", role: "part-y › body", prop: "space.above_after.title", value: "12px", width: 390 }],
    });

    // One gap regardless of kind: pair rules cover the same rows -> the single per-kind rule is kept.
    const flat = ["c01", "c02", "c03"].flatMap((c) => [gap(c, "title", "16px"), gap(c, "image", "16px")]);
    expect(propose(flat, allVisible)).toEqual({
      rules: [{ role: "part-y › body", prop: "space.above", value: "16px", width: "all", cards: 3, covered: 6, of: 6 }],
      exceptions: [],
    });
  });

  it("5. content and follow-on rows never become rules or exceptions", () => {
    const noise: Observation[] = ["c01", "c02", "c03"].flatMap((c) => [
      row({ origCard: c, role: "part-x › badge", prop: "only-in-orig", orig: "shown", ours: "" }),
      row({ origCard: c, role: "part-x › badge", prop: "only-in-ours", orig: "", ours: "shown" }),
      row({ origCard: c, role: "part-x › title", prop: "pos.x.left", orig: c === "c03" ? "40px" : "20px" }),
      row({ origCard: c, part: "content", role: "part-x › title", prop: "type.size", orig: c === "c03" ? "30px" : "99px" }),
    ]);
    expect(propose(noise, allVisible)).toEqual({ rules: [], exceptions: [] });

    const real = ["c01", "c02", "c03"].map((c) => row({ origCard: c, orig: "14px" }));
    expect(propose([...noise, ...real], allVisible)).toEqual({
      rules: [{ role: "part-x › title", prop: "type.size", value: "14px", width: "all", cards: 3, covered: 3, of: 3 }],
      exceptions: [],
    });
  });

  it("6. every emitted key exists in the look shape", () => {
    // A mini shape in the same JSON form as look-shape.v1.json; it has no text.letter_spacing on purpose.
    const shape: LookShape = {
      values: {
        "text.size": { px: [6, 200] },
        "text.colour": "colour",
        "box.fill.colour": "colour",
        "box.corners.all": { px: [0, 999] },
        "place.above": { px: [-400, 400] },
        "place.above_after.<role>": { px: [-400, 400] },
      },
      states: { names: ["picked"], values: { fill: "colour" } },
      motion: { phases: ["in"], values: { type: { enum: ["none", "fade", "slide"] }, distance: { px: [-400, 400] }, delay_ms: { int: [0, 10000] }, duration_ms: { int: [0, 5000] } } },
      roles: [{ id: "headline" }, { id: "answer_card" }, { id: "answer_text" }],
      desktop: { suffix: "@desktop" },
      colour_roles: ["brand_primary"],
    };
    const at = (s: string, i: number) => ({ section: s, partType: "part-demo", partIndex: i });
    const rows: Observation[] = [];
    for (const w of [390, 1280])
      for (const c of ["c01", "c02", "c03", "c04"]) {
        const odd = c === "c04" && w === 390;
        rows.push(row({ width: w, origCard: c, oursCard: c, role: "part-h › headline", prop: "text.size", orig: odd ? "20px" : w === 390 ? "24px" : "32px", ...(c === "c04" ? at("s-4", 0) : {}) }));
        rows.push(row({ width: w, origCard: c, oursCard: c, role: "part-h › headline", prop: "text.letter-spacing", orig: "0.5px" }));
        rows.push(row({ width: w, origCard: c, oursCard: c, role: "part-a › answer card+text", prop: "box.fill", orig: "#ffffff" }));
        rows.push(row({ width: w, origCard: c, oursCard: c, role: "part-a › answer card+text", prop: "text.colour", orig: c === "c03" ? "#222222" : "#111111" }));
        rows.push(row({ width: w, origCard: c, oursCard: c, role: "part-a › answer card+text (below headline)", prop: "space.above", orig: "16px" }));
        rows.push(row({ width: w, origCard: c, oursCard: c, role: "part-a › answer card+text (below answer card+text)", prop: "space.above", orig: "8px" }));
        rows.push(row({ width: w, origCard: c, oursCard: c, role: "part-a › answer card+text", prop: "state.picked.fill", orig: "#ff0000@0.5", state: "picked" }));
        rows.push(row({ width: w, origCard: c, oursCard: c, role: "part-a › answer card+text", prop: "motion.enter", orig: "fade-in slide 16px 0→400ms" }));
      }
    const p = propose(rows, allVisible);
    const v1 = toV1(p, rows, { funnel: "f-demo", shape });

    expect(validateProposalV1(v1, shape)).toEqual([]);
    expect(v1.theme).toEqual({
      answer_card: {
        "box.fill.colour": "#FFFFFF",
        "motion.in.delay_ms": 0, "motion.in.distance": 16, "motion.in.duration_ms": 400, "motion.in.type": "slide",
        "place.above_after.answer_card": 8,
        "place.above_after.headline": 16,
        "state.picked.fill": "#FF000080",
      },
      answer_text: { "text.colour": "#111111" },
      headline: { "text.size": 24, "text.size@desktop": 32 },
    });
    // c04's phone exception becomes a part look; its desktop target (the 32px rule) differs, so key@desktop too.
    expect(v1.parts).toEqual([
      { card: "c04", section: "s-4", partType: "part-demo", partIndex: 0, role: "headline", key: "text.size", value: 20 },
      { card: "c04", section: "s-4", partType: "part-demo", partIndex: 0, role: "headline", key: "text.size@desktop", value: 32 },
    ]);
    // A measured prop whose key the shape lacks -> unmapped, never in theme; an exception with no located part -> unmapped.
    expect(v1.unmapped).toEqual([
      { role: "part-a › answer card+text", prop: "text.colour", value: "#222222", where: "exception", reason: "part not located", n: 2 },
      { role: "part-h › headline", prop: "text.letter-spacing", value: "0.5px", where: "rule", reason: "key not in shape: text.letter_spacing", n: 1 },
    ]);
    expect(v1.counts).toEqual({ rules: 9, exceptions: 3, themeKeys: 11, partKeys: 2, unmapped: 3 });

    // Same rows in another order -> byte-identical; filters keep only what was asked.
    expect(stableStringify(toV1(propose([...rows].reverse(), allVisible), [...rows].reverse(), { funnel: "f-demo", shape }))).toBe(stableStringify(v1));
    const only = toV1(p, rows, { funnel: "f-demo", shape, roles: ["headline"], rulesOnly: true });
    expect(Object.keys(only.theme)).toEqual(["headline"]);
    expect(only.parts).toEqual([]);

    // The validator itself refuses keys, roles and values outside the shape.
    const bad = { ...v1, theme: { ...v1.theme, headline: { "text.letter_spacing": 1, "text.size": 3 }, dyn: { "text.size": 12 } } };
    expect(validateProposalV1(bad, shape)).toEqual([
      "theme: key not in shape: text.letter_spacing",
      'theme: headline.text.size = 3: not whole pixels in range',
      "theme: forbidden role name: dyn",
    ]);
  });
});
