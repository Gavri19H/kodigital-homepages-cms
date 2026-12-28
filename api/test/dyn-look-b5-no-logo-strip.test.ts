// B5, S0's ruling on the "No logo" hint (REQUESTS 3119): "the strip may lie over the preview or outside it, but take no height
// in it". The visitor's page draws nothing there (fbc-6a-03-logo-chip.test.ts), so with
// the hint every part has to stand exactly where it stands without it.
import type { Frame } from "playwright";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import "../src/admin/leadgen/inspector/binder"; // before the helpers, or the theme editor misses its groups
import { startEditor, type Editor, type Obj } from "./helpers/dyn-look-p05-editor";

const HINT = ".lg-frame-logo-fallback";
const LINK = ".lg-frame-logo-fallback-link";

describe("the 'No logo' hint in the section editor", () => {
  let editor: Editor, stored: Obj;
  const frame = (header: Obj, more: Obj = {}) => {
    const next = { ...stored, ...more, header: { ...stored.header, logo_source: "site", logo_media_id: null, brand_name_mode: "none", brand_name: null, row_height_px: null, ...header } };
    for (const [key, value] of Object.entries(next.header)) if (value === null) delete next.header[key];
    editor.db.prepare("UPDATE leadgen_funnels SET frame_config_json = ?").run(JSON.stringify(next));
  };
  beforeAll(async () => {
    editor = await startEditor();
    editor.page.setDefaultTimeout(60_000);
    stored = JSON.parse((editor.db.prepare("SELECT frame_config_json AS f FROM leadgen_funnels").get() as Obj).f);
  }, 300_000);
  afterAll(async () => { await editor?.stop(); });

  it.each([
    ["on its own", "mobile", {}], ["on its own", "desktop", {}],
    ["beside the back arrow and the brand name", "mobile", { brand_name_mode: "show", brand_name: "Coverage desk" }, true],
    ["beside the back arrow and the brand name", "desktop", { brand_name_mode: "show", brand_name: "Coverage desk" }, true],
    ["beside the brand name", "mobile", { brand_name_mode: "show", brand_name: "Coverage desk" }],
    ["beside the brand name", "desktop", { brand_name_mode: "show", brand_name: "Coverage desk" }],
  ])("%s, %s: T118 hides the hint, and the screen stands as it does without it", async (_name, device, header, back = false) => {
    frame(header, back ? { back: { ...stored.back, position: "in_header" } } : {});
    await editor.open("part-text", 1280);
    await editor.page.locator(`[data-canvas-viewport="${device}"]`).first().evaluate(el => (el as unknown as { click(): void }).click());
    const canvas = await (await editor.page.waitForSelector("#lg-studio-canvas-frame")).contentFrame() as Frame;
    await expect.poll(() => canvas.evaluate(selector => !!(globalThis as any).document.querySelector(selector), HINT)).toBe(true);
    await editor.page.waitForTimeout(1500); // the editor draws again after the button
    const seen = await canvas.evaluate(([hint, link]) => {
      const d = (globalThis as any).document;
      const boxes = () => [...d.querySelectorAll("[data-question-id],[data-frame-region='progress'],.lg-frame-brand-name")]
        .filter((el: any) => el.getClientRects().length).map((el: any) => { const r = el.getBoundingClientRect(); return [Math.round(r.left), Math.round(r.top), Math.round(r.width), Math.round(r.height)].join(" "); });
      const rect = (el: any) => el.getBoundingClientRect(), hints = [hint, link].map(s => d.querySelector(s)).filter(Boolean).map(rect);
      const hit = (a: any, b: any) => a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1;
      const kept = [...d.querySelectorAll(".lg-frame-brand-name,.lg-frame-back")].filter((el: any) => el.getClientRects().length);
      const covers = kept.filter((el: any) => hints.some(h => hit(h, rect(el)))).map((el: any) => el.className), own = hints.length === 2 && hit(hints[0], hints[1]);
      const shown = hints.some(box => box.width > 0 || box.height > 0), withHint = boxes(), kinds = kept.map((el: any) => el.classList.contains("lg-frame-back") ? "back" : "brand").sort();
      for (const el of d.querySelectorAll(`.lg-header-inner>div:has(>${hint}),${hint},${link}`)) el.remove();
      return { shown, covers, own, kinds, withHint, without: boxes() };
    }, [HINT, LINK]);
    expect(seen.shown, "T118 hides the hint and its link").toBe(false);
    expect(seen.covers, "what the hint or its link lies on").toEqual([]);
    expect(seen.own, "the link lies on the hint").toBe(false);
    // Back may stand in its own row too; what this case put into the header has to be there.
    expect(seen.kinds).toEqual(expect.arrayContaining([...(back ? ["back"] : []), ...((header as Obj).brand_name ? ["brand"] : [])]));
    expect(seen.without.length).toBeGreaterThan(0);
    expect(seen.withHint).toEqual(seen.without);
  }, 180_000);

  it("a funnel without a theme: its page draws nothing there either, so the hint lies over the preview too", async () => {
    frame({});
    const section = JSON.parse((await editor.call("GET", `/sections/${editor.ids.sections["part-text"]}`)).text);
    const funnel = editor.db.prepare("SELECT public_id, theme_json FROM leadgen_funnels").get() as Obj;
    const css = async () => JSON.parse((await editor.call("POST", "/sections/preview", { content_json: section.content_json, headline: "Hi", viewport: "mobile",
      match_live: true, frame_context: { funnel_public_id: funnel.public_id } })).text).preview.css as string;
    expect(await css()).toMatch(/lg-frame-logo-fallback[^{}]*\{position:absolute/);
    editor.db.prepare("UPDATE leadgen_funnels SET theme_json = NULL").run();
    expect(await css()).toMatch(/lg-frame-logo-fallback[^{}]*\{position:absolute/);
    editor.db.prepare("UPDATE leadgen_funnels SET theme_json = ?").run(funnel.theme_json);
  });
});
