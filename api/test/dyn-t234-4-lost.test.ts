// T234, repair 1 (R1 to R6): answers lost or refused, Draft beside a second window, a double click. Written from the page of the order alone,
// without the product's code. "Cut off" = stored, the answer never arrives; "before the server" = nothing was stored.
import { exactWait } from "./helpers/page-ready";
import { afterEach, describe, expect, it } from "vitest";
import type { Page } from "playwright";
import { onTop, pick, press, settle } from "./helpers/dyn-t117-editor";
import { LINE, ON, UNSURE, heads, open, photo, save, see, set, shown, startRig, tab, until, words, type Change, type Rig, type Sent, type Site, type Stored } from "./helpers/dyn-t234-rig";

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
  const { page } = r, from = r.sent.length; await open(page, site); await page.evaluate("window.__t234old = 1"); // gone once the page has loaded itself anew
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
/** What goes between the page and the store about the sites from now on, in order: "read" once a reading is answered, "write" as it goes out. */
function follow() {
  const L: string[] = [], about = (q: { url(): string }) => /\/activation(\/|$)/.test(new URL(q.url()).pathname);
  r.page.on("response", a => { if (a.request().method() === "GET" && about(a.request()) && a.ok()) L.push("read"); });
  r.page.on("request", q => { if (q.method() !== "GET" && about(q)) L.push("write"); });
  return L;
}
/** The press after a lost answer (order T327: read first, then send, nothing twice): exactly one write, and a reading was answered before it. */
const readThenSent = (went: string[], saw: string) => expect.soft([went.filter(x => x === "write").length, went.indexOf("read") >= 0 && went.indexOf("read") < went.indexOf("write")], `it reads first, then sends once. ${JSON.stringify(went)} ${saw}`).toEqual([1, true]);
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

/** 'Save not confirmed. Try again.': how often in the page, how often in the site's open row, px above or below its Save (0: beside). */
async function unsure(site: Site = "West") {
  await open(r.page, site);
  return await see(r.page, `const L = T234.says(/^${UNSURE.replace(/\./g, "\\.")}$/), W = L.filter(e => T234.inside(e, "${site}")), b = T234.button("${site}", "Save")?.getBoundingClientRect(), a = W[0] && T234.box(W[0]); return { all: L.length, west: W.length, off: a && b ? Math.round(Math.max(0, a.top - b.bottom, b.top - a.bottom)) : 999 }`) as { all: number; west: number; off: number };
}
const texts = () => see(r.page, `return [...new Set(T234.says(/./).map(T234.own))]`) as Promise<string[]>;
const no500 = () => new Response(JSON.stringify({ ok: false, error: "Refused with 500." }), { status: 500, headers: { "content-type": "application/json" } });
/** The first Save of a site that is Off, refused at once (S5): which words are new. */
async function sureRefusal(site: Site, status: number) {
  await set(r.page, site, { on: true, address: "west1" }); const before = r.stored(site).raw, was = await texts(); await r.refuse(true, status);
  const sent = await save(r, site, { once: true }), fresh = (await texts()).filter(t => !was.includes(t)), page = await words(r.page);
  return { statuses: sent.map(s => s.status), fresh, same: r.stored(site).raw === before, page, line: await unsure() };
}
/** S1: the stored first Save whose answer was lost, one more thing typed, Save again: the page reads (West is live at west1), sends what is new, and THAT is refused.
 *  Until T327 the page sent the stored Save once more and that repeat was refused; now it sends nothing twice (the A9 rows below). */
async function newerRefused(status = 409, more: Change = { address: "west2" }) {
  await liveUnknown(); const before = await unsure(); expect.soft([before.all, before.west], `'${UNSURE}' once, in West's row, until the next press`).toEqual([1, 1]); expect.soft(before.off, "beside West's buttons (px)").toBeLessThan(40);
  await set(r.page, "West", more); await r.refuse(true, status); const went = follow(), sent = await save(r, "West", { once: true }), page = await words(r.page), saw = JSON.stringify({ sent: brief(sent), page });
  readThenSent(went, saw); expect(sent.map(s => s.status), `set-up: the newer change got ${status}. ${saw}`).toEqual([status]);
  expect.soft(sent[0]!.body, `what is sent is the newer change, not the stored Save. ${saw}`).toContain(more.address ?? more.id);
  expect(plain(r.stored("West")), "set-up: West is live, as the lost Save left it").toEqual({ on: true, address: "west1", id: "" });
  return sent;
}
async function lostThenRefused(status = 409) {
  await newerRefused(status); const now = await texts(), page = await words(r.page);
  return { now, page, line: await unsure() };
}
/** Leaves the page; the browser's question is noted, then answered with "stay". Without a question the page is gone. */
type Way = "reload" | "Back";
async function leave(way: Way) {
  const { page, w } = r; w.asked.length = 0; w.stay = true; await page.evaluate("window.__t234here = 1"); let over = false;
  void (way === "reload" ? page.reload({ timeout: 8000 }) : onTop(page, "Back")).then(() => {}, () => {}).finally(() => { over = true; });
  const here = () => page.evaluate("window.__t234here === 1").catch(() => false) as Promise<boolean>;
  for (let i = 0; i < 80 && !w.asked.length && (!over || await here()); i++) await page.waitForTimeout(100);
  if (w.asked.length) await page.waitForTimeout(500); const saw = { way, asked: [...w.asked], here: await here() }; w.stay = false; print("leaving", saw); return saw;
}
const asks = (x: { asked: string[]; here: boolean }, saw: string) => expect.soft([x.asked.length > 0, x.here], `the page asks before it lets go: ${saw}. ${JSON.stringify(x)}`).toEqual([true, true]);
const lets = (x: { asked: string[]; here: boolean }, saw: string) => expect.soft([x.asked, x.here], `leaving asks nothing: ${saw}`).toEqual([[], false]);
/** After the answered Turn off the store keeps West Off at west1. The page stands anew (it loads itself; if it stayed, it is reloaded once) and shows
 *  just that: nothing touched, leaving asks nothing. The counter-proof on the same screen: another Address typed, leaving asks. */
async function standsAnew(way: Way, saw: string) {
  const { page } = r, old = () => page.evaluate("window.__t234old === 1").catch(() => true) as Promise<boolean>;
  for (let i = 0; i < 50 && await old(); i++) await page.waitForTimeout(100);
  const itself = !await old(); if (itself) await until(page, `!!T234.head("West")`, "the sites stand there after the page loaded itself anew"); else await r.reload();
  await settle(page); const head = (await heads(page)).West?.state, now = await shown(page, "West"), line = (await unsure()).all; print("anew", { itself, head, now, line });
  expect(plain(r.stored("West")), `set-up: stored after Turn off. ${saw}`).toEqual({ on: false, address: "west1", id: "" });
  expect.soft(head, `West's head says Off on the page anew. ${saw}`).toBe("Off"); expect.soft(now, `West shows what is stored. ${saw}`).toEqual({ on: false, address: "west1", id: "" });
  expect.soft(line, `'${UNSURE}' is gone. ${saw}`).toBe(0); lets(await leave(way), "after Turn off, nothing touched; " + saw);
  await r.reload(); await set(page, "West", { address: "west2" }); asks(await leave(way), "counter-proof: another Address typed after Turn off");
}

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
    r = await startRig(width); const again = await newerRefused(409, { id: "G-NEW" }); print("R1 the newer change, 409", { again: brief(again), page: await words(r.page) });
    const off = await deactivate("West"); print("R1 Deactivate after 409", off); cameOff(off, JSON.stringify(off));
  });
  it("T234 lost R1 whatever Deactivate repeats of the Save is refused by the check", async () => {
    r = await startRig(width); await liveUnknown(); await r.refuse(true);
    let d = await deactivate("West"); print("R1 Deactivate, a repeat would get 409", d);
    expect.soft(d.asked || d.red.join(), `Deactivate is never without a word. ${JSON.stringify(d)}`).not.toBe("");
    if (r.stored("West").on) { expect.soft(d.red.length, `West is still live: some words say so. ${JSON.stringify(d)}`).toBeGreaterThan(0); d = await deactivate("West"); print("R1 and once more", d); }
    cameOff(d, JSON.stringify(d));
  });

  for (const status of [409, 401, 403, 429]) it(`T234 lost S1 the repeat of a lost first Save is refused with ${status}`, async () => {
    r = await startRig(width); const alone = await sureRefusal("West", status); print(`S1 ${status}, the refusal alone`, alone); await r.close();
    expect(alone.statuses, "set-up: refused at once").toEqual([status]); expect.soft(alone.fresh.length, "set-up: that refusal has words").toBeGreaterThan(0); expect.soft(alone.line.all, `S5: a sure refusal stands alone. ${alone.page}`).toBe(0);
    r = await startRig(width); const x = await lostThenRefused(status), saw = JSON.stringify({ page: x.page, line: x.line, then: await words(r.page) }); print(`S1 ${status}`, saw); await photo(r.page, "s1-" + status);
    expect.soft(x.line.all, `the reading found the lost Save stored, so '${UNSURE}' is gone and the sure refusal stands alone. ${saw}`).toBe(0);
    expect.soft([(await heads(r.page)).West?.state, await shown(r.page, "West")], `the page knows now that West is live, and what was typed stays. ${saw}`).toEqual(["On", { on: true, address: "west2", id: "" }]);
    expect.soft(alone.fresh.filter(t => !x.now.includes(t)), `the refusal's own words stand as without a loss. ${saw}`).toEqual([]);
  });
  for (const { site, typed, want } of [{ site: "West", typed: { on: true, address: "west1" }, want: { on: true, address: "west1", id: "" } }, { site: "East", typed: { address: "next" }, want: { on: true, address: "next", id: "G-OLD" } }] as { site: Site; typed: Change; want: Required<Change> }[]) it(`T234 lost A9 ${site}, the answer to its Save is lost, then the same press again`, async () => {
    r = await startRig(width); const { page } = r; await set(page, site, typed); await r.cutNext(); await save(r, site, { cut: true, once: true }); const mid = r.stored(site), before = await unsure(site);
    expect(plain(mid), "set-up: stored, the answer is lost").toEqual(want); expect.soft([before.all, before.west], `'${UNSURE}' once, in ${site}'s row`).toEqual([1, 1]);
    const went = follow(), from = r.sent.length; if (!await see(page, `T234.mark(T234.button("${site}", "Save"), "save")`)) throw new Error(`no Save in ${site}'s row; ${await words(page)}`);
    await page.locator("[data-t234-save]").click(); for (let i = 0; i < 80 && !went.length; i++) await page.waitForTimeout(100);
    await page.waitForTimeout(1500); const sent = await quiet(from), asked = await page.getByRole("button", { name: /^(Publish anyway|Turn off)$/ }).filter({ visible: true }).count(), line = (await unsure(site)).all;
    const saved = await see(page, `T234.says(/\\bSaved\\b/).filter(e => T234.inside(e, "${site}")).length`) as number, saw = JSON.stringify({ went, sent: brief(sent), asked, line, saved, stored: plain(r.stored(site)), page: await words(page) }); print(`A9 ${site}`, saw);
    expect.soft([went.includes("read"), went.includes("write"), sent.length, asked], `a reading, no write, no question. ${saw}`).toEqual([true, false, 0, 0]); expect.soft(r.stored(site).raw, `stored as the lost Save left it. ${saw}`).toBe(mid.raw);
    expect.soft([(await heads(page))[site]?.state, await shown(page, site), line, saved, await red()], `shown as stored: On, the boxes, no '${UNSURE}', 'Saved', no red words. ${saw}`).toEqual(["On", want, 0, 1, []]);
    lets(await leave("reload"), "the lost Save is known as stored; " + saw);
  });
  for (const way of ["reload", "Back"] as Way[]) {
    it(`T234 lost S2 set-up: an ordinary change asks before ${way}, taken back it doesn't`, async () => {
      r = await startRig(width); await set(r.page, "East", { address: "next" }); const one = await leave(way); asks(one, "ordinary change"); if (!one.here) return;
      await set(r.page, "East", { address: "join" }); lets(await leave(way), "taken back");
    });
    it(`T234 lost S2 lost, refused, everything put back, then ${way}`, async () => {
      r = await startRig(width); await lostThenRefused(); const n = r.sent.length; await set(r.page, "West", { on: false, address: "" });
      expect(await shown(r.page, "West"), "set-up: the boxes stand as at the start").toEqual({ on: false, address: "", id: "" }); asks(await leave(way), "all put back, West is live"); expect.soft(r.sent.length, "nothing was saved").toBe(n);
    });
    it(`T234 lost S3 lost, refused, Deactivate, then ${way}`, async () => {
      r = await startRig(width); await lostThenRefused(); const d = await deactivate("West"); print("S3", d); cameOff(d, JSON.stringify(d)); await standsAnew(way, JSON.stringify(d));
    });
  }
  for (const emptied of [false, true]) it(`T234 lost S4 lost, refused, switched back to Off${emptied ? ", Address emptied" : ""}, SAVE`, async () => {
    r = await startRig(width); await lostThenRefused(); const at = r.sent.length; await set(r.page, "West", { on: false, ...(emptied ? { address: "" } : {}) });
    const fail = await save(r, "West").then(() => "", e => String(e).slice(0, 400)), L = r.sent.slice(at), line = await unsure(), saw = JSON.stringify({ sent: brief(L), fail, line, stored: plain(r.stored("West")), page: await words(r.page) }); print("S4", saw);
    expect.soft([L.filter(ON).length, L.length > 0], `a switch-off goes out, no second On. ${saw}`).toEqual([0, true]); expect.soft([r.stored("West").on, line.all], `stored Off, the line goes. ${saw}`).toEqual([false, 0]);
  });
  for (const site of ["West", "East"] as Site[]) it(`T234 lost S5 the first Save of ${site}, Off, is refused with a sure 409`, async () => {
    r = await startRig(width); if (site === "East") { await r.send("East", { on: false }); await r.reload(); }
    const x = await sureRefusal(site, 409); print("S5", x); expect.soft([x.statuses, x.same, x.line.all], `the refusal alone. ${x.page}`).toEqual([[409], true, 0]); expect.soft(x.fresh, x.page).toContain("Not published. Fix the errors below.");
  });
  for (const how of ["500", "lost"] as const) it(`T234 lost S6 lost, refused, then the Turn off gets ${how}`, async () => {
    r = await startRig(width); await lostThenRefused(); const { rule } = r.w.kit, was = await red(); rule.refuse = q => { if (q.method !== "DELETE") return null; rule.refuse = null; return how === "lost" ? "lost" : no500(); };
    const one = await deactivate("West"), line = await unsure();
    // The page's older way: what a Turn off can't do stands in the message line of the whole editor, right under its head and above the panel, not in West's row. Exactly there.
    const place = await see(r.page, `const was = ${JSON.stringify(was)}, R = T234.red().filter(t => !was.includes(t) && !/^(Off|Archived)$/.test(t)), h = document.querySelector(".lg-editor-head").getBoundingClientRect(), p = T234.root().getBoundingClientRect(), b = T234.button("West", "Save")?.getBoundingClientRect();
      return T234.says(/./).filter(e => !e.closest("button") && R.includes(T234.own(e))).map(e => { const a = e.getBoundingClientRect(); return { text: T234.own(e), id: e.id, inWest: T234.inside(e, "West"), underHead: Math.round(a.top - h.bottom), abovePanel: a.bottom <= p.top + 1, fromSave: b ? Math.round(Math.max(0, a.top - b.bottom, b.top - a.bottom)) : null, inView: a.top >= 0 && a.bottom <= innerHeight }; })`) as { text: string; id: string; inWest: boolean; underHead: number; abovePanel: boolean; fromSave: number | null; inView: boolean }[];
    const saw = JSON.stringify({ one, line, place }); print(`S6 ${how}, the place`, place); print(`S6 ${how}`, saw); await photo(r.page, "s6-" + how);
    expect([one.sent.length, one.sent[0]?.split(" -> ")[1], one.stored.on], `set-up: one Turn off, ${how}, West still live. ${saw}`).toEqual([1, how === "lost" ? "-1" : "500", true]);
    expect.soft(one.head?.state, `West's head still says On. ${saw}`).toBe("On"); expect.soft(one.red.filter(t => !was.includes(t)).length, `the failed Turn off has red words of its own, beside the refusal's ${JSON.stringify(was)}. ${saw}`).toBeGreaterThan(0);
    expect.soft(place.map(x => [/\bWest\b/.test(x.text), x.id, x.inWest, x.underHead >= -1 && x.underHead < 40, x.abovePanel]), `once, naming West, in the editor's message line right under the head. ${saw}`).toEqual([[true, "lg-quote-error", false, true, true]]);
    expect.soft(line.all, `the settled Save's '${UNSURE}' doesn't come back. ${saw}`).toBe(0);
    const x = await leave("reload"); asks(x, saw); if (!x.here) return;
    const two = await deactivate("West"); print(`S6 ${how}, second`, two); cameOff(two, JSON.stringify(two)); await standsAnew("reload", JSON.stringify(two));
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
    // First Draft refused with 500, on a screen of its own: LINE has to stand at the place of that refusal.
    const reds = () => see(r.page, `const R = T234.red(); return T234.says(/./).filter(e => !e.closest("button") && R.includes(T234.own(e))).map(e => { const b = T234.box(e); return { text: T234.own(e), at: [Math.round(b.top), Math.round(b.left)], whole: b.top >= 0 && b.left >= 0 && b.right <= innerWidth && b.bottom <= innerHeight }; })`) as Promise<{ text: string; at: number[]; whole: boolean }[]>;
    r = await startRig(width); r.w.kit.rule.refuse = q => q.method === "PUT" && /\/activation\//.test(q.path) ? no500() : null;
    const no = await draft(), was = await reds(); print("R4 Draft refused with 500", { no, was }); await photo(r.page, "r4-500"); await r.close(); expect([no.sent.length, was.length], "set-up: Draft was refused, in one place").toEqual([1, 1]);
    r = await startRig(width); let want = null as Stored | null; const late = r.meanwhile("East", { address: "other" }, s => { want = s; });
    const d = await draft(), now = r.stored("East"), is = await reds(); await photo(r.page, "r4-draft");
    const at = await see(r.page, `const L = ${LINES}, g = [...document.querySelectorAll('[aria-label="Funnel status"]')].find(T234.seen); return { lines: L.length, off: L[0] && g ? Math.round(Math.max(L[0].getBoundingClientRect().top - g.getBoundingClientRect().bottom, g.getBoundingClientRect().top - L[0].getBoundingClientRect().bottom)) : null, done: T234.says(/\\bSaved\\b|\\bdone\\b|\\bis now (a )?draft\\b/i).map(T234.own) }`) as { lines: number; off: number | null; done: string[] };
    const saw = JSON.stringify({ d, now: plain(now), at }); print("R4", saw);
    expect(late.done(), `set-up: there stored during Draft's request. ${saw}`).toBe(true);
    expect.soft(now.raw, `stored is exactly there's change. ${saw}`).toBe(want?.raw);
    expect.soft(at.lines, `LINE once, on Status. ${saw}`).toBe(1); expect.soft(is, `LINE at the place of the other refusal, seen whole. ${JSON.stringify(was)} ${saw}`).toEqual([{ text: LINE, at: was[0]!.at, whole: true }]);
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
    while (!u.hit && Date.now() - t0 < 400) { await exactWait(page, 15); u = await under(p); }
    const gap = Date.now() - t0; await page.mouse.down({ clickCount: 2 }); await page.mouse.up({ clickCount: 2 }); const t1 = Date.now();
    await until(page, "T234.says(/\\bSaved\\b/).length > 0", "'Saved' after Publish anyway"); await exactWait(page, Math.max(0, 900 - (Date.now() - t1)));
    const now = await see(page, `return { open: !!T234.field("East", "Address"), on: T234.toggle("East") ? T234.is(T234.toggle("East")) : null, saved: T234.says(/\\bSaved\\b/).length }`), late = await under(p);
    const saw = JSON.stringify({ gap, second: u, later: late, now, tabs, url: page.url(), sent: brief(r.sent), stored: plain(r.stored("East")), page: await words(page) }); print(`R5 ${what}`, saw);
    expect.soft(late.hit, `set-up: the ${what} stands under the pointer afterwards. ${saw}`).toBe(true);
    expect.soft(r.sent.length, `one write. ${saw}`).toBe(1); expect.soft(now, `the switch stays, the row stays open, 'Saved' stands. ${saw}`).toEqual({ open: true, on: true, saved: 1 });
    expect.soft([tabs, page.url().split("#")[0]], `no new tab. ${saw}`).toEqual([[], r.w.edit]); expect.soft(plain(r.stored("East")), saw).toEqual({ on: true, address: "next", id: "G-OLD" });
    await exactWait(page, Math.max(0, 1000 - (Date.now() - t1))); const again = await place(), n = tabs.length; if (!again) throw new Error("the row is gone; " + saw);
    await page.mouse.click(again.x, again.y); await page.waitForTimeout(1200);
    if (what === "switch") expect.soft(await see(page, `T234.toggle("East") ? T234.is(T234.toggle("East")) : null`), `a single press 1 s later turns the switch. ${await words(page)}`).toBe(false);
    else expect.soft(tabs.length > n || page.url().split("#")[0] !== r.w.edit, `a single press 1 s later opens the link; tabs ${tabs.length}, ${page.url()}`).toBe(true);
  });

  it("T234 lost R6 the words at Google name the way to the Analytics ID", async () => {
    r = await startRig(width); const { page } = r;
    // Letter for letter, with the › that T234.own (so texts()) takes out as an arrow; also short words split over a link and its line.
    const letters = () => see(page, `const L = [...document.querySelectorAll("body *")].filter(e => T234.seen(e) && !e.closest("script, style, option")), one = t => t.replace(/\\s+/g, " ").trim();
      return [...new Set(L.flatMap(e => [one([...e.childNodes].filter(n => n.nodeType === 3).map(n => n.data).join("")), one(e.innerText ?? "")]))].filter(t => t && t.length <= 120)`) as Promise<string[]>;
    const google = async (p: Page, plus: string, kind: string) => { // the Analytics IDs of the sites stand with Google Analytics
      for (const name of [plus, kind]) { const at = p.getByRole("button", { name, exact: true }).or(p.getByRole("button").filter({ has: p.getByText(name, { exact: true }) })).filter({ visible: true }).first(); if (!await at.count()) throw new Error(`no ${name}; ` + JSON.stringify(await texts()).slice(0, 900)); await at.click(); await settle(p); }
      return (await letters()).filter(t => /Per site|Publish ›|in Publish\b|Launch ›|Measurement|Edit it in/.test(t));
    };
    await pick(page, "Data"); const now = await google(page, "+ Connection", "Google Analytics"); await photo(page, "r6-google"); print("R6 today", now);
    const way = "Launch › Activation › Sites", links = page.getByRole("link", { name: way, exact: true }).or(page.getByRole("button", { name: way, exact: true })).filter({ visible: true });
    print("R6 link", await links.evaluateAll((L: any[]) => L.map(e => [e.tagName, e.innerText]))); expect.soft(await links.count(), `a link to press names the way of now: ${JSON.stringify(now)}`).toBeGreaterThan(0);
    expect.soft(now.filter(t => /Per site|Publish ›|\bin Publish\b/.test(t)), "the old way is named nowhere").toEqual([]);
    await page.goto("about:blank"); await page.goto(r.w.edit + "?inspector=1"); await settle(page); await press(page, "Connectors"); await settle(page);
    const old = await google(page, "+ Connector", "Google Analytics (server)"); print("R6 older editor", old);
    expect.soft(old, "the older editor, letter for letter").toEqual(expect.arrayContaining(["Measurement ID (from Publish › Per site, read-only)", "Edit it in Publish ›"])); expect.soft(old.filter(t => /Launch ›/.test(t)), "the older editor doesn't name the new way").toEqual([]);
  });
});
