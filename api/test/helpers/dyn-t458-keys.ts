import { AFTER_KEY, checkOf, phaseKeys } from "../../scripts/dyn-look/check7";
import { LOOK_SHAPE, lookKeyOffered, ROLES, type RoleDef } from "../../src/public/leadgen/look/index";
import { lookSpecOn, type LookSpec } from "../../src/public/leadgen/look/shape";

// Independent denominator, including item-only roles (Check 7 suite). Undeclared
// states never appear in the inspector. Do not remove a key for lacking a probe.
export const indexed = (role: RoleDef) => (LOOK_SHAPE.field_forms?.indexed_markup ?? [])
  .filter(field => field.role === role.id).map(field => field.key);
export const targets = ROLES.filter(role => role.elements.length || indexed(role).length);
export function offers(role: RoleDef) {
  if (!role.elements.length) return indexed(role);
  const phases = (group: string, names: readonly string[], values: Record<string, LookSpec>) =>
    names.flatMap(name => Object.keys(values).map(k => group + "." + name + "." + k));
  return [...new Set([...Object.keys(LOOK_SHAPE.values),
    ...phases("state", Object.keys(role.states ?? {}), LOOK_SHAPE.states.values),
    ...phases("motion", LOOK_SHAPE.motion.phases, LOOK_SHAPE.motion.values), ...indexed(role)])]
    .filter(key => lookKeyOffered(role.id, key === AFTER_KEY ? "place.above_after.headline" : key));
}
export function gaps(role: RoleDef) {
  const measured = new Set(role.elements.length ? phaseKeys(role).keys : indexed(role));
  return offers(role).filter(key => !measured.has(key) || !checkOf(key)).map(key => role.id + " " + key);
}
export function options(role: RoleDef, key: string): (string | boolean)[] {
  const leaf = key.split(".")[2]!;
  const spec = key.startsWith("motion.") ? LOOK_SHAPE.motion.values[leaf]
    : key.startsWith("state.") ? LOOK_SHAPE.states.values[leaf] : LOOK_SHAPE.values[key];
  function values(rule: LookSpec): (string | boolean)[] {
    if (rule === "bool") return [true, false];
    return typeof rule === "object" ? [...(rule.enum ?? []), ...(rule.oneOf ?? []).flatMap(values)] : [];
  }
  const on = spec && lookSpecOn(spec, role.id);
  return on ? values(on) : [];
}
