// Several buttons on one screen are told apart: Layers and the canvas call a button the same name, with what it says and,
// unless it goes to the next screen, what it does; its panel says "hidden" only about a button that is hidden.
// Pressed in Chromium in the real section editor. BUTTON_PICTURES=<folder> also writes pictures.
import { chromium } from "playwright";
import { describe, expect, it, onTestFinished } from "vitest";
import admin from "../src/admin/router";
import { browserArgs } from "./helpers/browser-args";
import { markNewerEngine } from "./helpers/dyn-look-engine-marker";
import { FUNNEL, SEC, seed } from "./helpers/dyn-look-s6-apply";
import { ctxCapture, makeKvStub } from "./helpers/leadgen-analytics-harness";
import { env, hasSqlite } from "./helpers/x06-a2-sqlite";

const ORIGIN = "https://editor.invalid";
const button = (id: string, action?: Record<string, unknown>, label?: string) => ({ id, question_id: id, type: "ContinueButton",
  props: { ...(label && { label }), ...(action && { dyn: { button_action: action } }) } });

describe.skipIf(!hasSqlite)("three buttons on one screen", () => {
  it.each([390, 1280])("have one telling name each at %i", { timeout: 120_000 }, async width => {
    const db = seed();
    onTestFinished(() => db.close());
    await markNewerEngine(db, FUNNEL);
    db.prepare("UPDATE leadgen_sections SET content_json = ? WHERE public_id = ?").run(JSON.stringify({ components: [
      { id: "t", question_id: "t", type: "TextBlock", props: { text: "Choose" } },
      button("b1"), button("b2", { do: "skip" }), button("b3", { do: "link", links: { other: "https://example.com/" } }, "Our app"),
    ] }), SEC.a);
    const bindings = { ...env(db), CACHE: makeKvStub().kv };
    const browser = await chromium.launch({ args: browserArgs });
    onTestFinished(() => browser.close());
    const page = await browser.newPage({ viewport: { width, height: 1000 }, serviceWorkers: "block" });
    page.setDefaultTimeout(10_000);
    await page.route("**/*", async route => {
      const req = route.request(), url = new URL(req.url());
      if (url.origin !== ORIGIN) return route.abort();
      const { ctx, promises } = ctxCapture();
      const res = await admin.request(url.pathname + url.search, { method: req.method(), headers: req.headers(), body: req.postData() ?? undefined }, bindings, ctx);
      await Promise.all(promises);
      await route.fulfill({ status: res.status, headers: Object.fromEntries(res.headers), body: Buffer.from(await res.arrayBuffer()) });
    });
    expect((await page.goto(`${ORIGIN}/admin/leadgen/sections/${SEC.a}/edit?quote_id=61`))?.status()).toBe(200);
    const names = ["Continue", "Continue · Skip a screen", "Our app · Open a link"].map(words => "Button " + words);
    const rows = page.locator('[data-outline-qid^="b"] [data-outline-row="part"]');
    await expect.poll(() => rows.evaluateAll(all => all.map(el => el.textContent!.trim()))).toEqual(names);
    const note = page.locator("[data-l4-extra-continue]").first();
    for (const [i, name] of names.entries()) {
      await rows.nth(i).evaluate(el => (el as unknown as { click(): void }).click());
      const caption = ["Continue", "Skip a screen", "Open a link"][i]!;
      const tag = page.frameLocator("iframe.studio-canvas-frame").locator("[data-selection-chrome]", { hasText: caption });
      // T118 (97afef7e6) keeps the distinguishing words in Layers alone.
      await expect.poll(() => tag.allTextContents(), { timeout: 10_000 }).toEqual([caption]);
      expect(await note.isVisible(), name + ": no word about hidden").toBe(false);
      if (process.env.BUTTON_PICTURES) await page.screenshot({ path: `${process.env.BUTTON_PICTURES}/buttons-${width}-${i + 1}.png` });
    }
  });
});
