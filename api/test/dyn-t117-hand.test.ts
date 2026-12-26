// A look at the seven panels as a person meets them (words, fields, buttons, requests). No expectation; throwaway.
import { it } from "vitest";
import { byEdit, pick, press, say, settle, startWorld, onTop } from "./helpers/dyn-t117-editor";
import { mkdirSync } from "node:fs";
const DIR = process.env.HAND_PICTURES || "/tmp/hand"; mkdirSync(DIR, { recursive: true });
for (const width of [1280, 390]) it("look " + width, { timeout: 600_000 }, async () => {
  const w = await startWorld(width, { second: true }); await byEdit(w); const page = w.page; let n = 0, seen = 0;
  const look = async (what: string) => { await settle(page).catch(() => {}); const d = await page.evaluate(`(() => { const F = [...document.querySelectorAll("input:not([type=hidden]), select, textarea")].filter(T117.seen).map(e => [e.tagName[0] + ":" + e.type, e.getAttribute("aria-label") || e.labels?.[0]?.innerText || e.placeholder, String(e.value).slice(0, 30), Object.keys(e.dataset).filter(k => !/t117/.test(k)).join()].join("~"));
      const B = [...document.querySelectorAll("button, summary, a[href]")].filter(T117.seen).map(e => (e.innerText || e.ariaLabel || "").trim().replace(/\\s+/g, " ").slice(0, 40) + (e.disabled ? "(off)" : "") + "{" + Object.keys(e.dataset).filter(k => !/t117/.test(k)).join() + "}"); return { F: F.slice(0, 45), B: B.slice(12, 80), words: T117.panel().slice(0, 1200) }; })()`).catch(e => String(e));
    say(`${width} ${what}`, { d, w: width > 800 ? w.writes.slice(seen).map(x => [x.method, x.path, x.body.slice(0, 500)]) : 0 }); seen = w.writes.length; await page.screenshot({ path: `${DIR}/${++n}-${what.replace(/\W+/g, "-")}-${width}.png` }); };
  const go = async (name: string, f: () => Promise<unknown>) => { try { await f(); } catch (e) { say(name + " STOPPED", String(e).slice(0, 700)); } await look(name); };
  const again = async () => { await page.goto("about:blank"); await page.goto(w.edit); await settle(page); };
  await go("variables", () => pick(page, "Logic", "Variables"));
  for (const t of ["Timer", "Samples", "Save"]) await go("variables " + t, () => press(page, t));
  await again(); await go("popups", () => pick(page, "Logic", "Pop-ups")); await go("popups add", () => press(page, "/^\\+|^(add|new)/"));
  await again(); await go("flow", () => pick(page, "Logic", "Flow"));
  await again(); await go("data", () => pick(page, "Data")); await go("data web", () => press(page, "Web address")); await go("data row", () => press(page, "/Row on/"));
  await again(); await go("ab", () => pick(page, "Launch", "A/B")); await go("ab create", () => press(page, "Create A/B test")); await go("ab start", () => press(page, "/^Start/")); await go("ab add", () => press(page, "/^Add variant/"));
  await again(); await go("activation", () => pick(page, "Launch", "Activation"));
  await again(); await go("settings", () => pick(page, "Screens", "Settings"));
  await w.close();
});
