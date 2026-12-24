import { beforeAll, describe, expect, it } from "vitest";
import type { LeadgenComponentNode } from "../src/public/leadgen/components/content-schema";
import { projectSectionComponents } from "../src/public/leadgen/config-dto";
import {
  LOOK_SCOPE, LOOK_SHAPE, lookAttrs, lookCss, mergeThemeLooks, parseLookKey, partLookSheet, roleSelectors, themeLookSheet,
  type Looks, type LookValue, type LookValues,
} from "../src/public/leadgen/look/index";

// Load I4's declaration reader after collection, as in dyn-look-l1-css.
let i4: typeof import("./dyn-look-i4-four-places.test");
beforeAll(async () => { i4 = await import("./dyn-look-i4-four-places.test"); }, 120_000);

const BP = { desktopMin: "760px", mobileMax: "490px" };
const selectors = roleSelectors("headline");
const read = (css: string) => i4.lookDeclarations(`<style>${css}</style>`, "headline", selectors);

function sheets(saved: Looks, funnel: Looks, part: Looks) {
  const looks = { saved, funnel, breakpoints: BP };
  const nodes: LeadgenComponentNode[] = [{ type: "Stack", question_id: "group", children: [
    { type: "QuestionHeadline", question_id: "title", props: { text: "Heading" }, look: part },
  ] }];
  const sections = [{ components: projectSectionComponents(nodes) }];
  const visitor = (screens: typeof sections) => themeLookSheet(LOOK_SCOPE, looks, BP) +
    partLookSheet(LOOK_SCOPE, screens.flatMap(s => s.components), BP);
  return {
    page: visitor(sections),
    canvas: themeLookSheet(LOOK_SCOPE, { saved: mergeThemeLooks(saved, funnel) }, BP) + partLookSheet(LOOK_SCOPE, nodes, BP),
    // A framed preview adds draft parts to the visitor sheet. Play draws both levels from the draft inputs.
    preview: visitor([]) + partLookSheet(LOOK_SCOPE, nodes, looks.breakpoints),
    play: themeLookSheet(LOOK_SCOPE, looks, looks.breakpoints) + partLookSheet(LOOK_SCOPE, nodes, looks.breakpoints),
  };
}

const additions = [
  ["in", "start", "after_prev", "scroll", ""],
  ["in", "stagger_ms", 125, 0, "ms"],
  ["loop", "duration_ms", 810, 0, "ms"],
  ["loop", "effect", "shine", "none", ""],
  ["count", "duration_ms", 10000, 0, "ms"],
  ["count", "from", -12.5, 0, ""],
  ["count", "in_turn", true, false, ""],
] as const;

describe("motion custom properties", () => {
  for (const [phase, field, value, override, unit] of additions) {
    const key = `motion.${phase}.${field}`;
    it(`draws ${key} once per scope in page, canvas, preview and Play`, () => {
      const saved = { headline: { [key]: override, [key + "@desktop"]: override } };
      const funnel = { headline: { [key]: value } };
      const part = { headline: { [key]: override, [key + "@phone"]: value } };
      const places = sheets(saved, funnel, part);
      const property = `--lg-look-play-${phase}-${field}`;
      const registration = `@property ${property}{syntax:"*";inherits:false}`;
      const base = `${property}:${value}${unit}!important`;
      const other = `${property}:${override}${unit}!important`;
      const maps = Object.fromEntries(Object.entries(places).map(([place, css]) => {
        // The normalized cascade alone would hide duplicate writers.
        const motion = css.match(/@property [^{]+\{[^}]*\}|--lg-look-play-[^;}]+/g) ?? [];
        expect(motion.filter(rule => !rule.startsWith("@property ")), place).toEqual([base, other, other, base]);
        // The theme and part sheets each register the name before their two declarations.
        expect(motion, place).toEqual([registration, base, other, registration, other, base]);
        return [place, read(css)];
      }));
      expect(i4.declarationDifferences(maps)).toEqual([]);
      const tag = `[data-lg-look="${lookAttrs({ look: part })["data-lg-look"]}"]`;
      for (const sel of selectors) {
        expect(maps.page!.get(`headline: ${sel}`)).toBe(base);
        expect(maps.page!.get(`headline: @container lg-page (min-width: 760px) ${sel}`)).toBe(other);
        for (const target of [sel + tag, `${tag} ${sel}`]) {
          expect(maps.page!.get(`headline: ${target}`)).toBe(other);
          expect(maps.page!.get(`headline: @container lg-page (max-width: 490px) ${target}`)).toBe(base);
        }
      }
      const dropped = places.preview.replace(base, "");
      expect(i4.declarationDifferences({ ...maps, preview: read(dropped) }))
        .toEqual(selectors.map(() => expect.stringContaining("preview draws nothing")));
    });
  }

  it("draws exactly the 28 legal phase/value pairs, leaving invalid and unset keys silent", () => {
    const samples: Record<string, [LookValue, string]> = {
      type: ["fade_up", "fade_up"], distance: [-21, "-21px"], delay_ms: [30000, "30000ms"],
      curve: [[0.2, 0, 0.3, 1], "cubic-bezier(0.2,0,0.3,1)"],
      repeat: ["once", "once"], direction: ["up_left", "up_left"], scale_from: [0.8, "0.8"], bounce: [0.04, "0.04"], carry_on: [true, "true"],
    };
    for (const [, field, value, , unit] of additions) samples[field] = [value, `${value}${unit}`];
    const draw = (values: LookValues) => lookCss(LOOK_SCOPE, { headline: values }, BP);
    const targets = selectors.map(sel => `${LOOK_SCOPE} ${sel}`);
    const target = targets.join(",");
    const loops = targets.flatMap(sel => [`${sel}[data-lg-loop]:not([data-lg-loop=shine],[data-lg-stick-motion],[data-lg-stick-arriving])`, `${sel}[data-lg-loop=shine]::after`]);
    const repeatRule = `${loops.join(",")}{animation-iteration-count:1!important}`;
    const { phases, values } = LOOK_SHAPE.motion;
    const legal: LookValues = {};
    const declarations: string[] = [];
    for (const phase of phases) {
      for (const [field, spec] of Object.entries(values)) {
        const key = `motion.${phase}.${field}`;
        const [value, css] = key === "motion.out.start" ? ["after", "after"] as const : samples[field]!;
        if (typeof spec === "object" && spec.only_on_phase && !spec.only_on_phase.includes(phase)) {
          expect(parseLookKey(key), key).toBeNull();
          expect(draw({ [key]: value }), key).toBe("");
          continue;
        }
        expect(parseLookKey(key)?.phase, key).toBe(phase);
        const decl = `--lg-look-play-${phase}-${field}:${css}!important`;
        expect(draw({ [key]: value }), key).toBe(`${target}{${decl}}` + (key === "motion.loop.repeat" ? repeatRule : ""));
        legal[key] = value;
        declarations.push(decl);
      }
    }
    expect(declarations).toHaveLength(28);
    expect(draw(legal)).toBe(`${target}{${declarations.join(";")}}` + repeatRule);
    expect(draw({})).toBe("");
    expect(draw({ after_answer: 300, "motion.out.after_answer": 300 })).toBe("");
  });
});
