// T234, repair 1 (R1 to R6): answers lost or refused, Draft beside a second window, a double click. Written from the page of the order alone,
// without the product's code. "Cut off" = stored, the answer never arrives; "before the server" = nothing was stored.
import { afterEach, describe, expect, it } from "vitest";
import type { Page } from "playwright";
import { pick, press, settle } from "./helpers/dyn-t117-editor";
import { LINE, ON, heads, open, photo, save, see, set, shown, startRig, tab, until, words, type Change, type Rig, type Sent, type Site, type Stored } from "./helpers/dyn-t234-rig";

let r: Rig;
afterEach(async () => { await r?.close(); });
const plain = (s: Stored) => ({ on: s.on, address: s.address, id: s.id });
const brief = (L: Sent[]) => L.map(s => `${s.method} ${s.path.replace(/lgq_\w+/, "…")} ${s.body.slice(0, 200)} -> ${s.status}`);
const print = (what: string, x: unknown) => process.stdout.write(`\n[T234 ${what}] ${JSON.stringify(x)}\n`);
const red = async () => (await see(r.page, "T234.red()") as string[]).filter(t => !/^(Off|Archived)$/.test(t));
const LINES = `T234.says(/^${LINE.replace(/\./g, "\\.")}$/)`;
const quiet = async (from: number) => { // until every write is answered and nothing new goes out for a second
  let was = "", at = Date.now(); const end = at + 12_000;
  while (Date.now() < end) { const L = r.sent.slice(from), now = L.map(s => s.status).join(); if (now !== was) { was = now; at = Date.now(); } if (L.every(s => s.status) && Date.now() - at > 1000) break; await r.page.waitForTimeout(100); }
  await settle(r.page); return r.sent.slice(from);
};

/** Deactivate as a person presses it: did the question come, what went out, what stands there afterwards. */
async function deactivate(site: Site) {
  const { page } = r, from = r.sent.length; await open(page, site);
  if (!await see(page, `T234.mark(T234.button("${site}", "Deactivate"), "off")`)) throw new Error(`no Deactivate in ${site}'s row; ${await words(page)}`);
  const at = page.locator("[data-t234-off]"), grey = await at.isDisabled(); let asked = "";
  if (!grey) {
    await at.click(); const turn = page.getByRole("button", { name: "Turn off", exact: true }).filter({ visible: true }).first();
    for (let i = 0; i < 40 && !await turn.count(); i++) await page.waitForTimeout(100);
    if (await turn.count()) { asked = String(await turn.evaluate((e: any) => (e.closest("dialog, [role=dialog], [role=alertdialog], section, .card") ?? e.parentElement).innerText)).replace(/\s+/g, " ").trim(); await turn.click(); }
  }
  const sent = await quiet(from);
  return { grey, asked, sent: brief(sent), methods: sent.map(s => s.method), stored: plain(r.stored(site)), red: await red(), head: (await heads(page))[site], dialogs: r.w.asked.slice(-2), page: await words(page) };
}
/** West, never on: switched on at west1, stored, but here never learns it. */
async function liveUnknown() {
  await set(r.page, "West", { on: true, address: "west1" }); await r.cutNext(); const sent = await save(r, "West", { cut: true, once: true }), now = plain(r.stored("West"));
  print("R1 first Save, cut off", { sent: brief(sent), now, page: await words(r.page) });
  expect(now, "set-up: West is stored On at west1, the answer is lost").toEqual({ on: true, address: "west1", id: "" });
}
type Off = Awaited<ReturnType<typeof deactivate>>;
const cameOff = (d: Off, saw: string) => {
  expect.soft(d.asked, `the question comes. ${saw}`).not.toBe("");
  expect.soft(d.methods, `Turn off sends a DELETE. ${saw}`).toContain("DELETE");
  expect.soft(r.stored("West").on, `West is stored Off. ${saw}`).toBe(false);
  expect.soft(d.head?.state, `West's head line says Off. ${saw}`).toBe("Off");
};

/** Launch, Activation, Status: Funnel status, Draft; any question about it is answered with yes. */
async function draft() {
  const { page } = r, from = r.sent.length; if (!await tab(page, "Status")) throw new Error("no tab Status; " + await words(page));
  const chip = page.locator('[role=group][aria-label="Funnel status"], [role=radiogroup][aria-label="Funnel status"]').locator("button, [role=radio]").filter({ visible: true, hasText: /^\s*Draft\s*$/ }).first();
  if (!await chip.count()) throw new Error("no Draft at Funnel status; " + await words(page));
  const was = await chip.getAttribute("aria-pressed"); await chip.click(); let asked = "";
  for (let i = 0; i < 25 && r.sent.length === from; i++) {
    const yes = page.getByRole("button", { name: /^(Turn off|Set to Draft|Switch to Draft|Change to Draft|Continue|Yes.*)$/ }).filter({ visible: true }).first();
    if (await yes.count()) { asked = await yes.evaluate((e: any) => (e.closest("dialog, [role=dialog], [role=alertdialog], section, .card") ?? e.parentElement).innerText); await yes.click(); break; }
    await page.waitForTimeout(100);
  }
  const sent = await quiet(from);
  return { was, asked, sent: brief(sent), dialogs: r.w.asked.slice(-2), stored: plain(r.stored("East")), page: await words(page) };
}

for (const width of [390, 1280]) describe(`${width}px`, () => {
  it("T234 lost R1 the Turn off never arrives, then Deactivate again", async () => {
    r = await startRig(width); await liveUnknown();
    r.loseNext(); const one = await deactivate("West"); print("R1 Turn off, lost before the server", one); await photo(r.page, "r1-lost");
    const first = JSON.stringify(one);
    expect.soft(one.asked, `first Deactivate: the question comes. ${first}`).not.toBe("");
    expect.soft(one.sent.some(s => /-> -1$/.test(s)), `set-up: a write was lost. ${first}`).toBe(true);
    expect.soft(one.stored.on, `set-up: West is still live. ${first}`).toBe(true);
    expect.soft(one.red.length, `West may be live: some words say so. ${first}`).toBeGreaterThan(0);
    const two = await deactivate("West"); print("R1 Deactivate again", two); cameOff(two, `second Deactivate: ${JSON.stringify(two)}`);
  });
  it("T234 lost R1 the repeat of the stored Save is refused by the check, then Deactivate", async () => {
    r = await startRig(width); await liveUnknown();
    await r.refuse(true); const again = await save(r, "West", { once: true }); print("R1 the repeat, 409", { again: brief(again), page: await words(r.page) });
    expect.soft(again.map(s => s.status), `set-up: the repeat got 409. ${JSON.stringify(brief(again))}`).toContain(409); expect(r.stored("West").on, "set-up: West is still live").toBe(true);
    const off = await deactivate("West"); print("R1 Deactivate after 409", off); cameOff(off, JSON.stringify(off));
  });
  it("T234 lost R1 whatever Deactivate repeats of the Save is refused by the check", async () => {
    r = await startRig(width); await liveUnknown(); await r.refuse(true);
    let d = await deactivate("West"); print("R1 Deactivate, a repeat would get 409", d);
    expect.soft(d.asked || d.red.join(), `Deactivate is never without a word. ${JSON.stringify(d)}`).not.toBe("");
    if (r.stored("West").on) { expect.soft(d.red.length, `West is still live: some words say so. ${JSON.stringify(d)}`).toBeGreaterThan(0); d = await deactivate("West"); print("R1 and once more", d); }
    cameOff(d, JSON.stringify(d));
  });

  for (const site of ["East", "West"] as Site[]) for (const how of ["before the server", "stored"] as const) for (const typed of [false, true]) it(`T234 lost R2 ${site}, the switch-on cut off (${how})${typed ? ", Address and Analytics ID changed" : ""}, then switched off`, async () => {
    r = await startRig(width); if (site === "East") { await r.send("East", { on: false }); await r.reload(); }
    const from = r.stored(site), more: Change = typed ? { address: "typed", id: "G-NEW" } : {}, want = { on: false, address: typed ? "typed" : from.address, id: typed ? "G-NEW" : from.id };
    await set(r.page, site, { on: true, ...more }); if (how === "stored") await r.cutNext(); else r.loseNext();
    const one = await save(r, site, { once: true, cut: how === "stored" }), mid = r.stored(site), said = await words(r.page);
    print(`R2 ${site}, ${how}, typed ${typed}, switch on`, { one: brief(one), mid: plain(mid), said });
    if (how === "stored") expect(mid.on, `set-up: the switch-on was stored; ${said}`).toBe(true); else { expect(mid.raw, `set-up: nothing was stored; ${said}`).toBe(from.raw); expect(one.map(s => s.status), "set-up: the write was lost").toEqual([-1]); }
    const at = r.sent.length; await set(r.page, site, { on: false }); const fail = await save(r, site).then(() => "", e => String(e).slice(0, 400));
    const two = r.sent.slice(at), now = r.stored(site), bad = await red(), saw = JSON.stringify({ first: brief(one), then: brief(two), fail, now: plain(now), red: bad, questions: r.questions, page: await words(r.page) });
    print(`R2 ${site}, ${how}, typed ${typed}, switched off`, saw); if (site === "East" && typed) await photo(r.page, "r2-" + how);
    expect.soft(two.filter(ON).length, `nothing that switches ${site} On goes out any more. ${saw}`).toBe(0);
    expect.soft(two.length, `the switch-off goes out. ${saw}`).toBeGreaterThan(0);
    expect.soft(plain(now), `${site} is Off at the end${typed ? ", with what was typed" : ""}. ${saw}`).toEqual(want);
    expect.soft(bad, `no red words. ${saw}`).toEqual([]);
  });

  for (const x of [{ name: "Address", here: { address: "next" }, there: { address: "other" } }, { name: "Analytics ID", here: { id: "G-NEW" }, there: { id: "G-X" } }] as { name: string; here: Change; there: Change }[]) for (const changed of [true, false]) it(`T234 lost R3 ${x.name} typed, ${changed ? "changed there" : "nothing changed there"}, Draft, then SAVE`, async () => {
    r = await startRig(width); await set(r.page, "East", x.here); if (changed) await r.send("East", x.there);
    const d = await draft(); print(`R3 ${x.name}, ${changed}, Draft`, d); const left = await shown(r.page, "East"), mid = r.stored("East");
    const key = x.here.address ? "address" as const : "id" as const, base = { on: false, address: "join", id: "G-OLD" };
    expect.soft(left[key], `what was typed still stands after Draft. ${JSON.stringify({ left, d })}`).toBe(x.here[key]);
    expect(d.sent.length, `set-up: Draft went out. ${JSON.stringify(d)}`).toBeGreaterThan(0); expect.soft(plain(mid), `after Draft East is Off, with what there stored. ${JSON.stringify(d)}`).toEqual({ ...base, ...(changed ? x.there : {}) });
    const sent = await save(r, "East"), now = r.stored("East"), L = await see(r.page, `const L = ${LINES}; return [L.length, L.filter(e => T234.inside(e, "East")).length]`);
    const saw = JSON.stringify({ left, sent: brief(sent), now: plain(now), line: L, questions: r.questions, red: await red(), page: await words(r.page) }); print(`R3 ${x.name}, ${changed}, SAVE`, saw);
    expect.soft(plain(now), `stored at the end. ${saw}`).toEqual({ ...base, ...(changed ? x.there : x.here) });
    expect.soft(L, `LINE ${changed ? "once, in East's row" : "nowhere"}. ${saw}`).toEqual(changed ? [1, 1] : [0, 0]);
    if (changed) expect.soft(sent.map(s => s.status), saw).toEqual([412]); else expect.soft(sent.every(s => s.status >= 200 && s.status < 300), saw).toBe(true);
  });

  it("T234 lost R4 there stores Address other during Draft's request", async () => {
    r = await startRig(width); let want = null as Stored | null; const late = r.meanwhile("East", { address: "other" }, s => { want = s; });
    const d = await draft(), now = r.stored("East"); await photo(r.page, "r4-draft");
    const at = await see(r.page, `const L = ${LINES}, g = [...document.querySelectorAll('[aria-label="Funnel status"]')].find(T234.seen); return { lines: L.length, off: L[0] && g ? Math.round(Math.max(L[0].getBoundingClientRect().top - g.getBoundingClientRect().bottom, g.getBoundingClientRect().top - L[0].getBoundingClientRect().bottom)) : null, done: T234.says(/\\bSaved\\b|\\bdone\\b|\\bis now (a )?draft\\b/i).map(T234.own) }`) as { lines: number; off: number | null; done: string[] };
    const saw = JSON.stringify({ d, now: plain(now), at }); print("R4", saw);
    expect(late.done(), `set-up: there stored during Draft's request. ${saw}`).toBe(true);
    expect.soft(now.raw, `stored is exactly there's change. ${saw}`).toBe(want?.raw);
    expect.soft(at.lines, `LINE once, on Status. ${saw}`).toBe(1); expect.soft(at.off ?? 999, `LINE beside Funnel status (px between them). ${saw}`).toBeLessThan(60);
    expect.soft(at.done, `no word that it is done. ${saw}`).toEqual([]);
  });

  for (const what of ["switch", "link"] as const) it(`T234 lost R5 a double click on Publish anyway with the ${what} under the pointer afterwards`, async () => {
    r = await startRig(width); const { page } = r, tabs: string[] = []; page.context().on("page", p => { tabs.push(p.url()); });
    const target = what === "switch" ? `(() => { const e = T234.toggle("East"); return T234.seen(e) ? e : e.closest("label"); })()` : `[...T234.root().querySelectorAll('a[href^="https://east.example"]')].find(e => T234.seen(e) && T234.inside(e, "East"))`;
    const place = () => see(page, `const e = ${target}; if (!e) return null; const b = e.getClientRects()[0]; return { x: b.left + Math.min(b.width / 2, 40), y: b.top + b.height / 2 }`) as Promise<{ x: number; y: number } | null>;
    const under = (p: { x: number; y: number }) => see(page, `const e = document.elementFromPoint(${p.x}, ${p.y}), t = ${target}; return { hit: !!t && !!e && (t.contains(e) || e.contains(t) && e.matches("label")), is: e ? e.tagName + " " + (e.innerText || "").slice(0, 60) : "" }`) as Promise<{ hit: boolean; is: string }>;
    const anyway = page.getByRole("button", { name: "Publish anyway", exact: true }).filter({ visible: true }).first();
    const pressSave = async () => { await see(page, `T234.mark(T234.button("East", "Save"), "save")`); await page.locator("[data-t234-save]").click(); await anyway.waitFor({ timeout: 8000 }); };
    await set(page, "East", { address: "next" }); await pressSave();
    // Cancel once: so stands the row again when the question is gone. The button is then laid over that place.
    await page.getByRole("button", { name: "Cancel", exact: true }).filter({ visible: true }).first().click(); await anyway.waitFor({ state: "hidden" }); await page.waitForTimeout(400);
    const p = await place(); if (!p) throw new Error(`set-up: no ${what} in East's open row; ${await words(page)}`); await pressSave();
    await anyway.evaluate((e: any, at: any) => { for (const [k, v] of Object.entries({ position: "fixed", left: at.x - 45 + "px", top: at.y - 16 + "px", width: "90px", height: "32px", margin: "0", transform: "none", "z-index": "2147483647" })) e.style.setProperty(k, v, "important"); }, p);
    await page.waitForTimeout(100); const b = await anyway.boundingBox(); expect(Math.abs(b!.x + 45 - p.x) + Math.abs(b!.y + 16 - p.y), `set-up: Publish anyway lies over the ${what}'s place ${JSON.stringify({ b, p })}`).toBeLessThan(4);
    // A real double click: the second press as soon as the row stands under the pointer, at the latest 400 ms after the first.
    await page.mouse.move(p.x, p.y); await page.mouse.down(); await page.mouse.up(); const t0 = Date.now(); let u = await under(p);
    while (!u.hit && Date.now() - t0 < 400) { await page.waitForTimeout(15); u = await under(p); }
    const gap = Date.now() - t0; await page.mouse.down({ clickCount: 2 }); await page.mouse.up({ clickCount: 2 }); const t1 = Date.now();
    await until(page, "T234.says(/\\bSaved\\b/).length > 0", "'Saved' after Publish anyway"); await page.waitForTimeout(Math.max(0, 900 - (Date.now() - t1)));
    const now = await see(page, `return { open: !!T234.field("East", "Address"), on: T234.toggle("East") ? T234.is(T234.toggle("East")) : null, saved: T234.says(/\\bSaved\\b/).length }`), late = await under(p);
    const saw = JSON.stringify({ gap, second: u, later: late, now, tabs, url: page.url(), sent: brief(r.sent), stored: plain(r.stored("East")), page: await words(page) }); print(`R5 ${what}`, saw);
    expect.soft(late.hit, `set-up: the ${what} stands under the pointer afterwards. ${saw}`).toBe(true);
    expect.soft(r.sent.length, `one write. ${saw}`).toBe(1); expect.soft(now, `the switch stays, the row stays open, 'Saved' stands. ${saw}`).toEqual({ open: true, on: true, saved: 1 });
    expect.soft([tabs, page.url().split("#")[0]], `no new tab. ${saw}`).toEqual([[], r.w.edit]); expect.soft(plain(r.stored("East")), saw).toEqual({ on: true, address: "next", id: "G-OLD" });
    await page.waitForTimeout(Math.max(0, 1000 - (Date.now() - t1))); const again = await place(), n = tabs.length; if (!again) throw new Error("the row is gone; " + saw);
    await page.mouse.click(again.x, again.y); await page.waitForTimeout(1200);
    if (what === "switch") expect.soft(await see(page, `T234.toggle("East") ? T234.is(T234.toggle("East")) : null`), `a single press 1 s later turns the switch. ${await words(page)}`).toBe(false);
    else expect.soft(tabs.length > n || page.url().split("#")[0] !== r.w.edit, `a single press 1 s later opens the link; tabs ${tabs.length}, ${page.url()}`).toBe(true);
  });

  it("T234 lost R6 the words at Google name the way to the Analytics ID", async () => {
    r = await startRig(width); const { page } = r;
    const google = async (p: Page) => {
      if (!await p.getByRole("button", { name: "+ Connection", exact: true }).filter({ visible: true }).count()) await press(p, "Funnel connections");
      await p.getByRole("button", { name: "+ Connection", exact: true }).filter({ visible: true }).first().click(); await p.getByRole("button", { name: "Google Ads", exact: true }).filter({ visible: true }).first().click(); await settle(p);
      return (await see(p, `return [...document.querySelectorAll("body *")].filter(e => T234.seen(e) && T234.own(e) && !e.closest("script, style, option")).map(e => [...e.childNodes].filter(n => n.nodeType === 3).map(n => n.data).join(" ").replace(/\\s+/g, " ").trim())`) as string[]).filter(t => /Per site|per-site|Publish ›|Launch ›|Measurement ID \(|Edit it in/.test(t));
    };
    await pick(page, "Data"); const now = await google(page); await photo(page, "r6-google"); print("R6 today", now);
    expect.soft(now.filter(t => /Launch › Activation › Sites/.test(t)).length, `the way of now is named: ${JSON.stringify(now)}`).toBeGreaterThan(0);
    expect.soft(now.filter(t => /Per site|Publish ›|\bin Publish\b/.test(t)), "the old way is named nowhere").toEqual([]);
    await page.goto("about:blank"); await page.goto(r.w.edit + "?inspector=1"); await settle(page); await press(page, "Connectors"); await settle(page);
    const old = await google(page); print("R6 older editor", old);
    expect.soft(old, "the older editor, letter for letter").toEqual(expect.arrayContaining(["Measurement ID (from Publish › Per site, read-only)", "Edit it in Publish ›"])); expect.soft(old.filter(t => /Launch ›/.test(t)), "the older editor doesn't name the new way").toEqual([]);
  });
});
