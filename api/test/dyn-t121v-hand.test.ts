// By hand, last look at Look, Themes: every state, and what the looks before did not walk. Throwaway.
import { it } from "vitest";
import { mkdirSync, writeFileSync } from "node:fs";
import { B, F12, NAMES, VISITOR, startWorld, type World } from "./helpers/dyn-t121-world";
import { openThemes, quiet, js, reload, section, ready, EYES, drawn } from "./helpers/dyn-t121-themes";
const DIR = process.env.HAND_PICTURES ?? "/tmp/hand-pictures"; mkdirSync(DIR, { recursive: true });
const S = `(() => { const v = e => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0 && getComputedStyle(e).visibility !== 'hidden' && (!e.checkVisibility || e.checkVisibility()); };
 const R = e => { if (!e) return null; const r = e.getBoundingClientRect(); return [r.left, r.top, r.right, r.bottom].map(Math.round); };
 const rows = {}; document.querySelectorAll('.lg-theme-rail [data-theme-role]').forEach(e => { rows[e.dataset.themeRole] = e.querySelector('[data-role-source]').textContent + ' | ' + getComputedStyle(e.querySelector('[data-role-swatch]')).backgroundColor; });
 const lists = {}; document.querySelectorAll('.lg-theme-rail [data-theme-key]').forEach(e => { if (e.value) lists[e.dataset.themeKey] = e.value; });
 const says = [...document.querySelectorAll('[role=status],[role=alert],.alert,#lg-quote-error,#lg-quote-ok,#lg-theme-canvas-status,#lg-theme-preset-help,.lg-override-note')].filter(v).map(e => [e.id, e.textContent.trim(), e.textContent.trim().split(/\\s+/).length, R(e)]).filter(x => x[1]);
 const f = document.getElementById('lg-theme-canvas-frame'), menu = document.querySelector('.lg-pick[open] .lg-pick-menu'), d = f && f.contentDocument;
 const look = q => { const e = d && d.querySelector(q); if (!e) return null; const c = d.defaultView.getComputedStyle(e); return [q, e.textContent.trim().slice(0, 30), c.color, c.backgroundColor, c.fontFamily.slice(0, 30), c.fontSize, c.padding, c.borderTopColor]; };
 const cut = [...document.querySelectorAll('.lg-themes *')].filter(e => v(e) && e.scrollWidth > e.clientWidth + 1 && getComputedStyle(e).overflowX !== 'visible' && e.clientWidth).map(e => (e.id || e.className) + ': ' + e.textContent.trim().slice(0, 50)).slice(0, 8);
 return { rows, lists, strips: [...document.querySelectorAll('.lg-theme-rail .lg-fold .lg-pick-says:not([data-role-source])')].map(e => e.textContent), says, cut, page: [innerWidth, innerHeight, document.documentElement.scrollWidth, document.documentElement.scrollHeight, Math.round(scrollY)],
 lib: R(document.querySelector('.lg-themes>.lg-board-left')), pane: R(document.getElementById('lg-theme-canvas-pane')), phone: R(f), inside: f && f.contentWindow && f.contentWindow.innerWidth, inPhone: [look('h1,h2,[class*=headline]'), look('button'), look('[class*=card]')], rail: R(document.getElementById('lg-theme-rail')), menu: R(menu), openBox: menu && R(menu.parentNode.firstElementChild),
 dot: (() => { const e = document.querySelector('.studio-unsaved'); return !!e && !e.hidden; })(), at: document.activeElement && (document.activeElement.id || document.activeElement.getAttribute('aria-label') || document.activeElement.className) }; })()`;
type Step = (name: string, f: () => Promise<unknown>) => Promise<void>;
function hand(part: string, width: number) {
  const log: Record<string, unknown> = {}; let n = 0;
  const save = () => writeFileSync(`${DIR}/${part}-measures-${width}.json`, JSON.stringify(log, null, 1));
  const shot = async (page: World["page"], name: string, extra?: unknown) => { const k = part + String(++n).padStart(2, "0") + "-" + name; await page.waitForTimeout(400); log[k] = { ...(await js<object>(page, S).catch(e => ({ err: String(e).slice(0, 200) }))), extra }; await page.screenshot({ path: `${DIR}/${k}-${width}.png` }); save(); };
  const snap = (w: World, name: string, extra?: unknown) => shot(w.page, name, extra);
  const step: Step = async (name, f) => { try { await f(); } catch (e) { log["ERROR " + name] = String(e).slice(0, 500); save(); } };
  return { log, save, shot, snap, step };
}
const box = (w: World, role: string) => w.page.locator(`[data-theme-role="${role}"] > details > summary`);
const key = (w: World, k: string) => w.page.locator(`[data-theme-key="${k}"]`);
const unfold = (w: World, name: string) => w.page.locator(".lg-fold>summary").filter({ hasText: new RegExp("^" + name + "$") }).evaluate(e => { document.querySelectorAll(".lg-fold").forEach(x => { (x as unknown as { open: boolean }).open = x === e.parentElement; }); e.scrollIntoView({ block: "start" }); });
const sent = (w: World, from: number) => w.writes.slice(from).map(x => `${x.method} ${x.path.slice(-40)} ${x.status} ${JSON.stringify(x.body).slice(0, 700)}`);
const press = async (w: World) => { await w.page.locator("#lg-variant-save").click(); await quiet(w); };
const block = (w: World, status = 0) => w.page.route("**/funnels/*/theme", r => r.request().method() !== "PUT" ? r.fallback() : status ? r.fulfill({ status, contentType: "application/json", body: '{"error":"boom"}' }) : r.abort());
const free = (w: World) => w.page.unroute("**/funnels/*/theme");
const pick = async (w: World, role: string, word: string) => { await box(w, role).click(); await w.page.locator(".lg-pick[open] .lg-pick-row").filter({ hasText: new RegExp("^" + word + "$") }).locator("span").last().click(); };
const put = async (w: World, k: string, v: string) => { await key(w, k).fill(v); await w.page.keyboard.press("Tab"); };
const birch = async (w: World) => { await w.page.locator("#lg-theme-target-name").click(); await w.page.locator("[data-funnel-menu] button").filter({ hasText: B }).click(); };
const holdTheme = (w: World) => { w.hold.write = p => /theme/.test(p); };
const letGo = (w: World) => { w.hold.write = undefined; for (const h of w.held.splice(0)) h.go(); };
const held = async (w: World) => { for (let i = 0; i < 40 && !w.held.length; i++) await w.page.waitForTimeout(150); return w.held.length; };
const pad = "card_defaults.padding_px", size = "typography.size";

const DLG = `(() => [...document.querySelectorAll('dialog[open], dialog[open] *, [data-theme-copy-confirm]:not(.lg-hidden), [data-theme-copy-confirm]:not(.lg-hidden) *')].map(e => { const c = getComputedStyle(e), r = e.getBoundingClientRect(); return [e.tagName, e.className, e.children.length ? '' : e.textContent, e.textContent.trim().split(/\\s+/).length, c.fontFamily.slice(0, 24), c.fontSize, c.fontWeight, c.color, c.backgroundColor, c.borderRadius, [r.left, r.top, r.width, r.height].map(Math.round)]; }))()`;
for (const width of [1280, 390]) {
  it("rest " + width, { timeout: 900_000 }, async () => {
    const { log, save, snap, step } = hand("d", width);
    const p = await startWorld(width, { theme: F12 }); await openThemes(p);
    let yes = true; p.page.removeAllListeners("dialog"); p.page.on("dialog", d => { p.asked.push(d.type() + ": " + d.message() + " [" + d.defaultValue() + "]"); (yes ? d.accept(d.type() === "prompt" ? (/Name/.test(d.message()) ? "My look" : "50") : undefined) : d.dismiss()).catch(() => {}); });
    const navy = async () => { await unfold(p, "Theme presets"); await p.page.locator("#lg-theme-preset-select").selectOption({ label: "Navy" }); await p.page.waitForTimeout(600); };
    const press2 = async (n: number) => { const b = p.page.locator("dialog[data-lg-own-values] button"); if (await b.count()) await b.nth(n).click(); };
    await step("titles", async () => { log.titles = await js(p.page, "[...document.querySelectorAll('.lg-themes [title]')].map(e => [e.id || e.textContent.trim().slice(0, 20), e.title])"); });
    await step("Apply asks", async () => { const from = p.writes.length; await navy(); await p.page.locator("#lg-theme-preset-apply").click(); await p.page.waitForTimeout(1200); await snap(p, "apply-asks", await js(p.page, DLG)); await press2(0); await quiet(p); await snap(p, "apply-cancelled", { sent: sent(p, from), off: await p.page.locator("#lg-theme-preset-apply").isDisabled() }); await p.page.locator("#lg-theme-preset-apply").click(); await p.page.waitForTimeout(1000); await press2(1); await p.page.waitForTimeout(3000); await ready(p); await snap(p, "apply-replaced", { sent: sent(p, from), raw: p.raw(p.a) }); });
    await step("Undo", async () => { await p.page.locator("[data-lg-theme-undo]").click(); await p.page.waitForTimeout(3000); await ready(p); await snap(p, "undone", p.raw(p.a)); await navy(); await p.page.locator("#lg-theme-preset-apply").click(); await p.page.waitForTimeout(1000); await press2(1); await p.page.waitForTimeout(3000); await ready(p); });
    await step("Continue", async () => { const from = p.writes.length; await pick(p, "page_background", "Error"); await p.page.waitForTimeout(1500); await snap(p, "question", await js(p.page, DLG)); await p.page.locator("[data-theme-copy-continue]").click(); await quiet(p); await snap(p, "continued", { sent: sent(p, from), theme: p.theme(p.a) }); await pick(p, "accent", "Success"); await quiet(p); await snap(p, "continued-next", p.theme(p.a)); await reload(p); await snap(p, "continued-reloaded"); });
    await step("Save as new", async () => { const from = p.writes.length, at = p.asked.length; yes = false; await unfold(p, "Theme presets"); await p.page.locator("#lg-theme-save-new").click(); await quiet(p); await snap(p, "save-as-new-cancelled", { asked: p.asked.slice(at), sent: sent(p, from) }); yes = true; await p.page.locator("#lg-theme-save-new").click(); await p.page.waitForTimeout(1200); await quiet(p); await snap(p, "save-as-new", { asked: p.asked.slice(at), sent: sent(p, from), list: await js(p.page, "[...document.querySelectorAll('#lg-theme-preset-select option')].map(e => e.textContent + (e.selected ? ' *' : ''))") }); });
    await step("no preset picked", async () => { await p.page.locator("#lg-theme-preset-select").selectOption(""); await p.page.waitForTimeout(500); log.offWithoutPick = [await p.page.locator("#lg-theme-preset-apply").isDisabled(), await p.page.locator("#lg-theme-ab-this").isDisabled()]; await p.page.locator("#lg-theme-ab-this").click({ timeout: 2000 }).catch(() => {}); await snap(p, "test-without-pick"); });
    await step("Test", async () => { const from = p.writes.length, at = p.asked.length; await navy(); log.titles2 = await js(p.page, "[...document.querySelectorAll('.lg-acts [title]')].map(e => [e.id, e.title])"); yes = false; await p.page.locator("#lg-theme-ab-this").click(); await quiet(p); await snap(p, "test-cancelled", { asked: p.asked.slice(at), sent: sent(p, from) }); yes = true; await p.page.locator("#lg-theme-ab-this").click(); await p.page.waitForTimeout(4000); await quiet(p); await snap(p, "test-started", { asked: p.asked.slice(at), sent: sent(p, from), at: p.page.url().replace(/[A-Z0-9]{20,}/g, "…") }); });
    await p.close();
    const phone = async (w: World, name: string) => { await w.page.waitForTimeout(400); await w.page.locator("#lg-theme-canvas-frame").screenshot({ path: `${DIR}/d8-${name}-${width}.png` }); log["phone " + name] = await js(w.page, "(() => { const d = document.getElementById('lg-theme-canvas-frame').contentDocument, g = e => d.defaultView.getComputedStyle(e), b = [...d.querySelectorAll('body, body *')], h = b.find(e => !e.children.length && e.textContent.trim() === 'Home Start'); const grounds = []; for (let e = h; e; e = e.parentElement) grounds.push(g(e).backgroundColor); return { head: [g(h).color, g(h).fontFamily.slice(0, 20), g(h).fontSize], grounds: [...new Set(grounds)], text: b.map(e => g(e).paddingTop).filter(x => /^(9|11|16|28|44)px/.test(x)).slice(0, 4) }; })()"); save(); };
    const s = await startWorld(width, { theme: F12, second: true }); await openThemes(s, true);
    await step("the phone on Override", async () => { await phone(s, "same"); await s.page.locator(".lg-override-switch label").nth(1).click(); await pick(s, "page_background", "Error"); await key(s, "typography.display").selectOption("playfair"); await quiet(s); await snap(s, "override-picked"); await phone(s, "picked"); await press(s); await s.page.waitForTimeout(1500); await snap(s, "override-saved"); await phone(s, "saved"); await reload(s); await snap(s, "override-reloaded"); await phone(s, "reloaded"); });
    await s.close(); save();
  });
}
