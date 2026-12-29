// P05 W17 (PLAN-P05 §3.2): the family spec format, its checker, and the one place a rule becomes a mapping row.
// A sender's families/<plan>-<family>.json holds rules; one rule covers the controls its pattern (and path) match.
import { createHash } from "node:crypto";
import { bindingEvidence } from "../binding-evidence";
import { mapBinding, mapUniverse, type UniverseRow } from "../map-list";
import {
  assertBindingFields, type MapBinding, type MapBindingKind, type MapLookKind, type MapRow, type MapWith,
} from "../../../src/public/leadgen/look/map/index";
import {
  LOOK_ROLES, LOOK_SHAPE, lookKeyOffered, parseLookKey, validateLook, type LookKey, type LookScope, type LookValue, type LookValues,
} from "../../../src/public/leadgen/look/shape";

type Options = Record<string, LookValues>;
type Field = NonNullable<MapBinding["fields"]>[number];
export interface FamilyRule {
  /** The sender's item ids. A note: the generator does not read it. */
  items?: string[];
  /** A reversible part value consumed by the original layout planner before CSS. */
  reader?: "markup";
  /** control: a pattern over control ids. binding_path: equals an owned path, or sits below one. */
  match: { control: string; binding_path?: string };
  role?: string;
  /** Catalogue entry, or the node type or kind the part draws → role. */
  role_by_node?: Record<string, string>;
  look_kind: Exclude<MapLookKind, ""> | "funnel_action";
  look: LookKey[];
  /** Stored old value → look values. "<role>:<key>" names another element. */
  options?: Options;
  options_by_entry?: Record<string, Options>;
  fields?: Field[];
  /** $row in item_path is each name of `rows`; without `rows` it is the list's own index. */
  item_path?: string;
  rows?: string | string[];
  scope?: "part" | "funnel" | "theme" | "section";
  with?: MapWith | MapWith[];
  old_writes?: Record<string, Record<string, unknown>>;
  factor?: number;
  companions?: Record<string, LookValue>;
  desktop?: boolean;
  picture_source?: Record<string, string>;
}
export interface FamilySpec { plan: string; family: string; version: number; rules: FamilyRule[] }
/** One control's row before generation (base-rows.json): what no family spec says. */
export interface BaseRow { kind: MapRow["kind"]; role?: string; owner: MapRow["owner"]; why?: string; binding?: MapBinding;
  /** The look keys the old setting draws, while the row has no look values (MapRow.draws). */
  draws?: LookKey[];
  /** Filed as behaviour, ruled a look (behaviour-classification-2026-12-22.json, MISFILED-LOOK). */
  misfiled?: true }

const RULE_KEYS = new Set(["items", "reader", "match", "role", "role_by_node", "look_kind", "look", "options", "options_by_entry", "fields", "item_path",
  "rows", "scope", "with", "old_writes", "factor", "companions", "desktop", "picture_source"]);
const WITH_KEYS = new Set(["path", "values", "absent", "any", "for_options", "sum"]);
/** The forms a row can hold that look/project.ts, save.ts and write-through.ts cannot read yet. A rule that needs one is
 *  listed, never mapped. The P01 steward's reader (REQUESTS line 1584) turns its line to true; role_by_node is read by look/project.ts rowFor. */
export const READER = { with: true, role_by_node: true };

const list = <T>(v: T | readonly T[] | undefined): readonly T[] => v === undefined ? [] : Array.isArray(v) ? v : [v as T];
const statesOf = (w: MapWith): LookValues[] => [...Object.values(w.values ?? {}), ...(w.absent ? [w.absent] : []), ...(w.any ? [w.any] : [])];
const uniq = <T>(v: readonly T[]) => [...new Set(v)];
export const optionKey = (v: unknown) => typeof v === "string" ? v : JSON.stringify(v);
/** "<role>:<key>" → both; a bare key belongs to the rule's role. */
function destination(name: string, role: string): { role: string; key: LookKey } {
  const colon = name.indexOf(":");
  return colon < 0 ? { role, key: name } : { role: name.slice(0, colon), key: name.slice(colon + 1) };
}

let universe: UniverseRow[] | undefined;
/** The binding the code states today. */
export const codeBinding = (u: UniverseRow) => mapBinding(u.binding) as MapBinding;
export const controls = () => universe ??= mapUniverse();

function codePaths(b: MapBinding): string[] {
  return uniq([b.path, ...(b.owns ?? []), ...b.valueMap.map(e => e.path ?? ""), ...Object.values(b.typePaths ?? {})]).filter(Boolean);
}
/** One path is, or lies below, the other; $row is any index. */
const touches = (a: string, b: string) => {
  const x = a.split("."), y = b.split(".");
  return x.slice(0, y.length).every((part, i) => part === y[i] || part === "$row" || y[i] === "$row");
};
const covers = (owned: readonly string[], path: string) => owned.some(p => path === p || path.startsWith(p + "."));

/** The controls whose id the pattern matches, and which of them the rule applies to. */
export function matches(rule: FamilyRule): { named: UniverseRow[]; hit: UniverseRow[] } {
  const pattern = new RegExp(rule.match.control);
  const named = controls().filter(u => pattern.test(u.control));
  const path = rule.match.binding_path;
  return { named, hit: path === undefined ? named : named.filter(u => covers(codePaths(codeBinding(u)), path)) };
}

const statedOf = (rule: FamilyRule, u: UniverseRow): Options => ({ ...rule.options, ...rule.options_by_entry?.[u.entry] });
const ROOT_OWNER = { part: "part", section: "section", theme: "theme" } as const;
/** The code's binding, narrowed to the stored fields the rule reads. */
function bindingOf(rule: FamilyRule, u: UniverseRow): MapBinding {
  const code = codeBinding(u);
  const items = rule.item_path && rule.rows ? list(rule.rows).map(name => rule.item_path!.replace("$row", name)) : list(rule.item_path);
  const written = uniq(Object.values(rule.old_writes ?? {}).flatMap(w => Object.keys(w)));
  const named = codePaths(code);
  const proof = named.length && !written.length ? undefined : bindingEvidence(u);
  // The code can name one field of a picker that writes two (part-choice/style/look).
  const own = named.length ? uniq([...named, ...proof?.paths ?? []]) : named;
  const stores = own.length ? own : proof?.paths ?? [];
  if (stores.length) for (const [option, w] of Object.entries(rule.old_writes ?? {})) {
    if (!Object.keys(w).some(p => stores.some(o => touches(o, p)))) throw new Error(`old_writes ${option} writes ${Object.keys(w).join(", ") || "nothing"}; the control stores ${stores.join(", ")}`);
  }
  const paths = uniq(rule.fields ? rule.fields.map(f => f.path) : items.length ? items : rule.match.binding_path ? [rule.match.binding_path]
    : own.length ? written.filter(p => covers(own, p)) : written);
  if (!paths.length || paths.every(p => own.includes(p) && (code.path === p || code.kind === "scalar"))) return code;
  const outside = own.length ? paths.filter(p => !covers(own, p)) : [];
  if (outside.length) throw new Error(`the control does not store ${outside.join(", ")}`);
  if (code.kind === "scalar") throw new Error(`the control stores ${code.path}, not ${paths.join(", ")}`);
  const scope = rule.scope ?? "part";
  const owner = code.owner || proof?.owner
    || (scope === "funnel" ? /^theme-(frame|header|progress)$/.test(u.entry) ? "frame" : "funnel-theme" : ROOT_OWNER[scope]);
  // Each option that writes one field of several keeps its own field (C6).
  const writes = Object.entries(rule.old_writes ?? {}).map(([option, w]) => [option, Object.entries(w)] as const);
  const perOption = paths.length > 1 && rule.options && !rule.fields && !items.length && writes.every(([, w]) => w.length <= 1);
  // Keep the actual type of a switch or numeric widget. Object keys in
  // options alone cannot distinguish true from "true" or 2 from "2".
  const typed = rule.reader && paths.length === 1 && !code.valueMap.length
    ? writes.flatMap(([option, entries]) => entries.flatMap(([path, stored]) =>
      path === paths[0] && (typeof stored === "boolean" || typeof stored === "number") ? [{ option, stored }] : []))
    : [];
  const samples = writes.flatMap(([, w]) => w.map(([, stored]) => optionKey(stored)));
  const missing = perOption ? Object.keys(statedOf(rule, u)).filter(o => !samples.includes(o)) : [];
  if (missing.length) throw new Error(`old_writes has no sample for option ${missing.join(", ")}`);
  return {
    ...code, kind: (code.kind || proof?.binding.kind || "widget") as MapBindingKind, owner, path: "",
    valueMap: typed.length ? typed : perOption ? writes.flatMap(([option, w]) => w.map(([path, stored]) => ({ option, stored, path }))) : code.valueMap,
    owns: paths,
  };
}

/** The level validateLook reads a row's values at. */
function scopeOf(rule: FamilyRule, owner: string): LookScope {
  if (owner === "part" || owner === "section") return "part";
  if (owner === "frame" || owner === "funnel-theme") return "funnel";
  if (owner === "theme") return "theme";
  return rule.scope === "funnel" || rule.scope === "theme" ? rule.scope : "part";
}

export interface Compiled {
  row: MapRow;
  /** Set: the row stays listed, with this reason. */
  held?: string;
  /** Options the rule states and this control does not have. */
  dropped: string[];
  /** Paths old_writes names beside the control's own: a press writes them too, or the spec has a mistake. */
  beside: string[];
}

/** The one step from a rule to a row. `base` supplies what the format has no field for. */
export function compile(rule: FamilyRule, u: UniverseRow, base: BaseRow): Compiled {
  // A row mapped before the generator keeps its binding: the code states none for some of them (carried rows only).
  const binding: MapBinding = { ...(base.kind === "look" && base.binding ? base.binding : bindingOf(rule, u)) };
  const role = rule.role_by_node?.[u.entry] ?? rule.role ?? "";
  const nodes = Object.fromEntries(Object.entries(rule.role_by_node ?? {}).filter(([node]) => !controls().some(c => c.entry === node)));
  const stated = statedOf(rule, u);
  const known = binding.valueMap.map(e => optionKey(e.stored));
  // Stored data can hold an option the control no longer offers; a carried row keeps drawing it.
  const dropped = known.length && base.kind !== "look" ? Object.keys(stated).filter(k => !known.includes(k)) : [];
  const kept = Object.entries(stated).filter(([k]) => !dropped.includes(k));
  let fields: Field[] | undefined = rule.fields?.map(f => known.length && f.options && base.kind !== "look"
    ? { ...f, options: Object.fromEntries(Object.entries(f.options).filter(([k]) => known.includes(k))) } : f);
  let options: Options = Object.fromEntries(kept);
  const companions = Object.entries(rule.companions ?? {});
  const same = companions.filter(([, v]) => v === "same");
  if (!fields && (same.length || kept.some(([, o]) => Object.keys(o).some(k => destination(k, role).role !== role)))) {
    const homes = binding.path ? [binding.path] : binding.owns ?? [];
    if (homes.length !== 1) throw new Error(`several destinations need one stored field, found ${homes.join(", ") || "none"}`);
    const path = homes[0]!;
    const names = kept.length ? uniq(kept.flatMap(([, o]) => Object.keys(o))) : rule.look;
    fields = names.map(name => ({ path, ...destination(name, role),
      ...(kept.length && { options: Object.fromEntries(kept.flatMap(([k, o]) => Object.hasOwn(o, name) ? [[k, o[name]!]] : [])) }) }));
    options = {};
    for (const [name] of same) fields.push({ path, ...destination(name, role) });
  }
  if (fields) binding.fields = fields;
  const constants = Object.fromEntries(companions.filter(([, v]) => v !== "same"));
  const withs = list(rule.with);
  const row: MapRow & Pick<FamilyRule, "reader"> = {
    ...(rule.reader && { reader: rule.reader }),
    control: u.control, entry: u.entry, binding, kind: "look", look_kind: rule.look_kind as MapLookKind, role, look: rule.look ?? [], options,
    desktop: rule.desktop ?? false, why: "", owner: base.owner,
    ...(rule.factor !== undefined && { factor: rule.factor }), ...(Object.keys(constants).length && { companions: constants }),
    ...(withs.length && { with: withs }), ...(Object.keys(nodes).length && { role_by_node: nodes }),
  };
  if (rule.reader && (rule.reader !== "markup" || binding.owner !== "part" || fields || withs.length ||
      companions.some(([name]) => name.includes(":")) || !rule.look.length || (binding.path ? 1 : binding.owns?.length) !== 1)) {
    throw new Error("A layout reader requires one part field");
  }
  const held = [
    rule.look_kind === "funnel_action" && "The press for the whole funnel does not save looks yet (P05 W20).",
    withs.length && !READER.with && "Its value depends on a second setting, and the product cannot read that yet (REQUESTS line 1584).",
    Object.keys(nodes).length && !READER.role_by_node && "Its element follows the kind of text, and the product cannot read that yet (PLAN-P01 A3).",
    sumOutside(rule, role, stated, scopeOf(rule, binding.owner)),
  ].filter(Boolean).join(" ");
  const own = codePaths(binding);
  const beside = uniq(Object.values(rule.old_writes ?? {}).flatMap(w => Object.keys(w))).filter(p => !own.some(o => touches(o, p)));
  return { row, dropped, beside, ...(held && { held }) };
}

/** with.sum: the smallest and the largest total this control and its second field can give (§3.2). */
function sumOutside(rule: FamilyRule, role: string, stated: Options, scope: LookScope): string | undefined {
  for (const w of list(rule.with)) if (w.sum) {
    for (const [name, value] of statesOf(w).flatMap(v => Object.entries(v))) {
      const { role: r, key } = destination(name, role);
      const added = typeof value === "number" ? [value] : rangeOf(key);
      const options = Object.entries(stated).filter(([o]) => !w.for_options || w.for_options.includes(o)).flatMap(([, o]) => Object.entries(o));
      const own = options.length ? options.flatMap(([k, v]) =>
        typeof v === "number" && destination(k, role).role === r && destination(k, role).key === key ? [v] : []) : rangeOf(key);
      for (const total of [Math.min(0, ...own) + Math.min(0, ...added), Math.max(0, ...own) + Math.max(0, ...added)]) {
        if (refusal(r, key, total, scope)) return `Together with its second setting it can reach ${total}, which ${key} does not take.`;
      }
    }
  }
}
function rangeOf(key: LookKey): readonly number[] {
  const spec = LOOK_SHAPE.values[parseLookKey(key)?.base ?? ""];
  const forms = typeof spec === "object" ? [spec, ...(spec.oneOf ?? [])] : [];
  return forms.flatMap(f => typeof f === "object" ? f.px ?? f.num ?? f.int ?? [] : []);
}

/** Why the look check refuses the value. With `filled_in`, "same" and "$with" stand for any value the key can take. */
function refusal(role: string, key: LookKey, value: unknown, scope: LookScope, filled_in = false): string | undefined {
  if (!lookKeyOffered(role, key)) return `${role} has no ${key}`;
  const check = (v: unknown) => validateLook({ [role]: { [key]: v } }, scope)[0]?.message;
  if (!filled_in || !/"(same|\$with)"/.test(JSON.stringify(value) ?? "")) return check(value);
  const filled = (sample: unknown) => JSON.parse(JSON.stringify(value).replace(/"(same|\$with)"/g, () => JSON.stringify(sample)));
  const tries = ["accent", "#336699", 0, 1, 8, 100, 400, 1000, "8px", "md", "center", true].map(s => check(filled(s)));
  return tries.includes(undefined) ? undefined : tries[0];
}

/** The rows mapped before the generator, one rule each. */
export const isCarry = (spec: FamilySpec) => spec.plan === "P05" && spec.family === "carry";
/** Every fault of these spec files together, one line each, naming the control. Empty = clean. */
export function validateFamilySpec(specs: readonly FamilySpec[]): string[] {
  const faults: string[] = [];
  const taken = new Map<string, string>();
  for (const spec of specs) {
    const file = `${spec?.plan}-${spec?.family}`;
    if (typeof spec?.version !== "number") faults.push(`${file}: no version`);
    if (!spec?.plan || !spec.family || !Array.isArray(spec.rules)) { faults.push(`${file}: plan, family and rules are required`); continue; }
    for (const rule of spec.rules) {
      const name = String(rule?.match?.control).replace(/\\/g, "");
      let found: ReturnType<typeof matches>;
      try { found = matches(rule); } catch (e) { faults.push(`${file} ${name}: ${(e as Error).message}`); continue; }
      if (!found.hit.length) {
        faults.push(found.named.length ? `${file} ${found.named.map(u => u.control).join(", ")}: does not store ${rule.match.binding_path}`
          : `${file} ${name}: matches no control`);
        continue;
      }
      const strange = Object.keys(rule.options_by_entry ?? {}).filter(e => !found.hit.some(u => u.entry === e));
      if (strange.length) faults.push(`${file} ${name}: options_by_entry names ${strange.join(", ")}, where the rule matches nothing`);
      for (const u of found.hit) {
        const fail = (why: string) => { faults.push(`${file} ${u.control}: ${why}`); };
        // A sender's rule may stand beside the carried one: it replaces it when it lands.
        const place = `${isCarry(spec)} ${u.control}`, before = taken.get(place);
        if (before) fail(`two rules match it (${before} and ${file})`);
        taken.set(place, file);
        ruleFaults(rule, u, isCarry(spec)).forEach(fail);
      }
    }
  }
  return uniq(faults);
}

function ruleFaults(rule: FamilyRule, u: UniverseRow, carried: boolean): string[] {
  const out: string[] = [];
  const unknown = [...Object.keys(rule).filter(k => !RULE_KEYS.has(k)), ...list(rule.with).flatMap(w => Object.keys(w).filter(k => !WITH_KEYS.has(k)).map(k => `with.${k}`))];
  if (unknown.length) out.push(`not in the published format: ${unknown.join(", ")}`);
  if (!carried && u.binding?.kind !== "scalar" && u.binding?.kind !== "readonly" && !Object.keys(rule.old_writes ?? {}).length) {
    out.push("old_writes is required: the code does not say what this control stores");
  }
  if (rule.look_kind === "funnel_action") {
    if (rule.role || rule.look?.length) out.push("funnel_action takes no role and no look");
    return out;
  }
  if (!["value", "preset", "state", "motion"].includes(rule.look_kind)) out.push(`look_kind ${rule.look_kind} is not in the format`);
  const role = rule.role_by_node?.[u.entry] ?? rule.role ?? "";
  const roles = uniq([role, ...Object.values(rule.role_by_node ?? {})]);
  for (const r of roles) if (!LOOK_ROLES.includes(r)) out.push(`"${r}" is not an element`);
  if (!Array.isArray(rule.look) || !rule.look.length) { out.push("look names no key"); return out; }
  // S0 lines 1569, 1585: the rule's own keys decide its kind. Companions and extra option keys may be of another family.
  for (const key of rule.look) {
    const group = parseLookKey(key)?.group;
    const kind = group === "state" || group === "motion" ? group : undefined;
    if (!group) out.push(`"${key}" is not a look key`);
    else if ((kind ?? "") !== (rule.look_kind === "state" || rule.look_kind === "motion" ? rule.look_kind : "")) out.push(`look_kind ${rule.look_kind} does not take ${key}`);
    else if (!rule.fields) for (const r of roles) if (!lookKeyOffered(r, key)) out.push(`${r} has no ${key}`);
  }
  if (rule.rows !== undefined && !rule.item_path?.includes("$row")) out.push("rows needs an item_path with $row");

  let scope: LookScope;
  try { scope = scopeOf(rule, bindingOf(rule, u).owner); } catch (e) { return [...out, (e as Error).message]; }
  const test = (where: string, values: Readonly<Record<string, unknown>> | undefined, filled_in: (v: unknown) => boolean = () => false) => {
    for (const [name, value] of Object.entries(values ?? {})) for (const own of roles) {
      const { role: r, key } = destination(name, own);
      const why = refusal(r, rule.desktop && !key.endsWith("@desktop") ? key + "@desktop" : key, value, scope, filled_in(value));
      if (why) out.push(`${where} ${name}: ${why}`);
    }
  };
  const groups = [rule.options ?? {}, ...Object.values(rule.options_by_entry ?? {})];
  for (const options of [...groups, ...(rule.fields ?? []).map(f => f.options ?? {})]) if (Object.hasOwn(options, "null")) {
    out.push('the option key "null" is never read (nothing stored supplies no look): leave the option out');
  }
  // "$with" has a value only beside a with; "same" would be the option's own name.
  for (const options of groups) for (const [option, values] of Object.entries(options)) test(`option ${option}`, values, v => rule.with !== undefined && !JSON.stringify(v).includes('"same"'));
  const stated = statedOf(rule, u);
  const names = uniq(Object.values(stated).flatMap(o => Object.keys(o)).map(n => { const d = destination(n, role); return `${d.role}:${d.key}`; }));
  if (names.some(n => destination(n, role).role !== role)) for (const [option, values] of Object.entries(stated)) {
    const has = Object.keys(values).map(n => { const d = destination(n, role); return `${d.role}:${d.key}`; });
    const missing = names.filter(n => !has.includes(n));
    if (missing.length) out.push(`option ${option} does not state ${missing.join(", ")}: every option states every destination`);
  }
  test("companion", rule.companions, v => v === "same");
  for (const f of rule.fields ?? []) {
    const indexed = f.path.split(".").includes("$row");
    for (const [option, value] of Object.entries(f.options ?? {})) test(`field ${f.path} option ${option}`, { [`${f.role}:${f.key}`]: indexed ? { items: { 0: value } } : value });
  }
  const written: { key: string; options?: readonly string[] }[] = [], known = [...Object.keys(stated), ...(rule.fields ?? []).flatMap(f => Object.keys(f.options ?? {}))];
  for (const w of list(rule.with)) {
    const paths = list(w.path);
    if (!paths.length || paths.some(p => typeof p !== "string" || !p)) out.push("with has no path");
    if (Array.isArray(w.path) && (!w.absent || w.values || w.any || w.sum)) out.push("with: a list of paths goes only with absent");
    const states = statesOf(w);
    for (const values of states) test(`with ${paths.join(", ")}`, values, () => true);
    const keys = uniq(states.flatMap(v => Object.keys(v)).map(n => { const d = destination(n, role); return `${d.role}:${d.key}`; }));
    // Entries for different options never apply together.
    for (const key of keys) if (written.some(x => x.key === key && (!x.options || !w.for_options || x.options.some(o => w.for_options!.includes(o))))) out.push(`two with entries write ${key}`);
    keys.forEach(key => written.push({ key, options: w.for_options }));
    if (w.sum) for (const name of keys) {
      const { role: r, key } = destination(name, role);
      if ([0, 1, 8, 100, 400, 1000].every(n => refusal(r, key, n, scope))) out.push(`with.sum: ${key} takes no number`);
    }
    const absent = (w.for_options ?? []).filter(o => !known.includes(o));
    if (absent.length) out.push(`with.for_options names no option of the rule: ${absent.join(", ")}`);
  }
  if (!out.length && !carried) try { assertBindingFields(compile(rule, u, { kind: "", owner: "" }).row); } catch (e) { out.push((e as Error).message); }
  return out;
}

/** The content of a generated row, whatever the order of its fields. landed.json names it. */
export function rowHash(row: MapRow): string {
  const sorted = (v: unknown): unknown => Array.isArray(v) ? v.map(sorted)
    : v !== null && typeof v === "object" ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => a < b ? -1 : 1).map(([k, x]) => [k, sorted(x)])) : v;
  return createHash("sha256").update(JSON.stringify(sorted(row))).digest("hex");
}
