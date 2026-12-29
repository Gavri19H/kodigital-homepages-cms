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
//   8. (G1 r2) Drop the box.* few-cards check (a box measured on a minority of the role's cards becomes a rule) -> test 7 red.
//   9. (G1 r2) Treat a prop measured only at the widest width as "all" -> test 8 red.
//  10. (G1 r2) Round text.size to whole pixels -> test 9 red.
//  11. (G1 r2) Stop copying a card's picked text colour to the words (answer_text) -> test 9 red.
//  12. (G1 r2) Let a desktop rule of a smaller measured role set the key@desktop -> test 9 red.
//  13. (G1 r2) Measure gaps from each text instead of its own drawing box (a card around its icon and words) -> test 10 red.
//  14. (X30) Keep the bottom padding of a role that draws nothing on its bottom side -> test 11 red.
//  15. (X30) Measure a non-drawing text's gap from its box bottom instead of its content bottom -> test 11 red.
//  16. (gaps) Take the previous element by top instead of the nearest one above that overlaps sideways -> test 12 red.
//  17. (gaps) Leave pictures out of the endpoints -> test 12 red.
//  18. (gaps) Drop the desktop column side padding -> test 12 red.
//  20. (G1 r2) Leave emoji answer icons without a size (image icons of other cards then set it) -> test 13 red.
//  22. (G1 r2) Store the gap between two elements of one frame region (bar below its labels) -> test 14 red.
//  23. (G1 r2, S0) Drop the row check: children overlapping in height read as a stack (no inner rows) -> test 15 red.
//  24. (G1 r2, S0) Store the row's gap as the vertical gap (negative) or skip alignment -> test 15 red.
//  25. (G1 r2, S0) Drop the frame band's "no box" row (our default band fill stays) -> test 15 red.
//  26. (S0, X29 class) Store a bare band's fill as the colour behind it instead of clear #00000000 -> test 15 red.
//  27. (X33, S2) Map every progress label text value onto the band (colour, size … that do not reach the labels) -> tests 15, 16 red.
//  28. (X34) Read one full-width bar under a step as a track (a completed step's fill) -> test 16 red.
//  29. (X34) Take the upcoming label colour from any step without a bar (a step just started) -> test 16 red.
//  30. (X34) Map progress label colour/size/case/spacing onto the band instead of progress_label -> test 16 red.
//  31. (G1 r4) Skip a full-width band that draws nothing (no padding, no place) -> test 17 red.
//  32. (G1 r4) Let the phone "no box" row own the band fill at desktop too (the measured desktop fill is dropped) -> test 17 red.
//  33. (G1 r4) Measure the Back-to-first-step gap from the label's right edge (or skip it) -> test 17 red.
//  34. (X42) Zero the bottom padding of a role with a fixed height -> test 18 red.
//  35. (X42) Measure the gap after a frame band element from the element, not the band's bottom edge -> test 18 red.
//  39. (X45) Measure line height in px again / with a px tolerance -> test 20 red.
//  40. (X45) Let a line-height rule that covers under half its rows own a shared key -> test 20 red.
//  41. (X46) Drop the progress label's line height (no key) -> test 20 red.
//  42. (X47) Store a page fact the shape does not allow (or drop it silently) -> test 21 red.
//  43. (answer cards) Take measured values from the locate-only capture (a value changes) -> test 22 red.
//  44. (answer cards) Let the locate-only capture overwrite a location a row already has, or complete a section with another section's part -> test 22 red.
//  48. (answer cards) Skip rows that have a section but no part type (old captures without part-type marks) -> test 22 red.
//  49. (answer types) Write the other question type's value into the theme (the owner overwritten) -> test 23 red.
//  50. (answer cards r2) Compare a card with its own role's rule instead of the value the page draws -> tests 23, 25 red.
//  51. (answer types) Emit the type's keys on a card that is not listed -> test 23 red.
//  52. (answer types) Give the type value to every card of the type, whatever it measured (a card's own value overwritten) -> test 23 red.
//  53. (answer types) Leave a part's words on the theme's picked text colour when the part's card has its own -> test 23 red.
//  54. (answer cards r2) Match "lg-card" as a word (it then also matches lg-card-title) -> test 24 red.
//  55. (answer cards r2) Treat any other text of an answer part as the answer words (a sub-line) -> test 24 red.
//  56. (answer cards r2) Take a part key's desktop value from its role's own rule, not the value the page draws -> test 25 red.
//  57. (answer cards r2) Store a desktop-only difference as a key without @desktop (the phone changes too) -> test 25 red.
//  58. (answer cards r2) Let a box measured on under half of a v1 role's cards set the theme (one kind's band on every answer's words) -> test 25 red.
//  59. (answer cards r2) Store an emoji inside an answer button (lg-l2-media) on answer_picture again -> test 24 red.
//  60. (answer cards r2) Leave a listed card's value to propose's exceptions only (a difference the old build hid stays on the theme value) -> test 25 red.
//  61. (answer cards r2) Store an element's own value as a part key (the save step folds a part's elements into one value) -> test 23 red.
//  62. (answer cards r2) Emit any proposal the apply tool's dry run refuses (an element's own value as a part key) -> test 26 red.
//  63. (answer cards r3) Leave the minimum height out when a height is stored -> test 27 red.
//  64. (answer cards r3) Store the minimum height with another value than the height (e.g. 0) -> test 27 red.
//  65. (answer cards r3) List a layered shadow again even when only one layer draws -> test 27 red.
//  66. (answer cards r3) Take a layered shadow's first layer instead of its visible one -> test 27 red.
//  67. (answer cards r3) Emit a height key the save step refuses (the minimum height as text) -> test 27 red.
//  68. (answer cards r3) Store a card's value that is written differently but draws the same as the theme -> test 27 red.
//  69. (answer cards r3, S0) A save that clears a part's old style field with no equal look key ('no border' dropped)
//      -> test 28's after-apply check names box.border.style (planted in the test through the save request).
//  70. (answer cards r4, B1) A clear border with a width back to "none" -> test 29 red.
//  71. (answer cards r4, B2) Leave out the state twin of a part's own base key -> test 29 red.
//  72. (answer cards r4, B2) Give the state twin the part's base value instead of the picked one -> test 29 red.
//  73. (answer cards r4, B3) List a picked scale again -> test 29 red.
//  74. (answer cards r4, B4) Measure a card's box only around its words -> test 30 red.
//  75. (answer cards r4, B5') Leave pictures unpaired when the whole list sits lower on one page -> test 30 red.
//  76. (answer cards r4, B6) Store a slide measured in 0 ms (a jump) as an entrance -> test 30 red.
//  77. (answer cards r4, B6) Store a slide the whole list shares (a block shift) as an entrance -> test 30 red.
//  78. (answer cards r4, B5') Pair left-over pictures by total count instead of kind by kind -> test 30 red.
//  79. (X61 c) Measure the picked look only on the box around the words, not on the answer card's own box -> test 31 red.
//  80. (X61 c) Store nothing for a picked look with no transform (so another type's scale becomes the theme's) -> test 31 red.
//  81. (X61 d) Leave a part's old field that beats a theme key in place (no part key with the theme value) -> test 32 red.
//  45. (answer cards) Fill a location from a locate row of another original card (match by role and item only) -> test 22 red.
//  46. (answer cards) Key the lookup by our card number instead of the original's (numbering shifts) -> test 22 red.
//  47. (answer cards) Key the lookup by the role (a capture without part-type marks names the part differently) -> test 22 red.
//
// a3b: an exception may name the element (`item`, falling back to `el`) when one card's elements
// of a role need different values. c05's 9px row in test 2 now yields an element-level exception.
import { describe, expect, it } from "vitest";
import { bottomPadToGap, TABLE, toV1 } from "../src/admin/leadgen/looks-copy/adapt";
import { planProposal } from "../src/admin/leadgen/looks-copy/save-plan";
import { applyProposal, lookSaveBuilder } from "../scripts/looks-copy/apply-proposal";
import { ADMIN, FUNNEL, SEC, routerFetch, seed } from "./helpers/dyn-look-s6-apply";
import { propose, stableStringify } from "../src/admin/leadgen/looks-copy/propose";
import { validateProposalV1 } from "../src/admin/leadgen/looks-copy/proposal-schema";
import type { LookShape, Observation, ProposalV1 } from "../src/admin/leadgen/looks-copy/types";
import { fillLocations, observePair } from "../scripts/looks-copy/observe";
import { roleOf } from "../scripts/looks-copy/roles";
import { ROLE_FILES } from "../src/public/leadgen/look/roles/index";
import { effectiveLook, lookSources } from "../src/public/leadgen/look/index";
import { MAP_ROWS } from "../src/public/leadgen/look/map/index";
import type { Inv, InvRow } from "../scripts/looks-copy/types";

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
      'theme: headline.text.size = 3: not a pixel step in range',
      "theme: forbidden role name: dyn",
    ]);
  });
  // ---- G1 round 2: each fix is a class rule, proven on synthetic rows (no capture data in the repo) ----
  const mini: LookShape = {
    values: {
      "text.size": { px: [6, 200], step: 0.5 },
      "text.colour": "colour",
      "box.fill.colour": "colour",
      "box.pad.top": { px: [0, 400] }, "box.pad.right": { px: [0, 400] }, "box.pad.bottom": { px: [0, 400] }, "box.pad.left": { px: [0, 400] },
      "size.width": { px: [0, 2000], stored: "<n>px" },
      "place.above_after.<role>": { px: [-400, 400] },
    },
    states: { names: ["picked"], values: { fill: "colour", text_colour: "colour" } },
    motion: { phases: ["in"], values: {} },
    roles: [{ id: "answer_card" }, { id: "answer_text" }, { id: "progress_row" }],
    desktop: { suffix: "@desktop" },
    colour_roles: [],
  } as unknown as LookShape;
  it.each(["button", "info card"])("applies measured gaps to the %s box only", kind => {
    const rows = [kind, kind + " text"].map(el => row({ role: "part-x › " + el + " (below headline)", prop: "space.above", orig: "12px" }));
    const id = kind.replace(" ", "_");
    const shape = { ...mini, values: { ...mini.values, "place.above": { px: [-400, 400] } },
      roles: [{ id }, { id: id + "_text" }, { id: "headline" }] };
    const { theme } = toV1(propose(rows, allVisible), rows, { funnel: "f-demo", shape });
    expect(theme[id]).toBeDefined();
    expect(theme[id + "_text"]).toBeUndefined();
  });
  const cards = ["c01", "c02", "c03", "c04", "c05"];

  it("7. a box measured on fewer than half of a role's cards is no theme rule; those cards keep it as exceptions", () => {
    const rows: Observation[] = [];
    for (const c of cards) {
      rows.push(row({ origCard: c, oursCard: c, role: "part-a › answer text", prop: "text.size", orig: "14px" }));
      if (c === "c01") rows.push(row({ origCard: c, oursCard: c, role: "part-a › answer text", prop: "box.padding", orig: "8/12/8/12" }));
      if (c !== "c05") rows.push(row({ origCard: c, oursCard: c, role: "part-a › answer card", prop: "box.fill", orig: "#ffffff" }));
    }
    const p = propose(rows, allVisible);
    expect(p.rules.filter((r) => r.prop.startsWith("box.")).map((r) => `${r.role} ${r.prop} ${r.value}`)).toEqual(["part-a › answer card box.fill #ffffff"]);
    expect(p.exceptions).toEqual([{ card: "c01", role: "part-a › answer text", prop: "box.padding", value: "8/12/8/12", width: 390 }]);
  });

  it("8. a value measured only at the widest width becomes a desktop rule, never the phone key", () => {
    const rows: Observation[] = [];
    for (const c of cards) {
      rows.push(row({ width: 390, origCard: c, oursCard: c, role: "theme-progress › progress label", prop: "text.size", orig: "10px" }));
      rows.push(row({ width: 1280, origCard: c, oursCard: c, role: "theme-progress › progress label", prop: "text.size", orig: "10px" }));
      rows.push(row({ width: 1280, origCard: c, oursCard: c, role: "theme-progress › progress row", prop: "box.width", orig: "430px" }));
    }
    const p = propose(rows, allVisible);
    expect(p.rules.map((r) => `${r.role} ${r.prop} ${r.width}`)).toEqual([
      "theme-progress › progress label text.size all",
      "theme-progress › progress row box.width desktop",
    ]);
  });

  it("9. half-pixel text sizes stay; a card's picked words colour reaches the words; a smaller role never sets another's key@desktop", () => {
    const rows: Observation[] = [];
    for (const w of [390, 1280])
      for (const c of cards) {
        rows.push(row({ width: w, origCard: c, oursCard: c, role: "part-a › answer text", prop: "text.size", orig: "14.5px" }));
        rows.push(row({ width: w, origCard: c, oursCard: c, role: "part-a › answer card", prop: "box.fill", orig: "#ffffff" }));
        rows.push(row({ width: w, origCard: c, oursCard: c, role: "part-a › answer card", prop: "state.picked.text", orig: "#ffffff", state: "picked" }));
        // a chip-like card+text seen on one card, only at 1280: smaller role, same v1 key answer_card.box.fill.colour
        if (w === 1280 && c === "c01") rows.push(row({ width: w, origCard: c, oursCard: c, role: "part-b › answer card+text", prop: "box.fill", orig: "#0f1f3d" }));
      }
    const v1 = toV1(propose(rows, allVisible), rows, { funnel: "f-demo", shape: mini });
    expect(v1.theme["answer_text"]).toEqual({ "text.size": 14.5, "state.picked.text_colour": "#FFFFFF" });
    expect(v1.theme["answer_card"]).toEqual({ "box.fill.colour": "#FFFFFF", "state.picked.text_colour": "#FFFFFF" });
    expect(v1.unmapped.map((u) => u.reason)).toContain("answer_card.box.fill.colour is set from another measurement (part-a › answer card box.fill)");
  });

  it("10. the icon and the words inside one answer card are placed by their card: gaps run card to card", () => {
    const inv = (rows: InvRow[]): Inv => ({ iw: 390, ih: 800, sw: 390, sh: 800, htmlBg: "#fff", bodyBg: "#fff", rows });
    const r = (o: Partial<InvRow> & { box: InvRow["box"] }): InvRow => ({ tag: "div", ...o });
    const ours = inv([
      r({ tag: "h1", box: [20, 100, 350, 30], t: "Question", da: "data-component-type=QuestionHeadline" }),
      ...[0, 1].flatMap((i) => [
        r({ tag: "button", box: [20, 150 + i * 80, 350, 68], lc: "lg-card", anc: "data-component-type=IconCardAnswerGrid", bg: "#FFFFFF", b: "2/2/2/2 solid #0F1F3D@0.08" }),
        r({ tag: "span", box: [38, 168 + i * 80, 32, 32], lc: "lg-card-icon", anc: "lg-card data-component-type=IconCardAnswerGrid", t: i ? "🚶" : "💻" }),
        r({ tag: "b", box: [82, 173 + i * 80, 270, 22], anc: "lg-card data-component-type=IconCardAnswerGrid", t: i ? "Answer B" : "Answer A" }),
      ]),
    ]);
    const orig = inv([
      r({ tag: "h1", box: [20, 100, 350, 30], t: "Question" }),
      ...[0, 1].flatMap((i) => [
        r({ tag: "button", box: [20, 150 + i * 80, 350, 68], bg: "#FFFFFF", b: "2/2/2/2 solid #0F1F3D@0.08" }),
        r({ tag: "span", box: [38, 168 + i * 80, 32, 32], t: i ? "🚶" : "💻" }),
        r({ tag: "b", box: [82, 173 + i * 80, 270, 22], t: i ? "Answer B" : "Answer A" }),
      ]),
    ]);
    const gaps = observePair({ n: "c01", key: "k", inv: orig }, { n: "c01", key: "k", inv: ours }, 390)
      .filter((x) => x.prop === "space.above").map((x) => `${x.role} ${x.orig}`);
    expect(gaps).toEqual(["part-choice › answer card (below headline) 20px", "part-choice › answer card (below answer card) 12px"]);
  });
  it("11. X30: bottom padding of a role that draws nothing at its bottom belongs to the gap below (stored 0)", () => {
    const theme: Record<string, Record<string, string | number | boolean>> = {
      page: { "box.fill.colour": "#FFFFFF", "box.fill.colour@desktop": "#EDF4FB" },
      column: { "box.fill.colour@desktop": "#FFFFFF" },
      // container around its labels; fill equals the column behind it -> invisible; gap below already holds the padding
      bar: { "box.fill.colour@desktop": "#FFFFFF", "box.border.style@desktop": "none", "box.pad.bottom@desktop": 12 },
      // a text that is itself a gap endpoint with a transparent padded box -> padding moves onto the gaps after it
      note: { "box.fill.colour": "#00000000", "box.pad.bottom": 8 },
      // draws a fill -> keeps its padding
      card: { "box.fill.colour": "#0F1F3D", "box.pad.bottom": 16 },
      title: { "place.above_after.bar": 52, "place.above_after.note": 20, "place.above_after.note@desktop": 30, "place.above_after.card": 10 },
    };
    bottomPadToGap(theme as never, "@desktop");
    expect(theme["bar"]).toEqual({ "box.fill.colour@desktop": "#FFFFFF", "box.border.style@desktop": "none", "box.pad.bottom": 0 });
    expect(theme["note"]).toEqual({ "box.fill.colour": "#00000000", "box.pad.bottom": 0 });
    expect(theme["card"]).toEqual({ "box.fill.colour": "#0F1F3D", "box.pad.bottom": 16 });
    // the gaps are already measured to hold that space (see below), so they stay as measured
    expect(theme["title"]).toEqual({ "place.above_after.bar": 52, "place.above_after.note": 20, "place.above_after.note@desktop": 30, "place.above_after.card": 10 });
    // observe: a plain text whose box has 8 px bottom padding and draws nothing ends at its content, so the gap holds the 8 px
    const inv = (rows: InvRow[]): Inv => ({ iw: 390, ih: 800, sw: 390, sh: 800, htmlBg: "#fff", bodyBg: "#fff", rows });
    const two = (pad: string) => inv([
      { tag: "p", box: [20, 100, 350, 30], t: "A note", pad, da: "data-component-type=TextBlock" },
      { tag: "h1", box: [20, 150, 350, 30], t: "Question", da: "data-component-type=QuestionHeadline" },
    ]);
    const gap = observePair({ n: "c01", key: "k", inv: two("0/0/8/0") }, { n: "c01", key: "k", inv: two("0/0/8/0") }, 390).find((x) => x.prop === "space.above");
    expect(gap?.orig).toBe("28px");
    // and toV1 runs it: a progress row measured with padding but no fill, border or shadow stores bottom padding 0
    const rows = cards.flatMap((c) => [390, 1280].map((w) => row({ width: w, origCard: c, oursCard: c, role: "theme-progress › progress row", prop: "box.padding", orig: "14/20/12/20" })));
    expect(toV1(propose(rows, allVisible), rows, { funnel: "f-demo", shape: mini }).theme["progress_row"]).toEqual({ "box.pad.top": 14, "box.pad.right": 20, "box.pad.bottom": 0, "box.pad.left": 20 });
  });
  it("12. gaps run from the nearest element above that overlaps sideways; pictures count; desktop column side padding", () => {
    const page = (w: number, rows: InvRow[]): Inv => ({ iw: w, ih: 800, sw: w, sh: 800, htmlBg: "#EDF4FB", bodyBg: "#EDF4FB", rows });
    const rows = (dx: number): InvRow[] => [
      { tag: "main", box: [dx, 0, 430, 800], bg: "#FFFFFF" },
      { tag: "h1", box: [dx + 20, 40, 390, 30], t: "Question", da: "data-component-type=QuestionHeadline" },
      { tag: "img", box: [dx + 20, 90, 120, 80], da: "data-component-type=ImageBlock" },
      // two side-by-side texts below the picture: the right one is not below the left one
      { tag: "p", box: [dx + 20, 190, 180, 20], t: "Left words", da: "data-component-type=TextBlock" },
      { tag: "p", box: [dx + 230, 195, 160, 20], t: "Right words", da: "data-component-type=TextBlock" },
    ];
    const at = observePair({ n: "c01", key: "k", inv: page(1280, rows(425)) }, { n: "c01", key: "k", inv: page(1280, rows(425)) }, 1280);
    expect(at.filter((x) => x.prop === "space.above").map((x) => `${x.el} < ${/\(below (.+)\)/.exec(x.role)?.[1]} ${x.orig}`)).toEqual([
      "picture < headline 20px", "body text < picture 20px", "body text < headline 125px",
    ]);
    expect(at.find((x) => x.prop === "column.padding-x")?.orig).toBe("20/20");
  });
  it("13. an emoji answer icon's size is its line box", () => {
    const inv = (rows: InvRow[]): Inv => ({ iw: 390, ih: 800, sw: 390, sh: 800, htmlBg: "#fff", bodyBg: "#fff", rows });
    const card: InvRow[] = ([
      { tag: "button", box: [20, 150, 350, 68], lc: "lg-card", anc: "grid", bg: "#FFFFFF", b: "2/2/2/2 solid #0F1F3D@0.08" },
      { tag: "span", box: [38, 168, 32, 32], lc: "lg-card-icon", anc: "lg-card < grid", t: "💻", da: "" },
      { tag: "b", box: [82, 173, 270, 22], anc: "lg-card < grid", t: "Words" },
    ] as InvRow[]).map((r) => ({ ...r, anc: r.anc + " data-component-type=IconCardAnswerGrid" }));
    const size = observePair({ n: "c01", key: "k", inv: inv(card) }, { n: "c01", key: "k", inv: inv(card) }, 390).find((x) => x.prop === "picture.size");
    expect(size && `${size.role} ${size.orig}`).toBe("part-choice › answer icon/picture 32x32");
  });
  it("14. the layout inside one frame region is never a stored gap, except the label-to-bar gap of the progress track (X34)", () => {
    const inv = (rows: InvRow[]): Inv => ({ iw: 390, ih: 800, sw: 390, sh: 800, htmlBg: "#fff", bodyBg: "#fff", rows });
    const frame: InvRow[] = [
      { tag: "div", box: [68, 35, 94, 16], t: "Step One", anc: "lg-progress < lg-frame-region.lg-frame-progress" },
      { tag: "div", box: [68, 57, 94, 5], bg: "#DDE9F5", anc: "lg-progress < lg-frame-region.lg-frame-progress" },
      { tag: "h1", box: [20, 103, 350, 30], t: "Question", da: "data-component-type=QuestionHeadline", anc: "lg-question-card" },
    ];
    const gaps = observePair({ n: "c01", key: "k", inv: inv(frame) }, { n: "c01", key: "k", inv: inv(frame) }, 390).filter((x) => x.prop === "space.above");
    expect(gaps.map((x) => `${x.role} ${x.orig}`)).toEqual(["theme-progress › progress track 6px", "part-headline › headline (below progress row) 41px"]);
  });
  it("15. children side by side in one box are a row (centred, sideways gap); a frame band the original leaves bare stores no fill", () => {
    const inv = (rows: InvRow[]): Inv => ({ iw: 390, ih: 800, sw: 390, sh: 800, htmlBg: "#fff", bodyBg: "#fff", rows });
    const r = (o: Partial<InvRow> & { box: InvRow["box"] }): InvRow => ({ tag: "div", ...o });
    const card = (iconY: number, wordsX: number, wordsY: number) => inv([
      r({ tag: "div", box: [0, 16, 390, 62], da: "data-frame-region=progress", lc: "lg-frame-region lg-frame-progress" }),
      r({ tag: "div", box: [68, 35, 94, 16], t: "Step One", anc: "lg-progress < lg-frame-region.lg-frame-progress" }),
      r({ tag: "h1", box: [20, 100, 350, 30], t: "Question", da: "data-component-type=QuestionHeadline" }),
      r({ tag: "button", box: [20, 150, 350, 68], lc: "lg-card", anc: "data-component-type=IconCardAnswerGrid", bg: "#FFFFFF", b: "2/2/2/2 solid #0F1F3D@0.08" }),
      r({ tag: "span", box: [38, iconY, 32, 32], lc: "lg-card-icon", anc: "lg-card data-component-type=IconCardAnswerGrid", t: "💻" }),
      r({ tag: "b", box: [wordsX, wordsY, 200, 22], anc: "lg-card data-component-type=IconCardAnswerGrid", t: "Answer A" }),
    ]);
    const obs = (o: Inv) => observePair({ n: "c01", key: "k", inv: o }, { n: "c01", key: "k", inv: card(158, 38, 196) }, 390);
    const inner = (o: Inv) => obs(o).filter((x) => x.prop.startsWith("inner.")).map((x) => `${x.role} ${x.prop} ${x.orig}`);
    // icon centre 184 = words centre 184, words start 12 px right of the icon
    expect(inner(card(168, 82, 173))).toEqual(["part-choice › answer card inner.layout row", "part-choice › answer card inner.align center", "part-choice › answer card inner.gap 12px"]);
    // icon above the words: a stack (the default), nothing stored and no negative gap anywhere
    expect(inner(card(158, 38, 196))).toEqual([]);
    expect(obs(card(168, 82, 173)).filter((x) => x.prop === "space.above" && parseFloat(String(x.orig)) < 0)).toEqual([]);
    // the band around the progress labels: no box on the original -> a "no box" row named after the band
    expect(obs(card(168, 82, 173)).filter((x) => x.prop === "box.presence").map((x) => `${x.role.split(" › ")[0]} ${x.orig}`)).toContain("theme-progress no box");
    const shape: LookShape = { ...mini, values: { ...mini.values, "place.layout": { enum: ["stack", "row", "grid"] }, "place.align": { enum: ["start", "center", "end", "stretch"] }, "place.gap": { px: [0, 400] }, "box.border.style": { enum: ["none", "solid"] }, "box.shadow.colour": "colour" } } as LookShape;
    const rows = cards.flatMap((c) => [
      row({ origCard: c, oursCard: c, role: "part-choice › answer card", prop: "inner.layout", orig: "row" }),
      row({ origCard: c, oursCard: c, role: "part-choice › answer card", prop: "inner.align", orig: "center" }),
      row({ origCard: c, oursCard: c, role: "part-choice › answer card", prop: "inner.gap", orig: "12px" }),
      row({ origCard: c, oursCard: c, role: "theme-progress › progress row", prop: "box.presence", orig: "no box" }),
    ]);
    const t = toV1(propose(rows, allVisible), rows, { funnel: "f-demo", shape }).theme;
    expect(t["answer_card"]).toEqual({ "place.layout": "row", "place.align": "center", "place.gap": 12 });
    expect(t["progress_row"]).toEqual({ "box.fill.colour": "#00000000", "box.border.style": "none", "box.shadow.colour": "#00000000" });
    // a bare band stays clear (#RRGGBBAA, alpha 0) even on a page and column with their own fills: never the colour behind it
    const onPage = [...rows, ...cards.flatMap((c) => [row({ origCard: c, oursCard: c, role: "theme-frame › page/column", prop: "page.bg", orig: "#EDF4FB" })])];
    expect(toV1(propose(onPage, allVisible), onPage, { funnel: "f-demo", shape }).theme["progress_row"]?.["box.fill.colour"]).toBe("#00000000");
    // progress labels: only alignment and font reach them through the band; colour has no key yet (S2 stop-2)
    const lab = cards.flatMap((c) => [
      row({ origCard: c, oursCard: c, role: "theme-progress › progress label", prop: "text.align", orig: "center" }),
      row({ origCard: c, oursCard: c, role: "theme-progress › progress label", prop: "text.colour", orig: "#7A90AB" }),
    ]);
    const v = toV1(propose(lab, allVisible), lab, { funnel: "f-demo", shape: { ...mini, values: { ...mini.values, "text.align": { enum: ["left", "center", "right", "justify"] } } } as LookShape });
    expect(v.theme["progress_row"]).toEqual({ "text.align": "center" });
  });
  it("16. progress steps: one bar under a step is its fill (no track drawn); picked = steps with a fill; upcoming = the rest", () => {
    const inv = (rows: InvRow[]): Inv => ({ iw: 390, ih: 800, sw: 390, sh: 800, htmlBg: "#fff", bodyBg: "#fff", rows });
    const lab = (x: number, t: string, c: string, ours: boolean): InvRow => ({ tag: ours ? "div" : "span", box: [x, 19, 95, 15], t, c, fs: "10px", ...(ours && { anc: "lg-progress < lg-frame-region.lg-frame-progress" }) });
    const bar = (x: number, w: number, bg: string, ours: boolean): InvRow => ({ tag: "div", box: [x, 40, w, 5], bg, br: "99px", ...(ours && { anc: "lg-progress < lg-frame-region.lg-frame-progress" }) });
    // original: step 1 completed (full-width fill), step 2 just started (picked colour, no bar yet), step 3 upcoming
    const page = (ours: boolean) => inv([
      lab(68, "Step One", "#0F1F3D", ours), lab(171, "Step Two", "#0F1F3D", ours), lab(275, "Step Three", "#7A90AB", ours),
      bar(68, 95, "#DDE9F5", ours), ...(ours ? [] : [bar(171, 1, "#DDE9F5", ours)].filter(() => false)),
      ...(ours ? [bar(171, 95, "#FFFFFF", ours), bar(171, 10, "#DDE9F5", ours), bar(275, 95, "#FFFFFF", ours)] : []),
    ]);
    const got = observePair({ n: "c01", key: "k", inv: page(false) }, { n: "c01", key: "k", inv: page(true) }, 390)
      .filter((x) => /progress (track|fill|label)/.test(x.role) && ["box.fill", "box.height", "space.above", "text.colour", "state.picked.text", "box.corners"].includes(x.prop))
      .map((x) => `${x.role.split(" › ")[1]} ${x.prop} ${x.orig}`);
    expect(got).toEqual([
      "progress track box.fill none", "progress track box.height 5px", "progress track space.above 6px",
      "progress fill box.fill #DDE9F5", "progress fill box.corners 99px",
      "progress label text.colour #7A90AB", "progress label state.picked.text #0F1F3D",
    ]);
    // last step just started (picked colour, no bar yet) and no step upcoming: no upcoming colour is measured
    const last = (ours: boolean) => inv([lab(68, "Step One", "#0F1F3D", ours), lab(171, "Step Two", "#0F1F3D", ours), lab(275, "Step Three", "#0F1F3D", ours), bar(68, 95, "#DDE9F5", ours), bar(171, 95, "#DDE9F5", ours)]);
    expect(observePair({ n: "c01", key: "k", inv: last(false) }, { n: "c01", key: "k", inv: last(true) }, 390)
      .filter((x) => x.role.endsWith("progress label") && x.prop === "text.colour")).toEqual([]);
    const rows = cards.flatMap((c) => [
      row({ origCard: c, oursCard: c, role: "theme-progress › progress track", prop: "box.fill", orig: "none" }),
      row({ origCard: c, oursCard: c, role: "theme-progress › progress fill", prop: "box.fill", orig: "#DDE9F5" }),
      row({ origCard: c, oursCard: c, role: "theme-progress › progress label", prop: "text.colour", orig: "#7A90AB" }),
      row({ origCard: c, oursCard: c, role: "theme-progress › progress label", prop: "state.picked.text", orig: "#0F1F3D" }),
    ]);
    const shape = { ...mini, values: { ...mini.values, "state.picked.text_colour": "colour" }, roles: [...mini.roles, { id: "progress_track" }, { id: "progress_fill" }, { id: "progress_label" }] } as LookShape;
    const t = toV1(propose(rows, allVisible), rows, { funnel: "f-demo", shape }).theme;
    expect([t["progress_track"], t["progress_fill"], t["progress_label"]]).toEqual([
      { "box.fill.colour": "#00000000" }, { "box.fill.colour": "#DDE9F5" }, { "text.colour": "#7A90AB", "state.picked.text_colour": "#0F1F3D" },
    ]);
  });
  it("17. a full-width band that draws nothing keeps its padding and place; its desktop box keeps its own fill", () => {
    const inv = (rows: InvRow[]): Inv => ({ iw: 390, ih: 800, sw: 390, sh: 800, htmlBg: "#fff", bodyBg: "#EDF4FB", rows });
    const lab = { tag: "span", box: [68, 19, 95, 15], t: "Step One", c: "#0F1F3D", fs: "10px" } as InvRow;
    const orig = inv([{ tag: "div", box: [0, 0, 390, 900], bg: "#FFFFFF" }, { tag: "div", box: [0, 0, 390, 62], bg: "#FFFFFF", pad: "14/20/12/20" }, lab,
      { tag: "button", box: [20, 14, 36, 36], bg: "#FFFFFF" }]);
    const ours = inv([{ tag: "div", box: [0, 16, 390, 62], pad: "0/24/0/24", lc: "lg-frame-region lg-frame-progress", da: "data-frame-region=progress" },
      { ...lab, box: [72, 35, 94, 16], anc: "lg-progress < lg-frame-region.lg-frame-progress" },
      { tag: "button", box: [24, 29, 40, 36], t: "Back", anc: "lg-frame-region.lg-frame-progress" }]);
    // the row's gap between the Back button and the first step: 12 on the original, 8 on ours
    expect(observePair({ n: "c01", key: "k", inv: orig }, { n: "c01", key: "k", inv: ours }, 390).filter((x) => x.prop === "inner.gap")
      .map((x) => `${x.role} ${x.orig} ${x.ours}`)).toEqual(["theme-progress › progress row 12px 8px"]);
    const got = observePair({ n: "c01", key: "k", inv: orig }, { n: "c01", key: "k", inv: ours }, 390)
      .filter((x) => ["box.presence", "box.padding", "band.top"].includes(x.prop)).map((x) => `${x.role} ${x.prop} ${x.orig}`);
    expect(got).toEqual(["theme-progress › progress row box.presence no box", "theme-progress › progress row box.padding 14/20/12/20", "theme-progress › progress row band.top 0px"]);
    const R = "theme-progress › progress row";
    const rows = cards.flatMap((c) => [
      row({ origCard: c, oursCard: c, role: R, prop: "box.presence", orig: "no box" }),
      row({ origCard: c, oursCard: c, role: R, prop: "band.top", orig: "0px", ours: "16px" }),
      row({ width: 1280, origCard: c, oursCard: c, role: R, prop: "box.fill", orig: "#FFFFFF" }),
    ]);
    const shape = { ...mini, values: { ...mini.values, "place.above": { px: [-400, 400] }, "box.border.style": { enum: ["none", "solid"] }, "box.shadow.colour": "colour" } } as LookShape;
    expect(toV1(propose(rows, allVisible), rows, { funnel: "f-demo", shape }).theme["progress_row"]).toEqual({
      "box.fill.colour": "#00000000", "box.border.style": "none", "box.shadow.colour": "#00000000", "place.above": 0, "box.fill.colour@desktop": "#FFFFFF",
    });
  });
  it("18. X42: a band with a fixed height keeps its bottom padding; the gap below it runs from its bottom edge", () => {
    const theme: Record<string, Record<string, string | number | boolean>> = {
      page: { "box.fill.colour": "#FFFFFF" },
      band: { "box.fill.colour": "#00000000", "size.height": "62px", "box.pad.bottom": 12 },
      note: { "box.fill.colour": "#00000000", "box.pad.bottom": 8 },
    };
    bottomPadToGap(theme as never, "@desktop");
    expect(theme["band"]!["box.pad.bottom"]).toBe(12);
    expect(theme["note"]!["box.pad.bottom"]).toBe(0);
    const inv = (rows: InvRow[]): Inv => ({ iw: 390, ih: 800, sw: 390, sh: 800, htmlBg: "#fff", bodyBg: "#fff", rows });
    const page = (ours: boolean) => inv([
      { tag: "div", box: [0, 0, 390, 900], bg: "#FFFFFF" },
      ours ? { tag: "div", box: [0, 0, 390, 62], lc: "lg-frame-region lg-frame-progress", da: "data-frame-region=progress" } : { tag: "div", box: [0, 0, 390, 62], bg: "#FFFFFF", pad: "14/20/12/20" },
      { tag: "span", box: [68, 19, 95, 15], t: "Step One", c: "#0F1F3D", fs: "10px", ...(ours && { anc: "lg-progress < lg-frame-region.lg-frame-progress" }) },
      { tag: "h1", box: [20, 86, 350, 32], t: "Question", da: "data-component-type=QuestionHeadline" },
    ]);
    const gap = observePair({ n: "c01", key: "k", inv: page(false) }, { n: "c01", key: "k", inv: page(true) }, 390).filter((x) => x.prop === "space.above" && x.role.startsWith("part-headline"));
    expect(gap.map((x) => `${x.role} ${x.orig}`)).toEqual(["part-headline › headline (below progress label) 24px"]);
  });
  it("20. X45: line height is the ratio to the text size, to 0.01; a scattered role never owns a line height shared with one that agrees", () => {
    const inv = (r: InvRow): Inv => ({ iw: 390, ih: 800, sw: 390, sh: 800, htmlBg: "#fff", bodyBg: "#fff", rows: [{ tag: "div", box: [0, 0, 390, 900], bg: "#FFFFFF" }, r] });
    const h = (lh: string, fs = "26px"): InvRow => ({ tag: "h1", box: [20, 86, 350, 32], t: "Question", ff: "Poppins", fs, fw: "800", lh, c: "#0F1F3D", da: "data-component-type=QuestionHeadline" });
    const lh = (o: InvRow, u: InvRow) => observePair({ n: "c01", key: "k", inv: inv(o) }, { n: "c01", key: "k", inv: inv(u) }, 390).filter((x) => x.prop === "text.line-height").map((x) => `${x.orig} ${x.ours} ${x.noise ?? ""}`);
    expect(lh(h("31.72px"), h("32px"))).toEqual(["1.22x 1.23x "]);
    expect(lh(h("normal"), h("32px"))).toEqual(["normal 1.23x the original sets no line height"]);
    const rows = cards.flatMap((c, i) => [
      row({ origCard: c, oursCard: c, role: "part-headline › headline", prop: "text.line-height", orig: "1.22x", ours: "1.23x" }),
      // a second kind on the same key: its rule (1.5x) covers more rows than the headline's, but under half of its own
      ...[0, 1].map((j) => row({ origCard: c, oursCard: c, role: "part-text › headline", prop: "text.line-height", orig: "1.5x", ours: "normal", item: `s${j}` })),
      ...[0, 1, 2].map((j) => row({ origCard: c, oursCard: c, role: "part-text › headline", prop: "text.line-height", orig: `1.${i}${j}x`, ours: "normal", item: `t${j}` })),
    ]);
    const shape = { ...mini, values: { ...mini.values, "text.line_height": { oneOf: [{ px: [6, 300] }, { num: [0.5, 4], unit: "x", step: 0.01 }], stored: "\"<n>px\" or \"<n>x\" (string)" } }, roles: [...mini.roles, { id: "headline" }] } as LookShape;
    expect(toV1(propose(rows, allVisible), rows, { funnel: "f-demo", shape }).theme["headline"]).toEqual({ "text.line_height": "1.22x" });
    // X46: the progress label's line height has its own key
    const lab = cards.map((c) => row({ origCard: c, oursCard: c, role: "theme-progress › progress label", prop: "text.line-height", orig: "1.5x", ours: "normal" }));
    expect(toV1(propose(lab, allVisible), lab, { funnel: "f-demo", shape: { ...shape, roles: [...shape.roles, { id: "progress_label" }] } as LookShape }).theme["progress_label"]).toEqual({ "text.line_height": "1.5x" });
  });
  it("21. X47: a page-level measured fact is stored on its role when the shape has the key, else listed as unmapped", () => {
    const fact = { role: "page", key: "text.smoothing", value: "antialiased", source: "run-x/facts.json" };
    const shape = { ...mini, values: { ...mini.values, "text.smoothing": { enum: ["auto", "antialiased"] } }, roles: [...mini.roles, { id: "page" }] } as LookShape;
    expect(toV1(propose([], allVisible), [], { funnel: "f-demo", shape, facts: [fact] }).theme["page"]).toEqual({ "text.smoothing": "antialiased" });
    const v1 = toV1(propose([], allVisible), [], { funnel: "f-demo", shape: { ...mini, roles: [...mini.roles, { id: "page" }] } as LookShape, facts: [fact] });
    expect([v1.theme["page"], v1.unmapped.map((u) => `${u.prop} ${u.value}`)]).toEqual([undefined, ["text.smoothing antialiased"]]);
  });
  it("22. a locate-only capture fills part locations and changes no measured value", () => {
    const at = (s: string) => ({ section: s, partType: "part-demo", partIndex: 0 });
    const ac = "part-a › answer card+text", el = "answer card+text";
    const lc = "part-b › answer card+text"; // the locate capture carries part-type marks, so its part name differs
    // measured: our cards carry no location (one already does); c03 breaks the colour rule
    // c01 has a full location, c03 a section without its part, c04 a section the locate capture disagrees with
    const known: Record<string, object> = { c01: at("s-1"), c03: { section: "s-3" }, c04: { section: "s-4" } };
    const rows: Observation[] = ["c01", "c02", "c03", "c04"].map((c) =>
      row({ origCard: c, oursCard: c, role: ac, el, prop: "text.colour", item: "Answer A", orig: c === "c03" ? "#222222" : "#111111", ours: "#333333", ...known[c] }),
    );
    // locate-only: another capture of ours, numbered one ahead, with locations (and other ours values)
    const loc: Observation[] = [
      row({ origCard: "c02", oursCard: "c03", role: lc, el, prop: "text.colour", item: "Answer A", ours: "#999999", ...at("s-2") }),
      row({ origCard: "c01", oursCard: "c02", role: lc, el, prop: "text.colour", item: "Answer A", ours: "#999999", section: "s-1", partType: "part-demo", partIndex: 1 }),
      row({ origCard: "c03", oursCard: "c04", role: lc, el, prop: "text.colour", item: "Answer A", ours: "#999999", ...at("s-3") }),
      row({ origCard: "c04", oursCard: "c05", role: lc, el, prop: "text.colour", item: "Answer A", ours: "#999999", ...at("s-8") }),
    ];
    const filled = fillLocations(rows, loc);
    const strip = (r: Observation) => ({ ...r, section: undefined, partType: undefined, partIndex: undefined });
    expect(filled.map(strip)).toEqual(rows.map(strip));
    expect(filled.map((r) => `${r.origCard} ${r.section ?? "-"} ${r.partIndex ?? "-"}`)).toEqual(["c01 s-1 0", "c02 s-2 0", "c03 s-3 0", "c04 s-4 -"]);
    // without the lookup the exception stays unmapped; with it, it becomes a "different here" part key
    expect(toV1(propose(rows, allVisible), rows, { funnel: "f-demo", shape: mini }).unmapped.map((u) => u.reason)).toEqual(["part not located"]);
    const v1 = toV1(propose(filled, allVisible), filled, { funnel: "f-demo", shape: mini });
    expect([v1.parts, v1.unmapped]).toEqual([[{ card: "c03", section: "s-3", partType: "part-demo", partIndex: 0, role: "answer_text", key: "text.colour", value: "#222222" }], []]);
  });
  it("23. a question type's own value becomes different-here on its parts", () => {
    const at = (c: string) => ({ section: `s-${c}`, partType: "part-demo", partIndex: 0 });
    const r = (c: string, role: string, orig: string) => row({ origCard: c, oursCard: c, role, el: role.split(" › ")[1], prop: "state.picked.fill", orig, state: "picked", ...at(c) });
    const rows: Observation[] = [
      // Type One covers more rows: it keeps the theme key
      ...["c01", "c02", "c03", "c04"].map((c) => r(c, "part-one › answer card", "#0F1F3D")),
      // Type Two: its own picked fill (c09 differs from its type: its own exception)
      ...["c05", "c06", "c07"].map((c) => r(c, "part-two › answer card", "#F0F4F8")),
      r("c09", "part-two › answer card", "#AAAAAA"),
      // c12: one element of Type Two's value, one of its own
      { ...r("c12", "part-two › answer card", "#F0F4F8"), item: "Answer A" },
      { ...r("c12", "part-two › answer card", "#AAAAAA"), item: "Answer B" },
      // the same type as the owner, another measured role on the same key: stays unmapped
      ...["c10", "c11"].map((c) => r(c, "part-one › answer card+text", "#FFFFFF")),
    ];
    // picked words: Type One white (theme), Type Two dark
    for (const c of ["c01", "c02", "c03", "c04"]) rows.push({ ...r(c, "part-one › answer card", "#FFFFFF"), prop: "state.picked.text" });
    for (const c of ["c05", "c06", "c07"]) rows.push({ ...r(c, "part-two › answer card", "#0F1F3D"), prop: "state.picked.text" });
    const cardsListed = ["c01", "c02", "c03", "c04", "c05", "c07", "c09", "c10", "c11", "c12"]; // c06 not listed
    const v1 = toV1(propose(rows, allVisible), rows, { funnel: "f-demo", shape: mini, cards: cardsListed });
    expect(v1.theme["answer_card"]).toEqual({ "state.picked.fill": "#0F1F3D", "state.picked.text_colour": "#FFFFFF" });
    expect(v1.parts.map((x) => `${x.card}${x.item ? ` ${x.item}` : ""} ${x.role} ${x.key} ${x.value}`)).toEqual([
      "c05 answer_card state.picked.fill #F0F4F8",
      "c05 answer_card state.picked.text_colour #0F1F3D",
      "c05 answer_text state.picked.text_colour #0F1F3D",
      "c07 answer_card state.picked.fill #F0F4F8",
      "c07 answer_card state.picked.text_colour #0F1F3D",
      "c07 answer_text state.picked.text_colour #0F1F3D",
      "c09 answer_card state.picked.fill #AAAAAA",
      "c10 answer_card state.picked.fill #FFFFFF",
      "c11 answer_card state.picked.fill #FFFFFF",
      "c12 answer_card state.picked.fill #F0F4F8",
    ]);
    expect(v1.unmapped.map((u) => `${u.role} ${u.value} ${u.reason}`)).toEqual([
      "part-two › answer card #AAAAAA elements of one part differ: a part holds one value (the one most of them measured)",
    ]);
    expect(() => planProposal(v1, { funnelId: "f-demo" })).not.toThrow();
    // rules only: unchanged (the other type is listed as today)
    const only = toV1(propose(rows, allVisible), rows, { funnel: "f-demo", shape: mini, rulesOnly: true });
    expect(only.unmapped.map((u) => `${u.role} ${u.value}`)).toEqual(["part-one › answer card+text #FFFFFF", "part-two › answer card #F0F4F8", "part-two › answer card #0F1F3D"]);
  });
  it("24. a value is stored on the role whose drawing selects its element", () => {
    // S2's role files say which element each role draws; the observer must give an element only a role that draws it
    const tokens = (s: string) => new Set(s.split(/\s+/).filter(Boolean));
    const parse = (sel: string) => {
      const c = sel.replace(/:not\([^)]*\)|\[[^\]]*\]/g, "").split(/\s*>\s*|\s+/).filter(Boolean).map((x) => x.split(".").filter(Boolean));
      return { el: c[c.length - 1]!, anc: c.slice(0, -1).flat() };
    };
    const COMP: Record<string, string> = { "part-choice": "IconCardAnswerGrid", "part-picture-answers": "ImageCardAnswerGrid", "part-multi-select": "MultiChoiceCardGroup" };
    const ANSWER = ["answer_card", "answer_text", "answer_picture"];
    const drawnBy = (row: InvRow, part: string) => {
      const lc = tokens(row.lc ?? ""), anc = tokens(row.anc ?? "");
      return new Set(ROLE_FILES.filter((r) => r.elements.some((e) => { const q = parse(e.selector); return e.part === part && q.el.every((t) => lc.has(t)) && q.anc.every((t) => anc.has(t)); })).map((r) => r.id));
    };
    const storedOn = (row: InvRow) => {
      const t = TABLE.roles[roleOf(row, [row]).el];
      return new Set(typeof t === "string" ? [t] : Array.isArray(t) ? t : []);
    };
    const rows: [InvRow, string][] = [];
    for (const r of ROLE_FILES.filter((x) => ANSWER.includes(x.id)))
      for (const e of r.elements.filter((x) => x.part in COMP)) {
        const q = parse(e.selector);
        const comp = q.anc.includes("lg-answer-group") || q.el.includes("lg-tscard-title") ? "ButtonAnswerGroup" : COMP[e.part]!;
        const text = r.id === "answer_text";
        rows.push([{ tag: r.id === "answer_picture" ? "img" : "div", box: [0, 0, 100, 40], lc: q.el.join(" "), anc: `${q.anc.join(" ")} data-component-type=${comp}`, ...(r.id === "answer_card" || q.el.includes("lg-btn-answer") ? { bg: "#FFFFFF" } : {}), ...(text ? { t: "Answer A" } : {}) } as InvRow, e.part]);
      }
    // a picture answer's title label that draws its own band, and a sub-line under an answer button
    rows.push([{ tag: "span", box: [0, 0, 100, 38], lc: "lg-card-title", anc: "lg-card lg-card-grid data-component-type=ImageCardAnswerGrid", bg: "#0F1F3D", t: "Answer A" } as InvRow, "part-picture-answers"]);
    rows.push([{ tag: "span", box: [0, 0, 100, 18], lc: "lg-l2-sub", anc: "lg-btn lg-btn-answer lg-answer-group data-component-type=ButtonAnswerGroup", t: "Step One" } as InvRow, "part-choice"]);
    // an emoji drawn inside an answer button (no answer_picture selector draws it)
    rows.push([{ tag: "span", box: [0, 0, 32, 32], lc: "lg-l2-media", anc: "lg-btn lg-btn-answer lg-answer-group data-component-type=ButtonAnswerGroup", t: "★" } as InvRow, "part-choice"]);
    expect(rows.length).toBeGreaterThan(10);
    const wrong = rows.flatMap(([row, part]) => [...storedOn(row)].filter((v) => !drawnBy(row, part).has(v)).map((v) => `${row.lc} in ${part} -> ${v}`));
    expect(wrong).toEqual([]);
    // every element a role draws is stored on that role (nothing it draws is dropped)
    const lost = rows.slice(0, -3).filter(([row, part]) => ![...drawnBy(row, part)].some((v) => storedOn(row).has(v))).map(([row, part]) => `${row.lc} in ${part}`);
    expect(lost).toEqual([]);
  });
  it("25. every listed card resolves to the original's value at each width", () => {
    const at = (c: string) => ({ section: `s-${c}`, partType: "part-demo", partIndex: 0 });
    const fill = (c: string, role: string, w: number, orig: string) => row({ width: w, origCard: c, oursCard: c, role, el: role.split(" › ")[1], prop: "box.fill", orig, ...at(c) });
    const rows: Observation[] = [];
    // two measured roles of ONE question type on one key: the bigger one owns the theme value
    for (const c of ["c01", "c02", "c03", "c04"]) rows.push(fill(c, "part-a › answer card", 390, "#FFFFFF"), fill(c, "part-a › answer card", 1280, "#FFFFFF"));
    rows.push(fill("c05", "part-a › answer card+text", 390, "#EEEEEE"), fill("c05", "part-a › answer card+text", 1280, "#FFFFFF")); // phone differs only
    rows.push(fill("c06", "part-a › answer card+text", 390, "#EEEEEE"), fill("c06", "part-a › answer card+text", 1280, "#EEEEEE")); // both differ
    rows.push(fill("c07", "part-a › answer card+text", 390, "#FFFFFF"), fill("c07", "part-a › answer card+text", 1280, "#EEEEEE")); // desktop differs only
    rows.push(fill("c08", "part-a › answer card+text", 390, "#EEEEEE")); // measured on the phone only
    // the answer words of every card; one kind (c08) draws its words on a band of its own
    for (const c of ["c01", "c02", "c03", "c04", "c05", "c06", "c07", "c08"]) rows.push({ ...fill(c, "part-a › answer text", 390, "#111111"), prop: "text.colour" });
    rows.push(fill("c08", "part-b › answer text", 390, "#0F1F3D"));
    // a card height the old build drew close enough (judged not visible) still differs from the height now stored
    for (const c of ["c01", "c02", "c03"]) for (const w of [390, 1280]) rows.push({ ...fill(c, "part-a › answer card", w, "68px"), prop: "box.height", ours: "68px" });
    rows.push({ ...fill("c04", "part-a › answer card", 390, "84px"), prop: "box.height", ours: "86px" });
    // c05's answers differ from each other on the phone: a part holds one value, the one most of them measured; the other is listed
    for (const [item, h] of [["Answer A", "92px"], ["Answer B", "92px"], ["Answer C", "95px"]]) rows.push({ ...fill("c05", "part-a › answer card", 390, h!), prop: "box.height", item });
    for (const item of ["Answer A", "Answer B", "Answer C"]) rows.push({ ...fill("c05", "part-a › answer card", 1280, "92px"), prop: "box.height", item });
    const cards = ["c01", "c02", "c03", "c04", "c05", "c06", "c07", "c08"];
    const notSeen = { visible: (r: Observation) => r.prop !== "box.height" };
    const shape: LookShape = { ...mini, values: { ...mini.values, "size.height": { oneOf: [{ px: [0, 2000] }, { enum: ["auto"] }], stored: '"<n>px" or "auto" (string)' } } };
    const v1 = toV1(propose(rows, notSeen), rows, { funnel: "f-demo", shape, cards });
    expect(v1.theme["answer_card"]?.["size.height"]).toBe("68px");
    expect(v1.parts.filter((x) => x.key === "size.height" && x.card === "c04").map((x) => `${x.card} ${x.value}`)).toEqual(["c04 84px"]);
    expect(v1.parts.filter((x) => x.card === "c05" && x.key.startsWith("size.height")).map((x) => `${x.key} ${x.value}`)).toEqual(["size.height 92px"]);
    expect(v1.parts.filter((x) => x.item !== undefined)).toEqual([]);
    // the save step takes it: one value per part and key
    expect(() => planProposal(v1, { funnelId: "f-demo" })).not.toThrow();
    expect(v1.theme["answer_text"]).toEqual({ "text.colour": "#111111" });
    expect(v1.parts.filter((x) => x.role === "answer_text").map((x) => `${x.card} ${x.key} ${x.value}`)).toEqual(["c08 box.fill.colour #0F1F3D"]);
    const sfx = "@desktop";
    const drawn = (card: string, w: number) => {
      const p = (k: string) => v1.parts.find((x) => x.card === card && x.role === "answer_card" && x.key === k)?.value;
      const t = v1.theme["answer_card"] ?? {};
      return w > 390 ? p("box.fill.colour" + sfx) ?? p("box.fill.colour") ?? t["box.fill.colour" + sfx] ?? t["box.fill.colour"] : p("box.fill.colour") ?? t["box.fill.colour"];
    };
    expect(v1.theme["answer_card"]?.["box.fill.colour"]).toBe("#FFFFFF");
    expect(rows.filter((r) => r.prop === "box.fill" && (r.role.endsWith("card") || r.role.endsWith("card+text"))).filter((r) => drawn(r.origCard, r.width) !== r.orig).map((r) => `${r.origCard}@${r.width} draws ${drawn(r.origCard, r.width)}, original ${r.orig}`)).toEqual([]);
    // a width that was not measured keeps what the page draws there
    expect(drawn("c08", 1280)).toBe("#FFFFFF");
    expect(v1.unmapped.map((u) => `${u.role} ${u.prop} ${u.value} ${u.reason}`)).toEqual(["part-a › answer card box.height 95px elements of one part differ: a part holds one value (the one most of them measured)"]);
  });
  it("26. every emitted proposal passes the apply tool's own dry run", async () => {
    // the apply test's synthetic funnel: sections a, b, c, each with a headline part (QuestionHeadline #0)
    const at = (section: string) => ({ section, partType: "QuestionHeadline", partIndex: 0 });
    const size = (c: string, section: string, orig: string, item: string) =>
      row({ origCard: c, oursCard: c, role: "part-headline › headline", el: "headline", prop: "text.size", orig, item, ...at(section) });
    const rows: Observation[] = [
      size("c02", SEC.b, "20px", "Line A"), size("c03", SEC.c, "20px", "Line A"),
      // c01's headline part: its lines measured 24, 24 and 30 px; the part holds one value
      size("c01", SEC.a, "24px", "Line A"), size("c01", SEC.a, "24px", "Line B"), size("c01", SEC.a, "30px", "Line C"),
    ];
    const shape: LookShape = { ...mini, roles: [...mini.roles, { id: "headline" }] };
    const v1 = toV1(propose(rows, allVisible), rows, { funnel: FUNNEL, shape, cards: ["c01", "c02", "c03"] });
    const db = seed();
    try {
      const res = await applyProposal(v1, { funnelId: FUNNEL, admin: ADMIN, dryRun: true, build: lookSaveBuilder, fetch: routerFetch(db), log: () => {} });
      expect(res.ok).toBe(true);
      expect(res.skipped).toEqual([]);
    } finally { db.close(); }
    expect(v1.theme["headline"]).toEqual({ "text.size": 20 });
    expect(v1.parts.map((x) => `${x.card}${x.item ? ` ${x.item}` : ""} ${x.role} ${x.key} ${x.value}`)).toEqual(["c01 headline text.size 24"]);
  });
  it("27. a stored height also sets the minimum height; a layered shadow is its one visible layer", async () => {
    const at = (section: string) => ({ section, partType: "QuestionHeadline", partIndex: 0 });
    const m = (c: string, section: string, prop: string, orig: string) =>
      row({ origCard: c, oursCard: c, role: "part-headline › headline", el: "headline", prop, orig, ...at(section) });
    const NONE = "none 0px 0px 0px 0px";
    const rows: Observation[] = [
      m("c02", SEC.b, "box.height", "68px"), m("c03", SEC.c, "box.height", "68px"), m("c01", SEC.a, "box.height", "92px"),
      // c02: no shadow; c03: layers that draw nothing (none, fully clear) are no shadow; c01: one visible layer under two empty ones
      m("c02", SEC.b, "box.shadow", "none"), m("c03", SEC.c, "box.shadow", `${NONE}, #000000@0 0px 4px 8px 0px`),
      m("c01", SEC.a, "box.shadow", `${NONE}, ${NONE}, #000000@0.05 0px 1px 2px 0px`),
    ];
    const shape: LookShape = {
      ...mini, roles: [...mini.roles, { id: "headline" }],
      values: {
        ...mini.values, "size.height": { oneOf: [{ px: [0, 2000] }, { enum: ["auto"] }], stored: '"<n>px" or "auto" (string)' }, "size.min_height": { px: [0, 2000] },
        "box.shadow.x": { px: [-100, 100] }, "box.shadow.y": { px: [-100, 100] }, "box.shadow.blur": { px: [0, 200] }, "box.shadow.spread": { px: [-100, 100] }, "box.shadow.colour": "colour",
      },
    };
    const v1 = toV1(propose(rows, allVisible), rows, { funnel: FUNNEL, shape, cards: ["c01", "c02", "c03"] });
    // the save planner and the apply tool's own dry run take it
    expect(() => planProposal(v1, { funnelId: FUNNEL })).not.toThrow();
    const db = seed();
    try {
      const res = await applyProposal(v1, { funnelId: FUNNEL, admin: ADMIN, dryRun: true, build: lookSaveBuilder, fetch: routerFetch(db), log: () => {} });
      expect(res.ok).toBe(true);
      expect(res.skipped).toEqual([]);
    } finally { db.close(); }
    expect(v1.theme["headline"]).toEqual({
      "size.height": "68px", "size.min_height": 68,
      "box.shadow.x": 0, "box.shadow.y": 0, "box.shadow.blur": 0, "box.shadow.spread": 0, "box.shadow.colour": "#00000000",
    });
    expect(v1.parts.map((x) => `${x.card} ${x.key} ${x.value}`)).toEqual([
      "c01 box.shadow.blur 2", "c01 box.shadow.colour #0000000D", "c01 box.shadow.spread 0", "c01 box.shadow.x 0", "c01 box.shadow.y 1",
      "c01 size.height 92px", "c01 size.min_height 92",
    ]);
    expect(v1.unmapped).toEqual([]);
    // two layers that both draw stay listed
    const two = [m("c01", SEC.a, "box.shadow", "#000000@0.1 0px 1px 2px 0px, #000000@0.2 0px 4px 8px 0px")];
    expect(toV1(propose(two, allVisible), two, { funnel: FUNNEL, shape, rulesOnly: true }).unmapped.map((u) => u.reason)).toEqual(["inset, layered or cut-off shadow"]);
  });
  it("28. after a real apply on the seeded funnel, every part value resolves to the proposal's, and no old field is lost", async () => {
    type Db = ReturnType<typeof seed>;
    // a synthetic answer group whose part keeps old style fields: no border, 16 px corners, soft shadow, Large answer height
    const node = {
      type: "ButtonAnswerGroup", question_id: "q_pick", question_key: "pick", internal_field: "pick_f", answer_type: "enum", required: true,
      choices: [{ label: "Answer A", value: "a", analytics_id: "pick_a" }, { label: "Answer B", value: "b", analytics_id: "pick_b" }],
      design_overrides: { size: { height: "large" } },
      props: { dyn: { choice_look: { no_border: true, corner_radius: 16, shadow: "soft" } } },
    };
    const sectionNode = (db: Db) => (JSON.parse((db.prepare("SELECT content_json FROM leadgen_sections WHERE public_id = ?").get(SEC.c) as { content_json: string }).content_json) as { components: Record<string, unknown>[] }).components[0]!;
    const src = (db: Db) => {
      const n = sectionNode(db);
      const theme = JSON.parse((db.prepare("SELECT theme_json FROM leadgen_funnels WHERE public_id = ?").get(FUNNEL) as { theme_json: string | null }).theme_json ?? "{}") as { looks?: never };
      return { node: n["look"] as never, funnelTheme: theme.looks, old: { part: { node: n } }, rows: MAP_ROWS };
    };
    /** Keys the part resolved from its own level before the apply that the apply did not set on the part, yet now
     *  resolve to something else (an old field cleared with no equal look key); and part keys not drawn as proposed. */
    const lost = async (v1: ProposalV1, save: (body: string) => string = (b) => b) => {
      const db = seed();
      try {
        db.prepare("UPDATE leadgen_sections SET content_json = ? WHERE public_id = ?").run(JSON.stringify({ components: [node] }), SEC.c);
        const before = effectiveLook("answer_card", src(db));
        const from = lookSources("answer_card", src(db));
        const base = routerFetch(db);
        const fetch = ((url: string, init?: RequestInit) => base(url, init?.method === "PATCH" && typeof init.body === "string" ? { ...init, body: save(init.body) } : init)) as typeof base;
        const res = await applyProposal(v1, { funnelId: FUNNEL, admin: ADMIN, dryRun: false, build: lookSaveBuilder, fetch, log: () => {} });
        expect(res.ok).toBe(true);
        const after = effectiveLook("answer_card", src(db));
        const set = new Map(v1.parts.filter((x) => x.role === "answer_card").map((x) => [x.key, x.value]));
        return [
          ...[...set].filter(([k, v]) => JSON.stringify(after[k]) !== JSON.stringify(v)).map(([k]) => `not drawn ${k}`),
          ...Object.keys(before).filter((k) => !set.has(k) && (from[k]?.level === "part" || from[k]?.from === "part") && JSON.stringify(after[k]) !== JSON.stringify(before[k])).map((k) => `lost ${k}`),
        ];
      } finally { db.close(); }
    };
    const at = { section: SEC.c, partType: "ButtonAnswerGroup", partIndex: 0 };
    const m = (c: string, prop: string, orig: string) =>
      row({ origCard: c, oursCard: c, role: "part-choice › answer card", el: "answer card", prop, orig, ...(c === "c01" ? at : { section: SEC.a, partType: "QuestionHeadline", partIndex: 0 }) });
    const rows: Observation[] = [
      ...["c02", "c03"].flatMap((c) => [m(c, "box.height", "68px"), m(c, "box.shadow", "none"), m(c, "box.corners", "16px")]),
      m("c01", "box.height", "92px"), m("c01", "box.corners", "16px"),
      m("c01", "box.shadow", "none 0px 0px 0px 0px, #000000@0.05 0px 1px 2px 0px"),
    ];
    const shape: LookShape = {
      ...mini,
      values: {
        ...mini.values, "size.height": { oneOf: [{ px: [0, 2000] }, { enum: ["auto"] }], stored: '"<n>px" or "auto" (string)' }, "size.min_height": { px: [0, 2000] },
        "box.corners.all": { px: [0, 999] },
        "box.shadow.x": { px: [-100, 100] }, "box.shadow.y": { px: [-100, 100] }, "box.shadow.blur": { px: [0, 200] }, "box.shadow.spread": { px: [-100, 100] }, "box.shadow.colour": "colour",
      },
    };
    const v1 = toV1(propose(rows, allVisible), rows, { funnel: FUNNEL, shape, cards: ["c01", "c02", "c03"] });
    expect(v1.parts.map((x) => `${x.card} ${x.key} ${x.value}`)).toContain("c01 size.min_height 92");
    expect(await lost(v1)).toEqual([]);
    // planted 69: a save that clears the part's "no border" with no equal look key -> named
    expect(await lost(v1, (b) => b.replace(/"no_border":true,?/g, ""))).toEqual(["lost box.border.style"]);
  });
  /** r4: case 28's after-apply check for one part (a copy: case 28 stays as merged). Seeds `node` as section c's only
   *  part, applies `v1` for real and names part keys not drawn as proposed and part-level values lost. */
  const afterApply = async (v1: ProposalV1, node: Record<string, unknown>, role: string) => {
    const db = seed();
    try {
      db.prepare("UPDATE leadgen_sections SET content_json = ? WHERE public_id = ?").run(JSON.stringify({ components: [node] }), SEC.c);
      const src = () => {
        const n = (JSON.parse((db.prepare("SELECT content_json FROM leadgen_sections WHERE public_id = ?").get(SEC.c) as { content_json: string }).content_json) as { components: Record<string, unknown>[] }).components[0]!;
        const theme = JSON.parse((db.prepare("SELECT theme_json FROM leadgen_funnels WHERE public_id = ?").get(FUNNEL) as { theme_json: string | null }).theme_json ?? "{}") as { looks?: never };
        return { node: n["look"] as never, funnelTheme: theme.looks, old: { part: { node: n } }, rows: MAP_ROWS };
      };
      const before = effectiveLook(role, src()), from = lookSources(role, src());
      expect(() => planProposal(v1, { funnelId: FUNNEL })).not.toThrow();
      const dry = await applyProposal(v1, { funnelId: FUNNEL, admin: ADMIN, dryRun: true, build: lookSaveBuilder, fetch: routerFetch(db), log: () => {} });
      expect([dry.ok, dry.skipped]).toEqual([true, []]);
      const res = await applyProposal(v1, { funnelId: FUNNEL, admin: ADMIN, dryRun: false, build: lookSaveBuilder, fetch: routerFetch(db), log: () => {} });
      expect(res.ok).toBe(true);
      const after = effectiveLook(role, src());
      const set = new Map(v1.parts.filter((x) => x.role === role && x.section === SEC.c).map((x) => [x.key, x.value]));
      return [
        ...[...set].filter(([k, v]) => JSON.stringify(after[k]) !== JSON.stringify(v)).map(([k]) => `not drawn ${k}`),
        ...Object.keys(before).filter((k) => !set.has(k) && from[k]?.level === "part" && JSON.stringify(after[k]) !== JSON.stringify(before[k])).map((k) => `lost ${k}`),
      ];
    } finally { db.close(); }
  };
  const group = {
    type: "ButtonAnswerGroup", question_id: "q_pick", question_key: "pick", internal_field: "pick_f", answer_type: "enum", required: true,
    choices: [{ label: "Answer A", value: "a", analytics_id: "pick_a" }, { label: "Answer B", value: "b", analytics_id: "pick_b" }],
  };
  const r4shape: LookShape = {
    ...mini,
    roles: [...mini.roles, { id: "answer_picture" }],
    values: {
      ...mini.values, "size.height": { oneOf: [{ px: [0, 2000] }, { enum: ["auto"] }], stored: '"<n>px" or "auto" (string)' }, "size.min_height": { px: [0, 2000] },
      "size.width": { oneOf: [{ px: [0, 2000] }, { enum: ["auto", "fill"] }], stored: '"<n>px", "auto" or "fill" (string)' },
      "box.border.width": { px: [0, 20] }, "box.border.style": { enum: ["none", "solid", "dashed", "dotted"] }, "box.border.colour": "colour",
    },
    states: { names: ["picked"], values: { fill: "colour", text_colour: "colour", border_colour: "colour", border_width: { px: [0, 20] }, scale: { num: [0.5, 1.5], step: 0.01 } } },
    motion: { phases: ["in"], values: { type: { enum: ["none", "fade", "slide", "scale"] }, distance: { px: [-400, 400] }, duration_ms: { int: [0, 5000] }, delay_ms: { int: [0, 10000] } } },
  } as unknown as LookShape;
  const atC = { section: SEC.c, partType: "ButtonAnswerGroup", partIndex: 0 };
  const elsewhere = { section: SEC.a, partType: "QuestionHeadline", partIndex: 0 };

  it("29. a picked look draws on its card: clear borders keep their width, a part's state follows its own base, a picked scale is stored", async () => {
    // B1: the observer keeps a clear border's width ("2/2/2/2 solid none" is a 2 px border that draws nothing)
    const inv = (rows: InvRow[]): Inv => ({ iw: 390, ih: 800, sw: 390, sh: 800, htmlBg: "#fff", bodyBg: "#fff", rows });
    const btn = (b?: string): InvRow[] => ([
      { tag: "button", box: [20, 150, 350, 68], lc: "lg-btn lg-btn-answer", anc: "lg-answer-group", bg: "#FFFFFF", br: "16px", ...(b ? { b } : {}), t: "Answer A" },
    ] as InvRow[]).map((r) => ({ ...r, anc: r.anc + " data-component-type=ButtonAnswerGroup" }));
    const border = observePair({ n: "c01", key: "k", inv: inv(btn("2/2/2/2 solid none")) }, { n: "c01", key: "k", inv: inv(btn()) }, 390).find((x) => x.prop === "box.border");
    expect(border && `${border.orig} | ${border.ours}`).toBe("2/2/2/2 solid none | none");
    const card = "part-choice › answer card+text";
    const m = (c: string, prop: string, orig: string, state?: string) =>
      row({ origCard: c, oursCard: c, role: card, el: "answer card+text", prop, orig, ...(state ? { state } : {}), ...(c === "c01" ? atC : elsewhere) });
    const rows: Observation[] = [
      ...["c02", "c03"].flatMap((c) => [m(c, "box.border", "2/2/2/2 solid #E5EAF0"), m(c, "state.picked.border", "2/2/2/2 solid #0F1F3D", "picked"), m(c, "state.picked.tf", "", "picked")]),
      // c01: its own (clear) border, the theme's picked border, a picked scale
      m("c01", "box.border", "2/2/2/2 solid none"), m("c01", "state.picked.border", "2/2/2/2 solid #0F1F3D", "picked"),
      m("c01", "state.picked.tf", "matrix(1.02, 0, 0, 1.02, 0, 0)", "picked"),
    ];
    const v1 = toV1(propose(rows, allVisible), rows, { funnel: FUNNEL, shape: r4shape, cards: ["c01", "c02", "c03"] });
    expect(v1.parts.filter((x) => x.role === "answer_card").map((x) => `${x.card} ${x.key} ${x.value}`)).toEqual([
      "c01 box.border.colour #00000000", "c01 box.border.style solid", "c01 box.border.width 2",
      "c01 state.picked.border_colour #0F1F3D", "c01 state.picked.border_width 2", "c01 state.picked.scale 1.02",
    ]);
    expect(v1.unmapped).toEqual([]);
    expect(await afterApply(v1, group, "answer_card")).toEqual([]);
  });

  it("30. every answer card's own box is measured; pictures pair in reading order when a list sits lower; a jump is not an entrance", async () => {
    // B4: a picture card whose words sit in a label band: the card's own box is measured too
    const inv = (rows: InvRow[]): Inv => ({ iw: 390, ih: 800, sw: 390, sh: 800, htmlBg: "#fff", bodyBg: "#fff", rows });
    const tile = (orig: boolean): InvRow[] => ([
      { tag: "button", box: [20, 150, 169, orig ? 180 : 68], lc: orig ? "" : "lg-card", anc: "grid", bg: "#FFFFFF", b: "2/2/2/2 solid #0F1F3D@0.08", br: "22px" },
      { tag: "div", box: [22, orig ? 289 : 160, 165, 39], lc: orig ? "" : "lg-card-title", anc: "lg-card < grid", bg: "#0F1F3D", t: "Answer A" },
    ] as InvRow[]).map((r) => ({ ...r, anc: r.anc + " data-component-type=ImageCardAnswerGrid" }));
    const obs = observePair({ n: "c01", key: "k", inv: inv(tile(true)) }, { n: "c01", key: "k", inv: inv(tile(false)) }, 390);
    expect(obs.filter((x) => x.prop === "box.height").map((x) => `${x.role} ${x.orig} | ${x.ours}`)).toEqual([
      "part-picture-answers › answer text 39px | 39px", "part-picture-answers › answer card 180px | 68px",
    ]);
    // B5': the same pictures 110 px lower on our page (the header above is taller) still pair, in reading order
    const pics = (y: number, ours: boolean): InvRow[] => ([20, 200].map((x) => ({ tag: "img", box: [x, y, 100, 125], lc: ours ? "lg-card-img" : "", anc: "lg-card < grid", src: ours ? "b.png" : "a.webp" })) as InvRow[])
      .map((r) => ({ ...r, anc: r.anc + " data-component-type=ImageCardAnswerGrid" }));
    const sizes = observePair({ n: "c01", key: "k", inv: inv(pics(150, false)) }, { n: "c01", key: "k", inv: inv(pics(260, true)) }, 390).filter((x) => /^picture\.(size|only)/.test(x.prop));
    expect(sizes.map((x) => `${x.prop} ${x.orig} | ${x.ours}`)).toEqual(["picture.size 100x125 | 100x125", "picture.size 100x125 | 100x125"]);
    // ...but a kind whose count differs between the pages is never guessed: each stays listed as only on one page
    const odd = (rows: InvRow[], kind: string) => rows.map((r, i) => (i === 0 ? { ...r, tag: kind } : r));
    const named = observePair({ n: "c01", key: "k", inv: inv(odd(pics(150, false), "svg")) }, { n: "c01", key: "k", inv: inv(pics(260, true)) }, 390).filter((x) => /^picture\.(size|only)/.test(x.prop));
    expect(named.map((x) => `${x.prop} ${x.orig} | ${x.ours}`)).toEqual([
      "picture.only-in-original svg 100x125 a.webp | —", "picture.only-in-original img 100x125 a.webp | —",
      "picture.only-in-ours — | img 100x125 b.png", "picture.only-in-ours — | img 100x125 b.png",
    ]);
    // B6: the original's answers all move up 29 px together (the list shifted), ours stay
    const words = (y: number): InvRow[] => ["Answer A", "Answer B", "Answer C"].map((t, i) => ({ tag: "button", box: [20, y + 80 * i, 350, 68], bg: "#FFFFFF", b: "2/2/2/2 solid #0F1F3D@0.08", t, anc: "lg-answer-group data-component-type=ButtonAnswerGroup" } as InvRow));
    const shift = ["Answer A", "Answer B", "Answer C"].map((t, i) => ({ lab: `button "${t}"`, first: 900, last: 1000, from: [1, 20, 229 + 80 * i, 350, 68], to: [1, 20, 200 + 80 * i, 350, 68] }));
    const moves = observePair({ n: "c01", key: "k", inv: inv(words(200)), motion: shift } as never, { n: "c01", key: "k", inv: inv(words(200)) }, 390).filter((x) => x.prop === "motion.enter");
    expect(moves.map((x) => x.orig)).toEqual(Array(3).fill("moved with its list slide 32px 1000→1000ms"));
    // B6 (synthetic rows): c01's slide took 0 ms
    const pic = "part-choice › answer icon/picture";
    const m = (c: string, width: number, prop: string, orig: string) =>
      row({ origCard: c, oursCard: c, width, role: pic, el: "answer icon/picture", prop, orig, ...(c === "c01" ? atC : elsewhere) });
    const rows: Observation[] = [
      ...["c02", "c03"].flatMap((c) => [390, 1280].flatMap((w) => [m(c, w, "picture.size", "32x32"), m(c, w, "motion.enter", "no movement")])),
      m("c01", 390, "picture.size", "100x125"), m("c01", 1280, "picture.size", "100x125"), m("c01", 390, "motion.enter", "slide 32px 1000→1000ms"),
      ...[390, 1280].map((w) => ({ ...m("c01", w, "box.height", "180px"), role: "part-choice › answer card", el: "answer card" })),
      ...["c02", "c03"].map((c) => ({ ...m(c, 390, "box.height", "68px"), role: "part-choice › answer card", el: "answer card" })),
    ];
    const v1 = toV1(propose(rows, allVisible), rows, { funnel: FUNNEL, shape: r4shape, cards: ["c01", "c02", "c03"] });
    expect(v1.parts.map((x) => `${x.card} ${x.role} ${x.key} ${x.value}`)).toEqual([
      "c01 answer_card size.height 180px", "c01 answer_card size.min_height 180",
      "c01 answer_picture size.height 125px", "c01 answer_picture size.min_height 125", "c01 answer_picture size.width 100px",
    ]);
    expect(v1.unmapped.map((u) => `${u.prop} ${u.reason}`)).toEqual(["motion.enter moved in one jump (a layout change), not an entrance"]);
    expect(await afterApply({ ...v1, parts: v1.parts.filter((x) => x.role === "answer_card") }, group, "answer_card")).toEqual([]);
  });
  it("31. the picked look is measured on each answer card's own box, also where its words sit in an inner band", async () => {
    const inv = (rows: InvRow[]): Inv => ({ iw: 390, ih: 800, sw: 390, sh: 800, htmlBg: "#fff", bodyBg: "#fff", rows });
    // a picture tile (card + label band); picked, the original keeps a white card with a blue border, its shadow and a 2 % scale
    const tile = (card: Partial<InvRow>, band: string): InvRow[] => ([
      { tag: "button", box: [20, 150, 169, 180], lc: "lg-card", anc: "grid", bg: "#FFFFFF", b: "2/2/2/2 solid #0F1F3D@0.08", br: "22px", sh: "#0F1F3D@0.07 0px 2px 12px 0px", ...card },
      { tag: "div", box: [22, 289, 165, 39], lc: "lg-card-title", anc: "lg-card < grid", bg: band, t: "Answer A" },
    ] as InvRow[]).map((r) => ({ ...r, anc: r.anc + " data-component-type=ImageCardAnswerGrid" }));
    const cap = (picked: Partial<InvRow>, band: string) => ({ n: "c01", key: "k", inv: inv(tile({}, "#0F1F3D")), picks: [{ what: "click Answer A", inv: inv(tile(picked, band)) }] });
    const obs = observePair(
      cap({ b: "2/2/2/2 solid #369FFF", tf: "matrix(1.02, 0, 0, 1.02, 0, 0)" }, "#369FFF") as never,
      cap({ bg: "#0F1F3D", b: "2/2/2/2 solid #0F1F3D", sh: undefined }, "#369FFF") as never, 390,
    ).filter((x) => /^state\.picked\.(fill|border|shadow|tf)$/.test(x.prop));
    expect(obs.map((x) => `${x.role} ${x.prop} ${x.orig} | ${x.ours}`)).toEqual([
      "part-picture-answers › answer text state.picked.fill #369FFF | #369FFF", "part-picture-answers › answer text state.picked.border none | none",
      "part-picture-answers › answer text state.picked.shadow none | none", "part-picture-answers › answer text state.picked.tf  | ",
      "part-picture-answers › answer card state.picked.fill #FFFFFF | #0F1F3D", "part-picture-answers › answer card state.picked.border 2/2/2/2 solid #369FFF | 2/2/2/2 solid #0F1F3D",
      "part-picture-answers › answer card state.picked.shadow #0F1F3D@0.07 0px 2px 12px 0px | none", "part-picture-answers › answer card state.picked.tf matrix(1.02, 0, 0, 1.02, 0, 0) | ",
    ]);
    // the measured rows of three cards: c01 keeps its own picked look, the theme's picked look is the others'
    const card = "part-choice › answer card";
    const m = (c: string, prop: string, orig: string) => row({ origCard: c, oursCard: c, role: card, el: "answer card", prop, orig, state: "picked", ...(c === "c01" ? atC : elsewhere) });
    const rows: Observation[] = [
      ...["c02", "c03"].flatMap((c) => [m(c, "state.picked.fill", "#0F1F3D"), m(c, "state.picked.border", "2/2/2/2 solid #0F1F3D"), m(c, "state.picked.tf", "")]),
      m("c01", "state.picked.fill", "#FFFFFF"), m("c01", "state.picked.border", "2/2/2/2 solid #369FFF"), m("c01", "state.picked.tf", "matrix(1.02, 0, 0, 1.02, 0, 0)"),
    ];
    const v1 = toV1(propose(rows, allVisible), rows, { funnel: FUNNEL, shape: r4shape, cards: ["c01", "c02", "c03"] });
    expect(v1.theme["answer_card"]?.["state.picked.scale"]).toBe(1);
    expect(v1.parts.map((x) => `${x.card} ${x.role} ${x.key} ${x.value}`)).toEqual([
      "c01 answer_card state.picked.border_colour #369FFF", "c01 answer_card state.picked.border_width 2", "c01 answer_card state.picked.fill #FFFFFF", "c01 answer_card state.picked.scale 1.02",
    ]);
    expect(v1.unmapped).toEqual([]);
    expect(await afterApply(v1, group, "answer_card")).toEqual([]);
  });
  it("32. where a part's old field beats a theme key, the part stores the theme value (S2's own resolution)", async () => {
    const shape = { ...r4shape, values: { ...r4shape.values, "box.shadow.x": { px: [-100, 100] }, "box.shadow.y": { px: [-100, 100] }, "box.shadow.blur": { px: [0, 200] }, "box.shadow.spread": { px: [-100, 100] }, "box.shadow.colour": "colour" } } as unknown as LookShape;
    const card = "part-choice › answer card";
    const m = (c: string, prop: string, orig: string, state?: string) =>
      row({ origCard: c, oursCard: c, role: card, el: "answer card", prop, orig, ...(state ? { state } : {}), ...(c === "c01" ? atC : elsewhere) });
    // three cards draw the same card look as the original: it is the theme's
    const rows: Observation[] = ["c01", "c02", "c03"].flatMap((c) => [
      m(c, "box.border", "2/2/2/2 solid #0F1F3D@0.08"), m(c, "box.shadow", "#0F1F3D@0.07 0px 2px 12px 0px"), m(c, "state.picked.border", "2/2/2/2 solid #0F1F3D", "picked"),
    ]);
    // c01's stored part still holds two old choices (a border colour and a soft shadow); c02's part holds none
    const old = { ...group, design_overrides: { border_color: "neutral" }, props: { dyn: { choice_look: { shadow: "soft" } } } };
    const content = { [SEC.c]: { components: [old] }, [SEC.a]: { components: [group] } };
    const v1 = toV1(propose(rows, allVisible), rows, { funnel: FUNNEL, shape, cards: ["c01", "c02", "c03"], content });
    expect(v1.theme["answer_card"]).toMatchObject({ "box.border.colour": "#0F1F3D14", "box.shadow.colour": "#0F1F3D12", "box.shadow.blur": 12 });
    expect(v1.parts.map((x) => `${x.card} ${x.section === SEC.c ? "c" : "?"} ${x.key} ${x.value}`)).toEqual([
      // only the keys the old choices draw differently (x, y and spread of the soft shadow already equal the theme's);
      // the part's own border also takes the theme's picked border with it (B2)
      "c01 c box.border.colour #0F1F3D14", "c01 c box.shadow.blur 12", "c01 c box.shadow.colour #0F1F3D12",
      "c01 c state.picked.border_colour #0F1F3D", "c01 c state.picked.border_width 2",
    ]);
    // without the stored content nothing changes (the rule reads only what the part stores)
    expect(toV1(propose(rows, allVisible), rows, { funnel: FUNNEL, shape, cards: ["c01", "c02", "c03"] }).parts).toEqual([]);
    expect(await afterApply(v1, old, "answer_card")).toEqual([]);
  });

  const entry = (origCard: string, width: number, role: string, orig: string) =>
    row({ origCard, width, role, prop: "motion.enter", orig, ours: "no movement", ...atC });

  it("stores only type none for still elements, even when another measurement of the role slides", () => {
    const rows = [
      entry("c01", 390, "part-a › answer card", "no movement"),
      entry("c02", 390, "part-a › answer card", "no movement"),
      entry("c03", 390, "part-b › answer card+text", "slide 24px 3200→3600ms"),
      entry("c03", 390, "part-b › answer text", "3000→3200ms"),
    ];
    const v1 = toV1(propose(rows, allVisible), rows, { funnel: FUNNEL, shape: r4shape, rulesOnly: true });
    expect(v1.theme).toEqual({
      answer_card: { "motion.in.type": "none" },
      answer_text: { "motion.in.type": "none" },
    });
  });

  it("starts a fade at zero when it is the first paint of its card at that width", () => {
    const rows = [
      entry("c01", 390, "part-a › answer text", "fade-in 600→1000ms"),
      entry("c02", 390, "part-a › answer card", "fade-in 3000→3400ms"),
      entry("c02", 1280, "part-a › answer card", "fade-in 6600→7000ms"),
    ];
    const v1 = toV1(propose(rows, allVisible), rows, { funnel: FUNNEL, shape: r4shape });
    expect(v1.theme.answer_card).toEqual({ "motion.in.type": "fade", "motion.in.delay_ms": 0, "motion.in.duration_ms": 400 });
  });

  it("keeps a later fade relative to the first painted element, even outside the requested roles", () => {
    const rows = [
      entry("c01", 390, "part-a › answer text", "fade-in 3600→4000ms"),
      entry("c01", 390, "part-a › answer card", "3000→3200ms"),
      entry("c01", 1280, "part-a › answer text", "fade-in 3600→4000ms"),
      entry("c01", 1280, "part-a › answer card", "fade-in 3400→3800ms"),
    ];
    const v1 = toV1(propose(rows, allVisible), rows, { funnel: FUNNEL, shape: r4shape, roles: ["answer_text"] });
    expect(v1.theme.answer_text).toMatchObject({
      "motion.in.type": "fade", "motion.in.delay_ms": 600, "motion.in.duration_ms": 400, "motion.in.delay_ms@desktop": 200,
    });
  });

  it("keeps only the visible card exception when two fades share a relative delay", () => {
    const rows = [
      entry("c01", 390, "part-a › answer card", "1000→1200ms"),
      entry("c01", 390, "part-a › answer text", "fade-in 1400→1800ms"),
      entry("c02", 390, "part-a › answer card", "3000→3200ms"),
      entry("c02", 390, "part-a › answer text", "fade-in 3400→3800ms"),
      entry("c03", 390, "part-a › answer card", "5000→5200ms"),
      { ...entry("c03", 390, "part-a › answer text", "fade-in 5600→6000ms"), ours: "fade-in 600→1000ms" },
    ];
    const options = { funnel: FUNNEL, shape: r4shape };
    const v1 = toV1(propose(rows, allVisible), rows, options);
    expect(v1.theme.answer_text?.["motion.in.delay_ms"]).toBe(400);
    expect(v1.parts.filter(x => x.key === "motion.in.delay_ms").map(x => [x.card, x.value])).toEqual([["c03", 600]]);
    expect(toV1(propose(rows, { visible: () => false }), rows, options).parts).toEqual([]);
  });
});
