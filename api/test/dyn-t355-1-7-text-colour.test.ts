// T355.1-2: a theme colour picked for a Free text in Templates is drawn. One saved before draws the same bytes as on
// 44786ac7a, also after another Save in Templates.
import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { TEXT_COLOUR_SCRIPT } from "../src/admin/leadgen/quotes-tabs/element-panels";
import { renderQuoteFrame } from "../src/public/leadgen/designs/frame";
import { effectiveFrame, validateFrameConfig } from "../src/public/leadgen/designs/frames";
import { resolveTokens } from "../src/public/leadgen/designs/theme";
import { defaultFunnelDesign } from "../src/public/leadgen/designs/default-funnel/tokens";
import { FUNNEL_TOKEN_ROLES } from "../src/public/leadgen/designs/colour";
import { OWN, OWN_RGB, SETTINGS, THEME, WIDTHS, addText, choose, control, enter, footerOn, inWorld, look, open, press, save, shoot, visit, visitorPage, type World } from "./helpers/dyn-t355-1";
const COLOUR = SETTINGS[1]!, SIZE = SETTINGS[2]!, INK = "rgb(26, 31, 54)";
const BLOCKS = [{ type: "paragraph", text: "Words" }, { type: "heading", text: "Head", level: 2 }, { type: "list", style: "check", items: ["One"] }];
const config = (typography: object) => ({ free_text: [{ id: "t", slot: "above_section", blocks: BLOCKS, align: "left", typography }] });
const draw = (typography: object) => {
  const { frame, problems } = effectiveFrame("centered", config(typography) as never); expect(problems).toEqual([]);
  return renderQuoteFrame({ root: { funnelId: "f", funnelVariantId: "v", quoteId: "q", contentVersion: 1 }, frame, effectiveTokens: resolveTokens(defaultFunnelDesign), siteBranding: null, sectionsHtml: "<section></section>", bannersMountHtml: "", sectionCount: 2 } as never);
};

describe("the drawing alone", () => {
  it("every colour saved before draws the bytes of 44786ac7a", () => {
    const all = [...FUNNEL_TOKEN_ROLES, "own_3a7bd5"].flatMap(color => [{ color }, { color, size: "l" }, { color, align: "right" }].map(draw)).join("\n");
    expect(createHash("sha256").update(all).digest("hex").slice(0, 16) + " " + all.length).toBe("146804e4a7c3415e 108158");
  });
  it("a new pick adds the colour to that text alone; what is no theme colour is refused", () => {
    for (const role of FUNNEL_TOKEN_ROLES) expect(draw({ color: "drawn_" + role }).replace(` style="color:var(--lg-role-${role})"`, "").replace("color-drawn_", "color-")).toBe(draw({ color: role }));
    for (const color of ["drawn_", "drawn_nothing", "drawn_own_3a7bd5", "drawn_drawn_accent"]) expect(validateFrameConfig({ version: 1, template: "centered", ...config({ color }) } as never).problems).toHaveLength(1);
  });
  it("the panel gives back what was saved until another is picked", () => {
    const read = new Function(TEXT_COLOUR_SCRIPT + "; return textColour;")() as (s: object) => string, s = { value: "accent", elColour: ["accent", "accent"] };
    expect(read(s)).toBe("accent"); s.value = "error"; expect(read(s)).toBe("drawn_error"); expect(read(s)).toBe("drawn_error"); s.value = "accent"; expect(read(s)).toBe("drawn_accent");
    s.value = "own_3a7bd5"; expect(read(s)).toBe("own_3a7bd5"); s.value = ""; expect(read(s)).toBe(""); expect(read({ value: "" })).toBe("");
  });
});

const typo = (w: World) => (w.row().frame as any).free_text[0].typography;
const layer = async (w: World) => { await visit(w); return visitorPage(w).evaluate(`[...document.querySelectorAll("[data-frame-region=free_text]")].map(e => e.outerHTML + [e, ...e.querySelectorAll("*")].map(x => getComputedStyle(x).color)).join() + [...document.querySelectorAll("style")].map(s => s.textContent).join()`) as Promise<string>; };
const head = (w: World) => visitorPage(w).evaluate(`getComputedStyle(document.querySelector(".lg-frame-freetext-h")).color`);
const seen = async (w: World) => { const s = await look(w, COLOUR); return [s.panel, s.canvas.text, s.visitor.text]; };

for (const width of WIDTHS) describe(`${width}px`, () => {
  it(`T355.1-7 ${width} a colour saved before keeps bytes and store through other Saves; a new pick is drawn; Theme leaves nothing`, { timeout: 270_000 }, () => inWorld(width, {}, async w => {
    await addText(w); await footerOn(w);
    const put = (typography?: object) => { const frame = w.row().frame as any; frame.free_text[0].blocks = [frame.free_text[0].blocks[0], { type: "heading", text: "Head", level: 2 }]; if (typography) frame.free_text[0].typography = typography; else delete frame.free_text[0].typography;
      w.kit.database.prepare("UPDATE leadgen_funnels SET frame_config_json = ? WHERE public_id = ?").run(JSON.stringify(frame), w.funnel); };
    put(); await enter(w); await open(w, "Free text"); const plain = await layer(w), heading = await head(w);
    put({ color: "accent" }); await enter(w); const was = await layer(w); await open(w, "Free text"); expect(await seen(w)).toEqual(["Accent", INK, INK]);
    await open(w, "Footer"); await press(w, await control(w.page, /underline/i, /switch/)); await save(w); expect(typo(w)).toEqual({ color: "accent" }); expect(await layer(w)).toBe(was);
    // Another setting of the same text is saved: its colour stays as it was, too.
    await open(w, "Free text"); await choose(w, SIZE, "Large"); await save(w); expect(typo(w)).toEqual({ size: "l", color: "accent" }); expect((await seen(w)).slice(1)).toEqual([INK, INK]);
    await choose(w, SIZE, "Theme"); await save(w); expect(await layer(w)).toBe(was);
    for (const [option, kept, rgb] of [["Error", "drawn_error", THEME.Error], ["Accent", "drawn_accent", THEME.Accent], [OWN, "own_3a7bd5", OWN_RGB]] as const) {
      await choose(w, COLOUR, option); await save(w); expect(typo(w)).toEqual({ color: kept }); const now = await seen(w); process.stdout.write(`[text] ${width} ${option} ${JSON.stringify(now)}\n`);
      expect(now).toEqual([option, rgb, rgb]); expect(await head(w)).toBe(heading); await shoot(w, "text-" + option.replace("#", "own-").toLowerCase());
      await enter(w); await open(w, "Free text"); expect(await seen(w)).toEqual(now); expect(typo(w)).toEqual({ color: kept });
    }
    await choose(w, COLOUR, "Theme"); await save(w); expect(typo(w)).toBeUndefined(); expect(await layer(w)).toBe(plain);
  }));
});
