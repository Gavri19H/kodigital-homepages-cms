import { headlineStyle, revealSetting } from "./helpers/dyn-look-style-fields";
// B6 · Different here must keep every refused edit available for correction, even on a 400.
import { chromium } from "playwright";
import { expect, it, onTestFinished } from "vitest";
import admin from "../src/admin/router";
import { markNewerEngine } from "./helpers/dyn-look-engine-marker";
import { FUNNEL, SEC, seed } from "./helpers/dyn-look-s6-apply";
import { ctxCapture, makeKvStub } from "./helpers/leadgen-analytics-harness";
import { env } from "./helpers/x06-a2-sqlite";

const origin = "https://editor.invalid";
const api = "/api/admin/leadgen";
const bad = { "text.size": 999, "text.letter_spacing": 1000 };
type Reply = { error: string; refused: { key: string; reason: string }[] };

it.each([390, 1280])("B6 · %i px · Different here names both refusals and retries both edits without saving", async width => {
  const db = seed();
  onTestFinished(() => db.close());
  await markNewerEngine(db, FUNNEL);
  const bindings = { ...env(db), CACHE: makeKvStub().kv };
  const browser = await chromium.launch();
  onTestFinished(() => browser.close());
  const page = await browser.newPage({ viewport: { width, height: 1000 }, serviceWorkers: "block" });
  page.setDefaultTimeout(10_000);

  const plans: { sent: { changes: unknown }; status: number; reply: Reply }[] = [];
  const writes: string[] = [];
  await page.route("**/*", async route => {
    const req = route.request(), url = new URL(req.url());
    if (url.origin !== origin) return route.abort();
    if (req.method() === "PATCH") writes.push(url.pathname);
    const { ctx, promises } = ctxCapture();
    Object.assign(ctx, { exports: { PublicPage: { purgeTags: async () => ({ success: true }) } } });
    const res = await admin.request(url.pathname + url.search, {
      method: req.method(), headers: req.headers(), body: req.postData() ?? undefined,
    }, bindings, ctx);
    await Promise.all(promises);
    const body = Buffer.from(await res.arrayBuffer());
    if (url.pathname === api + "/looks/plan" && req.method() === "POST") {
      const sent = req.postDataJSON();
      if (sent.changes) plans.push({ sent, status: res.status, reply: JSON.parse(body.toString()) });
    }
    await route.fulfill({ status: res.status, headers: Object.fromEntries(res.headers), body });
  });

  // The second headline starts without a look. Check the whole section after each attempt.
  const stored = () => db.prepare("SELECT content_json FROM leadgen_sections WHERE public_id = ?").get(SEC.a);
  const before = stored();
  expect((await page.goto(origin + "/admin/leadgen/sections/" + SEC.a + "/edit?quote_id=61"))?.status()).toBe(200);
  await page.locator('[data-outline-path="components[1]"]:visible [data-outline-row="part"]').click();
  await page.locator('[data-insp-entry="part-headline"] [data-insp-tab-btn="Style"]').click();
  // T115 moves the fields and their refusal output into Style.
  const panel = headlineStyle(page);
  await revealSetting(panel.locator('[data-look-key="text.size"] [data-look-input] input'));
  expect(await panel.locator("[data-here-role]").inputValue()).toBe("headline");
  const row = (key: string) => panel.locator('[data-look-key="' + key + '"]');
  const field = (key: string) => row(key).locator("[data-look-input] input");
  const weights = row("text.weight").locator('select[aria-label="Text weight"]');
  await revealSetting(weights);
  expect(await weights.locator('option[value="look:400"]').textContent()).toBe("Regular");
  expect(await weights.locator('option[value="look:1000"]').count()).toBe(0);
  const save = page.locator("#lg-section-save");
  const said = page.locator("#lg-section-error");
  const status = panel.locator("[data-look-status]");
  const names = new Map<string, string>();
  for (const [key, value] of Object.entries(bad)) {
    await revealSetting(field(key));
    const label = row(key).locator("[data-part-caption]");
    names.set(key, await label.innerText());
    await field(key).fill(String(value));
    await field(key).blur();
  }

  // Include transient success notices and the canvas refresh suffix, even on the retry.
  const history = await panel.evaluateHandle(node => {
    const messages: string[] = [];
    type Change = { addedNodes: ArrayLike<{ textContent: string | null }> };
    const observer = new node.ownerDocument.defaultView!.MutationObserver((records: Change[]) => {
      for (const record of records) {
        for (const child of Array.from(record.addedNodes)) messages.push(child.textContent ?? "");
      }
      for (const note of node.querySelectorAll("[data-look-status]")) messages.push(note.textContent ?? "");
    });
    observer.observe(node, { childList: true, characterData: true, subtree: true });
    return () => { observer.disconnect(); return messages; };
  });
  // Each edit is tried as it is made, together with the one refused before it. Save tries both again, unchanged.
  await expect.poll(() => plans.length).toBe(2);
  await expect.poll(() => save.isEnabled()).toBe(true);
  for (const attempt of [1, 2]) {
    await save.click();
    await expect.poll(() => plans.length).toBe(2 + attempt);
    await page.locator("[data-insp-save-status]").filter({ hasText: /^Waiting for Different here:/ }).waitFor({ state: "hidden" });
    await expect.poll(() => panel.locator('[data-look-status][role="alert"]:visible').count()).toBe(2);
    expect(plans).toHaveLength(2 + attempt);
    const plan = plans[1 + attempt]!;
    expect(plan.sent).toMatchObject({
      scope: "part", targetId: SEC.a, role: "headline", part: { partType: "QuestionHeadline", partIndex: 1 },
    });
    expect(plan.sent.changes).toEqual(bad);
    expect(plan.status).toBe(400);
    expect(plan.reply.error).toMatch(/\S/);
    expect(plan.reply.refused.map(r => r.key).sort()).toEqual(Object.keys(bad).sort());
    // T115 puts each message at its own field and removes the duplicate banner.
    expect(await status.count()).toBe(2);
    for (const { key, reason } of plan.reply.refused) {
      const name = names.get(key)!;
      expect(name, key).toMatch(/\S/);
      expect(reason, key).toMatch(/\S/);
      const alert = row(key).locator('[data-look-status][role="alert"]');
      expect(await alert.isVisible(), key).toBe(true);
      expect.soft(await alert.innerText()).toBe(name + " needs a valid value.");
    }
    expect(await said.isVisible()).toBe(false);
    expect(writes).toEqual([]);
    expect(stored()).toEqual(before);
    for (const [key, value] of Object.entries(bad)) {
      expect(await field(key).isVisible(), key).toBe(true);
      expect.soft(await field(key).inputValue(), key).toBe(String(value));
    }
    expect(await save.isEnabled()).toBe(true);
  }
  const messages = await history.evaluate(read => read());
  await history.dispose();
  expect(messages.join(" ")).not.toContain("Saved.");
}, 60_000);
