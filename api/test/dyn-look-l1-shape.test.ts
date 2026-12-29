// L1 (S2-2.1): the look shape in code. Owner: "the sections are, in the CMS logic, a designless card, and the theme
// define the design language". Table tests for look/shape.ts: every one of the 255 keys (one representative
// place.above_after role) gets valid values accepted and invalid ones rejected (range boundaries min, max, min−1,
// max+1, a fraction for whole numbers, step violations), every colour form, every enum member, the desktop twin,
// above_after with known and unknown roles, state and motion keys, structure issues, custom_styling per scope, and
// count = 255. The table is generated from shape.v2.json read here (not from the module), plus hand-written cases.
// `planted`: validators built over a mutated shape (ranges widened; text.weight step removed) must make the table
// report misses.
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { FUNNEL_TOKEN_ROLES } from "../src/public/leadgen/designs/colour";
import { THEME_RECORD_FONT_NAMES } from "../src/public/leadgen/designs/theme";
import type { DynIssue } from "../src/public/leadgen/dynamic/registry";
import {
  G1_ROLES, LOOK_ROLES, STATE_NAMES, lookKeyCount, parseLookKey, validateLook, type LookScope,
} from "../src/public/leadgen/look/index";
import { LOOK_SHAPE, lookValidator, type LookShape } from "../src/public/leadgen/look/shape";

const API = fileURLToPath(new URL("..", import.meta.url));
const SHAPE_FILE = join(API, "src/public/leadgen/look/shape.v2.json");
const INTERFACE_FILE = join(API, "../../../interface/look-shape.v2.json");
// v1 stays in the repo as the frozen record (v2 = v1 + additions, CR-S2-24).
const SHAPE_FILE_V1 = join(API, "src/public/leadgen/look/shape.v1.json");
const INTERFACE_FILE_V1 = join(API, "../../../interface/look-shape.v1.json");

type Obj = Record<string, unknown>;
type Spec = string | Obj;
interface RawShape {
  phone: { suffix: string };
  colour_roles: string[];
  field_forms: { frame_markup: Record<string, string[]> };
  values: Record<string, Spec>;
  states: { names: string[]; values: Record<string, Spec> };
  motion: { phases: string[]; values: Record<string, Spec> };
  curve: Spec;
  count: Record<string, number>;
  roles: { id: string }[];
  g1_roles: string[];
}
const RAW = JSON.parse(readFileSync(SHAPE_FILE, "utf8")) as RawShape;
const ROLE_IDS = RAW.roles.map(r => r.id);
const AFTER_ROLE = "headline";

const isObj = (v: unknown): v is Obj => v !== null && typeof v === "object" && !Array.isArray(v);
const fix = (n: number) => Number(n.toFixed(6));

// ---- value samples per rule, from the raw shape ----

interface Samples { good: unknown[]; bad: unknown[] }
const COLOUR_GOOD = [...RAW.colour_roles, "#1a2b3c", "#1A2B3C", "#1a2b3c80", "#1A2B3CFF", "#000000", "#ffffff00"];
const COLOUR_BAD = ["#fff", "#1a2b3", "#1a2b3c8", "#1a2b3c800", "#GGGGGG", "1a2b3c", "red", "brand_tertiary",
  "own_1a2b3c", "Brand_Primary", " #1a2b3c", "#1a2b3c ", "", 0x1a2b3c, true, ["#1a2b3c"]];
const CURVE_NAMES = ["linear", "ease", "ease-in", "ease-out", "ease-in-out"];
const CURVE_GOOD = [...CURVE_NAMES, [0, 0, 1, 1], [0.25, 0.1, 0.25, 1], [0, -2, 1, 3], [1, 3, 0, -2]];
const CURVE_BAD = ["Ease", "ease-in-out-back", "cubic-bezier(0,0,1,1)", "", 1, [1.1, 0, 1, 1], [-0.1, 0, 1, 1],
  [0, -2.1, 1, 1], [0, 0, 1, 3.1], [0, 0, 1.5, 1], [0, 0, 1], [0, 0, 1, 1, 1], ["0", 0, 1, 1], [0, 0, 1, null], {}];

/** Numbers for a [lo, hi] rule: good = boundaries (+ a point on the step); bad = min−1, max+1, a fraction for whole
 *  numbers, and for a step: one between steps and one step outside each end. */
function rangeSamples(lo: number, hi: number, whole: boolean, step?: number): { good: number[]; bad: number[] } {
  const good = [lo, hi, step ? fix(lo + step) : whole ? Math.round((lo + hi) / 2) : fix((lo + hi) / 2)];
  const bad = [fix(lo - 1), fix(hi + 1)];
  if (whole) bad.push(fix(lo + 0.5));
  if (step) bad.push(fix(lo + step / 2), fix(lo - step), fix(hi + step));
  return { good, bad };
}

const SPACE = ["xs", "sm", "md", "lg", "xl", "xxl"];
const RADIUS = ["sm", "md", "lg", "xl", "full"];
/** v2: a bad sample of one oneOf form that another form accepts (a plain number in range) is not bad. */
function acceptsNumber(spec: Spec, v: unknown, stored: boolean): boolean {
  if (!isObj(spec) || stored || typeof v !== "number") return false;
  const r = (spec.px ?? spec.int ?? spec.num) as [number, number] | undefined;
  const whole = !!spec.int || (!!spec.px && spec.step === undefined);
  return !!r && v >= r[0] && v <= r[1] && (!whole || Number.isInteger(v));
}

function samples(spec: Spec, stored = false): Samples {
  if (spec === "space_step") return { good: SPACE, bad: ["huge", "MD", " md", "s"] };
  if (spec === "radius_step") return { good: RADIUS, bad: ["round", "FULL", " sm", "xs"] };
  if (spec === "colour") return { good: COLOUR_GOOD, bad: COLOUR_BAD };
  if (spec === "font") return { good: [...THEME_RECORD_FONT_NAMES], bad: ["Arial", "inter", "Inter ", "", 1, null] };
  if (spec === "bool") return { good: [true, false], bad: ["true", 1, 0, "yes"] };
  if (spec === "curve") return { good: CURVE_GOOD, bad: CURVE_BAD };
  if (!isObj(spec)) throw new Error(`no samples for ${JSON.stringify(spec)}`);
  if (Array.isArray(spec.enum)) {
    const e = spec.enum as string[];
    const upper = e.map(v => v.toUpperCase()).find(v => !e.includes(v)) ?? `${e[0]} `;
    return { good: e, bad: ["nope", upper, ` ${e[0]}`, "", 1, [e[0]]] };
  }
  if (Array.isArray(spec.ratio)) {
    const [lo, hi] = spec.ratio as [number, number];
    const { good, bad } = rangeSamples(lo, hi, true);
    return {
      good: good.flatMap(n => [`${n}:${lo}`, `${lo}:${n}`]),
      bad: [...bad.flatMap(n => [`${n}:${lo}`, `${lo}:${n}`]), "01:2", "1:02", "1: 2", "1/2", "1:2:3", [1, 2]],
    };
  }
  const step = typeof spec.step === "number" ? spec.step : undefined;
  for (const [unit, whole, suffix] of [["px", step === undefined, "px"], ["int", true, ""], ["num", false, String(spec.unit ?? "")], ["pct", false, "%"]] as const) {
    const r = spec[unit] as [number, number] | undefined;
    if (!r) continue;
    const { good, bad } = rangeSamples(r[0], r[1], whole, step);
    if (!stored) return { good, bad: [...bad, String(r[0]), `${r[0]}${suffix || "px"}`] };
    const s = (n: number) => `${n}${suffix}`;
    const upper = suffix.toUpperCase() === suffix ? [] : [`${r[0]}${suffix.toUpperCase()}`];
    return { good: good.map(s), bad: [...bad.map(s), r[0], String(r[0]), `${r[0]} ${suffix}`, ...upper, `+${r[0]}${suffix}`, `.5${suffix}`] };
  }
  if (Array.isArray(spec.oneOf)) {
    const forms = spec.oneOf as Spec[];
    const st = stored || typeof spec.stored === "string";
    const alts = forms.map(a => samples(a, st));
    return { good: alts.flatMap(a => a.good), bad: alts.flatMap((a, i) =>
      a.bad.filter(b => !forms.some((f, j) => j !== i && acceptsNumber(f, b, st)))) };
  }
  if (isObj(spec.object)) {
    const fields = spec.object as Record<string, Spec>;
    const per = Object.fromEntries(Object.entries(fields).map(([k, f]) => [k, samples(f)]));
    const base = Object.fromEntries(Object.entries(per).map(([k, s]) => [k, s.good[0]]));
    const good: unknown[] = [base], bad: unknown[] = [];
    for (const [k, s] of Object.entries(per)) {
      for (const g of s.good) good.push({ ...base, [k]: g });
      for (const b of s.bad) bad.push({ ...base, [k]: b });
      const { [k]: _drop, ...missing } = base;
      bad.push(missing);
    }
    bad.push({ ...base, extra: 1 }, {}, [base], "shadow");
    return { good, bad };
  }
  throw new Error(`no samples for ${JSON.stringify(spec)}`);
}

// ---- the 255 keys, enumerated from the raw shape ----

interface ShapeKey { key: string; spec: Spec; group: string; state?: string; phase?: string; afterRole?: string }
/** v2: a state value offered only on some states, a motion value only on some phases. */
const limited = (spec: Spec, field: "only_on" | "only_on_phase", name: string) =>
  isObj(spec) && Array.isArray(spec[field]) && !(spec[field] as string[]).includes(name);
function shapeKeys(afterRole: string): ShapeKey[] {
  const out: ShapeKey[] = [];
  for (const [k, spec] of Object.entries(RAW.values)) {
    const after = k.includes("<role>");
    out.push({ key: k.replace("<role>", afterRole), spec, group: k.split(".")[0]!, ...(after && { afterRole }) });
  }
  for (const state of RAW.states.names) {
    for (const [v, spec] of Object.entries(RAW.states.values)) if (!limited(spec, "only_on", state)) out.push({ key: `state.${state}.${v}`, spec, group: "state", state });
  }
  for (const phase of RAW.motion.phases) {
    for (const [v, spec] of Object.entries(RAW.motion.values)) if (!limited(spec, "only_on_phase", phase)) {
      const forms = isObj(spec) && Array.isArray(spec.oneOf)
        ? spec.oneOf.filter(form => !limited(form, "only_on_phase", phase)) : [];
      out.push({ key: `motion.${phase}.${v}`, spec: forms.length ? { oneOf: forms } : spec, group: "motion", phase });
    }
  }
  return out;
}
const KEYS = shapeKeys(AFTER_ROLE);

// ---- the table ----

interface Case { group: string; name: string; input: unknown; where: LookScope; valid: boolean; path?: string }
const TABLE: Case[] = [];
const one = (role: string, key: string, value: unknown) => ({ [role]: { [key]: value } });
const show = (v: unknown) => JSON.stringify(v) ?? String(v);

const unoffered: string[] = [];
KEYS.forEach(({ key, spec: raw }, i) => {
  // Every role carries some keys; v2: a key goes to a role it is offered on (not_on, enum_per_role).
  const perRole = isObj(raw) && isObj(raw.enum_per_role) ? raw.enum_per_role as Record<string, string[]> : undefined;
  const notOn = isObj(raw) && Array.isArray(raw.not_on) ? raw.not_on as string[] : [];
  const offered = ROLE_IDS.filter(r => !notOn.includes(r) && (!perRole || Object.hasOwn(perRole, r)));
  if (!offered.length) {
    unoffered.push(key);
    const { good, bad } = samples(perRole ? { enum: Object.values(perRole).flat() } : raw);
    for (const role of ROLE_IDS) for (const suffix of ["", "@desktop", "@phone"]) {
      for (const v of [...good, ...bad, null]) TABLE.push({
        group: key, name: `${key}${suffix} rejects ${show(v)} on ${role}`, input: one(role, key + suffix, v),
        where: suffix === "@desktop" ? "part" : suffix === "@phone" ? "funnel" : "theme", valid: false, path: `${role}.${key}${suffix}`,
      });
    }
    return;
  }
  const role = offered[i % offered.length]!;
  const spec: Spec = perRole ? { enum: perRole[role]! } : raw;
  const { good, bad } = samples(spec);
  const group = key;
  const field = LOOK_SHAPE.field_forms?.indexed_markup.find(f => f.role === role && f.key === key);
  const frame = RAW.field_forms.frame_markup[role]?.includes(key);
  const where = key === "place.row" ? "part" : frame ? "funnel" : field?.scope ?? "theme";
  if (frame) for (const scope of ["part", "theme"] as const) {
    TABLE.push({ group, name: `${key} rejects ${show(good[0])} in ${scope}`,
      input: one(role, key, good[0]), where: scope, valid: false, path: `${role}.${key}` });
  }
  for (const v of good) TABLE.push({ group, name: `${key} accepts ${show(v)}`,
    input: one(role, key, field ? { items: { 0: v } } : v), where, valid: true });
  for (const v of bad) TABLE.push({ group, name: `${key} rejects ${show(v)}`,
    input: one(role, key, field ? { items: { 0: v } } : v), where, valid: false, path: `${role}.${key}${field ? ".items.0" : ""}` });
  TABLE.push({ group, name: `${key} rejects null`, input: one(role, key, null), where: "funnel", valid: false, path: `${role}.${key}` });
  // A width suffix cannot turn a frame or per-item setting into a free value.
  for (const [suffix, scope] of [["@desktop", "part"], ["@phone", "funnel"]] as const) {
    const refused = !!field || !!frame || (key === "place.row" && scope !== "part");
    TABLE.push({ group, name: `${key}${suffix} ${refused ? "rejects" : "accepts"} ${show(good[0])}`,
      input: one(role, key + suffix, good[0]), where: scope, valid: !refused, path: `${role}.${key}${suffix}` });
  }
  TABLE.push({ group, name: `${key}@desktop rejects ${show(bad[0])}`, input: one(role, `${key}@desktop`, bad[0]), where: "part", valid: false, path: `${role}.${key}@desktop` });
  TABLE.push({ group, name: `${key}@phone rejects ${show(bad[0])}`, input: one(role, `${key}@phone`, bad[0]), where: "theme", valid: false, path: `${role}.${key}@phone` });
  // v2 enum_per_role: refused on a role it does not list.
  const other = perRole && ROLE_IDS.find(r => !Object.hasOwn(perRole, r));
  if (other) TABLE.push({ group, name: `${key} is not offered on ${other}`, input: one(other, key, good[0]), where: "theme", valid: false, path: `${other}.${key}` });
});

// above_after: every known role is a key; an unknown one is not.
for (const after of ROLE_IDS) {
  TABLE.push({ group: "place.above_after.<every role>", name: `place.above_after.${after} accepts 12`, input: one("answer_card", `place.above_after.${after}`, 12), where: "part", valid: true });
  TABLE.push({ group: "place.above_after.<every role>", name: `place.above_after.${after}@desktop accepts -400`, input: one("column", `place.above_after.${after}@desktop`, -400), where: "theme", valid: true });
}

const UNKNOWN_KEYS = ["box.nope", "box", "box.fill", "box.fill.colour.x", "text.size.px", "Text.size", "text.size ",
  "nope.size", "state.focused.fill", "state.picked", "state.picked.nope", "state.picked.fill.x", "state.Picked.fill",
  "motion.mid.type", "motion.in", "motion.in.nope", "motion.in.type.x", "place.above_after", "place.above_after.",
  "place.above_after.<role>", "place.above_after.nope", "place.above_after.headline.x", "place.above_after.Headline",
  "text.size@mobile", "text.size@desktop@desktop", "text.size@Desktop", "@desktop", "", "custom_styling", "dyn",
  "display_mode", "continue_timing", "constructor", "toString", "hasOwnProperty", "states.picked.fill",
  // v2: a value outside its only_on / only_on_phase, and doubled or crossed suffixes.
  "state.hover.marker", "state.picked.pad_y", "state.hover.visible", "motion.loop.type", "motion.in.effect",
  "motion.loop.curve", "motion.loop.start", "text.size@phone@phone", "text.size@desktop@phone", "text.size@phone@desktop", "@phone"];
for (const key of UNKNOWN_KEYS) {
  TABLE.push({ group: "unknown keys", name: `unknown key ${show(key)}`, input: one("headline", key, 1), where: "theme", valid: false, path: `headline.${key}` });
}
TABLE.push({ group: "unknown keys", name: "unknown key __proto__", input: JSON.parse('{"headline":{"__proto__":1}}'), where: "theme", valid: false, path: "headline.__proto__" });

// Structure.
for (const [name, v] of [["null", null], ["undefined", undefined], ["an array", []], ["a string", "x"], ["a number", 5], ["true", true]] as const) {
  TABLE.push({ group: "structure", name: `looks that are ${name}`, input: v, where: "theme", valid: false, path: "" });
}
for (const [name, v] of [["null", null], ["an array", []], ["a string", "x"], ["a number", 0]] as const) {
  TABLE.push({ group: "structure", name: `a role that is ${name}`, input: { headline: v }, where: "funnel", valid: false, path: "headline" });
}
for (const role of ["nope", "Headline", "dyn", "display_mode", "continue_timing", "constructor", "looks", ""]) {
  TABLE.push({ group: "structure", name: `unknown role ${show(role)}`, input: { [role]: {} }, where: "theme", valid: false, path: role });
}
TABLE.push({ group: "structure", name: "unknown role __proto__", input: JSON.parse('{"__proto__":{}}'), where: "theme", valid: false, path: "__proto__" });
for (const where of ["theme", "funnel", "part"] as const) {
  TABLE.push({ group: "structure", name: `empty looks (${where})`, input: {}, where, valid: true });
  TABLE.push({ group: "structure", name: `every role with an empty object (${where})`, input: Object.fromEntries(ROLE_IDS.map(r => [r, {}])), where, valid: true });
}

// custom_styling: a theme or a funnel only; text of at most 20000 characters.
for (const where of ["theme", "funnel"] as const) {
  for (const v of ["", ".lg-headline { letter-spacing: 1px; }", "x".repeat(20000)]) {
    TABLE.push({ group: "custom_styling", name: `custom_styling (${where}) accepts ${v.length} characters`, input: { custom_styling: v, headline: {} }, where, valid: true });
  }
  for (const v of ["x".repeat(20001), 5, null, {}, ["a"], true]) {
    TABLE.push({ group: "custom_styling", name: `custom_styling (${where}) rejects ${typeof v === "string" ? `${v.length} characters` : show(v)}`, input: { custom_styling: v }, where, valid: false, path: "custom_styling" });
  }
}
for (const v of ["", ".x{}", 5]) {
  TABLE.push({ group: "custom_styling", name: `custom_styling (part) refuses ${show(v)}`, input: { custom_styling: v }, where: "part", valid: false, path: "custom_styling" });
}
// Fix round 1 (R-g, D3/F11 "no outside files"): every way the text can load an outside file is refused, in any case
// or spacing; a name that only contains the word (a class, a custom property) is still accepted.
for (const where of ["theme", "funnel"] as const) {
  for (const v of [".x{background:url(a.png)}", ".x{background:URL (a.png)}", ".x{background:-webkit-image-set('a.png' 1x)}",
    ".x{background:Image-Set(\"a.png\" 1x)}", "@font-face{font-family:x}", "@FONT-FACE {font-family:x}",
    "@/**/font-face{font-family:x}", ".x{src: local(x)}", ".x{SRC:x}"]) {
    TABLE.push({ group: "custom_styling", name: `custom_styling (${where}) refuses an outside file ${show(v)}`, input: { custom_styling: v }, where, valid: false, path: "custom_styling" });
  }
  for (const v of [".curl-box{--url-ish:1px}", ".srcset-note{color:red}", ".image-settings{margin:0}"]) {
    TABLE.push({ group: "custom_styling", name: `custom_styling (${where}) accepts a name ${show(v)}`, input: { custom_styling: v, headline: {} }, where, valid: true });
  }
}
// Fix round 2 (fix1d R-g′, D3 "no outside files"): the URL-taking functions src( and image( are refused too, in any case
// or spacing; names and properties that only contain the words are still accepted.
for (const where of ["theme", "funnel"] as const) {
  for (const v of [".x{background-image:src(\"a.png\")}", ".x{background-image:SRC (a.png)}", ".x{background-image:image(\"a.png\")}",
    ".x{background-image:-webkit-Image ( 'a.png' )}"]) {
    TABLE.push({ group: "custom_styling", name: `custom_styling (${where}) refuses an outside file ${show(v)}`, input: { custom_styling: v }, where, valid: false, path: "custom_styling" });
  }
  for (const v of [".x{background-image:none}", ".src-note{--image-gap:1px}", ".imagery{margin:0}"]) {
    TABLE.push({ group: "custom_styling", name: `custom_styling (${where}) accepts a name ${show(v)}`, input: { custom_styling: v, headline: {} }, where, valid: true });
  }
}

/** A miss = a case whose result differs from the table: a valid input with issues, or an invalid input without
 *  exactly one well-formed issue at its path. */
function miss(c: Case, validate: (v: unknown, where: LookScope) => DynIssue[]): string | null {
  const issues = validate(c.input, c.where);
  if (c.valid) return issues.length ? `${c.name}: unexpected ${JSON.stringify(issues)}` : null;
  if (issues.length !== 1) return `${c.name}: want 1 issue at ${show(c.path)}, got ${JSON.stringify(issues)}`;
  const [issue] = issues as [DynIssue];
  if (issue.path !== c.path || issue.code !== "invalid_look") return `${c.name}: wrong issue ${JSON.stringify(issue)}`;
  if (!/^[A-Z"].*\.$/s.test(issue.message) || /undefined|\[object|NaN/.test(issue.message)) return `${c.name}: bad message ${show(issue.message)}`;
  return null;
}
const misses = (cases: readonly Case[], validate: (v: unknown, where: LookScope) => DynIssue[]) =>
  cases.map(c => miss(c, validate)).filter((m): m is string => m !== null);

// ---- tests ----

describe("shape file and constants", () => {
  it.skipIf(!existsSync(INTERFACE_FILE))("shape.v2.json is a byte copy of interface/look-shape.v2.json", () => {
    expect(readFileSync(SHAPE_FILE).equals(readFileSync(INTERFACE_FILE))).toBe(true);
  });

  it.skipIf(!existsSync(INTERFACE_FILE_V1))("shape.v1.json is a byte copy of interface/look-shape.v1.json", () => {
    expect(readFileSync(SHAPE_FILE_V1).equals(readFileSync(INTERFACE_FILE_V1))).toBe(true);
  });

  it("v2 = v1 + additions: every v1 key, role and state name is still in v2, and every v1 rule is unchanged or widened by oneOf", () => {
    const v1 = JSON.parse(readFileSync(SHAPE_FILE_V1, "utf8")) as RawShape;
    for (const [k, spec] of Object.entries(v1.values)) {
      const now = RAW.values[k];
      expect(now, k).toBeDefined();
      const same = JSON.stringify(now) === JSON.stringify(spec);
      const widened = isObj(now) && Array.isArray(now.oneOf) && now.oneOf.some(alt => {
        if (!isObj(alt)) return false;
        const { oneOf, ...constraints } = now;
        return JSON.stringify({ ...alt, ...constraints }) === JSON.stringify(spec);
      });
      const enumWidened = isObj(now) && isObj(spec) && Array.isArray(spec.enum) && Array.isArray(now.enum)
        && spec.enum.every(v => (now.enum as unknown[]).includes(v))
        && JSON.stringify({ ...now, enum: spec.enum }) === JSON.stringify(spec);
      const notOnNarrowed = isObj(now) && isObj(spec) && Array.isArray(spec.not_on)
        && JSON.stringify({ ...now, note: spec.note, not_on: spec.not_on }) === JSON.stringify(spec)
        && Array.isArray(now.not_on) && (now.not_on as string[]).every(r => (spec.not_on as string[]).includes(r)); // CR-S4-8: not_on only shrinks
      const rangeWidened = isObj(now) && isObj(spec) && ["px", "int", "num"].some(u => Array.isArray(spec[u]) && Array.isArray(now[u])
        && JSON.stringify({ ...now, [u]: spec[u] }) === JSON.stringify(spec)
        && (now[u] as number[])[0]! <= (spec[u] as number[])[0]! && (now[u] as number[])[1]! >= (spec[u] as number[])[1]!);
      expect(same || widened || enumWidened || notOnNarrowed || rangeWidened, k).toBe(true);
    }
    for (const r of v1.roles) expect(ROLE_IDS, r.id).toContain(r.id);
    for (const n of v1.states.names) expect(RAW.states.names).toContain(n);
    for (const p of v1.motion.phases) expect(RAW.motion.phases).toContain(p);
  });

  it("roles, G1 roles, state names and colour roles come from the shape", () => {
    expect(LOOK_ROLES).toEqual(ROLE_IDS);
    expect(LOOK_ROLES).toHaveLength(58);
    expect(new Set(LOOK_ROLES).size).toBe(LOOK_ROLES.length);
    expect(G1_ROLES).toEqual(RAW.g1_roles);
    for (const r of G1_ROLES) expect(LOOK_ROLES).toContain(r);
    expect(STATE_NAMES).toEqual(["picked", "hover", "pressed", "off", "wrong", "stuck", "upcoming", "no_step", "open", "focus", "valid", "done", "busy"]);
    expect(RAW.colour_roles).toEqual([...FUNNEL_TOKEN_ROLES]);
  });

  it("count = 255 per role (v2; v1 was 107): enumerated keys (one above_after role) = lookKeyCount() = count.total, per group too", () => {
    const keys = new Set(KEYS.map(k => k.key));
    expect(keys.size).toBe(KEYS.length);
    expect(KEYS).toHaveLength(255);
    expect(lookKeyCount()).toBe(255);
    expect(RAW.count.total).toBe(255);
    const groups: Record<string, number> = {};
    for (const k of KEYS) groups[k.group === "state" ? "states" : k.group] = (groups[k.group === "state" ? "states" : k.group] ?? 0) + 1;
    const { total: _total, ...perGroup } = RAW.count;
    expect(groups).toEqual(perGroup);
    console.log(`l1_keys=${KEYS.length} l1_key_count=${lookKeyCount()} l1_roles=${LOOK_ROLES.length}`);
  });
});

describe("parseLookKey", () => {
  it("parses every key and its desktop twin", () => {
    for (const k of KEYS) {
      const want = {
        group: k.group, base: k.key, desktop: false,
        ...(k.state && { state: k.state }), ...(k.phase && { phase: k.phase }), ...(k.afterRole && { afterRole: k.afterRole }),
      };
      expect(parseLookKey(k.key), k.key).toEqual(want);
      expect(parseLookKey(`${k.key}@desktop`), `${k.key}@desktop`).toEqual({ ...want, desktop: true });
      expect(parseLookKey(`${k.key}@phone`), `${k.key}@phone`).toEqual({ ...want, phone: true });
    }
  });

  it("place.above_after.<role> for every known role, never for an unknown one", () => {
    for (const r of ROLE_IDS) expect(parseLookKey(`place.above_after.${r}`)).toEqual({ group: "place", base: `place.above_after.${r}`, desktop: false, afterRole: r });
    for (const k of UNKNOWN_KEYS) expect(parseLookKey(k), k).toBeNull();
  });
});

describe("validateLook table", () => {
  it("table size", () => {
    console.log(`l1_cases=${TABLE.length} l1_valid=${TABLE.filter(c => c.valid).length} l1_invalid=${TABLE.filter(c => !c.valid).length}`);
    // Every key has at least one accepted and one rejected value.
    expect(unoffered).toEqual([]);
    for (const { key } of KEYS) {
      expect(TABLE.some(c => c.group === key && c.valid && c.name.startsWith(`${key} accepts`)), key).toBe(true);
      expect(TABLE.some(c => c.group === key && !c.valid && c.name.startsWith(`${key} rejects`)), key).toBe(true);
    }
  });

  const groups = new Map<string, Case[]>();
  for (const c of TABLE) groups.set(c.group, [...(groups.get(c.group) ?? []), c]);
  for (const [group, cases] of groups) {
    it(`${group} (${cases.length} cases)`, () => { expect(misses(cases, validateLook)).toEqual([]); });
  }

  it("issue format: path <role>.<key>, code invalid_look, plain-English message", () => {
    expect(validateLook({ answer_card: { "box.corners.all": 1000 } }, "part")).toEqual([
      { path: "answer_card.box.corners.all", code: "invalid_look", message: "Corners must be a whole number from 0 to 999, or a theme corner step (\"sm\", \"md\", \"lg\", \"xl\" or \"full\")." },
    ]);
    expect(validateLook({ headline: { "text.weight": 150 } }, "theme")[0]?.message).toBe("Text weight must be a whole number from 100 to 900 in steps of 100.");
    expect(validateLook({ headline: { "text.size@desktop": "18px" } }, "theme")[0]?.message).toBe("Text size on desktop must be a number from 6 to 200 in steps of 0.5.");
    expect(validateLook({ answer_card: { "state.picked.shadow": { x: 0, y: 4, blur: 201, spread: 0, colour: "border" } } }, "part")[0]?.message)
      .toBe("Picked shadow blur must be a whole number from 0 to 200.");
    expect(validateLook({ column: { "place.above_after.answer_card": 401 } }, "theme")[0]?.message)
      .toBe("Space above after an answer card must be a whole number from -400 to 400.");
  });

  it("several issues come back in order; valid keys beside them add none", () => {
    const issues = validateLook({
      headline: { "text.size": 18, "text.colour": "red", "box.corners.all": 8 },
      answer_card: { "box.fill.colour": "brand_primary", "motion.in.duration_ms": -1 },
      nope: {},
    }, "funnel");
    expect(issues.map(i => i.path)).toEqual(["headline.text.colour", "answer_card.motion.in.duration_ms", "nope"]);
  });

  it("the encodings named in draw-api §2 are accepted", () => {
    const good = {
      headline: { "text.line_height": "24px", "text.font": "Inter", "text.italic": true },
      answer_card: { "size.width": "320px", "size.height": "auto", "state.picked.shadow": "none", "motion.in.curve": [0.4, 0, 0.2, 1] },
      answer_picture: { "size.width": "50%", "size.height": "80px", "box.fill.colour": "#1A2B3C80" },
      column: { "size.width": "fill", "text.line_height": "1.3x", "state.hover.curve": "ease-in-out" },
      page: { "size.width": "auto" },
    };
    expect(validateLook(good, "theme")).toEqual([]);
  });
});

describe("planted", () => {
  /** A copy of the shipped shape with every px/int/num/pct range widened (a validator that skips range checks). */
  function widened(): LookShape {
    const copy = structuredClone(LOOK_SHAPE) as LookShape;
    const walk = (spec: unknown) => {
      if (Array.isArray(spec)) { spec.forEach(walk); return; }
      if (!isObj(spec)) return;
      for (const unit of ["px", "int", "num", "pct"]) if (Array.isArray(spec[unit])) spec[unit] = [-1e9, 1e9];
      for (const v of Object.values(spec)) walk(v);
    };
    walk([copy.values, copy.states.values, copy.motion.values]);
    return copy;
  }

  it("a validator that skips range checks is caught by the table (≥ 1 miss)", () => {
    expect(misses(TABLE, validateLook)).toEqual([]);
    const found = misses(TABLE, lookValidator(widened()).validate);
    console.log(`l1_planted_range_misses=${found.length}`);
    expect(found.length).toBeGreaterThanOrEqual(1);
    expect(found.some(m => m.startsWith("box.corners.all rejects 1000: want 1 issue"))).toBe(true);
  });

  it("a validator without the text.weight step is caught by the table (≥ 1 miss)", () => {
    const copy = structuredClone(LOOK_SHAPE) as LookShape;
    delete (copy.values["text.weight"] as { step?: number }).step;
    const found = misses(TABLE, lookValidator(copy).validate);
    console.log(`l1_planted_step_misses=${found.length}`);
    expect(found.length).toBeGreaterThanOrEqual(1);
    expect(found.every(m => m.startsWith("text.weight"))).toBe(true);
  });
});

// S2-lead ruling on 3.6a: text.size takes half pixels (D9: a stored value draws exactly as now, no rounding).
describe("text.size half pixels", () => {
  it("accepts steps of 0.5 from 6 to 200 and refuses others", () => {
    for (const ok of [6, 6.5, 18.5, 199.5, 200]) expect(validateLook({ headline: { "text.size": ok } }, "part")).toEqual([]);
    for (const bad of [5.5, 18.25, 200.5, "18.5px"]) expect(validateLook({ headline: { "text.size": bad } }, "part")).toHaveLength(1);
    expect(validateLook({ headline: { "text.size": 18.25 } }, "theme")[0]?.message).toBe("Text size must be a number from 6 to 200 in steps of 0.5.");
    expect(validateLook({ headline: { "box.pad.top": 4.5 } }, "theme")[0]?.message).toBe("Top padding must be a whole number from 0 to 400, or a theme spacing step (\"xs\", \"sm\", \"md\", \"lg\", \"xl\" or \"xxl\").");
  });
});
