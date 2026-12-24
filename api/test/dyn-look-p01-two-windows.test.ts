// T-TWO: two windows on one funnel. The second Save never wipes the first person's change without a word.
import { afterAll, beforeAll, expect, it } from "vitest";
import type { Page } from "playwright";
import "../src/admin/leadgen/inspector/binder"; // before the helpers, or the theme editor misses its groups
import { closePages } from "./helpers/dyn-look-p05-draw"; // registers every theme group the fixture uses
import { fixture, startEditor, type Editor } from "./helpers/dyn-look-p05-editor";

const ORIGIN = "https://studio.test/admin/leadgen";
const SHOTS = process.env.X1_SHOTS;
const CHANGED = "Changes were made in another tab or by someone else.";
let editor: Editor;
beforeAll(async () => { editor = await startEditor(); }, 200_000);
afterAll(async () => { await editor?.stop(); await closePages(); });

// As the editor reads it back: a setting may be stored as a look instead of in the layout.
const stored = async () => JSON.parse((await editor.call("GET", `/funnels/${editor.ids.funnel}/frame`)).text).frame_config;
const box = (page: Page, key: string, value: string) => page.locator(`[data-panel="templates"] input[data-frame-key="progress.${key}"][value="${value}"]`);
async function templates(page: Page, width: number) {
  await page.setViewportSize({ width, height: 1000 });
  await page.goto(`${ORIGIN}/quotes/${editor.ids.quote}/edit#tab=templates`);
  await page.reload();
  await box(page, "align", "left").waitFor({ state: "attached" });
}
// The radio itself is hidden behind its label; the label is what a person presses.
const pick = (page: Page, key: string, value: string) => box(page, key, value).evaluate(el => (el as unknown as { click(): void }).click());
async function save(page: Page): Promise<string> {
  await page.locator("#lg-variant-save").click();
  const ok = page.locator("#lg-quote-ok:visible"), error = page.locator("#lg-quote-error:visible");
  await ok.or(error).first().waitFor();
  return ok.or(error).first().innerText();
}

it.each([1280, 390])("Templates at %i: the second window is told, keeps its draft, and its next Save keeps both changes", async width => {
  const a = editor.page, b = await a.context().newPage();
  const [thick, align] = width === 1280 ? ["l", "right"] : ["s", "right"]; // 1280 leaves "left" behind
  await templates(a, width);
  await templates(b, width);
  await pick(a, "thickness", thick!);
  expect(await save(a)).toContain("Saved");
  await pick(b, "align", align!);
  expect(await save(b)).toContain(CHANGED);
  if (SHOTS) await b.screenshot({ path: `${SHOTS}/t-two-${width}.png` });
  expect((await stored()).progress.thickness).toBe(thick);
  expect(await box(b, "align", align!).isChecked()).toBe(true);
  expect(await save(b)).toContain("Saved");
  expect((await stored()).progress).toMatchObject({ thickness: thick, align });
  // One person saving twice in a row is never locked out.
  const last = align === "left" ? "right" : "left";
  await pick(b, "align", last);
  expect(await save(b)).toContain("Saved");
  await templates(a, width);
  expect(await box(a, "thickness", thick!).isChecked()).toBe(true);
  expect(await box(a, "align", last).isChecked()).toBe(true);
  await b.close();
}, 90_000);

it("a section part moved to the funnel layout never wipes a layout change saved at the same moment", async () => {
  const { page } = editor;
  const made = await editor.call("POST", "/sections", { activity: fixture().quote.activity, vertical: (fixture().quote.verticals as string[])[0],
    section_name: "Old progress", headline_text: "A headline", content_json: { components: [
      { type: "ProgressBar", question_id: "q_bar", props: { mode: "step" } }, { type: "TextBlock", question_id: "q_text", props: { text: "Stay" } }] } });
  expect(made.status, made.text).toBeLessThan(300);
  const id = JSON.parse(made.text).public_id as string;
  editor.db.prepare("INSERT INTO leadgen_funnel_variant_sections (quote_id, section_id, position) SELECT q.id, s.id, 990 FROM leadgen_quotes q, leadgen_sections s WHERE q.public_id = ? AND s.public_id = ?").run(editor.ids.quote, id);
  await page.setViewportSize({ width: 1280, height: 1000 });
  await page.goto(`${ORIGIN}/sections/${id}/edit`);
  page.on("dialog", dialog => void dialog.accept());
  let race = true;
  const layout = `**/funnels/${editor.ids.funnel}/frame`;
  await page.route(layout, async route => {
    if (race && route.request().method() === "PUT") {
      race = false;
      const now = await stored();
      const other = await editor.call("PUT", `/funnels/${editor.ids.funnel}/frame`, { frame_config_json: { ...now, mobile: { ...now.mobile, side_margin_px: 23 } } });
      expect(other.status, other.text).toBe(200);
    }
    await route.fallback();
  });
  await expect.poll(async () => (await Promise.all(page.frames().map(f => f.locator("[data-frame-move]").count()))).some(n => n > 0)).toBe(true);
  const counts = await Promise.all(page.frames().map(f => f.locator("[data-frame-move]").count()));
  const move = page.frames()[counts.findIndex(n => n > 0)]!.locator("[data-frame-move]").first();
  const press = async () => {
    await move.evaluate(el => (el as unknown as { click(): void }).click());
  };
  await page.getByText("1 funnel").first().waitFor({ state: "attached" });
  await press();
  await expect.poll(() => page.locator("body").innerText()).toContain(CHANGED);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/t-two-move.png` });
  expect((await stored()).mobile.side_margin_px).toBe(23);
  // Pressed again, it reads the newer layout and keeps both.
  await press();
  await expect.poll(async () => (await stored()).progress.style).toBe("numbered");
  expect((await stored()).mobile.side_margin_px).toBe(23);
  await expect.poll(async () => JSON.parse((await editor.call("GET", `/sections/${id}`)).text).content_json.components.length).toBe(1);
  await page.unroute(layout);
}, 90_000);
