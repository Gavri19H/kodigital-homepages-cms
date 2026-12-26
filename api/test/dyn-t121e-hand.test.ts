// By hand, Look Themes: the last repair, walked. Throwaway.
import { it } from "vitest";
import { mkdirSync, writeFileSync } from "node:fs";
import { F12, startWorld, type World } from "./helpers/dyn-t121-world";
import { openThemes, quiet, js, reload } from "./helpers/dyn-t121-themes";
const DIR = process.env.HAND_PICTURES ?? "/tmp/hand-pictures"; mkdirSync(DIR, { recursive: true });
const STATE = `(() => { const v = e => { if (!e) return false; const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0 && getComputedStyle(e).visibility !== 'hidden'; };
 const error = document.getElementById('lg-quote-error'), ok = document.getElementById('lg-quote-ok');
 return { error: v(error) ? error.textContent : '', ok: v(ok) ? ok.textContent : '', dot: v(document.querySelector('.studio-unsaved')), asks: window.__lgUnsaved(), tab: document.querySelector('.lg-qtab.active').dataset.tab, wide: document.documentElement.scrollWidth - innerWidth }; })()`;
type State = { error: string; ok: string; dot: boolean; asks: boolean; tab: string; wide: number };
for (const width of [1280, 390]) it("walk " + width, { timeout: 900_000 }, async () => {
  const log: Record<string, unknown> = {}, wrong: string[] = []; let n = 0;
  const p = (w: World) => w.page;
  const see = async (w: World, name: string, right: (s: State) => boolean, extra?: unknown) => {
    await p(w).waitForTimeout(700); const s = await js<State>(p(w), STATE), k = String(++n).padStart(2, "0") + "-" + name, fine = right(s) && s.wide <= 0;
    log[k] = { fine, ...s, extra }; if (!fine) wrong.push(k + " " + JSON.stringify(s)); await p(w).screenshot({ path: `${DIR}/${k}-${width}.png` }); };
  const claim = (name: string, fine: boolean, what: unknown) => { log["claim " + name] = { fine, what }; if (!fine) wrong.push(name + " " + JSON.stringify(what)); };
  const step = async (name: string, f: () => Promise<unknown>) => { try { await f(); } catch (e) { wrong.push("ERROR " + name + " " + String(e).slice(0, 500)); } writeFileSync(`${DIR}/walk-${width}.json`, JSON.stringify({ wrong, log }, null, 1)); };
  const sel = (w: World, k: string) => p(w).locator(`[data-theme-key="${k}"]`);
  const box = (w: World, role: string) => p(w).locator(`[data-theme-role="${role}"] > details > summary`);
  const pick = async (w: World, role: string, name: string) => { await box(w, role).click(); await p(w).locator(".lg-pick[open] .lg-pick-row").filter({ hasText: new RegExp(`^${name}$`) }).click(); };
  const save = async (w: World) => { await p(w).locator("#lg-variant-save").click(); await quiet(w); };
  const tab = (w: World, t: string) => js(p(w), `document.querySelector('.lg-qtab[data-tab="${t}"]').click()`);
  const stop = (w: World) => p(w).route("**/funnels/*/theme", r => r.request().method() === "PUT" ? r.abort() : r.fallback());
  const free = (w: World) => p(w).unroute("**/funnels/*/theme");
  const row = (w: World, role: string) => js<string>(p(w), `(() => { const e = document.querySelector('[data-theme-role="${role}"]'); return e.querySelector('[data-role-source]').textContent + ' ' + getComputedStyle(e.querySelector('[data-role-swatch]')).backgroundColor; })()`);
  const phone = (w: World) => js<string>(p(w), "document.getElementById('lg-theme-canvas-frame').getAttribute('srcdoc')");
  const px = "card_defaults.padding_px";
  const fold = (w: World, inside: string) => js(p(w), `document.querySelector('${inside}').closest('details.lg-fold').open = true`);
  const openCards = (w: World) => fold(w, `[data-theme-key="${px}"]`);
  const type = async (w: World, v: string) => { await sel(w, px).fill(v); await p(w).keyboard.press("Tab"); await quiet(w); };
  const clean = (s: State) => !s.error && !s.dot && !s.asks;
  const sample = async (w: World) => { await tab(w, "dyn-variables"); await p(w).waitForTimeout(1500); const c = p(w).locator('[data-panel="dyn-variables"] input[data-l1-sample]:visible').first(); await c.fill("7"); await c.press("Tab"); };

  const w = await startWorld(width, { theme: F12, second: true }); await openThemes(w);
  const HEAD = `(() => { const head = document.querySelector('.lg-editor-head, .studio-topbar'), dot = head.querySelector('.studio-unsaved'), R = e => e.getBoundingClientRect(), name = dot.previousElementSibling, pill = dot.nextElementSibling, d = R(dot);
    return { name: R(name).right, dot: d.width ? [d.left, d.right] : null, pill: R(pill).left, room: d.width ? [d.left - R(name).right, d.width, R(pill).left - d.right] : [R(pill).left - R(name).right], high: R(head).height, wide: document.documentElement.scrollWidth - innerWidth, cut: getComputedStyle(name).textOverflow, clipped: name.scrollWidth > name.clientWidth,
      row: [...head.children].filter(e => R(e).width && R(e).height).map(e => Math.round((R(e).top + R(e).bottom) / 2)) }; })()`;
  type Head = { room: number[]; pill: number; high: number; wide: number; dot: unknown; row: number[] };
  const dot = async (w: World, name: string, off: Head) => { const on = await js<Head>(p(w), HEAD); claim("dot " + name, !off.dot && !!on.dot && on.room.map(x => Math.round(x * 10) / 10).join() === "4,6,4" && Math.abs(on.pill - off.pill) < .1 && on.high === off.high && on.wide <= 0, [off, on]); };
  const MENU = `(() => { const m = document.querySelector('.lg-pick[open] .lg-pick-menu'), M = m.getBoundingClientRect(), rows = [...m.querySelectorAll('.lg-pick-row, [data-frame-kept]')].filter(e => e.getBoundingClientRect().height);
    return { menu: [M.left, M.top, M.right, M.bottom], window: [innerWidth, innerHeight], scroll: [m.scrollHeight, m.clientHeight], pads: [...new Set(rows.map(e => getComputedStyle(e).padding))], cut: rows.filter(e => e.scrollWidth > e.clientWidth + 1).map(e => e.textContent.trim()), outside: rows.filter(e => { const r = e.getBoundingClientRect(); return r.left < 0 || r.top < 0 || r.right > innerWidth || r.bottom > innerHeight; }).length, rows: rows.length }; })()`;
  type Menu = { scroll: number[]; pads: string[]; cut: string[]; outside: number };
  const ASK = (q: string) => `(() => { const b = document.querySelector('${q}'), c = getComputedStyle(b), R = b.getBoundingClientRect(); return { box: [R.left, R.right, c.borderRadius], text: [...b.querySelectorAll('p, .lg-board-guard-body')].map(e => getComputedStyle(e).fontSize), buttons: [...b.querySelectorAll('button')].map(e => { const k = getComputedStyle(e); return [k.fontWeight, k.fontSize, k.padding, k.borderRadius].join(' '); }) }; })()`;
  type Ask = { box: [number, number, string]; text: string[]; buttons: string[] };
  const asked = (name: string, a: Ask) => claim("sizes " + name, a.box[2] === "9px" && a.text.every(t => t === "12.5px") && a.buttons.every(b => b === "600 11.5px 5px 12px 7px") && a.box[0] >= 0 && a.box[1] <= width, a);
  await step("menus", async () => { for (const role of ["accent", "border"]) { await box(w, role).click(); await p(w).waitForTimeout(400); const m = await js<Menu>(p(w), MENU); await see(w, "menu-" + role, () => true); claim("menu " + role, m.scroll[0]! <= m.scroll[1]! && m.pads.join() === "4px 7px" && !m.cut.length && !m.outside, m); await p(w).keyboard.press("Escape"); }
    await p(w).locator("#lg-theme-target-name").click(); await see(w, "menu-funnels", () => true); await p(w).keyboard.press("Escape"); });
  await step("search", async () => { await p(w).locator("#lg-theme-chooser-search").pressSequentially("det"); await see(w, "search-no-dot", clean); await p(w).locator("#lg-theme-chooser-search").fill(""); await see(w, "search-emptied", clean); });
  await step("refused then right", async () => { await openCards(w); const off = await js<Head>(p(w), HEAD); await type(w, "65"); await p(w).waitForTimeout(500); await dot(w, "funnel", off); await see(w, "auto-65", s => /between 0 and 64/.test(s.error) && s.dot); await type(w, "16"); await see(w, "then-16", clean);
    await type(w, "1.5"); await see(w, "not-whole", s => s.error === "Write a whole number." && s.dot); await pick(w, "accent", "Success"); await quiet(w); await see(w, "colour-after-not-whole", s => !s.error && s.dot);
    await save(w); await see(w, "save-refused", s => /whole/.test(s.error) && !/Unsaved/.test(s.error)); await sel(w, "typography.size").selectOption("l"); await quiet(w); await see(w, "other-setting", s => !s.error && s.dot);
    await save(w); await tab(w, "templates"); await see(w, "left-to-templates", s => !s.error && s.dot && s.tab === "templates"); await save(w); await see(w, "save-on-templates-says-it", s => /whole/.test(s.error)); await tab(w, "themes"); await openCards(w); await type(w, "16"); await see(w, "right-again", clean); });
  await step("changed and put back", async () => { await fold(w, '[data-theme-key="scales.spacing"]'); const s0 = await sel(w, "scales.spacing").inputValue(); await sel(w, "scales.spacing").selectOption("roomy"); await sel(w, "scales.spacing").selectOption(s0); await quiet(w); await see(w, "put-back", clean); });
  await step("lost write", async () => { await stop(w); await sel(w, "button_defaults.fill").selectOption("outline"); await quiet(w); await see(w, "lost", s => !!s.error && s.dot); await save(w); await see(w, "lost-save", s => !!s.error && s.dot); await free(w); await pick(w, "accent", "Error"); await quiet(w); await see(w, "lost-stays-unsaved", s => s.dot); await save(w); await see(w, "lost-then-saved", s => !s.error && !s.dot); });
  await step("answer lost", async () => { await p(w).route("**/funnels/*/theme", async r => { if (r.request().method() !== "PUT") return r.fallback(); await w.kit.ask(new URL(r.request().url()).pathname, { method: "PUT", headers: r.request().headers(), body: r.request().postData() ?? "" }); return r.abort(); });
    await sel(w, "button_defaults.fill").selectOption("soft"); await quiet(w); await see(w, "answer-lost", s => !!s.error && s.dot); await free(w); await pick(w, "accent", "Success"); await quiet(w); await see(w, "answer-lost-other-choice", clean, w.theme(w.a)); claim("both stored", (w.theme(w.a) as any).button_defaults?.fill === "soft", w.theme(w.a)); });
  await step("variables", async () => { await sample(w); await save(w); await see(w, "sample-named", s => /Variables/.test(s.error) && s.dot); await tab(w, "themes"); await openCards(w); await type(w, "1.5"); await save(w); await see(w, "sample-and-refusal", s => /whole/.test(s.error) && !/Variables/.test(s.error) && s.dot);
    await type(w, "16"); await see(w, "sample-left", s => !s.error && s.dot); await save(w); await see(w, "sample-again", s => /Variables/.test(s.error)); });
  await step("presets", async () => { await reload(w); await fold(w, "#lg-theme-preset-select"); await p(w).locator("#lg-theme-ab-this").click(); await see(w, "test-without-preset", s => s.error === "Pick a preset first."); claim("no title at Test", !(await p(w).locator("#lg-theme-ab-this").getAttribute("title")), "");
    await p(w).locator("#lg-theme-preset-select").selectOption({ index: 1 }); await see(w, "preset-picked", s => !s.error);
    const stored = w.raw(w.a); await p(w).locator("#lg-theme-preset-apply").click(); await p(w).locator("[data-lg-own-values]").waitFor(); await see(w, "apply-question", () => true, await js(p(w), "[...document.querySelectorAll('[data-lg-own-values], [data-lg-own-values] *')].map(e => { const c = getComputedStyle(e); return [e.tagName, e.textContent, c.fontFamily.slice(0, 12), c.fontSize, c.color, c.backgroundColor].join(' | '); })"));
    asked("apply", await js<Ask>(p(w), ASK("[data-lg-own-values]")));
    await p(w).locator("[data-lg-own-values] button").filter({ hasText: "Cancel" }).click(); await quiet(w); await see(w, "apply-cancelled", s => !s.error); claim("apply cancelled stores nothing", w.raw(w.a) === stored, ""); });
  await step("section studio", async () => { const o = await w.window(); await o.goto(w.edit.replace(/quotes\/.*/, "sections/" + w.sections.details!.public_id + "/edit"), { waitUntil: "domcontentloaded" }); await o.waitForTimeout(5000); const off = await js<Head>(o, HEAD);
    await o.locator("#lg-section-name").press("End"); await o.locator("#lg-section-name").press("Backspace"); await o.waitForTimeout(900); await o.locator("#lg-section-name").pressSequentially("s"); await o.waitForTimeout(500); const on = await js<Head>(o, HEAD); await o.screenshot({ path: `${DIR}/studio-${width}.png` }); claim("dot studio", on.room.map(x => Math.round(x)).join() === "4,6,4" && on.high === off.high && on.wide <= 0, [off, on]); });
  await w.close();

  const s = await startWorld(width, { theme: F12, second: true }); await openThemes(s, true);
  await step("override", async () => { await openCards(s); await type(s, "1.5"); await save(s); await see(s, "second-refused", x => /whole/.test(x.error)); await p(s).locator(".lg-override-switch label").nth(1).click(); await see(s, "second-override", x => !x.error);
    await save(s); await see(s, "second-refused-on-override", x => /whole/.test(x.error)); await pick(s, "accent", "Error"); await see(s, "second-colour", x => !x.error && x.dot);
    await openCards(s); await type(s, "16"); const before = await phone(s); await pick(s, "page_background", "Error"); await sel(s, "typography.display").selectOption({ label: "Playfair Display" }); await save(s); await see(s, "second-saved", x => !x.error && !x.dot);
    const after = await phone(s); await reload(s); const again = await phone(s); await see(s, "second-reloaded", clean); claim("phone drawn after Save", after !== before && after === again, [before.length, after.length, again.length]); });
  await s.close();

  const np = await startWorld(width, {});
  await step("preset", async () => { const db = (np.kit as any).database, list = await np.kit.send("GET", "/themes") as any, raw = JSON.parse(np.raw(np.a) || "{}"), item = list.items[0];
    db.prepare("UPDATE leadgen_funnels SET theme_json = ? WHERE public_id = ?").run(JSON.stringify({ ...(raw.engine ? { engine: raw.engine } : {}), theme_id: item.theme_id ?? item.id }), String(np.a.public_id)); await openThemes(np);
    const before = await row(np, "border"), stored = np.raw(np.a), size = await sel(np, "typography.size").inputValue();
    await pick(np, "border", "Error"); await p(np).waitForTimeout(900); const words = await p(np).locator("#lg-theme-copy-text").textContent(); await see(np, "preset-question", () => true, words); claim("question", words!.split(" ").length <= 12 && !/Headline|Base text/.test(words!), words);
    asked("copy", await js<Ask>(p(np), ASK("[data-theme-copy-confirm] .lg-board-guard-panel")));
    await p(np).locator("[data-theme-copy-cancel]").click(); await quiet(np); await see(np, "preset-cancelled", clean); claim("row as before", await row(np, "border") === before, [before, await row(np, "border")]); claim("nothing stored", np.raw(np.a) === stored, np.raw(np.a));
    await sel(np, "typography.size").selectOption("l"); await p(np).waitForTimeout(900); await p(np).keyboard.press("Escape"); await quiet(np); await see(np, "preset-list-cancelled", clean); claim("list as before", await sel(np, "typography.size").inputValue() === size, size);
    const from = np.writes.length; await save(np); await see(np, "preset-saved", x => !x.error && !x.dot); claim("no copy", np.raw(np.a) === stored && !np.writes.slice(from).some(x => /theme/.test(x.path)), [np.raw(np.a), np.asked]);
    await stop(np); await pick(np, "page_background", "Error"); await p(np).waitForTimeout(900); await p(np).locator("[data-theme-copy-continue]").click(); await quiet(np); await see(np, "preset-write-lost", x => !!x.error && x.dot); await free(np); await save(np); await see(np, "preset-stored-by-save", x => !x.error && !x.dot, np.asked);
    const drawn = await phone(np); await reload(np); claim("phone after Save on a preset", drawn === await phone(np) && (np.theme(np.a) as any).palette?.page_background === "error", np.theme(np.a)); });
  await np.close();
  if (wrong.length) throw new Error(wrong.join("\n"));
});
