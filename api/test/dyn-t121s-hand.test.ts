// By hand, second look at Look, Themes: what is stored and said in the rarer states. Throwaway.
import { it } from "vitest";
import { mkdirSync, writeFileSync } from "node:fs";
import { F12, startWorld, type World } from "./helpers/dyn-t121-world";
import { openThemes, quiet, js, reload } from "./helpers/dyn-t121-themes";
const DIR = process.env.HAND_PICTURES ?? "/tmp/hand-pictures"; mkdirSync(DIR, { recursive: true });
const S = `(() => { const v = e => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0 && getComputedStyle(e).visibility !== 'hidden' && (!e.checkVisibility || e.checkVisibility()); };
 const R = e => { if (!e) return null; const r = e.getBoundingClientRect(); return [r.left, r.top, r.right, r.bottom].map(Math.round); };
 const rows = {}; document.querySelectorAll('.lg-theme-rail [data-theme-role]').forEach(e => { rows[e.dataset.themeRole] = e.querySelector('[data-role-source]').textContent + ' | ' + getComputedStyle(e.querySelector('[data-role-swatch]')).backgroundColor; });
 const lists = {}; document.querySelectorAll('.lg-theme-rail [data-theme-key]').forEach(e => { if (e.value) lists[e.dataset.themeKey] = e.value; });
 const says = [...document.querySelectorAll('[role=status],[role=alert],.alert,#lg-quote-error,#lg-quote-ok,#lg-theme-canvas-status')].filter(v).map(e => [e.id, e.textContent.trim(), e.textContent.trim().split(/\\s+/).length, R(e)]).filter(x => x[1]);
 const f = document.getElementById('lg-theme-canvas-frame'), menu = document.querySelector('.lg-pick[open] .lg-pick-menu');
 return { rows, lists, strips: [...document.querySelectorAll('.lg-theme-rail .lg-fold .lg-pick-says:not([data-role-source])')].map(e => e.textContent), says, page: [innerWidth, innerHeight, document.documentElement.scrollWidth, document.documentElement.scrollHeight, Math.round(scrollY)],
 lib: R(document.querySelector('.lg-themes>.lg-board-left')), pane: R(document.getElementById('lg-theme-canvas-pane')), phone: R(f), inside: f.contentWindow && f.contentWindow.innerWidth, rail: R(document.getElementById('lg-theme-rail')), menu: R(menu), openBox: menu && R(menu.parentNode.firstElementChild),
 dot: (() => { const e = new Event('beforeunload', { cancelable: true }); window.dispatchEvent(e); return e.defaultPrevented; })() }; })()`;
for (const width of [1280, 390]) it("hand " + width, { timeout: 900_000 }, async () => {
  const log: Record<string, unknown> = {}; let n = 0;
  const save = () => writeFileSync(`${DIR}/s-measures-${width}.json`, JSON.stringify(log, null, 1));
  const snap = async (w: World, name: string, extra?: unknown) => { const k = "s" + String(++n).padStart(2, "0") + "-" + name; await w.page.waitForTimeout(250); log[k] = { ...(await js<object>(w.page, S).catch(e => ({ err: String(e) }))), extra }; await w.page.screenshot({ path: `${DIR}/${k}-${width}.png` }); save(); };
  const step = async (name: string, f: () => Promise<unknown>) => { try { await f(); } catch (e) { log["ERROR " + name] = String(e).slice(0, 600); save(); } };
  const box = (w: World, role: string) => w.page.locator(`[data-theme-role="${role}"] > details > summary`);
  const key = (w: World, k: string) => w.page.locator(`[data-theme-key="${k}"]`);
  const unfold = (w: World, name: RegExp) => w.page.locator(".lg-fold>summary").filter({ hasText: name }).evaluate(e => { (e.parentElement as unknown as { open: boolean }).open = true; e.scrollIntoView({ block: "start" }); });
  const sent = (w: World, from: number) => w.writes.slice(from).map(x => `${x.method} ${x.path.slice(-40)} ${x.status} ${JSON.stringify(x.body).slice(0, 900)}`);
  const press = async (w: World) => { await w.page.locator("#lg-variant-save").click(); await quiet(w); };
  const deaf = (w: World) => w.page.route("**/funnels/*/theme", r => r.request().method() === "PUT" ? r.abort() : r.fallback());
  const hears = (w: World) => w.page.unroute("**/funnels/*/theme");
  const pick = async (w: World, role: string, word: string) => { await box(w, role).click(); await w.page.locator(".lg-pick[open] .lg-pick-row").filter({ hasText: new RegExp("^" + word + "$") }).locator("span").last().click(); };
  const pad = "card_defaults.padding_px", mar = "card_defaults.margin_px";

  const w = await startWorld(width, { theme: F12, second: true }); await openThemes(w);
  await step("16 and Save at once", async () => { const from = w.writes.length; await unfold(w, /^Cards$/); await key(w, pad).fill("16"); await w.page.locator("#lg-variant-save").click(); await quiet(w); await snap(w, "16-save-at-once", { sent: sent(w, from), theme: w.theme(w.a) }); await reload(w); await snap(w, "16-reloaded"); });
  await step("list and Save at once", async () => { const from = w.writes.length; await key(w, "typography.size").selectOption("l"); await w.page.locator("#lg-variant-save").click(); await quiet(w); await snap(w, "list-save-at-once", sent(w, from)); });
  await step("next change after Saved", async () => { await key(w, "typography.size").selectOption("s"); await quiet(w); await snap(w, "change-after-saved"); });
  await step("headline of the other window", async () => { const o = await w.window(); await o.goto(w.edit + "#tab=themes", { waitUntil: "domcontentloaded" }); await quiet(w); await o.locator('[data-theme-key="typography.display"]').selectOption("playfair"); await quiet(w); await o.locator('[data-theme-role="text_primary"] > details > summary').click(); await o.waitForTimeout(400); await o.locator("#lg-theme-hex-value").fill("#cc0044"); await o.locator("#lg-theme-hex-apply").click(); await quiet(w); await o.close(); await key(w, "typography.body").selectOption("lexend"); await quiet(w); await snap(w, "other-window", { theme: w.theme(w.a), phone: await js(w.page, "(() => { const d = document.getElementById('lg-theme-canvas-frame').contentDocument; const e = [...d.querySelectorAll('body *')].filter(x => x.children.length === 0 && /Home/.test(x.textContent))[0]; const c = d.defaultView.getComputedStyle(e); return [e.textContent, c.fontFamily, c.color]; })()") }); });
  await step("other window took one away", async () => { await reload(w); const o = await w.window(); await o.goto(w.edit + "#tab=themes", { waitUntil: "domcontentloaded" }); await quiet(w); await o.locator('[data-theme-role="accent"] > details > summary').click(); await o.locator(".lg-pick[open] [data-role-reset]").click(); await quiet(w); await o.close(); await key(w, "typography.body").selectOption("roboto"); await quiet(w); await snap(w, "other-window-reset", w.theme(w.a)); });
  await w.close();
  const m = await startWorld(width, {});
  await m.close(); save();
});
