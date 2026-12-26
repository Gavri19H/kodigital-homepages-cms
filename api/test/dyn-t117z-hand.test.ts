// @ts-nocheck -- a walk by hand through every state of the top, with pictures; thrown away afterwards.
import { appendFileSync } from "node:fs";
import { afterEach, describe, expect, it } from "vitest";
import { startWorld, settle, pick, OTHER } from "./helpers/dyn-t117-editor";
const DIR = process.env.HAND_PICTURES ?? "/tmp";
let w; afterEach(async () => { await w?.close(); });
const T = { timeout: 600_000 };
for (const width of [390, 1280]) describe(`walk ${width}`, () => {
  const phone = width === 390;
  const log = (part, line) => appendFileSync(`${DIR}/log-${part}-${width}.txt`, line + "\n");
  const pic = (page, name, part) => page.screenshot({ path: `${DIR}/${part}-${name}-${width}.png` });
  const step = async (part, name, f) => { try { await f(); } catch (e) { log(part, `FAULT IN WALK ${name}: ${String(e.message).split("\n").slice(0, 3).join(" ")}`); } };
  const state = page => page.evaluate(() => { const v = s => { const e = document.querySelector(s); return !!e && e.getClientRects().length > 0; };
    return ["checks", "preview", "menu"].filter((_, i) => v(["[data-checklist-body]", "#lg-preview", ".lg-editor-head .builder-context>.builder-pop"][i])).join("+") || "none"; });
  const at = async page => { await page.waitForTimeout(350); return page.evaluate(() => { const y = s => { const e = [...document.querySelectorAll(s)].find(e => e.getClientRects().length); return e ? [Math.round(e.getBoundingClientRect().top), Math.round(e.getBoundingClientRect().height)].join("/") : "-"; };
    const st = document.querySelector("[data-insp-host-status]"), r = st.getBoundingClientRect(), s = getComputedStyle(st), d = document.querySelector(".lg-editor-head>.studio-unsaved"), dr = d.getBoundingClientRect(), xs = [...document.querySelectorAll(".lg-editor-head>*")].filter(e => e !== d && e.getClientRects().length).map(e => Math.round(e.getBoundingClientRect().left)).join(",");
    return `bar ${y(".lg-editor-head")} tabs ${y(".lg-qgroups")} row ${y('.lg-qrow:not([hidden]),[data-insp-entry="fn-board"]:not([hidden])>.studio-tabs')} msg ${st.hidden ? "hidden" : JSON.stringify(st.textContent) + " on " + st.getAttribute("data-said-on") + (r.width > 1 && s.display !== "none" ? " SEEN " + s.fontSize : st.getClientRects().length ? " only read" : " not rendered")} dot ${dr.width ? dr.width + "x" + dr.height + "@" + Math.round(dr.left) + " " + getComputedStyle(d).backgroundColor : "off"} asks ${!dispatchEvent(new Event("beforeunload", { cancelable: true }))} x ${xs} title ${Math.round(document.querySelector("#lg-quote-title").getBoundingClientRect().width)} over ${document.documentElement.scrollWidth - innerWidth}`; }); };
  const checklist = page => page.evaluate(() => [...document.querySelectorAll(".lg-editor-head [data-checklist-step]")].map(li => { const s = li.querySelector("[data-checklist-state]"); return s.textContent + " [" + Math.round(s.parentElement.getBoundingClientRect().height) + "px]"; }).join(" | "));
  const opener = { preview: page => page.click("#lg-preview-show"), menu: page => page.click(".lg-editor-head .builder-context>summary"),
    checks: async page => { if (phone) { if (!/menu/.test(await state(page))) await page.click(".lg-editor-head .builder-context>summary"); await page.click("[data-top-checks]"); } else await page.click("[data-checklist-show]"); } };
  const go = async (page, hash) => { await page.goto("about:blank"); await page.goto(w.edit + hash); await settle(page); };
  const clear = async page => { for (let i = 0; i < 3 && await state(page) !== "none"; i++) await page.keyboard.press("Escape"); await page.waitForTimeout(80); };
  const board = (page, l) => page.locator(`[data-insp-entry="fn-board"] [data-insp-tab-btn="${l}"]`).click();
  const tab = async (page, g, l) => { await page.click(`.lg-qgroup[data-qgroup=${g}]`); if (l && g !== "Screens") await page.locator(".lg-qrow:not([hidden]) .lg-qtab", { hasText: l }).first().click(); await page.waitForTimeout(400); if (l && g === "Screens") { await board(page, l); await page.waitForTimeout(300); } };

  it("bar", T, async () => {
    w = await startWorld(width); const page = w.page; await go(page, "");
    for (const a of ["checks", "preview", "menu"]) for (const b of ["checks", "preview", "menu"]) await step("bar", `${a}>${b}`, async () => {
      await clear(page); await opener[a](page); await page.waitForTimeout(400); const one = await state(page);
      if (a === b && a === "checks" && phone) return;
      await opener[b](page); await page.waitForTimeout(300); const two = await state(page); log("bar", `${a} then ${b}: ${one} -> ${two}${one === a && two === (a === b ? "none" : b) ? "" : "  WRONG"}`);
      if (a !== b) { await page.waitForTimeout(900); await pic(page, `${a}-${b}`, "bar"); } });
    for (const a of ["checks", "preview", "menu"]) {
      const inside = { checks: "[data-checklist-body]>strong", preview: "[data-preview-stage] iframe", menu: "[data-quote-settings-title]" }[a];
      await go(page, "#tab=templates"); await page.waitForTimeout(1500);
      await step("bar", `${a} esc`, async () => { await opener[a](page); await page.waitForTimeout(1200); await page.keyboard.press("Escape"); await page.waitForTimeout(100);
        log("bar", `${a} Escape: ${await state(page)}, focus ${await page.evaluate(() => document.activeElement.id || document.activeElement.getAttribute("aria-label") || document.activeElement.textContent.slice(0, 20))}`); });
      await step("bar", `${a} esc inside`, async () => { await clear(page); await opener[a](page); await page.waitForTimeout(1500); await page.locator(inside).first().click(a === "preview" ? { position: { x: 60, y: 200 } } : {}); await page.waitForTimeout(150); const mid = await state(page); await page.keyboard.press("Escape"); await page.waitForTimeout(100); log("bar", `${a} press inside: ${mid}, then Escape: ${await state(page)}`); });
      await step("bar", `${a} frame`, async () => { await clear(page); await opener[a](page); await page.waitForTimeout(700);
        const p = await page.evaluate(() => { for (const f of document.querySelectorAll("iframe")) { if (f.closest("#lg-preview")) continue; const r = f.getBoundingClientRect(); for (let y = innerHeight - 6; y > 120; y -= 20) for (let x = 6; x < innerWidth; x += 20) if (document.elementFromPoint(x, y) === f) return { x, y }; } return null; });
        if (!p) { log("bar", `${a}: no canvas frame in sight`); return; } await page.mouse.click(p.x, p.y); await page.waitForTimeout(200); log("bar", `${a}, press in the canvas: ${await state(page)}`); });
      for (const t of ["Look", "Launch"]) await step("bar", `${a} tab ${t}`, async () => { await clear(page); await opener[a](page); await page.waitForTimeout(300); const before = await state(page); await page.locator(`.lg-qgroup[data-qgroup=${t}]`).click({ timeout: 4000 }); await page.waitForTimeout(300); log("bar", `${a}, press on ${t}: ${before} -> ${await state(page)}, tab ${await page.locator(".lg-qgroup[aria-selected=true]").innerText()}`); });
      for (const s of ["[data-sec-chip]", "[data-funnel-kebab]", ".lg-lib-card", "[data-add-section]", ".lg-board-center"]) await step("bar", `${a} ${s}`, async () => { await go(page, ""); await tab(page, "Screens", "Pages"); await opener[a](page); await page.waitForTimeout(300);
        const p = await page.evaluate(s => { const L = [...document.querySelectorAll(s)].filter(e => e.getClientRects().length); L[0]?.scrollIntoView({ block: "end" }); for (const e of L) { const r = e.getBoundingClientRect(); for (let y = r.bottom - 3; y > r.top; y -= 6) for (let x = r.left + 3; x < r.right; x += 8) { const h = document.elementFromPoint(x, y); if (h && e.contains(h)) return { x, y }; } } }, s);
        if (!p) { log("bar", `${a}, ${s}: not to be reached`); return; } await page.mouse.click(p.x, p.y); await page.waitForTimeout(150); log("bar", `${a}, press on ${s}: ${await state(page)}`); });
    }
    await step("bar", "without", async () => { await go(page, ""); const err = []; page.on("pageerror", e => err.push(e.message)); await page.evaluate(() => { document.querySelector("[data-checklist-host]").remove(); }); await page.mouse.click(5, 500); await page.keyboard.press("Escape"); await opener.menu(page); await page.evaluate(() => document.querySelector(".lg-editor-head .builder-context").remove()); await page.mouse.click(5, 500); await page.keyboard.press("Escape"); await opener.preview(page); log("bar", `without list and menu: ${await state(page)}, faults ${JSON.stringify(err)}`); });
  });

  it("verdict", T, async () => {
    w = await startWorld(width, { empty: true }); const page = w.page;
    const both = async name => { await go(page, ""); await opener.checks(page); await page.waitForTimeout(1800); log("verdict", `${name} checks: ${await checklist(page)}`); await pic(page, `${name}-checks`, "verdict"); await clear(page); await opener.menu(page); await page.waitForTimeout(200);
      const why = page.locator(".lg-editor-head .builder-why>summary"); if (await why.count()) { await why.click(); await page.waitForTimeout(200); } log("verdict", `${name} menu: ${(await page.locator(".lg-editor-head .builder-context>.builder-pop").innerText()).replace(/\s+/g, " ")}`); await pic(page, `${name}-menu`, "verdict"); };
    await step("verdict", "one", () => both("one-missing"));
    await step("verdict", "two", async () => { await w.kit.send("PUT", `/quotes/${w.id}/shared-page`, { slots: [] }); await both("two-missing"); });
    // Every kind of reason, answered to the page.
    let ok = false; await page.route(u => /\/quotes\/[^/]+\/activation$/.test(u.pathname), async r => { const b = await (await w.kit.ask(new URL(r.request().url()).pathname, {})).json();
      const e = (path, scope, message, severity = "error") => ({ path, scope, message, severity, fix_url: null });
      b.activation_preflight = ok ? { ok: true, blocks: [], problems: [e("w", "section", "Only a warning.", "warning")] } : { ok: false, blocks: [{ code: "offer_ineligible", offer_name: "Partner", fields: ["test_untested", "no_active_schema"], fix_links: {} }], problems: [e("activation.shared_page", "section", "The first."), e("x", "section", "The second."), e("theme.a", "theme", "A colour can't be read on its ground."), e("activation.x", "site", "Another reason."), e("w", "section", "Only a warning.", "warning")] };
      return r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(b) }); });
    for (const n of ["every-kind", "warning"]) await step("verdict", n, async () => { ok = n === "warning"; await go(page, ""); await opener.checks(page); await page.waitForTimeout(1800); log("verdict", `${n} checks: ${await checklist(page)}`); await pic(page, `${n}-checks`, "verdict"); });
  });

  it("messages", T, async () => {
    w = await startWorld(width, { other: true }); const page = w.page; await go(page, "");
    log("messages", "start " + await at(page));
    const places = [["Look", "Templates"], ["Logic", "Variables"], ["Logic", "Flow"], ["Logic", "Pop-ups"], ["Data", ""], ["Launch", "A/B"], ["Launch", "Activation"], ["Launch", "Analytics"]];
    const say = kind => page.evaluate(async kind => { const I = window.__LG_INSPECTOR__, was = I.saveOwners; if (kind === "failed") I.saveOwners = () => Promise.resolve({ failed: [{ message: "The connection was lost before an answer came. Try again." }], saved: [] }); if (kind === "saved") I.saveOwners = () => Promise.resolve({ failed: [], saved: ["x"] }); if (kind === "late") I.saveOwners = () => new Promise(r => { window.__late = () => r({ failed: [{ message: "Too late." }], saved: [] }); }); const p = I.hostSave(); I.saveOwners = was; if (kind !== "late") await p; }, kind);
    for (const [g, l] of places) for (const kind of l === "Flow" ? ["nothing", "saved", "failed"] : ["failed"]) await step("messages", `${g} ${l} ${kind}`, async () => {
      await tab(page, g, l); await say(kind); await page.waitForTimeout(150); const f = `${g}-${(l || "x").replace("/", "")}-${kind}`; log("messages", `${g} ${l} ${kind}: here ${await at(page)}`); await pic(page, `${f}-1here`, "msg");
      await tab(page, "Screens"); log("messages", `   Screens ${await at(page)}`); if (l === "Flow") await pic(page, `${f}-2screens`, "msg");
      await tab(page, g === "Logic" ? "Data" : "Logic", g === "Logic" ? "" : "Flow"); log("messages", `   other ${await at(page)}`); if (l === "Flow" || g === "Data") await pic(page, `${f}-3other`, "msg");
      await tab(page, g, l); log("messages", `   back ${await at(page)}`); });
    await step("messages", "late", async () => { await tab(page, "Logic", "Flow"); await say("late"); await tab(page, "Screens"); await page.evaluate(() => window.__late()); log("messages", `late answer, on Screens ${await at(page)}`); await tab(page, "Logic", "Flow"); log("messages", `   back ${await at(page)}`); });
    // A real change and a real refusal, by hand.
    let block = false; await page.route("**/api/admin/**", r => block && r.request().method() !== "GET" ? r.abort() : r.fallback());
    for (const [g, l] of [["Logic", "Flow"], ["Logic", "Pop-ups"], ["Logic", "Variables"], ["Data", ""]]) await step("messages", `real ${g} ${l}`, async () => { await go(page, ""); await tab(page, g, l); await page.waitForTimeout(1200);
      const fields = page.locator("[data-insp-host] :is(input[type=checkbox],input[type=text],input:not([type])):enabled"); const n = await fields.count(); let hit = "";
      for (let i = 0; i < n && !hit; i++) { const e = fields.nth(i); if (!await e.isVisible()) continue; if (await e.evaluate(e => e.type) === "checkbox") await e.click({ timeout: 2000 }).catch(() => {}); else await e.fill("Seven").catch(() => {}); await page.waitForTimeout(150); if (await page.locator("[data-insp-host-save]").isEnabled()) hit = "" + i; }
      log("messages", `real ${g} ${l}: ${n} fields, changed ${hit || "none"} ${await at(page)}`); if (!hit) return;
      await tab(page, "Screens"); log("messages", `   changed, Screens ${await at(page)}`); await tab(page, g, l);
      block = true; await page.click("[data-insp-host-save]"); await page.waitForTimeout(2500); log("messages", `   refused, here ${await at(page)}`); await pic(page, `real-${g}-${l}-refused`, "msg");
      await tab(page, "Screens"); log("messages", `   Screens ${await at(page)}`); await pic(page, `real-${g}-${l}-screens`, "msg"); await tab(page, g === "Data" ? "Logic" : "Data", g === "Data" ? "Flow" : ""); log("messages", `   other ${await at(page)}`); await pic(page, `real-${g}-${l}-other`, "msg"); await tab(page, g, l); log("messages", `   back ${await at(page)}`);
      block = false; await page.click("[data-insp-host-save]"); await page.waitForTimeout(2500); log("messages", `   again ${await at(page)}`); });
  });

  it("name", T, async () => {
    w = await startWorld(width, { other: true }); const page = w.page; await go(page, ""); await pick(page, "Screens", "Name"); await page.waitForTimeout(600);
    const N = s => `[data-insp-entry="fn-board"] [data-insp-tab="Name"] ${s}`, name = page.locator(N('[data-insp-control="fn-board/name/name"] input')), act = page.locator(N('[data-insp-control="fn-board/name/activity"] select')), save = page.locator("#lg-variant-save");
    const snap = async n => { log("name", `${n}: ${await at(page)} says ${JSON.stringify(await page.evaluate(() => [...document.querySelectorAll("#lg-quote-ok,#lg-quote-error,[data-board-held],[data-insp-tab] :is([role=alert],[role=status],.form-error),.lg-board-inline-err")].filter(e => e.getClientRects().length && e.textContent.trim()).map(e => e.textContent.trim() + " " + getComputedStyle(e).fontSize + " h" + Math.round(e.getBoundingClientRect().height))))}`); await pic(page, n, "name"); };
    const let_ = () => { w.hold.name = undefined; for (const h of w.held.splice(0)) h.go(); };
    await snap("1opened"); log("name", "hint " + await page.evaluate(() => { const e = document.querySelector('[data-insp-control="fn-board/name/reference-id"] .form-help'), s = getComputedStyle(e); return [e.textContent, s.fontSize, s.color, s.fontWeight].join(" "); }));
    await step("name", "typed", async () => { await name.fill("Summer"); await snap("2typed"); await name.fill("Member cover"); await snap("2undone"); await name.fill("Summer"); await tab(page, "Logic", "Flow"); await snap("2typed-other-tab"); await tab(page, "Screens", "Name"); log("name", "after a tab: " + await name.inputValue()); });
    await step("name", "reload", async () => { const n = w.asked.length; await page.reload(); await settle(page); await tab(page, "Screens", "Name"); log("name", `reload asked ${JSON.stringify(w.asked.slice(n))}: ${await at(page)}`); });
    await step("name", "empty", async () => { await name.fill(""); await save.click(); await page.waitForTimeout(800); await snap("3refused"); });
    await step("name", "hold", async () => { w.hold.name = "reply"; await name.fill("Summer"); await save.click(); await page.waitForTimeout(400); await snap("4saving"); await tab(page, "Look", "Themes"); await snap("4saving-look"); let_(); await page.waitForTimeout(1500); await snap("5saved-look"); await tab(page, "Screens", "Name"); await snap("5saved-back"); });
    await step("name", "again", async () => { w.hold.name = "reply"; await name.fill("Autumn"); await save.click(); await page.waitForTimeout(400); await name.fill("Winter"); let_(); await page.waitForTimeout(1500); await snap("5typed-while-saving"); await save.click(); await page.waitForTimeout(1500); await snap("5stored"); });
    await step("name", "noanswer", async () => { w.hold.name = "before"; await name.fill("Summer cover"); await save.click(); await page.waitForTimeout(700); let_(); await page.waitForTimeout(1200); await snap("6noanswer"); await save.click(); await page.waitForTimeout(1500); await snap("6again"); });
    await step("name", "partly", async () => { await name.fill("Partly"); await tab(page, "Logic", "Flow"); await page.waitForTimeout(800); const e = page.locator("[data-insp-host] :is(input[type=checkbox],input[type=text]):enabled:visible"); let hit = false; for (let i = 0; i < await e.count() && !hit; i++) { if (await e.nth(i).evaluate(e => e.type) === "checkbox") await e.nth(i).click().catch(() => {}); else await e.nth(i).fill("7").catch(() => {}); hit = await page.locator("[data-insp-host-save]").isEnabled(); } await save.click(); await page.waitForTimeout(2000); await snap("6partly-flow-" + hit); });
    await go(page, ""); await tab(page, "Screens", "Name");
    const opt = async t => { const o = (await act.locator("option").allInnerTexts()).find(x => x.includes(t)); await act.selectOption({ label: o }); await page.waitForTimeout(400); };
    await step("name", "new", async () => { const old = await act.inputValue(); await opt("New activity"); await snap("7new-empty"); await save.click(); await page.waitForTimeout(800); await snap("7new-refused"); await page.keyboard.type("spring_cover"); await page.waitForTimeout(300); await snap("7new-typed"); await act.selectOption(old); await page.waitForTimeout(300); await snap("7new-back"); });
    await step("name", "verticals", async () => { const v = page.locator(N('[data-insp-control="fn-board/name/verticals"] input[type=checkbox]')); const n = await v.count(); log("name", "verticals " + n); if (n > 1) { await v.nth(1).click(); await snap("8vert-two"); } for (let i = 0; i < n; i++) if (await v.nth(i).isChecked()) await v.nth(i).click(); await save.click(); await page.waitForTimeout(1200); await snap("8vert-none"); });
    await step("name", "settings", async () => { await go(page, ""); await tab(page, "Screens", "Settings"); await snap("9settings"); const t = page.locator("#lg-lander-headline"); await t.fill("Kept words"); await snap("9settings-typed"); await t.fill(""); await snap("9settings-undone"); await t.fill("Kept words"); await tab(page, "Launch", "Activation"); await snap("9settings-other-tab"); await tab(page, "Screens", "Name"); await act.selectOption(OTHER).catch(() => opt(OTHER)); await save.click(); await page.waitForTimeout(2500); await snap("9activity-held"); await board(page, "Settings"); await page.waitForTimeout(300); await page.click("[data-funnel-settings-save]"); await page.waitForTimeout(3000); await snap("9settings-saved"); });
    await step("name", "failed", async () => { await go(page, ""); await tab(page, "Screens", "Name"); await act.selectOption("quote_funnel"); let bad = true; await page.route("**/admin/leadgen/quotes/**", r => bad && r.request().method() === "GET" && /fetch|xhr/.test(r.request().resourceType()) && !/\/api\//.test(r.request().url()) ? r.abort() : r.fallback()); await save.click(); await page.waitForTimeout(3000); await snap("9activity-renewal-failed"); bad = false; });
  });

  it("status", T, async () => {
    w = await startWorld(width, { second: true }); const page = w.page, db = w.kit.database;
    for (const t of ["builder", "templates", "themes", "ab", "activation", "analytics", "dyn-variables", "dyn-popups", "dyn-connectors", "dyn-flow"]) await step("status", t, async () => { await go(page, "#tab=" + t); const a = await page.locator(".lg-qtab.active").getAttribute("data-tab"); const n = w.asked.length; await page.waitForTimeout(1200); await page.reload(); await settle(page); await page.waitForTimeout(800); log("status", `#tab=${t}: ${a}, reload ${await page.locator(".lg-qtab.active").getAttribute("data-tab")} asked ${w.asked.length - n} ${await at(page)}`); await pic(page, "tab-" + t, "status"); });
    db.prepare("UPDATE leadgen_quotes SET quote_name = ? WHERE public_id = ?").run("Autumn member cover for households with more than two older drivers", w.id);
    for (const s of ["draft", "active"]) await step("status", s, async () => { db.prepare("UPDATE leadgen_quotes SET status = ? WHERE public_id = ?").run(s, w.id); await go(page, ""); log("status", `${s}: ${await at(page)}`); await tab(page, "Screens", "Name"); await page.locator('[data-insp-control="fn-board/name/name"] input').fill("x"); log("status", `${s} typed: ${await at(page)}`); await pic(page, s, "status"); await opener.menu(page); await page.waitForTimeout(200); await pic(page, s + "-menu", "status"); });
  });
});
