// @ts-nocheck -- a walk by hand through the states of the top, with pictures; thrown away afterwards.
import { appendFileSync } from "node:fs";
import { afterEach, describe, it } from "vitest";
import { startWorld, settle } from "./helpers/dyn-t117-editor";
const DIR = process.env.HAND_PICTURES ?? "/tmp";
let w; afterEach(async () => { await w?.close(); });
const T = { timeout: 900_000 };
for (const width of [390, 1280]) describe(`walk ${width}`, () => {
  const phone = width === 390;
  const log = (part, line) => { appendFileSync(`${DIR}/log-${part}-${width}.txt`, line + "\n"); };
  const pic = (page, part, name) => page.screenshot({ path: `${DIR}/${part}-${name}-${width}.png` });
  const step = async (part, name, f) => { try { await f(); } catch (e) { log(part, `FAULT IN WALK ${name}: ${String(e.message).split("\n").slice(0, 4).join(" ")}`); } };
  const look = page => page.evaluate(() => { const vis = e => e.getClientRects().length && e.getBoundingClientRect().width > 2 && getComputedStyle(e).clipPath !== "inset(50%)";
    const y = s => { const e = [...document.querySelectorAll(s)].find(vis); return e ? Math.round(e.getBoundingClientRect().top) + "/" + Math.round(e.getBoundingClientRect().height) : "-"; };
    const dot = document.querySelector(".lg-editor-head>.studio-unsaved"), all = [...document.querySelectorAll("#lg-quote-editor *, #lg-quote-editor")];
    const says = [...document.querySelectorAll("[role=alert],[role=status],#lg-quote-ok,#lg-quote-error,[data-board-held],.alert,.lg-board-inline-err")].filter(e => vis(e) && e !== dot && e.textContent.trim() && !e.closest("#lg-preview")).map(e => e.textContent.trim().slice(0, 110) + " @" + Math.round(e.getBoundingClientRect().top) + " h" + Math.round(e.getBoundingClientRect().height));
    return `tab ${document.querySelector(".lg-qgroup[aria-selected=true]").textContent}/${[...document.querySelectorAll('.lg-qtab.active,[data-insp-entry="fn-board"]:not([hidden])>.studio-tabs>[aria-selected=true]')].filter(vis).map(e => e.textContent)} rows ${y(".lg-editor-head")} ${y(".lg-qgroups")} ${y('.lg-qrow:not([hidden]),[data-insp-entry="fn-board"]:not([hidden])>.studio-tabs')} dot ${dot && !dot.hidden ? "ON" : "off"} wide ${document.documentElement.scrollWidth - innerWidth} says ${JSON.stringify([...new Set(says)])}`; });
  const go = async (page, hash = "") => { w.stay = false; await page.goto("about:blank"); await page.goto(w.edit + hash); await settle(page); };
  const board = (page, l) => page.locator(`[data-insp-entry="fn-board"] [data-insp-tab-btn="${l}"]`).click({ timeout: 5000 });
  const tab = async (page, g, l) => { await page.click(`.lg-qgroup[data-qgroup=${g}]`); await page.waitForTimeout(250); if (l && g !== "Screens") await page.locator(".lg-qrow:not([hidden]) .lg-qtab", { hasText: l }).first().click(); await page.waitForTimeout(450); if (l && g === "Screens") { await board(page, l); await page.waitForTimeout(350); } };
  /** Presses Back for real and stays: did it ask? */
  const back = async page => { const n = w.asked.length; w.stay = true; const url = page.url(); await page.click(".lg-top-back", { noWaitAfter: true }); await page.waitForTimeout(1200); const asked = w.asked.length - n; w.stay = false; return asked ? "ASKS " + asked : page.url() === url ? "no question, still here" : "no question, left"; };
  const N = s => `[data-insp-entry="fn-board"] [data-insp-tab="Name"] ${s}`;
  const newAct = async page => { const act = page.locator(N('[data-insp-control="fn-board/name/activity"] select')); const o = (await act.locator("option").allInnerTexts()).find(x => x.includes("New activity")); await act.selectOption({ label: o }); await page.waitForTimeout(700); return act; };

  const open = page => page.evaluate(() => ["menu", "checks", "preview"].filter((_, i) => { const e = document.querySelector([".lg-editor-head .builder-context[open]", ".lg-editor-head [data-checklist-body]:not([hidden])", "#lg-preview:not([hidden])"][i]); return e && (i !== 1 || e.getClientRects().length); }).join("+") || "none");
  const press = { menu: page => page.click(".lg-editor-head .builder-context>summary", { timeout: 4000 }), preview: page => page.click("#lg-preview-show", { timeout: 4000 }), checks: async page => { if (phone) { if (!/menu/.test(await open(page))) await press.menu(page); await page.click("[data-top-checks]", { timeout: 4000 }); } else await page.click(".lg-editor-head [data-checklist-show]", { timeout: 4000 }); } };
  const since = n => JSON.stringify(w.writes.slice(n).map(x => x.method + " " + x.path.replace(/.*leadgen/, "") + " " + x.body.slice(0, 120)));

  it("last", T, async () => {
    w = await startWorld(width, { other: true }); const page = w.page; let bad = true;
    await page.route("**/api/admin/**", r => bad && !/GET/.test(r.request().method()) && /alloc|experiment|variants/.test(r.request().url()) && !/preview/.test(r.request().url()) ? r.fulfill({ status: 500, contentType: "application/json", body: '{"error":"The server could not store it."}' }) : r.fallback());
    await step("last", "ab", async () => { await go(page); await tab(page, "Launch", "A/B"); await page.waitForTimeout(1200); const e = page.locator("[data-alloc-input]:visible").first(); await e.fill("50"); await e.blur(); await page.waitForTimeout(400); await page.click("#lg-save-allocations"); await page.waitForTimeout(1500); log("last", "A/B refused: " + await look(page)); await tab(page, "Screens", "Pages"); log("last", "  Screens: " + await look(page)); await pic(page, "last", "ab-screens"); await tab(page, "Logic", "Flow"); log("last", "  Flow: " + await look(page));
      await go(page); await tab(page, "Launch", "A/B"); await page.waitForTimeout(1200); await page.locator("[data-alloc-input]:visible").first().fill("700"); await page.click("#lg-save-allocations"); await page.waitForTimeout(800); log("last", "A/B 700: " + await look(page)); await tab(page, "Screens", "Pages"); log("last", "  Screens: " + await look(page)); });
    await step("last", "warning", async () => { const e = (path, scope, message, severity) => ({ path, scope, message, severity, fix_url: null }); await page.route(u => /\/quotes\/[^/]+\/activation$/.test(u.pathname), async r => { const b = await (await w.kit.ask(new URL(r.request().url()).pathname, {})).json(); b.activation_preflight = { ok: true, blocks: [], problems: [e("w", "section", "Only a warning.", "warning")] }; return r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(b) }); }); await go(page); await page.waitForTimeout(800); if (phone) { await page.click(".lg-editor-head .builder-context>summary"); await page.click("[data-top-checks]"); } else await page.click(".lg-editor-head [data-checklist-show]"); await page.waitForTimeout(1800); await pic(page, "last", "warning"); log("last", "warning: " + await page.evaluate(() => [...document.querySelectorAll(".lg-editor-head [data-checklist-state]")].map(e => e.textContent + " h" + Math.round(e.getBoundingClientRect().height)).join(" | "))); });
  });
});
