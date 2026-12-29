// I5 writer inventory. Importing the test file would register its entire suite.
import {lookSpecOf} from "../../src/public/leadgen/look/project";
import {
  LOOK_ROLES, lookKeyOffered, lookSpecOn, parseLookKey, validateLook, type LookScope, type LookShape, type LookSpec,
} from "../../src/public/leadgen/look/shape";
import { LOOK_CSS_TABLE } from "../../src/public/leadgen/look/css";
import type { LookCssContext, LookCssDecl } from "../../src/public/leadgen/look/css";
import { write as writeBox } from "../../src/public/leadgen/look/css-v2/box";
import { write as writeMotion } from "../../src/public/leadgen/look/css-v2/motion";
import { write as writePlacement } from "../../src/public/leadgen/look/css-v2/placement";
import { write as writeStates } from "../../src/public/leadgen/look/css-v2/states";
import { LOOK_SHAPE, type Looks, type LookValue } from "../../src/public/leadgen/look/shape";
function shapeKeysOf(shape: Partial<LookShape>): Set<string> {
  const base: string[] = [];
  if (!shape.values) base.push(...Object.keys(shape));
  for (const k of Object.keys(shape.values ?? {})) {
    if (k.includes("<role>")) base.push(...(shape.roles ?? []).map((role: string | { id: string }) => k.replace("<role>", typeof role === "string" ? role : role.id)));
    else base.push(k);
  }
  if (shape.states) for (const name of shape.states.names) for (const [key, spec] of Object.entries(shape.states.values)) {
    if (typeof spec === "object" && spec.only_on?.includes(name) === false) continue;
    base.push(`state.${name}.${key}`);
  }
  if (shape.motion) for (const phase of shape.motion.phases) for (const [key, spec] of Object.entries(shape.motion.values)) {
    if (typeof spec === "object" && spec.only_on_phase?.includes(phase) === false) continue;
    base.push(`motion.${phase}.${key}`);
  }
  const suffixes = ["", shape.desktop?.suffix ?? "@desktop"];
  if (shape.phone) suffixes.push(shape.phone.suffix);
  return new Set(base.flatMap(k => suffixes.map(suffix => k + suffix)));
}

function sampleOf(spec: LookSpec | undefined, role?: string): unknown {
  if (spec && role) spec = lookSpecOn(spec, role) ?? undefined;
  if (spec === "colour") return "#336699";
  if (spec === "font") return THEME_RECORD_FONT_NAMES[1] ?? THEME_RECORD_FONT_NAMES[0];
  if (spec === "bool") return true;
  if (spec === "curve") return "ease-out";
  if (spec === undefined || typeof spec === "string") return undefined;
  if (spec.enum) return spec.enum[spec.enum.length > 1 ? 1 : 0];
  for (const unit of ["px", "int", "num", "pct"] as const) {
    const r = spec[unit];
    if (r) return Number((r[0] + Math.round((r[1] - r[0]) / 2 / (spec.step ?? 1)) * (spec.step ?? 1)).toFixed(4));
  }
  if (spec.oneOf?.length) {
    const first = spec.oneOf[0]!;
    const v = sampleOf(first);
    if (typeof spec.stored !== "string" || typeof v !== "number" || typeof first === "string") return v;
    return `${v}${first.px ? "px" : first.pct ? "%" : first.unit ?? ""}`;
  }
  if (spec.object) return Object.fromEntries(Object.entries(spec.object).map(([k, s]) => [k, sampleOf(s)]));
  return undefined;
}

function writerContext(role: string, values: Record<string, LookValue>): LookCssContext {
  return { role, has: key => Object.hasOwn(values, key), get: key => values[key] };
}

/** Collect the v1 table and the parallel v2 writers' declarations before Chromium expands their properties.
 *  Exercise the helpers with every offered enum, boolean and oneOf alternative, otherwise a shape sample. */
export function lookWriterDeclarations(): LookCssDecl[] {
  const out = new Map<string, LookCssDecl>();
  const add = (decls: readonly LookCssDecl[]) => { for (const d of decls) out.set(d.join("\u0000"), d); };
  const keyOf = (key: string) => key.replace("<role>", LOOK_ROLES[0]!);
  const valuesOf = (spec: LookSpec | undefined): unknown[] => spec === "bool" ? [true, false]
    : typeof spec === "object" && spec.enum ? [...spec.enum]
    : typeof spec === "object" && spec.oneOf ? spec.oneOf.flatMap(valuesOf) : [sampleOf(spec)];
  for (const entry of LOOK_CSS_TABLE.values) {
    for (const role of LOOK_ROLES) for (const key of entry.keys) for (const v of valuesOf(lookSpecOf(keyOf(key)))) {
      add(entry.write({ role, has: k => entry.keys.includes(k),
        get: k => (k === key ? v : sampleOf(lookSpecOf(keyOf(k)))) as LookValue | undefined }));
    }
  }
  for (const [name, write] of Object.entries(LOOK_CSS_TABLE.states)) {
    for (const v of valuesOf(LOOK_SHAPE.states.values[name])) add(write(v as LookValue));
  }
  // Preserve the full table sweep, including the properties it already checks on loop and count.
  for (const phase of LOOK_SHAPE.motion.phases) {
    for (const [name, css] of Object.entries(LOOK_CSS_TABLE.motion)) {
      add([[`--lg-look-play-${phase}-${name}`, css(sampleOf(LOOK_SHAPE.motion.values[name]) as LookValue)]]);
    }
  }

  // The helpers see unsuffixed keys. lookSpecOf rejects illegal state/phase pairs before we sample them.
  for (const key of shapeKeysOf(LOOK_SHAPE)) {
    if (key.includes("@")) continue;
    const spec = lookSpecOf(key);
    if (!spec || (typeof spec === "object" && spec.reader === "markup")) continue;
    const { state, phase } = parseLookKey(key)!;
    for (const role of LOOK_ROLES) {
      const offered = lookSpecOn(spec, role);
      if (!offered) continue;
      for (const value of valuesOf(offered)) {
        if (value === undefined) continue;
        const values = { [key]: value as LookValue };
        const c = writerContext(role, values);
        if (state) add(writeStates(c, state));
        else if (phase) add(writeMotion(c, phase));
        else {
          add(writeBox(c));
          add(writePlacement(c));
          // Border suppression depends on a stored style. Bleed depends on order and explicit padding.
          if (key === "box.border.sides") add(writeBox(writerContext(role, { ...values, "box.border.style": "solid" })));
          if (key === "place.order") add(writePlacement(writerContext(role, { ...values, "place.bleed": true })));
          if (key === "place.bleed") for (const edge of ["left", "right"]) {
            add(writePlacement(writerContext(role, { ...values, [`box.pad.${edge}`]: 0 })));
          }
        }
      }
    }
  }
  return [...out.values()];
}
import {THEME_RECORD_FONT_NAMES} from "../../src/public/leadgen/designs/theme";
