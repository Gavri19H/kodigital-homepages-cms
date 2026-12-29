// @ts-nocheck -- parts of it run inside the page, and this build has no DOM types
// T229.4 (S0:SITE-OFF-SILENT): the five questions of the funnel editor, F1 to F5: Cancel, Escape, the action twice fast. The store is read, never the page's word.
import { mkdirSync } from "node:fs";
import { afterEach, describe, expect, it } from "vitest";
import { enter, item, js, press, startWorld, there, until, type World } from "./helpers/dyn-t133-page";
import { answer, browserWindows, focusBack, noteWindows, openQuestion, question } from "./helpers/dyn-t229-question";
import { gone, line, settle } from "./helpers/dyn-t229-pieces";
import { design } from "./helpers/dyn-t229-design";
import { EYES, open as openSite, see, set as setSite } from "./helpers/dyn-t234-rig";
import { addSite } from "./helpers/x06-a2-sqlite";
for (const [n, x] of Object.entries({ enter, item, js, press, startWorld, there, until, answer, browserWindows, focusBack, noteWindows, openQuestion, question, gone, line, settle, openSite, see, setSite, addSite, design })) if (typeof x !== "function") throw new Error(`dyn-t229-4-funnel: ${n} is ${typeof x}`);
if (typeof EYES !== "string") throw new Error("dyn-t229-4-funnel: EYES is " + typeof EYES);

const N = JSON.stringify, T = { timeout: 120_000 }, SITE = "Harbour site";
let w: World, wrong: string[], B: string;
afterEach(async () => { await w?.close(); });

const all = (sql: string, ...a: unknown[]) => w.kit.database.prepare(sql).all(...a) as any[];
/** Every row this order could touch, by table and id: the seven tables of the world, the sites of the funnel, the tests. */
const TABLES = ["leadgen_quotes", "leadgen_funnels", "leadgen_funnel_variants", "leadgen_funnel_pages", "leadgen_funnel_variant_sections", "leadgen_quote_routing_rules", "leadgen_auctions", "leadgen_site_quotes", "leadgen_funnel_ab_tests"];
const snap = () => Object.fromEntries(TABLES.flatMap(t => all(`SELECT * FROM ${t} ORDER BY id`).map(r => [`${t.replace("leadgen_", "")} ${r.id}`, { ...r }])));
/** What changed between two pictures of the store: "table id field: before → after", "table id is gone", "table id is new". */
const diff = (a: any, b: any) => [...new Set([...Object.keys(a), ...Object.keys(b)])].flatMap(k => !b[k] ? [k + " is gone"] : !a[k] ? [k + " is new"] : Object.keys(b[k]).filter(f => N(a[k][f]) !== N(b[k][f])).map(f => `${k} ${f}: ${N(a[k][f])} → ${N(b[k][f])}`));
/** The two fields every save moves say nothing. */
const real = (d: string[]) => d.filter(x => !/ (updated_at|content_version): /.test(x));
const site = () => all("SELECT * FROM leadgen_site_quotes WHERE site_id = 'harbour'")[0];
const say = (what: string, ok: unknown, saw: unknown) => { if (!ok) wrong.push(`${what}; saw ${N(saw)}`); };
/** A step of the page under test: what fails in it is a finding, never the end of the case. */
const step = async (what: string, go: () => Promise<unknown>) => { try { const s = await go(); if (typeof s === "string" && s) wrong.push(what + ": " + s); } catch (e) { wrong.push(what + ": " + (e as Error).message.slice(0, 600)); } };
const photo = async (name: string) => { const dir = process.env.HAND_PICTURES; if (dir) { mkdirSync(dir, { recursive: true }); await w.page.screenshot({ path: `${dir}/t229-4-${name}-${w.page.viewportSize()!.width}.png` }); } };

/** The screens of the design, taken in the Cancel trial that has the question open anyway. */
const SCREEN: Record<string, string> = { F1: "launch-ask-version", F2: "launch-ask-status", F5: "launch-ask-site" };
/** Launch, Activation, one of its tabs. */
async function activation(tab: string) { await press(w.page, /^Launch$/); await press(w.page, /^Activation$/); await press(w.page, new RegExp(`^${tab}$`)); await settle(w.page); await w.page.waitForTimeout(300); }
const DELETES = "T133.press(/^Delete variant$/)", BAR = (word: string) => `T133.press(/^${word}$/).filter(e => T133.box(e).top > T133.box(T133.press(/^Status$/)[0]).bottom)[0]`;
const navy = (word: string) => js<string>(w.page, `(() => { const e = ${BAR(word)}; return e ? getComputedStyle(e).backgroundColor : "no " + ${N(word)}; })()`);
const pickedIs = async (word: string) => { await activation("Status"); const now = await until(w.page, () => navy(word), c => c === "rgb(27, 58, 92)", 4000); return now === "rgb(27, 58, 92)" ? "" : `${word} isn't the picked one: ${now}`; };
const live = () => all("SELECT * FROM leadgen_funnel_variants WHERE funnel_id = ? AND status = 'active' ORDER BY id", w.funnel("West").id);
const versions = async () => { await item(w, "A/B", "West"); await settle(w.page); await w.page.waitForTimeout(500); if (await js<boolean>(w.page, `!${DELETES}.length && !!T133.press(/^Split$/).length`)) { await press(w.page, /^Split$/); await w.page.waitForTimeout(400); } };
const tap = async (find: string, what: string) => { if (!await until(w.page, () => js<boolean>(w.page, `T133.hit(${find})`), Boolean, 4000)) throw new Error(`no ${what}; there stands: ${await there(w.page)}`); await w.page.locator("[data-t133-hit]").click({ timeout: 4000 }); };
const siteButton = (word: string) => `T234.button("East", ${N(word)})`;
const toSite = async () => { await activation("Sites"); await openSite(w.page, "East"); };
const switchIs = async (on: boolean) => { await openSite(w.page, "East"); const now = await see(w.page, `T234.is(T234.toggle("East"))`); return now === on ? "" : `the switch of ${SITE} is ${now ? "on" : "off"}`; };
/** Gone today, read from the store of the version before this order (run 52157155026, "F1 today"): the row of B is deleted, not archived, with its page and its section in it; nothing else changes. */
const goneToday = (changed: string[]) => !all("SELECT id FROM leadgen_funnel_variants WHERE public_id = ?", B).length && live().length === 1 && N(changed.map(x => x.replace(/ \d+/, "")).sort()) === N(["funnel_pages is gone", "funnel_variant_sections is gone", "funnel_variants is gone"]);

interface Place { row: string; ask: any; before?(): void; go(): Promise<unknown>; press(): Promise<unknown>; asker: string; asSet?(): Promise<string>; write: RegExp; stored(changed: string[]): boolean; shown(): Promise<string> }
const sites = () => { addSite(w.kit.database as never, "harbour", SITE, "finance"); w.kit.database.prepare("INSERT INTO leadgen_site_quotes (site_id, quote_id, enabled, slug) VALUES ('harbour', ?, 1, 'cover')").run(w.quoteRow().id); };
const OFF = { title: `Turn off on ${SITE}?`, line: "Visitors there no longer get it.", action: "Turn off" };
const isOff = (changed: string[]) => !site()?.enabled && changed.length > 0 && changed.every(x => /^site_quotes /.test(x));
const statusOnly = (to: string) => (changed: string[]) => w.quoteRow().status === to && changed.length === 1;
const PLACES: Place[] = [
  { row: "F1", ask: { title: "Delete version B?", line: "Its pages and rules go for good.", action: "Delete" }, go: versions, asker: DELETES + ".at(-1)",
    press: async () => { const n = await js<number>(w.page, DELETES + ".length"); if (n !== 2) throw new Error(`${n} Delete variant, not one a version; there stands: ${await there(w.page)}`); await tap(DELETES + ".at(-1)", "Delete variant"); },
    write: /^DELETE /, stored: goneToday, shown: async () => { await versions(); const n = await js<number>(w.page, DELETES + ".length"); return n < 2 ? "" : `${n} versions still offer Delete variant`; } },
  { row: "F2", ask: { title: "Archive this funnel?", line: "Draft brings it back.", action: "Archive" }, go: () => activation("Status"), asker: BAR("Archived"), press: () => tap(BAR("Archived"), "Archived in the bar"), asSet: () => pickedIs("Draft"), write: /quotes/, stored: statusOnly("archived"), shown: () => pickedIs("Archived") },
  { row: "F3", ask: { title: "Reactivate this funnel?", line: "It comes back as a draft.", action: "Reactivate" }, before: () => { w.kit.database.prepare("UPDATE leadgen_quotes SET status = 'archived' WHERE id = ?").run(w.quoteRow().id); }, go: () => activation("Status"), asker: BAR("Draft"), press: () => tap(BAR("Draft"), "Draft in the bar"), asSet: () => pickedIs("Archived"), write: /quotes/, stored: statusOnly("draft"), shown: () => pickedIs("Draft") },
  { row: "F4", ask: OFF, before: sites, go: async () => { await toSite(); await setSite(w.page, "East", { on: false }); }, asker: siteButton("Save"), press: () => tap(siteButton("Save"), "Save of the site"), asSet: () => switchIs(false), write: /^PUT /, stored: isOff, shown: async () => { await toSite(); return switchIs(false); } },
  { row: "F5", ask: OFF, before: sites, go: toSite, asker: siteButton("Deactivate"), press: () => tap(siteButton("Deactivate"), "Deactivate"), asSet: () => switchIs(true), write: /^DELETE /, stored: isOff, shown: async () => { await toSite(); return switchIs(false); } },
];

async function begin(p: Place, width: number) {
  wrong = []; w = await startWorld(width, { versions: true }); noteWindows(w.page);
  await w.page.addInitScript({ content: `${EYES}\nwindow.T234names = { East: ${N(SITE)}, West: "No such site" };` });
  w.kit.database.prepare("UPDATE leadgen_funnel_ab_tests SET status = 'stopped'").run(); p.before?.();
  const two = live(); if (two.length !== 2) throw new Error("set-up: West has " + two.length + " versions"); B = two[1].public_id;
  await enter(w); await p.go();
}
/** Its button is pressed: the question stands with the words of its row, and nothing was written before its answer. */
async function asks(p: Place, name: string, was: any) {
  await p.press();
  for (const end = Date.now() + 5000; Date.now() < end && !browserWindows(w.page).length && !String(await openQuestion(w.page) ?? "");) await w.page.waitForTimeout(100);
  await settle(w.page); await photo(name); await step("the question", () => question(w.page, p.ask));
  say("no write before the answer", w.writes.length === 0 && !diff(was, snap()).length, { writes: w.writes, changed: diff(was, snap()) });
}
function end(row: string, was: any) { const text = `${row}: ${N({ wrong, changed: diff(was, snap()), writes: w.writes, browser: browserWindows(w.page) })}`; process.stdout.write(text + "\n"); expect(wrong, text).toEqual([]); }

for (const width of [390, 1280]) describe(`${width}px`, () => {
  it(`F1 today ${width}: what Delete variant leaves in the store`, T, async () => {
    const p = PLACES[0]!; await begin(p, width); const was = snap(), said: string[] = [];
    w.page.removeAllListeners("dialog"); w.page.on("dialog", d => { said.push(d.message()); d.accept().catch(() => {}); });
    await p.press(); await w.page.waitForTimeout(1500); if (await openQuestion(w.page)) await answer(w.page, "action");
    await until(w.page, () => w.writes.length, Boolean, 5000); await w.page.waitForTimeout(1500);
    const text = `F1 today ${width}: ${N({ said, writes: w.writes, B: all("SELECT id, public_id, status FROM leadgen_funnel_variants WHERE public_id = ?", B), changed: diff(was, snap()) })}`; process.stdout.write(text + "\n");
    expect(goneToday(real(diff(was, snap()))), text).toBe(true);
  });
  for (const p of PLACES) {
    for (const how of ["Cancel", "Escape"] as const) it(`T229.4 ${p.row} ${how} ${width}: nothing is stored`, T, async () => {
      await begin(p, width); const was = snap(), name = `${p.row}-${how}`.toLowerCase(); await asks(p, name, was);
      if (how === "Cancel" && SCREEN[p.row]) await step("design", async () => { wrong.push(...(await design(w.page, SCREEN[p.row]!, width, { tabs: true, names: [SITE] })).map(x => "design " + x)); });
      await step(how, () => answer(w.page, how)); await step("the focus", () => focusBack(w.page, p.asker)); await step("the window", () => gone(line(w.page, p.ask.title)));
      await w.page.waitForTimeout(1200); say("nothing written", w.writes.length === 0, w.writes); say("nothing stored", !diff(was, snap()).length, diff(was, snap()));
      if (p.asSet) await step("the page as set", p.asSet); await photo(name + "-after"); end(`T229.4 ${p.row} ${how} ${width}`, was);
    });
    it(`T229.4 ${p.row} action ${width}: twice fast, one write, shown after a reload`, T, async () => {
      await begin(p, width); const was = snap(), name = `${p.row}-action`.toLowerCase(); await asks(p, name, was);
      await step(p.ask.action + " twice fast", () => answer(w.page, "twice"));
      // The page may load itself anew after the answer: that load has ended before ours.
      await until(w.page, () => diff(was, snap()).length, Boolean, 6000); await w.page.waitForTimeout(2500); await w.page.waitForLoadState("load").catch(() => {}); await settle(w.page);
      const sent = w.writes.map(x => `${x.method} ${x.path}`), changed = real(diff(was, snap()));
      say("one write, the right one", sent.length === 1 && p.write.test(sent[0]!), sent); say("stored as its row says", p.stored(changed), changed); await photo(name + "-after");
      await step("after a reload", async () => { await enter(w); return p.shown(); }); await photo(name + "-reload"); end(`T229.4 ${p.row} action ${width}`, was);
    });
  }
  // Repair 1, P4: a Save whose answer never came (the server has it) comes before the switch-off.
  for (const how of ["Cancel", "action"] as const) it(`T229 P4 ${width} ${how}: after a Save without an answer the switch-off still asks`, T, async () => {
    const p = PLACES.find(x => x.row === "F4")!, name = `p4-${how}`.toLowerCase(); await begin({ ...p, go: toSite }, width);
    say("set-up: stored On", site()?.enabled === 1, site()); w.answer = { to: /^PUT /, as: "lost", times: 1 };
    await setSite(w.page, "East", { address: "cover-two" }); await tap(siteButton("Save"), "Save of the site");
    // A new address of a live funnel is asked about first (T234): Publish anyway; the answer to that write is the one that gets lost.
    const anyway = w.page.getByRole("button", { name: /^Publish anyway$/ }).filter({ visible: true }).first(); await until(w.page, async () => w.replies.length || await anyway.count(), Boolean, 8000); if (!w.replies.length && await anyway.count()) await anyway.click({ timeout: 8000 });
    await until(w.page, () => w.replies.length, Boolean, 8000); await w.page.waitForTimeout(1500); await settle(w.page);
    const lost = [...w.writes], after = site(), says = await there(w.page); process.stdout.write(`P4 ${width} ${how} without an answer: ${N({ lost, replies: w.replies, stored: after, says })}\n`); await photo(name + "-lost");
    if (lost.length !== 1 || w.answer.times || after?.enabled !== 1 || !N(after).includes("cover-two")) throw new Error("set-up: not one Save with the new address, stored and without an answer: " + N({ lost, after }));
    w.writes.length = 0; w.replies.length = 0; await openSite(w.page, "East"); await setSite(w.page, "East", { on: false }); const was = snap(); await asks(p, name, was);
    if (how === "Cancel") {
      await step("Cancel", () => answer(w.page, "Cancel")); await step("the window", () => gone(line(w.page, p.ask.title))); await w.page.waitForTimeout(1200);
      say("nothing is sent", !w.writes.length, w.writes); say("nothing stored", !diff(was, snap()).length, diff(was, snap())); await step("the switch as set", () => switchIs(false));
    } else {
      await step("Turn off", () => answer(w.page, "action")); await until(w.page, () => !site()?.enabled, Boolean, 6000); await w.page.waitForTimeout(2500);
      // T327 refreshes the stale tag after the lost success. Only the second DELETE may take effect.
      const target = lost[0]!.path;
      say("one switch-off after the stale tag", w.writes.length === 2 && w.replies.length === 2 &&
        [...w.writes, ...w.replies].every(r => r.method === "DELETE" && r.path === target) &&
        w.replies[0]!.status === 412 && Math.floor(w.replies[1]!.status / 100) === 2, { writes: w.writes, replies: w.replies });
      say("no second On", !w.writes.some(x => /"(enabled|on|active)":(true|1)\b/.test(N(x.body))), w.writes); say("stored Off", site() ? !site().enabled : true, site());
    }
    await photo(name + "-after"); end(`T229 P4 ${width} ${how}`, was);
  });
});
