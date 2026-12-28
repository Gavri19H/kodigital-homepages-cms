// T128 rows 6 and 7, S0's cases 6, 7, 8 and THE SAVE PATHS: New, Edit, Duplicate, Enabled, Delete, each on every way a request can
// end. What is wrong is collected per action, so one bad path doesn't hide the next. The store is asked, not only the page.
import { describe, expect, it } from "vitest";
import { L, RULE_ACTIONS, WINTER, addRule, again, cards, clean, enter, form, gate, inWorld, isOpen, item, js, lineProven, message, nameIt, noLine, openEdit, openMenu, plantText, proven, release, remove, save, says, there, typeNew, until, windowOpen, type Action, type Reply, type World } from "./helpers/dyn-t128-page";

// T138 shortened the board action to + Page. Wait for the original rules rail to detach.
async function redraw(page: World["page"]) {
  const added = await js<boolean>(page, `(() => {
    const head = T128.head(), add = document.querySelector("[data-funnel-col] [data-add-page]");
    if (!head || !add) return false;
    window.__t128old = head;
    add.click();
    return true;
  })()`);
  if (!added) throw new Error("no + Page or no rules on the board");
  if (!await until(page, () => js<boolean>(page, "!window.__t128old.isConnected && !!T128.head()"), Boolean, 10000))
    throw new Error("the board wasn't drawn again: " + (await says(page)).join(" | ").slice(0, 400));
  await page.waitForTimeout(600);
}

const T = { timeout: 90_000 };
const send = (w: World, a: Action, as: Reply) => { w.answer = { as, times: 1 }; return a.first(w); };
const stored = async (w: World, a: Action) => { const ok = await until(w.page, () => a.done(w), Boolean), n = w.rules().length; return [ok ? "" : "it isn't stored: " + JSON.stringify(w.rules().map(r => [r.rule_name, r.status])), n === a.left ? "" : `${n} rules instead of ${a.left}`].filter(Boolean); };
const untouched = (w: World, before: string) => JSON.stringify(w.rules()) === before ? [] : ["the store changed: " + JSON.stringify(w.rules().map(r => [r.rule_name, r.status]))];
const same = (w: World) => { const [x, y] = [w.writes[0], w.writes.at(-1)]; return w.writes.length > 1 && x!.method + x!.path + x!.body === y!.method + y!.path + y!.body ? [] : ["the second press sends another request: " + JSON.stringify(w.writes).slice(0, 500)]; };
const quiet = async (w: World) => { await w.page.waitForTimeout(700); return noLine(w.page); };
/** Nobody guesses: the card of the old state stands while nothing is sure. */
const old = async (w: World) => { const c = (await cards(w)).find(x => x.name === WINTER); return c && c.state === "On" ? [] : ["the card doesn't keep its old state: " + JSON.stringify(c ?? "no card")]; };
type Path = (w: World, a: Action) => Promise<string[]>;
const PATHS: [string, Path][] = [
  ...(["400", "empty", "unreadable"] as Reply[]).map((as): [string, Path] => ["1 refused: " + as, async (w, a) => { const b = JSON.stringify(w.rules()); await send(w, a, as); return [...await message(w.page, L.refused), ...untouched(w, b)]; }]),
  ...(["cut", "letters"] as Reply[]).map((as): [string, Path] => ["1 stored, no JSON: " + as, async (w, a) => { await send(w, a, as); return [...await stored(w, a), ...await message(w.page, L.unsure)]; }]),
  ...(["500", "503"] as Reply[]).map((as): [string, Path] => ["2 " + as, async (w, a) => { await send(w, a, as); return [...await message(w.page, L.unsure), ...await old(w)]; }]),
  ["3 lost, stored; pressed again", async (w, a) => { await send(w, a, "lost"); const out = [...await stored(w, a), ...await message(w.page, L.unsure), ...await old(w)]; await a.again(w); out.push(...await quiet(w), ...await stored(w, a)); return a.name === "Delete" ? out : [...out, ...same(w)]; }],
  ["4, 8 lost, not stored; again refused; then an ordinary one", async (w, a) => { await send(w, a, "dropped"); const out = await message(w.page, L.unsure); w.answer = { as: "400", times: 1 }; await a.again(w); await w.page.waitForTimeout(700); out.push(...await message(w.page, L.refused)); await a.again(w); return [...out, ...await stored(w, a), ...await quiet(w)]; }],
  ["never two: the first try is stored late, after the second", async (w, a) => { await send(w, a, "late"); const out = await message(w.page, L.unsure); await a.again(w); out.push(...await stored(w, a)); for (const go of w.late.splice(0)) await go(); return [...out, ...await stored(w, a)]; }],
  ["6 pressed twice at once", async (w, a) => { w.hold = true; await a.first(w); await until(w.page, () => w.held.length, Boolean); await again(w.page); await w.page.waitForTimeout(300); release(w); return [...await stored(w, a), ...w.writes.length === 1 ? [] : [w.writes.length + " writes"], ...await quiet(w)]; }],
  ["10 stored, the list can't be read again", async (w, a) => { const n = w.readCount; w.reads = "500"; await a.first(w); const out = await stored(w, a); await w.page.waitForTimeout(900); if (w.readCount > n) out.push(...await message(w.page, L.notLoaded)); else out.push(...await noLine(w.page)); // a page that doesn't read again has nothing to say
    if (a.name !== "Delete" && !(await cards(w)).length) out.push("all cards are gone"); return out; }],
];
for (const a of RULE_ACTIONS) describe(`1280px paths ${a.name}`, () => {
  it(`T128.1 row 6, cases 6 to 8, save paths: ${a.name}`, { timeout: 300_000 }, async () => {
    const wrong: string[] = [];
    for (const [name, run] of PATHS) await inWorld(1280, {}, async w => { wrong.push(...(await run(w, a)).map(x => `(${name}) ${x}`)); }).catch(e => { wrong.push(`(${name}) ${(e as Error).message.split("\n")[0]!.slice(0, 300)}`); });
    expect(wrong, wrong.join("\n")).toEqual([]);
    await inWorld(1280, {}, async (w, page) => { await send(w, a, "400"); await proven(`save paths ${a.name}`, () => message(page, L.refused), "a word of the server beside it", () => plantText(page, "zebra_internal")); });
  });
});

for (const width of [1280, 390]) describe(`${width}px rows`, () => {
  it(`T128.1 rows 6 and 7 ${width}: cut before storage, then saved once; one Search below Winter, same design`, T, () => inWorld(width, {}, async (w, page) => {
    await typeNew(w); const typed = JSON.stringify(await form(page)); w.answer = { as: "dropped", times: 1 }; await save(page); await lineProven(`row 6 ${width}`, page, L.unsure);
    expect([await isOpen(page), JSON.stringify(await form(page)), w.rules().length], "choices kept, nothing stored").toEqual([true, typed, 1]);
    await save(page); await until(page, () => w.rules().length, n => n > 1); await enter(w);
    const seen = async () => { const c = await cards(w), [a, b] = c; return c.length === 2 && a!.name === WINTER && b!.name === "Search" && b!.top > a!.top && a!.corner === b!.corner && a!.stateColour === b!.stateColour && a!.lineSize === b!.lineSize && b!.state === "On" ? [] : ["not one Search below Winter in the same design: " + JSON.stringify(c.map(x => [x.name, x.top, x.corner, x.state, x.stateColour, x.lineSize]))]; };
    await proven(`row 7 ${width}`, seen, "Search with other corners", () => js(page, `T128.card("Search", ${JSON.stringify(w.names())}).style.setProperty("border-radius", "0", "important")`));
    expect(w.rules().map(r => [r.rule_name, r.priority, r.status, r.conditions.groups, r.feed_name])).toEqual([[WINTER, 1, "active", [{ field: "utm_source", op: "eq", value: "facebook" }], "winter"], ["Search", 2, "active", [{ field: "utm_source", op: "eq", value: "google" }], "spring"]]);
  }));
});
describe("1280px in between", () => {
  const case_ = (name: string, run: (w: World, page: World["page"]) => Promise<void>) => it("T128.1 " + name, T, () => inWorld(1280, {}, run));
  case_("path 3: 15 seconds without an answer", async (w, page) => { await typeNew(w); w.answer = { as: "silence", times: 1 }; await save(page); clean("silence", await message(page, L.unsure, 22_000)); expect(await isOpen(page)).toBe(true); });
  case_("pairs 1 and 2: two made on purpose alike stay two, new and copied", async (w, page) => {
    for (const n of [2, 3]) { await typeNew(w); await save(page); await until(page, () => w.rules().length, x => x === n); await until(page, () => isOpen(page), x => !x); } expect(w.rules().filter(r => r.rule_name === "Search").length).toBe(2);
    for (const n of [4, 5]) { await item(w, "Duplicate", WINTER); await until(page, () => w.rules().length, x => x === n); await page.waitForTimeout(700); }
    expect(w.rules().length).toBe(5); clean("no line", await noLine(page));
  });
  for (const a of RULE_ACTIONS.filter(x => x.left === 2)) case_(`never two on the server: the ${a.name} request sent again, and twice at once; without its id as today`, async w => {
    await a.first(w); await until(w.page, () => a.done(w), Boolean); const x = w.writes[0]!, ask = async (body: string) => { const r = await w.kit.ask("/api/admin/leadgen" + x.path, { method: x.method, headers: { "content-type": "application/json" }, body }); return [r.status < 300, JSON.parse(await r.text()).public_id] as const; };
    const id = w.rules().find(r => r.rule_name !== WINTER)!.public_id; expect(x.body + x.path, "the page makes the id itself").toContain(id);
    expect([await ask(x.body), w.rules().length], "again").toEqual([[true, id], 2]);
    const next = id.slice(0, -4) + "ZZZ7"; expect([await Promise.all([ask(x.body.replace(id, next)), ask(x.body.replace(id, next))]), w.rules().length], "twice at once").toEqual([[[true, next], [true, next]], 3]);
    const without = JSON.parse(x.body); for (const k of Object.keys(without)) if (without[k] === id) delete without[k]; await ask(JSON.stringify(without)); await ask(JSON.stringify(without)); expect(w.rules().length, "without an id").toBe(5);
    await ask(x.body.replace(id, "zebra")); expect([w.rules().length, w.rules().some(r => r.public_id === "zebra")], "an id of another form isn't used").toEqual([6, false]);
  });
  case_("case 6: a second Delete of a rule that is gone (404) says nothing, the card goes", async (w, page) => { await w.kit.send("DELETE", "/routing-rules/" + w.rules()[0]!.public_id); await remove(w, WINTER); clean("gone", await noLine(page)); expect(await until(page, async () => (await cards(w)).length, n => !n)).toBe(0); });
  case_("pair 3: another window switched it off meanwhile: Off stays Off", async (w, page) => { await w.kit.send("PATCH", "/routing-rules/" + w.rules()[0]!.public_id, { status: "disabled" }); await item(w, "Enabled", WINTER); await page.waitForTimeout(900); expect(w.rules()[0]!.status).toBe("disabled"); expect((await cards(w))[0]!.state).toBe("Off"); clean("no line", await noLine(page)); });
  case_("pair 4: Edit saved after another window deleted the rule: refused, what was typed stays", async (w, page) => {
    await openEdit(w); await nameIt(page, "Winter two"); const two = await gate(w, 1280); await enter(w, two); await remove(w, WINTER, two); await until(page, () => w.rules().length, n => !n); expect(w.rules().length).toBe(0);
    await save(page); await lineProven("pair 4", page, L.refused); expect([(await form(page)).name, w.rules().length]).toEqual(["Winter two", 0]);
  });
  case_("pair 5, path 7: the list is read again while the window is open: nothing typed is lost", async (w, page) => {
    await addRule(w, { rule_name: "Garden", priority: 2, feed_name: "garden" }); await enter(w); w.hold = true; await item(w, "Enabled", WINTER); await until(page, () => w.held.length, Boolean);
    await openEdit(w, "Garden"); expect((await form(page)).name, "the rule whose window opened").toBe("Garden"); await nameIt(page, "Garden two"); release(w); await page.waitForTimeout(1200); await windowOpen(page); expect((await form(page)).name).toBe("Garden two");
    await save(page); await until(page, () => w.rules().some(r => r.rule_name === "Garden two"), Boolean); expect(w.rules().map(r => [r.rule_name, r.status])).toEqual([[WINTER, "disabled"], ["Garden two", "active"]]);
  });
  case_("path 7: typed while Save runs: one rule, with the name that was sent", async (w, page) => { await typeNew(w); w.hold = true; await save(page); await until(page, () => w.held.length, Boolean); await nameIt(page, "Later").catch(() => {}); release(w); await page.waitForTimeout(900); expect(w.rules().map(r => r.rule_name)).toEqual([WINTER, "Search"]); });
  case_("path 9: what the server cleans is no fault: blanks at the ends of the name", async (w, page) => { await typeNew(w, { name: "  Search  " }); await save(page); await until(page, () => w.rules().length, n => n === 2); clean("path 9", await quiet(w)); expect(w.rules()[1]!.rule_name.trim()).toBe("Search"); expect(await until(page, () => isOpen(page), x => !x), "the window is closed").toBe(false); });
  for (const [what, open, left] of [["New", (w: World) => typeNew(w), 2], ["Edit", (w: World) => openEdit(w), 1]] as const) for (const back of [true, false]) case_(`review, ${what}: two unsure tries with different values${back ? ", then back to the first" : ""}: the store holds what the page says`, async (w, page) => {
    await open(w); for (const n of ["First try", "Second try"]) { await nameIt(page, n); w.answer = { as: "lost", times: 1 }; await save(page); clean(n, await message(page, L.unsure)); }
    if (back) await nameIt(page, "First try"); await save(page); expect(await until(page, () => isOpen(page), x => !x), "the window is closed; the page reads: " + JSON.stringify((await noLine(page)))).toBe(false); await page.waitForTimeout(700);
    const held = w.rules().map(r => r.rule_name); w.names(); expect([held.length, held.includes(back ? "First try" : "Second try")], "stored: " + JSON.stringify(held)).toEqual([left, true]); expect((await cards(w)).map(c => c.name).sort()).toEqual([...held].sort());
  });
  case_("review: the first press on a card after a page was added opens its menu", async (w, page) => { await redraw(page); await openMenu(w, WINTER); expect(await js(page, "T128.menus()")).toBe(1); });
  case_("review: the board drawn again while the rules can't be read keeps the cards", async (w, page) => { w.blind.on = true; w.reads = "500"; await redraw(page); expect((await cards(w)).map(c => c.name)).toEqual([WINTER]); });
  case_("review: Save, the board drawn again, then the answer: no window stays locked, the next New rule is saved", async (w, page) => {
    await typeNew(w); w.hold = true; await save(page); await until(page, () => w.held.length, Boolean); await redraw(page); release(w); expect(await until(page, () => isOpen(page), x => !x), "the window is closed").toBe(false);
    await typeNew(w, { name: "Next" }); await save(page); await until(page, () => w.rules().length, n => n === 3); expect(w.rules().map(r => r.rule_name).sort()).toEqual(["Next", "Search", WINTER]);
  });
  case_("review: Save, the board drawn again, then a refusal: the column says so", async (w, page) => {
    await typeNew(w); w.hold = true; w.answer = { as: "400", times: 1 }; await save(page); await until(page, () => w.held.length, Boolean); await redraw(page); release(w);
    expect(await until(page, async () => (await says(page)).includes(L.refused), Boolean), await there(page)).toBe(true); expect(w.rules().map(r => r.rule_name)).toEqual([WINTER]);
  });
  case_("S0-0564: first Save stalled at the server and written late: the later confirmed one stays; the same request goes first, the draft after it", async (w, page) => {
    await typeNew(w, { name: "Early" }); w.answer = { as: "late", times: 1 }; await save(page); await message(page, L.unsure); await nameIt(page, "Later"); await save(page); expect(await until(page, () => isOpen(page), x => !x), await there(page)).toBe(false);
    expect(w.writes.map(x => x.method)).toEqual(["POST", "POST", "PATCH"]); expect([w.writes[1]!.path, w.writes[1]!.body]).toEqual([w.writes[0]!.path, w.writes[0]!.body]); expect(JSON.parse(w.writes[2]!.body)).toEqual({ rule_name: "Later" });
    for (const go of w.late.splice(0)) await go(); expect(w.rules().map(r => r.rule_name).sort()).toEqual(["Later", WINTER]);
  });
  case_("while an action runs its button is off", async (w, page) => { w.hold = true; await item(w, "Duplicate", WINTER); await until(page, () => w.held.length, Boolean); const off = () => js<boolean>(page, `(() => { const e = document.querySelector("[data-t128-hit]"); return !e || !e.isConnected || !T128.seen(e) || e.disabled || e.getAttribute("aria-disabled") === "true"; })()`), now = await off(); release(w); expect(now).toBe(true); await page.waitForTimeout(700); await openMenu(w, WINTER); });
});
