// Order 220 in a browser: Left and Right move a Pill or Band label under its picture, on the page, in Preview and on the canvas alike.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { FUNNEL } from "./helpers/dyn-look-s6-apply";
import { next, startBoth, WIDTHS, type Both, type Obj } from "./helpers/dyn-look-editor-page";

const picture = "data:image/svg+xml;utf8," + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="80" height="80"><rect width="80" height="80" fill="#888"/></svg>');
const part = (align?: string): Obj => ({ type: "ImageCardAnswerGrid", question_id: "q_pic", internal_field: "pic", answer_type: "enum",
  choices: ["One", "Two"].map((label, i) => ({ label, value: "v" + i, analytics_id: "id_" + i, imageMediaId: "a.png", image_alt: label })), props: { columns: 2, ...(align && { choice_text: { align } }) } });
/** Where the words stand in their card: -1 = left of the middle, 0 = in the middle, 1 = right of it. */
const read = (src: string) => {
  const w = globalThis as any, d = w.document, card = d.querySelector('[data-question-id="q_pic"] .lg-card'), title = card?.querySelector(".lg-card-title"), img = card?.querySelector(".lg-card-img");
  if (!title || !card.getClientRects().length) return null;
  img?.removeAttribute("srcset");
  if (img && img.getAttribute("src") !== src) img.setAttribute("src", src);
  const range = d.createRange(); range.selectNodeContents(title);
  const words = range.getBoundingClientRect(), box = card.getBoundingClientRect(), by = words.left + words.width / 2 - box.left - box.width / 2;
  return { side: Math.abs(by) < 2 ? 0 : Math.sign(by), by: Math.round(by), title: title.getBoundingClientRect().width > box.width - 6 ? "strip" : "pill" };
};

describe("a Pill or Band label follows Left and Right", () => {
  let both: Both;
  beforeAll(async () => { both = await startBoth(); }, 120_000);
  afterAll(async () => { await both?.stop(); });
  for (const label of ["pill", "band"] as const) for (const width of WIDTHS) it(`${label}, ${width}`, async () => {
    const row = both.db.prepare("SELECT theme_json FROM leadgen_funnels WHERE public_id = ?").get(FUNNEL) as { theme_json: string | null };
    both.db.prepare("UPDATE leadgen_funnels SET theme_json = ? WHERE public_id = ?").run(JSON.stringify({ ...JSON.parse(row.theme_json ?? "{}"), dyn: { card_look: { label } } }), FUNNEL);
    for (const [align, side] of [[undefined, 0], ["left", -1], ["right", 1], ["center", 0]] as const) {
      await both.show([part(align), next()]);
      const page = await both.measure("page", width, read, picture);
      expect.soft(page.side, `page, ${align}`).toBe(side);
      expect.soft(page.title, "the theme's label is drawn").toBe(label === "band" ? "strip" : "pill");
      for (const where of ["preview", "canvas"] as const) {
        const editor = await both.measure(where, width, read, picture);
        expect.soft(editor.side, `${where}, ${align}`).toBe(side);
        expect.soft(editor.title, where).toBe(page.title);
      }
    }
  }, 180_000);
});
