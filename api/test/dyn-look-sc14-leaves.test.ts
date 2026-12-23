// SC14. Exercise the two storage checks against the same proposals without publishing any rows.
import { beforeAll, expect, it } from "vitest";
import { bindingCensus, censusKey, inspectorBindings, type CensusControl } from "../scripts/dyn-look/binding-census";
import { mapBinding } from "../scripts/dyn-look/map-list";
import { MOTION_VALUE_MAP, WIDGET_ID } from "../src/admin/leadgen/inspector/widgets/timeline";
import { MAP_ROWS, type MapBinding, type MapRow } from "../src/public/leadgen/look/map/index";
import { oldFieldOf } from "../src/public/leadgen/look/project";
import { declareElements } from "../src/public/leadgen/look/roles";

// Import after collection, as in L1, so I5's own tests stay in their separate lane.
let i5: typeof import("./dyn-look-i5-parity.test");
beforeAll(async () => { i5 = await import("./dyn-look-i5-parity.test"); }, 120_000);

const inspector = inspectorBindings();
const original = bindingCensus([], MAP_ROWS, inspector);
const inventory = [...original.controls.values()];
const find = (id: string) => inventory.find(c => c.control === id)!;
const writer = (c: CensusControl) => c.binding ?? c.covering[0]?.binding;
const timeline = inventory.filter(c => {
  const b = writer(c);
  return b?.kind === "widget" && b.widget === WIDGET_ID;
});

function census(rows: MapRow[], bindings = inspector) {
  const proposed = new Map(rows.map(r => [censusKey(r), r]));
  return bindingCensus([], MAP_ROWS.map(r => proposed.get(censusKey(r)) ?? r), bindings);
}

function accept(rows: MapRow[]) {
  const result = census(rows);
  expect(result.problems).toEqual([]);
  expect(result.storageFailures).toEqual([]);
  expect(result.original.map(censusKey)).toEqual(original.original.map(censusKey));
  const mapped = new Set(result.mapped.map(c => c.row));
  for (const row of rows) {
    expect(mapped.has(row), row.control).toBe(true);
    expect(i5.strictProblems(row), row.control).toEqual([]);
  }
}

function reject(row: MapRow, detail: string) {
  const result = census([row]);
  expect(result.storageFailures, row.control).toEqual([expect.stringContaining(detail)]);
  expect(result.mapped.some(c => c.row === row)).toBe(false);
  expect(i5.strictProblems(row)).toContainEqual({
    check: "write-through", control: row.control, detail: expect.stringContaining(detail),
  });
}

// Use an element drawn by each part to exercise the real save planner.
function motion(suffix: string, leaf: string, key: string, valueMap: MapBinding["valueMap"] = []): MapRow[] {
  return timeline.filter(c => c.control === c.entry + "/animation/" + suffix).map(c => {
    const { owner, path } = mapBinding(writer(c)!);
    return { ...c.row!, kind: "look", role: declareElements(c.entry)[0]!.role, look_kind: "motion", look: [key],
      options: {}, why: "", binding: { kind: "widget", owner, path, owns: ["props.dyn.motion." + leaf], valueMap } };
  });
}
const delays = motion("extra-wait-before-it-starts", "delay_s", "motion.in.delay_ms").map(r => ({ ...r, factor: 1000 }));
const delay = delays.find(r => r.entry === "part-headline")!;

it("keeps the existing scalar mappings and an exact directly owned count value", () => {
  expect(inventory).toHaveLength(1715); // 1714 and part-bars-chart/animation/all-bars-take
  const from = find("part-headline/animation/count-up-from");
  expect(from.declared.owns).toEqual(["props.dyn.count_up.from"]);
  const count: MapRow = { ...from.row!, kind: "look", role: "headline", look_kind: "motion", look: ["motion.count.from"],
    why: "", binding: { ...from.declared, kind: "widget" } };
  accept([...MAP_ROWS.filter(r => r.kind === "look" && r.binding.kind === "scalar"), count]);
});

it("accepts the timeline's exact entrance leaf with every real appearance choice", () => {
  expect(timeline).toHaveLength(220);
  const entrances = motion("how-it-appears", "enter", "motion.in.type", MOTION_VALUE_MAP.appear);
  expect(entrances).toHaveLength(55);
  for (const r of entrances) expect(find(r.control).declared.owns).toEqual(["props.dyn.motion"]);
  accept(entrances);
});

it("round-trips covered timeline choices and converts the covered wait from seconds to milliseconds", () => {
  expect(delays).toHaveLength(55);
  for (const r of delays) expect(find(r.control).evidence).toBe("covered");
  const periods = motion("pulse-period", "pulse_s", "motion.loop.duration_ms").map(r => ({ ...r, factor: 1000 }));
  const covered = [...delays, ...periods, ...motion("starts", "start", "motion.in.start", MOTION_VALUE_MAP.starts),
    ...motion("keeps-drawing-attention", "loop", "motion.loop.effect", MOTION_VALUE_MAP.attention)];
  expect(covered.map(censusKey).sort()).toEqual(timeline.filter(c => c.evidence === "covered").map(censusKey).sort());
  accept(covered);
  expect(oldFieldOf(delay, { props: { dyn: { motion: { delay_s: 1.25 } } } }))
    .toEqual({ stored: 1.25, look: { "motion.in.delay_ms": 1250 } });
  expect(i5.strictProblems({ ...delay, factor: 1 })).toContainEqual(expect.objectContaining({ check: "write-through" }));
});

it("requires the exact inspector option, stored value and path even when another option uses that path", () => {
  const border = find("part-choice/style/border");
  const { path, valueMap } = border.declared;
  const options = valueMap.map(e => ({ ...e, path: e.path ?? path }));
  const row = { ...border.row!, binding: { ...border.row!.binding, path: "", valueMap: options } };
  accept([row]);
  const override = options.find(e => e.path !== path)!;
  for (const bad of [{ ...override, path }, { ...override, option: options[0]!.option }]) {
    reject({ ...row, binding: { ...row.binding, valueMap: options.map(e => e === override ? bad : e) } }, bad.path);
  }
});

it("rejects siblings, extra owned and option paths, a wrong owner and unsupported list storage", () => {
  const sibling = "props.dyn.motion.start", extra = "props.dyn.motion.unstored";
  const b = delay.binding;
  reject({ ...delay, binding: { ...b, owns: [sibling] } }, sibling);
  reject({ ...delay, binding: { ...b, owns: [...b.owns!, extra] } }, extra);
  reject({ ...delay, binding: { ...b, valueMap: [{ ...MOTION_VALUE_MAP.starts[0]!, path: sibling }] } }, sibling);
  reject({ ...delay, binding: { ...b, owner: "frame" } }, "frame");
  const image = find("theme-frame/logos/images/alignment");
  const path = "images.$row.align";
  reject({ ...image.row!, kind: "look", role: "header_row", look_kind: "value", look: ["text.align"],
    binding: { kind: "widget", owner: "frame", path: "", owns: [path], valueMap: [] } }, path);
});

it("uses the supplied inspector even when a real covering widget is duplicated or moved", () => {
  const cover = find(delay.control).covering[0]!;
  const other = find("part-choice/animation/how-it-appears");
  const duplicated = { ...inspector, [other.control]: cover.binding };
  const ambiguous = census([delay], duplicated);
  expect(ambiguous.problems).toContainEqual(expect.stringContaining("ambiguous covering widgets: " + censusKey(delay)));
  expect(ambiguous.mapped.some(c => c.row === delay)).toBe(false);
  const { [cover.control]: removed, ...moved } = duplicated;
  const result = census([delay], moved);
  expect(result.controls.get(censusKey(other))?.binding).toEqual(cover.binding);
  expect(result.controls.get(censusKey(delay))?.evidence).toBe("covered");
  expect(result.storageFailures).toContainEqual(expect.stringContaining(delay.control));
  expect(result.mapped.some(c => c.row === delay)).toBe(false);
});
