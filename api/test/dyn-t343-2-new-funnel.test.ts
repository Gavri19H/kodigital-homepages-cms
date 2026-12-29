// T343.2 New funnel, written from the page of the order and its decisions 6 to 8, blind to the build.
import { afterAll, beforeAll, describe, it } from "vitest";
import { API, EDITOR, button, go, next, openStage, run, seen, type Obj, type Page, type Stage, type Tab } from "./helpers/t39-stage";
import { picture } from "./helpers/cms-design";
import { activityOfMore } from "./helpers/quote-tabs";
import { answers, byName, deadLine, line, log, look, notWhole, planted, reached, settle, stands, toTop, under, unlike } from "./helpers/dyn-t343b";
let s: Stage, now = () => Response.json({ error: "no" }, { status: 422 }); const T = 170_000, LIST = `${EDITOR}/admin/leadgen/quotes`, NOT_SAVED = "Not saved. Try again.", UNSURE = "Save not confirmed. Try again.";
const mine = (m: string, path: string) => m === "POST" && path === API + "/quotes";
const area = (p: Page) => p.locator("main").first();
const nameBox = (p: Page) => p.getByLabel(/^Funnel name/).filter({ visible: true }).first();
const activity = (p: Page) => p.getByLabel(/^Activity/).filter({ visible: true }).first();
const newVertical = (p: Page) => area(p).getByLabel(/new vertical/i).or(area(p).getByPlaceholder(/vertical/i)).filter({ visible: true }).first();
const create = (p: Page) => button(p, "Create funnel");
/** What one presses for a vertical: found by its word, whatever it is built of. */
const chips = (p: Page, name: string) => area(p).locator("button, [role=button], [role=checkbox], [role=option], option, label").filter({ hasText: new RegExp(`^\\s*${name}\\s*×?\\s*$`, "i"), visible: true });
const chip = (p: Page, name: string) => chips(p, name).first();
const picked = async (p: Page, name: string) => await chips(p, name).count() > 0 && await chip(p, name).evaluate((e: any) => {
  const box = e.control ?? e.querySelector("input"); return e.tagName === "OPTION" ? e.selected : box ? box.checked : ["aria-pressed", "aria-checked", "aria-selected"].some(a => e.getAttribute(a) === "true"); });
async function add(p: Page, name: string) { await newVertical(p).fill(name); await button(area(p), "+ Add").click(); await settle(p); }
async function pick(p: Page, name: string) { if (!await chips(p, name).count()) return add(p, name); await chip(p, name).click(); await settle(p); }
async function choose(p: Page, words: string) { const f = activity(p), v = await f.evaluate((e: any, w: string) => [...e.options].find((o: any) => o.textContent.trim() === w)?.value, words);
  if (v === undefined) throw new Error("Activity doesn't offer " + words); await f.selectOption(v); }
const newActivity = (p: Page) => p.getByLabel("New activity name").filter({ visible: true }).first();
/** Everything the page asks for. */
async function fill(p: Page, name: string, act: string, verticals = ["finance"]) { await nameBox(p).fill(name); await choose(p, "+ Add a new activity…"); await newActivity(p).fill(act); for (const v of verticals) if (!await picked(p, v)) await pick(p, v); }
const rows = (name: string) => s.db.prepare("SELECT public_id, activity, verticals_json FROM leadgen_quotes WHERE quote_name = ? ORDER BY id").all(name) as Obj[];
async function open(width: number, c: { look(p: Page): void }) { const p = await s.open(width, width === 390 ? 844 : 900); p.setDefaultTimeout(6000); c.look(p); const a = await answers(s, p, mine, () => now()), d = await deadLine(p, mine); await go(p, LIST + "/new"); await settle(p); return { p, a, d }; }
/** The funnel that is open now, "" while the page of a new one stands there. */
async function opened(p: Tab, ms = 6000) { for (const end = Date.now() + ms; Date.now() < end && !/lgq_/.test(p.url());) await p.waitForTimeout(50); return /lgq_\w+/.exec(p.url())?.[0] ?? ""; }
const both = (name: string, body: (width: number, c: any) => Promise<void>) => { for (const width of [390, 1280]) it(`${name}, ${width}px`, () => run(`343.2 ${name} ${width}`, c => body(width, c)), T); };

describe("T343.2 New funnel", () => {
  beforeAll(async () => { s = await openStage({ runtimeAssets: true, seedOffers: false, usVisitor: true, ordinaryBrowser: true });
    const old = (quote_name: string, act: string) => s.send("POST", "/quotes", { quote_name, funnel_name: quote_name, activity: act, verticals: ["finance"], status: "active" });
    await s.section("Runners read this", [next(1)], { activity: "Runners" }); // Activity offers what sections have
    for (const w of [390, 1280]) for (const n of ["Twin kept", "Twin lost", "Twin dead"]) await old(`${n} ${w}`, "Swimmers");
    for (let i = 0; i < 26; i++) await old(`Older ${i}`, "Runners"); }, T); // more than one page of the list
  afterAll(async () => { await s.close(); });

  both("After 1, the look", async (width, c) => {
    const p = await s.open(width, width === 390 ? 844 : 900); c.look(p); p.setDefaultTimeout(6000);
    const back = () => area(p).locator("a, button").filter({ hasText: /^\s*‹/, visible: true }).first();
    // the finished page it is copied from
    await go(p, `${EDITOR}/admin/leadgen/dyn/l8/offers/new`); await settle(p); await toTop(area(p));
    const save = button(p, "Save offer"), R = { back: await look(back()), main: await save.count() === 1 ? await look(save) : null, box: await look(area(p).locator("input:not([type=checkbox]):not([type=radio])").filter({ visible: true }).first()) };
    c.ok("SET-UP: ‘Save offer’ stands on New product offer", !!R.main); // it doesn't stand in the row of ‹ there (run b2): only its look is compared, not its place
    log(`REFERENCE ${width} ${JSON.stringify(R)}`);
    await go(p, LIST); await (await byName(p, "+ New funnel")).click(); await nameBox(p).waitFor(); await p.waitForLoadState("load"); await settle(p);
    const check = async () => { const bad: string[] = []; await toTop(area(p));
      const title = area(p).getByText("New funnel", { exact: true }).filter({ visible: true }).first(), parts: [string, any][] = [["‹", back()], ["New funnel", title], ["Create funnel", create(p)]], at: any[] = [];
      for (const [n, l] of parts) { if (!await l.count()) { bad.push(`${n} doesn't stand on top`); continue; } const whole = await notWhole(l); if (whole) bad.push(`${n} isn't whole: ${whole.slice(0, 160)}`); at.push([n, await look(l)]); }
      for (let i = 1; i < at.length; i++) { if (Math.abs(at[i][1].mid - at[0][1].mid) > 3) bad.push(`${at[i][0]} isn't in one row with ${at[0][0]}: ${at[i][1].mid}, ${at[0][1].mid}`); if (at[i][1].x < at[i - 1][1].right) bad.push(`${at[i][0]} stands before ${at[i - 1][0]}`); }
      const box = await look(nameBox(p)); if (at.some(x => x[1].bottom > box.y)) bad.push("the row doesn't stand above Funnel name");
      for (const n of ["Funnel name", "Activity", "Verticals"]) if (await line(area(p), n).count() !== 1) bad.push(`the name ‘${n}’ stands ${await line(area(p), n).count()} times`);
      const own = ["‹", "‹ Funnels", "Funnels", "New funnel", "Create funnel", "Funnel name", "Activity", "Verticals", "+ Add", "finance", "Offers", "Sections", "Auction", "Product offers", "LeadGen"];
      for (const w of (await seen(area(p))).split("\n")) if (!own.includes(w)) bad.push(`more words than asked: ‘${w}’`);
      if (await back().count()) bad.push(...unlike("‹ against New product offer", await look(back()), R.back, ["x", "y", "high", "font", "family", "color", "back", "round"]));
      if (R.main) bad.push(...unlike("Create funnel against ‘Save offer’", await look(create(p)), R.main, ["high", "font", "family", "round"]));
      bad.push(...unlike("the box of Funnel name against New product offer", box, R.box, ["x", "high", "font", "family", "color", "back", "edge", "round"]));
      const act = await look(activity(p)); bad.push(...unlike("Activity against Funnel name", act, box, ["high", "font", "edge", "round"]));
      if (await p.evaluate("document.documentElement.scrollWidth > innerWidth + 1")) bad.push("the page is wider than the window");
      return bad; };
    const bad = await check(); for (const b of bad) c.ok(b, false);
    await picture(p, `t343-new-funnel-${width}`).catch(e => c.ok("picture: " + e.message, false));
    await area(p).evaluate((e: any) => { const x = e.ownerDocument.createElement("p"); x.textContent = "A funnel starts with one variant."; e.append(x); });
    c.is("plant", planted("343.2 After 1", "PLANTED an explaining line", width, bad, await check()), "");
  });

  both("After 2, verticals", async (width, c) => {
    const { p, a } = await open(width, c), three = ["finance", "health", "Garden"], bad: string[] = [];
    const all = async (what: string, want: boolean[]) => { const out: string[] = []; for (const [i, n] of three.entries()) if (await picked(p, n) !== want[i]) out.push(`${what}: ${n} is ${want[i] ? "not picked" : "still picked"}`); return out; };
    await add(p, "health"); bad.push(...(await picked(p, "health") ? [] : ["a new vertical isn't picked at once"])); await pick(p, "health"); if (await picked(p, "health")) bad.push("a second press doesn't take health away"); // now two stand there, none is picked
    await pick(p, "finance"); await pick(p, "health"); bad.push(...await all("after two presses", [true, true, false]));
    await add(p, "Garden"); bad.push(...await all("after ‘+ Add’", [true, true, true]));
    const navy = (await look(create(p))).back; for (const n of three) if (await chip(p, n).evaluate((e: any) => e.tagName) !== "OPTION") { const b = (await look(chip(p, n))).back; if (b !== navy) bad.push(`${n} picked is ${b}, not navy ${navy}`); } else bad.push(`${n} is a line of a browser list, not a chip`);
    await add(p, "GARDEN"); await add(p, " garden "); const n = await chips(p, "garden").count(); if (n !== 1 || !await picked(p, "Garden")) bad.push(`the same word again: ${n} times there, picked ${await picked(p, "Garden")}`);
    if (await newVertical(p).inputValue()) bad.push("the small box still holds the added word");
    for (const [i, name] of three.entries()) { await chip(p, name).click(); await settle(p); bad.push(...await all(`${name} taken away`, three.map((_, j) => j !== i))); if (!await picked(p, name)) { await chip(p, name).click(); await settle(p); } }
    await chip(p, "health").evaluate((e: any) => (e.control ?? e.querySelector("input") ?? e).focus()); await p.keyboard.press("Space"); await settle(p); bad.push(...await all("Space on health", [true, false, true]));
    if (!await chip(p, "health").evaluate((e: any) => [e, e.control].includes(e.ownerDocument.activeElement) || e.contains(e.ownerDocument.activeElement))) bad.push("after Space the focus left health");
    for (const b of bad) c.ok(b, false); c.is("nothing was sent", a.asked.length, 0);
    await p.evaluate(`for (const kind of ["pointerdown", "mousedown", "click"]) addEventListener(kind, e => { if (/^\\s*finance\\s*$/.test(e.target.textContent)) { e.stopImmediatePropagation(); e.preventDefault(); } }, true)`);
    const was = await picked(p, "finance"); await chip(p, "finance").click(); await settle(p); const now = await picked(p, "finance") === was ? ["a press on finance changes nothing"] : [];
    c.is("plant", planted("343.2 After 2", "PLANTED a dead chip", width, bad, now), "");
  });

  both("After 3, missing and refused", async (width, c) => {
    const { p, a } = await open(width, c), NAME = "Enter a name.", ACT = "Pick an activity.", VERT = "Pick at least one vertical.";
    const press = async () => { await create(p).click(); await p.waitForTimeout(700); await settle(p); };
    const vertBox = () => newVertical(p);
    const FOUR = [2, 6], lowest = async () => await newActivity(p).count() ? newActivity(p) : activity(p); // 4 px under the box of the new word when it is open, else under the list
    const focus = (l: any) => l.evaluate((e: any) => e === e.ownerDocument.activeElement);
    await press(); for (const b of [...await under(p, NAME, nameBox(p), "Funnel name"), ...await under(p, ACT, await lowest(), "Activity", FOUR), ...await under(p, VERT, vertBox(), "Verticals").then(async x => x.length && await line(p, VERT).count() === 1 && (await look(line(p, VERT))).y > (await look(activity(p))).bottom ? [] : x)]) c.ok(b, false);
    c.ok("all missing: the focus isn't on Funnel name", await focus(nameBox(p))); c.is("all missing: sent", a.asked.length, 0);
    await fill(p, "", "Hikers", ["finance", "Garden"]); a.asked.length = 0; await press();
    for (const b of await under(p, NAME, nameBox(p), "Funnel name")) c.ok("no name: " + b, false);
    c.ok("no name: a line at a box that is filled", !await line(p, ACT).count() && !await line(p, VERT).count()); c.is("no name: sent", a.asked.length, 0);
    const kept = async (name: string) => { const out: string[] = []; if (await nameBox(p).inputValue() !== name) out.push(`the name typed is gone: ‘${await nameBox(p).inputValue()}’`); if (!await newActivity(p).count() || await newActivity(p).inputValue() !== "Hikers") out.push("the activity typed is gone"); for (const v of ["finance", "Garden"]) if (!await picked(p, v)) out.push(v + " isn't picked any more"); return out; };
    for (const b of await kept("")) c.ok("no name: " + b, false);
    // the server's own refusals for a box of this page
    const full = `Refused ${width}`; await nameBox(p).fill(full);
    for (const [body, words, box, n] of [[{ quote_name: "", activity: "Hikers", verticals: ["finance"] }, NAME, () => nameBox(p), "Funnel name"], [{ quote_name: full, activity: "", verticals: ["finance"] }, ACT, lowest, "Activity"], [{ quote_name: full, activity: "Hikers", verticals: [] }, VERT, vertBox, "Verticals"]] as [Obj, string, () => any, string][]) {
      const no = await s.ask(API + "/quotes", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }), text = await no.text(); log(`REFUSAL ${n} ${no.status} ${text.slice(0, 300)}`);
      now = () => new Response(text, { status: no.status, headers: { "content-type": "application/json" } }); a.way = "refused"; await press();
      const n1 = await line(p, words).count(); c.ok(`the server refuses ${n}: ‘${words}’ stands ${n1} times`, n1 === 1); if (n1 === 1 && n !== "Verticals") for (const b of await under(p, words, await box(), n, n === "Activity" ? FOUR : undefined)) c.ok("the server refuses: " + b, false); for (const b of await kept(full)) c.ok(`the server refuses ${n}: ${b}`, false); }
    // any other refusal
    now = () => Response.json({ error: "sqlite says no" }, { status: 422 }); a.way = "refused"; await press(); const said = await stands(line(p, NOT_SAVED), 2500); c.ok("refused: " + said.slice(0, 60), !said);
    c.ok("refused: a word of the server or an old one stands there", !/sqlite|Create failed|Network error/.test(await seen(p)));
    if (!said) { const l = await look(line(p, NOT_SAVED)), b = await look(create(p)); c.ok(`refused: the line isn't ${width === 390 ? "below" : "beside"} Create funnel`, width === 390 ? l.y >= b.bottom - 1 && l.y - b.bottom <= 40 : Math.abs(l.mid - b.mid) <= 4 && (b.x >= l.right - 1 && b.x - l.right <= 24 || l.x >= b.right - 1 && l.x - b.right <= 24), [l, b]); const whole = await notWhole(line(p, NOT_SAVED)); c.is("refused: the line is whole", whole, ""); await picture(p, `t343-new-funnel-refused-${width}`).catch(e => c.ok("picture: " + e.message, false)); }
    const before = await kept(full); for (const b of before) c.ok("refused: " + b, false);
    await nameBox(p).evaluate((e: any) => { e.value = ""; }); c.is("plant", planted("343.2 After 3", "PLANTED the refusal empties the name", width, before, await kept(full)), ""); await nameBox(p).fill(full);
    c.is("refused: stored", rows(full).length, 0); await create(p).click(); c.ok("pressed again: the new funnel opens", (await opened(p)) === rows(full)[0]?.public_id); c.is("pressed again: stored", rows(full).length, 1);
  });

  both("After 3, no answer", async (width, c) => {
    for (const [name, way] of [["Plain kept", "lost"], ["Twin kept", "lost"], ["Plain dead", "dead"], ["Twin dead", "dead"], ["Plain 503", "503"], ["Twin lost", "all"]] as const) {
      const { p, a, d } = await open(width, c), full = `${name} ${width}`, old = rows(full).map(r => r.public_id), say = (w: string) => `${name} (${way}): ${w}`;
      await fill(p, full, "Swimmers"); if (way === "lost") a.way = "lost"; if (way === "dead") d.next = 1; if (way === "all") d.all = true; if (way === "503") { a.way = "refused"; now = () => new Response("upstream", { status: 503 }); }
      await create(p).click(); const said = await stands(line(p, UNSURE), 3000); c.ok(say(`‘${UNSURE}’ doesn't stand there`), !said);
      c.ok(say("an old word stands there"), !/Create failed|Network error|upstream/.test(await seen(p))); c.is(say("the name stays"), await nameBox(p).inputValue().catch(() => "gone"), full); c.ok(say("the vertical stays"), await picked(p, "finance"));
      c.is(say("stored after the first press"), rows(full).length - old.length, way === "lost" ? 1 : 0);
      if (way === "all") { await create(p).click(); const still = await stands(line(p, UNSURE), 3000); c.ok(say("pressed again without a connection: the line doesn't stand there"), !still); d.all = false; }
      const n = a.asked.length; await create(p).click(); const id = await opened(p); await p.waitForTimeout(300); const fresh = rows(full).map(r => r.public_id).filter(x => !old.includes(x));
      const count = () => { const f = rows(full).length - old.length; return f === 1 ? [] : [`${f} new funnels from one intention`]; }; const bad = count(); for (const b of bad) c.ok(say(b), false);
      c.ok(say("the new funnel isn't what opens"), !!id && fresh.includes(id), [id, fresh, old]); c.ok(say("an older funnel was opened"), !old.includes(id));
      if (way === "lost") {
        // The server returns the original funnel on a replay of the same keyed creation.
        const first = a.asked[0]!, retries = a.asked.slice(n);
        const replay = (extra: typeof retries) => !extra.length || extra.length === 1 && first.key && extra[0]!.key === first.key && extra[0]!.body === first.body ? [] : ["a different creation was sent"];
        c.is(say("retry must repeat the same creation"), replay(retries), []);
        c.is("plant", planted("343.2 After 3 lost", "PLANTED a fresh request key", width, replay(retries), replay([{ ...first, key: "different" }])), "");
      }
      if (name === "Plain kept") { const r = s.db.prepare("SELECT quote_name, activity FROM leadgen_quotes WHERE quote_name = ?").get(full) as Obj; await s.send("POST", "/quotes", { quote_name: r.quote_name, activity: r.activity, verticals: ["finance"] }); c.is("plant", planted("343.2 After 3 lost", "PLANTED the lost one is sent again", width, bad, count()), ""); }
      await p.context().close(); }
  });

  both("After 4, stored", async (width, c) => {
    await s.send("POST", "/quotes", { quote_name: `Garden there ${width}`, activity: "Swimmers", verticals: ["Garden"] }); // so that Garden stands in the list whichever case runs before
    const { p, a } = await open(width, c), full = `Meadow ${width}`; await fill(p, full, "Gardeners", ["finance", "Garden"]);
    a.way = "late"; await create(p).click(); await reached(p, a); await create(p).click({ timeout: 700, force: true }).catch(() => {}); await p.waitForTimeout(200); a.release();
    const id = await opened(p); const twice = () => { const n = rows(full).length; return n === 1 ? [] : [`pressed twice: ${n} funnels`]; }; const t0 = twice(); for (const b of t0) c.ok(b, false); c.is("pressed twice: sent", a.asked.length, 1);
    // the start version's browser list holds and sends them in its own order, capital letters first (run b2: Garden, finance), whatever was pressed first
    const body = (raw: string) => { const b = JSON.parse(raw || "{}"), w = JSON.stringify({ quote_name: full, activity: "Gardeners", verticals: ["Garden", "finance"] }); return JSON.stringify(b) === w ? [] : [`the request carries ${raw}, not ${w}`]; };
    const b0 = body(a.asked[0]?.body ?? ""); for (const b of b0) c.ok(b, false); c.is("plant", planted("343.2 After 4 Save", "PLANTED a vertical left out", width, b0, body(JSON.stringify({ quote_name: full, activity: "Gardeners", verticals: ["finance"] }))), "");
    c.is("the new funnel opens", id, rows(full)[0]?.public_id); await p.waitForLoadState("load"); await p.reload(); await p.waitForTimeout(900);
    const stored = async () => { const out: string[] = [], r = (await s.send("GET", `/quotes/${id}`)) as Obj, q = (r.quote ?? r) as Obj, v = JSON.stringify(q.verticals_json ?? q.verticals); if (q.quote_name !== full) out.push("stored name " + q.quote_name); if (q.activity !== "Gardeners") out.push("stored activity " + q.activity); if (v.replace(/\\/g, "") !== '["Garden","finance"]') out.push("stored verticals " + v); return out; };
    const r0 = await stored(); for (const b of r0) c.ok(b, false); c.ok("after the reload the name stands on the page", (await p.locator("body").evaluate((e: any) => e.innerText + [...e.querySelectorAll("input")].map((i: any) => i.value).join("\n"))).includes(full));
    c.is("after the reload the activity on the page", (await (await activityOfMore(p)).locator("option:checked").innerText()).trim(), "Gardeners");
    s.db.prepare("UPDATE leadgen_quotes SET activity = 'Runners' WHERE public_id = ?").run(id); c.is("plant", planted("343.2 After 4 reload", "PLANTED another activity in the store", width, r0, await stored()), "");
    await s.send("POST", "/quotes", { quote_name: full, activity: "Gardeners", verticals: ["finance"] }); c.is("plant", planted("343.2 second press", "PLANTED the second press stores too", width, t0, twice()), "");
    // an activity that is there already, after the new one was looked at
    await go(p, LIST + "/new"); await nameBox(p).fill(`Brook ${width}`); await choose(p, "+ Add a new activity…"); c.is("a box for the new activity", await newActivity(p).count(), 1); await choose(p, "Runners"); c.is("that box goes with another choice", await newActivity(p).count(), 0); await pick(p, "finance"); await create(p).click(); await opened(p); c.is("an activity from the list", rows(`Brook ${width}`)[0]?.activity, "Runners");
  });
});
