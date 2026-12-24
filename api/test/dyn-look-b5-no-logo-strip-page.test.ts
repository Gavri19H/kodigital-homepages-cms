// B5, S0's records 3119 and 3345 (5): where the logo is missing, the header in the editor is as high as the visitor's and has its
// colour. Expected values: the visitor's page of the same funnel. The hint is there, or the case says nothing.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { fixture } from "./helpers/dyn-look-p05-editor";
import { FUNNEL } from "./helpers/dyn-look-s6-apply";
import { next, startBoth, text, WIDTHS, type Both, type Obj } from "./helpers/dyn-look-editor-page";
import { call } from "./helpers/x06-a2-sqlite";

const read = (_: null) => {
  const w = globalThis as any, d = w.document, header = d.querySelector(".lg-frame-header"), first = [...d.querySelectorAll('[data-question-id="q_words"],[data-lg-dyn-id="q_words"]')].find((el: any) => el.getClientRects().length) as any;
  if (!header || !first) return null;
  const box = header.getBoundingClientRect(), css = w.getComputedStyle(header);
  return { px: { height: Math.round(box.height), top: Math.round(box.top), toWords: Math.round(first.getBoundingClientRect().top - box.bottom) },
    look: [css.backgroundColor, css.backgroundImage, css.borderBottomWidth, css.boxShadow].join(" | "), hint: d.querySelectorAll(".lg-frame-logo-fallback").length };
};

describe("the header without a logo, beside the visitor's page", () => {
  let both: Both;
  const header = (more: Obj) => both.db.prepare("UPDATE leadgen_funnels SET frame_config_json = ? WHERE public_id = ?")
    .run(JSON.stringify({ version: 1, template: "centered", header: { enabled: true, logo_source: "site", background_role: "surface_wash", ...more } }), FUNNEL);
  beforeAll(async () => {
    both = await startBoth();
    const theme = await call(both.db, "POST", "/api/admin/leadgen/themes", fixture().theme as Obj); // only a funnel with a theme draws nothing there
    if (theme.status > 299) throw new Error("the theme was refused: " + JSON.stringify(theme.json).slice(0, 400));
    both.db.prepare("UPDATE leadgen_funnels SET theme_json = json_set(theme_json, '$.theme_id', ?) WHERE public_id = ?").run((theme.json as Obj).item.id, FUNNEL);
    await both.show([text("q_words", "Words on the screen"), next()]);
  }, 120_000);
  afterAll(async () => { await both?.stop(); });
  for (const [name, more] of [["nothing in it", { brand_name_mode: "none" }], ["the brand name in it", { brand_name_mode: "show", brand_name: "Coverage desk" }]] as const) {
    for (const width of WIDTHS) it(`${name}, ${width}: as high and in the same colour as on the page`, async () => {
      header(more);
      const page = await both.measure("page", width, read, null), canvas = await both.measure("canvas", width, read, null);
      console.log("B5 header page", name, width, JSON.stringify({ page, canvas }));
      expect([page.hint, canvas.hint], "the hint is in the editor only").toEqual([0, 1]);
      for (const [what, px] of Object.entries(page.px)) expect.soft(Math.abs(canvas.px[what as keyof typeof page.px] - px), `${what}: page ${px}, canvas ${canvas.px[what as keyof typeof page.px]}`).toBeLessThanOrEqual(2);
      expect.soft(canvas.look).toBe(page.look);
    }, 120_000);
  }
});
