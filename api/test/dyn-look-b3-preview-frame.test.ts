// S0, 24 December, "the editor draws otherwise than the page", point 10: Preview left out header, progress row, Back and footer of a funnel
// whose header has nothing special, although "Page frame" is ticked. Ticked means: the frame as on the visitor's page.
// Expected values: the visitor's page of the same funnel. An older funnel's preview keeps what it sends.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { FUNNEL, SEC, seed } from "./helpers/dyn-look-s6-apply";
import { next, startBoth, text, WIDTHS, type Both, type Width } from "./helpers/dyn-look-editor-page";
import { call } from "./helpers/x06-a2-sqlite";

const REGIONS = ["logo", "progress", "back", "footer"];
/** Every region of the frame that is seen, with its place, and how far the progress bar is filled. */
const read = (wanted: string[]) => {
  const w = globalThis as any, d = w.document, n = Math.round;
  if (![...d.querySelectorAll("button")].some((e: any) => e.getClientRects().length)) return null;
  const seen: Record<string, { left: number; top: number; width: number; height: number; words: string }> = {};
  for (const name of wanted) for (const e of d.querySelectorAll(`.lg-frame-region[data-frame-region="${name}"]`)) {
    const r = e.getBoundingClientRect();
    if (r.width < 1 || r.height < 1 || w.getComputedStyle(e).visibility === "hidden") continue;
    seen[name] = { left: n(r.left), top: n(r.top + w.scrollY), width: n(r.width), height: n(r.height), words: e.innerText.trim().replace(/\s+/g, " ") };
  }
  const bar = d.querySelector('.lg-frame-region[data-frame-region="progress"] [role="progressbar"]');
  return { seen, step: bar && [bar.getAttribute("aria-valuenow"), bar.getAttribute("aria-valuemax")].join(" of ") };
};
const stickyRow = () => {
  const w = globalThis as any, e = [...w.document.querySelectorAll('[data-frame-region="progress"]')].find((x: any) => x.getClientRects().length);
  if (![...w.document.querySelectorAll("button")].some((x: any) => x.getClientRects().length)) return null;
  const css = e && w.getComputedStyle(e), px = (name: string) => Math.round(parseFloat(css.getPropertyValue(name)) || 0);
  return e ? { min: px("min-height"), above: px("margin-top"), pad: [px("padding-top"), px("padding-bottom")] } : "no progress row";
};
type Seen = NonNullable<ReturnType<typeof read>>;

describe("Preview with Page frame ticked, a plain funnel", () => {
  let both: Both;
  beforeAll(async () => {
    both = await startBoth();
    await both.show([text("q_words", "Some words"), next()]);
    const second = await call(both.db, "PATCH", "/api/admin/leadgen/sections/" + SEC.b, { content_json: { components: [text("q_second", "Second screen"), next("q_on")] } });
    expect(second.status).toBe(200);
    both.db.prepare("UPDATE leadgen_funnels SET frame_config_json = ? WHERE public_id = ?").run(JSON.stringify({ progress: { style: "bar", position: "under_header" } }), FUNNEL);
  }, 120_000);
  afterAll(async () => { await both?.stop(); });

  const same = (page: Seen, preview: Seen, regions: string[]) => {
    for (const name of regions) {
      const a = page.seen[name], b = preview.seen[name];
      expect(a, `the page shows ${name}, or this case says nothing`).toBeTruthy();
      expect.soft(b, `Preview shows ${name}`).toBeTruthy();
      if (!a || !b) continue;
      expect.soft(b.words, name).toBe(a.words);
      for (const what of ["left", "top", "width", "height"] as const) expect.soft(Math.abs(a[what] - b[what]), `${name}, ${what}: page ${a[what]}, Preview ${b[what]}`).toBeLessThanOrEqual(2);
    }
    // This funnel has no logo: neither shows the editor's sentence about it, nor leaves room for one.
    expect.soft([page.seen.logo, preview.seen.logo], "no logo").toEqual([undefined, undefined]);
    expect.soft(preview.step, "the progress step").toBe(page.step);
  };
  it.each(WIDTHS)("the first screen: header, progress row and footer as on the page, %s", async width => {
    const page = await both.measure("page", width, read, REGIONS), preview = await both.measure("preview", width, read, REGIONS);
    console.log("B3 frame", width, JSON.stringify({ page, preview }));
    same(page, preview, ["progress", "footer"]);
  }, 120_000);
  it.each(WIDTHS)("the second screen, Preview started there: with Back and its progress step, %s", async width => {
    await both.measure("page", width, read, REGIONS);
    await both.page.locator('[data-question-id="q_next"]:visible').click();
    await both.page.locator('[data-question-id="q_on"]:visible').waitFor();
    await both.page.waitForTimeout(800);
    // This stand-in has no server for the visit, so the page adds its own "something went wrong" line (engine.ts, no attempt): 36 px no visitor has.
    await both.page.addStyleTag({ content: ".lg-runtime-notice{display:none!important}" });
    const page = (await both.page.evaluate(read, REGIONS))!, preview = await both.measure("preview", width, read, REGIONS, false, SEC.b);
    console.log("B3 frame, second", width, JSON.stringify({ page, preview }));
    same(page, preview, ["progress", "back", "footer"]);
  }, 120_000);
  // Point 11: the sticky progress row's three numbers in their old fields (as a look they are in dyn-look-b2-number-drawn).
  it.each(WIDTHS)("a sticky progress row with its own height, space above and padding, as on the page, %s", async width => {
    const frame = (progress: object) => both.db.prepare("UPDATE leadgen_funnels SET frame_config_json = ? WHERE public_id = ?").run(JSON.stringify({ progress: { style: "bar", position: "under_header", ...progress } }), FUNNEL);
    frame({ sticky: true, row_height_px: 93, row_margin_top_px: 29, row_padding_px: 23 });
    try {
      const page = await both.measure("page", width, stickyRow, undefined), preview = await both.measure("preview", width, stickyRow, undefined);
      console.log("B3 frame, sticky row", width, JSON.stringify({ page, preview }));
      expect(page, "the page draws the three numbers, or this case says nothing").toMatchObject({ min: 93, above: 29, pad: [23, 23] });
      expect(preview).toEqual(page);
    } finally { frame({}); }
  }, 120_000);
  it.each(WIDTHS)("unticked, nothing of the frame is left, %s", async width => {
    await both.measure("canvas", width, read, REGIONS);
    await both.editor.locator('summary[title="More actions"]').first().click();
    await both.editor.locator("[data-preview-frame]").setChecked(false);
    // The editor remembers the tick, so the next Preview starts without the frame.
    const preview = await both.measure("preview", width, read, REGIONS);
    expect(await both.editor.locator("[data-preview-frame]").isChecked()).toBe(false);
    expect(preview).toEqual({ seen: {}, step: null });
  }, 120_000);
});

describe("what the preview route sends along", () => {
  const VARIANT = "lgn_" + "61".padStart(26, "0");
  /** An older funnel: no mark of the newer engine, no setting only the newer one has. */
  const older = (back?: string) => {
    const db = seed();
    db.prepare("UPDATE leadgen_sections SET content_json = ?").run(JSON.stringify({ components: [{ type: "QuestionHeadline", question_id: "q_old", props: { text: "Older words" } }] }));
    db.prepare("UPDATE leadgen_funnels SET frame_config_json = ? WHERE public_id = ?").run(JSON.stringify({ progress: { style: "bar", position: "under_header" }, ...(back && { back: { style: back } }) }), FUNNEL);
    return db;
  };
  it("an older funnel: the header's settings only for a header with something special, as before", async () => {
    for (const back of [undefined, "arrow_only"]) {
      const db = older(back), res = await call(db, "POST", `/api/admin/leadgen/variants/${VARIANT}/preview`, { mode: "frame", play_header: true });
      db.close();
      expect(res.status).toBe(200);
      expect(res.json.dyn_engine, "an older funnel, or this case says nothing").not.toBe(true);
      expect("play_header" in res.json, back ?? "nothing special").toBe(back !== undefined);
    }
  });
});
