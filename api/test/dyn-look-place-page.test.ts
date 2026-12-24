// S2-3.5a (draw-api v1 §8 "Places"): the theme look sheet on the visitor page. Owner: "the sections are, in the CMS
// logic, a designless card, and the theme define the design language". The newer engine's page sheet (dynamicPageCss,
// serve.ts — also the Studio preview's and Play's #lg-dyn-theme sheet) gains, at its very END, the saved theme's looks
// overlaid per key by the funnel's own theme_json.looks (owner ruling D9: the funnel's own edit wins) and every part's
// look sheet, under the one shared scope root. Nothing stored → the sheet is byte-identical.
// Pure part: dynamicPageCss with and without looks. Real part: one newer-engine funnel with a saved theme of the
// committed production-config fixture (picked at run time) drawn end to end by renderers().today.page.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { snapshotToSql } from "../scripts/dyn-guard/seed-sql";
import type { LeadgenPublicConfig } from "../src/public/leadgen/config-dto";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import { resolveTokens, type ThemeRecord } from "../src/public/leadgen/designs/theme";
import { LOOK_SCOPE, partLookSheet, themeLookSheet, type Looks } from "../src/public/leadgen/look/index";
import type { ResolvedActivatedFunnel as Funnel } from "../src/public/leadgen/resolver";
import { dynamicPageCss } from "../src/public/leadgen/serve";
import { renderers, type Renderer } from "./helpers/dyn-look-base";
import { PROD_CONFIG_DIR } from "./helpers/prod-config-fixture";
import { createDb, env } from "./helpers/x06-a2-sqlite";
import themes from "./fixtures/prod-config-fixture/kv/lg-funnel-themes.json";
import { NO_BASE, baseOrNull } from "./helpers/dyn-look-ci";

// The real cases draw through the BASE build; CI has no BASE commit, so they skip there (gate lanes run them).
const BASE = baseOrNull();

const SCOPE = ":is(#lg-funnel-root,.lg-preview)";
const HEADLINE_RULE = `${SCOPE} h1.lg-headline{`;
const design = getFunnelDesign(null);
const roles = resolveTokens(design).roles;
const bp = design.breakpoints;

const SAVED: Looks = { headline: { "text.colour": "#13579B", "text.size": 19, "text.size@desktop": 23 } };
const FUNNEL: Looks = { headline: { "text.colour": "#2A6B4C" } };
const PART_LOOK: Looks = { headline: { "text.colour": "#7B3F61" } };

/** One screen: a headline and a text block; `look` on the headline node when given. */
function config(look?: Looks): LeadgenPublicConfig {
  return { sections: [{ section_public_id: "lgs_place_page_screen", components: [
    { type: "QuestionHeadline", question_id: "h", props: { text: "Your quote" }, ...(look && { look }) },
    { type: "TextBlock", question_id: "t", props: { text: "Body" } },
  ] }] } as unknown as LeadgenPublicConfig;
}
const components = (c: LeadgenPublicConfig) => c.sections.flatMap(section => section.components);

/** The look sheets were written LAST: `css` is exactly the sheet without looks followed by `sheet` (non-empty). */
function appendedLast(css: string, without: string, sheet: string): boolean {
  return sheet !== "" && css.endsWith(sheet) && css.slice(0, css.length - sheet.length) === without;
}

describe("dynamicPageCss and the look sheets (pure)", () => {
  it("the shared scope root is the one of draw-api §8", () => {
    expect(LOOK_SCOPE).toBe(SCOPE);
  });

  it("no looks stored → byte-identical to the call without the parameter", () => {
    for (const d of [undefined, design]) {
      const base = dynamicPageCss(config(), null, roles, [], "", undefined, d);
      expect(base.length).toBeGreaterThan(0);
      const empty: (Parameters<typeof dynamicPageCss>[7])[] =
        [undefined, {}, { saved: undefined, funnel: undefined }, { saved: {}, funnel: {} }, { saved: { headline: {} } }];
      for (const looks of empty) {
        expect(dynamicPageCss(config(), null, roles, [], "", undefined, d, looks)).toBe(base);
      }
      expect(base).not.toContain(HEADLINE_RULE);
    }
    expect(dynamicPageCss(config(), null, roles)).toBe(dynamicPageCss(config(), null, roles, [], "", undefined, undefined, undefined));
  });

  it("with looks it ends with themeLookSheet + partLookSheet (funnel's own value wins per key)", () => {
    const looks = { saved: SAVED, funnel: FUNNEL };
    const theme = themeLookSheet(SCOPE, looks, bp);
    const parts = partLookSheet(SCOPE, components(config(PART_LOOK)), bp);
    expect(theme).toContain(HEADLINE_RULE);
    expect(theme).toContain("color:#2A6B4C!important");
    expect(theme).not.toContain("#13579B");
    expect(theme).toContain("@container lg-page (min-width: 640px)");
    expect(parts).toContain('[data-lg-look="');
    const without = dynamicPageCss(config(), null, roles, [], "", undefined, design);
    // Theme sheet only (no part look): exactly appended.
    expect(appendedLast(dynamicPageCss(config(), null, roles, [], "", undefined, design, looks), without, theme)).toBe(true);
    // Theme + part sheet, the part's after the theme's; the part sheet is written even with no theme looks.
    expect(appendedLast(dynamicPageCss(config(PART_LOOK), null, roles, [], "", undefined, design, looks), without, theme + parts)).toBe(true);
    expect(appendedLast(dynamicPageCss(config(PART_LOOK), null, roles, [], "", undefined, design), without, parts)).toBe(true);
    // No design → the default design's breakpoints.
    expect(dynamicPageCss(config(), null, roles, [], "", undefined, undefined, looks).endsWith(themeLookSheet(SCOPE, looks, bp))).toBe(true);
  });
});

// ---------------------------------------------------------------------------------------------------------------------
// Real part
// ---------------------------------------------------------------------------------------------------------------------

type Row = Record<string, unknown>;
const db = createDb();
let today: Renderer;
let picked: { input: Funnel; record: ThemeRecord } | undefined;

/** The #lg-dyn-theme sheet of a drawn page (its `<` escape undone; look sheets hold none). */
const dynSheet = (html: string) => /<style id="lg-dyn-theme">([\s\S]*?)<\/style>/.exec(html)?.[1] ?? "";
/** The declarations of the theme-scope headline rule, sorted. */
function headlineDecls(html: string): string[] {
  const css = dynSheet(html);
  const at = css.indexOf(HEADLINE_RULE);
  if (at < 0) return [];
  return css.slice(at + HEADLINE_RULE.length, css.indexOf("}", at)).split(";").sort();
}

beforeAll(async () => {
  if (!BASE) return;
  (db.exec as (sql: string) => void)(snapshotToSql(PROD_CONFIG_DIR));
  ({ today } = await renderers());
  const saved = themes as unknown as Record<string, ThemeRecord>;
  for (const funnel of db.prepare("SELECT * FROM leadgen_funnels ORDER BY id").all() as Row[]) {
    const themeId = (JSON.parse(String(funnel.theme_json ?? "null")) as { theme_id?: unknown } | null)?.theme_id;
    if (typeof themeId !== "string" || !Object.hasOwn(saved, themeId)) continue;
    const variant = db.prepare("SELECT * FROM leadgen_funnel_variants WHERE funnel_id=? ORDER BY status='active' DESC, id").get(funnel.id);
    if (!variant) continue;
    const site = db.prepare("SELECT * FROM leadgen_site_quotes WHERE quote_id=? ORDER BY enabled DESC").get(funnel.quote_id)
      ?? { site_id: "offline", settings_overrides_json: null, quote_id: funnel.quote_id };
    const input = await today.resolve(env(db).DB, site, funnel, variant);
    const html = today.page(input, saved[themeId]);
    if (html.includes("/lg/runtime/dyn/") && html.includes('<h1 class="lg-headline"')) { picked = { input, record: saved[themeId]! }; break; }
  }
}, 300_000);
afterAll(() => db.close());

describe.skipIf(!BASE)(`real: a newer-engine funnel page draws the theme look sheet${BASE ? "" : " — " + NO_BASE}`, () => {
  it("the fixture has a newer-engine funnel with a saved theme and a headline", () => {
    expect(picked).toBeDefined();
    expect(picked!.record.looks).toBeUndefined();
    expect(JSON.parse(picked!.input.funnel.theme_json!).looks).toBeUndefined();
    expect(headlineDecls(today.page(picked!.input, picked!.record))).toEqual([]);
  });

  it("a saved-theme headline look is drawn at the end of the page sheet", () => {
    const { input, record } = picked!;
    const html = today.page(input, { ...record, looks: { headline: { "text.colour": "#13579B", "text.size": 19 } } });
    expect(html).toContain(HEADLINE_RULE);
    expect(headlineDecls(html)).toEqual(["color:#13579B!important", "font-size:19px!important"]);
    // After it stand only the rules of single parts, for the colour stored on that very part: a part's own value counts
    // over the theme's look (S0 row 3324). Nothing for the whole page may follow, or it would beat the theme's look.
    const sheet = dynSheet(html), theme = themeLookSheet(SCOPE, { saved: { headline: { "text.colour": "#13579B", "text.size": 19 } } }, bp);
    expect(sheet.includes(theme)).toBe(true);
    const after = [...sheet.slice(sheet.lastIndexOf(theme) + theme.length).matchAll(/([^{}]+)\{([^{}]*)\}/g)];
    const own = [...html.matchAll(/<h[12][^>]*data-lg-look="([0-9a-f]{12})"/g)].map(m => m[1]!);
    expect(after.filter(([, selector, value]) => !/^color:[^;]+!important$/.test(value!)
      || !selector!.split(/,(?![^(]*\))/).every(one => own.some(id => one.includes(`[data-lg-look="${id}"]`))))).toEqual([]);
  });

  it("the funnel's own value for the same key wins (D9); the saved theme's other keys stay", () => {
    const { input, record } = picked!;
    const own = structuredClone(input);
    own.funnel.theme_json = JSON.stringify({ ...JSON.parse(input.funnel.theme_json!), looks: FUNNEL });
    const html = today.page(own, { ...record, looks: { headline: { "text.colour": "#13579B", "text.size": 19 } } });
    expect(headlineDecls(html)).toEqual(["color:#2A6B4C!important", "font-size:19px!important"]);
    expect(dynSheet(html)).not.toContain("#13579B");
  });
});

// ---------------------------------------------------------------------------------------------------------------------
// Planted (green = the check catches the violation)
// ---------------------------------------------------------------------------------------------------------------------

describe("planted", () => {
  it("a dynamicPageCss copy that prepends the look sheets instead of appending them is caught", () => {
    const looks = { saved: SAVED, funnel: FUNNEL };
    const sheet = themeLookSheet(SCOPE, looks, bp) + partLookSheet(SCOPE, components(config(PART_LOOK)), bp);
    const without = dynamicPageCss(config(), null, roles, [], "", undefined, design);
    const prepending = (...args: Parameters<typeof dynamicPageCss>) => {
      const [c, t, r, packs, frame, dyn, d, l] = args;
      const bare = dynamicPageCss(c, t, r, packs, frame, dyn, d);
      const parts = partLookSheet(SCOPE, components(c), (d ?? design).breakpoints);
      return themeLookSheet(SCOPE, l, (d ?? design).breakpoints) + parts + bare.slice(0, bare.length - parts.length);
    };
    const planted = prepending(config(PART_LOOK), null, roles, [], "", undefined, design, looks);
    expect(planted).toContain(sheet);
    expect(appendedLast(planted, without, sheet)).toBe(false);
    expect(appendedLast(dynamicPageCss(config(PART_LOOK), null, roles, [], "", undefined, design, looks), without, sheet)).toBe(true);
  });
});
