// Pure validator for a look-shape v1 proposal (no fs, no DOM; Worker-safe).
// Every key and value is checked against the shape JSON itself, so the shape stays the one source of truth.
import type { LookShape, ValueSpec } from "./types";

const FORBIDDEN = new Set(["dyn", "display_mode", "continue_timing"]);
const HEX = /^#[0-9a-f]{6}([0-9a-f]{2})?$/i;
const AFTER = "place.above_after.";

type Obj = Record<string, unknown>;
const isObj = (x: unknown): x is Obj => !!x && typeof x === "object" && !Array.isArray(x);
const roleIds = (shape: LookShape) => new Set(shape.roles.map((r) => r.id));

/** The value rule for a stored key (with or without the desktop suffix), or why the key cannot be stored. */
function specOf(key: string, shape: LookShape): { spec: ValueSpec } | { issue: string } {
  const base = key.endsWith(shape.desktop.suffix) ? key.slice(0, -shape.desktop.suffix.length) : key;
  if (base.split(".").some((s) => FORBIDDEN.has(s))) return { issue: `forbidden key name: ${key}` };
  let spec: ValueSpec | undefined;
  const [head, name = "", value = "", ...rest] = base.split(".");
  if (base.startsWith(AFTER)) spec = roleIds(shape).has(base.slice(AFTER.length)) ? shape.values[`${AFTER}<role>`] : undefined;
  else if (head === "state" && !rest.length && shape.states.names.includes(name)) spec = shape.states.values[value];
  else if (head === "motion" && !rest.length && shape.motion.phases.includes(name)) spec = shape.motion.values[value];
  else if (!base.includes("<")) spec = shape.values[base];
  return spec === undefined ? { issue: `key not in shape: ${key}` } : { spec };
}

const inRange = (v: number, r: unknown) => Array.isArray(r) && v >= (r[0] as number) && v <= (r[1] as number);
const onStep = (v: number, step: unknown) => typeof step !== "number" || Math.abs(v / step - Math.round(v / step)) < 1e-6;

/** null when `v` fits `spec`; else a short reason. */
function fits(v: unknown, spec: ValueSpec, shape: LookShape): string | null {
  if (typeof spec === "string") {
    if (spec === "colour") return typeof v === "string" && (HEX.test(v) || (shape.colour_roles ?? []).includes(v)) ? null : "not a colour";
    if (spec === "font") return typeof v === "string" && v.trim() !== "" ? null : "not a font name";
    if (spec === "bool") return typeof v === "boolean" ? null : "not true/false";
    if (spec === "curve") return shape.curve === undefined ? "no curve in shape" : fits(v, shape.curve, shape);
    return `unknown unit ${spec}`;
  }
  if (Array.isArray(spec.oneOf)) {
    // Stored as a string ("24px", "1.3x", "50%", "auto") when the shape says so; else the value itself.
    if (spec.stored !== undefined) {
      if (typeof v !== "string") return "not a string";
      const m = /^(-?\d+(?:\.\d+)?)(px|x|%)$/.exec(v);
      const ok = (spec.oneOf as Obj[]).some((o) => {
        if (!m) return Array.isArray(o.enum) && o.enum.includes(v);
        const n = Number(m[1]);
        if (m[2] === "px") return o.px !== undefined && fits(n, o, shape) === null;
        if (m[2] === "%") return o.pct !== undefined && fits(n, o, shape) === null;
        return o.num !== undefined && o.unit === "x" && fits(n, o, shape) === null;
      });
      return ok ? null : "not an allowed value";
    }
    return (spec.oneOf as ValueSpec[]).some((o) => fits(v, o, shape) === null) ? null : "not an allowed value";
  }
  if (Array.isArray(spec.enum)) return spec.enum.includes(v) ? null : "not in the list";
  if (spec.px !== undefined) {
    const step = typeof spec.step === "number" ? spec.step : 1; // text.size: step 0.5
    return typeof v === "number" && Number.isInteger(v / step) && inRange(v, spec.px) ? null : "not a pixel step in range";
  }
  if (spec.int !== undefined)
    return Number.isInteger(v) && inRange(v as number, spec.int) && onStep(v as number, spec.step) ? null : "not a whole number in range";
  if (spec.num !== undefined || spec.pct !== undefined)
    return typeof v === "number" && Number.isFinite(v) && inRange(v, spec.num ?? spec.pct) && onStep(v, spec.step) ? null : "not a number in range";
  if (isObj(spec.object)) {
    if (!isObj(v)) return "not an object";
    const fields = spec.object as Record<string, ValueSpec>;
    if (Object.keys(v).some((k) => !(k in fields))) return "unknown field";
    for (const [k, s] of Object.entries(fields)) if (fits(v[k], s, shape) !== null) return `field ${k} ${fits(v[k], s, shape)}`;
    return null;
  }
  if (spec.cubicBezier !== undefined) {
    const n = Array.isArray(v) && v.length === 4 && v.every((x) => typeof x === "number") ? (v as number[]) : null;
    const ok = !!n && n.every((x, i) => inRange(x, i % 2 ? [-2, 3] : [0, 1]));
    return ok ? null : "not a curve";
  }
  return "unknown value rule";
}

/** null when (role, key, value) can be stored under the shape; else the issue. */
export function lookIssue(role: string, key: string, value: unknown, shape: LookShape): string | null {
  if (FORBIDDEN.has(role)) return `forbidden role name: ${role}`;
  if (!roleIds(shape).has(role)) return `role not in shape: ${role}`;
  const s = specOf(key, shape);
  if ("issue" in s) return s.issue;
  const bad = fits(value, s.spec, shape);
  return bad ? `${role}.${key} = ${JSON.stringify(value)}: ${bad}` : null;
}

/** Issues of a ProposalV1 against the shape; [] = valid. */
export function validateProposalV1(p: unknown, shape: LookShape): string[] {
  if (!isObj(p)) return ["proposal is not an object"];
  const out: string[] = [];
  if (p.version !== 1) out.push("version must be 1");
  if (!isObj(p.theme)) out.push("theme is not an object");
  else
    for (const [role, keys] of Object.entries(p.theme)) {
      if (!isObj(keys)) out.push(`theme.${role} is not an object`);
      else for (const [k, v] of Object.entries(keys)) { const i = lookIssue(role, k, v, shape); if (i) out.push(`theme: ${i}`); }
    }
  if (!Array.isArray(p.parts)) out.push("parts is not a list");
  else
    p.parts.forEach((x: unknown, n) => {
      if (!isObj(x)) return out.push(`parts[${n}] is not an object`);
      if (typeof x.section !== "string" || !x.section) out.push(`parts[${n}] has no section`);
      if (typeof x.partType !== "string" || !x.partType) out.push(`parts[${n}] has no partType`);
      if (!Number.isInteger(x.partIndex) || (x.partIndex as number) < 0) out.push(`parts[${n}] partIndex must be 0 or more`);
      const i = lookIssue(String(x.role), String(x.key), x.value, shape);
      if (i) out.push(`parts[${n}]: ${i}`);
    });
  if (!Array.isArray(p.unmapped)) out.push("unmapped is not a list");
  return out;
}
