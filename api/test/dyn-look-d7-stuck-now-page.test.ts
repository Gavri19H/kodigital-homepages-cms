// Order 211 in a browser: a pinned bar's own fill, border colour and shadow while it is held, on the page, in Preview and on the canvas.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { FUNNEL } from "./helpers/dyn-look-s6-apply";
import { holds, next, startBoth, text, WIDTHS, type Both, type Obj } from "./helpers/dyn-look-editor-page";

const LOOK = { "state.stuck.fill": "#123456", "state.stuck.shadow": { x: 0, y: 4, blur: 9, spread: 0, colour: "#abcdef" } };
const HELD = { fill: "rgb(18, 52, 86)", shadow: true };
const long = (id: string) => text(id, "Words on the screen. ".repeat(150)), bar = (to: string, look?: Obj) =>
  ({ ...holds("Stack", "q_bar", [text("q_in", "Words in the bar")], { dyn: { stick: { to } } }), ...(look && { look: { pinned_bar: look } }) });
const read = ([sel, y]: readonly [string, number]) => {
  const w = globalThis as any, el = [...w.document.querySelectorAll(sel)].find((n: any) => n.getClientRects().length) as any;
  if (!el) return null;
  if (y >= 0) w.scrollTo(0, y);
  const css = w.getComputedStyle(el);
  return { fill: css.backgroundColor, shadow: css.boxShadow.includes("171, 205, 239"), now: el.hasAttribute("data-lg-stick-now") };
};
const BAR = '[data-question-id="q_bar"],[data-lg-dyn-id="q_bar"]', ROW = ".lg-frame-progress--sticky";

describe("a pinned bar's own look while it is held", () => {
  let both: Both;
  const funnel = (looks: Obj | null, frame?: Obj) => {
    const row = both.db.prepare("SELECT theme_json, frame_config_json FROM leadgen_funnels WHERE public_id = ?").get(FUNNEL) as { theme_json: string | null; frame_config_json: string | null };
    const theme = JSON.parse(row.theme_json ?? "{}"), stored = JSON.parse(row.frame_config_json ?? '{"version":1}');
    if (looks) theme.looks = looks; else delete theme.looks;
    both.db.prepare("UPDATE leadgen_funnels SET theme_json = ?, frame_config_json = ? WHERE public_id = ?").run(JSON.stringify(theme), frame ? JSON.stringify({ ...stored, ...frame }) : row.frame_config_json, FUNNEL);
  };
  beforeAll(async () => {
    both = await startBoth({ scrollPreview: true });
    // preview-overlay.ts fit() takes the whole page's height away again below the iframe. scrollPreview keeps the iframe shorter, so under a
    // long page its box had no height left: Chromium draws no frames in an iframe nobody can see, and no scroll event ever came.
    await both.editor.addInitScript(`addEventListener("DOMContentLoaded", () => document.head.insertAdjacentHTML("beforeend", "<style>[data-overlay-page] iframe{margin-bottom:0!important}</style>"))`);
  }, 120_000);
  afterAll(async () => { await both?.stop(); });

  for (const width of WIDTHS) {
    it(`a top bar, ${width}: its look at rest, the other one while held, and back`, async () => {
      funnel({ pinned_bar: LOOK });
      await both.show([text("q_first", "First words"), bar("top"), long("q_words"), next()]);
      const rest = await both.measure("page", width, read, [BAR, 0] as const);
      expect.soft(rest).toMatchObject({ shadow: false, now: false });
      expect.soft(rest.fill).not.toBe(HELD.fill);
      expect.soft(await both.measure("page", width, read, [BAR, 400] as const)).toEqual({ ...HELD, now: true });
      await both.page.evaluate(() => (globalThis as any).scrollTo(0, 0));
      await both.page.waitForTimeout(300);
      expect.soft(await both.page.evaluate(read as never, [BAR, 0] as never)).toEqual(rest);
      expect.soft(await both.measure("preview", width, read, [BAR, 400] as const)).toEqual({ ...HELD, now: true });
      expect.soft(await both.measure("canvas", width, read, [BAR, -1] as const), "the canvas shows the page before anybody scrolls").toMatchObject({ shadow: false });
    }, 120_000);
    it(`a bottom bar with a look of its own, ${width}: held from the start, everywhere`, async () => {
      funnel({ pinned_bar: { "state.stuck.fill": "#ff0000" } });
      await both.show([long("q_words"), next(), bar("bottom", LOOK)]);
      for (const where of ["page", "preview", "canvas"] as const) expect.soft(await both.measure(where, width, read, [BAR, -1] as const), where).toEqual({ ...HELD, now: true });
    }, 120_000);
    it(`the progress row on a page with no pinned part, ${width}`, async () => {
      funnel({ progress_row: LOOK }, { progress: { style: "bar", position: "top", sticky: true } });
      await both.show([long("q_words"), next()]);
      expect.soft(await both.measure("page", width, read, [ROW, 0] as const)).toMatchObject({ shadow: false, now: false });
      expect.soft(await both.measure("page", width, read, [ROW, 400] as const)).toEqual({ ...HELD, now: true });
      funnel(null);
      expect.soft(await both.measure("page", width, read, [ROW, 400] as const), "nothing stored: no mark").toMatchObject({ shadow: false, now: false });
      expect.soft(await both.page.locator('script[src*="l3-stick"]').count(), "and no extra script").toBe(0);
    }, 120_000);
  }
});
