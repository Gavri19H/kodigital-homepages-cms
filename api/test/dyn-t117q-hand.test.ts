// @ts-nocheck -- a walk by hand, with pictures; thrown away afterwards.
import { appendFileSync } from "node:fs";
import { afterEach, describe, expect, it } from "vitest";
import { startWorld, settle } from "./helpers/dyn-t117-editor";
const DIR = process.env.HAND_PICTURES ?? "/tmp";
let w; afterEach(async () => { await w?.close(); });
const T = { timeout: 900_000 };
for (const width of [390, 1280]) describe(`walk ${width}`, () => {
  const log = (part, line) => appendFileSync(`${DIR}/log-${part}-${width}.txt`, line + "\n");
  const pic = (page, part, name) => page.screenshot({ path: `${DIR}/${part}-${name}-${width}.png` });
  const step = async (part, name, f) => { try { await f(); } catch (e) { log(part, `FAULT IN WALK ${name}: ${String(e.message).split("\n").slice(0, 4).join(" ")}`); } };
  const look = page => page.evaluate(() => { const vis = e => e.getClientRects().length && e.getBoundingClientRect().width > 2 && getComputedStyle(e).clipPath !== "inset(50%)";
    const dot = document.querySelector(".lg-editor-head>.studio-unsaved");
    const says = [...document.querySelectorAll("[role=alert],[role=status],#lg-quote-ok,#lg-quote-error,[data-board-held],.lg-insp-control span")].filter(e => vis(e) && e !== dot && e.textContent.trim() && !e.children.length && !e.closest("#lg-preview") && (!e.matches("span") || /Choose a|Pick a/.test(e.textContent))).map(e => { const r = e.getBoundingClientRect(), x = document.elementFromPoint(r.left + 5, r.top + r.height / 2); return e.textContent.trim().slice(0, 170) + (r.top >= 0 && r.bottom <= innerHeight && x && (e.contains(x) || x.contains(e)) ? " IN SIGHT" : " out of sight") + " @" + Math.round(r.top); });
    return `${document.querySelector(".lg-qgroup[aria-selected=true]").textContent}/${[...document.querySelectorAll('.lg-qtab.active,[data-insp-entry="fn-board"]:not([hidden])>.studio-tabs>[aria-selected=true]')].filter(vis).map(e => e.textContent)} dot ${dot && !dot.hidden ? "ON" : "off"} wide ${document.documentElement.scrollWidth - innerWidth} says ${JSON.stringify([...new Set(says)])}`; });
  const go = async (page, hash = "") => { w.stay = false; await page.goto("about:blank"); await page.goto(w.edit + hash); await settle(page); };
  const board = (page, l) => page.locator(`[data-insp-entry="fn-board"] [data-insp-tab-btn="${l}"]`).click({ timeout: 5000 });
  const tab = async (page, g, l) => { await page.click(`.lg-qgroup[data-qgroup=${g}]`); await page.waitForTimeout(250); if (l && g !== "Screens") await page.locator(".lg-qrow:not([hidden]) .lg-qtab", { hasText: l }).first().click(); await page.waitForTimeout(450); if (l && g === "Screens") { await board(page, l); await page.waitForTimeout(350); } };
  const N = s => `[data-insp-entry="fn-board"] [data-insp-tab="Name"] ${s}`;
  const act = page => page.locator(N('[data-insp-control="fn-board/name/activity"] select'));
  const newAct = async page => { const o = (await act(page).locator("option").allInnerTexts()).find(x => x.includes("New activity")); await act(page).selectOption({ label: o }); await page.waitForTimeout(700); };
  const name = page => page.locator(N('[data-insp-control="fn-board/name/name"] input'));
  const save = async page => { await page.click("#lg-variant-save"); await page.waitForTimeout(1800); };
  const since = n => JSON.stringify(w.writes.slice(n).map(x => x.method + " " + x.path.replace(/.*leadgen/, "") + " " + x.body.slice(0, 160)));
  const ways = { Look: p => p.click(".lg-qgroup[data-qgroup=Look]"), Logic: p => p.click(".lg-qgroup[data-qgroup=Logic]"), Data: p => p.click(".lg-qgroup[data-qgroup=Data]"), Launch: p => p.click(".lg-qgroup[data-qgroup=Launch]"), Publish: async p => { if (await p.locator("#lg-publish-goto:visible").count()) await p.click("#lg-publish-goto"); else { await p.click(".lg-editor-head .builder-context>summary"); await p.locator(".lg-editor-head .builder-context").getByText(/^Publish/).first().click({ timeout: 4000 }); } } };

  it("data", T, async () => {
    w = await startWorld(width, { other: true }); const page = w.page; await go(page, "#tab=dyn-connectors"); await page.waitForTimeout(1200);
    const line = async () => page.evaluate(() => { const e = document.getElementById("lg-quote-error"), d = document.querySelector(".studio-unsaved"); return { line: e && !e.hidden ? e.textContent : "", dot: !d.hidden }; });
    const s = async n => { await page.waitForTimeout(900); const l = await line(); log("data", `${n}: ${JSON.stringify(l)} ${await look(page)}`); await page.evaluate(() => scrollTo(0, 0)); await pic(page, "data", n); return l; };
    const dlg = page.locator("dialog[open]"), own = async () => { await page.locator("[data-l11-save]").click(); await page.waitForTimeout(1500); };
    const rename = async n => { await page.locator("[data-l11-edit]:visible").first().click(); await dlg.locator("[name=name]").fill(n); await dlg.locator("[data-l11-done]").click(); };
    await page.locator("[data-l11-add]:visible").click(); await page.locator("dialog[open] button", { hasText: "Amplitude" }).first().click(); await dlg.locator("input[type=password]").first().fill("local-key-1357"); await dlg.getByText("Save key").first().click(); await page.waitForTimeout(900); await dlg.locator("[data-l11-done]").click(); await own();
    expect(await s("1-start")).toEqual({ line: "", dot: false });
    await rename("Renamed"); await save(page); let l = await s("2-top-save"); expect(l.line).toContain("Unsaved changes in another tab"); expect(l.dot).toBe(true);
    await own(); expect(await s("3-own-save")).toEqual({ line: "", dot: false });
    await rename("Again"); await save(page); await tab(page, "Screens", "Name"); await name(page).fill("Summer"); await tab(page, "Data"); await own();
    l = await s("4-name-unsaved"); expect(l.line).toContain("Unsaved changes in"); expect(l.dot).toBe(true);
    await save(page); l = await s("5-all-saved"); expect(l.line).toBe(""); expect(l.dot).toBe(false);
  });
});
