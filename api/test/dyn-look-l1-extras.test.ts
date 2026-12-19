// S2-3.9a1 (draw-api v1 §10): the look sheet's extension points. Owner: "the sections are, in the CMS logic, a
// designless card, and the theme define the design language" — an extra adds to the design language stored for the
// theme, the funnel or a part. CR-S9-2 registerLookSheetExtra: the reserved key custom_styling (text, on the saved
// theme and the funnel's own looks, refused on node.look); its validate runs inside validateLook, so the theme PATCH
// and the funnel theme PUT refuse its issues, and its css(v, scope) is written right after lookCss's own rules (theme
// scope only, scope = the root lookCss is given: LOOK_SCOPE in the four places). CR-S9-8 registerLookRoleExtra:
// css(values, selectors) right after that role's rules, with the role's valid values at the level being written and
// its base rule's selectors, only when the role has stored values. Nothing registered → lookCss writes the bytes
// captured before the hooks existed (THEME_BEFORE / PART_BEFORE, captured on looks/int e8b2b564) and validateLook answers as
// shape.ts does. Real part: on check 7's fixture funnel (sqlite seeded from the production-config fixture) both extras'
// output sits at its place in the look sheet of all four places — page and canvas by renderers().today, preview and
// Play by adminRenderers().today, drawn as I4 draws them — and the real saves refuse a sheet extra's issues.
// Planted: a lookCss copy that skips the role extra is caught by the role-extra check.
import { afterAll, afterEach, beforeEach, describe, expect, it } from "vitest";
import { previewRequestBody } from "../src/admin/leadgen/studio/preview";
import type { CanvasTheme } from "../src/admin/leadgen/ui-section-studio";
import admin from "../src/admin/router";
import { validateSectionContent } from "../src/public/leadgen/components/content-schema";
import { resolveTokens, type ThemeRecord } from "../src/public/leadgen/designs/theme";
import {
  LOOK_SCOPE, lookCss, partLookSheet, registerLookRoleExtra, registerLookSheetExtra, themeLookSheet, validateLook,
  type LookRoleExtra, type LookSheetExtra, type LookValues, type Looks,
} from "../src/public/leadgen/look/index";
import { validateLook as validateShape } from "../src/public/leadgen/look/shape";
import { __parkLookExtrasForTests } from "../src/public/leadgen/look/extras";
import { setup, teardown, type Check7Harness } from "./helpers/dyn-look-check7-pages";
import { ctxCapture, settle } from "./helpers/leadgen-analytics-harness";

type Obj = Record<string, unknown>;
type Row = Record<string, string | number | null>;
const SCOPE = LOOK_SCOPE;
const BP = { desktopMin: "640px" };
const TAG = '[data-lg-look="0123456789ab"]';
const THEMES_KEY = "lg-funnel-themes";

// The looks the fixture strings were captured for (validateLook: [] at theme / part).
const THEME = {
  custom_styling: ".lg-x{color:red}",
  page: { "box.fill.colour": "#F0F0F0" },
  headline: { "text.size": 22, "text.size@desktop": 30, "text.colour": "#102030", "motion.in.duration_ms": 300 },
  answer_picture: { "box.corners.all": 6 },
} as unknown as Looks;
const PART: Looks = { headline: { "text.size": 18, "place.above_after.headline": 4 } };
// lookCss(SCOPE, THEME, BP) and lookCss(SCOPE, PART, BP, { partScope: TAG }) on looks/int e8b2b564, before the extension
// points (first captured at 5c6b3c36; re-captured when the fix round re-applied the hooks on int, which had moved on).
const THEME_BEFORE = `:is(#lg-funnel-root,.lg-preview){background-color:#F0F0F0!important}:is(#lg-funnel-root,.lg-preview) h1.lg-headline{font-size:22px!important;color:#102030!important}:is(#lg-funnel-root,.lg-preview) h2.lg-text-heading{font-size:22px!important;color:#102030!important}:is(#lg-funnel-root,.lg-preview) h1.lg-headline,:is(#lg-funnel-root,.lg-preview) h2.lg-text-heading{--lg-look-motion-in-duration_ms:300ms!important}:is(#lg-funnel-root,.lg-preview) .lg-card-icon{border-radius:6px!important}:is(#lg-funnel-root,.lg-preview) .lg-card-img{border-radius:6px!important}:is(#lg-funnel-root,.lg-preview) .lg-card-img-placeholder{border-radius:6px!important}:is(#lg-funnel-root,.lg-preview) .lg-card-icon{border-radius:6px!important}body:has(:is(#lg-funnel-root,.lg-preview)){container:lg-page / inline-size!important}@container lg-page (min-width: 640px){:is(#lg-funnel-root,.lg-preview) h1.lg-headline{font-size:30px!important}:is(#lg-funnel-root,.lg-preview) h2.lg-text-heading{font-size:30px!important}}`;
const PART_BEFORE = `:is(#lg-funnel-root,.lg-preview) h1.lg-headline[data-lg-look="0123456789ab"],:is(#lg-funnel-root,.lg-preview) [data-lg-look="0123456789ab"] h1.lg-headline{font-size:18px!important}:is(#lg-funnel-root,.lg-preview) h2.lg-text-heading[data-lg-look="0123456789ab"],:is(#lg-funnel-root,.lg-preview) [data-lg-look="0123456789ab"] h2.lg-text-heading{font-size:18px!important}@scope (:is(:is(h1.lg-headline,h2.lg-text-heading),*:not(.lg-card[data-lg-choice],.lg-btn.lg-btn-answer[data-lg-choice],[data-l9-plan]):has(> :is(h1.lg-headline,h2.lg-text-heading):nth-last-child(1 of :not([hidden],[type=hidden],script,style,template,:empty:not(img,input))),> *:nth-last-child(1 of :not([hidden],[type=hidden],script,style,template,:empty:not(img,input))):not(.lg-card[data-lg-choice],.lg-btn.lg-btn-answer[data-lg-choice],[data-l9-plan]) > :is(h1.lg-headline,h2.lg-text-heading):nth-last-child(1 of :not([hidden],[type=hidden],script,style,template,:empty:not(img,input))))):not([hidden],[type=hidden],script,style,template,:empty:not(img,input)) + *,:is(:is(h1.lg-headline,h2.lg-text-heading),*:not(.lg-card[data-lg-choice],.lg-btn.lg-btn-answer[data-lg-choice],[data-l9-plan]):has(> :is(h1.lg-headline,h2.lg-text-heading):nth-last-child(1 of :not([hidden],[type=hidden],script,style,template,:empty:not(img,input))),> *:nth-last-child(1 of :not([hidden],[type=hidden],script,style,template,:empty:not(img,input))):not(.lg-card[data-lg-choice],.lg-btn.lg-btn-answer[data-lg-choice],[data-l9-plan]) > :is(h1.lg-headline,h2.lg-text-heading):nth-last-child(1 of :not([hidden],[type=hidden],script,style,template,:empty:not(img,input))))):not([hidden],[type=hidden],script,style,template,:empty:not(img,input)) + :is([hidden],[type=hidden],script,style,template,:empty:not(img,input)) + *,:is(:is(h1.lg-headline,h2.lg-text-heading),*:not(.lg-card[data-lg-choice],.lg-btn.lg-btn-answer[data-lg-choice],[data-l9-plan]):has(> :is(h1.lg-headline,h2.lg-text-heading):nth-last-child(1 of :not([hidden],[type=hidden],script,style,template,:empty:not(img,input))),> *:nth-last-child(1 of :not([hidden],[type=hidden],script,style,template,:empty:not(img,input))):not(.lg-card[data-lg-choice],.lg-btn.lg-btn-answer[data-lg-choice],[data-l9-plan]) > :is(h1.lg-headline,h2.lg-text-heading):nth-last-child(1 of :not([hidden],[type=hidden],script,style,template,:empty:not(img,input))))):not([hidden],[type=hidden],script,style,template,:empty:not(img,input)) + .lg-label + *[data-l2-label=hidden],:is(:is(h1.lg-headline,h2.lg-text-heading),*:not(.lg-card[data-lg-choice],.lg-btn.lg-btn-answer[data-lg-choice],[data-l9-plan]):has(> :is(h1.lg-headline,h2.lg-text-heading):nth-last-child(1 of :not([hidden],[type=hidden],script,style,template,:empty:not(img,input))),> *:nth-last-child(1 of :not([hidden],[type=hidden],script,style,template,:empty:not(img,input))):not(.lg-card[data-lg-choice],.lg-btn.lg-btn-answer[data-lg-choice],[data-l9-plan]) > :is(h1.lg-headline,h2.lg-text-heading):nth-last-child(1 of :not([hidden],[type=hidden],script,style,template,:empty:not(img,input))))):not([hidden],[type=hidden],script,style,template,:empty:not(img,input)) + :is([hidden],[type=hidden],script,style,template,:empty:not(img,input)) + .lg-label + *[data-l2-label=hidden]) to (:scope *:not(:nth-child(1 of :not([hidden],[type=hidden],script,style,template,:empty:not(img,input)))),:scope > * > * > * > * > *,:scope :is(.lg-card[data-lg-choice],.lg-btn.lg-btn-answer[data-lg-choice],[data-l9-plan]) *,:scope:is(.lg-card[data-lg-choice],.lg-btn.lg-btn-answer[data-lg-choice],[data-l9-plan]) *){:is(#lg-funnel-root,.lg-preview) h1.lg-headline:is(:scope,:scope *)[data-lg-look="0123456789ab"],:is(#lg-funnel-root,.lg-preview) [data-lg-look="0123456789ab"] h1.lg-headline:is(:scope,:scope *),:is(#lg-funnel-root,.lg-preview) h2.lg-text-heading:is(:scope,:scope *)[data-lg-look="0123456789ab"],:is(#lg-funnel-root,.lg-preview) [data-lg-look="0123456789ab"] h2.lg-text-heading:is(:scope,:scope *){margin-top:4px!important}}`;
/** The headline's last base-pass rule in THEME_BEFORE (its @desktop rules are in the trailing block). */
const HEADLINE_END = `${SCOPE} h1.lg-headline,${SCOPE} h2.lg-text-heading{--lg-look-motion-in-duration_ms:300ms!important}`;
const HEADLINE_SELECTORS = [`${SCOPE} h1.lg-headline`, `${SCOPE} h2.lg-text-heading`];
const HEADLINE_PART_SELECTORS = [`${SCOPE} h1.lg-headline${TAG}`, `${SCOPE} ${TAG} h1.lg-headline`,
  `${SCOPE} h2.lg-text-heading${TAG}`, `${SCOPE} ${TAG} h2.lg-text-heading`];

// The test extras: their output names what they were given, so the place and the inputs show in the sheet.
const SHEET_MARK = "/*sheet-extra*/";
const sheetOut = (v: string, scope: string) => `${SHEET_MARK}${scope} ${v}`;
// No quote in the output: the canvas document may carry the sheet inside an attribute.
const roleOut = (values: LookValues, selectors: string[]) =>
  `/*role-extra ${Object.entries(values).map(([k, v]) => `${k}=${String(v)}`).join(" ")}*/${selectors.join(",")}{--lg-test-extra:1}`;
const ROLE_OUT = /\/\*role-extra .*?\{--lg-test-extra:1\}/g;
function sheetExtra(calls: string[] = []): LookSheetExtra {
  return {
    key: "custom_styling",
    validate: v => { calls.push(v); return v.includes("forbidden") ? [{ path: "", code: "styling_refused", message: "This styling is not allowed." }] : []; },
    css: sheetOut,
  };
}
function roleExtra(calls: { values: LookValues; selectors: string[] }[] = [], role = "headline"): LookRoleExtra {
  return { role, css: (values, selectors) => { calls.push({ values, selectors }); return roleOut(values, selectors); } };
}

const removers: (() => void)[] = [];
const use = (remove: () => void) => { removers.push(remove); };
afterEach(() => { while (removers.length) removers.pop()!(); });
// CR-S9-17: these cases start from "nothing registered"; real lanes register extras when the dyn lanes load.
let unpark = () => {};
beforeEach(() => { unpark = __parkLookExtrasForTests(); });
afterEach(() => unpark());


/** CR-S9-8 checker: with a headline role extra registered, `write` must give the unregistered sheet with the extra's
 *  output right after the headline's base-pass rules, called with the headline's values and base-rule selectors — at
 *  theme scope and at part scope. */
function roleExtraProblems(write: typeof lookCss): string[] {
  const out: string[] = [];
  const calls: { values: LookValues; selectors: string[] }[] = [];
  const remove = registerLookRoleExtra(roleExtra(calls));
  try {
    const theme = write(SCOPE, THEME, BP);
    const themeWant = THEME_BEFORE.replace(HEADLINE_END, HEADLINE_END + roleOut(THEME.headline!, HEADLINE_SELECTORS));
    if (theme !== themeWant) out.push(`theme sheet: ${theme}`);
    const part = write(SCOPE, PART, BP, { partScope: TAG });
    if (part !== PART_BEFORE + roleOut(PART.headline!, HEADLINE_PART_SELECTORS)) out.push(`part sheet: ${part}`);
    if (calls.length !== 2) out.push(`role extra called ${calls.length} times`);
  } finally { remove(); }
  return out;
}

// ---------------------------------------------------------------------------------------------------------------------

describe("nothing registered", () => {
  it("lookCss writes the bytes captured before the extension points existed", () => {
    expect(lookCss(SCOPE, THEME, BP)).toBe(THEME_BEFORE);
    expect(lookCss(SCOPE, PART, BP, { partScope: TAG })).toBe(PART_BEFORE);
    expect(lookCss(SCOPE, { custom_styling: ".a{b:c}" } as unknown as Looks, BP)).toBe("");
  });

  it("validateLook answers as shape.ts does; custom_styling is allowed on a theme and a funnel, refused on node.look", () => {
    for (const looks of [THEME, PART, { custom_styling: "x<y" }, { custom_styling: 4 }, { custom_styling: ".a{}", nope: {} }, null]) {
      for (const where of ["theme", "funnel", "part"] as const) {
        expect(validateLook(looks, where), `${where} ${JSON.stringify(looks)}`).toEqual(validateShape(looks, where));
      }
    }
    expect(validateLook({ custom_styling: ".a{b:c}" }, "theme")).toEqual([]);
    expect(validateLook({ custom_styling: ".a{b:c}" }, "funnel")).toEqual([]);
    expect(validateLook({ custom_styling: ".a{b:c}" }, "part").map(i => i.path)).toEqual(["custom_styling"]);
  });
});

describe("CR-S9-2 registerLookSheetExtra (custom_styling)", () => {
  it("writes css(text, scope) right after lookCss's own rules, theme scope, with the scope root lookCss is given", () => {
    use(registerLookSheetExtra(sheetExtra()));
    expect(lookCss(SCOPE, THEME, BP)).toBe(THEME_BEFORE + sheetOut(".lg-x{color:red}", SCOPE));
    expect(lookCss(SCOPE, { custom_styling: ".a{b:c}" } as unknown as Looks, BP)).toBe(sheetOut(".a{b:c}", SCOPE));
    // The funnel's own text wins over the saved theme's (mergeThemeLooks, D9).
    expect(themeLookSheet(SCOPE, { saved: { custom_styling: ".a{}" } as unknown as Looks, funnel: { custom_styling: ".b{}" } as unknown as Looks }, BP))
      .toBe(sheetOut(".b{}", SCOPE));
  });

  it("is never written or checked at part scope: custom_styling is refused on node.look", () => {
    const calls: string[] = [];
    use(registerLookSheetExtra(sheetExtra(calls)));
    const part = { ...PART, custom_styling: ".a{b:c}" } as unknown as Looks;
    expect(lookCss(SCOPE, part, BP, { partScope: TAG })).toBe(PART_BEFORE);
    expect(partLookSheet(SCOPE, [{ type: "QuestionHeadline", look: part }], BP)).not.toContain(SHEET_MARK);
    expect(validateLook(part, "part").map(i => i.path)).toEqual(["custom_styling"]);
    const verdict = validateSectionContent({ components: [
      { type: "QuestionHeadline", question_id: "h1", props: { text: "Pick one" }, look: { custom_styling: ".a{b:c}" } },
    ] });
    expect(verdict.ok).toBe(false);
    expect(verdict.errors.filter(e => e.path.includes("look")).map(e => [e.code, e.path])).toEqual([["invalid_look", "components[0].look.custom_styling"]]);
    expect(calls).toEqual([]);
  });

  it("its validate issues refuse the text (path custom_styling[.<its path>]); a refused text is never written", () => {
    const calls: string[] = [];
    use(registerLookSheetExtra(sheetExtra(calls)));
    for (const where of ["theme", "funnel"] as const) {
      expect(validateLook({ custom_styling: ".forbidden{}" }, where))
        .toEqual([{ path: "custom_styling", code: "styling_refused", message: "This styling is not allowed." }]);
    }
    expect(lookCss(SCOPE, { ...THEME, custom_styling: ".forbidden{}" } as unknown as Looks, BP)).toBe(THEME_BEFORE);
    // The shape's own refusal comes first: the extra never sees text the shape refused.
    calls.length = 0;
    expect(validateLook({ custom_styling: "a<b" }, "theme")).toEqual(validateShape({ custom_styling: "a<b" }, "theme"));
    expect(lookCss(SCOPE, { custom_styling: "a<b" } as unknown as Looks, BP)).toBe("");
    expect(calls).toEqual([]);
    use(registerLookSheetExtra({ key: "custom_styling", validate: () => [{ path: "line 2", code: "c", message: "m" }], css: () => "" }));
    expect(validateLook({ custom_styling: ".forbidden{}" }, "theme").map(i => i.path)).toEqual(["custom_styling", "custom_styling.line 2"]);
  });

  it("removed again → the bytes before; an extra that throws writes nothing and lookCss does not throw", () => {
    const remove = registerLookSheetExtra(sheetExtra());
    remove();
    expect(lookCss(SCOPE, THEME, BP)).toBe(THEME_BEFORE);
    use(registerLookSheetExtra({ key: "custom_styling", validate: () => [], css: () => { throw new Error("boom"); } }));
    expect(lookCss(SCOPE, THEME, BP)).toBe(THEME_BEFORE);
  });
});

describe("CR-S9-8 registerLookRoleExtra", () => {
  it("writes css(values, selectors) right after that role's rules, at theme and at part level", () => {
    expect(roleExtraProblems(lookCss)).toEqual([]);
  });

  it("gets only the valid values at the level; not called without a stored value or without an element drawn", () => {
    const calls: { values: LookValues; selectors: string[] }[] = [];
    use(registerLookRoleExtra(roleExtra(calls)));
    lookCss(SCOPE, { headline: { "text.size": 9999, "text.colour": "#102030", "nope.key": 1 } } as unknown as Looks, BP);
    expect(calls).toEqual([{ values: { "text.colour": "#102030" }, selectors: HEADLINE_SELECTORS }]);
    calls.length = 0;
    for (const looks of [{ headline: {} }, { headline: { "text.size": 9999 } }, { page: { "box.fill.colour": "#F0F0F0" } }, {}]) {
      lookCss(SCOPE, looks as unknown as Looks, BP);
    }
    // column's elements are frame elements: none is drawn at part scope.
    use(registerLookRoleExtra(roleExtra(calls, "column")));
    expect(lookCss(SCOPE, { column: { "box.pad.top": 4 } }, BP, { partScope: TAG })).toBe("");
    expect(calls).toEqual([]);
  });

  it("a part-level value's extra comes after the theme one (part sheet after theme sheet)", () => {
    use(registerLookRoleExtra(roleExtra()));
    const sheet = themeLookSheet(SCOPE, { saved: THEME }, BP) + partLookSheet(SCOPE, [{ type: "QuestionHeadline", look: PART }], BP);
    const theme = sheet.indexOf(roleOut(THEME.headline!, HEADLINE_SELECTORS));
    // partLookSheet tags the part with its own id, so only the values half of the output is known here.
    const part = sheet.indexOf(roleOut(PART.headline!, []).split("*/")[0]!);
    expect(theme).toBeGreaterThan(-1);
    expect(part).toBeGreaterThan(theme);
  });

  it("an extra that throws writes nothing; removed again → the bytes before", () => {
    use(registerLookRoleExtra({ role: "headline", css: () => { throw new Error("boom"); } }));
    expect(lookCss(SCOPE, THEME, BP)).toBe(THEME_BEFORE);
    const remove = registerLookRoleExtra(roleExtra());
    remove();
    expect(lookCss(SCOPE, THEME, BP)).toBe(THEME_BEFORE);
  });

  it("planted: a lookCss copy that skips the role extra is caught", () => {
    const skipsRoleExtra: typeof lookCss = (...args) => lookCss(...args).replace(ROLE_OUT, "");
    expect(roleExtraProblems(skipsRoleExtra).length).toBeGreaterThan(0);
  });
});

// ---------------------------------------------------------------------------------------------------------------------
// Real: check 7's fixture funnel, the four places, the real saves
// ---------------------------------------------------------------------------------------------------------------------

const parse = (text: unknown): unknown => typeof text === "string" && text !== "" ? JSON.parse(text) : null;

async function call(h: Check7Harness, method: string, path: string, data?: unknown): Promise<{ status: number; json: Obj }> {
  const { ctx, promises } = ctxCapture();
  Object.assign(ctx, { exports: { PublicPage: { purgeTags: async () => ({ success: true }) } } });
  const res = await admin.request("/api/admin/leadgen" + path, {
    method, headers: { "content-type": "application/json" }, body: data === undefined ? undefined : JSON.stringify(data),
  }, h.env, ctx);
  await settle(promises);
  return { status: res.status, json: await res.json() as Obj };
}

// The request Play sends for one screen, themed by its funnel (the I4 body, dyn-look-i4-four-places.test.ts playBody).
function playBody(section: Row, funnel: Row, variant: Row): Record<string, unknown> {
  const content = section.content_json as string;
  const body = previewRequestBody({ content, designOverrides: parse(section.design_overrides_json), viewport: "mobile", funnelPublicId: null });
  Object.assign(body, {
    ...(variant.funnel_design_id !== null && { design_id: variant.funnel_design_id }),
    section_public_id: section.public_id, headline: section.headline_text, subheadline: section.subheadline_text,
    continue_mode: section.continue_mode, address_validation_enabled: section.address_validation_enabled === 1,
    design_overrides: parse(section.design_overrides_json), continue_timing: parse(section.continue_timing_json),
    dyn: parse(section.dyn_json), display_mode: section.display_mode,
    runtime: true, theme_from: { funnel_public_id: funnel.public_id, variant_public_id: variant.public_id },
  });
  if (/"(conditional|continue_visible_when|requiredWhen)"/.test(content)) body.play_screen = true;
  return body;
}
function replyDocument(text: string): string {
  const preview = (JSON.parse(text) as { preview?: Obj }).preview ?? {};
  return typeof preview.events_html === "string" ? preview.events_html : `<style>${String(preview.css ?? "")}</style>${String(preview.html ?? "")}`;
}

/** The fixture section in the four places under the saved theme `record`, as I4 draws them. */
async function drawFour(h: Check7Harness, record: Obj): Promise<Record<"page" | "canvas" | "preview" | "play", string>> {
  for (const key of [...h.store.keys()]) if (key !== THEMES_KEY) h.store.delete(key);
  const design = h.today.design(h.variant.funnel_design_id as string | null);
  const tokens = resolveTokens(design, parse(h.funnel.theme_json) as Parameters<typeof resolveTokens>[1], null, record as unknown as ThemeRecord);
  const canvasTheme: CanvasTheme = { design: tokens.design, roles: tokens.roles, looks: record.looks as Looks };
  const body = playBody(h.section, h.funnel, h.variant);
  return {
    page: h.today.page(h.input, record),
    canvas: h.today.canvas(parse(h.section.content_json) as Parameters<Check7Harness["today"]["canvas"]>[0], design,
      { headline_text: h.section.headline_text as string, subheadline_text: h.section.subheadline_text as string }, canvasTheme),
    preview: replyDocument(await h.admin.preview(h.env.DB, h.env, body)),
    play: replyDocument(await h.admin.play(h.env.DB, h.env, body)),
  };
}

describe("real: the fixture funnel", () => {
  afterAll(() => teardown());

  it("both extras' output sits at its place in the look sheet of page, canvas, preview and Play", async () => {
    const h = await setup();
    const looks = { custom_styling: ".lg-x{color:red}", headline: { "text.size": 23, "text.colour": "#102030" } };
    try {
      const saved = await call(h, "PATCH", `/themes/${encodeURIComponent(h.themeId)}`, { looks });
      expect(saved.status).toBe(200);
      const record = (JSON.parse(h.store.get(THEMES_KEY)!) as Record<string, Obj>)[h.themeId]!;
      expect(record.looks).toEqual(looks);
      const plain = lookCss(SCOPE, looks as unknown as Looks, BP);
      const before = await drawFour(h, record);
      use(registerLookSheetExtra(sheetExtra()));
      use(registerLookRoleExtra(roleExtra()));
      const sheet = lookCss(SCOPE, looks as unknown as Looks, BP);
      // The sheet: the role extra right after the headline's rules, the sheet extra right after lookCss's own rules.
      expect(sheet).toBe(plain.replace(/(h2\.lg-text-heading\{[^}]*\})/, `$1${roleOut(looks.headline, HEADLINE_SELECTORS)}`) +
        sheetOut(looks.custom_styling, SCOPE));
      const after = await drawFour(h, record);
      const found: Record<string, unknown> = {};
      for (const place of ["page", "canvas", "preview", "play"] as const) {
        found[place] = { before: [before[place].includes(plain), before[place].includes("--lg-test-extra"), before[place].includes(SHEET_MARK)],
          after: after[place].includes(sheet) };
      }
      expect(found).toEqual(Object.fromEntries(["page", "canvas", "preview", "play"].map(place =>
        [place, { before: [true, false, false], after: true }])));
    } finally { h.store.set(THEMES_KEY, h.themesJson); }
  }, 300_000);

  it("a sheet extra's issues refuse the theme PATCH and the funnel theme PUT; without it both saves pass", async () => {
    const h = await setup();
    const themePath = `/themes/${encodeURIComponent(h.themeId)}`;
    const funnelPath = `/funnels/${encodeURIComponent(String(h.funnel.public_id))}/theme`;
    const row = () => (h.db.prepare("SELECT theme_json FROM leadgen_funnels WHERE id = ?").get(h.funnel.id) as { theme_json: string | null }).theme_json;
    const storedRow = row();
    const body = { looks: { custom_styling: ".forbidden{}" } };
    try {
      use(registerLookSheetExtra(sheetExtra()));
      const theme = await call(h, "PATCH", themePath, body);
      const funnel = await call(h, "PUT", funnelPath, body);
      expect([theme.status, theme.json.fields, funnel.status, funnel.json.fields]).toEqual([
        400, { "looks.custom_styling": "This styling is not allowed." }, 400, { "looks.custom_styling": "This styling is not allowed." }]);
      expect([h.store.get(THEMES_KEY), row()]).toEqual([h.themesJson, storedRow]);
      removers.pop()!();
      expect((await call(h, "PATCH", themePath, body)).status).toBe(200);
      expect((await call(h, "PUT", funnelPath, body)).status).toBe(200);
      expect((parse(row()) as Obj).looks).toEqual(body.looks);
    } finally {
      h.store.set(THEMES_KEY, h.themesJson);
      h.db.prepare("UPDATE leadgen_funnels SET theme_json = ? WHERE id = ?").run(storedRow, h.funnel.id);
    }
  }, 300_000);
});
