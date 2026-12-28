// T355.1-1: a colour picked for the page in Templates is drawn on phones too. One saved before draws the same bytes as
// on 44786ac7a, also after another Save in Templates.
import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { dynFrameCss } from "../src/public/leadgen/designs/dyn-frame";
import { renderQuoteFrame } from "../src/public/leadgen/designs/frame";
import { effectiveFrame, validateFrameConfig } from "../src/public/leadgen/designs/frames";
import { resolveTokens } from "../src/public/leadgen/designs/theme";
import { dynThemeCss } from "../src/public/leadgen/designs/theme-dyn";
import { defaultFunnelDesign } from "../src/public/leadgen/designs/default-funnel/tokens";
import { FUNNEL_TOKEN_ROLES } from "../src/public/leadgen/designs/colour";
import { OWN, OWN_RGB, SETTINGS, WIDTHS, choose, control, enter, footerOn, inWorld, look, open, press, save, shoot, visit, visitorPage, type World } from "./helpers/dyn-t355-1";
const COLOUR = SETTINGS[0]!, OLD = ["accent", "own_3a7bd5"], CLEAR = "rgba(0, 0, 0, 0)";
const tokens = resolveTokens(defaultFunnelDesign);
const draw = (background: object, more: object = {}) => {
  const { frame, problems } = effectiveFrame("centered", { background, ...more } as never); expect(problems).toEqual([]);
  return renderQuoteFrame({ root: { funnelId: "f", funnelVariantId: "v", quoteId: "q", contentVersion: 1 }, frame, effectiveTokens: tokens, siteBranding: null, sectionsHtml: "<section></section>", bannersMountHtml: "", sectionCount: 2 } as never) +
    dynFrameCss(frame, defaultFunnelDesign.breakpoints, tokens.design) + dynThemeCss(null, { ...tokens.roles, page_background: "#101010" }, undefined, undefined, frame);
};
const FRAMES = [{}, { mobile: { side_margin_px: 16 } }, { section_slot: { card: "card", max_width_px: 430 } }, { section_slot: { card: "bare" } }, { back: { style: "chevron", position: "in_card" } }];
const NONE = '[data-frame-region="background"]{background:none}';

describe("the drawing alone", () => {
  it("every role saved before draws the bytes of 44786ac7a", () => {
    const all = [...FUNNEL_TOKEN_ROLES, "own_3a7bd5"].flatMap(role => ["flat", "brand", "brand_gradient"].flatMap(style => FRAMES.map(more => draw({ role, style }, more)))).join("\n");
    expect(createHash("sha256").update(all).digest("hex").slice(0, 16) + " " + all.length).toBe("d64eae9953f5142e 1579392");
  });
  it("a new pick differs from it by the phone rule alone, and Brand and a gradient by nothing", () => {
    for (const role of OLD) {
      expect(draw({ role, style: "flat" })).toContain(NONE); expect(draw({ role: "phone_" + role, style: "flat" })).not.toContain(NONE);
      for (const style of ["brand", "brand_gradient"]) expect(draw({ role: "phone_" + role, style })).toBe(draw({ role, style }));
    }
    for (const role of ["phone_", "phone_nothing", "phone_phone_accent", "phone_own_12"]) expect(validateFrameConfig({ version: 1, template: "centered", background: { role } } as never).problems).toHaveLength(1);
  });
});

const role = (w: World) => (w.row().frame as any).background?.role;
const layer = async (w: World) => { await visit(w); return visitorPage(w).evaluate(`(() => { const e = document.querySelector("[data-frame-region=background]"); return e.outerHTML + getComputedStyle(e).backgroundColor + [...document.querySelectorAll("style")].map(s => s.textContent).filter(t => t.includes("data-frame-region=\\"background\\"")).join("\\n"); })()`) as Promise<string>; };
const seen = async (w: World) => { const s = await look(w, COLOUR); return [s.panel, s.canvas.bg, s.visitor.bg]; };

for (const width of WIDTHS) describe(`${width}px`, () => {
  it(`T355.1-6 ${width} a colour saved before keeps bytes and store through a Save of Footer; a new pick is drawn; the theme's leaves nothing`, { timeout: 270_000 }, () => inWorld(width, {}, async w => {
    await footerOn(w); await open(w, "Background"); const plain = await layer(w), before = await seen(w), store = JSON.stringify(w.row().frame);
    for (const old of OLD) {
      const frame = w.row().frame as any; frame.background = { ...frame.background, role: old };
      w.kit.database.prepare("UPDATE leadgen_funnels SET frame_config_json = ? WHERE public_id = ?").run(JSON.stringify(frame), w.funnel);
      await enter(w); const was = await layer(w); await open(w, "Background"); const shown = await seen(w);
      expect(shown[0]).toBe(old === "accent" ? "Accent" : OWN); if (width === 390) expect(shown.slice(1)).toEqual([CLEAR, CLEAR]);
      await open(w, "Footer"); await press(w, await control(w.page, /underline/i, /switch/)); await save(w);
      expect(role(w)).toBe(old); expect(await layer(w)).toBe(was);
    }
    await open(w, "Background");
    for (const [option, kept] of [["Accent", "phone_accent"], [OWN, "phone_own_3a7bd5"]] as const) {
      await choose(w, COLOUR, option); await save(w); expect(role(w)).toBe(kept); const now = await seen(w);
      process.stdout.write(`[phone] ${width} ${option} ${JSON.stringify(now)}\n`);
      expect(now[0]!.toLowerCase()).toBe(option.toLowerCase()); expect(now[1]).toBe(now[2]); expect(now[2]).not.toBe(CLEAR); if (option === OWN) expect(now[2]).toBe(OWN_RGB);
      await shoot(w, "phone-" + option.replace("#", "own-").toLowerCase());
    }
    // A screen's own background still wins.
    const section = await visitorPage(w).evaluate(`[...document.querySelectorAll("[data-lg-section-id]")].find(e => e.checkVisibility()).dataset.lgSectionId`), id = (w.kit.database.prepare("SELECT id FROM leadgen_quotes WHERE public_id = ?").get(w.quote) as any).id;
    const flow = (screens: object[]) => w.page.evaluate(([url, body]) => fetch(url!, { method: "PUT", headers: { "content-type": "application/json" }, body }).then(r => r.status), [`/api/admin/leadgen/dyn/l12/flow?quote_id=${id}`, JSON.stringify({ v: 1, screens })]);
    expect(await flow([{ section, background: "role", background_role: "own_abcdef" }])).toBe(200); expect((await visit(w)).bg).toBe("rgb(171, 205, 239)"); expect(await flow([])).toBe(200);
    await choose(w, COLOUR, "Theme: Page"); await save(w); expect(role(w)).toBeUndefined(); expect((await seen(w)).slice(1)).toEqual(before.slice(1)); expect(await layer(w)).toBe(plain);
    process.stdout.write(`[phone] ${width} store ${store} / ${JSON.stringify(w.row().frame)}\n`);
  }));
});
