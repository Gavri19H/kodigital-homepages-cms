// X46 (owner-approved fonts): a family's on-demand weights (Poppins 300/800/900, fonts.generated
// LEADGEN_FONT_ON_DEMAND_FACE_CSS) reach a visitor page, @font-face rule and preload, only when the page draws that
// weight (serve.ts withOnDemandFonts), stored weights only: never code-default CSS such as the card form's AMEX wordmark
// at 800 (S0). The fixture's funnel 41 page (check 7's funnel, theme headline weight 800, with its Checkout card form
// screens). Every other page keeping its bytes is the I1 identity check's to prove; this file proves the switch.
import { afterAll, describe, expect, it } from "vitest";
import { LEADGEN_FONT_ON_DEMAND_FACE_CSS } from "../src/public/leadgen/designs/fonts.generated";
import { setup, teardown } from "./helpers/dyn-look-check7-pages";

afterAll(() => teardown());

type Obj = Record<string, unknown>;
const ROBOTS = '<meta name="robots" content="noindex">';
const path = (weight: number) => /src:url\("([^"]+)"\)/.exec(LEADGEN_FONT_ON_DEMAND_FACE_CSS.Poppins![weight]!)![1]!;
/** What the page's head carries of the on-demand faces: the rules and preloads, by weight. */
function onDemand(html: string): { rules: number[]; preloads: number[] } {
  const head = html.slice(0, html.indexOf(ROBOTS));
  const has = (s: string) => [300, 800, 900].filter(w => s.includes(`font-weight:${w};font-display:swap;src:url("${path(w)}")`));
  return { rules: has(head), preloads: [300, 800, 900].filter(w => head.includes(`crossorigin href="${path(w)}">`)) };
}
const ON_DEMAND: readonly unknown[] = [300, 800, 900, "300", "800", "900", "light", "extra_bold", "black"];
/** The funnel with every stored 300/800/900 weight taken out of its parts (text_look.weight, number_weight, ...). */
const withoutPartWeights = <T>(input: T): T =>
  JSON.parse(JSON.stringify(input), (key, value) => /weight$/.test(key) && ON_DEMAND.includes(value) ? undefined : value) as T;
const typographyWithout = (record: Obj, typography: Obj = {}) => {
  const out = { ...(record.typography as Obj), ...typography };
  if (!("headline_weight" in typography)) delete out.headline_weight;
  return { ...record, typography: out };
};

describe("X46 on-demand font weights", () => {
  it("funnel 41 as the fixture stores it (theme headline 800, no part weights): Poppins 800 only, rule and preload once", async () => {
    const h = await setup();
    expect((h.record.typography as Obj).headline_weight).toBe(800);
    const html = h.today.page(h.input, h.record);
    expect(onDemand(html)).toEqual({ rules: [800], preloads: [800] });
    // The face path twice in the whole page (its rule and its preload), never more.
    expect(html.split(path(800)).length - 1).toBe(2);
  }, 120_000);

  it("a text part's text_look.weight by name brings its face: black 900, light 300 (production's funnel 41 parts)", async () => {
    const h = await setup();
    const withPartWeight = (weight: string) => {
      const input = structuredClone(h.input);
      const part = input.sections[0]!.section;
      const content = JSON.parse(String(part.content_json)) as { components: { type: string; props?: Obj }[] };
      const text = content.components.find(c => c.type === "TextBlock")!;
      text.props = { ...text.props, dyn: { ...(text.props?.dyn as Obj), text_look: { weight } } };
      part.content_json = JSON.stringify(content);
      return input;
    };
    expect(onDemand(h.today.page(withPartWeight("black"), h.record))).toEqual({ rules: [800, 900], preloads: [800, 900] });
    expect(onDemand(h.today.page(withPartWeight("light"), h.record))).toEqual({ rules: [300, 800], preloads: [300, 800] });
    expect(onDemand(h.today.page(withPartWeight("bold"), h.record))).toEqual({ rules: [800], preloads: [800] });
  }, 120_000);

  it("the same Poppins page, card form included, storing none of 300/800/900 carries none; the theme's 800 brings 800", async () => {
    const h = await setup();
    const input = withoutPartWeights(h.input);
    const html = h.today.page(input, typographyWithout(h.record));
    // The card form is on this page: its Checkout parts and the l10 pack (whose card form draws AMEX at 800 in code).
    expect(html).toContain("<div data-l9-preview hidden>");

    expect(html).toMatch(/src="\/lg\/runtime\/dyn\/l10\.[0-9a-f]{8}\.js"/);
    expect(onDemand(html)).toEqual({ rules: [], preloads: [] });
    for (const w of [300, 800, 900]) expect(html).not.toContain(path(w));
    expect(onDemand(h.today.page(input, h.record))).toEqual({ rules: [800], preloads: [800] });
  }, 120_000);

  it("a look's text.weight 900 (theme headline 700, no part weights) brings Poppins 900 only", async () => {
    const h = await setup();
    const input = withoutPartWeights(h.input);
    const record = typographyWithout(h.record, { headline_weight: 700 });
    expect(onDemand(h.today.page(input, record))).toEqual({ rules: [], preloads: [] });
    const looked = { ...record, looks: { ...((record as Obj).looks as Obj), headline: { "text.weight": 900 } } };
    expect(onDemand(h.today.page(input, looked))).toEqual({ rules: [900], preloads: [900] });
  }, 120_000);
});
