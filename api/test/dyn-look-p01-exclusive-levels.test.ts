// B1c · REQUESTS 2319. A nearer choice replaces its partner, at that width only.
// P01-SHADOW-LIVE · shadow steps and individual values coexist at each width.
import { describe, expect, it, onTestFinished } from "vitest";
import admin from "../src/admin/router";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import { resolveTokens } from "../src/public/leadgen/designs/theme";
import { getThemeRecord, LEADGEN_THEMES_KV_KEY } from "../src/public/leadgen/designs/theme-store";
import {
  LOOK_SCOPE, lookAttrs, lookCss, mergeThemeLooks, partLookSheet, themeLookSheet,
} from "../src/public/leadgen/look/css";
import { MAP_ROWS } from "../src/public/leadgen/look/map";
import { funnelLooksWithOldFields, nodesWithOldLooks } from "../src/public/leadgen/look/precedence";
import { effectiveLook, lookSources, type LookSource, type StoredLooks } from "../src/public/leadgen/look/project";
import { saveLooks } from "../src/public/leadgen/look/save";
import type { Looks, LookScope, LookValues } from "../src/public/leadgen/look/shape";
import { leadgenPublicRouter } from "../src/public/leadgen/runtime-routes";
import { makePart } from "./helpers/dyn-look-check7-inputs";
import { markNewerEngine } from "./helpers/dyn-look-engine-marker";
import { ADMIN, FUNNEL, SEC, seed } from "./helpers/dyn-look-s6-apply";
import { ctxCapture, makeKvStub } from "./helpers/leadgen-analytics-harness";
import { parseHtml } from "./helpers/mini-dom";
import { addSite, env } from "./helpers/x06-a2-sqlite";

const { design } = resolveTokens(getFunnelDesign());
const bp = design.breakpoints;
const widths = ["", "@phone", "@desktop"] as const;
type Width = typeof widths[number];
const otherWidth = (width: Width) => width === "@phone" ? "@desktop" : "@phone";
const at = (values: LookValues, width: Width): LookValues =>
  Object.fromEntries(Object.entries(values).map(([key, value]) => [key + width, value]));
const sources = (values: LookValues, source: LookSource) =>
  Object.fromEntries(Object.keys(values).map(key => [key, source]));

type Choice = { name: string; values: LookValues; css: (width: Width) => string };
const large: Choice = {
  name: "Large", values: { "box.shadow.step": "lg" }, css: () => "box-shadow:var(--lg-shadow-lg)",
};
const none: Choice = {
  name: "None", values: {
    "box.shadow.x": 0, "box.shadow.y": 0, "box.shadow.blur": 0, "box.shadow.spread": 0, "box.shadow.colour": "#00000000",
  },
  css: () => "box-shadow:0px 0px 0px 0px #00000000",
};
const exact: Choice = { name: "size", values: { "text.size": 20 }, css: () => "font-size:20px" };
const scale: Choice = {
  name: "scale", values: { "text.scale": 2 },
  css: width => {
    const size = width === "@phone" ? design.headline.fontSizeMobile : design.headline.fontSizeDesktop;
    return "font-size:" + size.replace(/^[\d.]+/, n => String(Number(n) * 2));
  },
};
const height: Choice = { name: "height", values: { "size.height": "90px" }, css: () => "height:90px" };
const minimum: Choice = { name: "minimum", values: { "size.min_height": 120 }, css: () => "min-height:120px" };
const card = { role: "info_card", selector: ".lg-card-panel", type: "CardPanel" };
const headline = { role: "headline", selector: "h1.lg-headline", type: "QuestionHeadline" };
const button = { role: "button", selector: ".lg-btn.lg-continue", type: "ContinueButton" };
const popup = { role: "popup", selector: ".lg-dyn-popup-host > [data-lg-section]" };
const pairs = [
  [card, large, none], [headline, exact, scale], [button, height, minimum],
] as const;

// Read the declarations for the actual element from the visitor sheets (serve.ts).
// These fixtures have one role and one part. Its tagged rule outranks the page rule.
// Read the requested pass separately, so a declaration for another width cannot pass.
function declarations(css: string, selector: string, width: Width) {
  const marker = width === "@phone" ? `@container lg-page (max-width: ${bp.mobileMax})`
    : `@container lg-page (min-width: ${bp.desktopMin})`;
  const pass = (width ? css.split(marker)[1] : css)?.split("@container")[0] ?? "";
  const result: Record<string, string> = {};
  for (const [, selectors, body] of pass.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    if (!selectors!.includes(selector)) continue;
    for (const [, property, value] of body!.matchAll(/(?:^|;)([\w-]+):([^;!]+)!important/g)) {
      result[property!] = value!;
    }
  }
  return result;
}

type Levels = { saved?: Looks; funnel?: Looks };
type Node = { type: string; look?: Looks };
function drawing(levels: Levels, selector: string, width: Width, node?: Node) {
  const page = themeLookSheet(LOOK_SCOPE, levels, bp, { design });
  const shared = declarations(page, selector, width);
  if (!node) return shared;
  const id = lookAttrs(node)["data-lg-look"];
  const part = partLookSheet(LOOK_SCOPE, [node], bp, { design, levels });
  return { ...shared, ...declarations(part, selector + `[data-lg-look="${id}"]`, width) };
}

function expectDrawing(rules: Record<string, string>, expected: string) {
  const [property, value] = expected.split(":");
  expect.soft(rules[property!], expected).toBe(value);
  // Height and minimum use different CSS properties. A surviving minimum can
  // enlarge a shorter exact box, and a fixed height still caps a growing one.
  if (property === "height") expect.soft(rules["min-height"]).toBeOneOf([undefined, "0", "0px", "auto", "initial", "unset"]);
  if (property === "min-height") expect.soft(rules.height).toBeOneOf([undefined, "auto", "initial", "unset"]);
}

function panel(role: string, src: StoredLooks, expected: LookValues, origins: Record<string, LookSource>) {
  expect.soft(effectiveLook(role, src), "panel values").toEqual(expected);
  expect.soft(lookSources(role, src), "local and grey inherited values").toEqual(origins);
}

const theme = {
  id: "sample", name: "Sample",
  roles: { brand_primary: "#357", accent: "#568", page_bg: "#fff", card: "#eee", text: "#222", success: "#070", error: "#900" },
  typography: { headline_font: "Inter", body_font: "Inter", base_px: 16 },
  controls: { field_height: "medium", button_size: "m", corners: "rounded" },
};

// Two separate saves through the real routes. Reload the database or theme store
// after each choice so a planned null that never clears storage cannot pass.
async function editor(scope: LookScope) {
  const db = seed();
  onTestFinished(() => db.close());
  await markNewerEngine(db, FUNNEL);
  const { store, kv } = makeKvStub();
  store.set(LEADGEN_THEMES_KV_KEY, JSON.stringify({ [theme.id]: theme }));
  const bindings = { ...env(db), CACHE: kv };
  const targetId = { theme: theme.id, funnel: FUNNEL, part: SEC.a }[scope];
  const part = scope === "part" ? { partType: card.type, partIndex: 0 } : undefined;
  if (part) {
    const node = { type: card.type, question_id: "panel", children: [
      { type: "QuestionHeadline", question_id: "title", props: { text: "Example" } },
    ] };
    db.prepare("UPDATE leadgen_sections SET content_json = ? WHERE public_id = ?")
      .run(JSON.stringify({ components: [node] }), SEC.a);
  }
  return async (changes: LookValues): Promise<Looks> => {
    const result = await saveLooks([{ scope, targetId, part, role: card.role, changes }], {
      scope, admin: ADMIN, fetch: async (url, init) => {
        const { pathname, search } = new URL(url);
        return admin.request(pathname + search, init, bindings);
      },
    });
    expect(result).toMatchObject({ ok: true, refused: [] });
    expect(result.written).toHaveLength(1);
    if (scope === "theme") return (await getThemeRecord(kv, targetId))!.looks!;
    if (scope === "funnel") {
      const row = db.prepare("SELECT theme_json FROM leadgen_funnels WHERE public_id = ?")
        .get(targetId) as { theme_json: string };
      return JSON.parse(row.theme_json).looks;
    }
    const row = db.prepare("SELECT content_json FROM leadgen_sections WHERE public_id = ?")
      .get(targetId) as { content_json: string };
    return JSON.parse(row.content_json).components[0].look;
  };
}

for (const scope of ["theme", "funnel", "part"] as const) {
  for (const [first, last] of [[large, none], [none, large]] as const) {
    for (const width of widths) {
      it(`save ${scope} ${first.name} then ${last.name}${width} keeps both and draws Large at that width`, async () => {
        const pick = await editor(scope);
        const untouched = width ? { ...first.values, ...at(first.values, otherWidth(width)) } : {};
        const initial = { ...untouched, ...at(first.values, width) };
        expect((await pick(initial))[card.role]).toEqual(initial);
        const stored = await pick(at(last.values, width));
        expect.soft(stored[card.role]).toEqual({ ...initial, ...at(last.values, width) });
        const levels = scope === "theme" ? { saved: stored } : scope === "funnel" ? { funnel: stored } : {};
        const node = scope === "part" ? { type: card.type, look: stored } : undefined;
        expectDrawing(drawing(levels, card.selector, width, node), large.css(width));
      });
    }
  }
}

const boundaries = [["theme", "funnel"], ["theme", "part"], ["funnel", "part"]] as const;

for (const [element, a, b] of pairs) {
  const { role, type, selector } = element;
  for (const [far, near] of boundaries) {
    for (const [loser, winner] of [[a, b], [b, a]] as const) {
      for (const width of widths) {
        it(`${near} ${winner.name} over ${far} ${loser.name}${width} · drawing and panel`, () => {
          const kept = width ? at(loser.values, otherWidth(width)) : {};
          const nearer = at(winner.values, width);
          const farther = { [role]: { ...at(loser.values, width), ...kept } };
          const levels = {
            saved: far === "theme" ? farther : undefined,
            funnel: near === "funnel" ? { [role]: nearer } : far === "funnel" ? farther : undefined,
          };
          const own = near === "part" ? { [role]: nearer } : undefined;
          const node = own ? nodesWithOldLooks([{ type, look: own }], levels)[0] : undefined;
          const inherited = element === card ? farther[role]! : kept;
          const expected = { ...inherited, ...nearer };
          const shared = mergeThemeLooks(levels.saved, levels.funnel);
          // The visitor's markup walk overlays the part on the shared look (serve.ts markupNodes).
          const merged = node ? mergeThemeLooks(shared, node.look) : shared;
          expect.soft(merged[role], "merged look").toEqual(expected);
          panel(role, { savedTheme: levels.saved, funnelTheme: levels.funnel, node: own, rows: MAP_ROWS },
            expected, { ...sources(inherited, { from: far }), ...sources(nearer, { from: near }) });
          // Live prefers the step in a merged page rule. A tagged part draws its own rule separately.
          const drawn = element === card && near === "funnel" ? large : winner;
          expectDrawing(drawing(levels, selector, width, node), drawn.css(width));
          if (width) expectDrawing(drawing(levels, selector, otherWidth(width), node), loser.css(otherWidth(width)));
        });
      }
    }
  }
}

it("a part draws its own blur while the page keeps the funnel step and theme offset", () => {
  const saved = { info_card: { "box.shadow.x": 8, "size.width": "70%" } };
  const funnel = { info_card: large.values };
  const node = { type: card.type, look: { info_card: { "box.shadow.blur": 6 } } };
  const expected = { ...saved.info_card, ...large.values, "box.shadow.blur": 6 };
  expect.soft(mergeThemeLooks(mergeThemeLooks(saved, funnel), node.look).info_card).toEqual(expected);
  panel(card.role, { savedTheme: saved, funnelTheme: funnel, node: node.look, rows: MAP_ROWS }, expected,
    { ...sources(saved.info_card, { from: "theme" }), ...sources(large.values, { from: "funnel" }),
      "box.shadow.blur": { from: "part" } });
  expectDrawing(drawing({ saved, funnel }, card.selector, ""), large.css(""));
  expectDrawing(drawing({ saved, funnel }, card.selector, "", node), "box-shadow:0px 0px 6px 0px currentColor");
});

it("S0 · the funnel's zero shadow leaves Large on the visitor pop-up", () => {
  const saved = { popup: large.values };
  const funnel = { popup: { ...none.values, "box.shadow.colour": "#000000" } };
  expectDrawing(drawing({ saved, funnel }, popup.selector, ""), large.css(""));
});

// Check each individual edit as well as the five-value None preset.
for (const [key, value] of [
  ["box.shadow.x", 3],
  ["box.shadow.y", 5],
  ["box.shadow.blur", 7],
  ["box.shadow.spread", 2],
  ["box.shadow.colour", "#012345"],
] as const) {
  it(`saving ${key} alone keeps the previous step visible`, async () => {
    const pick = await editor("funnel");
    expect((await pick(large.values))[card.role]).toEqual(large.values);
    const funnel = await pick({ [key]: value });
    expect.soft(funnel[card.role]).toEqual({ ...large.values, [key]: value });
    expectDrawing(drawing({ funnel }, card.selector, ""), large.css(""));
  });

  it(`a funnel's ${key} alone leaves the theme step visible`, () => {
    const saved = { popup: large.values };
    const values = { [key]: value };
    const funnel = { popup: values };
    const expected = { ...large.values, ...values };
    expect.soft(mergeThemeLooks(saved, funnel)).toEqual({ popup: expected });
    panel(popup.role, { savedTheme: saved, funnelTheme: funnel, rows: MAP_ROWS }, expected,
      { ...sources(large.values, { from: "theme" }), ...sources(values, { from: "funnel" }) });
    expectDrawing(drawing({ saved, funnel }, popup.selector, ""), large.css(""));
  });
}

describe("old fields at their own level", () => {
  for (const far of ["theme", "funnel"] as const) {
    it(`leaves part-card/style/shadow unlifted beside ${far} Large`, () => {
      const node = { type: card.type, props: { shadow: "none" } };
      const farther = { [card.role]: large.values };
      const levels = far === "theme" ? { saved: farther } : { funnel: farther };
      const [lifted] = nodesWithOldLooks<Node>([node], levels);
      expect.soft(lifted).toBe(node);
      expectDrawing(drawing(levels, card.selector, "", lifted), large.css(""));
      panel(card.role, { savedTheme: levels.saved, funnelTheme: levels.funnel, old: { part: { node } }, rows: MAP_ROWS },
        { ...large.values, ...none.values }, { ...sources(large.values, { from: far }),
          ...sources(none.values, { from: "old", level: "part", control: "part-card/style/shadow" }) });
    });
  }

  // The old field must become a real part rule when the page supplies only its partner.
  const oldParts = [
    {
      ...headline, node: { type: headline.type, props: { dyn: { title_appearance: { size_px: 20 } } } },
      control: "part-headline/style/exact-size", mine: exact, other: scale,
    },
    {
      role: "answer_text", selector: ".lg-card-title",
      node: { type: "MultiChoiceCardGroup", props: { choice_text: { size: "l" } } },
      control: "part-multi-select/style/answer-text-size", other: exact,
      mine: { name: "scale", values: { "text.scale": 1.1 }, css: () => "font-size:1.1rem" },
    },
    {
      ...card, node: { type: card.type, props: { dyn: { card_detail: { height_px: 90 } } } },
      control: "part-card/style/exact-height", mine: height, other: minimum,
    },
    {
      ...button, node: { type: button.type, design_overrides: { size: { height: "large" } } },
      control: "part-button/style/size", other: height,
      mine: { name: "minimum", values: { "size.min_height": 60 }, css: () => "min-height:60px" },
    },
  ] as const;
  for (const { node, role, selector, control, mine, other } of oldParts) {
    for (const far of ["theme", "funnel"] as const) {
      it(`lifts ${control} over ${far} ${other.name}`, () => {
        const farther = { [role]: other.values };
        const levels = far === "theme" ? { saved: farther } : { funnel: farther };
        const src = { savedTheme: levels.saved, funnelTheme: levels.funnel, old: { part: { node } }, rows: MAP_ROWS };
        const origin = { from: "old", level: "part", control } as const;
        const [lifted] = nodesWithOldLooks<Node>([node], levels);
        expect.soft(lifted?.look?.[role], "lifted choice").toEqual(mine.values);
        expectDrawing(drawing(levels, selector, "", lifted), mine.css(""));
        // The button preset also supplies sizing, even when only its minimum needs lifting.
        const values = role === "button" ? { ...mine.values, "size.box_sizing": "border" } : mine.values;
        panel(role, src, values, sources(values, origin));
      });
    }
  }

  it("lifts the TextBlock heading's own pixel size over a shared scale", () => {
    const node = { type: "TextBlock", props: { role: "heading", text: "Example", dyn: { text_look: { size_px: 20 } } } };
    const levels = { saved: { headline: scale.values } };
    const [lifted] = nodesWithOldLooks<Node>([node], levels);
    expect.soft(lifted?.look?.headline).toEqual(exact.values);
    expectDrawing(drawing(levels, "h2.lg-text-heading", "", lifted), "font-size:20px");
  });

  it("lifts the inline funnel button minimum over the saved exact height", () => {
    const saved = { button: height.values };
    const theme = { button_defaults: { min_height: "l" } };
    const funnel = funnelLooksWithOldFields(undefined, saved, theme, {});
    expect.soft(funnel?.button).toEqual({ "size.min_height": 60 });
    expectDrawing(drawing({ saved, funnel }, button.selector, ""), "min-height:60px");
  });

  it("leaves the funnel's old pop-up None unlifted beside the theme step", () => {
    const saved = { popup: large.values };
    const theme = { dyn: { popups: { shadow: "none" } } };
    const funnel = funnelLooksWithOldFields(undefined, saved, theme, {});
    expect.soft(funnel?.popup).toBeUndefined();
    expectDrawing(drawing({ saved, funnel }, popup.selector, ""), large.css(""));
  });

  it("leaves an old funnel shadow step unlifted beside the theme's five numbers", () => {
    // Supply the Soft → md option through the public row parameter.
    const row = MAP_ROWS.find(r => r.control === "theme-popups/pop-up-frame/shadow")!;
    const rows = [{ ...row, look: [...row.look, "box.shadow.step"],
      options: { ...row.options, soft: { "box.shadow.step": "md" } } }];
    const saved = { popup: none.values };
    const theme = { dyn: { popups: { shadow: "soft" } } };
    const funnel = funnelLooksWithOldFields(undefined, saved, theme, {}, rows);
    expect.soft(funnel?.popup).toBeUndefined();
    panel(popup.role, { savedTheme: saved, old: { funnel: { theme } }, rows }, { ...none.values, "box.shadow.step": "md" },
      { ...sources(none.values, { from: "theme" }), "box.shadow.step": { from: "old", level: "funnel", control: row.control } });
    expectDrawing(drawing({ saved, funnel }, popup.selector, ""), none.css(""));
  });
});

// Imported combinations that a fresh save would prune. Read the visitor's
// actual sheet and the tag the server put on this part after lifting old fields.
async function visitor(node: object, saved: Looks, funnel?: object) {
  const db = seed();
  onTestFinished(() => db.close());
  addSite(db, "visitor", "Example", "finance");
  db.prepare("INSERT INTO domains (site_id, hostname, status) VALUES ('visitor', 'visitor.example', 'active')").run();
  db.prepare("INSERT INTO leadgen_site_quotes (site_id, quote_id, enabled) VALUES ('visitor', 61, 1)").run();
  db.prepare("UPDATE leadgen_sections SET content_json = ? WHERE public_id = ?")
    .run(JSON.stringify({ components: [node] }), SEC.a);
  db.prepare("UPDATE leadgen_funnels SET theme_json = ? WHERE public_id = ?")
    .run(JSON.stringify({ theme_id: "sample", looks: funnel }), FUNNEL);
  await markNewerEngine(db, FUNNEL);
  const { store, kv } = makeKvStub();
  store.set(LEADGEN_THEMES_KV_KEY, JSON.stringify({ sample: { ...theme, looks: saved } }));
  const { ctx, promises } = ctxCapture();
  const response = await leadgenPublicRouter.request("https://visitor.example/lg", { headers: { Cookie: "ko_sid=test" } },
    { ...env(db), CACHE: kv, EDGE_INNER: "1" }, ctx);
  await Promise.all(promises);
  expect(response.status).toBe(200);
  const page = parseHtml(await response.text());
  const css = page.querySelector("#lg-dyn-theme")!.textContent;
  function partRules(selector: string) {
    const id = page.querySelector(selector)!.closest("[data-lg-look]")!.getAttribute("data-lg-look");
    const tagged = selector + `[data-lg-look="${id}"]`;
    return [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)]
      .filter(([, selectors]) => selectors!.includes(tagged))
      .flatMap(([, , body]) => body!.split(";"));
  }
  function shared(selector: string) {
    expect(page.querySelector(selector), selector).toBeTruthy();
    return [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)]
      .filter(([, selectors]) => selectors === LOOK_SCOPE + " " + selector)
      .flatMap(([, , body]) => body!.split(";"));
  }
  return { css, partRules, shared };
}

it("m-5 · headline's own scale beats its old 20px with a theme scale", async () => {
  const node = { ...makePart("part-headline", 1), props: { dyn: { title_appearance: { size_px: 20 } } },
    look: { headline: { "text.scale": 1.5 } } };
  const { partRules, shared } = await visitor(node, { headline: scale.values });
  expect(shared(headline.selector)).toContain(scale.css("") + "!important");
  const size = design.headline.fontSizeDesktop.replace(/^[\d.]+/, n => String(Number(n) * 1.5));
  const rules = partRules(headline.selector);
  expect(rules).toContain("font-size:" + size + "!important");
  expect(rules).not.toContain("font-size:20px!important");
});

it("m-5 · button's own 44px beats its old Large minimum with a theme height", async () => {
  const node = { ...makePart("part-button", 1), design_overrides: { size: { height: "large" } },
    look: { button: { "size.height": "44px" } } };
  const { partRules, shared } = await visitor(node, { button: height.values });
  expect(shared(button.selector)).toContain("height:90px!important");
  const rules = partRules(button.selector);
  expect(rules).toContain("height:44px!important");
  expect(rules).not.toContainEqual(expect.stringMatching(/^min-height:/));
});

for (const value of [null, "junk"]) {
  it(`m-6 · funnel shadow offset ${value} leaves the theme's Large card shadow`, async () => {
    const node = { ...makePart("part-card", 1), children: [makePart("part-headline", 2)] };
    const { shared } = await visitor(node, { info_card: large.values }, { info_card: { "box.shadow.y": value } });
    expect(shared(card.selector)).toContain(large.css("") + "!important");
  });

  it(`m-6 · funnel scale ${value} leaves the theme's 40px headline`, async () => {
    const { shared } = await visitor(makePart("part-headline", 1), { headline: { "text.size": 40 } },
      { headline: { "text.scale": value } });
    expect(shared(headline.selector)).toContain("font-size:40px!important");
  });
}

it("B2 · the exact field height keeps its own zero minimum companion", async () => {
  const node = { ...makePart("part-free-text", 1), props: { dyn: { field_appearance: { box_height: 56 } } } };
  const saved = { input: minimum.values };
  const { partRules, shared } = await visitor(node, saved);
  expect(shared(".lg-input")).toContain("min-height:120px!important");
  const rules = partRules(".lg-input");
  expect(rules).toContain("height:56px!important");
  expect(rules).toContainEqual(expect.stringMatching(/^min-height:0(?:px)?!important$/));
  // A reset in the part sheet can mask a lost companion in the panel.
  const src = { savedTheme: saved, old: { part: { node } }, rows: MAP_ROWS };
  expect(effectiveLook("input", src)).toMatchObject({ "size.height": "56px", "size.min_height": 0 });
});

it("B7 · a funnel base scale preserves the theme's phone-only exact headline size", async () => {
  const saved = { headline: { "text.size": 28, "text.size@phone": 40 } };
  const { css } = await visitor(makePart("part-headline", 1), saved, { headline: scale.values });
  const selector = LOOK_SCOPE + " " + headline.selector;
  expect(css.includes(selector + "{" + scale.css("") + "!important}")).toBe(true);
  const phone = `@container lg-page (max-width: ${bp.mobileMax}){`;
  expect(css.includes(phone + selector + "{font-size:40px!important}")).toBe(true);
});

describe("controls", () => {
  for (const [{ role, selector, type }, a, b] of pairs) {
    for (const choice of [a, b]) {
      it(`${role} · ${choice.name} on one level alone`, () => {
        const only = { [role]: choice.values };
        for (const scope of ["theme", "funnel", "part"] as const) {
          const saved = scope === "theme" ? only : undefined;
          const funnel = scope === "funnel" ? only : undefined;
          const node = scope === "part" ? { type, look: only } : undefined;
          panel(role, { savedTheme: saved, funnelTheme: funnel, node: node?.look, rows: MAP_ROWS },
            choice.values, sources(choice.values, { from: scope }));
          expectDrawing(drawing({ saved, funnel }, selector, "", node), choice.css(""));
        }
      });

      it(`${role} · nearer levels leave inherited ${choice.name} alone when editing width`, () => {
        const saved = { [role]: choice.values };
        const funnel = { [role]: { "size.width": "70%" } };
        const node = { type, look: { [role]: { "size.width": "80%" } } };
        panel(role, { savedTheme: saved, funnelTheme: funnel, node: node.look, rows: MAP_ROWS },
          { ...choice.values, "size.width": "80%" },
          { ...sources(choice.values, { from: "theme" }), "size.width": { from: "part" } });
        const rules = drawing({ saved, funnel }, selector, "", node);
        expectDrawing(rules, choice.css(""));
        expect(rules.width).toBe("80%");
      });
    }

    it(`${role} · neither side set adds no declarations or inherited values`, () => {
      panel(role, { rows: MAP_ROWS }, {}, {});
      expect(drawing({}, selector, "")).toEqual({});
    });
  }

  it("unrelated edits draw byte-identical visitor CSS across the theme and funnel", () => {
    const saved = { headline: { "text.weight": 600 }, info_card: { "size.width": "80%" } };
    const funnel = { headline: { "text.align": "center" }, info_card: { "size.width@phone": "95%" } };
    const expected = lookCss(LOOK_SCOPE, {
      headline: { "text.weight": 600, "text.align": "center" },
      info_card: { "size.width": "80%", "size.width@phone": "95%" },
    }, bp, { design });
    expect(expected).toContain("h1.lg-headline{font-weight:600!important;text-align:center!important}");
    expect(expected).toContain(".lg-card-panel{width:95%!important}");
    expect(themeLookSheet(LOOK_SCOPE, { saved, funnel }, bp, { design })).toBe(expected);
  });

  it("an old field stays in place with no partner on the page", () => {
    const levels = { saved: { info_card: { "size.width": "80%" } } };
    const nodes = [{ type: card.type, props: { shadow: "none" } }];
    expect(nodesWithOldLooks(nodes, levels)).toBe(nodes);
    expect(partLookSheet(LOOK_SCOPE, nodes, bp, { design, levels })).toBe("");
  });
});
