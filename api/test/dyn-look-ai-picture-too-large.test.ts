// R3-08, the editor's side: a picture made with AI that is refused for its size says so with the sentence of a normal upload, and
// nothing looks picked or saved. The AI service is never called: this test answers in its place.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { FUNNEL, SEC } from "./helpers/dyn-look-s6-apply";
import { png, startMedia, type Media, type Obj } from "./helpers/media-browser";
import { call, hasSqlite } from "./helpers/x06-a2-sqlite";

const OLD = "old/before.png", QUOTE = "lgq_" + "61".padStart(26, "0"), WIDE = 180_000;
const PARTS: Obj[] = [
  { type: "ImageBlock", question_id: "q_pic", props: { source: "media", logoMediaId: OLD, alt: "A picture" } },
  { type: "ImageCardAnswerGrid", question_id: "q_cards", question_key: "pick", internal_field: "pick", answer_type: "enum", props: { label: "Pick one" },
    choices: ["one", "two"].map(value => ({ label: value, value, analytics_id: "a_" + value, imageMediaId: OLD, image_alt: value })) },
  { type: "ContinueButton", question_id: "q_next", props: { label: "Next" } },
];
const poll = <T>(read: () => T | Promise<T>, options: { message?: string } = {}) => expect.poll(read, { timeout: 15_000, ...options });

describe.skipIf(!hasSqlite)("a picture made with AI that is too large", () => {
  let media: Media, sentence = "", asked = 0;
  beforeAll(async () => {
    media = await startMedia({ OPENAI_API_KEY: "test-only" });
    media.db.prepare("INSERT INTO prompt_presets (slug, name, category, prompt_template) VALUES ('local-photo', 'Local photo', 'image', 'A photo.')").run();
    const form = new FormData();
    form.append("file", new File([new Uint8Array(png(20, 20, 9, 10 * 1024 * 1024 + 1))], "heavy.png", { type: "image/png" }));
    const refused = await media.request("/api/admin/media/upload", { method: "POST", body: form });
    expect(refused.status).toBe(400);
    sentence = (await refused.json() as Obj).error;
    expect(sentence).toMatch(/too large.*10 ?MB/i);
    await media.page.route("**/api/admin/ai/image", async route => {
      const body = route.request().postDataJSON() as Obj;
      if (body.estimate || body.preview) return route.fallback();
      asked++;
      await route.fulfill({ status: 502, contentType: "application/json", body: JSON.stringify({ error: sentence }) });
    });
  }, WIDE);
  afterAll(async () => { await media?.stop(); });

  const picker = () => media.page.locator("#lg-media-picker");
  const rows = () => (media.db.prepare("SELECT COUNT(*) AS n FROM media").get() as Obj).n as number;

  describe.each([390, 1280])("at %i", width => {
    /** Opens the editor on this part; its settings are shown. */
    const openPart = async (question: string, entry: string) => {
      const res = await call(media.db, "PATCH", "/api/admin/leadgen/sections/" + SEC.a, { content_json: { components: PARTS } });
      expect(res.status, JSON.stringify(res.json).slice(0, 400)).toBe(200);
      const page = media.page, panel = page.locator(`[data-insp-entry="${entry}"]:visible`);
      await page.setViewportSize({ width, height: 900 });
      await page.goto(`${media.origin}/admin/leadgen/sections/${SEC.a}/edit?quote_id=61`);
      await page.waitForFunction(() => (globalThis as any).__LG_INSPECTOR__?.studio);
      await poll(async () => { await page.locator(`[data-outline-qid="${question}"] [data-outline-row]`).first().evaluate((el: any) => el.click()); return panel.count(); }).toBeGreaterThan(0);
      return panel;
    };
    const nothingStored = async () => {
      await picker().locator("#lg-media-picker-close").click();
      expect(await media.page.locator("#lg-section-save").isDisabled(), "nothing to save").toBe(true);
      const [picture, cards] = JSON.parse((media.db.prepare("SELECT content_json FROM leadgen_sections WHERE public_id = ?").get(SEC.a) as Obj).content_json).components;
      expect([picture.props.logoMediaId, cards.choices[0].imageMediaId, rows()]).toEqual([OLD, OLD, 0]);
    };

    it("a Picture part: the sentence stands in Results, there is nothing to use, the part keeps its picture", async () => {
      const panel = await openPart("q_pic", "part-picture"), before = asked;
      await panel.locator('[data-insp-control="part-picture/content/picture"]').getByRole("button", { name: "Create with AI", exact: true }).first().evaluate((el: any) => el.click());
      await picker().getByRole("textbox", { name: "Describe the picture", exact: true }).fill("A bicycle");
      const create = picker().locator("[data-p05-generate]");
      await poll(async () => await create.isEnabled() || picker().innerText()).toBe(true);
      await create.click();
      await poll(() => picker().innerText()).toContain(sentence);
      expect(asked).toBe(before + 1);
      expect(await picker().getByRole("button", { name: /^Use picture/ }).count()).toBe(0);
      await nothingStored();
      expect(await panel.locator("[data-insp-media-key]").first().inputValue()).toBe(OLD);
    }, WIDE);

    it("sends the selected shape and cut-out for an answer", async () => {
      const panel = await openPart("q_cards", "part-picture-answers");
      const open = panel.locator('[data-insp-control="part-picture-answers/content/pictures"] [data-ai-create]').first();
      await poll(async () => { await panel.locator("[data-inspector-choices] [data-choice-row]").first().evaluate((el: any) => el.click()); return open.isEnabled(); }).toBe(true);
      await open.evaluate((el: any) => el.click());
      await picker().locator("[data-ai-one]").click();
      await picker().locator("#lg-media-ai-prompt").fill("A bicycle");
      await picker().locator("#lg-ai-size").selectOption("tall_3_4");
      await picker().locator("#lg-ai-background").selectOption("remove");
      const request = media.page.waitForRequest(r => r.url().endsWith("/api/admin/ai/image") && !r.postDataJSON().preview && !r.postDataJSON().estimate);
      await picker().locator("#lg-media-ai-generate").click();
      expect((await request).postDataJSON()).toMatchObject({shape:"tall_3_4", background:"remove"});
      await poll(() => picker().locator("[data-ai-tile]").innerText()).toContain(sentence);
      await nothingStored();
    }, WIDE);

    it("the picture of one answer: the sentence stands on the picture, Use stays off, the answer keeps its picture", async () => {
      const panel = await openPart("q_cards", "part-picture-answers"), before = asked;
      const open = panel.locator('[data-insp-control="part-picture-answers/content/pictures"] [data-ai-create]').first();
      await poll(async () => { await panel.locator("[data-inspector-choices] [data-choice-row]").first().evaluate((el: any) => el.click()); return open.isEnabled(); }).toBe(true);
      await open.evaluate((el: any) => el.click());
      await picker().locator("[data-ai-one]").click();
      await picker().locator("#lg-media-ai-prompt").fill("A bicycle");
      const create = picker().locator("#lg-media-ai-generate");
      await poll(async () => await create.isEnabled() || picker().innerText()).toBe(true);
      await create.click();
      await poll(() => picker().locator("[data-ai-tile]").innerText()).toContain(sentence);
      expect(asked).toBe(before + 1);
      expect([await picker().locator("[data-ai-use]").isDisabled(), await picker().locator("[data-ai-tile] img").count()]).toEqual([true, 0]);
      await nothingStored();
    }, WIDE);

    it("the funnel's logo in the quote editor: the sentence stands in the window, nothing is picked", async () => {
      const page = media.page, before = asked;
      await page.setViewportSize({ width, height: 900 });
      await page.goto(`${media.origin}/admin/leadgen/quotes/${QUOTE}/edit?funnel=${FUNNEL}`);
      const field = page.locator('[data-tplbox-panel="logo"] [data-media-field]').filter({ has: page.locator('[data-frame-key="header.logo_media_id"]') }).first();
      await poll(async () => { await field.locator("[data-media-choose]").evaluate((el: any) => el.click()); return picker().isVisible(); }).toBe(true);
      await picker().locator("#lg-media-ai-prompt").fill("A bicycle");
      await picker().locator("#lg-media-ai-generate").click();
      await poll(() => picker().locator("#lg-media-picker-status").innerText()).toBe(sentence);
      expect(asked).toBe(before + 1);
      expect([await picker().isVisible(), await field.locator("input").first().inputValue(), rows()]).toEqual([true, "", 0]);
      await picker().locator("#lg-media-picker-close").click();
      expect(await field.locator("input").first().inputValue()).toBe("");
    }, WIDE);
  });
});
