// T355.1-5: an image saved before draws the same bytes, also after another Save in Templates; a new choice alone draws anew.
import { describe, expect, it } from "vitest";
import { renderQuoteFrame } from "../src/public/leadgen/designs/frame";
import { effectiveFrame } from "../src/public/leadgen/designs/frames";
import { resolveTokens } from "../src/public/leadgen/designs/theme";
import { defaultFunnelDesign } from "../src/public/leadgen/designs/default-funnel/tokens";
import { PICTURE, WIDTHS, addImage, control, enter, footerOn, frameOf, inWorld, open, pick, press, put, save, shoot, visit, visitorPage, type World } from "./helpers/dyn-t355-1";
const LONG = "A caption that goes on and on about the house in the picture, its roof and its garden. ".repeat(4).trim();
const image = (id: string, more: object) => ({ id, alt: id, url: PICTURE, slot: "above_section", size: "m", ...more });
const OLD = [image("a", { align: "left", tooltip: "Short" }), image("b", { align: "right", tooltip: LONG }), image("c", {}), image("d", { align: "center", slot: "below_footer" })];
const html = async (w: World) => { await visit(w); return visitorPage(w).evaluate(`[...document.querySelectorAll("#lg-funnel-root [data-frame-region=image]")].map(e => e.outerHTML + JSON.stringify(e.querySelector("img").getBoundingClientRect())).join("\\n") + [...document.querySelectorAll("#lg-funnel-root > style")].map(e => e.textContent).join("\\n")`) as Promise<string>; };
const images = (w: World) => (w.row().frame as any).images;

describe("the drawing alone", () => {
  it("rules and classes stand only where a new choice asks for them", () => {
    const draw = (list: object[]) => { const { frame, problems } = effectiveFrame("centered", { images: list } as never); expect(problems).toEqual([]); return renderQuoteFrame(INPUT(frame) as never); };
    const old = draw(OLD); expect(old).not.toMatch(/lg-frame-image--(at|tip)-/); expect(old).toContain("lg-frame-el--align-left");
    expect(draw([image("a", { align: "at_left" })])).toContain(".lg-frame-image--at-left{text-align:left}");
    expect(draw([image("a", { align: "left", tooltip: LONG, tooltip_wrap: true })])).toContain("white-space:normal");
  });
});
const INPUT = (frame: unknown) => ({ root: { funnelId: "f", funnelVariantId: "v", quoteId: "q", contentVersion: 1 }, frame, effectiveTokens: resolveTokens(defaultFunnelDesign), siteBranding: null, sectionsHtml: "<section></section>", bannersMountHtml: "", sectionCount: 2 });

for (const width of WIDTHS) describe(`${width}px`, () => {
  it(`T355.1-5 ${width} four old images keep bytes and store through another Save and an edit of one of them`, { timeout: 200_000 }, () => inWorld(width, {}, async w => {
    await addImage(w); await footerOn(w); const frame = w.row().frame as any; frame.images = OLD; w.kit.database.prepare("UPDATE leadgen_funnels SET frame_config_json = ? WHERE public_id = ?").run(JSON.stringify(frame), w.funnel);
    await enter(w); const was = await html(w); await open(w, "Footer"); await press(w, await control(w.page, /underline/i, /switch/)); await save(w);
    expect(images(w)).toEqual(OLD); expect(await html(w)).toBe(was);
    await open(w, "Images"); await put(w, await control(w.page, /description/i, /^text$/), "Another word"); await save(w);
    expect(images(w)).toEqual([{ ...OLD[0], alt: "Another word" }, ...OLD.slice(1)]); expect((await html(w)).replaceAll("Another word", "a")).toBe(was);
  }));
  it(`T355.1-5 ${width} a new long caption is read whole on hover and focus, at each side`, { timeout: 200_000 }, () => inWorld(width, {}, async w => {
    await addImage(w); await footerOn(w); await open(w, "Images"); await put(w, await control(w.page, /caption/i, /^text$/), LONG); const out: unknown[] = [];
    for (const side of ["Centre", "Left", "Right", "Below the footer"]) {
      await pick(w, await control(w.page, side.startsWith("Below") ? /^Where$/ : /^Alignment$/, /choice|list|colour/), new RegExp(`^${side}$`)); await save(w); await visit(w);
      for (const [who, f] of [["visitor", visitorPage(w)], ["preview", await frameOf(w)]] as const) for (const way of ["hover", "focus"] as const) {
        if (who === "preview" && way === "hover" && width > 800) continue; // Desktop is drawn smaller there: the test's mouse misses it.
        await f.locator(".lg-frame-image-wrap")[way](); await w.page.waitForTimeout(300);
        const r = await f.evaluate(`(() => { const e = document.querySelector(".lg-frame-image-tip"), r = e.getBoundingClientRect(), W = document.documentElement.clientWidth, i = document.querySelector(".lg-frame-image-img").getBoundingClientRect(); e.style.pointerEvents = "auto"; const top = [[r.left + 9, r.top + 5], [r.right - 9, r.bottom - 5]].filter(([, y]) => y < innerHeight).every(([x, y]) => e.contains(document.elementFromPoint(x, y))); e.style.pointerEvents = ""; return { shown: getComputedStyle(e).opacity, inside: r.left >= 0 && r.right <= W && r.top + scrollY >= 0, top, over: document.documentElement.scrollWidth - W, cut: e.scrollWidth > e.clientWidth + 1, tip: [r.left, r.top, r.width, r.height].map(Math.round), img: [i.left, i.top].map(Math.round) }; })()`) as any;
        process.stdout.write(`[own] ${width} ${side} ${who} ${way} ${JSON.stringify(r)}\n`); if (r.shown !== "1" || !r.inside || !r.top || r.over > 0 || r.cut) out.push([side, who, way, r]);
      }
      await visitorPage(w).locator(".lg-frame-image-wrap").hover(); await visitorPage(w).waitForTimeout(300); await shoot(w, `own-caption-${side.toLowerCase().replaceAll(" ", "-")}`);
    }
    expect(out).toEqual([]);
  }));
});
