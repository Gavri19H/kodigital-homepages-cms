// CR-S2-35. Read the inspector and raw declarations, never the runtime's field grouping or converter.
import assert from "node:assert/strict";
import { bindingEvidence, bindingProblems } from "../../scripts/dyn-look/binding-evidence";
import { MOTION_VALUE_MAP } from "../../src/admin/leadgen/inspector/widgets/timeline";
import type { LeadgenPublicConfig } from "../../src/public/leadgen/config-dto";
import { decideEngine } from "../../src/public/leadgen/look/engine";
import { assertBindingFields, type MapRow } from "../../src/public/leadgen/look/map/index";
import { effectiveLook, lookSources, type OldFieldSource } from "../../src/public/leadgen/look/project";
import { lookSaveRequests, planLookSave } from "../../src/public/leadgen/look/save";
import { LOOK_ROLES, validateLook, type Looks, type LookScope, type LookValue } from "../../src/public/leadgen/look/shape";
import { partLookEdits, partReadBack, partWithoutEchoes, shownField, writePartEdits } from "../../src/public/leadgen/look/write-through";

type Obj = Record<string, unknown>;
const engine = (content: unknown) => decideEngine({ config: { sections: [content] } as LeadgenPublicConfig });
const nested = (keys: string[], leaf: unknown) => keys.reduceRight<unknown>((v, k) => ({ [k]: v }), leaf) as Obj;
const text = (v: unknown) => typeof v === "string" ? v : JSON.stringify(v);
const samples: Record<string, unknown[]> = {
  "design_overrides.size.width": ["s", "m", "l", "full", { custom_px: 384 }],
  "design_overrides.size.height": ["small", "medium", "large", { custom_px: 52 }],
  "layout.nudge_x": [-8, 0], "layout.nudge_y": [4, 12],
  "props.dyn.motion.enter": MOTION_VALUE_MAP.appear.map(e => e.stored),
  "props.dyn.motion.start": MOTION_VALUE_MAP.starts.map(e => e.stored),
  "props.dyn.motion.loop": MOTION_VALUE_MAP.attention.map(e => e.stored),
  "props.dyn.motion.delay_s": [0, 2, 1.001], "props.dyn.motion.pulse_s": [2, 1.001],
};

export function checkInverse(actual: ReturnType<typeof shownField>, path: string, stored: unknown, look: Looks[string]) {
  assert.deepEqual(actual, { path, stored, look });
}

export function fieldProblems(row: MapRow, scope: LookScope, at: keyof OldFieldSource, constants: Looks,
  sample: (row: MapRow) => unknown, direct: (row: MapRow, path: string, key: string, value: unknown) => unknown): string[] {
  const out = bindingProblems(row);
  if (out.length) return out;
  const b = row.binding, fields = b.fields!, inspector = bindingEvidence(row)!.binding;
  const scalar = inspector.kind === "scalar" ? inspector : undefined;
  const paths = new Set(fields.map(f => f.path));
  const keyOf = (key: string) => row.desktop && !key.endsWith("@desktop") ? key + "@desktop" : key;
  try {
    const declared = [b.path, ...(b.owns ?? []), ...b.valueMap.map(e => e.path), ...(scalar?.valueMap ?? []).map(e => e.path)];
    assert.deepEqual(paths, new Set(declared.filter(Boolean)));
    for (const path of paths) assert(!path.split(".").includes("$row"), path + " walks list rows ($row), so effectiveLook reads no old value");
    assertBindingFields(row);
    for (const key of row.look) assert(fields.some(f => f.role === row.role && keyOf(f.key) === keyOf(key)), "missing field " + key);
    if (row.control === "part-headline/style/alignment") for (const target of ["headline:text.align", "slot:place.align"]) {
      assert(fields.some(f => f.role + ":" + f.key === target), "missing " + target);
    }
    assert.deepEqual([b.typePaths, b.clears], [scalar?.typePaths, scalar?.clears]);
  } catch (e) { return [String(e)]; }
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
      const rows = [row], old = { [scope]: { [at]: record } };
      for (const role of LOOK_ROLES) {
        const want = expected[role] ?? {};
        assert.deepEqual(effectiveLook(role, { rows, old }), want);
        if (!expected[role]) continue;
        const owners = (from: object) => Object.fromEntries(Object.keys(want).map(k => [k, from]));
        assert.deepEqual(lookSources(role, { rows, old }), owners({ from: "old", level: scope, control: row.control }));
        assert.deepEqual(effectiveLook(role, { rows, old: { [scope]: { [at]: kept } } }), {});
      }
      const content = { components: [at === "node" ? record : {}] };
      const section = { ...(at === "section" && record), content_json: content };
      const current = scope === "part" ? { entry: row.entry, nodePath: [0], section }
        : scope === "theme" ? record : { [at]: record };
      const input = { current, rows, scope, targetId: "i5" }, selector = paths.size === 1 ? {} : { path };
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
  return out;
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
