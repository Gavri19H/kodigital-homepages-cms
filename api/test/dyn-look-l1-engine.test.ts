// L1 (S2-3.1a): the one engine decision, look/engine.ts. Owner: "the sections are, in the CMS logic, a designless card,
// and the theme define the design language" — a look is design only, so it never picks the page engine.
// Table tests for decideEngine: an empty config, a dyn key, looks only (every key form of the shape, incl. a value
// object, on parts, child parts and as `looks` at several depths) and the same looks carrying dyn / display_mode /
// continue_timing inside, frame packs, the marker, the preview override (wins over everything) and the saved theme's
// dyn groups; readEngineMarker; stripLooks (same object when nothing to remove, never changes its input).
// `planted`: a decideEngine copy that does not strip looks must make the table report the looks-with-dyn cases.
import { describe, expect, it } from "vitest";
import type { LeadgenPublicConfig } from "../src/public/leadgen/config-dto";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { dynComponents, dynThemeGroups, usesDynamic } from "../src/public/leadgen/dynamic/registry";
import { decideEngine, readEngineMarker } from "../src/public/leadgen/look/index";
import { stripLooks, type Engine, type EngineInput } from "../src/public/leadgen/look/engine";
import { LOOK_SHAPE, type LookSpec, type LookValue, type LookValues } from "../src/public/leadgen/look/shape";

ensureDynamicRegistered();

type Obj = Record<string, unknown>;
const ROLE = "answer_card";
const PLAIN = "DropdownQuestion";
const GRID = "QuestionGrid";
const CHILD = "FreeTextQuestion";

// ---- every key form of the shape: values (+ the desktop twin), state × value, motion phase × value ----

function sample(spec: LookSpec): LookValue {
  if (spec === "colour") return "#112233";
  if (spec === "font") return "Inter";
  if (spec === "bool") return true;
  if (spec === "curve") return [0.25, 0.1, 0.25, 1];
  if (spec === "space_step" || spec === "radius_step") return "md"; // v2 theme step forms
  if (spec.object) return Object.fromEntries(Object.entries(spec.object).map(([k, v]) => [k, sample(v)]));
  if (spec.oneOf) return sample(spec.oneOf.at(-1)!); // the last form: the value object of state.<name>.shadow
  if (spec.enum) return spec.enum[0]!;
  const range = spec.px ?? spec.int ?? spec.num ?? spec.pct;
  return range ? range[0] : 1;
}

function everyKey(): LookValues {
  const s = LOOK_SHAPE;
  const out: LookValues = {};
  for (const [key, spec] of Object.entries(s.values)) {
    const k = key.replace("<role>", "headline");
    out[k] = sample(spec);
    out[k + s.desktop.suffix] = sample(spec);
  }
  for (const name of s.states.names) {
    for (const [value, spec] of Object.entries(s.states.values)) out[`state.${name}.${value}`] = sample(spec);
  }
  for (const phase of s.motion.phases) {
    for (const [value, spec] of Object.entries(s.motion.values)) out[`motion.${phase}.${value}`] = sample(spec);
  }
  return out;
}
const KEYS = everyKey();
const LOOK = { [ROLE]: KEYS, headline: KEYS };
const THEME_LOOKS = { ...LOOK, custom_styling: ".x{color:red}" };

// ---- configs ----

function config(extra: { part?: Obj; child?: Obj; section?: Obj; top?: Obj; tokens?: Obj } = {}): LeadgenPublicConfig {
  return {
    quote_id: "q", funnel_id: "f", funnel_variant_id: "v", funnel_name: "n", content_version: 1, funnel_design_id: "d",
    design_tokens: { page: { fontFamily: "Inter" }, ...extra.tokens },
    sections: [
      {
        section_id: "s1", headline: "h",
        components: [
          { type: PLAIN, question_id: "a", props: { field_appearance: { look: "underline" } }, ...extra.part },
          { type: GRID, question_id: "g", props: {}, children: [{ type: CHILD, question_id: "c", props: {}, ...extra.child }] },
        ],
        ...extra.section,
      },
    ],
    ...extra.top,
  } as unknown as LeadgenPublicConfig;
}

const ALL_LOOKS = { part: { look: LOOK }, child: { look: LOOK }, top: { looks: THEME_LOOKS }, tokens: { looks: THEME_LOOKS },
  section: { looks: THEME_LOOKS } };
const withShadowDyn = (key: string) => ({ [ROLE]: { ...KEYS, "state.picked.shadow": { ...(KEYS["state.picked.shadow"] as Obj), [key]: {} } } });
const themeGroup = () => dynThemeGroups().find(group => !group.editorOnly)?.key;

interface Case { name: string; input: () => EngineInput; want: Engine; looks?: boolean; flipsWithoutStrip?: boolean }
const CASES: Case[] = [
  { name: "empty config", input: () => ({ config: { sections: [] } as unknown as LeadgenPublicConfig }), want: "classic" },
  { name: "plain parts", input: () => ({ config: config() }), want: "classic" },
  { name: "a dyn key on a part", input: () => ({ config: config({ part: { dyn: {} } }) }), want: "dyn" },
  { name: "a dyn key on the config", input: () => ({ config: config({ top: { dyn: { prior_answers: true } } }) }), want: "dyn" },
  { name: "display_mode on a section", input: () => ({ config: config({ section: { display_mode: "one" } }) }), want: "dyn" },
  { name: "continue_timing on a child part", input: () => ({ config: config({ child: { continue_timing: {} } }) }), want: "dyn" },
  { name: "looks only: every key form on parts, child parts, section, config and design tokens",
    input: () => ({ config: config(ALL_LOOKS) }), want: "classic", looks: true },
  ...["dyn", "display_mode", "continue_timing"].flatMap((key): Case[] => [
    { name: `a part look with ${key} as a role key`, input: () => ({ config: config({ part: { look: { [ROLE]: { ...KEYS, [key]: {} } } } }) }),
      want: "classic", looks: true, flipsWithoutStrip: true },
    { name: `a child part look with ${key} inside a value object`, input: () => ({ config: config({ child: { look: withShadowDyn(key) } }) }),
      want: "classic", looks: true, flipsWithoutStrip: true },
    { name: `config looks with ${key} inside a role`, input: () => ({ config: config({ top: { looks: { ...THEME_LOOKS, [key]: { [key]: 1 } } } }) }),
      want: "classic", looks: true, flipsWithoutStrip: true },
    { name: `design token looks with ${key} inside a value object`, input: () => ({ config: config({ tokens: { looks: withShadowDyn(key) } }) }),
      want: "classic", looks: true, flipsWithoutStrip: true },
  ]),
  { name: "looks with dyn inside, plus a real dyn key on a part",
    input: () => ({ config: config({ ...ALL_LOOKS, part: { look: withShadowDyn("dyn"), dyn: {} } }) }), want: "dyn", looks: true },
  { name: "frame packs 0", input: () => ({ config: config(), framePacks: 0 }), want: "classic" },
  { name: "frame packs 1", input: () => ({ config: config(), framePacks: 1 }), want: "dyn" },
  { name: "frame packs 1 over looks", input: () => ({ config: config(ALL_LOOKS), framePacks: 1 }), want: "dyn", looks: true },
  { name: "marker", input: () => ({ config: config(), marker: true }), want: "dyn" },
  { name: "marker false", input: () => ({ config: config(), marker: false }), want: "classic" },
  { name: "saved theme dyn: no group", input: () => ({ config: config(), themeDyn: {} }), want: "classic" },
  { name: "saved theme dyn: null", input: () => ({ config: config(), themeDyn: null }), want: "classic" },
  { name: "saved theme dyn: a registered group", input: () => ({ config: config(), themeDyn: { [themeGroup()!]: {} } }), want: "dyn" },
  { name: "preview override classic wins over a dyn key, the marker, frame packs and the theme",
    input: () => ({ config: config({ part: { dyn: {} } }), marker: true, framePacks: 2, themeDyn: { [themeGroup()!]: {} },
      previewOverride: "classic" }), want: "classic" },
  { name: "preview override dyn wins over an empty config", input: () => ({ config: config(), previewOverride: "dyn", marker: false }),
    want: "dyn" },
  { name: "preview override dyn wins over looks", input: () => ({ config: config(ALL_LOOKS), previewOverride: "dyn" }), want: "dyn",
    looks: true },
];

/** The table's misses for a decision function: "<case>: got <answer>, want <answer>". */
function misses(decide: (i: EngineInput) => Engine): string[] {
  return CASES.flatMap(c => {
    const got = decide(c.input());
    return got === c.want ? [] : [`${c.name}: got ${got}, want ${c.want}`];
  });
}

const hasLookKeys = (value: unknown, part = false): boolean => {
  if (Array.isArray(value)) return value.some(item => hasLookKeys(item, part));
  if (value === null || typeof value !== "object") return false;
  return Object.entries(value).some(([key, item]) =>
    key === "looks" || (part && key === "look") || hasLookKeys(item, key === "components" || key === "children"));
};

describe("decideEngine", () => {
  it("the table's preconditions hold (a registered theme group, plain part types, a value object in the looks)", () => {
    expect(themeGroup()).toBeTypeOf("string");
    expect(dynComponents().some(def => [PLAIN, GRID, CHILD].includes(def.type))).toBe(false);
    expect(Object.values(KEYS).some(v => v !== null && typeof v === "object" && !Array.isArray(v))).toBe(true);
    expect(Object.keys(KEYS).some(k => k.endsWith(LOOK_SHAPE.desktop.suffix))).toBe(true);
    expect(Object.keys(KEYS).length).toBeGreaterThan(106);
  });

  it("answers every case of the table", () => {
    expect(misses(decideEngine)).toEqual([]);
  });

  it("without looks it gives today's answer (usesDynamic || frame packs), unless the marker or an override says so", () => {
    for (const c of CASES.filter(c => !c.looks)) {
      const i = c.input();
      if (i.previewOverride !== undefined || i.marker) continue;
      const today = usesDynamic(i.config, i.themeDyn) || (i.framePacks ?? 0) > 0 ? "dyn" : "classic";
      expect(decideEngine(i), c.name).toBe(today);
    }
  });
});

describe("readEngineMarker", () => {
  const table: [unknown, boolean][] = [
    ['{"engine":"dyn"}', true], ['{"theme_id":"t","engine":"dyn"}', true], [{ engine: "dyn" }, true],
    ['{"engine":"classic"}', false], ['{"engine":"DYN"}', false], ['{"engine":true}', false], [{ engine: ["dyn"] }, false],
    ['{"dyn":{"engine":"dyn"}}', false], ['{"looks":{"engine":"dyn"}}', false], ['["engine","dyn"]', false], ['"dyn"', false],
    ["{not json", false], ["", false], [null, false], [undefined, false], [1, false], [{}, false], ['{"theme_id":"t"}', false],
  ];
  it.each(table)("%j → %s", (input, want) => {
    expect(readEngineMarker(input)).toBe(want);
  });
});

describe("stripLooks", () => {
  it("returns the same object when there is nothing to remove (incl. look keys that are not on a part)", () => {
    for (const c of CASES.filter(c => !c.looks)) {
      const { config: before } = c.input();
      expect(stripLooks(before), c.name).toBe(before);
    }
    const sectionLook = config({ section: { look: { [ROLE]: KEYS } } });
    expect(stripLooks(sectionLook)).toBe(sectionLook);
  });

  it("removes every part look and every looks key, keeps everything else in order, and never changes its input", () => {
    for (const c of CASES.filter(c => c.looks)) {
      const before = c.input().config;
      const copy = structuredClone(before);
      const after = stripLooks(before);
      expect(after, c.name).not.toBe(before);
      expect(before, c.name).toEqual(copy);
      expect(hasLookKeys(after), c.name).toBe(false);
      const expected = JSON.parse(JSON.stringify(before, function (this: Obj, key, value) {
        const part = Array.isArray(this) ? false : "question_id" in this && "type" in this;
        return key === "looks" || (part && key === "look") ? undefined : value;
      }));
      expect(JSON.stringify(after), c.name).toBe(JSON.stringify(expected));
    }
  });
});

describe("planted", () => {
  // A decision that reads the config as it is: looks reach usesDynamic.
  const noStrip = (i: EngineInput): Engine => i.previewOverride ??
    (i.marker === true || usesDynamic(i.config, i.themeDyn) || (i.framePacks ?? 0) > 0 ? "dyn" : "classic");

  it("a decideEngine copy that does not strip looks flips every looks-with-dyn case", () => {
    const flipped = CASES.filter(c => c.flipsWithoutStrip).map(c => `${c.name}: got dyn, want classic`);
    expect(flipped.length).toBe(12);
    expect(misses(noStrip)).toEqual(flipped);
  });
});
