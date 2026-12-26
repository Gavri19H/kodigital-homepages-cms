// @ts-nocheck -- a walk by hand, with pictures; thrown away afterwards.
import { appendFileSync } from "node:fs";
import { afterEach, describe, expect, it } from "vitest";
import { startWorld, settle } from "./helpers/dyn-t117-editor";
const DIR = process.env.HAND_PICTURES ?? "/tmp";
let w; afterEach(async () => { await w?.close(); });
const T = { timeout: 600_000 };
const dlg = p => p.locator("dialog[open]");
const P = {
  Variables: { at: ["Logic", "Variables"], f: p => p.locator("input[data-l1-sample][type=text]:visible").first(), own: "[data-l1-save]" },
  "Pop-up rules": { at: ["Logic", "Pop-ups"], f: p => p.locator('[data-l7-rule] select[aria-label="How often"]').first(), v: ["visitor", "always"], own: "[data-l7-save]" },
  Connectors: { at: ["Data"], v: ["Amplitude", "Renamed"], own: "[data-l11-save]",
    set: async (p, v) => { await p.locator("[data-l11-edit]:visible").first().click(); await dlg(p).locator("[name=name]").fill(v); await dlg(p).locator("[data-l11-done]").click(); }, get: p => p.locator("[data-l11-list] [data-l11-name]").first().innerText() },
  Flow: { at: ["Logic", "Flow"], f: p => p.locator("select[aria-label^='Back goes to']:visible").first(), own: "[data-l12-save]" },
  Settings: { at: ["Screens", "Settings"], f: p => p.locator("#lg-lander-headline"), v: ["", "Kept words"], own: "[data-funnel-settings-save]" },
  "A/B shares": { at: ["Launch", "A/B"], f: p => p.locator("[data-alloc-input]:visible").first(), own: "#lg-save-allocations" },
  Activation: { at: ["Launch", "Activation"], f: p => p.locator("[data-site-slug]:visible").first(), own: "[data-save-activation]" },
};
const names = Object.keys(P);
for (const width of [390, 1280]) describe(`walk ${width}`, () => {
  const state = page => page.evaluate(() => { const t = id => { const e = document.getElementById(id); return e && !e.hidden && e.getClientRects().length ? e.textContent : ""; }; return { error: t("lg-quote-error"), ok: t("lg-quote-ok"), dot: !document.querySelector(".lg-editor-head>.studio-unsaved").hidden }; });
  it("extras", T, async () => {
    w = await startWorld(width, { second: true }); const page = w.page, out = [], bad = [];
    const popup = await w.kit.send("POST", "/sections", { section_name: "Dialog", activity: "quote_funnel", vertical: "health", headline_text: "Wait", status: "active", display_mode: "popup", continue_mode: "button", content_json: { components: [{ type: "ContinueButton", question_id: "go_wait", props: { label: "Next" } }] } });
    const secs = w.kit.database.prepare("SELECT public_id, section_name FROM leadgen_sections WHERE section_name IN ('Welcome','Details')").all().map(x => x.public_id);
    await w.kit.send("PUT", "/dyn/l7/settings?quote=" + w.id, { rules: [{ id: "sample", popup: popup.public_id, trigger: { kind: "manual" }, where: secs, once: true, shape: "card", panel: undefined, if_another_open: "queue" }] }).catch(() => w.kit.send("PUT", "/dyn/l7/settings?quote=" + w.id, { rules: [{ id: "sample", popup: popup.public_id, trigger: { kind: "manual" }, where: secs, once: true, shape: "card" }] }));
    const go = async (g, l) => { w.stay = false; await page.goto("about:blank"); await page.goto(w.edit); await settle(page); await page.click(`.lg-qgroup[data-qgroup=${g}]`); await page.waitForTimeout(300); if (l) await page.locator(".lg-qrow:not([hidden]) .lg-qtab", { hasText: l }).first().click(); await page.waitForTimeout(1200); };
    const say = async (n, dot) => { await page.waitForTimeout(700); const s = await state(page); out.push(`${s.dot === dot ? "right" : "WRONG"} ${n} ${JSON.stringify(s)}`); if (s.dot !== dot) bad.push(n); };
    const top = async () => { await page.click("#lg-variant-save"); await page.locator("#lg-variant-save:enabled").waitFor(); };
    const step = async (n, f) => { try { await f(); } catch (e) { bad.push(n); out.push(`FAULT ${n} ${e.message.slice(0, 400)}`); } };
    await step("analytics", async () => { await go("Launch", "Activation"); const a = page.locator("[data-site-analytics]:visible").first(), was = await a.inputValue(); await a.fill("G-ABC1234567"); await a.blur(); await say("Analytics ID typed", true); await top(); await say("top Save names Activation", true); await page.screenshot({ path: `${DIR}/x-analytics-${width}.png` }); if (!/in Activation\./.test((await state(page)).error)) bad.push("analytics not named"); await a.fill(was); await a.blur(); await say("Analytics ID back", false); await a.fill("G-ABC1234567"); await a.blur(); await page.locator("[data-save-activation]:visible").first().click(); await page.waitForTimeout(2500); await say("Analytics ID stored", false); });
    await step("rules", async () => { await go("Logic", "Pop-ups"); const r = page.locator("[data-l7-rule]").first();
      for (const [n, sel] of [["Shape", "select[name=shape]"], ["Panel colour", "select[name=panel]"]]) { const e = r.locator(sel), was = await e.inputValue(), to = await e.evaluate(x => [...x.options].find(o => o.value && o.value !== x.value).value); await e.selectOption(to); await say(n + " changed", true); await e.selectOption(""); await e.selectOption(was); await say(n + " back", false); }
      const c = r.locator("input[name=where]").first(); await c.click(); await say("a screen changed", true); await c.click(); await say("screen back", false); await page.screenshot({ path: `${DIR}/x-rules-${width}.png` }); });
    const stored = () => String(w.kit.database.prepare("SELECT json FROM leadgen_dyn_quote_settings WHERE area='variables'").get()?.json ?? "");
    const sub = async l => { const t = page.locator(`[data-insp-tab-btn="${l}"]:visible`); if (await t.count()) { await t.first().click(); await page.waitForTimeout(400); } };
    const V = async (n, has) => { const s0 = async () => (await state(page)); await say(n + " changed", true); await top(); await say(n + ", Save on top", true); if (!/changes in Variables\./.test((await s0()).error)) { bad.push(n + " not named"); out.push("WRONG not named"); } await page.screenshot({ path: `${DIR}/x-${n.replace(/\W/g, "")}-${width}.png` }); await page.locator("[data-l1-save]:visible").click(); await page.waitForTimeout(1800); await say(n + ", own Save", false); if (!has.test(stored())) { bad.push(n + " not stored"); out.push("WRONG not stored " + stored()); } else out.push("right " + n + " is stored"); };
    await step("saved goes", async () => { await go("Logic", "Variables"); await top(); await page.waitForTimeout(900); let s = await state(page); out.push((s.ok === "Saved." ? "right" : "WRONG") + " Saved. stands " + JSON.stringify(s)); if (s.ok !== "Saved.") bad.push("saved stands"); const f = page.locator("input[data-l1-sample][type=text]:visible").first(); await f.click(); await page.keyboard.press("End"); await page.keyboard.type("x"); await say("one letter typed", true); s = await state(page); if (s.ok) { bad.push("Saved. stays"); out.push("WRONG Saved. stays"); } await page.keyboard.press("Backspace"); await say("the letter taken back", false); await page.keyboard.type("y"); await V("sample", /"samples":\{"[^}]*y"/); });
    await step("seed values", async () => { const id = w.kit.database.prepare("SELECT id FROM leadgen_quotes WHERE public_id=?").get(w.id).id; await w.kit.send("PUT", "/dyn/l1/variables?quote_id=" + id, { ...JSON.parse(stored()), calcs: [{ id: "c1", label: "Sum", tree: { op: "round", digits: 0, args: [{ op: "add", args: [{ num: 1 }, { num: 2 }] }] } }], timers: [{ id: "t1", label: "Offer", start: secs[0], seconds: 60 }] }).catch(e => out.push("seed " + e.message.slice(0, 300))); });
    await step("timer", async () => { await go("Logic", "Variables"); await sub("Timer"); await page.locator('[data-l1-row="timer:t1"] button', { hasText: "Edit" }).click(); await say("timer opened", false); await page.locator('[data-p15-outcome="hide_parts"]').click(); await say("At zero", true); await page.locator('[data-p15-outcome=""]').click(); await say("At zero back", false); await page.locator('[data-p15-outcome="hide_parts"]').click(); await V("At zero only", /hide_parts/); });
    await step("calculation", async () => { await go("Logic", "Variables"); await sub("Calculation"); await page.locator('[data-l1-row="calc:c1"] button', { hasText: "Edit" }).click(); await say("calculation opened", false); const f = page.locator('[data-l1-calc-editor] input[aria-label="Number"]:visible').first(), was = await f.inputValue(); await f.fill("7"); await say("a number", true); await f.fill(was); await say("the number back", false); await f.fill("7"); await V("calculation", /"num":7/); });
    await step("new calculation", async () => { await go("Logic", "Variables"); await sub("Calculation"); await page.locator("[data-l1-new-calc]").click(); await say("an empty new calculation", false); const f = page.locator("[data-l1-calc-editor] input:visible").first(); await f.fill("Total"); await say("its name typed", true); await f.fill(""); await say("its name taken back", false); });
    await step("flow", async () => { await go("Logic", "Flow"); const c = page.locator("[data-l12-flow] [name=ads]"); if (!await c.isVisible()) { out.push("no ads switch here"); return; } await c.click(); await say("ads switch", true); await c.click(); await say("ads back", false); });
    appendFileSync(`${DIR}/log-x-${width}.txt`, out.join("\n") + "\n"); expect(bad).toEqual([]);
  });
  for (const [i, me] of names.entries()) it(`panel ${i} ${me}`, T, async () => {
    const part = `p${i}`, bad = [], log = l => appendFileSync(`${DIR}/log-${part}-${width}.txt`, l + "\n");
    const ok = (n, c, more = "") => { log(`${c ? "right" : "WRONG"} ${n} ${more}`); if (!c) bad.push(n); };
    w = await startWorld(width, { second: true }); const page = w.page; let mode = "";
    const popup = await w.kit.send("POST", "/sections", { section_name: "Dialog", activity: "quote_funnel", vertical: "health", headline_text: "Wait", status: "active", display_mode: "popup", continue_mode: "button", content_json: { components: [{ type: "ContinueButton", question_id: "go_wait", props: { label: "Next" } }] } });
    await w.kit.send("PUT", "/dyn/l7/settings?quote=" + w.id, { rules: [{ id: "sample", popup: popup.public_id, trigger: { kind: "manual" }, where: [], once: true }] });
    await page.route("**/api/admin/**", r => !mode || r.request().method() === "GET" || /preview|check|plan\b/.test(r.request().url()) ? r.fallback() : mode === "cut" ? r.abort() : r.fulfill({ status: 500, contentType: "application/json", body: '{"error":"Refused"}' }));
    const pic = async n => { await page.evaluate(() => scrollTo(0, 0)); await page.screenshot({ path: `${DIR}/${part}-${n}-${width}.png` }); };
    const go = async () => { w.stay = false; await page.goto("about:blank"); await page.goto(w.edit); await settle(page); };
    const open = async n => { const [g, l] = P[n].at; await page.evaluate(() => scrollTo(0, 0)); await page.click(`.lg-qgroup[data-qgroup=${g}]`); await page.waitForTimeout(300); if (g === "Screens") await page.locator(`[data-insp-entry="fn-board"] [data-insp-tab-btn="${l}"]`).click(); else if (l) await page.locator(".lg-qrow:not([hidden]) .lg-qtab", { hasText: l }).first().click(); await page.waitForTimeout(900); };
    const get = n => P[n].get ? P[n].get(page) : P[n].f(page).inputValue();
    const set = async (n, v) => { if (P[n].set) await P[n].set(page, v); else { const f = P[n].f(page); await f.waitFor(); if (await f.evaluate(e => e.tagName) === "SELECT") await f.selectOption(v); else { await f.fill(v); await f.blur(); } } await page.waitForTimeout(700); };
    const top = async () => { await page.click("#lg-variant-save"); await page.locator("#lg-variant-save:enabled").waitFor(); await page.waitForTimeout(700); return state(page); };
    const own = async n => { await page.locator(P[n].own + ":visible").first().click(); await page.waitForTimeout(2200); const more = page.locator("[data-publish-anyway]:visible"); if (await more.count()) { log("  the review before publishing was confirmed"); await more.click(); await page.waitForTimeout(1500); } return state(page); };
    const asks = async () => { const n = w.asked.length; w.stay = true; await page.click(".lg-top-back", { noWaitAfter: true }); await page.waitForTimeout(1200); w.stay = false; return w.asked.length > n; };
    const J = JSON.stringify, named = (s, ...n) => s.error.includes(`Unsaved changes in ${n.join(", ")}. They have a Save of their own.`) && !s.ok && !/another tab/.test(s.error);
    const values = async n => { const now = await get(n); if (n === "Variables") return [now, now === "Utah" ? "Ohio" : "Utah"]; if (n === "Flow") return [now, await P[n].f(page).locator("option").nth(2).getAttribute("value")]; if (n === "A/B shares") return [now, "50"]; if (n === "Activation") return [now, "new-way"]; return [now, P[n].v.find(v => v !== now)]; };
    const seedC = async () => { await open("Connectors"); await page.locator("[data-l11-add]:visible").click(); await dlg(page).locator("button", { hasText: "Amplitude" }).first().click(); await dlg(page).locator("input[type=password]").first().fill("local-key-1357"); await dlg(page).getByText("Save key").first().click(); await page.waitForTimeout(900); await dlg(page).locator("[data-l11-done]").click(); await own("Connectors"); };
    const step = async (n, f) => { try { await f(); } catch (e) { bad.push(n); log(`FAULT ${n}: ${String(e.message).split("\n").slice(0, 5).join(" ")}`); await pic("fault-" + n.replace(/\W/g, "")).catch(() => {}); } };
    const other = names[(i + 1) % names.length];
    await go(); if (me === "Connectors" || other === "Connectors") await step("seed", async () => { await seedC(); await go(); });
    let s, A, B;
    await step("1-4", async () => {
      s = await state(page); ok("opened: no dot", !s.dot, J(s)); await open(me); [A, B] = await values(me); s = await state(page); ok("panel open: no dot", !s.dot, J([A, B]));
      await set(me, B); s = await state(page); ok("2 changed: dot", s.dot); await pic("changed");
      s = await top(); ok("1 top Save names it", named(s, me), J(s)); ok("1 value stands", await get(me) === B, await get(me)); ok("2 dot still on", s.dot); await pic("top-save");
      ok("2 Back asks", await asks());
      await set(me, A); s = await state(page); ok("4 taken back: dot off, line gone", !s.dot && !s.error, J(s)); await pic("taken-back");
      s = await top(); ok("8 Saved. alone", s.ok === "Saved." && !s.error, J(s)); ok("4 Back doesn't ask", !await asks());
    });
    await go();
    await step("5", async () => { await open(me); await set(me, B); await top();
      for (mode of ["refuse", "cut"]) { s = await own(me); ok(`5 own Save, ${mode}: dot, value`, s.dot && await get(me) === B, J(s) + await get(me)); await pic("own-" + mode); } mode = ""; });
    mode = "";
    await step("3", async () => { s = await top(); ok("5 named after it", named(s, me), J(s)); s = await own(me); ok("3 own Save: dot, line gone", !s.dot && !/Unsaved/.test(s.error), J(s)); await pic("own-save"); s = await top(); ok("8 Saved. after it", s.ok === "Saved.", J(s)); ok("3 Back doesn't ask", !await asks()); });
    await go();
    await step("6-7", async () => {
      await open(me); ok("3 stored", await get(me) === B, await get(me)); await set(me, A); await open(other); const [, o] = await values(other); await set(other, o);
      await page.click(".lg-qgroup[data-qgroup=Screens]"); await page.locator('[data-insp-entry="fn-board"] [data-insp-tab-btn="Name"]').click(); await page.locator('[data-insp-entry="fn-board"] [data-insp-tab="Name"] [data-insp-control="fn-board/name/name"] input').fill("Summer"); await page.waitForTimeout(400);
      s = await top(); const both = names.filter(n => n === me || n === other); ok("6 both named", named(s, ...both), J(s)); ok("7 name stored", /Summer/.test(w.stored()), w.stored()); await pic("both");
      await open(me); s = await own(me); ok("6 only the other", s.dot && (named(s, other) || !s.error), J(s)); await pic("only-other");
      s = await top(); ok("6 top Save names only the other", named(s, other), J(s)); w.stay = true; await open(other); await page.waitForTimeout(800); ok("6 the other's value stands", await get(other) === o, await get(other));
    });
    expect(bad).toEqual([]);
  });
});
