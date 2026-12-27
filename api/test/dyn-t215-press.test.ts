// @ts-nocheck
// T215 review, throwaway: walks that print, they assert nothing.
import { afterEach, describe, it } from "vitest";
import { closeCard, lines, look, overlay, pageIn, pressGift, shot, shown, stage } from "./helpers/dyn-t215-rig";
import { editSection } from "./helpers/t39-stage";
const T = 170_000, NAMES = ["Phone", "Desktop"];
let me;
afterEach(async () => { await me?.s.close(); me = undefined; }, 60_000);
const FRAME = { version: 1, template: "centered", progress: { style: "bar" }, section_slot: { continue_placement: "inside_unit" }, back: { style: "text", position: "in_card", label: "Back", history_fallback: false } };
const text = (id, t) => ({ type: "TextBlock", question_id: id, props: { role: "body", text: t } });
const btn = (id, label, act) => ({ type: "ContinueButton", question_id: id, props: { label, ...(act && { dyn: { button_action: act } }) } });
const mail = (id, label) => ({ type: "EmailInputQuestion", question_id: id, internal_field: id, props: { label } });
const link = (id) => ({ type: "LegalNote", question_id: id, props: { html: 'Read our <a href="https://example.com/terms">terms</a> first.' } });
const say = (k, ...a) => console.log(`WALK ${k} ` + a.map(x => typeof x === "string" ? x : JSON.stringify(x)).join(" "));
const brief = v => [v.words, `covers ${v.covers} pops ${v.pops}`, v.shape];
const focus = p => p.evaluate(() => { const a = document.activeElement; return a ? `${a.tagName} ${a.getAttribute("title") || a.getAttribute("aria-label") || a.textContent.trim().slice(0, 20)}` : "none"; });
const inside = at => at.locator("body").evaluate(b => { const a = b.ownerDocument.activeElement; return a ? `${a.tagName}.${String(a.className).slice(0, 30)} ${(a.getAttribute("aria-label") || a.textContent || "").trim().slice(0, 25)}` : "none"; }).catch(() => "gone");
const writes = w => [...w.log.filter(x => !/^GET /.test(x) && !/\/preview$/.test(x)), ...w.all.filter(x => /example\.com|CONSOLE|PAGEERROR/.test(x))];
const sees = (p, a) => overlay(p).getByRole("button", { name: a, exact: true }).click();
const both = async (p) => [brief(await look(pageIn(p, 0)).catch(() => ({ words: "hidden" }))), brief(await look(pageIn(p, 1)).catch(() => ({ words: "hidden" })))];
async function own(width, parts, rules) {
  me = await stage(width); const { s, p } = me, sec = await s.section("Welcome", parts), q = await s.funnel("Walk", sec, [me.next]);
  await s.send("PUT", `/funnels/${q.funnel}/frame`, { frame_config_json: FRAME });
  if (rules) await me.setRules(q.id, rules(sec));
  await p.goto(`${editSection(sec, q.id)}&funnel=${q.funnel}`); await p.waitForLoadState("load"); await p.waitForTimeout(1500);
  p.on("popup", x => say("LEFT", "a new window", x.url()));
  return { p, s, w: me.w };
}
const popup = async (s, name, parts) => String((await s.send("POST", "/sections", { section_name: name, activity: "quote_funnel", vertical: "finance", headline_text: name, status: "active", display_mode: "popup", continue_mode: "button", content_json: { components: parts } })).public_id);
const manual = (id, pop, sec, more = {}) => ({ id, popup: pop, trigger: { kind: "manual" }, where: [sec], once: false, ...more });
const tap = async (k, at, what, how) => { try { await how(); } catch (e) { say(k, what, "FAILED", String(e).split("\n")[0]); } await new Promise(r => setTimeout(r, 900)); };

for (const width of [390, 1280]) describe(`${width}px`, () => {
  it("a presses, Close, Escape, focus, Tab", async () => {
    me = await stage(width); await me.load(); await me.make(); await me.preview(); const { p, w } = me, A = pageIn(p, 0), B = pageIn(p, 1), k = `a${width}`;
    say(k, "focus at opening", await focus(p));
    say(k, "Gift in Phone", brief(await pressGift(p, A)), "Desktop", brief(await look(B)), "focus", await focus(p), await inside(A));
    say(k, "Gift in Desktop too", brief(await pressGift(p, B)), "Phone", brief(await look(A))); await shot(p, `a-both-open-${width}`);
    say(k, "Close in Phone", brief(await closeCard(p, A)), "Desktop", brief(await look(B)), "focus", await inside(A));
    await closeCard(p, B); await pressGift(p, A); await p.keyboard.press("Escape"); await p.waitForTimeout(900);
    say(k, "Escape 1: overlay", await overlay(p).isVisible(), brief(await look(A).catch(() => ({ words: "gone" }))));
    if (await overlay(p).isVisible()) { await p.keyboard.press("Escape"); await p.waitForTimeout(600); say(k, "Escape 2: overlay", await overlay(p).isVisible(), "focus", await focus(p)); }
    if (await overlay(p).isVisible()) await me.close();
    await me.preview(); const seq = [];
    for (let i = 0; i < 16; i++) { await p.keyboard.press("Tab"); const f = await focus(p); seq.push(f + (f.startsWith("IFRAME") ? " > " + await inside(/Phone/.test(f) ? A : B) : "")); }
    say(k, "Tab", seq.join(" | ")); const back = [];
    for (let i = 0; i < 8; i++) { await p.keyboard.press("Shift+Tab"); const f = await focus(p); back.push(f + (f.startsWith("IFRAME") ? " > " + await inside(/Phone/.test(f) ? A : B) : "")); }
    say(k, "Shift+Tab", back.join(" | ")); say(k, "writes", writes(w));
  }, T);
  it("b Replay, theme, one page only", async () => {
    me = await stage(width); await me.load(); await me.make(); await me.preview(); const { p, w } = me, A = pageIn(p, 0), k = `b${width}`;
    await pressGift(p, A); await sees(p, "Phone"); await p.waitForTimeout(500); say(k, "Phone only, open", brief(await look(A))); await shot(p, `b-phone-only-${width}`);
    await sees(p, "Desktop"); await p.waitForTimeout(500); say(k, "Desktop only, Phone was open", brief(await look(pageIn(p, 1)))); await shot(p, `b-desktop-only-${width}`);
    await sees(p, "Both"); await p.waitForTimeout(500); say(k, "Both again", await both(p));
    await overlay(p).getByRole("button", { name: /Replay/ }).click(); await me.stands("Welcome"); say(k, "Replay with it open", await both(p));
    await pressGift(p, A); const list = overlay(p).locator("select"), all = await list.locator("option").allTextContents(); say(k, "themes", all, "title", await list.getAttribute("title"));
    await list.selectOption({ index: all.length - 1 }); await p.waitForTimeout(3500); say(k, "another theme with it open", await both(p), await lines(p));
    say(k, "Gift after the theme", brief(await pressGift(p, A))); await shot(p, `b-theme-${width}`); say(k, "writes", writes(w));
  }, T);
  it("c an ordinary pop-up, and what leaves the page", async () => {
    let pop; const k = `c${width}`; const boot = stage; void boot;
    me = await stage(width); pop = await popup(me.s, "Offer", [text("o_line", "Offer inside"), link("o_link"), mail("o_mail", "Your email"), btn("o_shut", "Shut it", { do: "popup_close" }), btn("o_go", "Continue")]);
    const { s, p, w } = me, sec = await s.section("Welcome", [text("t_line", "Welcome"), mail("q_mail", "Mail here"), link("t_link"), btn("b_open", "Open offer", { do: "popup_open", popup: pop }), btn("b_go", "Continue")]);
    const q = await s.funnel("Walk", sec, [me.next]); await s.send("PUT", `/funnels/${q.funnel}/frame`, { frame_config_json: FRAME }); await me.setRules(q.id, [manual("r1", pop, sec)]);
    await p.goto(`${editSection(sec, q.id)}&funnel=${q.funnel}`); await p.waitForTimeout(2500); p.on("popup", x => say(k, "LEFT: a new window", x.url())); p.on("framenavigated", f => { if (f !== p.mainFrame() && !/^about:srcdoc/.test(f.url())) say(k, "LEFT: frame went to", f.url()); });
    await me.preview();
    for (const i of [0, 1]) {
      const at = pageIn(p, i), n = NAMES[i];
      await tap(k, at, "link", () => shown(at.getByRole("link", { name: "terms" })).first().click()); say(k, n, "after link on screen", brief(await look(at)));
      await tap(k, at, "typing", async () => { await shown(at.locator("input")).first().fill("a@example.com"); await p.keyboard.press("Enter"); }); say(k, n, "after Enter in the text box", brief(await look(at)));
      const back = await at.locator("[data-lg-back]").evaluateAll(l => l.map(e => e.checkVisibility())); say(k, n, "Back buttons seen", back);
      await tap(k, at, "Open offer", () => shown(at.getByRole("button", { name: "Open offer" })).first().click()); say(k, n, "opened", brief(await look(at))); if (i === 0) await shot(p, `c-open-${width}`);
      const host = at.locator(".lg-dyn-popup-host");
      await tap(k, at, "link in pop-up", () => shown(host.getByRole("link", { name: "terms" })).first().click()); say(k, n, "after link in pop-up", brief(await look(at)));
      await tap(k, at, "text in pop-up", async () => { await shown(host.locator("input")).first().fill("x@example.com"); await p.keyboard.press("Enter"); }); say(k, n, "after Enter in pop-up", brief(await look(at)));
      if ((await look(at)).pops) { await tap(k, at, "Continue in pop-up", () => shown(host.getByRole("button", { name: "Continue", exact: true })).first().click()); say(k, n, "after its Continue", brief(await look(at))); if (i === 0) await shot(p, `c-continue-${width}`); }
      if (!(await look(at)).pops) await tap(k, at, "Open again", () => shown(at.getByRole("button", { name: "Open offer" })).first().click());
      await tap(k, at, "Shut it", () => shown(host.getByRole("button", { name: "Shut it" })).first().click()); say(k, n, "after Shut it", brief(await look(at)));
    }
    say(k, "writes and outside", writes(w));
  }, T);
  it("d a section without a pop-up button", async () => {
    const k = `d${width}`, { p, w } = await own(width, [text("t_line", "Welcome"), mail("q_mail", "Mail here"), btn("b_go", "Continue")]); await me.preview();
    say(k, "frames", await overlay(p).locator("iframe").evaluateAll(l => l.map(f => [f.inert, f.tabIndex, getComputedStyle(f).pointerEvents])));
    const r = await overlay(p).locator("iframe").first().boundingBox(); await p.mouse.click(r.x + r.width / 2, r.y + 60); say(k, "focus after a press on the page", await focus(p));
    const seq = []; for (let i = 0; i < 9; i++) { await p.keyboard.press("Tab"); seq.push(await focus(p)); } say(k, "Tab", seq.join(" | ")); say(k, "writes", writes(w));
  }, T);
  it("e a pop-up out of a pop-up, off, deleted, and a long page", async () => {
    const k = `e${width}`; me = await stage(width); const { s, p, w } = me;
    const two = await popup(s, "Second", [text("s_line", "Second inside")]), one = await popup(s, "First", [text("f_line", "First inside"), btn("f_two", "Open second", { do: "popup_open", popup: two })]);
    const off = await popup(s, "Off", [text("x_line", "Off inside")]), gone = await popup(s, "Gone", [text("g_line", "Gone inside")]);
    const sec = await s.section("Welcome", [text("t_line", "Welcome"), btn("b1", "Open first", { do: "popup_open", popup: one }), btn("b2", "Open off", { do: "popup_open", popup: off }), btn("b3", "Open gone", { do: "popup_open", popup: gone }), ...Array.from({ length: 45 }, (_, i) => text(`l${i}`, `Line ${i}`)), btn("b_go", "Continue")]);
    const q = await s.funnel("Walk", sec, [me.next]); await s.send("PUT", `/funnels/${q.funnel}/frame`, { frame_config_json: FRAME });
    await me.setRules(q.id, [manual("r1", one, sec), manual("r2", two, sec), manual("r3", off, sec), manual("r4", gone, sec)]);
    s.db.prepare("UPDATE leadgen_sections SET status='inactive' WHERE public_id=?").run(off); try { s.db.prepare("UPDATE leadgen_sections SET status='archived' WHERE public_id=?").run(gone); } catch (e) { say(k, "archive", String(e)); }
    await p.goto(`${editSection(sec, q.id)}&funnel=${q.funnel}`); await p.waitForTimeout(2500);
    await me.preview(false); await p.waitForTimeout(5000); say(k, "lines", await lines(p)); const at = pageIn(p, 0);
    for (const b of ["Open off", "Open gone"]) { await tap(k, at, b, () => shown(at.getByRole("button", { name: b })).first().click({ timeout: 4000 })); const v = await look(at); say(k, b, v.words.filter(x => !/^Line/.test(x)), v.pops); }
    await tap(k, at, "Open first", () => shown(at.getByRole("button", { name: "Open first" })).first().click()); let v = await look(at); say(k, "first", v.words.filter(x => !/^Line/.test(x)), v.pops, "page", v.window);
    const where = await shown(at.getByText("First inside")).first().boundingBox().catch(() => null), win = p.viewportSize(); say(k, "the pop-up's words stand at", where, "window", win); await shot(p, `e-long-first-${width}`);
    await tap(k, at, "Open second", () => shown(at.getByRole("button", { name: "Open second" })).first().click({ timeout: 4000 })); v = await look(at); say(k, "second", v.words.filter(x => !/^Line/.test(x)), v.pops); await shot(p, `e-second-${width}`); say(k, "writes", writes(w));
  }, T);
  it("f 60 W's, focus rings, theme list", async () => {
    me = await stage(width); const k = `f${width}`; await me.load(); const { p, w } = me; await p.locator("#lg-section-name").evaluate((e, v) => { e.value = v; }, "W".repeat(60)); await me.make(); await me.preview();
    say(k, "name", await overlay(p).locator("[data-overlay-name]").evaluate(e => [e.textContent.length, e.title.length, e.clientWidth, e.scrollWidth, Math.round(e.getBoundingClientRect().right)]));
    const bar = overlay(p).locator(".studio-pv-bar"), box = await bar.boundingBox(); const clip = { x: 0, y: 0, width, height: Math.min(300, box.y + box.height + 60) };
    const stops = await bar.locator("button,select").all(); let i = 0;
    for (const el of stops) { await p.keyboard.press("Tab"); await p.waitForTimeout(150); await p.screenshot({ path: `${process.env.HAND_PICTURES}/f-ring${i++}-${width}.png`, clip }); say(k, "ring", await p.evaluate(() => { const a = document.activeElement, c = getComputedStyle(a), r = a.getBoundingClientRect(); return [a.textContent.trim().slice(0, 12), c.outline, c.outlineOffset, c.fontSize, c.fontWeight, c.padding, c.backgroundColor, c.color, [r.x, r.y, r.width, r.height].map(Math.round)]; })); }
    say(k, "groups", await overlay(p).locator("select").evaluate(e => [...e.querySelectorAll("optgroup")].map(g => [g.label, [...g.children].map(o => o.textContent)])));
    say(k, "writes", writes(w));
  }, T);
  it("g closed while it loads, opened again", async () => {
    me = await stage(width); const k = `g${width}`; await me.load(); await me.make(); const { p, w } = me; let hold = true; const was = w.rule;
    w.rule = q => was?.(q) ?? (hold && /\/preview$/.test(q.only) ? "hold" : null);
    await me.preview(false); await p.waitForTimeout(1500); say(k, "held", w.held.length, await lines(p)); await shot(p, `g-loading-${width}`); await me.close(); hold = false;
    const kept = [...w.log]; await me.preview(); say(k, "opened again", await both(p), await lines(p));
    for (const r of w.held) await r.fulfill({ status: 503, body: "x" }).catch(() => {}); await p.waitForTimeout(800); say(k, "late answers", await both(p), await lines(p), "busy", await overlay(p).getAttribute("aria-busy"));
    say(k, "Gift", brief(await pressGift(p, pageIn(p, 0)))); say(k, "writes", writes(w), kept.filter(x => !/^GET|preview$/.test(x)));
  }, T);
});
