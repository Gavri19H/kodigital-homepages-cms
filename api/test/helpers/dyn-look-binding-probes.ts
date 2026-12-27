// CR-S2-35. Read the inspector and raw declarations, never the runtime's field grouping or converter.
import assert from "node:assert/strict";
import { bindingEvidence, bindingProblems, type BindingEvidence } from "../../scripts/dyn-look/binding-evidence";
import { NUDGE_ACTION, REMOVE_FROM_ROW_ACTION, SIDE_BY_SIDE_ACTION } from "../../src/admin/leadgen/inspector/spec/std/M03";
import { MOTION_VALUE_MAP } from "../../src/admin/leadgen/inspector/widgets/timeline";
import { ADD_PART_TYPES } from "../../src/admin/leadgen/studio/add-part";
import type { LeadgenPublicConfig } from "../../src/public/leadgen/config-dto";
import { FUNNEL_TOKEN_ROLES } from "../../src/public/leadgen/designs/colour";
import {
  FRAME_BRAND_LOGO_LAYOUTS, FRAME_ELEMENT_ALIGNS, FRAME_FREE_TEXT_LIST_STYLES, FRAME_FREE_TEXT_SLOTS, FRAME_SIZES, registeredFrameProgressStyle,
} from "../../src/public/leadgen/designs/frames";
import { decideEngine } from "../../src/public/leadgen/look/engine";
import { assertBindingFields, type MapRow } from "../../src/public/leadgen/look/map/index";
import { effectiveLook, lookSources, type OldFieldSource } from "../../src/public/leadgen/look/project";
import { lookSaveRequests, planLookSave, type LookSavePlan } from "../../src/public/leadgen/look/save";
import { LOOK_ROLES, LOOK_SHAPE, validateLook, type Looks, type LookScope, type LookValue } from "../../src/public/leadgen/look/shape";
import { frameReadBack, partLookEdits, partReadBack, partWithoutEchoes, shownField, writePartEdits } from "../../src/public/leadgen/look/write-through";

type Obj = Record<string, unknown>;
const engine = (content: unknown) => decideEngine({ config: { sections: [content] } as LeadgenPublicConfig });
const pageEngine = (frame: Obj, theme: Obj = {}) => decideEngine({
  config: { sections: [] } as unknown as LeadgenPublicConfig, themeDyn: theme.dyn as Obj | undefined,
  framePacks: registeredFrameProgressStyle((frame.progress as Obj | undefined)?.style)?.packs?.length ?? 0,
});
const nested = (keys: string[], leaf: unknown) => keys.reduceRight<unknown>((v, k) => ({ [k]: v }), leaf) as Obj;
const text = (v: unknown) => typeof v === "string" ? v : JSON.stringify(v);
const modePath = "props.dyn.chart.bar_colour", modeKey = "box.bar_colour_mode";
// screens-theme.ts frameLists and bars-widget.ts barColours use these inspector values.
const itemValues: Record<string, readonly string[]> = {
  "brand_logos.items.$row.size": FRAME_SIZES,
  "images.$row.size": FRAME_SIZES,
  "free_text.$row.align": FRAME_ELEMENT_ALIGNS,
  "images.$row.align": FRAME_ELEMENT_ALIGNS,
  "footer.blocks.$row.list_style": FRAME_FREE_TEXT_LIST_STYLES,
  "props.bars.items.$row.colour": [...FUNNEL_TOKEN_ROLES, "own_0abC12"],
};
const samples: Record<string, unknown[]> = {
  "brand_logos.layout": [...FRAME_BRAND_LOGO_LAYOUTS], "brand_logos.align": [...FRAME_ELEMENT_ALIGNS],
  "brand_logos.slot": [...FRAME_FREE_TEXT_SLOTS],
  "design_overrides.size.width": ["s", "m", "l", "full", { custom_px: 384 }],
  "design_overrides.size.height": ["small", "medium", "large", { custom_px: 52 }],
  "layout.nudge_x": [-8, 0], "layout.nudge_y": [4, 12],
  "props.dyn.motion.enter": MOTION_VALUE_MAP.appear.map(e => e.stored),
  "props.dyn.motion.start": MOTION_VALUE_MAP.starts.map(e => e.stored),
  "props.dyn.motion.loop": MOTION_VALUE_MAP.attention.map(e => e.stored),
  "props.dyn.motion.delay_s": [0, 2, 1.001], "props.dyn.motion.pulse_s": [2, 1.001],
  "props.dyn.count_up.seconds": [1.001, 2],
  [modePath]: ["one", "position", "per_bar"],
};

export function checkInverse(actual: ReturnType<typeof shownField>, path: string, stored: unknown, look: Looks[string]) {
  assert.deepEqual(actual, { path, stored, look });
}

/** Each inspector choice edits an existing item. Another item still has its old field, a third only a stored look.
 *  Keep the expected request independent of the planner, including the index and the typed colour inverse. */
export function* indexedProbes(row: MapRow, path: string, constants: Looks = {}) {
  const approved = LOOK_SHAPE.field_forms!.indexed_markup.find(f => f.path === path);
  const choices = itemValues[path];
  assert(approved && choices && bindingEvidence(row)?.paths.includes(path), "unsupported item path " + path);
  const { scope, role, key } = approved, part = scope === "part", rows = [row];
  const leaf = path.split(".").at(-1)!;
  const listPath = path.split(".$row.")[0]!;
  const item = (id: string, value?: string) => ({ ...(part ? { label: id, value: { num: 1 } }
    : listPath === "brand_logos.items" ? { alt: id, media_id: id }
    : listPath === "images" ? { id, alt: id, media_id: id, slot: "above_section" }
    : listPath === "free_text" ? { id, slot: "above_section", blocks: [{ type: "paragraph", text: id }] }
    : { type: "list", items: [id] }), ...(value && { [leaf]: value }) });
  const record = (list: Obj[], look?: Looks): Obj => part
    ? { type: "Visual", question_id: "q", props: { kind: "bars", bars: { items: list }, dyn: { chart: { bar_colour: "per_bar" } } }, ...(look && { look }) }
    : listPath === "brand_logos.items" ? { brand_logos: { enabled: true, layout: "grid", items: list } }
    : nested(listPath.split("."), list);
  const convert = (s: string) => s.replace(/^own_/, "#");
  const mode: Looks[string] = part ? { [modeKey]: "per_bar" } : {};
  const old = (record: Obj) => ({ [scope]: { [part ? "node" : "frame"]: record } });
  const owner = { from: "old", level: scope, control: row.control };
  const absent = { rows, old: old(record([item("a"), item("b")])) };
  assert.equal(effectiveLook(role, absent)[key], undefined);
  assert.equal(lookSources(role, absent)[key], undefined);
  for (const [i, stored] of choices.entries()) {
    const index = i % 2, sibling = 1 - index, selector = { path, row: index };
    const concrete = path.replace("$row", String(index));
    const prior: string = choices[(i + 1) % choices.length]!, other: string = choices[(i + 2) % choices.length]!;
    const list = (selected?: string, last?: string) => [item("a", index === 0 ? selected : other),
      item("b", index === 1 ? selected : other), item("c", last)];
    const existing = { [role]: { [key]: { items: { 2: convert(prior) } } } };
    const before = record(list(prior), existing);
    const src = { rows, old: old(before) };
    const raw: Record<number, string> = { [index]: convert(prior), [sibling]: convert(other) };
    const projected: Looks = { ...constants, [role]: { ...constants[role], ...mode, [key]: { items: raw } } };
    for (const dest of LOOK_ROLES) {
      const want: Looks[string] = projected[dest] ?? {};
      assert.deepEqual(effectiveLook(dest, src), want);
      assert.deepEqual(lookSources(dest, src), Object.fromEntries(Object.keys(want).map(k => [k, owner])));
    }
    const section = { content_json: { components: [before] } };
    const current = part ? { section, nodePath: [0] } : { frame: before, theme: { looks: existing } };
    const input = { scope, rows, current, targetId: "i5" };
    const control = { id: row.control, value: stored, ...selector };
    const changes = { [key]: { items: { [index]: convert(stored) } } };
    const destination = { role, changes };
    function verify(plan: LookSavePlan, direct = false) {
      const saved: Looks = direct ? {} : structuredClone(constants);
      const items = { [index]: convert(stored), 2: convert(prior) };
      (saved[role] ??= {})[key] = { items };
      const clear = [{ owner: row.binding.owner, path: concrete, control: row.control }];
      assert.deepEqual(plan.clear, clear, "expected only " + concrete + " to clear");
      assert.deepEqual([plan.scope, plan.role, plan.looks], [scope, role, saved]);
      const requests = JSON.parse(JSON.stringify(lookSaveRequests(plan))) as ReturnType<typeof lookSaveRequests>;
      const kept = record(list(), saved);
      const content_json = { components: [kept] };
      assert.deepEqual(requests, part ? [{ method: "PATCH", url: "/api/admin/leadgen/sections/i5", body: { content_json } }] : [
        { method: "PUT", url: "/api/admin/leadgen/funnels/i5/theme", body: { looks: saved } },
        { method: "PUT", url: "/api/admin/leadgen/funnels/i5/frame", body: { frame_config_json: kept } },
      ]);
      const body = requests[0]!.body as { content_json: { components: Obj[] }; looks: Looks };
      const actual = part ? body.content_json.components[0]! : (requests[1]!.body as { frame_config_json: Obj }).frame_config_json;
      const looks = part ? actual.look as Looks : body.looks;
      if (part) assert.equal(engine(body.content_json), engine(section.content_json));
      else assert.equal(pageEngine(actual), pageEngine(before));
      const next = { rows, old: old(actual), [part ? "node" : "funnelTheme"]: looks };
      for (const [dest, values] of Object.entries(projected)) {
        const want = dest === role ? { ...values, [key]: { items: { ...items, [sibling]: convert(other) } } } : values;
        assert.deepEqual(effectiveLook(dest, next), want);
        assert.deepEqual(lookSources(dest, next), Object.fromEntries(Object.keys(values).map(k =>
          [k, Object.hasOwn(saved[dest] ?? {}, k) ? { from: scope } : owner])));
      }
      // A direct item edit leaves shared constants on the old sibling. The editor must refuse that partial inverse.
      const partial = direct && Object.keys(constants).length > 0;
      const shown = shownField(row, actual, looks, selector);
      if (partial) assert.equal(shown, undefined);
      else checkInverse(shown, concrete, stored, changes);
      assert.equal(shownField(row, actual, existing, selector), undefined);
      for (const [dest, values] of Object.entries(constants)) for (const k of Object.keys(values)) {
        const missing = structuredClone(looks);
        delete missing[dest]?.[k];
        assert.equal(shownField(row, actual, missing, selector), undefined);
      }
      const opened = partial ? kept : record(list(stored, prior), saved);
      if (part) assert.deepEqual(partReadBack(body.content_json, rows), { components: [opened] });
      else assert.deepEqual(frameReadBack(actual, looks, rows), opened);
    }
    yield { input, control, destination, verify };
  }
}

export function fieldProblems(row: MapRow, scope: LookScope, at: keyof OldFieldSource, constants: Looks,
  sample: (row: MapRow) => unknown, direct: (row: MapRow, path: string, key: string, value: unknown) => unknown,
  setAt: (record: Obj, path: string, value: unknown) => void): string[] {
  const out = bindingProblems(row);
  if (out.length) return out;
  const b = row.binding, fields = b.fields!, proof = bindingEvidence(row)!, inspector = proof.binding;
  const scalar = inspector.kind === "scalar" ? inspector : undefined;
  const paths = new Set(fields.map(f => f.path));
  const indexed = proof.paths.filter(p => p.split(".").includes("$row"));
  const keyOf = (key: string) => row.desktop && !key.endsWith("@desktop") ? key + "@desktop" : key;
  try {
    const declared = [b.path, scalar?.path, ...(b.owns ?? []), ...b.valueMap.map(e => e.path), ...(scalar?.valueMap ?? []).map(e => e.path)];
    assert.deepEqual(paths, new Set(declared.filter(Boolean)));
    // Route only the approved inspector path, scope and destination to the array probe.
    for (const path of indexed) {
      const approved = LOOK_SHAPE.field_forms!.indexed_markup.find(f => f.path === path && f.scope === scope);
      const field = fields.find(f => f.path === path);
      assert(approved && field && field.role === approved.role && keyOf(field.key) === approved.key, "unsupported item path " + path);
      const values = itemValues[path]!;
      for (const option of Object.keys(field.options ?? {})) assert(values.includes(option), "unknown item option " + option);
      for (const entry of b.valueMap) if ((entry.path ?? path) === path)
        assert(typeof entry.stored === "string" && values.includes(entry.stored), "unknown item value " + text(entry.stored));
      if (proof.paths.includes(modePath)) assert(fields.some(f => f.path === modePath && f.role === approved.role && keyOf(f.key) === modeKey),
        "missing " + modePath + " destination " + modeKey);
      for (const { input, control, destination, verify } of indexedProbes(row, path, constants)) {
        verify(planLookSave({ ...input, control }));
        verify(planLookSave({ ...input, ...destination }), true);
      }
      paths.delete(path);
    }
    for (const path of paths) assert(!path.split(".").includes("$row"), path + " walks list rows ($row), so effectiveLook reads no old value");
    assertBindingFields(row);
    for (const key of row.look) assert(fields.some(f => f.role === row.role && keyOf(f.key) === keyOf(key)), "missing field " + key);
    if (row.control === "part-headline/style/alignment") for (const target of ["headline:text.align", "slot:place.align"]) {
      assert(fields.some(f => f.role + ":" + f.key === target), "missing " + target);
    }
    if (inspector.kind === "action" && inspector.action === NUDGE_ACTION) for (const axis of ["x", "y"]) {
      const path = "layout.nudge_" + axis, key = "place.offset_" + axis;
      assert(fields.some(f => f.path === path && f.role === "slot" && f.key.split("@")[0] === key), "missing " + path + " for slot:" + key);
    }
    assert.deepEqual([b.typePaths, b.clears], [scalar?.typePaths, scalar?.clears]);
  } catch (e) { return [indexed.length ? b.owner + ":" + indexed.join(", ") + " " + e : String(e)]; }
  const together = new Map<string, { stored: unknown; expected: Looks; kept: Obj }>();
  for (const source of paths) {
    const group = fields.filter(f => f.path === source), first = group[0]!;
    const choices = scalar?.valueMap?.length ? scalar.valueMap : b.valueMap;
    const values = choices.filter(e => (e.path ?? (scalar?.path || b.path || source)) === source).map(e => e.stored);
    if (!scalar?.valueMap?.length) for (const value of samples[source] ?? []) if (!values.includes(value)) values.push(value);
    for (const option of group.flatMap(f => Object.keys(f.options ?? {}))) if (!values.some(v => text(v) === option)) {
      if (scalar?.valueMap?.length) { out.push(source + " has no inspector option " + option); continue; }
      try { values.push(JSON.parse(option)); } catch { values.push(option); }
    }
    if (!values.length) values.push(sample({ ...row, role: first.role, look: [first.key] }));
    const variants = source === b.path ? Object.entries(b.typePaths ?? {}) : [];
    for (const [type, path] of [["", source] as const, ...variants]) for (const stored of values) try {
      assert(stored != null, "no sample");
      const expected = structuredClone(constants);
      for (const { role, key, options } of group) {
        const option = text(stored);
        if (options) assert(Object.hasOwn(options, option), "missing " + role + ":" + key + " option " + option);
        const converted = direct(row, path, key, stored);
        const value = options ? options[option] : converted;
        if (path === "layout.align" && role === "headline" && key === "text.align") assert.deepEqual(value, { follow_theme: stored });
        if ((path === "layout.align" && key === "place.align") || samples[path]) assert.deepEqual(value, converted, role + ":" + key + " option " + option);
        (expected[role] ??= {})[keyOf(key)] = value as LookValue;
      }
      assert.deepEqual(validateLook(expected, scope), []);
      const keys = path.split("."), record = { ...(type && { type }), ...nested(keys, stored) };
      const kept = { ...(type && { type }), ...nested(keys.slice(0, path.startsWith("props.dyn.") ? 2 : -1), {}) };
      if (type && path !== b.path) {
        // Leave a different, inactive primary in place so a fallback read or a broad clear is visible.
        const other = values.find(v => v !== stored) ?? "accent";
        setAt(record, b.path, other);
        setAt(kept, b.path, other);
      }
      if (!type && !together.has(path)) together.set(path, { stored, expected, kept });
      const rows = [row], old = { [scope]: { [at]: record } };
      for (const role of LOOK_ROLES) {
        const want = expected[role] ?? {};
        assert.deepEqual(effectiveLook(role, { rows, old }), want);
        if (!expected[role]) continue;
        const owners = (from: object) => Object.fromEntries(Object.keys(want).map(k => [k, from]));
        assert.deepEqual(lookSources(role, { rows, old }), owners({ from: "old", level: scope, control: row.control }));
        assert.deepEqual(effectiveLook(role, { rows, old: { [scope]: { [at]: kept } } }), {});
        assert.deepEqual(lookSources(role, { rows, old: { [scope]: { [at]: kept } } }), {});
      }
      const content = { components: [at === "node" ? record : {}] };
      const section = { ...(at === "section" && record), content_json: content };
      const current = scope === "part" ? { entry: row.entry, nodePath: [0], section }
        : scope === "theme" ? record : { [at]: record };
      const input = { current, rows, scope, targetId: "i5" }, selector = paths.size + indexed.length === 1 ? {} : { path };
      const plan = planLookSave({ ...input, control: { id: row.control, value: stored, ...selector } });
      const clear = [{ owner: b.owner, path, control: row.control }];
      assert.deepEqual([plan.scope, plan.clear, plan.looks], [scope, clear, expected]);
      const requests = JSON.parse(JSON.stringify(lookSaveRequests(plan))) as ReturnType<typeof lookSaveRequests>;
      const saved = requests[0]!.body as Obj;
      if (scope === "part") {
        const content_json = { components: [{ ...(at === "node" && kept), look: expected }] };
        const body = { ...(at === "section" && kept), content_json };
        assert.deepEqual(requests, [{ method: "PATCH", url: "/api/admin/leadgen/sections/i5", body }]);
        assert.equal(engine(saved.content_json), engine(content));
      } else if (scope === "theme") {
        assert.deepEqual(saved, { ...(keys.length === 2 && keys[0] !== "dyn" ? nested(keys, null) : kept), looks: expected });
      } else if (at === "frame") {
        assert.deepEqual(requests.map(r => r.body), [{ looks: expected }, { frame_config_json: kept }]);
      } else assert.deepEqual(saved, { theme_json: { ...kept, looks: expected } });
      if (at === "frame") assert.equal(pageEngine((requests[1]!.body as Obj).frame_config_json as Obj), pageEngine(record));
      if (at === "theme") assert.equal(pageEngine({}, "theme_json" in saved ? saved.theme_json as Obj : saved), pageEngine({}, record));
      const looks = plan.looks as Looks;
      checkInverse(shownField(row, kept, looks, selector), path, stored, expected[first.role]!);
      for (const [role, changes] of Object.entries(expected)) {
        const level = scope === "part" ? "node" : scope === "theme" ? "savedTheme" : "funnelTheme";
        const src = { rows, old, [level]: looks };
        assert.deepEqual(effectiveLook(role, src), changes);
        assert.deepEqual(lookSources(role, src), Object.fromEntries(Object.keys(changes).map(k => [k, { from: scope }])));
        for (const [key, value] of Object.entries(changes)) {
          const incomplete = structuredClone(looks);
          delete incomplete[role]![key];
          assert.equal(shownField(row, kept, incomplete, selector), undefined);
          const edit = planLookSave({ ...input, role, changes: { [key]: value } });
          assert.deepEqual(edit.clear, clear);
          assert.deepEqual(lookSaveRequests(edit), requests);
        }
      }
    } catch (e) { out.push(b.owner + ":" + path + " stored " + text(stored) + " " + e); }
  }
  // Replay independent leaves together. A projection that only reads the first populated field, or a planner
  // that clears a neighbour, can pass every isolated sample above.
  if (together.size > 1) try {
    const record: Obj = {}, expected = structuredClone(constants), rows = [row];
    for (const [path, example] of together) {
      setAt(record, path, example.stored);
      for (const f of fields.filter(f => f.path === path))
        (expected[f.role] ??= {})[keyOf(f.key)] = example.expected[f.role]![keyOf(f.key)]!;
    }
    const src = { rows, old: { [scope]: { [at]: record } } };
    for (const [role, values] of Object.entries(expected)) {
      assert.deepEqual(effectiveLook(role, src), values);
      assert.deepEqual(lookSources(role, src), Object.fromEntries(Object.keys(values).map(k =>
        [k, { from: "old", level: scope, control: row.control }])));
    }
    const content = { components: [at === "node" ? record : {}] };
    const section = { ...(at === "section" && record), content_json: content };
    const current = scope === "part" ? { entry: row.entry, nodePath: [0], section } : scope === "theme" ? record : { [at]: record };
    for (const [path, example] of together) {
      const control = { id: row.control, value: example.stored, path };
      const plan = planLookSave({ current, rows, scope, targetId: "i5", control });
      assert.deepEqual(plan.clear, [{ owner: b.owner, path, control: row.control }]);
      assert.deepEqual(plan.looks, example.expected);
      const kept = structuredClone(example.kept);
      for (const [other, peer] of together) if (other !== path) setAt(kept, other, peer.stored);
      if (at === "node") assert.deepEqual(lookSaveRequests(plan)[0]!.body, {
        content_json: { components: [{ ...kept, look: example.expected }] },
      });
      const first = fields.find(f => f.path === path)!;
      checkInverse(shownField(row, kept, plan.looks, { path }), path, example.stored, example.expected[first.role]!);
    }
  } catch (e) { out.push("simultaneous " + [...together.keys()].join(", ") + " " + e); }
  return out;
}

/** M03 stores one relationship across siblings. The inverse is the editor's reconstructed run, never a scalar id. */
export function membershipProblems(row: MapRow, proof: BindingEvidence): string[] {
  try {
    const b = row.binding, key = "place.row", rows = [row];
    assert(proof.binding.kind === "action");
    const remove = proof.binding.action === REMOVE_FROM_ROW_ACTION;
    assert(remove || proof.binding.action === SIDE_BY_SIDE_ACTION);
    assert.deepEqual([b.kind, b.path, b.owns, b.valueMap], ["action", "", proof.paths, []]);
    assert.deepEqual([row.role, row.look, row.desktop, row.factor, row.companions], ["slot", [key], false, undefined, undefined]);
    assert.deepEqual([row.look_kind, row.options], remove ? ["preset", { own: { [key]: "own" } }] : ["value", {}]);
    if (b.fields) assert.deepEqual(b.fields, [{ path: "layout.row", role: "slot", key }]);
    const { type, defaultProps, childTypes } = ADD_PART_TYPES[row.entry]!;
    const base = { type, ...(defaultProps && { props: defaultProps }), ...(childTypes && { children: childTypes.map(type => ({ type })) }) };
    const look = (choice: string) => ({ slot: { [key]: choice } });
    for (const join of ["with_next", "with_next_keep"]) {
      const members = ["a", "b", "c"].map((question_id, i) => ({ ...base, question_id,
        layout: { row: "shared", nudge_x: 4 * i, ...(join === "with_next_keep" && { mobile: "keep" }) } }));
      const outside = { ...base, question_id: "outside", layout: { width: "m" } };
      const content = { components: [...members, outside] }, section = { content_json: content };
      for (const [i, node] of content.components.entries()) {
        const src = { rows, old: { part: { node, section } } }, reads = i < 2 && !remove;
        assert.deepEqual(effectiveLook("slot", src), reads ? look(join).slot : {});
        assert.deepEqual(lookSources("slot", src), reads ? { [key]: { from: "old", level: "part", control: row.control } } : {});
      }
      const input = { rows, scope: "part" as const, targetId: "i5", current: { entry: row.entry, section, nodePath: [1] } };
      const value = remove ? "own" : join;
      const clear = proof.paths.filter(p => p === "layout.row" || join === "with_next_keep")
        .map(path => ({ owner: "part", control: row.control, path }));
      const saved = { components: [...members.map(({ layout, ...node }, i) => ({ ...node, layout: { nudge_x: layout.nudge_x },
        ...((i === 1 || (!remove && i === 0)) && { look: look(value) }) })), outside] };
      for (const change of [{ control: { id: row.control, value } }, { role: "slot", changes: { [key]: value } }]) {
        const plan = planLookSave({ ...input, ...change });
        assert.deepEqual([plan.clear, plan.looks], [clear, look(value)]);
        const requests = JSON.parse(JSON.stringify(lookSaveRequests(plan)));
        assert.deepEqual(requests, [{ method: "PATCH", url: "/api/admin/leadgen/sections/i5", body: { content_json: saved } }]);
        const actual = requests[0]!.body.content_json;
        assert.equal(engine(actual), engine(content));
        const opened = partReadBack(actual, rows) as typeof content;
        const id = opened.components[0]!.layout;
        if (!remove) assert("row" in id && id.row);
        assert.deepEqual(opened.components.map(n => n.layout), [...members.map(({ layout }) => ({
          nudge_x: layout.nudge_x, ...(!remove && "row" in id && { row: id.row, ...(layout.mobile && { mobile: "keep" }) }),
        })), outside.layout]);
        assert.deepEqual(partLookEdits(actual, opened, rows, true), []);
        assert.deepEqual(partWithoutEchoes(actual, opened, rows), saved);
      }
    }
    return [];
  } catch (e) { return ["layout.row / layout.mobile " + e]; }
}

export function editorSave(row: MapRow, before: Obj, after: Obj, path: string, value: unknown, expected: Obj) {
  const rows = [row], edits = partLookEdits(before, after, rows, true);
  assert.deepEqual(edits, [{ row, nodePath: [0], selector: { path }, value }]);
  const saved = writePartEdits(partWithoutEchoes(before, after, rows), edits, rows);
  assert.deepEqual(saved, expected);
  assert.equal(engine(saved), engine(before));
  const opened = partReadBack(saved, rows) as Obj;
  const again = partLookEdits(saved, opened, rows, true);
  assert.deepEqual(again, []);
  assert.deepEqual(writePartEdits(partWithoutEchoes(saved, opened, rows), again, rows), expected);
  return opened;
}
