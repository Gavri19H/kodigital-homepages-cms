// CONTRACT §6 rule 2. Pin the class independently of changes to proposed storage.
import { createHash } from "node:crypto";
import { expect, it } from "vitest";
import { bindingCensus, censusKey, type CensusControl } from "../scripts/dyn-look/binding-census";
import { inspectorBootstrapJson } from "../src/admin/leadgen/inspector/engine";
import type { Binding } from "../src/admin/leadgen/inspector/types";
import { MAP_ROWS, rowsFor } from "../src/public/leadgen/look/map/index";
import fixture from "./fixtures/dyn-look-map-list.json";

// 4455c8bf, excluding _template.json. Per file: total, empty binding.path, empty binding.owner.
const BASE = {
  "part-addon-offer": [24, 8, 5], "part-address": [24, 11, 7], "part-amount": [25, 13, 7],
  "part-answer-toast": [17, 16, 15], "part-answers-table": [2, 2, 0], "part-bars-chart": [30, 11, 5], // 29 and part-bars-chart/animation/all-bars-take
  "part-beforeafter": [28, 8, 5], "part-button": [29, 10, 7], "part-car": [38, 15, 7],
  "part-card": [32, 12, 8], "part-checkout": [19, 8, 7], "part-choice": [49, 18, 9],
  "part-columns": [18, 9, 5], "part-contact": [17, 9, 6], "part-create-account": [14, 14, 0],
  "part-cycle": [26, 8, 5], "part-date": [25, 11, 7], "part-defaults": [47, 5, 2],
  "part-divider": [15, 7, 5], "part-dropdown": [26, 13, 7], "part-email": [33, 11, 7],
  "part-exit-offer": [13, 5, 1], "part-foldout": [18, 8, 5], "part-free-text": [32, 11, 7],
  "part-get-app": [13, 8, 6], "part-grid": [20, 9, 5], "part-group": [24, 12, 7],
  "part-headline": [22, 12, 5], "part-highlight": [30, 17, 8], "part-iconlist": [21, 9, 5],
  "part-in-page-progress": [22, 8, 6], "part-legal": [18, 8, 5], "part-line-chart": [38, 8, 5],
  "part-loading-steps": [29, 10, 5], "part-multi-select": [48, 18, 14], "part-name": [24, 10, 7],
  "part-number": [44, 11, 7], "part-phone": [23, 11, 7], "part-picture": [26, 12, 6],
  "part-picture-answers": [55, 18, 9], "part-plan-cards": [29, 8, 7], "part-plan-stages": [18, 14, 5],
  "part-popup": [16, 6, 0], "part-question-group": [16, 8, 6], "part-rating": [20, 10, 5],
  "part-reviews": [32, 19, 15], "part-ring-loader": [27, 8, 5], "part-scale": [26, 9, 5],
  "part-scratch": [19, 8, 5], "part-slider": [21, 9, 6], "part-slides": [25, 11, 4],
  "part-sticky": [17, 9, 5], "part-story": [22, 14, 5], "part-subheadline": [19, 10, 5],
  "part-table": [16, 9, 5], "part-text": [30, 14, 8], "part-tick-box": [20, 12, 9],
  "part-timer": [20, 9, 5], "part-trust": [28, 9, 5], "part-yes-no": [29, 11, 9],
  "part-zip": [23, 12, 7], "screen-settings": [21, 16, 1], "theme-charts": [8, 0, 0],
  "theme-fonts": [12, 5, 2], "theme-frame": [89, 46, 34], "theme-header": [21, 7, 4],
  "theme-popups": [12, 1, 0], "theme-progress": [26, 8, 5],
};

// BLOCKED draft headings resolved to catalogue ids once against 4455c8bf.
const BLOCKED = [
  "part-choice/style/look",
  "part-choice/style/exact-card-width",
  "part-choice/style/picked-answer-looks",
  "part-choice/style/pictures-and-icons-on-the-answers/place",
  "part-choice/style/pictures-and-icons-on-the-answers/picture-reaches-the-card-edge",
  "part-choice/style/more-style/fine-tune-position-up-to-48-px-each-way",
  "part-choice/style/more-style/when-it-sits-in-a-row-with-other-parts",
  "part-choice/style/more-style/width-in-its-row",
  "part-choice/style/more-style/side-by-side-with-the-next-part",
  "part-headline/style/alignment",
  "part-headline/style/width",
  "part-headline/style/more-placement/height",
  "part-headline/style/more-placement/side-by-side-with-the-next-part",
  "part-headline/style/more-placement/fine-tune-position-up-to-48-px-each-way",
  "part-headline/style/more-placement/space-above-and-below-overrides-the-section-gap",
  "part-headline/animation/how-it-appears",
  "part-headline/animation/starts",
  "part-headline/animation/extra-wait-before-it-starts",
  "part-headline/animation/count-up-from",
  "part-headline/animation/count-up-time",
  "part-headline/animation/several-numbers",
  "part-headline/animation/keeps-drawing-attention",
  "theme-frame/background/content-area/side-margin-on-phones",
  "theme-frame/background/content-area/card-around-the-questions",
  "theme-progress/style/hide-on-screens-that-are-in-no-step",
  "theme-progress/look/show-the-label-e-g-step-2-of-5",
  "theme-progress/look/thickness",
];

const { bindings } = JSON.parse(inspectorBootstrapJson()) as { bindings: Record<string, Binding> };
const report = bindingCensus(BLOCKED);
const all = [...report.controls.values()];
const ids = (controls: readonly CensusControl[]) => controls.map(c => c.control);
const pathless = all.filter(c => !c.declared.path);
const ownerless = all.filter(c => !c.declared.owner);

it("joins all 1,720 unique catalogue controls to one row each and pins the three counts per file", () => {
  expect(report.problems).toEqual([]);
  // 1,720: Width on desktop (S0 row 3153), the icon list's gap (3147) and three of Loading steps are controls of their own.
  expect(report.controls.size).toBe(1720);
  expect(new Set(ids(all)).size).toBe(1720);
  expect(ids(all)).toEqual(fixture.controls);
  expect(MAP_ROWS.map(r => report.controls.get(censusKey(r))?.row)).toEqual(MAP_ROWS);
  expect(new Set(all.map(c => c.entry))).toEqual(new Set(Object.keys(BASE)));
  for (const [entry, counts] of Object.entries(BASE)) {
    const file = all.filter(c => c.entry === entry);
    expect(file.map(c => c.row)).toEqual(rowsFor(entry));
    expect([file.length, file.filter(c => !c.declared.path).length, file.filter(c => !c.declared.owner).length], entry)
      .toEqual(counts);
  }
});

it("accounts for 726 pathless declarations and their 418 ownerless controls using the full inspector", () => {
  expect(pathless).toHaveLength(726);
  expect(ownerless).toHaveLength(418);
  expect(ownerless.filter(c => c.declared.path)).toEqual([]);
  // Pin id/owner pairs too, so a swap within one file cannot preserve the counts silently.
  const pairs = pathless.map(c => `${c.control} ${c.declared.owner}`).sort().join("\n");
  expect(createHash("sha256").update(pairs).digest("hex")).toBe("d3330709a19447650d58c8ad063793afc6dcfef6c9e5c85481d49cba9e717826");
  for (const c of all) {
    const b = bindings[c.control];
    expect(c.binding, c.control).toEqual(b ?? null);
    expect(c.declared.path).toBe(b && "path" in b ? b.path : "");
    const owner = b?.kind === "widget" || b?.kind === "readonly" ? b.owner ?? "part" : b?.kind === "scalar" ? b.owner : "";
    expect(c.declared.owner).toBe(owner);
    if (b) {
      expect(c.evidence).toBe(b.kind === "scalar" || b.kind === "widget" ? "direct" : b.kind);
      expect(c.covering).toEqual([]);
    } else {
      expect(c.evidence).toBe("covered");
      expect(c.covering).toHaveLength(1);
      const cover = c.covering[0]!;
      expect(cover.binding).toEqual(bindings[cover.control]);
      expect(cover.binding.covers).toContain(c.control);
    }
  }
  const known = new Set(ids(all));
  const external = pathless.flatMap(c => c.covering.filter(w => !known.has(w.control)));
  expect(external).toHaveLength(9);
  expect(new Set(external.map(w => w.control)).size).toBe(3);
});

it("retains 27 blocked ids, 19 also pathless, and reports all 734 original controls separately from mapping status", () => {
  expect(BLOCKED).toHaveLength(27);
  expect(new Set(BLOCKED).size).toBe(27);
  expect(new Set(ids(all.filter(c => c.blocked)))).toEqual(new Set(BLOCKED));
  expect(pathless.filter(c => c.blocked)).toHaveLength(19);
  const union = new Set([...ids(pathless), ...BLOCKED]);
  expect(union.size).toBe(734);
  expect(new Set(ids(report.original))).toEqual(union);
  expect(report.original).toHaveLength(734);
  const current = MAP_ROWS.filter(r => !r.binding.path || !r.binding.owner);
  expect(new Set(ids(report.members))).toEqual(new Set([...union, ...current.map(r => r.control)]));
  for (const [kind, count] of Object.entries({ direct: 314, covered: 265, action: 153, readonly: 2 })) {
    expect(report.original.filter(c => c.evidence === kind), kind).toHaveLength(count);
  }
  expect(report.storageFailures).toEqual([]);
  expect(ids(report.unclassified)).toEqual(MAP_ROWS.filter(r => !r.kind).map(r => r.control));
  expect(ids(report.mapped)).toEqual(MAP_ROWS.filter(r => r.kind).map(r => r.control));
  console.log(`sc14 catalogue=${all.length} original=${union.size} discovered=${JSON.stringify(ids(report.discovered))} `
    + `mapped=${report.mapped.length} unclassified=${report.unclassified.length} storage_failures=${report.storageFailures.length}`);
});

it("reports missing, duplicate and ambiguous evidence, keeps repaired members and adds newly pathless rows", () => {
  const rows = MAP_ROWS.map(r => ({ ...r, binding: { ...r.binding } }));
  const find = (id: string) => rows.find(r => r.control === id)!;
  const missing = find("part-headline/animation/count-up-from");
  const duplicate = find("part-choice/style/look");
  const ambiguous = find("part-multi-select/style/look");
  const uncovered = find("part-multi-select/style/picked-answer-looks");
  const cover = report.controls.get(censusKey(ambiguous))!.covering[0]!;
  const extra = "part-multi-select/content/planted";
  const fixed = find("part-choice/animation/starts");
  fixed.binding = { kind: "scalar", path: "props.dyn.motion.start", owner: "part", valueMap: [] };
  fixed.kind = "";
  const added = find("part-headline/style/exact-size");
  added.binding.path = "";
  const byOption = find("part-choice/style/border");
  const valueMap = byOption.binding.valueMap.map(e => ({ ...e, path: e.path ?? byOption.binding.path }));
  byOption.binding = { ...byOption.binding, path: "", valueMap };
  const proposed = rows.filter(r => r !== missing).concat(duplicate, { ...missing, entry: "part-choice" });
  const planted = bindingCensus(BLOCKED, proposed, {
    ...bindings, [extra]: { ...cover.binding, covers: [extra, ambiguous.control] },
    [cover.control]: { ...cover.binding, covers: cover.binding.covers.filter(id => id !== uncovered.control) },
  });
  expect(planted.problems.sort()).toEqual([
    `missing row: ${censusKey(missing)}`,
    `duplicate row: ${censusKey(duplicate)}`,
    `unknown row: part-choice ${missing.control}`,
    `missing inspector binding: ${censusKey(uncovered)}`,
    `ambiguous covering widgets: ${censusKey(ambiguous)} (${cover.control}, ${extra})`,
  ].sort());
  expect(ids(planted.original)).toEqual(ids(report.original));
  expect(planted.controls.get(censusKey(fixed))).toMatchObject({ binding: null, evidence: "covered", declared: { path: "", owner: "" } });
  expect(ids(planted.unclassified)).toContain(fixed.control);
  expect(ids(planted.mapped)).not.toContain(fixed.control);
  const discovered = new Set([...ids(report.discovered), added.control, byOption.control]);
  expect(new Set(ids(planted.discovered))).toEqual(discovered);
  expect(new Set(ids(planted.members))).toEqual(new Set([...ids(report.original), ...discovered]));
  expect(ids(planted.mapped)).toContain(byOption.control);
  expect(planted.storageFailures).toEqual([`${censusKey(added)}: missing storage path`]);
  expect(ids(planted.mapped)).not.toContain(added.control);
});
