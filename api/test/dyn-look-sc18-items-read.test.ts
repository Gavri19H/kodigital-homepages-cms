import { expect, it } from "vitest";
import { bindingCensus } from "../scripts/dyn-look/binding-census";
import { bindingEvidence, bindingProblems } from "../scripts/dyn-look/binding-evidence";
import { bindingFields } from "../src/public/leadgen/look/binding-fields";
import { assertBindingFields, MAP_ROWS, type MapRow } from "../src/public/leadgen/look/map/index";
import { effectiveLook, lookSources, oldFieldOf, type StoredLooks } from "../src/public/leadgen/look/project";
import { LOOK_SHAPE } from "../src/public/leadgen/look/shape";

const mode = { path: "props.dyn.chart.bar_colour", role: "chart_drawing", key: "box.bar_colour_mode" };
const cases = [
  { path: "footer.blocks.$row.list_style", scope: "funnel", role: "footer_row", key: "text.list_style",
    list: [{ type: "list", list_style: "ordered" }, { type: "list" }, { type: "list", list_style: "check" },
      { type: "heading", list_style: "ordered" }, { type: "list", list_style: "bad" }],
    first: "ordered", last: "check", edit: "unordered" },
  { path: "props.bars.items.$row.colour", scope: "part", role: "chart_drawing", key: "box.bar_colour",
    list: [{ colour: "accent" }, { label: "middle" }, { colour: "own_0abC12" }, null, { colour: "#123456" }],
    first: "accent", last: "#0abC12", edit: "#De1234" },
  { path: "brand_logos.items.$row.size", scope: "funnel", role: "brand_strip", key: "size.picture_step",
    list: [{ size: "s" }, { alt: "middle" }, { size: "l" }, null, { size: "bad" }],
    first: "s", last: "l", edit: "m" },
  { path: "images.$row.size", scope: "funnel", role: "frame_image", key: "size.picture_step",
    list: [{ size: "s" }, { alt: "middle" }, { size: "l" }, null, { size: "bad" }],
    first: "s", last: "l", edit: "m" },
  { path: "free_text.$row.align", scope: "funnel", role: "body_text", key: "place.frame_align",
    list: [{ align: "left" }, { id: "middle" }, { align: "right" }, null, { align: "bad" }],
    first: "left", last: "right", edit: "center" },
] as const;

const writers = bindingCensus([]).members.flatMap(c => {
  const proof = bindingEvidence(c);
  return proof?.paths.some(p => p.includes("$row")) ? [{ row: c.row!, proof }] : [];
});

function example(c: typeof cases[number], list: unknown = c.list, bar_colour = "per_bar") {
  const { path, role, key, scope } = c;
  const { row: original, proof } = writers.find(w => w.proof.paths.includes(path))!;
  const fields = [{ path, role, key }, ...(scope === "part" ? [mode] : [])];
  const row: MapRow = { ...original, kind: "look", look_kind: "value", role, look: fields.map(f => f.key), why: "",
    binding: { kind: "widget", owner: proof.owner, path: "", owns: proof.paths, valueMap: [], fields } };
  const record = scope === "part" ? { props: { bars: { items: list }, dyn: { chart: { bar_colour } } } }
    : role === "brand_strip" ? { brand_logos: { items: list } }
    : role === "frame_image" ? { images: list }
    : role === "body_text" ? { free_text: list } : { footer: { blocks: list } };
  const src: StoredLooks = { rows: [row], old: scope === "part" ? { part: { node: record } } : { funnel: { frame: record } } };
  const scalar = scope === "part" ? { [mode.key]: bar_colour } : {};
  return { row, record, src, scalar };
}

it("projects every offered list at its authored indices and catches a broadcast to both siblings", () => {
  expect(writers).toHaveLength(6); // Image alignment also has a writer.
  expect(LOOK_SHAPE.field_forms?.indexed_markup).toEqual(cases.map(({ path, scope, role, key }) => ({ path, scope, role, key })));
  for (const c of cases) {
    const { row, record, src, scalar } = example(c);
    const before = structuredClone(record);
    assertBindingFields(row);
    expect(bindingProblems(row)).toEqual([]);
    expect(bindingFields(row).map(s => s.path).sort()).toEqual([...row.binding.owns!].sort());
    const want = { ...scalar, [c.key]: { items: { 0: c.first, 2: c.last } } };
    const check = (result: unknown) => expect(result, c.path).toEqual(want);
    check(effectiveLook(c.role, src));
    check(oldFieldOf(row, record)?.look);
    expect(() => check({ ...scalar, [c.key]: { items: { 0: c.first, 2: c.first } } })).toThrow();
    expect(lookSources(c.role, src)[c.key]).toEqual({ from: "old", level: c.scope, control: row.control });
    expect(record).toEqual(before);
  }
});

it("overrides only valid direct indices, including an existing member with no old leaf", () => {
  for (const c of cases) {
    const { src, scalar } = example(c);
    const home = c.scope === "part" ? "node" : "funnelTheme";
    src[home] = { [c.role]: { [c.key]: { items: { 2: c.edit } } } };
    expect(effectiveLook(c.role, src)).toEqual({ ...scalar, [c.key]: { items: { 0: c.first, 2: c.edit } } });
    const items = { 0: c.edit, 1: c.first, 2: "invalid", 3: c.edit, 9: c.edit, "04": c.edit };
    src[home] = { [c.role]: { [c.key]: { items } } };
    const before = structuredClone(src);
    expect(effectiveLook(c.role, src)).toEqual({ ...scalar, [c.key]: { items: { 0: c.edit, 1: c.first, 2: c.last } } });
    expect(lookSources(c.role, src)[c.key]).toEqual({ from: c.scope });
    expect(src).toEqual(before);
    src[home] = { [c.role]: { [c.key]: c.edit } };
    expect(effectiveLook(c.role, src)).toEqual({ ...scalar, [c.key]: { items: { 0: c.first, 2: c.last } } });
  }
});

it("keeps absent members absent and projects bar mode and brand alignment independently", () => {
  for (const c of cases) for (const list of [null, [], [null, {}, 2], { 0: c.list[0] }]) {
    const { src, scalar } = example(c, list);
    expect(effectiveLook(c.role, src)).toEqual(scalar);
    expect(lookSources(c.role, src)[c.key]).toBeUndefined();
    src[c.scope === "part" ? "node" : "funnelTheme"] = { [c.role]: { [c.key]: { items: { 0: c.edit } } } };
    expect(effectiveLook(c.role, src)).toEqual(scalar);
  }
  for (const value of ["one", "position", "per_bar", "blend"]) {
    expect(effectiveLook(mode.role, example(cases[1], [], value).src)).toEqual(value === "blend" ? {} : { [mode.key]: value });
  }
  const bars = example(cases[1], cases[1].list, "one");
  bars.src.node = { [mode.role]: { [mode.key]: "per_bar" } };
  expect(effectiveLook(mode.role, bars.src)).toEqual({ [mode.key]: "per_bar", [cases[1].key]: { items: { 0: "accent", 2: "#0abC12" } } });
  expect(lookSources(mode.role, bars.src)).toEqual({ [mode.key]: { from: "part" },
    [cases[1].key]: { from: "old", level: "part", control: bars.row.control } });
  const field = { path: "brand_logos.align", role: "brand_strip", key: "place.frame_align" };
  const original = MAP_ROWS.find(r => r.control === "theme-frame/logos/alignment")!;
  const strip: MapRow = { ...original, role: field.role, kind: "look", look_kind: "value", look: [field.key],
    binding: { kind: "widget", owner: "frame", path: "", valueMap: [], owns: [field.path], fields: [field] } };
  expect(bindingProblems(strip)).toEqual([]);
  expect(effectiveLook(field.role, { rows: [strip], old: { funnel: { frame: { brand_logos: { align: "center" } } } } }))
    .toEqual({ [field.key]: "center" });
});

it("rejects wrong owners, paths, roles and keys before reading a list, including quote-area rules", () => {
  const trap = new Proxy({}, { getOwnPropertyDescriptor() { throw Error("read unsupported storage"); } });
  const quotes = MAP_ROWS.filter(r => r.binding.owner.startsWith("quote-area:") && r.binding.path.includes("$row"));
  expect(quotes.map(r => r.binding.path)).toEqual(["rules.$row.shape", "rules.$row.panel"]);
  for (const c of cases) {
    const { row } = example(c);
    const check = (owner: string, path: string, role = row.role, key = row.look[0]!, owns = [path]) => {
      const bad = { ...row, binding: { ...row.binding, owner, owns, fields: [{ path, role, key }] } };
      expect(bindingFields(bad)).toEqual([]);
      expect(oldFieldOf(bad, trap)).toBeUndefined();
      const old = { part: { node: trap, section: trap }, funnel: { frame: trap, theme: trap }, theme: { theme: trap } };
      expect(effectiveLook(role, { rows: [bad], old })).toEqual({});
    };
    for (const owner of ["frame", "funnel-theme", "part", "section", "theme"]) if (owner !== row.binding.owner) check(owner, c.path);
    for (const { binding } of quotes) check(binding.owner, binding.path);
    check(row.binding.owner, c.path + ".extra");
    check(row.binding.owner, c.path.replace("$row", "0"));
    check(row.binding.owner, c.path, c.role === "brand_strip" ? "frame_image" : "brand_strip");
    check(row.binding.owner, c.path, c.role, "text.align");
    check(row.binding.owner, c.path, c.role, c.key + "@desktop");
    check(row.binding.owner, c.path, c.role, c.key, []);
  }
});
