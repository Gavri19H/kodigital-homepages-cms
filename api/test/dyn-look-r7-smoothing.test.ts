// R7 (round 6, card 005; S0 option C: smoothing only): the look value text.smoothing ("auto" | "antialiased"), stored
// per role; on the page role it is inherited by every text on the page - the original walk sets
// -webkit-font-smoothing:antialiased on its body. Only a page that stores it carries the declarations.
import { existsSync } from "node:fs";
import { chromium } from "playwright";
import { afterAll, describe, expect, it } from "vitest";
import { lookCss } from "../src/public/leadgen/look/css";
import { setup, teardown } from "./helpers/dyn-look-check7-pages";

afterAll(() => teardown());

type Obj = Record<string, unknown>;
const hasBrowser = existsSync(chromium.executablePath());
const smoothed = (record: Obj, value: string) =>
  ({ ...record, looks: { ...(record.looks as Obj), page: { ...((record.looks as Obj)?.page as Obj), "text.smoothing": value } } });

describe("R7 text.smoothing", () => {
  it("writes both smoothing declarations for antialiased and for auto", () => {
    const css = (value: string) => lookCss("#s", { page: { "text.smoothing": value } }, { desktopMin: 768 } as never);
    expect(css("antialiased")).toContain("-webkit-font-smoothing:antialiased!important;-moz-osx-font-smoothing:grayscale!important");
    expect(css("auto")).toContain("-webkit-font-smoothing:auto!important;-moz-osx-font-smoothing:auto!important");
  });

  it.skipIf(!hasBrowser)("funnel 41's page: stored on the page role, every text draws antialiased; not stored, nothing is written", async () => {
    const h = await setup();
    const plain = h.today.page(h.input, h.record);
    expect(plain).not.toContain("font-smoothing");
    const html = h.today.page(h.input, smoothed(h.record, "antialiased"));
    expect(html).toContain("-webkit-font-smoothing:antialiased!important");
    const browser = await chromium.launch();
    try {
      const page = await browser.newPage();
      const smoothing = async (doc: string) => {
        await page.setContent(doc.replace(/<script\b[^>]*>[\s\S]*?<\/script>/g, ""));
        // Page text (no DOM types in tsconfig): the smoothing of every leaf element that shows text.
        return page.evaluate(`[...new Set([...document.querySelectorAll("#lg-funnel-root *")]
          .filter(el => el.children.length === 0 && el.textContent.trim())
          .map(el => getComputedStyle(el).getPropertyValue("-webkit-font-smoothing")))]`) as Promise<string[]>;
      };
      expect(await smoothing(html)).toEqual(["antialiased"]);
      expect(await smoothing(plain)).toEqual(["auto"]);
    } finally { await browser.close(); }
  }, 120_000);
});
