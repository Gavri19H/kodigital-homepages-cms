// X64 (b): old controls use seconds, stored motion looks and the CSS writer use milliseconds.
import { describe, expect, it } from "vitest";
import { lookCss } from "../src/public/leadgen/look/css";
import { MAP_ROWS, type MapRow } from "../src/public/leadgen/look/map/index";
import { effectiveLook, oldFieldOf } from "../src/public/leadgen/look/project";
import { lookSaveRequests, planLookSave, type LookSavePlan } from "../src/public/leadgen/look/save";
import type { Looks } from "../src/public/leadgen/look/shape";
import { partLookEdits, partReadBack, partWithoutEchoes, shownField } from "../src/public/leadgen/look/write-through";

const duration = "motion.count.duration_ms";
const delay = "motion.in.delay_ms";
const countRow: MapRow = {
  ...MAP_ROWS.find(r => r.control === "part-headline/animation/count-up-time")!,
  kind: "look", look_kind: "motion", look: [duration], factor: 1000, why: "",
};
const delayRow: MapRow = {
  ...countRow, control: "part-headline/animation/extra-wait-before-it-starts", look: [delay],
  binding: { owner: "part", path: "props.dyn.motion.delay_s", valueMap: [] },
};
const node = { type: "QuestionHeadline", question_id: "q1" };
const count = (seconds: unknown) => ({ ...node, props: { dyn: { count_up: { seconds } } } });
const wait = (delay_s: unknown) => ({ ...node, props: { dyn: { motion: { start: "delay", delay_s } } } });
const projected = (row: MapRow, record: unknown) =>
  effectiveLook("headline", { rows: [row], old: { part: { node: record } } });
const input = (row: MapRow, record: unknown) => ({
  scope: "part" as const, targetId: "s", rows: [row],
  current: { section: { content_json: { components: [record] } }, nodePath: [0] },
});
const control = (row: MapRow, record: unknown, value: unknown) =>
  planLookSave({ ...input(row, record), control: { id: row.control, value } });
function savedContent(plan: LookSavePlan) {
  const body = JSON.parse(JSON.stringify(lookSaveRequests(plan)[0]!.body));
  return body.content_json as { components: [typeof node & { look: Looks }] };
}

describe("X64 mapping factors", () => {
  // The wait, not the count-up time: how a headline counts stays in its own field when it is saved (S0-0075).
  it("projects fractional seconds, saves one value, draws it in ms and reads the exact seconds back", () => {
    // The products of 1.001 and 2.007 land on opposite sides of the whole millisecond in binary.
    for (const [seconds, ms] of [[1.375, 1375], [1.001, 1001], [2.007, 2007]] as const) {
      const record = { ...node, props: { dyn: { motion: { delay_s: seconds } } } };
      const look = { [delay]: ms };
      expect(oldFieldOf(delayRow, record)).toEqual({ stored: seconds, look });
      expect(projected(delayRow, record)).toEqual(look);
      const saved = savedContent(control(delayRow, record, seconds));
      expect(saved).toEqual({ components: [{ ...node, props: { dyn: {} }, look: { headline: look } }] });
      const stored = saved.components[0];
      expect(lookCss(".page", stored.look, { desktopMin: "900px" })).toContain(`--lg-look-motion-in-delay_ms:${ms}ms!important`);
      expect(shownField(delayRow, stored, stored.look)).toEqual({ path: "props.dyn.motion.delay_s", stored: seconds, look });
      const view = partReadBack(saved, [delayRow]) as typeof saved;
      expect(view.components[0]).toEqual({ ...record, look: stored.look });
      expect(partLookEdits(saved, view, [delayRow], true)).toEqual([]);
      expect(partWithoutEchoes(saved, view, [delayRow])).toEqual(saved);

      // Planted inverse: return milliseconds to the seconds control. This must fail the same echo check.
      const wrong = partReadBack(saved, [{ ...delayRow, factor: 1 }]);
      expect(partLookEdits(saved, wrong, [delayRow], true)).toEqual([{ row: delayRow, value: ms, nodePath: [0] }]);
    }
  });

  it("keeps zero distinct from an absent or reset delay", () => {
    const look = { headline: { [delay]: 0 } };
    expect(projected(delayRow, wait(0))).toEqual(look.headline);
    expect(control(delayRow, wait(0), 0).looks).toEqual(look);
    expect(shownField(delayRow, node, look)?.stored).toBe(0);
    expect(shownField(delayRow, node, { headline: {} })).toBeUndefined();
    for (const missing of [null, undefined]) {
      expect(projected(delayRow, wait(missing))).toEqual({});
      expect(control(delayRow, wait(0), missing).looks).toEqual({ headline: { [delay]: null } });
    }
  });

  it("validates both limits after scaling and refuses fractional milliseconds and lossy products", () => {
    for (const [row, record, key, seconds, ms] of [
      [countRow, count, duration, 10, 10000], [delayRow, wait, delay, 30, 30000],
    ] as const) {
      const looks = { headline: { [key]: ms } };
      expect(projected(row, record(seconds))).toEqual(looks.headline);
      expect(control(row, record(seconds), seconds).looks).toEqual(looks);
      expect(shownField(row, node, looks)?.stored).toBe(seconds);
      expect(() => control(row, node, seconds + 0.001)).toThrow(`whole number from 0 to ${ms}`);
      // 0.043000000000000003 * 1000 is 43, but 43 / 1000 is a different number.
      for (const bad of [seconds + 0.001, -0.001, 1.2345, 0.043000000000000003, "1", NaN, Infinity]) {
        expect(projected(row, record(bad))).toEqual({});
        expect(() => control(row, node, bad)).toThrow();
      }
      for (const bad of [ms + 1, 0.5, -1]) expect(shownField(row, node, { headline: { [key]: bad } })).toBeUndefined();
    }
    for (const factor of [0, NaN, Infinity]) {
      const row = { ...countRow, factor };
      expect(projected(row, count(1))).toEqual({});
      expect(() => control(row, node, 1)).toThrow();
      expect(shownField(row, node, { headline: { [duration]: 0 } })).toBeUndefined();
    }
  });

  it("saves a direct look edit in milliseconds and divides only when showing the old control", () => {
    const record = wait(2);
    const changes = { [delay]: 1001 };
    const saved = savedContent(planLookSave({ ...input(delayRow, record), role: "headline", changes }));
    const stored = saved.components[0];
    expect(stored.look).toEqual({ headline: changes });
    expect(effectiveLook("headline", { rows: [delayRow], node: stored.look, old: { part: { node: record } } })).toEqual(changes);
    expect(lookCss(".page", stored.look, { desktopMin: "900px" })).toContain("--lg-look-motion-in-delay_ms:1001ms!important");
    expect(shownField(delayRow, stored, stored.look)?.stored).toBe(1.001);
    expect(partReadBack(saved, [delayRow])).toEqual({ components: [{ ...wait(1.001), look: stored.look }] });
  });

  it("leaves unscaled rows and explicit numeric options alone and uses the row's own factor", () => {
    const { factor, ...plain } = countRow;
    const option = { ...countRow, options: { "2": { [duration]: 625 } },
      binding: { ...countRow.binding, valueMap: [{ option: "Short", stored: 2 }] } };
    for (const [row, value, expected] of [[plain, 2, 2], [option, 2, 625], [{ ...countRow, factor: 100 }, 2, 200]] as const) {
      const looks = { headline: { [duration]: expected } };
      expect(projected(row, count(value))).toEqual(looks.headline);
      expect(control(row, count(value), value).looks).toEqual(looks);
      expect(shownField(row, node, looks)?.stored).toBe(value);
    }
  });
});
