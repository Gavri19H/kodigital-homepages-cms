// T325.1 After 1, 2 and 4 and the page behind 'Funnel rules': two windows on the funnel. Written from the page of the order alone.
import { afterAll, beforeAll, describe, it } from "vitest";
import { goTo, list, pickInThemes, press, stored, themesPicker, world as themeWorld } from "./helpers/dyn-t325b";
import { answersDone, both, EDITOR, funnelMenu, heard, hit, lost, nap, note, older, open, planted, quick, refused, REFUSED, LINE, LOST, rest, survey, tap, together, trial, underShares, world, yes, type Pair, type Row, type World } from "./helpers/dyn-t325";

let w: World;
beforeAll(async () => { w = await world(); }, 120_000);
afterAll(async () => { await w?.close(); });

const ab = (p: any) => p.locator('.lg-qpanel.active[data-panel="ab"]'), VERSIONS = ["leadgen_funnel_variants", "leadgen_funnel_ab_tests"], RULES = ["leadgen_funnel_rules"];
const funnels = (w: World) => ["East", "West", "North"].map(n => w.rows("SELECT public_id FROM leadgen_funnels WHERE funnel_name = ?", n)[0]!.public_id);
const board = { url: (w: World) => w.q.edit, ready: async (p: any) => { await p.getByText("North", { exact: true }).filter({ visible: true }).first().waitFor(); } };
/** The page behind 'Funnel rules' by its own address, with the funnel, the version and one of its rules. */
const second = (type: string) => ({ tables: RULES, url: (w: World) => `${EDITOR}/admin/leadgen/dyn/r6-p16/scr-funnel-offer-rules?quote_id=${w.q.id}&variant=${w.q.variant}&rule=${rule(w, type)}`,
  ready: async (p: any) => { await p.locator("#p16-rule [name=rule_name]").waitFor(); } });
const rule = (w: World, name: string) => w.rows("SELECT r.public_id FROM leadgen_funnel_rules r JOIN leadgen_funnel_variants v ON v.id = r.variant_id WHERE v.public_id = ? AND r.rule_type = ?", w.q.variant, name)[0]?.public_id;
/** Version A is row 1; B carries copies of its rules. Both rules of version A stand, also after one was deleted. */
const rules = async (w: World) => { for (const [n, t, p] of [["Winter", "eligibility", 1], ["No renters", "disqualification", 3]] as const) if (!rule(w, t)) await w.make(n, t, p); };
const versions = (w: World) => w.rows("SELECT v.public_id FROM leadgen_funnel_variants v JOIN leadgen_funnels f ON f.id = v.funnel_id WHERE f.funnel_name = 'East' ORDER BY v.variant_label").map(x => String(x.public_id));
const half = (w: World) => { const [a, b] = versions(w); return w.s.send("PUT", `/funnels/${funnels(w)[0]}/traffic`, { shares: { [a!]: 5000, [b!]: 5000 } }); };
const base = (w: World) => `/variants/${w.q.variant}/rules`;
const shares: Row = { name: "Save allocations", url: w => w.q.edit, tables: VERSIONS, place: '.lg-qpanel.active[data-panel="ab"]', beside: p => ab(p).locator("#lg-save-allocations"), under: underShares, last: /^Save allocations$/, reset: half,
  ready: async p => { await tap(p, "Launch"); await rest(p); await tap(p, "A/B"); await rest(p); await ab(p).locator("[data-alloc-input]").nth(1).waitFor(); },
  type: async (p, n) => { const a = [0, 70, 60, 55, 45, 35, 40][n]!, i = ab(p).locator("[data-alloc-input]"); await i.nth(0).fill(String(a)); await i.nth(1).fill(String(100 - a)); return i.nth(0); }, press: p => tap(p, "Save allocations") };
const makeDefault: Row = { ...board, exact: true, name: "Make default", tables: ["leadgen_quotes"], reset: w => w.s.send("PUT", `/quotes/${w.q.id}/default-funnel`, { funnel_id: funnels(w)[0] }), press: (p, n) => funnelMenu(p, [, "West", "North", "East", "West", "North", "North"][n]!, "Make default"), last: /^Make default$/ };
const order: Row = { ...board, exact: true, name: "Move left and Move right", tables: ["leadgen_funnels"], reset: w => w.s.send("PUT", `/quotes/${w.q.id}/funnel-order`, { order: funnels(w) }), last: /^Move (left|right)$/, press: (p, n) => n === 6 ? funnelMenu(p, "North", "Move left") : funnelMenu(p, "West", n % 2 ? "Move right" : "Move left") };
const change: Row = { ...second("eligibility"), name: "second rules page, change", type: async (p, n) => { const f = p.locator("#p16-rule [name=priority]"); await f.fill(String(10 + n)); return f; }, place: "[role=status], [role=alert]", last: /^Save rule$/, reset: async w => { await rules(w); await w.s.send("PATCH", `${base(w)}/${rule(w, "eligibility")}`, { priority: 1 }); }, press: p => hit(p.locator("#p16-rule"), /^Save rule$/),
  there: w => w.s.send("PATCH", `${base(w)}/${rule(w, "eligibility")}`, { priority: 40 + Math.floor(Math.random() * 50) }) };
const remove: Row = { ...second("disqualification"), name: "second rules page, delete", once: true, place: "[role=status], [role=alert]", reset: rules, press: async p => { await hit(p.locator("#p16-rule"), /^Delete( rule)?$/); await yes(p, /^(Delete|Yes)/); }, there: w => w.s.send("PATCH", `${base(w)}/${rule(w, "disqualification")}`, { priority: 70 + Math.floor(Math.random() * 900) }) };
const one = (sql: string) => (w: World) => w.rows(sql), SHARES = one("SELECT traffic_allocation_bp FROM leadgen_funnel_variants WHERE funnel_id = 1 ORDER BY id"), DEFAULT = one("SELECT default_funnel_id FROM leadgen_quotes"),
  ORDER = one("SELECT id, display_order FROM leadgen_funnels ORDER BY id"), RULE = (t: string) => one(`SELECT priority FROM leadgen_funnel_rules WHERE variant_id = 1 AND rule_type = '${t}'`);
const west = (w: World) => w.s.send("PUT", `/quotes/${w.q.id}/default-funnel`, { funnel_id: funnels(w)[1] }), turned = (w: World) => w.s.send("PUT", `/quotes/${w.q.id}/funnel-order`, { order: funnels(w).reverse() });
const PAIRS: Pair[] = [
  { name: "default here, order there", here: makeDefault, there: turned, mine: DEFAULT, theirs: ORDER },
  { name: "order here, default there", here: { ...order, reset: async w => { await order.reset!(w); await makeDefault.reset!(w); } }, there: west, mine: ORDER, theirs: DEFAULT },
  { name: "shares here, a rule there", here: { ...shares, reset: async w => { await half(w); await rules(w); } }, there: remove.there!, mine: SHARES, theirs: RULE("disqualification") },
  { name: "a rule here, shares there", here: { ...change, reset: async w => { await change.reset!(w); await half(w); } }, there: w => { const [a, b] = versions(w); return w.s.send("PUT", `/funnels/${funnels(w)[0]}/traffic`, { shares: { [a!]: 6000, [b!]: 4000 } }); }, mine: RULE("eligibility"), theirs: SHARES },
  { name: "two rules", here: change, there: remove.there!, mine: RULE("eligibility"), theirs: RULE("disqualification") }];
const ROWS = [shares, makeDefault, order, change, remove];

const after4 = async (width: number, add: (what: string, bad: unknown) => void, step: (what: string, go: () => Promise<unknown>) => Promise<void>, strip = false) => {
  const list = () => w.rows("SELECT * FROM leadgen_quote_routing_rules ORDER BY id"), { p, a } = await open(w, width, w.q.edit), box = (n: RegExp) => p.getByLabel(n).filter({ visible: true }).first();
  const menu = async (item: RegExp) => { await p.getByText(String(list()[0]!.rule_name), { exact: true }).filter({ visible: true }).first().click(); await nap(300); await hit(p, item); await rest(p); };
  const save = async () => { const d = p.locator("dialog[open], [role=dialog]").filter({ visible: true }); await hit(await d.count() ? d.last() : p, /^Save( rule)?$/); await rest(p); };
  const there = () => w.s.send("PATCH", `/routing-rules/${list()[0]!.public_id}`, { priority: 5 });
  // Planted: a server that compares nothing. The other's Priority 5 comes right before this window's write, and Priority 9 is stored over it. (Taking the tag off alone was not enough in run j2.)
  let late = false;
  if (strip) await p.route(u => u.origin === EDITOR, async route => { if (late && route.request().method() === "PATCH") { late = false; const at = `/routing-rules/${list()[0]!.public_id}`; await there(); console.log(`PLANT ${width}, sent: ` + (route.request().postData() ?? "").slice(0, 300)); const reply = await w.s.send("PATCH", at, { priority: 9 }); return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(reply) }); } const headers = { ...route.request().headers() }; delete headers["if-match"]; return route.fallback({ headers }); });
  await board.ready(p); await step("a new name, its answer lost, there Priority, here Priority", async () => {
    await menu(/^Edit$/); await box(/^Rule name/).fill("Summer"); a.way = "lost"; await save(); add("SET-UP: the name is stored", list()[0]!.rule_name === "Summer" || list());
    if (strip) late = true; else await there(); await box(/^Priority/).fill("9"); await save();
    add("the other's Priority stays", Number(list()[0]!.priority) === 5 || list()[0]!.priority); add("the sentence stands once", await p.getByText("Changed in another window. Copy your change, reload, then save again.", { exact: true }).filter({ visible: true }).count() === 1 || (await p.locator("body").innerText()).slice(-400));
    add("9 stays typed", await box(/^Priority/).inputValue() === "9"); });
  if (strip) return;
  await step("Enabled off without an answer, then Edit and Save", async () => { a.way = "right"; await p.reload(); await rest(p); await board.ready(p); const was = list()[0]!.status; a.way = "lost"; await menu(/^Enabled/); add("SET-UP: Enabled is off", list()[0]!.status !== was || was);
    await rest(p); await p.keyboard.press("Escape"); await menu(/^Edit$/); await box(/^Priority/).fill("12"); await save(); add("Edit and Save are stored", Number(list()[0]!.priority) === 12 || a.asked.slice(-2).map(x => x.status)); add("no sentence about another window", await p.getByText(/^Changed in another window/).filter({ visible: true }).count() === 0); });
};

/** 60 and 30 with a running test: the sentence about 100 % keeps its place and stands alone, 60 and 30 stay typed. */
const sum = async (width: number, add: (what: string, bad: unknown) => void) => { await half(w); const { p } = await open(w, width, w.q.edit);
  await shares.ready(p, w); const i = ab(p).locator("[data-alloc-input]"), was = JSON.stringify(SHARES(w)); await i.nth(0).fill("60"); await i.nth(1).fill("30"); await shares.press(p, 1, w); await rest(p); await nap(500);
  const said = (await p.locator("[role=alert], [role=status], .form-error").filter({ visible: true }).allInnerTexts()).map(x => x.replace(/\s+/g, " ").trim()).filter(x => /100/.test(x) && !/^Total/.test(x)); note("sum.txt", width + " | " + said.join(" | "));
  add("one sentence about 100 %", said.length === 1 || (await ab(p).innerText()).slice(0, 700)); add("60 and 30 stay typed", await i.nth(0).inputValue() + "/" + await i.nth(1).inputValue() === "60/30"); add("nothing is stored", JSON.stringify(SHARES(w)) === was);
  for (const words of [REFUSED, LOST, LINE]) if (await heard(p, words, 100)) add("another line for a wrong sum", words); await p.close(); };

/** Three presses, no waiting: a log in the database says what was stored on the way. */
const three = async (width: number, item: string, add: (what: string, bad: unknown) => void) => { const moves = item === "Move right"; await order.reset!(w); await makeDefault.reset!(w);
  w.s.db.exec("DROP TABLE IF EXISTS temp.t325_log; CREATE TEMP TABLE t325_log(n INTEGER); DROP TRIGGER IF EXISTS temp.t325_default; CREATE TEMP TRIGGER t325_default AFTER UPDATE OF default_funnel_id ON leadgen_quotes BEGIN INSERT INTO t325_log VALUES (NEW.default_funnel_id); END");
  const x = await open(w, width, w.q.edit); try { await board.ready(x.p); await quick(x.p, moves ? [["East", item], ["East", item], ["West", item]] : [["West", item], ["North", item], ["East", item]]); await answersDone(x); await nap(1500); await answersDone(x);
    const name = (id: unknown) => w.rows("SELECT funnel_name FROM leadgen_funnels WHERE id = ?", id)[0]?.funnel_name, saw = moves ? w.rows("SELECT funnel_name FROM leadgen_funnels ORDER BY display_order, id").map(f => f.funnel_name) : w.rows("SELECT n FROM t325_log ORDER BY rowid").map(l => name(l.n));
    const end = name(DEFAULT(w)[0]!.default_funnel_id); if (moves) add("three presses, what is stored", saw.join(" ") === "North West East" || saw.join(" ") + ", wanted North West East");
    else { const came = `${saw.length === 3 ? "ALL THREE" : "NOT ALL"} stored: ${saw.join(", ")}; at the end ${end}`; note("which.txt", `${width} three quick Make default | ${came}`); console.log(`WHICH ${width} three quick Make default: ${came}`); add("the default at the end", end === "East" || end); add("SET-UP: something was stored", saw.length > 0); } // decision 24
    if (moves && x.a.asked.some(q => q.status >= 300)) add("their answers", x.a.asked.map(q => q.status)); if (await heard(x.p, LINE, 500)) add("an own press", "is called another window's");
  } finally { await x.p.close(); w.s.db.exec("DROP TRIGGER IF EXISTS temp.t325_default"); } };
/** A routing rule of its own: Enabled without an answer, then Delete. */
const lostDelete = async (width: number, add: (what: string, bad: unknown) => void) => { const name = "Autumn " + width, now = () => w.rows("SELECT * FROM leadgen_quote_routing_rules WHERE rule_name = ?", name)[0];
  await w.s.send("POST", `/quotes/${w.q.id}/routing-rules`, { rule_name: name, priority: 2, conditions_json: { groups: [{ field: "utm_source", op: "eq", value: "tiktok" }] }, feed_name: "autumn" });
  const x = await open(w, width, w.q.edit), menu = async (item: RegExp) => { await x.p.getByText(name, { exact: true }).filter({ visible: true }).first().click(); await nap(300); await hit(x.p, item); };
  try { await board.ready(x.p); const was = now()!.status; x.a.way = "lost"; await menu(/^Enabled/); await answersDone(x); add("SET-UP: Enabled is off", now()!.status !== was || was); await x.p.keyboard.press("Escape");
    await menu(/^Delete/); await yes(x.p, /^(Delete|Yes)/); await answersDone(x); const left = now(); add("the rule is deleted", !left || left.deleted_at != null || left); if (await heard(x.p, LINE, 500)) add("nobody else was there", "the sentence about another window stands"); note("then.txt", width + " Enabled, Delete | " + JSON.stringify(x.a.asked.map(q => [q.path.slice(-30), q.status, !!q.match])));
  } finally { await x.p.close(); } };
const NUMBER = "Enter a number between 0 and 100.";
const empty = async (width: number, add: (what: string, bad: unknown) => void) => { await half(w); const x = await open(w, width, w.q.edit);
  try { await shares.ready(x.p, w); const i = ab(x.p).locator("[data-alloc-input]"), was = JSON.stringify(SHARES(w)); await i.nth(0).fill(""); await i.nth(1).fill("100"); await shares.press(x.p, 1, w); await answersDone(x);
    const n = await heard(x.p, NUMBER); add("the sentence stands once", n === 1 || `${n} times; there stands: ` + (await ab(x.p).innerText()).slice(0, 500)); if (n === 1) { const it = x.p.getByText(NUMBER, { exact: true }).filter({ visible: true }); add("it stands with the shares", await it.evaluate((e: any, css) => !!e.closest(css), shares.place!)); add("its place", await underShares(it, width)); }
    add("nothing is stored", JSON.stringify(SHARES(w)) === was); add("what was typed", await i.nth(0).inputValue() + "/" + await i.nth(1).inputValue() === "/100"); for (const words of [REFUSED, LOST, LINE]) if (await heard(x.p, words, 100)) add("another line for an empty share", words);
  } finally { await x.p.close(); } };

for (const width of [390, 1280]) describe(width + "px", () => {
  it("opens every screen of the funnel", () => trial("open funnel " + width, async (_add, step) => {
    for (const [table, sql] of [["funnels", "SELECT * FROM leadgen_funnels"], ["versions", "SELECT id, public_id, variant_label, status, traffic_allocation_bp FROM leadgen_funnel_variants"], ["buckets", "SELECT * FROM leadgen_auction_buckets"], ["auction", "SELECT * FROM leadgen_auctions"]])
      note("db.txt", table + " " + JSON.stringify(w.rows(sql!)).slice(0, 3000));
    const { p } = await open(w, width, w.q.edit);
    await survey(p, "board-" + width);
    for (const tab of ["Pages", "Funnel"]) await step(tab, async () => { await tap(p, tab); await rest(p); });
    await step("menus", async () => { // the menu of each funnel stands beside its name
      const menus = p.locator("button, summary, [role=button]").filter({ hasText: /^\s*(⋮|⋯|…|•••|···|\.\.\.)\s*$/, visible: true }); note("inventory.txt", "menus by sign: " + await menus.count());
      const n = await menus.count(); for (let i = 0; i < n; i++) { await menus.nth(i).click(); await rest(p); await survey(p, `menu-${i}-${width}`, i > 0); await p.keyboard.press("Escape"); } });
    await step("+ Rule", async () => { await tap(p, "+ Rule"); await rest(p); await survey(p, "routing-rule-" + width); await p.keyboard.press("Escape"); await p.reload(); await rest(p); });
    await step("Launch", async () => { await tap(p, "Launch"); await rest(p); await survey(p, "launch-" + width, false); });
    await step("A/B", async () => { await tap(p, "A/B"); await rest(p); await survey(p, "ab-" + width); });
    await step("second rules page", async () => { await rules(w); for (const type of ["eligibility", "disqualification"]) { const at = second(type), r = await open(w, width, at.url(w)); await at.ready(r.p); await survey(r.p, `second-rules-${type}-${width}`); await r.p.close(); } });
  }), 170_000);
  for (const r of ROWS) it("older window: " + r.name, () => trial(`older ${r.name} ${width}`, (add, step) => older(w, width, r, add, step)), 170_000);
  for (const r of ROWS.filter(r => !r.once)) it("lost answers: " + r.name, () => trial(`lost ${r.name} ${width}`, (add, step) => lost(w, width, r, add, step)), 170_000);
  for (const r of [shares, makeDefault, order]) it("the same moment: " + r.name, () => trial(`moment ${r.name} ${width}`, add => together(w, width, r, add)), 170_000);
  it("After 4: routing rules after a lost answer", () => trial("After 4 " + width, (add, step) => after4(width, add, step)), 170_000);
  for (const x of PAIRS) it("both stored: " + x.name, () => trial(`both ${x.name} ${width}`, add => both(w, width, x, add)), 170_000);
  for (const r of [shares, makeDefault, order, change]) it("refused: " + r.name, () => trial(`refused ${r.name} ${width}`, add => refused(w, width, r, add)), 170_000);
  for (const item of ["Move right", "Make default"]) it("three quick presses: " + item, () => trial(`quick ${item} ${width}`, add => three(width, item, add)), 170_000);
  it("After 4: Enabled lost, then Delete", () => trial("lost Enabled, Delete " + width, add => lostDelete(width, add)), 170_000);
  it("refused: an empty share", () => trial("refused empty share " + width, add => empty(width, add)), 170_000);
  it("refused: 60 and 30", () => trial("refused 60 and 30 " + width, add => sum(width, add)), 170_000);
  for (const [r, after] of [[shares, "After 1"], [makeDefault, "After 2 (default)"], [order, "After 2 (order)"], [change, "After 3 (second rules page, change)"], [remove, "After 3 (second rules page, delete)"]] as const) it("planted: " + r.name, () => planted(w, width, r, after), 170_000);
  it("planted: After 4", async () => { const saw: string[] = []; await after4(width, (what, bad) => { if (bad !== true && bad !== "") saw.push(what + ": " + JSON.stringify(bad).slice(0, 160)); }, async (_n, go) => { await go().catch(e => saw.push("STEP " + String(e).slice(0, 200))); }, true);
    const red = saw.find(x => x.startsWith("the other's Priority stays")); if (!red) throw new Error("the planted fault was not heard: " + saw.join(" / ")); note("BROKEN.md", `After 4 | PLANTED ${width} (a server that compares nothing: Priority 9 is stored over the other's 5) | red: ${red}`); }, 170_000);
});

for (const width of [390, 1280]) describe(width + "px, Themes", () => {
  for (const read of ["preset", "Display size"]) it("Leave during the read for " + read, () => trial(`Leave ${read} ${width}`, async add => {
    const f = await themeWorld(w.s), preset = read === "preset", path = `/funnels/${f.east}/theme`;
    if (preset) await w.s.send("PUT", path, { theme_json: { theme_id: f.theme } });
    const { p, a } = await open(w, width, f.url), slow = preset ? `/themes/${f.theme}` : path;
    let answer!: () => void, load!: () => void;
    const gate = new Promise<void>(done => { answer = done; }), reload = new Promise<void>(done => { load = done; });
    try {
      await goTo(p, "Look", "Themes"); await tap(p, "Typography"); await rest(p);
      // Keep the old document alive until the slow answer has reached it.
      await p.route(u => u.pathname === new URL(f.url).pathname, async r => { await reload; await r.fallback(); });
      await p.route(u => u.pathname.endsWith(slow), async r => { await gate; await r.fallback(); });
      const reading = p.waitForRequest(r => r.method() === "GET" && new URL(r.url()).pathname.endsWith(slow));
      await list(p, "Display size").selectOption({ label: "Large" }); await reading;
      // Playwright answers no question about a page whose next document is on its way, so the old document tells by itself.
      let left!: (reading: boolean) => void, over!: (asked: boolean) => void;
      const leaving = new Promise<boolean>(done => { left = done; }), ended = new Promise<boolean>(done => { over = done; });
      await p.exposeFunction("t325Left", (reading: boolean) => left(reading)); await p.exposeFunction("t325Over", (asked: boolean) => over(asked));
      await p.evaluate(`(() => { let gone = false; const watch = setInterval(() => {
        if (!gone) { if (document.body.inert) { gone = true; window.t325Left(!!window.__lgThemeTurn); } return; }
        const ask = document.querySelector("[data-theme-copy-continue]"); if (window.__lgThemeTurn && !ask) return;
        clearInterval(watch); window.t325Over(!!ask && ask.getClientRects().length > 0 && getComputedStyle(ask).visibility !== "hidden");
      }, 20); })()`);
      const told = (what: string, it: Promise<boolean>) => Promise.race([it, nap(6000).then(() => { throw new Error(what + ": not within 6 seconds"); })]);
      await pickInThemes(p, "West"); await press(p, "Leave").click({ noWaitAfter: true }); add("SET-UP: the read is under way", await told("the page is left", leaving));
      if (!preset) await w.s.send("PUT", path, { theme_json: { typography: { display_size: "xl" } } });
      const before = stored(w.s, f.east).theme_json;
      answer(); add("no copy question", !await told("the read is over", ended));
      add("nothing sent", !a.asked.some(x => x.path.endsWith(path)) || a.asked);
      add("East keeps its theme", stored(w.s, f.east).theme_json === before);
      load(); await themesPicker(p).filter({ hasText: "West" }).waitFor();
    } finally { answer(); load(); await p.close(); }
  }), 170_000);
});
