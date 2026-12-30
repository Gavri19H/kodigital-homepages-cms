import { expect, it } from "vitest";
import { mkdirSync } from "node:fs";
import { hold, isHeld } from "./helpers/dyn-t260";
import { API, editSection } from "./helpers/t39-stage";
import { ready } from "./helpers/page-ready";
import { editor, go_on, openStage, text, WIDTHS } from "./helpers/t41-stage";

// The world as measured live on 30 Dec 2026: 30 quotes, the last of the reads in after about 4 s, a drawing in 1.3 s.
// Slow is not failed: what does a person see, every 100 ms, on opening and on Save?
const READS = /\/quotes\?|\/funnels(\/|$|\?)|\/usage$|\/activation$|\/structure$/;
type Look = { page: number; at: number; words: string; role: string; canvas: "none" | "bare" | "framed"; gap: number; tall: number; retry: boolean };

function watch() {
  const w = globalThis as any;
  if (w !== w.top) return;
  const began = w.Date.now();
  w.setInterval(() => {
    const doc = w.document, status = doc.querySelector("[data-preview-status]"), box = doc.querySelector(".studio-cell-canvas");
    if (!status || !box) return;
    const frame = doc.querySelector("#lg-studio-canvas-frame"), card = frame?.contentDocument?.querySelector(".lg-card-panel");
    const shown = card?.getBoundingClientRect().width && frame.checkVisibility({ checkVisibilityCSS: true });
    w.looked({ page: began, at: w.Date.now() - began, words: status.textContent, role: status.getAttribute("role"),
      canvas: !shown ? "none" : card.closest(".lg-frame-slot") ? "framed" : "bare",
      gap: Math.round(box.getBoundingClientRect().top - doc.querySelector(".studio-canvas-controls").getBoundingClientRect().bottom),
      tall: Math.round(box.getBoundingClientRect().height), retry: !doc.querySelector("[data-preview-retry]").hidden });
  }, 100);
}
type Tab = Awaited<ReturnType<typeof editor>>;
type Stage = Awaited<ReturnType<typeof openStage>>;
async function framed(stage: Stage, name: string, template = "centered") {
  const quote = await stage.quote(name, [{ headline: "Opening", parts: [
    { type: "CardPanel", question_id: "picked", props: { padding: "s" }, children: [text("inside", "Details")] }, go_on(),
  ] }]);
  await stage.send("PUT", `/funnels/${quote.funnel}/frame`, { frame_config_json: { version: 1, template } });
  return { ...quote, url: editSection(quote.sections[0]!, quote.id) };
}
async function type(page: Tab, words: string) {
  const canvas = page.frameLocator("#lg-studio-canvas-frame");
  await canvas.locator('[data-question-id="inside"]').dblclick();
  await canvas.locator('[contenteditable="true"]').waitFor();
  await page.keyboard.press("ControlOrMeta+a");
  await page.keyboard.type(words);
}
const runs = (list: Look[], of: (l: Look) => unknown) => list.map(of).filter((x, i, all) => x !== all[i - 1]);


void [hold, isHeld, ready, watch, runs];
mkdirSync("hand-pics", { recursive: true });
for (const width of WIDTHS) it(`pictures of a slow opening, a Save and a hang ${width}`, async () => {
  const stage = await openStage({ seedOffers: false, ordinaryBrowser: true });
  try {
    const quote = await framed(stage, "Slow world");
    for (let n = 1; n < 30; n++) await stage.send("POST", "/quotes", { quote_name: `Other ${n}`, funnel_name: `Other ${n}`, activity: "quote_funnel", verticals: ["finance"], status: "active" });
    const page = await editor(stage, width); let hang = false;
    await page.route(url => url.pathname.startsWith(API), async route => {
      const r = route.request(), url = new URL(r.url()), draws = url.pathname.endsWith("/sections/preview");
      if (hang && /\/quotes\?/.test(url.pathname + url.search)) return;
      if (draws || r.method() === "GET" && READS.test(url.pathname + url.search)) await new Promise(done => setTimeout(done, draws ? 1300 : 700));
      await route.fallback().catch(() => {});
    });
    const status = page.locator("[data-preview-status]"), retry = page.locator("[data-preview-retry]"), t0 = { at: 0 };
    const shot = async (name: string) => { const at = Date.now() - t0.at; await page.screenshot({ path: `hand-pics/${width}-${name}.png` }).catch(() => {}); console.log(`PIC ${width} ${name} at ${at} ms: "${await status.textContent({ timeout: 500 }).catch(() => "?")}" retry ${await retry.isVisible().catch(() => "?")}`); };
    const row = async (what: string, times: number[]) => { t0.at = Date.now(); for (const t of times) { const left = t - (Date.now() - t0.at); if (left > 0) await new Promise(r => setTimeout(r, left)); await shot(`${what}-${String(t).padStart(5, "0")}`); } };
    const canvas = page.frameLocator("#lg-studio-canvas-frame");
    const go = page.goto(quote.url, { waitUntil: "commit" }); await go;
    await row("1-opening", [900, 1800, 2700, 3400, 4200, 5200, 6500, 8000, 10000]);
    await canvas.locator(".lg-frame-slot .lg-card-panel").waitFor({ timeout: 40000 });
    await page.locator("[data-preview-status]:empty").waitFor({ state: "attached" });
    await type(page, "Typed words"); await page.keyboard.press("Enter");
    await row("2-typed", [300, 1600, 3000]);
    await page.locator("#lg-section-save").click();
    const everyone = page.locator("[data-insp-save-all]").filter({ visible: true }).first();
    await everyone.waitFor({ timeout: 1500 }).then(() => everyone.click(), () => {});
    await row("3-save", [400, 1200, 2200, 3200, 4500, 6000, 8000, 11000]);
    await canvas.locator(".lg-frame-slot .lg-card-panel").waitFor({ timeout: 40000 });
    await page.locator("[data-preview-status]:empty").waitFor({ state: "attached" });
    hang = true;
    await page.locator("[data-preview-refresh]").evaluate((el: any) => el.click());
    await row("4-hang", [1000, 4000, 15000, 21500]);
    hang = false;
    await retry.click();
    await row("5-retry", [500, 3000, 7000, 10000]);
    expect(await canvas.locator(".lg-frame-slot").getByText("Typed words").count()).toBeGreaterThan(0);
  } finally { await stage.close(); }
}, 240_000);
