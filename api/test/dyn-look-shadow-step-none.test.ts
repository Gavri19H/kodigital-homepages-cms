// REQUESTS 2319 (S0): the theme shadow step and the five shadow numbers are one value. The nearer level wins as a whole,
// and a save keeps only the last pick. The same holds for the pairs already listed (size and scale, height and least height).
import { describe, expect, it, onTestFinished } from "vitest";
import { defaultFunnelDesign } from "../src/public/leadgen/designs/default-funnel/tokens";
import { lookCss, mergeThemeLooks } from "../src/public/leadgen/look/css";
import { MAP_ROWS } from "../src/public/leadgen/look/map/index";
import { nodesWithOldLooks } from "../src/public/leadgen/look/precedence";
import { effectiveLook, lookSources } from "../src/public/leadgen/look/project";
import { saveLooks } from "../src/public/leadgen/look/save";
import type { Looks } from "../src/public/leadgen/look/shape";
import { makePart } from "./helpers/dyn-look-check7-inputs";
import { markNewerEngine } from "./helpers/dyn-look-engine-marker";
import { ADMIN, FUNNEL, SEC, routerFetch, seed } from "./helpers/dyn-look-s6-apply";

const NONE = { "box.shadow.x": 0, "box.shadow.y": 0, "box.shadow.blur": 0, "box.shadow.spread": 0 };
const LARGE = { "box.shadow.step": "lg" };
const NO_COLOUR = { ...NONE, "box.shadow.colour": "#00000000" };
// A card's own Large: the fixed size its old Shadow draws, whatever the theme's Shadows setting says (S0 row 3356).
const CARD_LARGE = { ...NONE, "box.shadow.y": 8, "box.shadow.blur": 24, "box.shadow.colour": "#1B3A5C14" };
const drawn = (looks: Looks) => lookCss(".x", looks, { phone: 767, desktop: 1024 } as never);

describe("the funnel's own pick over the saved theme", () => {
  it("None removes the theme's large shadow", () => {
    const looks = mergeThemeLooks({ popup: { ...LARGE, "box.fill.colour": "#112233" } }, { popup: NONE });
    expect(looks.popup).toEqual({ ...NONE, "box.fill.colour": "#112233" });
    expect(drawn(looks)).not.toContain("--lg-shadow-lg");
    expect(drawn(looks)).toMatch(/box-shadow:0(px)? 0(px)? 0(px)? 0(px)?/);
  });
  it("Large replaces the theme's own numbers", () => {
    const looks = mergeThemeLooks({ popup: NO_COLOUR }, { popup: LARGE });
    expect(looks.popup).toEqual(LARGE);
    expect(drawn(looks)).toContain("var(--lg-shadow-lg)");
  });
  it("a pick on one element or one width leaves the others alone", () => {
    const looks = mergeThemeLooks({ popup: { ...LARGE, "box.shadow.step@phone": "sm" }, info_card: LARGE }, { popup: NONE });
    expect(looks.popup).toEqual({ ...NONE, "box.shadow.step@phone": "sm" });
    expect(looks.info_card).toEqual(LARGE);
  });
  it.each([["text.size", 27, "text.scale", 1.1], ["size.height", "120px", "size.min_height", 96]])(
    "%s and %s: the nearer one stays alone, both ways", (a, av, b, bv) => {
      expect(mergeThemeLooks({ button: { [b]: bv } }, { button: { [a]: av } }).button).toEqual({ [a]: av });
      expect(mergeThemeLooks({ button: { [a]: av } }, { button: { [b]: bv } }).button).toEqual({ [b]: bv });
    });
});

describe("the panel's view", () => {
  it("shows the funnel's None, not the theme's step", () => {
    const src = { rows: [], savedTheme: { popup: LARGE }, funnelTheme: { popup: NONE } };
    expect(effectiveLook("popup", src)).toEqual(NONE);
    expect(Object.keys(lookSources("popup", src))).not.toContain("box.shadow.step");
  });
});

describe("a card's old setting over the theme", () => {
  const card = (shadow: string) => { const n = makePart("part-card", 1) as { props: object }; return { ...n, props: { ...n.props, shadow } }; };
  const look = (shadow: string, theme: object) =>
    (nodesWithOldLooks([card(shadow)], { saved: { info_card: theme } as Looks })[0] as { look?: Looks }).look?.info_card;
  it("None stays None when the theme says Large", () => expect(look("none", LARGE)).toEqual(NO_COLOUR));
  it("Large stays Large when the theme says None", () => expect(look("lg", NO_COLOUR)).toEqual(CARD_LARGE));
  it("Large stays the card's own Large when the theme says a step", () => expect(look("lg", { "box.shadow.step": "sm" })).toEqual(CARD_LARGE));
});

describe("a text part's own exact size over the theme's size step", () => {
  const text = (look?: object) => ({ type: "TextBlock", props: { role: "body", text: "Sample", dyn: { text_look: { size_px: 40 } } }, ...(look && { look }) });
  const lifted = (look: object | undefined, theme: object) =>
    (nodesWithOldLooks([text(look)], { saved: { body_text: theme } as Looks })[0] as { look?: Looks }).look?.body_text;
  it("40 px stays 40 px, over a step as over a size", () => {
    expect(lifted(undefined, { "text.size": 20 })).toEqual({ "text.size": 40 });
    expect(lifted(undefined, { "text.scale": 1.1 })).toEqual({ "text.size": 40 });
  });
  it("the part's own new step is not overruled by its old size", () =>
    expect(lifted({ body_text: { "text.scale": 1.2 } }, { "text.scale": 1.1 })).toEqual({ "text.scale": 1.2 }));
});

describe("saving a card's shadow in the editor", () => {
  it("keeps only the last pick: Large, None, Large", async () => {
    expect(MAP_ROWS.some(r => r.control === "part-card/style/shadow" && r.kind === "look")).toBe(true);
    const db = seed();
    onTestFinished(() => db.close());
    await markNewerEngine(db, FUNNEL);
    const node = makePart("part-card", 1) as { type: string };
    db.prepare("UPDATE leadgen_sections SET content_json = ? WHERE public_id = ?").run(JSON.stringify({ components: [node] }), SEC.a);
    const pick = async (value: string) => {
      const result = await saveLooks([{ scope: "part", targetId: SEC.a, part: { partType: node.type, partIndex: 0 },
        role: "info_card", changes: {}, control: { id: "part-card/style/shadow", value } }] as never,
      { scope: "part", admin: ADMIN, fetch: routerFetch(db) });
      expect(result).toMatchObject({ ok: true, refused: [] });
      const row = db.prepare("SELECT content_json FROM leadgen_sections WHERE public_id = ?").get(SEC.a) as { content_json: string };
      return JSON.parse(row.content_json).components[0].look.info_card;
    };
    expect(await pick("lg")).toEqual(CARD_LARGE);
    expect(await pick("none")).toEqual(NO_COLOUR);
    expect(await pick("lg")).toEqual(CARD_LARGE);
  });
});

describe("which Shadow choices follow the theme's Shadows setting", () => {
  const options = (control: string) => MAP_ROWS.find(r => r.control === control)!.options as Record<string, Record<string, unknown>>;
  /** "0 8px 24px rgba(27,58,92,.08)" as the five numbers of a look. */
  const numbers = (css: string) => {
    const [, y, blur, r, g, b, a] = css.match(/^0 (\d+)px (\d+)px rgba\((\d+),(\d+),(\d+),([.\d]+)\)$/)!;
    const hex = [Number(r), Number(g), Number(b), Math.round(Number(a) * 255)].map(n => n.toString(16).toUpperCase().padStart(2, "0")).join("");
    return { ...NONE, "box.shadow.y": Number(y), "box.shadow.blur": Number(blur), "box.shadow.colour": "#" + hex };
  };
  const { shadowSm, shadowMd, shadowLg, shadowXl } = defaultFunnelDesign.cardPanel;
  it("a Card part and a pinned bar keep the fixed sizes their old Shadow draws", () => {
    const { none: _c, ...card } = options("part-card/style/shadow"), { none: _b, ...bar } = options("part-sticky/style/shadow");
    expect(card).toEqual({ sm: numbers(shadowSm), md: numbers(shadowMd), lg: numbers(shadowLg), xl: numbers(shadowXl) });
    expect(bar).toEqual({ sm: numbers(shadowSm) });
  });
  it("a pop-up follows the theme", () =>
    expect(options("theme-popups/pop-up-frame/shadow")).toMatchObject({ soft: { "box.shadow.step": "md" }, strong: { "box.shadow.step": "xl" } }));
});
