// P06 TA-1: in the Studio canvas a button pinned to the bottom stays in sight over the funnel's footer, as on the visitor's
// page. The real editor page runs in Chromium with its own scripts; the admin router answers every request, nothing leaves
// this machine. Only sample words. Design: S0, REQUESTS.csv "footer over a button pinned to the bottom".
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { chromium, type Browser, type Page } from "playwright";
import admin from "../src/admin/router";
import { setup, teardown } from "./helpers/dyn-look-check7-pages";
import { ctxCapture, settle } from "./helpers/leadgen-analytics-harness";

type Obj = Record<string, unknown>;
const TIMEOUT = 300_000, ORIGIN = "https://editor.invalid";
const PIN = '.lg-continue[data-lg-pin="bottom"]';
let browser: Browser, page: Page;

beforeAll(async () => {
  const h = await setup(), stage = h.everyPart!, section = stage.sections.find(s => s.section_name === "part-button")!;
  const frame = JSON.parse(String(stage.funnel.frame_config_json)) as Obj;
  frame.footer = { ...(frame.footer as Obj), enabled: true, show_on: "all", blocks: Array.from({ length: 12 }, () => ({ type: "about_paragraph", text: "Sample line" })) };
  delete frame.images; // the footer is the last region, as on an ordinary funnel; its short lines do not wrap at either size
  h.db.prepare("UPDATE leadgen_funnels SET frame_config_json=? WHERE id=?").run(JSON.stringify(frame), stage.funnel.id);
  const content = JSON.parse(String(section.content_json)) as { components: { props?: Obj }[] }, button = content.components[1]!;
  button.props = { ...button.props, dyn: { ...(button.props?.dyn as Obj), stick: { to: "bottom" } } };
  h.db.prepare("UPDATE leadgen_sections SET content_json=? WHERE id=?").run(JSON.stringify(content), section.id);
  const quote = h.db.prepare("SELECT public_id FROM leadgen_quotes WHERE id=?").get(stage.funnel.quote_id) as { public_id: string };

  browser = await chromium.launch();
  page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
  await page.route("**/*", async route => {
    const req = route.request(), url = new URL(req.url());
    if (url.origin !== ORIGIN) return route.abort();
    const { ctx, promises } = ctxCapture();
    const res = await admin.request(url.pathname + url.search, { method: req.method(), headers: { "content-type": "application/json" }, body: req.postData() ?? undefined }, h.env, ctx);
    await settle(promises);
    await route.fulfill({ status: res.status, contentType: res.headers.get("content-type") ?? "text/plain", body: Buffer.from(await res.arrayBuffer()) });
  });
  await page.goto(`${ORIGIN}/admin/leadgen/sections/${String(section.public_id)}/edit?quote_id=${quote.public_id}`);
}, TIMEOUT);
afterAll(async () => { await browser?.close(); await teardown(); }, TIMEOUT);

describe("a pinned button and the footer in the Studio canvas", () => {
  for (const device of ["mobile", "desktop"]) it(`the pinned button is on top of the footer ${device}`, async () => {
    await page.locator(`[data-canvas-switch="${device}"]`).first().click();
    const canvas = page.frameLocator("#lg-studio-canvas-frame");
    await canvas.locator(".lg-frame-footer").waitFor({ state: "attached", timeout: 60_000 });
    await canvas.locator(PIN).waitFor({ state: "attached", timeout: 60_000 });
    await expect.poll(() => canvas.locator("body").evaluate(`(() => {
      const pin = document.querySelector('${PIN}'), footer = document.querySelector(".lg-frame-footer");
      if (!pin || !footer) return "NOT DRAWN (not a red)";
      // read in the middle of the strip where the footer reaches under the button
      const b = pin.getBoundingClientRect(), f = footer.getBoundingClientRect(), x = b.x + b.width / 2, from = Math.max(b.top, f.top), to = Math.min(b.bottom, f.bottom), y = (from + to) / 2;
      if (to - from < 8) return "NOT MEASURED (not a red): the footer is at " + Math.round(f.top) + " to " + Math.round(f.bottom) + ", the button at " + Math.round(b.top) + " to " + Math.round(b.bottom);
      const top = document.elementFromPoint(x, y);
      return pin.contains(top) ? "button on top" : footer.contains(top) ? "footer on top" : "something else on top: " + (top ? top.tagName + "." + top.className : "nothing");
    })()`), { timeout: 10_000 }).toBe("button on top");
  }, TIMEOUT);
});
