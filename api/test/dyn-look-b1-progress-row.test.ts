// B1, the progress row, on the visitor page and in the editor (canvas, preview, Play) at 390 and 1280:
// (1) on a vertically centred screen it keeps the width it has on any other screen;
// (2) Screen look › Progress "Hide on this screen" hides it for every progress style, not only the script-drawn ones.
import { existsSync } from "node:fs";
import { chromium, type Browser } from "playwright";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { progressWriteBody } from "../src/admin/leadgen/inspector/studio-records";
import { progressVisibility } from "../src/public/leadgen/dynamic/l6/progress-types";
import { drawPlaces, PLACES } from "./helpers/dyn-look-b1-progress";
import { teardown } from "./helpers/dyn-look-check7-pages";

const hasBrowser = existsSync(chromium.executablePath());
let browser: Browser;
beforeAll(async () => { if (hasBrowser) browser = await chromium.launch(); });
afterAll(async () => { await browser?.close(); await teardown(); });

type Seen = { screen: string | null; centred: boolean; root: string; row: number; track: number | null; back: boolean };
/** The first paint: the page's own scripts are off, so nothing but the page's styles sets the row. */
async function look(html: string, width: number, show?: string): Promise<Seen> {
  const context = await browser.newContext({ viewport: { width, height: 900 }, javaScriptEnabled: false });
  if (show === "no Back") html = html.replace(/(<button[^>]*class="lg-back")/g, "$1 hidden"), show = undefined; // the engine, on the first screen
  try {
    const page = await context.newPage();
    await page.route("**/*", route => route.fulfill({ status: 404, body: "" }));
    await page.setContent(html, { waitUntil: "domcontentloaded" });
    return await page.evaluate((next: string | undefined) => {
      const doc = (globalThis as any).document, all = [...doc.querySelectorAll("[data-lg-section]")];
      if (next) for (const s of all) s.hidden = s.getAttribute("data-lg-section-id") !== next; // as the engine changes screens
      const root = doc.querySelector("#lg-funnel-root"), shown = all.find((s: any) => !s.hidden);
      const wide = (e: any) => e ? Math.round(e.getBoundingClientRect().width) : null;
      return {
        screen: shown?.getAttribute("data-lg-section-id") ?? null,
        centred: !!shown?.querySelector('.lg-question-card[data-lg-vertical="center"]'),
        root: root ? (globalThis as any).getComputedStyle(root).display : "",
        row: wide(doc.querySelector('[data-frame-region="progress"]')) ?? -1,
        track: wide(doc.querySelector(".lg-progress-track,.lg-steps,[data-lg-progress-track]")),
        back: !!wide(doc.querySelector(".lg-frame-back")),
      };
    }, show);
  } finally { await context.close(); }
}

const STYLES: Record<string, object> = {
  "bar with a label": { style: "bar", show_label: true },
  "bar without a label": { style: "bar", show_label: false },
  "numbered steps": { style: "numbered" },
  "dots": { style: "dots" },
  "percent": { style: "percent", show_label: false },
};
const WIDTHS = [390, 1280];
/** Play draws the frame's row only for some frames (quotes-handlers.ts customHeader): without one there is nothing to measure. */
const absent = (place: string, seen: Seen) => place === "play" && seen.row === -1;

it("removing the last named step hides the bar nowhere it was shown, and shows it nowhere it was hidden", () => {
  const without = (counter: object | undefined, hide_on?: string[]) =>
    progressWriteBody({ ...(counter && { counter }), sections: { segments: [], hide_unmapped: false, ...(hide_on && { hide_on }) } });
  for (const [counter, bar] of [[{ hide_on: ["X"] }, []], [{ hide_on: ["X"] }, ["Y"]], [{ hide_on: ["X"], bar_hide_on: ["X"] }, []],
    [{ hide_on: [] }, []], [undefined, []], [undefined, ["X"]]] as [{ hide_on: string[] } | undefined, string[]][]) {
    const after = without(counter, bar);
    expect(after).not.toHaveProperty("sections");
    for (const screen of ["X", "Y"]) {
      const seen = progressVisibility(after, screen), name = JSON.stringify([counter, bar, screen]);
      expect.soft(seen.hideBar, name).toBe(bar.includes(screen));
      expect.soft(seen.hideCount, name).toBe(!!counter?.hide_on.includes(screen));
    }
  }
  expect(without({ hide_on: [] }, []), "nothing hidden: no list is added").toEqual({ counter: { hide_on: [] } });
  // A first step typed and removed again before any save: the steps never had a list, the stored one stays.
  for (const counter of [{ hide_on: ["X"] }, { hide_on: ["X"], bar_hide_on: ["Y"] }]) expect(without(counter)).toEqual({ counter });
});

// Each case draws the visitor page, canvas, preview and Play at both widths.
describe.skipIf(!hasBrowser)("B1 the progress row", { timeout: 120_000 }, () => {
  it.each(Object.entries(STYLES))("fills the column on a vertically centred screen: %s", async (_name, progress) => {
    const plain = await drawPlaces({ progress }), centred = await drawPlaces({ progress, centred: true });
    const wrong: string[] = [];
    for (const place of PLACES) for (const width of WIDTHS) {
      const a = await look(plain[place], width), b = await look(centred[place], width);
      if (absent(place, a) && absent(place, b)) continue;
      expect([place, width, a.centred, b.centred, a.row > 200]).toEqual([place, width, false, true, true]);
      expect(b.root, "the header makes the page a column").toBe("flex");
      if (b.row !== a.row || b.track !== a.track) wrong.push(`${place} ${width}: row ${a.row} → ${b.row}, track ${a.track} → ${b.track}`);
    }
    expect(wrong).toEqual([]);
  });

  it.each(Object.entries(STYLES))("\"Hide on this screen\" hides it on that screen only: %s", async (_name, progress) => {
    const plain = await drawPlaces({ progress });
    const wrong: string[] = [];
    for (const place of PLACES) {
      const id = (await look(plain[place], 390)).screen!;
      const here = (await drawPlaces({ progress, hideOn: [id] }))[place], elsewhere = (await drawPlaces({ progress, hideOn: ["lgs_other"] }))[place];
      for (const width of WIDTHS) {
        const a = await look(plain[place], width), b = await look(here, width), c = await look(elsewhere, width);
        if (absent(place, a) && absent(place, b) && absent(place, c)) continue;
        if (b.row !== 0 || c.row !== a.row || a.row < 200) wrong.push(`${place} ${width}: row ${a.row} → ${b.row}, hidden elsewhere ${c.row}`);
      }
    }
    expect(wrong).toEqual([]);
  });

  it("follows the visitor from screen to screen, with named steps saved too, and leaves Back beside the bar", async () => {
    const progress = STYLES["bar without a label"]!;
    const { page } = await drawPlaces({ progress });
    const ids = [...page.matchAll(/data-lg-section-id="([^"]+)"/g)].map(m => m[1]!);
    expect(ids.length).toBeGreaterThan(1);
    const [first, second] = ids as [string, string];
    for (const steps of [undefined, [{ label: "Goals", screens: [first] }]]) {
      const html = (await drawPlaces({ progress, hideOn: [second], steps })).page;
      for (const width of WIDTHS) {
        expect((await look(html, width, first)).row, `${width} the first screen`).toBeGreaterThan(200);
        expect((await look(html, width, second)).row, `${width} the second screen`).toBe(0);
        expect((await look(html, width, first)).row, `${width} and back`).toBeGreaterThan(200);
      }
    }
    const beside = (await drawPlaces({ progress, hideOn: [first], back: { position: "beside_progress", style: "text" } })).page;
    const seen = await look(beside, 390);
    expect([seen.track, seen.row > 0]).toEqual([0, true]);
    expect((await look(beside, 390, "no Back")).row, "nothing left in the row").toBe(0);
  });

  it("adds nothing to a page without such a list, nor to a script-drawn style, which hides itself", async () => {
    const rule = /\.lg-frame-progress[^{}]*\{display:none!important\}/;
    expect((await drawPlaces({ progress: STYLES["bar without a label"]! })).page).not.toMatch(rule);
    // An older header counter's own list never hid the bar beside it, and still does not.
    const counter = { place: "header", format: "number", hide_on: ["lgs_other"] };
    expect((await drawPlaces({ progress: STYLES["bar without a label"]!, counter })).page).not.toMatch(rule);
    expect((await drawPlaces({ progress: { style: "dyn_counter" }, hideOn: ["lgs_other"] })).page).not.toMatch(rule);
  });
});
