// X64. Load the fixtures through the real catalogue indexes without changing the shipped rows.
import { describe, expect, it, vi } from "vitest";
import { rowsFor, rowsForKey, rowsForRole, type MapRow } from "../src/public/leadgen/look/map/index";
import { funnelLooksWithOldFields, nodesWithOldLooks } from "../src/public/leadgen/look/precedence";
import { effectiveLook, lookSources, oldFieldOf, type StoredLooks } from "../src/public/leadgen/look/project";
import { LOOK_ROLES, type Looks, type LookScope } from "../src/public/leadgen/look/shape";

const { local, desktop, mixed } = vi.hoisted(() => {
  const local: MapRow = {
    control: "test/height", entry: "part-headline", kind: "look", look_kind: "value", role: "headline",
    binding: { owner: "part", path: "layout.title_height", valueMap: [] }, look: ["size.height"], options: {},
    companions: { "size.min_height": 0, "headline:box.pad.top": 0, "box.visible": false, "headline:size.height": "auto" },
    desktop: false, owner: "S2", why: "",
  };
  const desktop: MapRow = {
    ...local, control: "test/position", look_kind: "preset", desktop: true,
    binding: { owner: "part", path: "layout.title_position", valueMap: [] }, look: ["text.align"],
    options: { middle: { "text.align": "center", "text.italic": true }, inherit: {} },
    companions: { "box.visible": false, "slot:place.align": "center", "slot:box.visible@desktop": true },
  };
  const mixed: MapRow = {
    ...local, control: "test/mixed", companions: {
      "progress_label:place.variant": "label", "progress_label:text.weight": 700, "progress_row:place.variant": "label",
      "unknown:text.size": 18, ":text.size": 18, "slot:": 0, "slot:place.align:extra": "center",
      "slot:box.nope": 3, "slot:text.size": -1, "box.visible": "false",
    },
  };
  return { local, desktop, mixed };
});
vi.mock("../src/public/leadgen/look/map/part-headline.json", () => ({ default: [local, desktop, mixed] }));

const node = { type: "QuestionHeadline", layout: { title_position: "middle" } };
const old = (row: MapRow, level: LookScope) => ({ from: "old", level, control: row.control });

function checkIndexes(row: MapRow, record: unknown, expected: Looks) {
  expect(rowsFor(row.entry)).toContain(row);
  for (const role of [...LOOK_ROLES, "unknown", ""]) {
    const values = expected[role];
    const byRole = rowsForRole(role).filter(r => r === row);
    expect(byRole, role).toEqual(values ? [row] : []);
    const src = { rows: [row], old: { part: { node: record } } };
    expect(effectiveLook(role, src), role).toEqual(values ?? {});
    const keys = Object.keys(values ?? {});
    expect(lookSources(role, src), role).toEqual(Object.fromEntries(keys.map(k => [k, old(row, "part")])));
    for (const key of keys) {
      const byKey = rowsForKey(role, key).filter(r => r === row);
      expect(byKey, `${role} ${key}`).toEqual(byRole);
      expect(effectiveLook(role, { ...src, rows: byKey })).toEqual(values);
    }
  }
}

describe("X64 companion projections", () => {
  it("indexes local constants once and keeps the primary conversion and falsy values", () => {
    const record = { layout: { title_height: 0 } };
    const look = { "size.height": "0px", "size.min_height": 0, "box.pad.top": 0, "box.visible": false };
    checkIndexes(local, record, { headline: look });
    expect(oldFieldOf(local, record)).toEqual({ stored: 0, look });
    expect(rowsForKey("headline", "headline:box.pad.top")).not.toContain(local);
  });

  it("indexes qualified constants on the destination alone and applies the desktop suffix exactly once", () => {
    const headline = { "text.align@desktop": "center", "text.italic@desktop": true, "box.visible@desktop": false };
    const slot = { "place.align@desktop": "center", "box.visible@desktop": true };
    checkIndexes(desktop, node, { headline, slot });
    expect(oldFieldOf(desktop, node)).toEqual({ stored: "middle", look: headline });
    for (const key of ["place.align", "slot:place.align@desktop", "box.visible@desktop@desktop", "text.align@desktop"]) {
      expect(rowsForKey("slot", key)).not.toContain(desktop);
    }
    expect(rowsForKey("headline", "place.align@desktop")).not.toContain(desktop);
    const saved = { slot: { "place.align@desktop": "end" } };
    const nodes = [node];
    for (const levels of [{ saved }, { funnel: saved }]) {
      expect(nodesWithOldLooks(nodes, levels)).toEqual([{ ...node, look: { slot: { "place.align@desktop": "center" } } }]);
    }
    expect(nodesWithOldLooks(nodes, { saved: { slot: { "place.align": "end" } } })).toBe(nodes);
    expect(node).not.toHaveProperty("look");
  });

  it("attributes every destination to the owning field at each level and lifts only competing keys", () => {
    const record = { dyn: { seconds: 1.25 } };
    const savedTheme = { slot: { "motion.in.delay_ms": 800 } };
    for (const [level, owner, field] of [
      ["part", "part", "node"], ["part", "section", "section"], ["funnel", "frame", "frame"],
      ["funnel", "theme", "theme"], ["funnel", "funnel-theme", "theme"], ["theme", "theme", "theme"],
    ] as const) {
      const row: MapRow = { ...local, control: `test/${owner}`, binding: { owner, path: "dyn.seconds", valueMap: [] },
        look: ["motion.in.duration_ms"], factor: 1000, companions: { "motion.in.delay_ms": 5, "slot:motion.in.delay_ms": 25 } };
      const src: StoredLooks = { rows: [row], old: { [level]: { [field]: record } } };
      expect(effectiveLook("headline", src)).toEqual({ "motion.in.duration_ms": 1250, "motion.in.delay_ms": 5 });
      expect(lookSources("headline", src)).toEqual({ "motion.in.duration_ms": old(row, level), "motion.in.delay_ms": old(row, level) });
      expect(effectiveLook("slot", src)).toEqual({ "motion.in.delay_ms": 25 });
      expect(lookSources("slot", src)).toEqual({ "motion.in.delay_ms": old(row, level) });
      const direct = { ...src, [level === "part" ? "node" : level === "funnel" ? "funnelTheme" : "savedTheme"]: savedTheme };
      expect(effectiveLook("slot", direct)).toEqual(savedTheme.slot);
      expect(lookSources("slot", direct)).toEqual({ "motion.in.delay_ms": { from: level } });
      if (level === "funnel") {
        expect(funnelLooksWithOldFields(undefined, savedTheme, record, record, [row])).toEqual({ slot: { "motion.in.delay_ms": 25 } });
        expect(funnelLooksWithOldFields(undefined, savedTheme, {}, {}, [row])).toBeUndefined();
      }
    }
  });

  it("resolves direct keys independently of the primary, other companions and lower levels", () => {
    const slot = { "place.align@desktop": "end" };
    const savedTheme = { slot: { ...slot, "box.visible@desktop": false } };
    const src: StoredLooks = { rows: [desktop], savedTheme, old: { part: { node } },
      node: { headline: { "text.align@desktop": "right" }, slot } };
    expect(effectiveLook("slot", src)).toEqual({ ...slot, "box.visible@desktop": true });
    expect(lookSources("slot", src)).toEqual({ "place.align@desktop": { from: "part" }, "box.visible@desktop": old(desktop, "part") });
    expect(effectiveLook("headline", src)["text.align@desktop"]).toBe("right");
    const nodes = [{ ...node, look: src.node }];
    expect(nodesWithOldLooks(nodes, { saved: { slot } })).toBe(nodes);
    const frame = { ...desktop, binding: { ...desktop.binding, owner: "frame" } };
    const own = { slot };
    expect(funnelLooksWithOldFields(own, own, {}, node, [frame])).toBe(own);
    const later = { ...desktop, control: "test/later", companions: { "slot:place.align": "start" } };
    const ordered = { ...src, rows: [desktop, later], node: { slot: { "place.align@desktop": "invalid" } } };
    expect(effectiveLook("slot", ordered)["place.align@desktop"]).toBe("start");
    expect(lookSources("slot", ordered)["place.align@desktop"]).toEqual(old(later, "part"));
  });

  it("checks the destination's own shape and never creates constants without a usable source", () => {
    checkIndexes(mixed, { layout: { title_height: 30 } }, { headline: { "size.height": "30px" }, progress_label: { "place.variant": "label" } });
    for (const [role, key] of [["progress_label", "text.weight"], ["progress_row", "place.variant"], ["unknown", "text.size"],
      ["", "text.size"], ["slot", ""], ["slot", "place.align"], ["slot", "box.nope"], ["slot", "text.size"], ["headline", "box.visible"]] as const) {
      expect(rowsForKey(role, key)).not.toContain(mixed);
    }
    const primary = { "text.align@desktop": "center" };
    const direct = { rows: [desktop], node: { headline: primary } };
    expect(effectiveLook("headline", direct)).toEqual(primary);
    expect(effectiveLook("slot", direct)).toEqual({});
    expect(lookSources("slot", direct)).toEqual({});
    for (const src of [
      { rows: [desktop] }, { rows: [desktop], old: { funnel: { node } } },
      { rows: [{ ...desktop, binding: { ...desktop.binding, owner: "theme" } }], old: { funnel: { theme: node } } },
      ...[undefined, null, "missing", "inherit"].map(title_position => ({
        rows: [desktop], old: { part: { node: { layout: { title_position } } } },
      })),
      { rows: [mixed], old: { part: { node: { layout: { title_height: -1 } } } } },
    ]) {
      for (const role of ["headline", "slot", "progress_label"]) {
        expect(effectiveLook(role, src)).toEqual({});
        expect(lookSources(role, src)).toEqual({});
      }
    }
  });
});
