// S0, 24 December (rows 3845, 3847, 3850): a screen's own Background (Flow > Screen look) was drawn for visitors only.
// Expected = the visitor's page. A screen that stores none keeps the funnel's background beside it.
import { existsSync } from "node:fs";
import { chromium } from "playwright";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { next, startBoth, text, WIDTHS, type Both, type Obj, type Where } from "./helpers/dyn-look-editor-page";
import { SEC } from "./helpers/dyn-look-s6-apply";
import { call } from "./helpers/x06-a2-sqlite";

const PLACES: readonly Where[] = ["canvas", "preview", "other screen"];
const KINDS: readonly (readonly [string, Obj])[] = [
  ["a colour of its own", { background: "role", background_role: "own_abcdef" }],
  ["a theme colour", { background: "role", background_role: "accent" }],
  ["a picture", { background: "image", background_media: "2026/12/cover.webp" }],
];
const read = (id: string) => {
  const d = (globalThis as any).document, style = (globalThis as any).getComputedStyle;
  const layers = [...d.querySelectorAll('[data-frame-region="background"]')] as any[];
  if (!d.querySelector(`[data-lg-section-id="${id}"]`)?.getClientRects().length || layers.length !== 1) return null;
  const s = style(layers[0]);
  return { colour: s.backgroundColor, picture: (s.backgroundImage.match(/\/media\/[^")]+/) ?? ["none"])[0], size: s.backgroundSize };
};

describe.skipIf(!existsSync(chromium.executablePath()))("a screen's own background in the editor", { timeout: 120_000 }, () => {
  let both: Both;
  const store = async (look: Obj, more: Obj[] = []) => {
    const res = await call(both.db, "PUT", "/api/admin/leadgen/dyn/l12/flow?quote_id=61", { v: 1, screens: [{ section: SEC.a, ...look }, ...more] });
    expect(res.status, JSON.stringify(res.json)).toBe(200);
  };
  beforeAll(async () => {
    both = await startBoth();
    const frame = await call(both.db, "PUT", "/api/admin/leadgen/funnels/lgf_00000000000000000000000061/frame", { frame_config_json: {
      version: 1, template: "centered", section_slot: { card: "card", max_width_px: 430 }, background: { role: "surface_wash", style: "flat" } } });
    expect(frame.status, JSON.stringify(frame.json)).toBe(200);
    await both.show([text("q_bg", "A screen with a background"), next()]);
  }, 120_000);
  afterAll(async () => { await both?.stop(); });

  describe.each(KINDS)("%s", (kind, look) => {
    it.each(WIDTHS)("canvas, Preview and another screen draw it as the page, %i", async width => {
      await store({ report_name: "First" });
      const plain = await both.measure("page", width, read, SEC.a as string);
      await store(look);
      const page = await both.measure("page", width, read, SEC.a as string);
      expect(page, "the page itself shows it").not.toEqual(plain);
      const seen: Obj = {};
      for (const where of PLACES) seen[where] = await both.measure(where, width, read, SEC.a as string).catch(e => String(e).slice(0, 160));
      console.log("SCREEN BACKGROUND", kind, width, JSON.stringify({ plain, page, seen }));
      for (const where of PLACES) expect.soft(seen[where], where).toEqual(page);
    });
  });

  it.each(WIDTHS)("a screen without one keeps the funnel's, while another screen has its own, %i", async width => {
    await store({ report_name: "First" }, [{ section: SEC.b, background: "role", background_role: "own_abcdef" }]);
    const page = await both.measure("page", width, read, SEC.a as string);
    for (const where of PLACES) expect.soft(await both.measure(where, width, read, SEC.a as string), where).toEqual(page);
  });
});
