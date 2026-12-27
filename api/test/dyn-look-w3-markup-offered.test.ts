import { expect, it, vi } from "vitest";
import { lookPanelRole, panelKeyOffered } from "../src/admin/leadgen/look-panel/model";
import * as map from "../src/public/leadgen/look/map/index";
import { lookSpecOf } from "../src/public/leadgen/look/project";
import { LOOK_ROLES, LOOK_SHAPE } from "../src/public/leadgen/look/shape";

const { values, states, motion } = LOOK_SHAPE;
const markupKeys = [
  ...Object.keys(values),
  ...states.names.flatMap(name => Object.keys(states.values).map(value => `state.${name}.${value}`)),
  ...motion.phases.flatMap(phase => Object.keys(motion.values).map(value => `motion.${phase}.${value}`)),
].filter(key => {
  const spec = lookSpecOf(key);
  return typeof spec === "object" && spec.reader === "markup";
});

function tabKeys(role: string) {
  return lookPanelRole(role).tabs.flatMap(tab => tab.keys.map(item => item.key));
}

it("offers each markup key exactly where the role has a drawing row", () => {
  expect(markupKeys).toEqual(expect.arrayContaining(["place.region", "place.row", "place.variant", "state.picked.marker"]));
  for (const role of LOOK_ROLES) {
    const keys = tabKeys(role);
    for (const key of markupKeys) {
      const mapped = map.rowsForKey(role, key).some(row => row.kind === "look");
      const perItem = LOOK_SHAPE.field_forms!.indexed_markup.some(f => f.role === role && f.key === key);
      const frameOnly = LOOK_SHAPE.field_forms!.frame_markup![role]?.includes(key) ?? false;
      if (frameOnly) expect(map.rowsForKey(role, key).some(row => row.kind === "look" && row.binding.owner === "frame"),
        `${role} ${key} on the frame`).toBe(true);
      if (perItem || frameOnly) expect(mapped, `${role} ${key} has a dedicated editor`).toBe(true);
      expect(keys.includes(key), `${role} ${key} in tabs`).toBe(mapped && !perItem && !frameOnly);
      expect(panelKeyOffered(role, key), `${role} ${key}`).toBe(mapped && !perItem && !frameOnly);
    }
    for (const scope of ["theme", "funnel"] as const) {
      const scoped = lookPanelRole(role, undefined, scope).tabs.flatMap(tab => tab.keys.map(item => item.key));
      for (const key of markupKeys) {
        const expected = keys.includes(key) && !(role === "slot" && key === "place.row");
        expect(scoped.includes(key), `${scope} ${role} ${key} in tabs`).toBe(expected);
        expect(panelKeyOffered(role, key, scope), `${scope} ${role} ${key}`).toBe(expected);
      }
    }
  }
});

it("a planted look row enables only its own role and key while CSS controls stay available", () => {
  const role = "progress_row", key = "place.region";
  const row: map.MapRow = {
    control: "test/region", entry: "theme-progress", role, kind: "look", look_kind: "value",
    binding: { owner: "frame", path: "progress.position", valueMap: [] },
    look: [key], options: {}, desktop: false, owner: "S2", why: "",
  };
  const lookup = vi.spyOn(map, "rowsForKey").mockReturnValue([]);
  try {
    expect(tabKeys(role)).not.toContain(key);
    expect(tabKeys(role)).toContain("place.gap");
    lookup.mockImplementation((r, k) => r === role && k === key ? [row] : []);
    expect(panelKeyOffered(role, key)).toBe(true);
    expect(tabKeys(role)).toContain(key);
    expect(tabKeys(role)).not.toContain("place.row");
    expect(tabKeys("headline")).not.toContain(key);
  } finally {
    lookup.mockRestore();
  }
});
