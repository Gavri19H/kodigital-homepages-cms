import { afterAll, beforeAll, describe, expect } from "vitest";
import { chromium, type Browser, type Page } from "playwright";
import admin from "../src/admin/router";
import { startRig, type Rig } from "./helpers/dyn-t11-rig";
import { markOlderEngine } from "./helpers/dyn-look-engine-marker";
import { ctxCapture } from "./helpers/leadgen-analytics-harness";

type Obj = Record<string, any>;
type Engine = "older" | "newer";
const ENGINES: Engine[] = ["older", "newer"];
const MAIN: Record<Engine, RegExp> = { older: /^\/lg\/runtime\/\d+\.js$/, newer: /^\/lg\/runtime\/dyn\/engine\.[^/]+\.js$/ };
const UA = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1";
const question = (type: string, key: string, answer_type: string, required: boolean, props: Obj = {}, more: Obj = {}) =>
  ({ type, question_id: "q_" + key, question_key: key, internal_field: key, answer_type, required, props: { label: "Your " + key, ...props }, ...more });
const CHOICES = [["Harbor view", "kestrel"], ["Meadow view", "bramble"], ["Hilltop view", "juniper"]].map(([label, value]) => ({ label, value, analytics_id: value }));
const zip = (must: boolean) => question("ZIPInputQuestion", "zip", "string", must);
let rig: Rig, browser: Browser, made = 0;
async function api(method: string, path: string, body?: unknown): Promise<Obj> {
  const { ctx, promises } = ctxCapture();
  Object.assign(ctx, { exports: { PublicPage: { purgeTags: async () => ({ success: true }) } } });
  const res = await admin.request("/api/admin/leadgen" + path, { method, headers: { "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) }, rig.bindings, ctx);
  await Promise.all(promises);
  const text = await res.text();
  if (!res.ok) throw new Error(`${method} ${path}: ${res.status} ${text.slice(0, 700)}`);
  return text ? JSON.parse(text) : {};
}

async function make(engine: Engine, parts: Obj[]): Promise<string> {
  const slug = `t24-${++made}`;
  const screen = (no: number, components: Obj[], button = true) => api("POST", "/sections", {
    section_name: `${slug} screen ${no}`, activity: "quote_funnel", vertical: "life", status: "active", headline_text: "Screen " + no, continue_mode: button ? "button" : "auto_advance",
    content_json: { components: [...components, ...(button ? [{ type: "ContinueButton", question_id: "b_go", props: { label: "Continue" } }] : [])] }
  });
  const one = await screen(1, parts);
  const two = await screen(2, [zip(true)]);
  const three = await screen(3, [question("FreeTextQuestion", "last", "string", true, { label: "SCREEN THREE" })]);
  const q = await api("POST", "/quotes", { quote_name: "Quote " + slug, activity: "quote_funnel", verticals: ["life"] });
  const f = q.funnels[0];
  await api("PUT", "/variants/" + f.variants[0].public_id, { sections: [{ section_id: two.id, position: 0 }, { section_id: three.id, position: 1 }] });
  const shared = await api("GET", `/quotes/${q.public_id}/shared-page`);
  await api(shared.shared_page ? "PUT" : "POST", `/quotes/${q.public_id}/shared-page`, { sections: [{ section_id: one.id }] });
  // The town fills itself by the ZIP where the funnel shows earlier answers (its setting, newer engine only).
  if (engine === "older") await markOlderEngine(rig.bindings.DB, f.public_id);
  await api("PUT", `/quotes/${q.public_id}/activation/visitor`, { enabled: true, slug });
  return slug;
}
beforeAll(async () => { rig = await startRig(); browser = await chromium.launch({ args: ["--host-resolver-rules=MAP *.localhost 127.0.0.1"] }); }, 120_000);
afterAll(async () => { await browser?.close(); await rig?.stop(); });

import { defaultVisualProps } from "../src/public/leadgen/dynamic/l6/visual-model";
import { proof } from "./helpers/dyn-t481-cases";

const text = (question_id: string, words: string) => ({ type: "TextBlock", question_id, props: { role: "body", text: words } });
const questions = ["When?", "Where?", "How?"];
const folds = questions.map((q, i) => ({ type: "Stack", question_id: "fold_" + i, props: { dyn: { show_as: { mode: "collapsible" } } },
  children: [text("question_" + i, q), text("answer_" + i, "Answer number " + i)] }));
const scales = ["thin", "medium", "thick"].map((scale_thickness, i) => ({
  type: "Visual", question_id: "scale_" + i, props: {
    ...defaultVisualProps("scale"), scale: { zones: [{ upto: 50, label: "Lower", tone: "good" }, { upto: 100, label: "Upper", tone: "bad" }], you_label: "You" },
    dyn: { chart: { scale_thickness, zone_labels: i === 1 ? "hidden" : "under" } },
  },
}));

// T24 Visit.start with the script released. Share the first screen, then advance to ZIP.
describe("piece 4", () => {
  for (const width of [390, 1280]) describe(String(width), () => {
    let p: Page;
    async function start() {
      if (p) return p;
      const slug = await make("newer", [...folds, ...scales]);
      const ctx = await browser.newContext({ viewport: { width, height: 844 }, userAgent: UA, hasTouch: true, isMobile: width === 390 });
      const page = await ctx.newPage();
      page.setDefaultTimeout(8000);
      await page.route("**/lg/dyn/l1/zip-town**", route => route.fulfill({ json: { city: "New York", state: "NY" } }));
      const answer = await page.goto(rig.origin + "/lg/" + slug);
      expect(answer?.status()).toBe(200);
      p = page;
      return page;
    }
    proof(21, width, "FAQ opens with every answer folded → press second question, only its answer opens", async () => {
      const page = await start();
      const toggles = page.locator("[data-lg-fold-toggle]:visible");
      expect(await toggles.count()).toBe(questions.length);
      const visible = () => Promise.all(questions.map((_, i) => page.getByText("Answer number " + i, { exact: true }).isVisible()));
      expect(await visible()).toEqual([false, false, false]);
      await toggles.nth(1).click();
      await expect.poll(visible).toEqual([false, true, false]);
    });
    proof(23, width, "Thin, Medium hidden, Thick → 6/10/16 px and only middle zone labels absent", async () => {
      const page = await start();
      const charts = page.locator('[data-lg-dyn-id="scale"]:visible');
      await charts.nth(2).locator("[data-lg-dyn-scale-bar]").waitFor();
      const readings = [];
      for (const c of await charts.all()) readings.push([
        (await c.locator("[data-lg-dyn-scale-bar]").boundingBox())?.height,
        await c.getByText("Lower", { exact: true }).isVisible(), await c.getByText("Upper", { exact: true }).isVisible(),
      ]);
      expect(readings).toEqual([[6,true,true],[10,false,false],[16,true,true]]);
    });
    proof(16, width, "enter ZIP, reload screen three, Back → stored ZIP visible immediately", async () => {
      const page = await start();
      const next = page.getByRole("button", { name: "Continue", exact: true });
      await next.click();
      const input = page.locator('input[data-lg-field="zip"], [data-lg-field="zip"] input').first();
      await input.pressSequentially("10001", { delay: 25 });
      await input.press("Tab");
      await next.click();
      const third = page.getByText("SCREEN THREE", { exact: true });
      await third.waitFor();
      await page.reload();
      await third.waitFor();
  const stored = (): Promise<Record<string, string>> => page.evaluate(() => {
    const out: Record<string, string> = {}, kept = (globalThis as any).sessionStorage;
    for (const key of Object.keys(kept)) { try { for (const [name, a] of Object.entries<any>(JSON.parse(kept[key]).answers ?? {})) out[name] = `${a.value} ${a.answer_source}`; } catch { /* not the answers */ } }
    return out;
  });
      expect((await stored()).zip).toBe("10001 user_selected");
      await page.getByText("Back", { exact: true }).filter({ visible: true }).first().click();
      await input.waitFor();
      expect(await input.inputValue()).toBe("10001");
    });
  });
});
