// A visitor page that does not use a new setting stays letter for letter as before: the whole page (markup, sheet, scripts), drawn by
// the code before the change and by today's from the same stored funnel. One case per change that touches the visitor's page.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { snapshotToSql } from "../scripts/dyn-guard/seed-sql";
import type { ResolvedActivatedFunnel as Funnel } from "../src/public/leadgen/resolver";
import { normalise, renderers, type Renderer } from "./helpers/dyn-look-base";
import { PROD_CONFIG_DIR } from "./helpers/prod-config-fixture";
import { withoutFirstMoment } from "./helpers/recorded-page";
import { SCRIPT_NAMES } from "./helpers/script-names";
import { createDb, env } from "./helpers/x06-a2-sqlite";

// A proof for the moment of the change, run on purpose: LOOKS_BEFORE=<the commit before it>. Later changes of others may alter the
// page for good reasons, so without that commit named the cases are skipped.
const BEFORE = process.env.LOOKS_BEFORE ?? "", there = BEFORE !== "";
const db = createDb();
let sides: { base: Renderer; today: Renderer };
beforeAll(async () => {
  if (!there) return;
  (db.exec as (sql: string) => void)(snapshotToSql(PROD_CONFIG_DIR));
  sides = await renderers({ sha: BEFORE });
}, 300_000);
afterAll(() => db.close());

// T455, measured against cfdb7d36b (the commit before it): the text of the early script, the line behind Back and the file names of three scripts
// changed by order. Exactly these are undone in today's page, by their exact text; anything else that differs stays red.
const beforeT455 = (html: string) => withoutFirstMoment(html).replaceAll(SCRIPT_NAMES.engine, "engine.ed399dee.js")
  .replaceAll(SCRIPT_NAMES.l12, "l12.ce950319.js").replaceAll(SCRIPT_NAMES["f-history"], "f-history.8c8ad29d.js");

/** The stored funnel 3 of the fixture on the newer engine, with these parts on its first screen. */
async function page(side: Renderer, parts: object[], theme: object = {}, frame?: object): Promise<string> {
  const variant = db.prepare("SELECT * FROM leadgen_funnel_variants WHERE id=3").get() as Funnel["variant"];
  const funnel = db.prepare("SELECT * FROM leadgen_funnels WHERE id=?").get(variant.funnel_id) as Funnel["funnel"];
  const site = db.prepare("SELECT * FROM leadgen_site_quotes WHERE quote_id=? ORDER BY enabled DESC").get(funnel.quote_id) ?? { site_id: "offline", settings_overrides_json: null, quote_id: funnel.quote_id };
  const input = await side.resolve(env(db).DB, site, funnel, variant);
  input.funnel = { ...input.funnel, theme_json: JSON.stringify({ engine: "dyn", ...theme }), ...(frame && { frame_config_json: JSON.stringify({ version: 1, ...frame }) }) } as Funnel["funnel"];
  const first = input.sections[0]!;
  first.section = { ...first.section, content_json: JSON.stringify({ ...JSON.parse(first.section.content_json), components: parts }) };
  const html = side.page(input, null);
  return normalise(side === sides.today ? beforeT455(html) : html);
}
const next = { type: "ContinueButton", question_id: "q_next", props: { label: "Next" } };

describe.skipIf(!there)("letter for letter as before", () => {
  it("order 220: picture answers with every label style, nothing stored, Centre, and Left or Right with a Plain label", async () => {
    const part = (align?: string) => ({ type: "ImageCardAnswerGrid", question_id: "q_pic", internal_field: "pic", answer_type: "enum",
      choices: ["a", "b"].map(value => ({ label: "Word " + value, value, analytics_id: "id_" + value, image_url: "https://example.com/a.png" })), props: align ? { choice_text: { align } } : {} });
    for (const label of ["plain", "pill", "band"]) for (const align of [undefined, "center", "left", "right"]) {
      const theme = { dyn: { card_look: { label } } }, before = await page(sides.base, [part(align), next], theme), today = await page(sides.today, [part(align), next], theme);
      expect(before).toContain("Word a");
      expect(before.includes("lg-dyn-theme"), "a page of the newer engine").toBe(true);
      const moves = label !== "plain" && (align === "left" || align === "right");
      expect(today === before, `${label}, ${align}`).toBe(!moves);
      // Where the label moves, one rule is new and nothing else.
      if (moves) expect(today.replace(/\[data-lg-section-id="[^"]*"\] \[data-component-type="ImageCardAnswerGrid"\][^{}]*\+ \.lg-card-title\{(margin-inline|justify-content):[^}]*\}/, "")).toBe(before);
    }
  }, 120_000);

  it("order 211: pinned bars and a progress row that stays on top, with looks but no pinned look; only the script's name differs", async () => {
    const bar = (id: string, to: string) => ({ type: "Stack", question_id: id, props: { dyn: { stick: { to } } }, children: [{ type: "TextBlock", question_id: id + "_in", props: { role: "body", text: "Words in the bar" } }] });
    const named = (html: string) => html.replace(/l3-stick\.[0-9a-f]{8}\.js/g, "l3-stick.js").replace(/dyn-engine\.[0-9a-f]{8}\.js/g, "dyn-engine.js");
    const frame = { progress: { style: "bar", position: "top", sticky: true } }, box = { "box.fill": "#fafafa", "box.pad.top": 9, "box.pad.top@phone": 4, "motion.in.type": "slide" };
    for (const parts of [[next], [bar("q_top", "top"), next, bar("q_bottom", "bottom")], [{ ...next, props: { label: "Next", dyn: { stick: { to: "bottom" } } } }]]) {
      for (const looks of [undefined, { pinned_bar: box, progress_row: { ...box, "state.stuck.above": 5, "state.stuck.min_height": 42 } }]) for (const settings of [undefined, frame]) {
        const theme = looks ? { looks } : {}, before = await page(sides.base, parts, theme, settings), today = await page(sides.today, parts, theme, settings);
        expect(/class="[^"]*lg-frame-progress--sticky/.test(before), "the row is there").toBe(settings !== undefined);
        if (looks) expect(before).toContain("padding-top:9px");
        expect(/l3-stick\.[0-9a-f]{8}\.js/.test(before)).toBe(parts.length > 1 || parts[0] !== next);
        expect(named(today) === named(before), JSON.stringify({ parts: parts.length, looks: !!looks, row: !!settings })).toBe(true);
      }
    }
  }, 120_000);
  it("order 211: with a pinned look of the row the script is there", async () => {
    const today = await page(sides.today, [next], { looks: { progress_row: { "state.stuck.fill": "#123456" } } }, { progress: { style: "bar", position: "top", sticky: true } });
    expect(today).toContain("l3-stick.");
    expect(today).toContain("--lg-look-stuck:1");
  }, 60_000);
});
