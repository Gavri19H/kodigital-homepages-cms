// By hand, second look at Look, Themes: what is stored and said in the rarer states. Throwaway.
import { it } from "vitest";
import { mkdirSync, writeFileSync } from "node:fs";
import { F12, startWorld, B, type World } from "./helpers/dyn-t121-world";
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

  const w = await startWorld(width, { theme: F12 }); await openThemes(w); await snap(w, "open", w.theme(w.a));
  await step("65 then Save", async () => { const from = w.writes.length; await unfold(w, /^Cards$/); await key(w, pad).fill("65"); await key(w, pad).press("Tab"); await quiet(w); await snap(w, "65-auto", sent(w, from)); await press(w); await snap(w, "65-save-pressed", { sent: sent(w, from), theme: w.theme(w.a) }); });
  await step("two refused", async () => { const from = w.writes.length; await key(w, pad).fill("65"); await key(w, mar).fill("97"); await key(w, mar).press("Tab"); await quiet(w); await snap(w, "two-refused", sent(w, from)); await key(w, mar).fill(""); await key(w, pad).fill("16"); await key(w, pad).press("Tab"); await quiet(w); await snap(w, "two-mended", w.theme(w.a)); });
  await step("half a pixel", async () => { const from = w.writes.length; await key(w, pad).fill("1.5"); await key(w, pad).press("Tab"); await quiet(w); await snap(w, "half-auto", sent(w, from)); await press(w); await snap(w, "half-save", { sent: sent(w, from), theme: w.theme(w.a) }); await key(w, pad).fill("16"); await key(w, pad).press("Tab"); await quiet(w); });
  await step("number after a failed write", async () => { const from = w.writes.length; await deaf(w); await key(w, pad).fill("20"); await key(w, pad).press("Tab"); await quiet(w); await snap(w, "20-write-failed"); await hears(w); await press(w); await snap(w, "20-save-pressed", { sent: sent(w, from), theme: w.theme(w.a) }); });
  await step("clean", async () => { await reload(w); await snap(w, "reloaded", w.theme(w.a)); });
  await step("reset after a failed write", async () => { const from = w.writes.length; await deaf(w); await box(w, "border").click(); await w.page.locator(".lg-pick[open] [data-role-reset]").click(); await quiet(w); await hears(w); await press(w); await snap(w, "reset-saved", { sent: sent(w, from), theme: w.theme(w.a) }); w.hold.write = p => /theme/.test(p); await key(w, "typography.size").selectOption("s"); await w.page.waitForTimeout(150); await snap(w, "reset-saved-next-edit"); await w.page.waitForTimeout(900); await snap(w, "reset-saved-next-edit-running"); w.hold.write = undefined; for (const h of w.held.splice(0)) h.go(); await quiet(w); await snap(w, "reset-saved-next-edit-done", w.theme(w.a)); });
  await step("second window", async () => { const o = await w.window(); await o.goto(w.edit + "#tab=themes", { waitUntil: "domcontentloaded" }); await quiet(w); await o.locator('[data-theme-role="accent"] > details > summary').click(); await o.waitForTimeout(400); await o.locator("#lg-theme-hex-value").fill("#8800cc"); await o.locator("#lg-theme-hex-apply").click(); await quiet(w); await o.locator('[data-theme-key="typography.display"]').selectOption("sora"); await quiet(w); await key(w, "typography.body").selectOption("manrope"); await quiet(w); await snap(w, "other-window-faster", w.theme(w.a)); await press(w); await snap(w, "other-window-faster-saved", w.theme(w.a)); await o.close(); });
  await step("menu and the phone", async () => { await box(w, "accent").scrollIntoViewIfNeeded(); await box(w, "accent").click(); await w.page.waitForTimeout(300); await snap(w, "menu-open"); const r = await w.page.locator("#lg-theme-canvas-frame").boundingBox(); if (r) await w.page.mouse.click(r.x + 30, r.y + 30); await snap(w, "menu-after-press-in-phone"); if (await w.page.locator(".lg-pick[open]").count() === 0) await box(w, "accent").click(); await js(w.page, "document.getElementById('lg-theme-rail').scrollTop = 400"); await snap(w, "menu-after-scroll"); await w.page.keyboard.press("Escape"); });
  await step("nothing of it", async () => { await w.page.locator("#lg-theme-chooser-search").fill("zzzz"); await snap(w, "nothing-found", await js(w.page, "document.getElementById('lg-theme-chooser-list').textContent")); await w.page.locator("#lg-theme-chooser-search").fill(""); });
  await step("read fails", async () => { await w.page.route("**/funnels/*/theme", r => r.request().method() === "GET" ? r.fulfill({ status: 500, body: "{}" }) : r.fallback()); await key(w, "typography.size").selectOption("l"); await quiet(w); await snap(w, "read-failed"); await w.page.locator("#lg-theme-target-name").click(); await w.page.locator("[data-funnel-menu] button").filter({ hasText: B }).click(); await quiet(w); await snap(w, "read-failed-birch"); });
  await w.close();

  const m = await startWorld(width, {});
  await step("preset", async () => { const db = (m.kit as unknown as { database: { prepare(q: string): { run(...a: unknown[]): void } } }).database, list = await m.kit.send("GET", "/themes") as { items: { theme_id?: string; id?: string }[] }, raw = JSON.parse(m.raw(m.a) || "{}");
    db.prepare("UPDATE leadgen_funnels SET theme_json = ? WHERE public_id = ?").run(JSON.stringify({ ...(raw.engine ? { engine: raw.engine } : {}), theme_id: list.items[0]!.theme_id ?? list.items[0]!.id }), String(m.a.public_id));
    await openThemes(m); await snap(m, "preset-open", m.raw(m.a)); await unfold(m, /^Cards$/); await m.page.locator('[data-role-strip="theme:card_defaults.background_role"]').locator("xpath=ancestor::details[1]/summary").click(); await m.page.locator(".lg-pick[open] .lg-pick-row").filter({ hasText: /^Accent$/ }).locator("span").last().click(); await quiet(m); await snap(m, "preset-card-picked", m.theme(m.a)); await press(m); await snap(m, "preset-card-saved", { theme: m.theme(m.a), asked: m.asked }); await reload(m); await snap(m, "preset-card-reloaded"); });
  await step("preset, failed write", async () => { await pick(m, "border", "Error"); await quiet(m); await snap(m, "after-preset-edit", m.theme(m.a)); });
  await step("messages", async () => { await js(m.page, "(() => { const e = document.getElementById('lg-quote-error'); e.textContent = 'Not stored. '.repeat(40); e.hidden = false; })()"); await snap(m, "message-lines"); });
  await m.close(); save();
});
