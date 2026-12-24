// Check 7 and I3 share phaseKeys. Expand the raw v2 rules independently of the validator and the drawing tables.
import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { AFTER_KEY, PHASE_STATES, STATE_EXPECT, checkOf, phaseKeys } from "../scripts/dyn-look/check7";
import { ROLES, roleById, type LookShape, type LookSpec, type RoleDef, type StateName } from "../src/public/leadgen/look/index";

const raw = JSON.parse(readFileSync(new URL("../src/public/leadgen/look/shape.v2.json", import.meta.url), "utf8")) as LookShape;
const names = raw.states.names as readonly StateName[];
// A role with a tick and a role-specific variant can exercise the entire shape, including states no role declares yet.
const allStates: RoleDef = {
  ...roleById("answer_card")!,
  states: Object.fromEntries(names.map(name => [name, `&.${name}`])),
};
const roles = [...ROLES, allStates];
/** State values only the progress names have, so no other role walks them. */
const NAMES_ONLY = ["state.picked.text_weight", "state.upcoming.text_weight"];

function expected(role: RoleDef) {
  const allowed = (spec: LookSpec) => typeof spec === "string" ||
    (!spec.not_on?.includes(role.id) && (!spec.enum_per_role || Object.hasOwn(spec.enum_per_role, role.id)));
  const ordinary = Object.entries(raw.values).filter(([, spec]) => allowed(spec)).map(([key]) => key);
  const states: string[] = [], motion: string[] = [];
  for (const name of names) {
    if (!role.states?.[name]) continue;
    for (const [value, spec] of Object.entries(raw.states.values)) {
      if (!allowed(spec) || (typeof spec === "object" && spec.only_on && !spec.only_on.includes(name))) continue;
      if (value === "tick" && !role.elements.some(el => el.tick)) continue;
      states.push(`state.${name}.${value}`);
    }
  }
  for (const phase of raw.motion.phases) {
    for (const [value, spec] of Object.entries(raw.motion.values)) {
      if (!allowed(spec) || (typeof spec === "object" && spec.only_on_phase && !spec.only_on_phase.includes(phase))) continue;
      motion.push(`motion.${phase}.${value}`);
    }
  }
  return { ordinary, states, motion };
}

describe("check 7 v2 phase keys", () => {
  it("keeps every ordinary key allowed by not_on and enum_per_role, with one above_after placeholder", () => {
    expect(AFTER_KEY).toBe("place.above_after.<role>");
    for (const role of roles) {
      const ordinary = phaseKeys(role).keys.filter(k => !k.startsWith("state.") && !k.startsWith("motion."));
      expect(ordinary, role.id).toEqual(expected(role).ordinary);
    }
    expect(new Set(roles.flatMap(r => phaseKeys(r).keys.filter(k => !k.startsWith("state.") && !k.startsWith("motion."))))).toEqual(new Set(Object.keys(raw.values)));
  });

  it("covers every declared state and names exactly the unavailable states as skipped", () => {
    expect(PHASE_STATES).toEqual(names);
    for (const role of roles) {
      const { keys, skipped } = phaseKeys(role);
      const declared = Object.keys(role.states ?? {});
      const found = keys.filter(k => k.startsWith("state.")).map(k => k.split(".")[1]);
      expect(new Set(found), role.id).toEqual(new Set(declared));
      expect(skipped, role.id).toEqual(names.filter(name => !declared.includes(name)));
    }
  });

  it("applies only_on, role exclusions and the tick selector independently", () => {
    // Remove the selector on a role that normally has one, even as the registry gains more no_step declarations.
    const noTick: RoleDef = {
      ...allStates, elements: [{ part: "frame", selector: ".example", tick: "" }], states: { no_step: "&.no_step" },
    };
    const deniedTick = { ...allStates, id: "progress_label" };
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    try {
      for (const role of [...roles, deniedTick, noTick]) {
        expect(phaseKeys(role).keys.filter(k => k.startsWith("state.")), role.id).toEqual(expected(role).states);
      }
      expect(log).toHaveBeenCalledWith(expect.stringContaining(`${noTick.id} page 390 state.no_step.tick: X56`));
    } finally { log.mockRestore(); }
  });

  it("includes exactly the legal motion pairs across all phases on every role", () => {
    for (const role of roles) {
      const motion = phaseKeys(role).keys.filter(k => k.startsWith("motion."));
      expect(motion, role.id).toEqual(expected(role).motion);
      expect(motion, role.id).toHaveLength(raw.count.motion!);
    }
  });

  it("recognises underscores in both the state name and the value name", () => {
    const { keys } = phaseKeys({ ...allStates, states: { no_step: "&.no_step" } });
    expect(keys).toContain("state.no_step.visible");
    expect(keys).toContain("state.no_step.border_width");
    expect(checkOf("state.no_step.border_width")).toBeDefined();
    expect(checkOf("state.no_step.border_width")).toBe(STATE_EXPECT.border_width);
    expect(checkOf("state.no_step.text_colour")).toBe(STATE_EXPECT.text_colour);
  });

  it("walks the picked step names' weight on the progress names and nowhere else", () => {
    for (const role of roles) {
      const { keys } = phaseKeys(role);
      // The coming steps have no selector on the role: that weight is not drawn from the look sheet, so check 7 cannot walk it.
      expect(NAMES_ONLY.filter(key => keys.includes(key)), role.id).toEqual(role.id === "progress_label" ? [NAMES_ONLY[0]] : []);
    }
    expect(roleById("progress_label")!.states).not.toHaveProperty("upcoming");
  });

  it("detects planted omissions and retains applicable keys even with a missing expectation", () => {
    const { ordinary, states, motion } = expected(allStates);
    const matrix = [...ordinary, ...states, ...motion];
    const missing = (keys: string[]) => matrix.filter(key => !keys.includes(key));
    const fill = STATE_EXPECT.fill!;
    expect(checkOf("state.picked.fill")).toBeDefined();
    try {
      Reflect.deleteProperty(STATE_EXPECT, "fill");
      expect(checkOf("state.picked.fill")).toBeUndefined();
      const { keys, skipped } = phaseKeys(allStates);
      expect(skipped).toEqual([]);
      expect(missing(keys)).toEqual([]);
      expect(keys).toHaveLength(raw.count.total! - (Object.keys(raw.values).length - ordinary.length) - NAMES_ONLY.length);
      const dropped = ["box.visible", "state.picked.fill", "state.no_step.visible", "motion.count.in_turn"];
      expect(missing(keys.filter(key => !dropped.includes(key)))).toEqual(dropped);
    } finally { Object.assign(STATE_EXPECT, { fill }); }
  });
});
