// S9 F11 custom styling box (D3: "theme only, hidden by default, styles only (no scripts,
// no outside files), applied inside the funnel page only, newer engine only").
// The sanitizer is an allowlist: anything it does not understand is refused.
import { existsSync } from "node:fs";
import { chromium } from "playwright";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { sanitizeCustomCss } from "../src/public/leadgen/dynamic/looks-css/sanitize";
import { customStylingExtra } from "../src/public/leadgen/dynamic/looks-css";
import { decideEngine, lookSaveRequests, planLookSave, readEngineMarker, validateLook } from "../src/public/leadgen/look";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { __resetDynamicRegistryForTests } from "../src/public/leadgen/dynamic/registry";
import type { LeadgenPublicConfig, PublicSectionComponent } from "../src/public/leadgen/config-dto";
import type { FunnelId, FunnelVariantId, QuoteId } from "../src/leadgen/funnel";
import admin from "../src/admin/router";
import { logoHintCss } from "../src/admin/leadgen/sections-handlers";
import { studioCanvasFrameSrcdoc } from "../src/admin/leadgen/ui-section-studio";
import type { Looks } from "../src/public/leadgen/look/shape";
import { shellTags } from "../scripts/dyn-guard/normalise";
import { maskCode } from "../scripts/dyn-look/corpus-hashes";
import { drawAtBase, drawFourPlaces, lookFixture } from "./helpers/dyn-look-places";
import { drawPlace, setup, teardown, type Check7Harness, type Place } from "./helpers/dyn-look-check7-pages";
import { renderers } from "./helpers/dyn-look-base";
import { adminRenderers } from "./helpers/dyn-look-preview";
import { ctxCapture, settle } from "./helpers/leadgen-analytics-harness";
import { withoutFirstMoment } from "./helpers/recorded-page";
import themes from "./fixtures/prod-config-fixture/kv/lg-funnel-themes.json";

const hasBrowser = existsSync(chromium.executablePath());

// ponytail: strips the progress-row markers S2 added after BASE under ruling X34 (data only, no visual change);
// CR-S9-12 asks S2's helper to own this "approved since BASE" list for every session.
// Also ruling X46 (S2 c08eaf2a, CONTRACT §22): a page that STORES a Poppins 300/800/900 weight (the fixture funnel's
// theme headline stores 800) loads that on-demand face and its preload, right before the robots tag.
const X46 = (s: string) => s.replace(new RegExp(`<style>(?:@font-face\\{font-family:'Poppins';font-style:normal;` +
  `font-weight:(?:300|800|900);[^}]*\\})+</style>(?:<link rel="preload" as="font" type="font/woff2" crossorigin ` +
  `href="/lg/runtime/lgfonts/poppins-(?:300|800|900)\\.[^"]*\\.woff2">)+(?=<meta name="robots")`, "g"), "");
// And S2's fix round 2 R-h′ (S2-D7 39c98556; S0 spec gate PASS, tracker 2026-12-18T23:08:46Z; draw-api §7; no §22 X id):
// on a newer-engine page the canvas and the Preview pane no longer add a second copy of the page's role-colour block
// right after the dimmed-button rule (BASE drew the same block twice). Only a block already drawn earlier is stripped.
const RH = (s: string) => s.replace(/(?<=#lg-funnel-root \.lg-btn\[aria-disabled="true"\]\{opacity:\.4\}):root\{--lg-dyn-role-[^}]*\}/g,
  (block: string, at: number) => s.lastIndexOf(block, at - 1) >= 0 ? "" : block);
const X34 = (s: string) => RH(X46(s.replace(/ data-lg-(?:progress-(?:label|track|fill)|step-on)(?:="")?(?=[\s>])/g, "")));

// The scope root every rule is pinned under (interface/draw-api.md "scope root").
const SCOPE = ":is(#lg-funnel-root,.lg-preview)";
type Sanitize = typeof sanitizeCustomCss;

// 12 refused kinds (S9 §5). Each kind lists its spellings; every spelling must be refused.
const ATTACKS: Record<string, string[]> = {
  "url(": [".a{background:url(//x.test/a.png)}", ".a{background:URL( 'a.png' )}", ".a{background:u/**/rl(a.png)}"],
  "image-set(": [".a{background:image-set('a.png' 1x)}", ".a{background:-webkit-image-set('a.png' 1x)}"],
  "@import": ["@import 'x.css';", "@IMPORT url(x.css);", ".a{color:red}@import 'x.css';"],
  "@font-face": ["@font-face{font-family:x;src:local(x)}"],
  "@namespace": ["@namespace svg 'http://www.w3.org/2000/svg';"],
  "expression(": [".a{width:expression(alert(1))}", ".a{width:EXPRESSION (1)}"],
  "javascript:": [".a{background:javascript:alert(1)}", ".a{--x:JavaScript:1}"],
  "behavior / -moz-binding": [".a{behavior:x.htc}", ".a{-moz-binding:x}"],
  "backslash": [".a{content:'\\75rl'}", ".a\\:b{color:red}"],
  "<": [".a{color:red}</style><script>x</script>", "a<b{color:red}"],
  "unbalanced braces": [".a{color:red", ".a{color:red}}", "@media (min-width:1px){.a{color:red}"],
  "over 20 KB": [`.a{color:red}/*${"x".repeat(20 * 1024)}*/`],
};

function acceptedAttacks(sanitize: Sanitize): string[] {
  const accepted: string[] = [];
  for (const [kind, inputs] of Object.entries(ATTACKS)) {
    for (const input of inputs) if (!("issues" in sanitize(input, SCOPE))) accepted.push(`${kind} :: ${input.slice(0, 60)}`);
  }
  return accepted;
}

// Paren-aware split, so the scope's own `:is(a,b)` is one selector.
function splitTop(text: string, sep: string): string[] {
  const out: string[] = [];
  let depth = 0, start = 0;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (ch === "(" || ch === "[") depth++;
    else if (ch === ")" || ch === "]") depth--;
    else if (ch === sep && depth === 0) { out.push(text.slice(start, i)); start = i + 1; }
  }
  out.push(text.slice(start));
  return out.map(part => part.trim()).filter(Boolean);
}

// Every style-rule selector of the output, skipping @keyframes steps.
function selectors(css: string): string[] {
  const out: string[] = [];
  const stack: string[] = [];
  let prelude = "";
  for (const ch of css) {
    if (ch === "{") {
      const head = prelude.trim();
      const inKeyframes = stack.some(item => /^@keyframes\b/i.test(item));
      if (!head.startsWith("@") && !inKeyframes) out.push(...splitTop(head, ","));
      stack.push(head);
      prelude = "";
    } else if (ch === "}") { stack.pop(); prelude = ""; } else if (ch === ";") prelude = "";
    else prelude += ch;
  }
  return out;
}

function css(input: string): string {
  const result = sanitizeCustomCss(input, SCOPE);
  if ("issues" in result) throw new Error(`refused: ${JSON.stringify(result.issues)}`);
  return result.css;
}

describe("S9 F11 custom styling box · sanitizer", () => {
  it("refuses all 12 attack kinds with a plain message", () => {
    expect(acceptedAttacks(sanitizeCustomCss)).toEqual([]);
    const refused = sanitizeCustomCss(".a{background:url(a.png)}", SCOPE);
    expect("issues" in refused && refused.issues.length > 0).toBe(true);
    if ("issues" in refused) for (const issue of refused.issues) expect(issue.message.length).toBeGreaterThan(0);
  });

  it("planted: a sanitizer that lets url( through is caught by the attack table", () => {
    const planted: Sanitize = (text, scope) => /url\(/i.test(text) ? { css: text } : sanitizeCustomCss(text, scope);
    expect(acceptedAttacks(planted).some(line => line.startsWith("url( ::"))).toBe(true);
  });

  it("pins every selector under the scope root, inside @media too", () => {
    const out = css(".a, h1 > b{color:red} @media (min-width:600px){.c:hover,[data-x]{color:blue}}");
    const found = selectors(out);
    expect(found.length).toBe(4);
    for (const selector of found) expect(selector.startsWith(SCOPE)).toBe(true);
  });

  it("never lets html, body or :root reach the whole page", () => {
    const out = css("html{color:red} body .x{margin:0} :root{--a:1} *{box-sizing:border-box}");
    const found = selectors(out);
    expect(found.length).toBe(4);
    for (const selector of found) {
      expect(selector.startsWith(SCOPE)).toBe(true);
      expect(selector.slice(SCOPE.length)).not.toMatch(/(^|[\s,>+~(])(html|body|:root)(?![\w-])/i);
    }
  });

  it("allows only @media and @keyframes at-rules (keyframe steps unscoped)", () => {
    for (const input of ["@supports (display:grid){.a{color:red}}", "@layer x{.a{color:red}}", "@container (min-width:1px){.a{color:red}}",
      "@page{margin:0}", "@charset 'utf-8';", "@property --x{syntax:'*';inherits:false}", "@-webkit-keyframes k{from{opacity:0}}"]) {
      expect("issues" in sanitizeCustomCss(input, SCOPE), input).toBe(true);
    }
    const out = css("@keyframes lg-x{from{opacity:0}50%{opacity:.5}to{opacity:1}} .a{animation:lg-x 1s}");
    expect(out).toMatch(/@keyframes lg-x\s*\{\s*from\s*\{/);
    expect(selectors(out)).toEqual([`${SCOPE} .a`]);
  });

  // ⏳ After S2's interface draft (draw-api.md): unset → visitor bytes identical to $BASE (I1 class);
  // set on an older-engine funnel → engine unchanged, CSS not emitted (I2 class); stored under the theme
  // `looks` key, never `dyn`/`display_mode`/`continue_timing` (+ planted dyn theme group); set on newer →
  // emitted in page, canvas, Play, preview (I4 class); refused on a part.
});

// ---- S9 §5 custom styling cases 6-10 (draw-api v1 §2/§4/§8, CR-S9-2, CR-S9-9) ----
type Fixture = ReturnType<typeof lookFixture>;
const PLACES = ["page", "canvas", "play", "preview"] as const;
const WIDTHS = [390, 1280] as const;
// A generic probe: one class only this file uses, inside and outside @media.
const PROBE = ".lg-s9-probe{color:#123456} @media (min-width:600px){.lg-s9-probe{margin:0 auto}}";
const withStyling = (engine: "dyn" | "classic", value = PROBE): Fixture =>
  lookFixture({ engine, theme: { looks: { custom_styling: value } as unknown as Looks } });
const themeDynOf = (fixture: Fixture): Record<string, unknown> | null =>
  ((fixture as { theme?: { dyn?: Record<string, unknown> } }).theme?.dyn) ?? null;
// decideEngine takes a LeadgenPublicConfig (the fixture's `config` is not one: no sections): a minimal real config with the
// fixture's parts on one screen (none → an empty screen), plus the inputs the page passes (serve.ts renderFunnelShell):
// the saved theme's dyn group and the engine marker read from the funnel's theme_json — which drawFourPlaces writes for
// an "engine: dyn" fixture (writeEngineMarker) and nothing writes for "classic" — beside the funnel's own looks.
const engineOf = (fixture: Fixture) => {
  const config: LeadgenPublicConfig = {
    quote_id: "q_s9" as QuoteId, funnel_id: "f_s9" as FunnelId, funnel_variant_id: "v_s9" as FunnelVariantId,
    funnel_name: "S9 case", content_version: 1, funnel_design_id: "default-funnel", design_tokens: {}, section_order_hash: "",
    ga4_measurement_id: null, funnel_ab_test_id: "", funnel_ab_test_revision: 0, variant_label: "", traffic_allocation_bp: 10000,
    assignment_reason: "single_control",
    sections: [{ section_public_id: "s_s9", section_index: 0, headline: "", continue_mode: "auto", address_validation_enabled: false,
      section_mapping_version: 0, answer_mapping_version: "", components: (fixture.config.parts ?? []) as PublicSectionComponent[] }],
  };
  const themeJson = { ...(fixture.config.engine === "dyn" && { engine: "dyn" }),
    ...(fixture.config.funnelLooks !== undefined && { looks: fixture.config.funnelLooks }) };
  return decideEngine({ config, themeDyn: themeDynOf(fixture), framePacks: 0, marker: readEngineMarker(themeJson) });
};

// drawFourPlaces refuses engine "classic" (check 7's funnel draws newer-engine by its data). The older engine is drawn
// the same way on another funnel of the same fixture database. Its only saved themes are those of the two newer-engine
// funnels, so the funnel uses the fixture's saved theme that has no dyn group (written into its theme_json for each draw,
// both sides, and put back after): the first funnel that the admin engine answer (GET /funnels/:id/engine, as check 7
// picks its own) then still gives the older engine, its largest screen without a checkout (as drawFourPlaces), drawn by
// check 7's drawPlace in the four places with that funnel in place of check 7's. The fixture's theme looks are stored on
// that saved theme for today's draw only (not at BASE, as drawAtBase).
type Row = Record<string, string | number | null>;
type Obj = Record<string, unknown>;
const THEMES_KEY = "lg-funnel-themes";
const isObj = (v: unknown): v is Obj => v !== null && typeof v === "object" && !Array.isArray(v);
const parseObj = (text: unknown): Obj | null => typeof text === "string" && text !== "" ? JSON.parse(text) as Obj : null;
type Older = { h: Check7Harness; site: unknown; themeJson: string; stored: string | number | null };
let older: Promise<Older> | undefined;
function olderEngine(): Promise<Older> {
  return older ??= (async () => {
    const h = await setup();
    const saved = themes as Record<string, Obj>;
    const themeId = Object.keys(saved).find(id => !isObj(saved[id]!.dyn) || Object.keys(saved[id]!.dyn as Obj).length === 0);
    if (themeId === undefined) throw new Error("the fixture has no saved theme without a dyn group");
    for (const row of h.db.prepare("SELECT * FROM leadgen_funnels ORDER BY id").all() as Row[]) {
      const own = parseObj(row.theme_json);
      if (typeof own?.theme_id === "string") continue;
      const themeJson = JSON.stringify({ ...own, theme_id: themeId });
      h.db.prepare("UPDATE leadgen_funnels SET theme_json=? WHERE id=?").run(themeJson, row.id);
      try {
        const { ctx, promises } = ctxCapture();
        const res = await admin.request(`/api/admin/leadgen/funnels/${encodeURIComponent(String(row.public_id))}/engine`, {}, h.env, ctx);
        await settle(promises);
        if (res.status !== 200 || (await res.json() as { dyn_engine?: boolean }).dyn_engine !== false) continue;
        const funnel: Row = { ...row, theme_json: themeJson };
        const variant = h.db.prepare("SELECT * FROM leadgen_funnel_variants WHERE funnel_id=? ORDER BY status='active' DESC, id")
          .get(funnel.id) as Row | undefined;
        if (!variant) continue;
        const sections = h.db.prepare(`SELECT s.* FROM leadgen_funnel_variant_sections v JOIN leadgen_sections s ON s.id=v.section_id
          WHERE v.variant_id=? ORDER BY v.position, v.id`).all(variant.id) as Row[];
        const section = sections.filter(s => !/"(offer|auction)":/.test(String(s.content_json)))
          .sort((a, b) => String(b.content_json).length - String(a.content_json).length || Number(a.id) - Number(b.id))[0];
        if (!section) continue;
        const site = h.db.prepare("SELECT * FROM leadgen_site_quotes WHERE quote_id=? ORDER BY enabled DESC").get(funnel.quote_id)
          ?? { site_id: "offline", settings_overrides_json: null, quote_id: funnel.quote_id };
        const input = await h.today.resolve(h.env.DB, site, funnel, variant);
        const canvasShell = studioCanvasFrameSrcdoc(parseObj(section.content_json) as unknown as Parameters<typeof studioCanvasFrameSrcdoc>[0],
          h.today.design(variant.funnel_design_id as string | null),
          { headline_text: section.headline_text as string, subheadline_text: section.subheadline_text as string });
        return { h: { ...h, funnel, variant, sections, section, input, canvasShell, themeId, record: saved[themeId]! }, site, themeJson,
          stored: row.theme_json ?? null };
      } finally { h.db.prepare("UPDATE leadgen_funnels SET theme_json=? WHERE id=?").run(row.theme_json, row.id); }
    }
    throw new Error("no funnel of the fixture stays on the older engine with a saved theme");
  })();
}
/** `draw` with the older-engine funnel on its saved theme and that theme's record as the fixture gives it, put back after. */
async function withOlder<T>(fixture: Fixture, atBase: boolean, draw: (o: Older, record: Obj) => Promise<T>): Promise<T> {
  const { config: c, frame, quoteAreas, sections } = fixture;
  if (c.engine !== "classic" || c.parts !== undefined || c.funnelLooks !== undefined || frame !== undefined || quoteAreas.length || sections.length) {
    throw new Error("the older-engine draw takes a classic fixture with theme values only");
  }
  const o = await olderEngine();
  const { h } = o;
  const record = { ...h.record, ...(fixture.theme.dyn !== undefined && { dyn: fixture.theme.dyn }),
    ...(!atBase && fixture.theme.looks !== undefined && { looks: fixture.theme.looks }) };
  h.db.prepare("UPDATE leadgen_funnels SET theme_json=? WHERE id=?").run(o.themeJson, h.funnel.id);
  h.store.set(THEMES_KEY, JSON.stringify({ ...JSON.parse(h.themesJson) as Obj, [h.themeId]: record }));
  try { return await draw(o, record); } finally {
    h.db.prepare("UPDATE leadgen_funnels SET theme_json=? WHERE id=?").run(o.stored, h.funnel.id);
    h.store.set(THEMES_KEY, h.themesJson);
  }
}
const positive = (width: number) => {
  if (!(Number.isFinite(width) && width > 0)) throw new Error(`width must be a positive number, not ${width}`);
};
function drawOlderFourPlaces(fixture: Fixture, width: number): Promise<{ page: string; canvas: string; play: string; preview: string }> {
  positive(width);
  return withOlder(fixture, false, async ({ h }, record) => ({ page: await drawPlace(h, "page", record),
    canvas: await drawPlace(h, "canvas", record), play: await drawPlace(h, "play", record), preview: await drawPlace(h, "preview", record) }));
}
async function drawOlderAtBase(fixture: Fixture, place: Place, width: number): Promise<string> {
  positive(width);
  const [{ base }, { base: adminBase }] = await Promise.all([renderers(), adminRenderers()]);
  return withOlder(fixture, true, async ({ h, site }, record) => {
    const input = await base.resolve(h.env.DB, site, h.funnel, h.variant);
    return maskCode(await drawPlace({ ...h, today: base, admin: adminBase, input }, place, record)).text;
  });
}

beforeAll(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-01T09:00:00Z"));
  vi.stubGlobal("__LG_DYN_LANES_OFF__", false);
  ensureDynamicRegistered();
});
afterAll(async () => {
  __resetDynamicRegistryForTests();
  await teardown();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("S9 §5 custom styling case 6 · theme looks unset → page bytes identical to base in all four places", () => {
  // CR-S9-19 / CR-S6-14: only visitor roots get stored indices. Keep the original bytes around
  // each attribute, including other data-lg-part-* attributes and marker-like text outside tags.
  function visitorParts(drawn: Record<Place, string>): Record<Place, string> {
    const { page } = drawn;
    // Consume quoted values whole so a marker inside another attribute is never selected.
    const token = /"[^"]*"|'[^']*'| data-lg-part="([A-Za-z]\w*):(?:0|[1-9]\d*)"(?=[\s>])/g;
    let out = "", from = 0;
    for (const { attributes, start, end } of shellTags(page)) {
      if (!attributes.has("data-lg-part")) continue;
      const type = attributes.get("data-component-type") ?? attributes.get("data-lg-dyn");
      if (!type) continue;
      const marker = [...page.slice(start, end).matchAll(token)].find(m => m[1] === type);
      if (!marker) continue;
      out += page.slice(from, start + marker.index);
      from = start + marker.index + marker[0].length;
    }
    return { ...drawn, page: out + page.slice(from) };
  }

  // CR-S2-23: change only BASE's drawing. Today's arrow, its exact position and the rest of
  // the sheet and button are all still compared byte for byte.
  const oldRule = '#lg-funnel-root .lg-frame-back--round_icon .lg-back::before{content:"";width:8px;height:8px;' +
    'border-left:2px solid currentColor;border-bottom:2px solid currentColor;transform:rotate(45deg);margin-left:3px}';
  const chevron = '<svg aria-hidden="true" width="18" height="18" viewBox="0 0 18 18" fill="none"><path d="M11 4L6 9L11 14" ' +
    'stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  function expectedFrame(place: Place, html: string): string {
    // playDocument fetches the same current frame for both screen renderers.
    if (place === "play") return html;
    const rules: number[] = [], buttons: number[] = [];
    let backStart = -1;
    for (const { name, attributes, start, end, text } of shellTags(html)) {
      if (name === "style" && text.endsWith("}" + oldRule)) rules.push(end + text.length - oldRule.length);
      if (name === "div" && attributes.get("data-frame-region") === "back" &&
          attributes.get("class")?.split(" ").includes("lg-frame-back--round_icon")) backStart = end;
      if (start !== backStart || name !== "button" || attributes.get("type") !== "button" ||
          attributes.get("class") !== "lg-back" || !attributes.has("data-lg-back")) continue;
      const label = /^(?:<span aria-hidden="true">&#8592;<\/span> [^<]*)?(?=<\/button><\/div>)/.exec(html.slice(end));
      if (label) buttons.push(end + label[0].length);
    }
    const ruleAt = rules[0]!, svgAt = buttons[0]!;
    if (rules.length !== 1 || buttons.length !== 1 || ruleAt >= svgAt || html.indexOf(oldRule) !== html.lastIndexOf(oldRule)) {
      throw new Error(`${place}: expected one historical chevron rule and round back button`);
    }
    return html.slice(0, ruleAt) + html.slice(ruleAt + oldRule.length, svgAt) + chevron + html.slice(svgAt);
  }

  const drawDyn = async (fixture: Fixture, width: number) => visitorParts(await drawFourPlaces(fixture, width));
  const drawDynBase = async (fixture: Fixture, place: Place, width: number) => expectedFrame(place, await drawAtBase(fixture, place, width));

  it("accepts only the visitor root markers and the complete round chevron change", () => {
    const marker = ' data-lg-part="TextBlock:2"';
    const parts = (attr = "", dyn = "") => `<p data-component-type="TextBlock" title='keep${marker} here'${attr} data-lg-part-space="0px">A</p>` +
      `<div data-lg-dyn="BigNumber"${dyn}></div>`;
    const marked = parts(marker, ' data-lg-part="BigNumber:0"');
    const sheet = '<style>#lg-funnel-root .lg-frame-back--round_icon .lg-back span[aria-hidden]{display:none}';
    const back = '<div class="lg-frame-region lg-frame-back lg-frame-back--round_icon lg-frame-back--pos-beside_progress" data-frame-region="back">' +
      '<button type="button" class="lg-back" data-lg-back aria-label="Back"><span aria-hidden="true">&#8592;</span> Back';
    const historical = sheet + oldRule + "</style>" + back + "</button></div>";
    const current = sheet + "</style>" + back + chevron + "</button></div>";
    const drawn = { page: current + marked, canvas: current + parts(), preview: current + parts(), play: current + parts() };
    for (const place of PLACES) {
      const base = (place === "play" ? current : historical) + parts();
      const expected = X34(expectedFrame(place, maskCode(base).text));
      const actual = (html: string) => X34(maskCode(visitorParts({ ...drawn, [place]: html })[place]).text);
      const html = drawn[place];
      expect(actual(html), place).toBe(expected);
      for (const [reason, planted] of [
        ["unrelated CSS", html.replace("</style>", ".other{color:red}</style>")],
        ["unrelated attribute", html.replace('data-lg-part-space="0px"', 'data-lg-part-space="1px"')],
        ["malformed marker", current + parts(' data-lg-part="TextBlock:2x"')],
        ["unquoted marker", current + parts(" data-lg-part=TextBlock:2")],
        ["wrong type", current + parts(' data-lg-part="Stack:2"')],
        ["duplicate marker", current + parts(marker + marker)],
        ["untyped root", html.replace("<button ", `<button${marker} `)],
        ["marker outside a tag", html + marker],
        ["missing SVG", html.replace(chevron, "")],
        ["duplicate SVG", html.replace(chevron, chevron + chevron)],
        ["modified SVG", html.replace("currentColor", "red")],
        ["old rule retained", html.replace("</style>", oldRule + "</style>")],
      ] as const) expect(actual(planted), `${place} ${reason}`).not.toBe(expected);
      if (place !== "page") expect(actual(current + marked), place).not.toBe(expected);
    }
    for (const incomplete of [
      historical.replace(oldRule, ""), historical.replace(oldRule, oldRule + oldRule), historical.replace("width:8px", "width:9px"),
      historical.replace(oldRule, oldRule.replace("#lg-funnel-root", ".other")),
      historical.replace(back, ""), historical.replace(back, back.replace("--round_icon", "--button")), historical.replace(" data-lg-back", ""),
    ]) {
      expect(() => expectedFrame("page", incomplete)).toThrow(/historical chevron/);
    }
  });

  (hasBrowser ? it : it.skip)("draws page, canvas, Play and preview byte-identical to base at 390 and 1280, both engines", async () => {
    for (const engine of ["dyn", "classic"] as const) {
      const fixture = lookFixture({ engine });
      const [drawToday, drawBase] = engine === "dyn" ? [drawDyn, drawDynBase] : [drawOlderFourPlaces, drawOlderAtBase];
      for (const width of WIDTHS) {
        const drawn = await drawToday(fixture, width);
        for (const place of PLACES) {
          // The editor's own "No logo" hint, in the canvas and the Preview only. T455 changed the text of the early script and added the line
          // behind Back, in the visitor's page only: exactly these two are undone, by their exact text.
          const today = place === "canvas" || place === "preview" ? drawn[place].replace(logoHintCss, "") : place === "page" ? withoutFirstMoment(drawn[place]) : drawn[place];
          // Play carries the page's built scripts in the document; their letters change with every build. All other scripts stay compared.
          const noCode = (html: string) => place === "play" ? html.replace(/(<script[^>]*>)\s*"use strict";\(\(\)=>\{[\s\S]*?<\/script>/g, "$1built</script>") : html;
          expect(noCode(X34(maskCode(today).text)), `${engine} ${place} @${width}`).toBe(noCode(X34(await drawBase(fixture, place, width))));
        }
      }
    }
  });
});

describe("S9 §5 custom styling case 7 · set on an older-engine funnel → engine unchanged, CSS not drawn", () => {
  (hasBrowser ? it : it.skip)("keeps decideEngine at classic and draws none of the box in any of the four places", async () => {
    const plain = lookFixture({ engine: "classic" });
    const styled = withStyling("classic");
    expect(engineOf(plain)).toBe("classic");
    expect(engineOf(styled)).toBe("classic");
    const scoped = customStylingExtra.css(PROBE, SCOPE);
    for (const width of WIDTHS) {
      const without = await drawOlderFourPlaces(plain, width);
      const withBox = await drawOlderFourPlaces(styled, width);
      for (const place of PLACES) {
        expect(withBox[place], `${place} @${width}`).not.toContain("lg-s9-probe");
        expect(withBox[place], `${place} @${width}`).not.toContain(scoped);
        expect(withBox[place], `${place} @${width}`).toBe(without[place]);
      }
    }
  });
});

// Every place where a save's request bodies store something they must not, or miss the box.
const FORBIDDEN = new Set(["dyn", "display_mode", "continue_timing"]);
function storageProblems(requests: { body: unknown }[], value: string): string[] {
  const problems: string[] = [];
  let stored = false;
  const visit = (node: unknown, path: string[]): void => {
    if (Array.isArray(node)) { node.forEach((item, index) => visit(item, [...path, String(index)])); return; }
    if (node === null || typeof node !== "object") return;
    for (const [key, child] of Object.entries(node)) {
      const at = [...path, key];
      if (FORBIDDEN.has(key)) problems.push(`forbidden key at ${at.join(".")}`);
      if (key === "custom_styling") {
        if (path[path.length - 1] !== "looks") problems.push(`custom_styling outside looks at ${at.join(".")}`);
        else if (child === value) stored = true;
      }
      visit(child, at);
    }
  };
  requests.forEach((request, index) =>
    visit(typeof request.body === "string" ? JSON.parse(request.body) : request.body, [`#${index}`]));
  if (!stored) problems.push("custom_styling not stored at looks.custom_styling");
  return problems;
}

const SAVED_THEME = {
  id: "thm_s9_case8", name: "Case 8",
  roles: { brand_primary: "#1B3A5C", accent: "#F5C518", page_bg: "#F4F6F9", card: "#FFFFFF", text: "#1A1F36", success: "#0E7C3A", error: "#B23A2C" },
  typography: { headline_font: "Inter", body_font: "Inter", base_px: 15 },
  controls: { field_height: "medium", button_size: "m", corners: "rounded" },
};

describe("S9 §5 custom styling case 8 · stored at looks.custom_styling, never under dyn/display_mode/continue_timing", () => {
  it("a saved-theme and a funnel-theme save put the box at looks.custom_styling with no engine key at any depth (+ planted dyn variant)", () => {
    const saves = [
      { scope: "theme" as const, targetId: SAVED_THEME.id, current: SAVED_THEME },
      { scope: "funnel" as const, targetId: "lgf_s9case8", current: { theme: { theme_id: SAVED_THEME.id }, frame: {} } },
    ];
    for (const save of saves) {
      const styling = lookSaveRequests(planLookSave({ ...save, rows: [], customStyling: PROBE }));
      const role = lookSaveRequests(planLookSave({ ...save, rows: [], role: "headline", changes: { "text.size": 28 } }));
      expect(storageProblems(styling, PROBE), save.scope).toEqual([]);
      expect(storageProblems(role, "").filter(problem => problem.startsWith("forbidden")), save.scope).toEqual([]);
    }
    // Planted: a plan that keeps the box as a theme group under dyn is reported by the same checker.
    const planted = [{ method: "PATCH" as const, url: `/themes/${SAVED_THEME.id}`, body: { dyn: { custom_styling: PROBE } } }];
    expect(storageProblems(planted, PROBE)).toEqual([
      "forbidden key at #0.dyn", "custom_styling outside looks at #0.dyn.custom_styling", "custom_styling not stored at looks.custom_styling",
    ]);
  });
});

describe("S9 §5 custom styling case 9 · set on a newer-engine funnel → drawn in all four places", () => {
  (hasBrowser ? it : it.skip)("writes the same scoped CSS string in page, canvas, Play and preview at 390 and 1280", async () => {
    expect(customStylingExtra.key).toBe("custom_styling");
    expect(customStylingExtra.validate(PROBE)).toEqual([]);
    const scoped = customStylingExtra.css(PROBE, SCOPE);
    expect(scoped).toContain(`${SCOPE} .lg-s9-probe`);
    const styled = withStyling("dyn");
    expect(engineOf(styled)).toBe("dyn");
    for (const width of WIDTHS) {
      const drawn = await drawFourPlaces(styled, width);
      for (const place of PLACES) expect(drawn[place], `${place} @${width}`).toContain(scoped);
    }
  });
});

describe("S9 §5 custom styling case 10 · refused on a part", () => {
  it("validateLook refuses custom_styling on a part and accepts it on the saved theme and the funnel's own theme", () => {
    expect(validateLook({ custom_styling: "a{}" }, "part").length).toBeGreaterThan(0);
    expect(validateLook({ custom_styling: "a{}" }, "theme")).toEqual([]);
    expect(validateLook({ custom_styling: "a{}" }, "funnel")).toEqual([]);
  });
});
