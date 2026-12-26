// @ts-nocheck -- a walk by hand through the panels with a Save of their own, with pictures; thrown away afterwards.
import { appendFileSync } from "node:fs";
import { afterEach, describe, it } from "vitest";
import { startWorld, settle } from "./helpers/dyn-t117-editor";
const DIR = process.env.HAND_PICTURES ?? "/tmp";
let w; afterEach(async () => { await w?.close(); });
const T = { timeout: 1_500_000 };
for (const width of [390, 1280]) describe(`walk ${width}`, () => {
  const log = (part, line) => appendFileSync(`${DIR}/log-${part}-${width}.txt`, line + "\n");
  const pic = (page, name) => page.screenshot({ path: `${DIR}/${name}-${width}.png` });
  const step = async (part, name, f) => { try { await f(); } catch (e) { log(part, `FAULT IN WALK ${name}: ${String(e.message).split("\n").slice(0, 4).join(" ")}`); } };
  const bar = page => page.evaluate(() => { const vis = e => e && !e.hidden && e.getClientRects().length > 0, ok = document.getElementById("lg-quote-ok"), er = document.getElementById("lg-quote-error"), dot = document.querySelector(".lg-editor-head>.studio-unsaved");
    return `dot ${dot.hidden ? "off" : "ON"} | ok ${vis(ok) ? JSON.stringify(ok.textContent.trim()) : "-"} | line ${vis(er) ? JSON.stringify(er.textContent.trim()) + " h" + Math.round(er.getBoundingClientRect().height) : "-"} | wide ${document.documentElement.scrollWidth - innerWidth}`; });
  const go = async (page, hash = "") => { w.stay = false; await page.goto("about:blank"); await page.goto(w.edit + hash); await settle(page); await page.waitForTimeout(700); };
  const tab = async (page, g, l) => { await page.click(`.lg-qgroup[data-qgroup=${g}]`); await page.waitForTimeout(250); if (l && g !== "Screens") await page.locator(".lg-qrow:not([hidden]) .lg-qtab", { hasText: l }).first().click(); await page.waitForTimeout(500); if (l && g === "Screens") { await page.locator(`[data-insp-entry="fn-board"] [data-insp-tab-btn="${l}"]`).click({ timeout: 5000 }); await page.waitForTimeout(350); } };
  const back = async page => { const n = w.asked.length; w.stay = true; const url = page.url(); await page.click(".lg-top-back", { noWaitAfter: true }); await page.waitForTimeout(900); const asked = w.asked.length - n; w.stay = false; return asked ? "asks " + asked : page.url() === url ? "no question, still here" : "no question, left"; };
  const since = n => JSON.stringify(w.writes.slice(n).map(x => x.method + " " + x.path.replace(/.*leadgen/, "").slice(0, 70) + " " + x.body.slice(0, 90)));
  const top = async page => { await page.click("#lg-variant-save"); await page.waitForTimeout(1500); };
  const name = page => page.locator('[data-insp-entry="fn-board"] [data-insp-tab="Name"] [data-insp-control="fn-board/name/name"] input');
  const start = async part => {
    w = await startWorld(width, { other: true }); const k = w.kit;
    const q = await k.send("GET", `/quotes/${w.id}`).catch(() => null);
    const tree = await k.send("GET", `/quotes/${w.id}/structure`); const variant = tree.funnels[0].variants[0].public_id;
    await step(part, "seed fork", async () => { await k.send("POST", `/variants/${variant}/fork`); });
    await step(part, "seed popups", async () => {
      const p = await k.send("POST", "/sections", { section_name: "Leaving", headline_text: "Leaving", activity: "quote_funnel", vertical: "health", status: "active", display_mode: "popup", content_json: { components: [{ type: "ContinueButton", question_id: "go_leaving", props: { label: "Continue" } }] } });
      const path = `/api/admin/leadgen/dyn/l7/settings?quote=${w.id}`; const now = await k.ask(path, { method: "GET" }); const seen = await now.json(); log(part, "screens for rules " + JSON.stringify((seen.screens ?? []).map(s => s.name)));
      const rule = { id: "abcdefgh", popup: p.public_id, trigger: { kind: "time_on_screen", seconds: 5 }, where: (seen.screens ?? []).map(s => s.section_public_id), once: true, shape: "sheet", panel: "" };
      for (const shape of ["sheet", "drawer", "card", "full", undefined]) { const r = { ...rule, shape }; delete r.panel; const res = await k.ask(path, { method: "PUT", headers: { "content-type": "application/json", "if-match": now.headers.get("etag") ?? "*" }, body: JSON.stringify({ rules: [r] }) }); if (res.ok) { log(part, "rule stored, shape " + shape); break; } log(part, `rule ${shape}: ${res.status} ${(await res.text()).slice(0, 200)}`); }
    });
    w.errs = []; w.page.on("pageerror", e => { if (!/serviceWorker/.test(e.message)) w.errs.push(e.message); }); w.page.setDefaultTimeout(8000);
    return w.page;
  };
  const V = (page, s) => page.locator(s).locator("visible=true").first();
  // Each panel: how to change it, how to take it back, its own Save, and the address its Save writes to.
  const P = {
    Variables: { at: ["Logic", "Variables"], el: "input[aria-label^='Sample value']", save: "[data-l1-save]", url: /dyn\/variables/ },
    "Pop-up rules": { at: ["Logic", "Pop-ups"], el: "[data-l7-quote] select[name=once]", pick: "always", save: "[data-l7-save]", url: /l7\/settings/ },
    Flow: { at: ["Logic", "Flow"], el: "[data-l12-flow] input[name=report_name]", save: "[data-l12-save]", url: /l12\/|dyn\/flow/ },
    Connectors: { at: ["Data"], save: "[data-l11-save]", url: /l11\/quotes/ },
    "A/B shares": { at: ["Launch", "A/B"], el: "[data-alloc-input]", two: ["30", "70"], save: "#lg-save-allocations", url: /shares|allocation|structure/ },
    Activation: { at: ["Launch", "Activation"], el: "[data-site-slug]", text: "summer-way", save: "[data-save-activation]", url: /\/activation\// },
    Settings: { at: ["Screens", "Settings"], el: "#lg-lander-headline", save: "[data-funnel-settings-save]", url: /\/variants\/|settings|funnels\// },
  };
  const change = async (page, n) => { const p = P[n]; await tab(page, ...p.at); await page.waitForTimeout(800);
    if (n === "Connectors") { await V(page, "button:has-text('+ Connector')").click(); await page.waitForTimeout(400); await page.locator("dialog[open] button:visible", { hasText: /Amplitude/ }).first().click(); await page.waitForTimeout(500); await page.locator("dialog[open] input:not([type=password]):not([type=checkbox]):visible").first().fill("Ours"); await page.locator("[data-l11-done]").click(); await page.waitForTimeout(500); return; }
    if (p.two) { const f = page.locator(p.el).locator("visible=true"); p.was = [await f.nth(0).inputValue(), await f.nth(1).inputValue()]; await f.nth(0).fill(p.two[0]); await f.nth(1).fill(p.two[1]); }
    else if (p.pick) { p.was = await V(page, p.el).inputValue(); await V(page, p.el).selectOption(p.pick); }
    else { p.was = await V(page, p.el).inputValue(); await V(page, p.el).fill(p.text ?? "Kept words"); }
    await page.waitForTimeout(700); };
  const stands = async (page, n) => { const p = P[n]; if (n === "Connectors") return page.evaluate(() => document.querySelector('[data-panel="dyn-connectors"]').textContent.includes("Ours")); return V(page, p.el).inputValue().catch(() => "not in sight"); };
  const undo = async (page, n) => { const p = P[n];
    if (n === "Connectors") { await V(page, "[data-panel='dyn-connectors'] button:has-text('Remove')").click(); await page.waitForTimeout(500); const d = page.locator("dialog[open] button:visible", { hasText: /Remove|Delete/ }).first(); if (await d.count()) await d.click(); }
    else if (p.two) { const f = page.locator(p.el).locator("visible=true"); await f.nth(0).fill(p.was[0]); await f.nth(1).fill(p.was[1]); }
    else if (p.pick) await V(page, p.el).selectOption(p.was); else await V(page, p.el).fill(p.was);
    await page.waitForTimeout(800); };
  const own = async (page, n) => { const n0 = w.writes.length; await V(page, P[n].save).click(); await page.waitForTimeout(1800); return since(n0); };
  const NAMES = Object.keys(P);
  it("eight", T, async () => {
    const page = await start("eight");
    for (const n of NAMES) { const L = line => log("eight", `${n} | ${line}`);
      await step("eight", n + " 1", async () => { await go(page); L("opened: " + await bar(page)); await change(page, n); L("changed: " + await bar(page)); L("Back " + await back(page)); const n0 = w.writes.length; await top(page); L(`1 Save on top: ${since(n0)} ${await bar(page)} stands ${await stands(page, n)}`); await pic(page, "top-" + n.replace(/\W/g, "")); L("Back " + await back(page)); await tab(page, "Screens", "Pages"); L("on Pages: " + await bar(page)); });
      await step("eight", n + " 5", async () => { await go(page); await change(page, n); const no = async r => r.request().method() === "GET" ? r.fallback() : r.fulfill({ status: 500, headers: { "content-type": "application/json" }, body: '{"error":"The store said no."}' }); await page.route(P[n].url, no); L(`5 own Save refused: ${await own(page, n)} ${await bar(page)} stands ${await stands(page, n)} Back ${await back(page)}`); await page.unroute(P[n].url, no);
        const lost = async r => r.request().method() === "GET" ? r.fallback() : r.abort(); await page.route(P[n].url, lost); L(`5 no answer: ${await own(page, n)} ${await bar(page)} stands ${await stands(page, n)} Back ${await back(page)}`); await page.unroute(P[n].url, lost); await top(page); L("then Save on top: " + await bar(page)); });
      await step("eight", n + " 4", async () => { await go(page); await change(page, n); L("4 changed " + await bar(page)); await undo(page, n); L(`4 taken back: ${await bar(page)} stands ${await stands(page, n)} own Save on ${await V(page, P[n].save).isEnabled().catch(() => "not in sight")}`); await top(page); L("4 Save on top after that: " + await bar(page)); L("Back " + await back(page)); });
      await step("eight", n + " 7+3", async () => { await go(page); await tab(page, "Screens", "Name"); await name(page).fill("Autumn " + n.replace(/\W/g, "")); await change(page, n); let n0 = w.writes.length; await top(page); L(`7 with a name: ${since(n0)} stored ${w.stored()} ${await bar(page)}`); if (n === "Activation" || n === "Settings") await tab(page, ...P[n].at);
        L(`3 own Save: ${await own(page, n)} ${await bar(page)}`); await pic(page, "own-" + n.replace(/\W/g, "")); if (n === "Settings") await page.waitForTimeout(1500); await top(page); L("8 Save on top now: " + await bar(page)); L("Back " + await back(page)); });
    }
    log("eight", "page faults " + JSON.stringify(w.errs));
  });
  it("pairs", T, async () => {
    const page = await start("pairs");
    for (let i = 0; i < NAMES.length; i++) { const a = NAMES[i], b = NAMES[(i + 1) % NAMES.length];
      await step("pairs", a + "+" + b, async () => { await go(page); await change(page, a); await change(page, b); await top(page); log("pairs", `${a} + ${b}: ${await bar(page)}`); await tab(page, ...P[b].at); await page.waitForTimeout(500); log("pairs", `  own Save of ${b}: ${await own(page, b)} ${await bar(page)}`); await top(page); log("pairs", `  Save on top: ${await bar(page)}`); }); }
    await step("pairs", "all", async () => { await go(page); for (const n of NAMES) await change(page, n); await top(page); log("pairs", "all seven: " + await bar(page)); await pic(page, "all"); });
    log("pairs", "page faults " + JSON.stringify(w.errs));
  });
  it("more", T, async () => {
    const page = await start("more"), M = (n, f) => step("more", n, f), L = l => log("more", l);
    await M("analytics id", async () => { await go(page); await tab(page, "Launch", "Activation"); await page.waitForTimeout(700); const f = V(page, "[data-site-analytics]"); await f.fill("G-MADEUP12"); await page.waitForTimeout(700); L("Analytics ID typed: " + await bar(page)); await top(page); L("  Save on top: " + await bar(page) + " stands " + await f.inputValue() + " Back " + await back(page)); await pic(page, "analytics-id"); await f.fill(""); await page.waitForTimeout(700); L("  taken back: " + await bar(page)); });
    await M("sample, longer and back", async () => { await go(page); await tab(page, "Logic", "Variables"); await page.waitForTimeout(700); for (const s of ["input[type=text][aria-label^='Sample value']", "input[type=number][aria-label^='Sample value']", "select[aria-label^='Sample value']"]) { const f = V(page, s); if (!await f.count()) { L("no " + s); continue; } const was = await f.inputValue(); if (s.startsWith("select")) { const o = await f.locator("option").evaluateAll(e => e.map(x => x.value)); await f.selectOption(o.find(x => x !== was)); await page.waitForTimeout(500); await f.selectOption(was); } else { await f.fill(was + "1"); await page.waitForTimeout(500); await f.fill(was); } await page.waitForTimeout(700); L(`sample ${s} ${JSON.stringify(was)} changed and back: ${await bar(page)} own Save on ${await V(page, "[data-l1-save]").isEnabled()} its line ${JSON.stringify(await page.locator("[data-l1-status]").textContent())}`); if (s.startsWith("input[type=text")) await pic(page, "sample-back"); await go(page); await tab(page, "Logic", "Variables"); await page.waitForTimeout(700); } });
    await M("timer and calculation", async () => { await go(page); await tab(page, "Logic", "Variables"); await page.waitForTimeout(700); await V(page, "[data-l1-new-timer]").click(); await page.waitForTimeout(500); L("new timer opened: " + await bar(page)); await V(page, "[aria-label='Timer name']").fill("Offer"); await page.waitForTimeout(500); L("  typed: " + await bar(page)); await top(page); L("  Save on top: " + await bar(page)); await V(page, "[data-l1-timer-editor] [data-l1-cancel]").click(); await page.waitForTimeout(700); L("  Cancel: " + await bar(page)); await V(page, "[data-l1-new-calc]").click(); await page.waitForTimeout(600); L("new calculation opened: " + await bar(page)); await V(page, "[data-l1-calc-editor] input[type=text], [data-l1-calc-editor] input").fill("Total"); await page.waitForTimeout(500); L("  typed: " + await bar(page)); await V(page, "[data-l1-calc-editor] [data-l1-cancel]").click(); await page.waitForTimeout(700); L("  Cancel: " + await bar(page)); });
    await M("popup back", async () => { const at = async () => { await go(page); await tab(page, "Logic", "Pop-ups"); await page.waitForTimeout(1200); }; const R = "[data-l7-quote] ";
      const say = async t => { await page.waitForTimeout(700); L(`${t}: ${await bar(page)} own Save on ${await page.locator("[data-l7-save]").isEnabled()}`); };
      await at(); const sh = V(page, R + "select[name=shape]"), was = await sh.inputValue(); L("shape stored " + was); await sh.selectOption(""); await sh.selectOption(was); await say("shape to default and back"); await top(page); await say("  Save on top");
      await at(); const c = page.locator(R + "input[name=where]").locator("visible=true"); L("screens ticked " + await c.count()); await c.first().uncheck(); await c.first().check(); await say("first screen unticked and ticked"); await pic(page, "popup-back"); await top(page); await say("  Save on top"); L("  Back " + await back(page));
      await at(); const s = V(page, R + "input[name=seconds]"); await s.fill("9"); await s.fill("5"); await say("seconds 9 and 5 again"); await s.fill(""); await s.fill("5"); await say("seconds emptied and 5 again"); });
    await M("lost but stored", async () => { for (const n of ["Variables", "Flow"]) { await go(page); await tab(page, ...P[n].at); await page.waitForTimeout(700); const f = V(page, P[n].el), was = await f.inputValue(); await f.fill("New words"); const h = async r => { if (r.request().method() === "GET") return r.fallback(); const q = r.request(), u = new URL(q.url()); await w.kit.ask(u.pathname + u.search, { method: q.method(), headers: q.headers(), body: q.postData() }); return r.abort(); }; await page.route(P[n].url, h); await own(page, n); await page.unroute(P[n].url, h); L(`${n} stored but answer lost: ${await bar(page)}`); if (n === "Variables") await f.fill(""); else await f.fill(was); await page.waitForTimeout(800); L(`  old value typed back: ${await bar(page)} own Save on ${await V(page, P[n].save).isEnabled()}`); } });
    await M("slow own save", async () => { for (const n of ["Variables", "Flow", "Pop-up rules"]) { await go(page); await change(page, n); let free; const gate = new Promise(r => { free = r; }); const h = async r => { if (r.request().method() === "GET") return r.fallback(); await gate; return r.fallback(); }; await page.route(P[n].url, h); await V(page, P[n].save).click(); await page.waitForTimeout(500); await top(page); L(`${n} being saved, Save on top: ${await bar(page)}`); free(); await page.waitForTimeout(1800); L(`  answered: ${await bar(page)}`); await page.unroute(P[n].url, h); } });
    await M("A/B empty", async () => { await go(page); await tab(page, "Launch", "A/B"); await page.waitForTimeout(600); const f = V(page, "[data-alloc-input]"), was = await f.inputValue(); await f.fill(""); await page.waitForTimeout(600); L("share emptied: " + await bar(page)); await f.fill(was + ".0"); await page.waitForTimeout(600); L(`share ${was}.0: ${await bar(page)}`); });
    await M("cost", async () => { await go(page); for (const g of ["Screens", "Look", "Logic", "Data", "Launch"]) await tab(page, g); L("one question, middle of 200: " + await page.evaluate(() => { const t = []; for (let i = 0; i < 200; i++) { const a = performance.now(); window.__lgUnsaved(); t.push(performance.now() - a); } t.sort((a, b) => a - b); return t[100].toFixed(2) + " ms, worst " + t[199].toFixed(2); })); });
    log("more", "page faults " + JSON.stringify(w.errs));
  });
  it("sweep", T, async () => { // every field of every destination: changed and put back at once; does the dot stay on?
    const page = await start("sweep");
    for (const [g, l] of [["Screens", "Funnel"], ["Screens", "Pages"], ["Screens", "First page"], ["Screens", "Settings"], ["Screens", "Name"], ["Look", "Themes"], ["Look", "Templates"], ["Logic", "Variables"], ["Logic", "Flow"], ["Logic", "Pop-ups"], ["Data"], ["Launch", "A/B"], ["Launch", "Activation"], ["Launch", "Analytics"]]) await step("sweep", g + l, async () => {
      await go(page); await tab(page, g, l); await page.waitForTimeout(1200); log("sweep", `${g} ${l ?? ""} opened: ${await bar(page)}; Save buttons in sight: ${JSON.stringify(await page.locator("button:visible", { hasText: /save|create|apply/i }).allInnerTexts())}`);
      const S = "#lg-quote-editor input:not([type=hidden]):not([type=file]):not([type=radio]), #lg-quote-editor select, #lg-quote-editor textarea"; const count = Math.min(await page.locator(S).locator("visible=true").count(), 24);
      for (let i = 0; i < count; i++) { const f = page.locator(S).locator("visible=true").nth(i); const r = await f.evaluate(e => { if (e.disabled || e.readOnly) return null; const fire = t => e.dispatchEvent(new Event(t, { bubbles: true })); const n = (e.getAttribute("aria-label") || e.labels?.[0]?.textContent || e.name || e.id || e.outerHTML.slice(0, 60)).trim().slice(0, 50); const was = e.type === "checkbox" ? e.checked : e.value;
          if (e.type === "checkbox") { e.click(); return n; } if (e.tagName === "SELECT") { const o = [...e.options].find(o => o.value !== was && !o.disabled && !/new|\+/i.test(o.text)); if (!o) return null; e.value = o.value; fire("input"); fire("change"); if (!e.isConnected) return n; e.value = was; fire("input"); fire("change"); return n; }
          e.focus(); e.value = e.type === "number" ? String(Number(was || 0) + 1) : e.type === "date" ? "2026-01-02" : e.type === "color" ? "#123456" : was + "x"; fire("input"); fire("change"); e.value = was; fire("input"); fire("change"); e.blur(); return n; }).catch(e => "ERR " + e.message.slice(0, 80)); if (r === null) continue;
        await page.waitForTimeout(120); await f.evaluate(e => { if (e.type === "checkbox") e.click(); }).catch(() => {}); await page.waitForTimeout(520); const b = await bar(page).catch(() => "gone"); if (/dot ON/.test(b)) { log("sweep", `  STAYS ON after ${JSON.stringify(r)}`); await go(page); await tab(page, g, l); await page.waitForTimeout(900); } }
      log("sweep", `  fields ${count}`); });
    await step("sweep", "split window", async () => { await go(page); await tab(page, "Screens", "Pages"); await page.waitForTimeout(900); const m = await page.evaluate(() => [...document.querySelectorAll("[data-shared-ab-dialog],[data-shared-ruled-dialog],#lg-qr-modal")].map(e => (e.id || [...e.attributes].map(a => a.name).find(a => /dialog/.test(a))) + " in editor " + !!e.closest("#lg-quote-editor") + " in settings host " + !!e.closest("[data-insp-host]") + " in dyn " + !!e.closest('[data-panel^="dyn-"]'))); log("sweep", JSON.stringify(m));
      log("sweep", "buttons on Pages " + JSON.stringify((await page.locator("button:visible").evaluateAll(e => e.map(x => (x.getAttribute("aria-label") || x.innerText).trim().slice(0, 30)))).slice(0, 60))); });
    log("sweep", "page faults " + JSON.stringify(w.errs));
  });
  it("look", T, async () => { const page = await start("look"); for (const [n, g, l] of [["top-screens", "Screens", "Funnel"], ["top-look", "Look", "Themes"], ["top-logic", "Logic", "Variables"], ["top-data", "Data"], ["top-launch", "Launch", "A/B"], ["screens-name", "Screens", "Name"]]) await step("look", n, async () => { await go(page); await tab(page, g, l); await page.waitForTimeout(700); await pic(page, n); log("look", n + " " + await bar(page) + " " + JSON.stringify(await page.evaluate(() => [".lg-editor-head", ".lg-qgroups", ".lg-qrow:not([hidden])", "#lg-variant-save", ".lg-top-back"].map(s => { const e = document.querySelector(s); if (!e) return s + " none"; const r = e.getBoundingClientRect(), c = getComputedStyle(e); return `${s} ${Math.round(r.left)},${Math.round(r.top)} ${Math.round(r.width)}x${Math.round(r.height)} ${c.fontSize}/${c.fontWeight} ${c.backgroundColor} r${c.borderTopLeftRadius}`; })))); });
    await step("look", "menus", async () => { await go(page); await page.click(".lg-editor-head .builder-context>summary"); await page.waitForTimeout(400); await pic(page, "top-settings"); await page.keyboard.press("Escape"); await page.click("#lg-preview-show"); await page.waitForTimeout(1200); await pic(page, "top-preview"); });
  });
});
