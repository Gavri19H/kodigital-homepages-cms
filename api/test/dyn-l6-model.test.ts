import { runInNewContext } from "node:vm";
import { describe, expect, it } from "vitest";
import { renderStudioSeedData, SECTION_STUDIO_SCRIPT } from "../src/admin/leadgen/ui-section-studio";
import { validateSectionContent } from "../src/public/leadgen/components/content-schema";
import { renderComponent } from "../src/public/leadgen/components/presets";
import { toPublicComponent } from "../src/public/leadgen/config-dto";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { FORMAT_DEFS } from "../src/public/leadgen/dynamic/l1/formats";
import { visualDef } from "../src/public/leadgen/dynamic/l6/visual-def";
import {
  defaultVisualProps, projectVisualProps, validateVisualProps, type VisualCond, type VisualKind, type VisualProps,
} from "../src/public/leadgen/dynamic/l6/visual-model";
import { dynComponents } from "../src/public/leadgen/dynamic/registry";
import { miniDocument } from "./helpers/mini-dom";
import { createDb, page } from "./helpers/x06-a2-sqlite";

const kinds = ["line", "bars", "scale", "ring", "cycle"] as const satisfies readonly VisualKind[];
const fill = { mode: "value", seconds: 1, show: "none" } as const;
const ring = { kind: "ring", fill } satisfies VisualProps;
const token = "{{v:goal}}";
const item = { label: token, value: { var: "calc:goal" } };
const zone = { upto: 20, label: token, tone: "mid" } as const;
const always = { label: "Start", lit: { always: true } } as const;
const picked = { label: token, lit: { var: "answer:goal", op: "in", value: ["monthly", 0] } satisfies VisualCond };
const settings = {
  line: {
    from_date: { var: "ready:today" }, to_date: { num: 0 }, shape: "steps", points: 4, labels: "every",
    area: false, gradient: false, zone: { after: "end", label: token }, callout: { point: 0, text: token },
  },
  bars: { direction: "across", items: [item, item, item], shares: false },
  scale: { zones: [{ ...zone, upto: 10 }, zone], you_label: token },
  cycle: { nodes: [always, picked, always], reveal: "all" },
} satisfies Required<Pick<VisualProps, "line" | "bars" | "scale" | "cycle">>;

function withSettings(kind: keyof typeof settings, changes: Record<string, unknown> = {}) {
  return { kind, fill, [kind]: { ...settings[kind], ...changes } };
}
function withFill(changes: Record<string, unknown>) {
  return { ...ring, fill: { ...fill, ...changes } };
}
function withBarItem(changes: Record<string, unknown>) {
  return withSettings("bars", { items: [item, item, { ...item, ...changes }] });
}
function withScaleZone(changes: Record<string, unknown>) {
  return withSettings("scale", { zones: [{ ...zone, upto: 10 }, { ...zone, ...changes }] });
}
function withCycleNode(changes: Record<string, unknown>) {
  return withSettings("cycle", { nodes: [always, always, { ...picked, ...changes }] });
}
function withCondition(changes: Record<string, unknown>) {
  return withCycleNode({ lit: { ...picked.lit, ...changes } });
}

// Each input changes one field in an otherwise valid stored part.
type InvalidField = [path: string, values: unknown[], input: (value: unknown) => unknown];
const invalidFields: InvalidField[] = [
  ["kind", ["pie", 1, undefined], kind => ({ ...ring, kind })],
  ["title", ["t".repeat(121), 5], title => ({ ...ring, title })],
  ["start", [{ var: "weight" }, { num: NaN }, { num: 0, var: "answer:weight" }], start => ({ ...ring, start })],
  ["end", [2, { num: Infinity }], end => ({ ...ring, end })],
  ["min", [null, { num: "0" }], min => ({ ...ring, min })],
  ["max", [{}, []], max => ({ ...ring, max })],
  ["fill", [null, [], undefined], value => ({ ...ring, fill: value })],
  ["fill.mode", ["duration", undefined], mode => withFill({ mode })],
  ["fill.seconds", [0.19, 60.01, NaN, "2"], seconds => withFill({ seconds })],
  ["fill.show", ["count", undefined], show => withFill({ show })],
  ["fill.messages", [Array(9).fill("Wait"), "Loading"], messages => withFill({ messages })],
  ["fill.messages[1]", ["m".repeat(121), 0], message => withFill({ messages: ["Wait", message] })],
  ["line.from_date", [{ var: "date" }, "2026-12-07"], from_date => withSettings("line", { from_date })],
  ["line.to_date", [{ num: "123" }], to_date => withSettings("line", { to_date })],
  ["line.shape", ["bezier", undefined], shape => withSettings("line", { shape })],
  ["line.points", [1, 13, 2.5], points => withSettings("line", { points })],
  ["line.labels", ["all"], labels => withSettings("line", { labels })],
  ["line.area", ["false"], area => withSettings("line", { area })],
  ["line.gradient", [1], gradient => withSettings("line", { gradient })],
  ["line.zone.after", ["last", 1.5], after => withSettings("line", { zone: { ...settings.line.zone, after } })],
  ["line.zone.label", ["z".repeat(61)], label => withSettings("line", { zone: { ...settings.line.zone, label } })],
  ["line.callout.point", ["start", 0.1], point => withSettings("line", { callout: { ...settings.line.callout, point } })],
  ["line.callout.text", ["c".repeat(81)], text => withSettings("line", { callout: { ...settings.line.callout, text } })],
  ["bars.direction", ["down"], direction => withSettings("bars", { direction })],
  ["bars.items", [[], Array(9).fill(item)], items => withSettings("bars", { items })],
  ["bars.items[2].label", ["b".repeat(61)], label => withBarItem({ label })],
  ["bars.items[2].value", [0, { num: Infinity }, { var: "goal" }], value => withBarItem({ value })],
  ["bars.shares", ["true"], shares => withSettings("bars", { shares })],
  ["scale.zones", [[zone], Array.from({ length: 7 }, (_, i) => ({ ...zone, upto: i }))], zones => withSettings("scale", { zones })],
  ["scale.zones[1].upto", [9, 10, Infinity, "20"], upto => withScaleZone({ upto })],
  ["scale.zones[1].label", ["z".repeat(41)], label => withScaleZone({ label })],
  ["scale.zones[1].tone", ["neutral"], tone => withScaleZone({ tone })],
  ["scale.you_label", ["y".repeat(41)], you_label => withSettings("scale", { you_label })],
  ["cycle.nodes", [Array(2).fill(always), Array(9).fill(always)], nodes => withSettings("cycle", { nodes })],
  ["cycle.nodes[2].label", ["n".repeat(41)], label => withCycleNode({ label })],
  ["cycle.nodes[2].lit.var", ["goal"], value => withCondition({ var: value })],
  ["cycle.nodes[2].lit.op", ["is_true"], op => withCondition({ op })],
  ["cycle.nodes[2].lit.value", [null, Infinity, {}], value => withCondition({ value })],
  ["cycle.nodes[2].lit.value[1]", [null, [], {}], element => withCondition({ value: ["monthly", element] })],
  ["cycle.reveal", ["in_groups"], reveal => withSettings("cycle", { reveal })],
];

describe("Visual stored fields", () => {
  it.each(kinds)("supplies a complete, valid %s default and projects sparse settings to it", kind => {
    const defaults = defaultVisualProps(kind);
    expect(defaults.kind).toBe(kind);
    expect(defaults.fill).toBeDefined();
    if (kind !== "ring") expect(defaults[kind]).toBeDefined();
    expect(validateVisualProps(defaults)).toEqual([]);
    expect(projectVisualProps({ kind })).toEqual(defaults);
  });

  it("keeps bar defaults independent when the inspector edits one Visual", () => {
    const first = defaultVisualProps("bars");
    const original = structuredClone(first);
    const second = defaultVisualProps("bars");
    const firstItem = first.bars!.items[0]!;
    firstItem.label += " changed";
    firstItem.value = { num: 47 };
    expect(second).toEqual(original);
    expect(defaultVisualProps("bars")).toEqual(original);
  });

  it.each(invalidFields)("reports one issue at props.%s for each bad value", (path, values, input) => {
    for (const value of values) {
      expect(validateVisualProps(input(value)), `Invalid value: ${String(value)}`).toEqual([{
        path: `props.${path}`, code: expect.stringMatching(/\S/), message: expect.stringMatching(/\S/),
      }]);
    }
  });

  it("tells the author which collection to fix and how many items it accepts", () => {
    expect(validateVisualProps(withSettings("bars", { items: [] }))[0]?.message).toMatch(/bars.*1.*8/i);
  });

  it("reports malformed props at the object's root", () => {
    for (const props of [null, 0, [], "ring"]) {
      expect(validateVisualProps(props)).toMatchObject([{ path: "props" }]);
    }
  });

  it.each([{ always: false }, { ...picked.lit, always: true }])("rejects the malformed condition %j", lit => {
    const errors = validateVisualProps(withCycleNode({ lit }));
    expect(errors.length).toBeGreaterThan(0);
    expect(errors.every(issue => issue.path.startsWith("props.cycle.nodes[2].lit"))).toBe(true);
  });
});

const validBounds = [
  { ...withSettings("line", {
    points: 2, shape: "straight", labels: "ends", zone: { after: 0, label: "z".repeat(60) },
    callout: { point: "end", text: "c".repeat(80) },
  }), title: "t".repeat(120), fill: { mode: "time", show: "percent", seconds: 0.2, messages: Array(8).fill("m".repeat(120)) } },
  { ...withSettings("line", { points: 12, shape: "ease_out", labels: "none", area: true, gradient: true }),
    fill: { mode: "value", show: "number", seconds: 60, messages: [] } },
  ...[1, 8].map(count => withSettings("bars", { direction: "up", items: Array(count).fill({ label: "b".repeat(60), value: { num: 0 } }) })),
  ...[2, 6].map(count => withSettings("scale", {
    you_label: "y".repeat(40), zones: Array.from({ length: count }, (_, i) => ({
      upto: i - 0.5, label: "z".repeat(40), tone: ["good", "mid", "bad", "highlight"][i % 4],
    })),
  })),
  ...[3, 8].map(count => withSettings("cycle", { reveal: "one_by_one", nodes: Array(count).fill({ ...always, label: "n".repeat(40) }) })),
];

// Include an unknown key on every authored object, down to refs and both forms of condition.
function markUnknownFields(value: unknown, path: string, paths: string[]): unknown {
  if (Array.isArray(value)) return value.map((entry, i) => markUnknownFields(entry, `${path}[${i}]`, paths));
  if (typeof value !== "object" || value === null) return value;
  const fields = Object.entries(value).map(([key, entry]) => [key, markUnknownFields(entry, `${path}.${key}`, paths)]);
  paths.push(`${path}.obsolete`);
  return { ...Object.fromEntries(fields), obsolete: "discard me" };
}

describe("Visual projection", () => {
  it.each(FORMAT_DEFS)("saves the shared $id format on the individual pick", ({ id }) => {
    const pick = { var: "answer:goal", format: id };
    for (const props of [
      { ...defaultVisualProps("line"), start: pick, end: pick, line: { ...defaultVisualProps("line").line!, from_date: pick, to_date: pick } },
      { ...defaultVisualProps("scale"), min: pick, max: pick },
      withBarItem({ value: pick }),
    ]) {
      const node = { type: "Visual", question_id: "visual", props };
      expect(validateSectionContent({ components: [node] }).errors).toEqual([]);
      expect(toPublicComponent(node).props).toMatchObject(props);
    }
  });

  it.each(["", "made_up", 7, null])("rejects the unknown pick format %j without dropping its valid variable", format => {
    const props = { ...ring, end: { var: "answer:goal", format } };
    const node = { type: "Visual", question_id: "visual", props };
    expect(validateSectionContent({ components: [node] }).errors).toMatchObject([
      { path: "components[0].props.end.format", code: "invalid_visual_field" },
    ]);
    expect(toPublicComponent(node).props!.end).toEqual({ var: "answer:goal" });
  });

  it("keeps a literal number free of variable format settings", () => {
    const props = { ...ring, end: { num: 0, format: "dec2" } };
    expect(validateVisualProps(props)).toMatchObject([{ path: "props.end.format", code: "unknown_visual_field" }]);
    expect(projectVisualProps(props).end).toEqual({ num: 0 });
  });

  it.each(validBounds)("accepts inclusive limits for $kind (case %#)", props => {
    expect(validateVisualProps(props)).toEqual([]);
    expect(projectVisualProps(props)).toMatchObject(props);
  });

  it.each(kinds)("keeps authored %s settings and drops unknown keys throughout", kind => {
    const clean = {
      ...(kind === "ring" ? ring : withSettings(kind)), title: token, fill: { ...fill, messages: [token] },
      start: { var: "answer:current_weight" }, end: { var: "calc:goal" }, min: { var: "ready:minimum" }, max: { var: "timer:finish" },
    };
    const paths: string[] = [];
    const marked = markUnknownFields(clean, "props", paths);
    expect(validateVisualProps(clean)).toEqual([]);
    expect(validateVisualProps(marked).map(issue => issue.path).sort()).toEqual(paths.sort());
    const projected = projectVisualProps(marked);
    expect(projected).toEqual(projectVisualProps(clean));
    expect(projected).toMatchObject(clean);
    expect(validateVisualProps(projected)).toEqual([]);
  });

  it("fills missing members without replacing authored zero, false or empty text", () => {
    const defaults = defaultVisualProps("line");
    const projected = projectVisualProps({
      kind: "line", title: "", end: { num: 0 }, fill: { messages: [""] }, line: { area: false, gradient: false },
    });
    expect(projected).toEqual({
      ...defaults, title: "", end: { num: 0 }, fill: { ...defaults.fill, messages: [""] },
      line: { ...defaults.line, area: false, gradient: false },
    });
  });

  it.each([
    ["eq", ""], ["eq", false], ["neq", "skip"], ["in", [0, "a"]], ["has_any", [false, true]], ["has_any", ["a", "b"]], ["gt", 0], ["lt", -1.5],
  ])("preserves a picked variable and comparison value for %s", (op, value) => {
    const props = withCondition({ op, value });
    expect(validateVisualProps(props)).toEqual([]);
    expect(projectVisualProps(props)).toMatchObject(props);
  });
});

describe("Visual registration and first paint", () => {
  it.each([
    ["line", 200], ["bars", 132], ["scale", 84], ["ring", 220], ["cycle", 300],
  ] as const)("escapes the accessible title and reserves the %s height", (kind, height) => {
    const props = kind === "ring" ? ring : withSettings(kind);
    const title = `Goal <"now"> & 'then'`;
    expect(visualDef.renderServer?.({ props: { ...props, title } })).toBe(
      `<div class="lg-dyn-visual lg-dyn-visual--${kind}" role="img" aria-label="Goal &lt;&quot;now&quot;&gt; &amp; &#39;then&#39;" style="min-height:${height}px"></div>`,
    );
    const img = miniDocument(visualDef.renderServer?.({ props }) ?? "").querySelector('[role="img"]');
    expect(img?.getAttribute("aria-label")?.toLowerCase()).toBe(kind);
  });

  it.each([1, 8])("reserves 44 pixels for each of %i bars", count => {
    const props = withSettings("bars", { items: Array(count).fill(item) });
    expect(visualDef.renderServer?.({ props })).toContain(`min-height:${44 * count}px`);
  });

  it.each([
    { start_label: "Now < Today", goal_label: "G".repeat(40), every_month: false },
    { every_month: true },
    {},
  ])("accepts and publishes saved line axis ticks %j", axis_ticks => {
    const props = { ...defaultVisualProps("line"), axis_ticks };
    const node = { type: "Visual", question_id: "forecast", props };
    expect(validateVisualProps(props)).toEqual([]);
    expect(validateSectionContent({ components: [node] }).errors).toEqual([]);
    expect(projectVisualProps(props)).toEqual(props);
    expect(toPublicComponent(node)).toMatchObject({ props });
  });

  it.each([
    { axis_ticks: { goal_label: "Goal", extra: true }, field: "axis_ticks.extra", code: "unknown_visual_field" },
    { axis_ticks: { start_label: "S".repeat(41) }, field: "axis_ticks.start_label", code: "invalid_visual_field" },
    { axis_ticks: { goal_label: "G".repeat(41) }, field: "axis_ticks.goal_label", code: "invalid_visual_field" },
    { axis_ticks: { start_label: 1 }, field: "axis_ticks.start_label", code: "invalid_visual_field" },
    { axis_ticks: { every_month: "false" }, field: "axis_ticks.every_month", code: "invalid_visual_field" },
    { axis_ticks: [], field: "axis_ticks", code: "invalid_visual_field" },
  ])("rejects malformed line axis ticks at props.$field", ({ axis_ticks, field, code }) => {
    const props = { ...defaultVisualProps("line"), axis_ticks };
    const node = { type: "Visual", question_id: "forecast", props };
    expect(validateVisualProps(props)).toMatchObject([{ path: `props.${field}`, code }]);
    expect(validateSectionContent({ components: [node] }).errors).toMatchObject([
      { path: `components[0].props.${field}`, code },
    ]);
    const projected = projectVisualProps(props);
    expect(projected).not.toHaveProperty(field);
    expect(toPublicComponent(node)).toMatchObject({ props: projected });
    expect(toPublicComponent(node).props).not.toHaveProperty(field);
  });

  it.each(["bars", "scale", "ring", "cycle"] as const)("rejects and omits axis ticks for %s", kind => {
    const props = { ...defaultVisualProps(kind), axis_ticks: { every_month: false } };
    const node = { type: "Visual", question_id: "forecast", props };
    expect(validateSectionContent({ components: [node] }).errors).toMatchObject([
      { path: "components[0].props.axis_ticks", code: "unknown_visual_field" },
    ]);
    expect(toPublicComponent(node).props).not.toHaveProperty("axis_ticks");
  });

  it("uses L1 for span metadata through the real section validator and public projection", () => {
    const props = { ...defaultVisualProps("line"), title: `Goal ${token}` };
    const dyn = { vars: { spans: { goal: { var: "answer:goal", format: "number" } } } };
    const node = { type: "Visual", question_id: "forecast", props: { ...props, dyn } };
    expect(validateSectionContent({ components: [node] }).errors).toEqual([]);
    expect(visualDef.project(node)).toEqual({ props: { ...props, dyn } });
    expect(toPublicComponent(node)).toEqual({ type: "Visual", dyn_id: "forecast", question_id: "forecast", props, dyn });
    expect(renderComponent(node, getFunnelDesign("default"))).toContain(
      `<div data-lg-dyn="Visual" data-lg-dyn-id="forecast">${visualDef.renderServer?.(node)}</div>`,
    );

    const badSpan = { ...node, props: { ...props, dyn: { vars: { spans: { goal: { var: "goal" } } } } } };
    expect(visualDef.validate(badSpan)).toEqual([]);
    expect(validateSectionContent({ components: [badSpan] }).errors).toMatchObject([
      { path: "components[0].props.dyn.vars.spans.goal.var", code: "invalid_span_var" },
    ]);
    const badPoints = { ...node, props: { ...node.props, line: { ...props.line, points: 1 } } };
    expect(validateSectionContent({ components: [badPoints] }).errors).toMatchObject([{ path: "components[0].props.line.points" }]);
  });

  it("keeps answer controls off a Visual and Go to next available beside a single choice", () => {
    ensureDynamicRegistered();
    const seed = miniDocument(renderStudioSeedData()).getElementById("lg-studio-meta")!;
    const studioMeta = JSON.parse(seed.textContent);
    const choice = { type: "ButtonAnswerGroup", question_id: "walk" };
    const visual = { type: "Visual", question_id: "forecast", props: defaultVisualProps("line") };
    const functions = ["typeMeta", "isContainerType", "walkTree", "sectionAutoAdvanceEligibility"].map(name => {
      const declaration = new RegExp(`^  function ${name}\\([^\\n]*\\) \\{(?:[^\\n]*\\}$|[\\s\\S]*?^  \\})`, "m");
      return SECTION_STUDIO_SCRIPT.match(declaration)![0];
    });
    const eligibility = runInNewContext(functions.join("\n") + "\nsectionAutoAdvanceEligibility()", {
      studioMeta, state: { content: { components: [choice, visual] } },
    });
    expect(eligibility).toMatchObject({ eligible: true, producers: [choice] });
    // Studio uses this same flag for both Required and the validation error message.
    expect(studioMeta.types.Visual.produces).toBeFalsy();
  });

  it("offers a Line tile in Add part and the original Visual tile in the classic library", async () => {
    const db = createDb("0084");
    try {
      const current = miniDocument(await page(db, "/admin/leadgen/sections/new"));
      const line = current.querySelector('[data-part-id="part-line-chart"]')!;
      expect(JSON.parse(line.getAttribute("data-part-seed")!)).toMatchObject({ type: "Visual", defaultProps: defaultVisualProps("line") });
      const doc = miniDocument(await page(db, "/admin/leadgen/sections/new?inspector=1"));
      const tiles = doc.querySelectorAll('[data-library-group="dynamic"] [data-add-component="Visual"]');
      expect(tiles).toHaveLength(1);
      const tile = tiles[0]!;
      expect(tile.getAttribute("aria-label")).toBe("Add Visual");
      expect(tile.getAttribute("data-name")).toBe("visual chart ring scale progress");
      expect(JSON.parse(tile.getAttribute("data-add-props")!)).toEqual(defaultVisualProps("line"));
      const icon = tile.querySelector("svg");
      expect(icon?.getAttribute("aria-hidden")).toBe("true");
      expect(icon?.getAttribute("viewBox")).toBe("0 0 24 24");
      expect(dynComponents().filter(def => def.lane === "l6")).toMatchObject([{
        type: "Visual", catalog: { category: "affordance", scope: "unit", produces: "", tokenSlots: ["visual"] },
        packs: ["l1", "l6-text", "l6-bars", "l6-charts", "l6-cycle", "l6"],
      }, {
        // G-J5: the Rating part is the lane's second, separately packed part.
        type: "Rating", packs: ["l1", "l6-rating"],
      }]);
    } finally {
      db.close();
    }
  });
});
