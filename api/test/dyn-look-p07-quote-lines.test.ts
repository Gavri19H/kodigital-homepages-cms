// The funnel editor's smaller lines of the repair list, in the real editor with a real save and a fresh page.
import { afterAll, beforeAll, expect, it } from "vitest";
import "../src/admin/leadgen/inspector/binder"; // before the helpers, or the theme editor misses its groups
import { closePages } from "./helpers/dyn-look-p05-draw"; // registers every theme group the fixture uses
import { fixture, startEditor, type Editor } from "./helpers/dyn-look-p05-editor";

const ORIGIN = "https://studio.test/admin/leadgen";
const SHOTS = process.env.X1_SHOTS;
let editor: Editor, quoteId: number;
beforeAll(async () => {
  editor = await startEditor();
  quoteId = (editor.db.prepare("SELECT id FROM leadgen_quotes WHERE public_id = ?").get(editor.ids.quote) as { id: number }).id;
}, 200_000);
afterAll(async () => { await editor?.stop(); await closePages(); });

const shot = (name: string) => SHOTS ? editor.page.screenshot({ path: `${SHOTS}/${name}.png` }) : undefined;
async function panel(key: string, width: number) {
  await editor.page.setViewportSize({ width, height: 1000 });
  await editor.page.goto(`${ORIGIN}/quotes/${editor.ids.quote}/edit`);
  await editor.page.goto(`${ORIGIN}/quotes/${editor.ids.quote}/edit#tab=${key}`);
  await editor.page.reload();
}
async function section(body: object): Promise<string> {
  const res = await editor.call("POST", "/sections", { activity: fixture().quote.activity, vertical: (fixture().quote.verticals as string[])[0], headline_text: "A headline", ...body });
  if (res.status > 299) throw new Error(res.text);
  return JSON.parse(res.text).public_id;
}
const place = (publicId: string, position: number) => editor.db.prepare(
  "INSERT INTO leadgen_funnel_variant_sections (quote_id, section_id, position) SELECT ?, id, ? FROM leadgen_sections WHERE public_id = ?").run(quoteId, position, publicId);

it.each([1280, 390])("R7-268 at %i: Today says which date it shows, and a number nobody described says that its example is a stand-in", async width => {
  const label = `Steps a day ${width}`;
  place(await section({ section_name: `Steps ${width}`, content_json: { components: [
    { type: "NumberInputQuestion", question_id: `q_steps_${width}`, question_key: `steps_${width}`, internal_field: `steps_${width}`, answer_type: "number", props: { label } },
  ] } }), 900 + width);
  await panel("dyn-variables", width);
  const row = editor.page.locator(`[data-l1-row="answer:steps_${width}"]`), example = row.locator("[data-l1-example]");
  await row.waitFor();
  await expect.poll(() => editor.page.locator('[data-l1-row="ready:today"]').innerText()).toContain("UTC date here. Visitors see their own date.");
  expect(await example.innerText()).toBe("1 (stand-in: type a real example)");
  await row.scrollIntoViewIfNeeded();
  await shot(`r7-268-number-${width}`);
  await row.locator("input").fill("8000");
  expect(await example.innerText()).toBe("8000");
  const sent = editor.page.waitForResponse(res => res.request().method() === "PUT" && res.url().includes("/l1/variables"));
  await editor.page.locator("[data-l1-save]").click();
  expect((await sent).ok()).toBe(true);
  await editor.page.reload();
  await expect.poll(() => example.innerText()).toBe("8000");
  await editor.page.locator('[data-l1-row="ready:today"]').scrollIntoViewIfNeeded();
  await shot(`r7-268-today-${width}`);
  expect(editor.errors).toEqual([]);
}, 90_000);
