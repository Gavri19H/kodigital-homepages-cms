// T125 rows 7 to 10, the cases 2, 6, 12, 15 and THE SAVE PATHS: every request these screens send, every way it can end. In a table
// what is wrong is collected, so one bad path doesn't hide the next.
import { firstStep } from "./helpers/t127-progress-step";
import { describe, expect, it } from "vitest";
import { ALL_VERSIONS, FOREIGN, FUNNEL_ACTIONS, L, LIST_ACTIONS, SUMMER, abTest, applied, apply, cancel, choices, choose, clean, enter, go, inWorld, isOpen, js, lineProven, lines, message, named, openAB, openApply, openList, openNew, openRename, plantText, press, proven, says, switching, toSwitch, typeName, undo, until, type Action, type Options, type Reply, type World } from "./helpers/dyn-t125-page";

const T = { timeout: 90_000 };
const fitted = (w: World) => js<string[]>(w.page, `(() => { const d = T125.dialog(); if (!d) return ["no dialog"]; const r = T125.box(d), n = T125.mains(d).length; return [r.left < 0 || r.top < 0 || r.right > innerWidth + 1 || r.bottom > innerHeight + 1 ? "the dialog leaves the window" : "", n > 1 ? n + " main buttons" : ""].filter(Boolean); })()`);
const others = async (w: World) => (await choices(w)).map(c => c.name).filter(n => n && !n.startsWith(ALL_VERSIONS) && !w.names.some(t => n.includes(t)));
for (const width of [1280, 390]) describe(`${width}px rows`, () => {
  for (const [what, open] of [["New template", openNew], ["Apply", openApply], ["A/B templates", openAB]] as const) it(`T125.1 row 7 ${width}: ${what} fits, one main button at most; changed and cancelled nothing is stored or asked`, T, () => inWorld(width, {}, async (w, page) => {
    await open(w); await proven(`row 7 ${what} ${width}`, () => fitted(w), "two more main buttons", () => js(page, `for (let i = 0; i < 2; i++) { const b = document.createElement("button"); b.textContent = "Go"; b.style.cssText = "background:rgb(27, 58, 92)"; T125.dialog().append(b); }`));
    await enter(w); await open(w); if (what === "New template") await typeName(w, "Autumn"); else { const o = what === "Apply" ? await others(w) : []; if (o[0]) await choose(w, o[0]); await choose(w, SUMMER); }
    if (await switching(w)) await press(page, /^Back$/, "T125.dialog()"); await cancel(w); expect(await isOpen(w)).toBe(false); await enter(w); expect([w.writes, w.asked]).toEqual([[], []]);
  }));
  it(`T125.1 rows 8, 9 and 10 ${width}: dry run for the whole funnel, Before you switch, Back, Cancel, reload on Phone`, T, () => inWorld(width, {}, async (w, page) => {
    const before = JSON.stringify(w.row()); await toSwitch(w); const last = w.dry.at(-1)!; expect(last?.path, "the whole funnel").toContain(w.funnel); expect(last.path + last.body, "no version is named").not.toMatch(new RegExp(w.variant + "|variant"));
    await proven(`row 8 ${width}`, async () => [...await fitted(w), ...(await js<string>(page, "T125.text(T125.dialog())")).includes(SUMMER) ? [] : ["Before you switch doesn't name Summer"]], "Summer taken out", () => js(page, `for (const e of T125.walk(T125.dialog())) for (const n of e.childNodes) if (n.nodeType === 3) n.data = n.data.replace(/Summer/g, "It")`));
    await press(page, /^Back$/, "T125.dialog()"); await page.waitForTimeout(300); expect(await switching(w)).toBe(false); expect(await js<string>(page, "T125.text(T125.dialog())"), "the choices again").toMatch(/Centered card/);
    await cancel(w); await press(page, /^Desktop$/, "T125.bar()"); await enter(w); expect([w.writes, w.asked, JSON.stringify(w.row())]).toEqual([[], [], before]); expect(await js(page, `T125.navy(T125.press("Phone", T125.bar())[0])`), "Phone after the reload").toBe(true);
  }));
  it(`T125.1 case 12 and pair 6 ${width}: Thick against Thin: Apply lost, reload, Undo lost, reload: the old values stand`, T, () => inWorld(width, { thick: true }, async (w, page) => {
    const old = w.row(); w.answer = { to: /./, as: "lost", times: 1 }; await apply(w); await lineProven(`case 12 Apply ${width}`, page, L.applyLost); expect(applied(w), "it was stored").toBe(true);
    await enter(w); w.answer = { to: /./, as: "lost", times: 1 }; await undo(w); await lineProven(`case 12 Undo ${width}`, page, L.undoLost); await enter(w); const now = w.row(); expect([now.template, now.frame, now.theme?.looks]).toEqual([old.template, old.frame, old.theme?.looks]);
  }));
});
describe("1280px in between", () => {
  const case_ = (name: string, o: Options, run: (w: World, page: World["page"]) => Promise<void>) => it("T125.1 " + name, T, () => inWorld(1280, o, run));
  case_("pair 5: Cancel while the dry run is on its way: nothing opens later", {}, async (w, page) => { await openApply(w); w.hold = /^DRY/; await choose(w, ALL_VERSIONS); await choose(w, SUMMER); expect(await until(page, () => w.held.length, Boolean), "a dry run").toBeGreaterThan(0); await cancel(w); w.hold = null; for (const h of w.held.splice(0)) h.go(); await page.waitForTimeout(900); expect([await isOpen(w), w.writes]).toEqual([false, []]); });
  case_("case 6: version B without a running test", { versionB: true }, async (w, page) => { await openAB(w); if (!(await says(page)).includes(L.two)) { await choose(w, SUMMER); await go(w); } await lineProven("case 6 B", page, L.two); });
  case_("case 15: Apply answered with 409", {}, async (w, page) => { await toSwitch(w); w.answer = { to: /./, as: "409", times: 1 }; await go(w); await lineProven("case 15 Apply", page, L.older); expect(applied(w)).toBe(false); });
  case_("case 15: Undo answered with 409", { thick: true }, async (w, page) => { await apply(w); await until(page, () => applied(w), Boolean); w.answer = { to: /./, as: "409", times: 1 }; await undo(w); await lineProven("case 15 Undo", page, L.older); });
  case_("case 15: A/B answered with 409", {}, async (w, page) => { w.answer = { to: /./, as: "409", times: 1 }; await abTest(w); await lineProven("case 15 A/B", page, L.older); });
  case_("path 5: another window saved after Before you switch: nothing is overwritten", {}, async (w, page) => { await toSwitch(w); await w.kit.send("PUT", `/funnels/${w.funnel}/theme`, { looks: { headline: { "text.size": 47 } } }); await go(w); await lineProven("path 5 Apply", page, L.other); expect(applied(w)).toBe(false); });
  case_("case 2: 15 seconds without an answer", {}, async (w, page) => { w.answer = { to: /./, as: "silence", times: 1 }; await LIST_ACTIONS[0]!.first(w); clean("silence", await message(page, L.unsure, 22_000)); });
  case_("path 7: typed while New template runs", {}, async (w, page) => { await openNew(w); await typeName(w, "Autumn"); w.hold = /^POST/; await go(w); await until(page, () => w.held.length, Boolean); await typeName(w, "Later").catch(() => {}); w.hold = null; for (const h of w.held.splice(0)) h.go(); await page.waitForTimeout(900); expect([named(w, "Autumn"), named(w, "Later")]).toEqual([1, 0]); });
  case_("S0-0560: another funnel with an unsaved change: the open one stays, Stay keeps the draft, after a reload the other opens", { second: true }, async (w, page) => {
    const LINE = "Your changes here are not saved.", list = page.locator("select").filter({ has: page.locator("option", { hasText: "Second way" }) }).locator("visible=true").first(), told = () => js<number>(page, `T125.at(${JSON.stringify(LINE)}).length`), pick = async () => { await list.selectOption(await list.locator("option", { hasText: "Second way" }).getAttribute("value")); await page.waitForTimeout(400); };
    const open = await list.inputValue(), box = async (text: string) => { await (await firstStep(page)).name.fill(text); await page.waitForTimeout(500); };
    await box("Begin"); await pick(); expect([await list.inputValue(), await told(), w.writes]).toEqual([open, 1, []]);
    // T325.2 asks before discarding the current funnel's changes.
    await page.getByRole("dialog", {name:"Leave without saving?"}).getByRole("button", {name:"Stay"}).click();
    await box("Begins"); expect(await told(), "gone with the next change").toBe(0);
    await enter(w); await pick(); expect([await list.inputValue() === open, await told()]).toEqual([false, 0]);
  });
  for (const [what, act] of [["Apply", apply], ["A/B", abTest]] as const) case_(`${what} stored while something typed is unsaved, then Stay: the window is gone and Save works`, {}, async (w, page) => {
    await (await firstStep(page)).name.fill("Begin"); await until(page, () => js<boolean>(page, "T125.dot()"), Boolean, 3000);
    const asked: string[] = []; page.removeAllListeners("dialog"); page.on("dialog", d => { asked.push(d.type()); d.dismiss().catch(() => {}); });
    await act(w); expect(await until(page, () => asked.length, Boolean, 8000), "leaving is asked").toBeGreaterThan(0); await page.waitForTimeout(500);
    // The applied template draws a Thin bar, which has no steps: the panel says so at once. With Named steps back, the typed name is still there.
    const style = page.locator('[data-insp-control="theme-progress/style/style"] [data-progress-list]:visible').first();
    expect(await style.inputValue(), "the style that is stored now").toBe(what === "Apply" ? "Thin bar" : "Named steps");
    if (what === "Apply") await style.selectOption("Named steps");
    expect([await isOpen(w), (await (await firstStep(page)).name.inputValue()) === "Begin"]).toEqual([false, true]);
    w.writes.length = 0; await press(page, /^Save$/); expect(await until(page, () => w.writes.some(x => /progress/.test(x.path) && x.body.includes("Begin")), Boolean, 8000), JSON.stringify(w.writes.map(x => x.path))).toBe(true);
  });
  case_("case 15: a refused Undo can be pressed again", { thick: true }, async (w, page) => { await apply(w); await until(page, () => applied(w), Boolean); await page.waitForTimeout(500); w.answer = { to: /./, as: "409", times: 1 }; await undo(w); clean("refused", await message(page, L.older)); await undo(w); expect(await until(page, () => !applied(w), Boolean, 8000)).toBe(true); });
  case_("case 5: the line goes once the reading works again", {}, async (w, page) => { w.reads = "500"; await page.reload({ waitUntil: "domcontentloaded" }); clean("told", await message(page, L.notLoaded, 12000)); w.reads = null; await press(page, /^Settings$/); await press(page, /^Layout$/); expect(await until(page, async () => (await says(page)).includes(L.notLoaded), x => !x)).toBe(false); });
  for (const [what, open] of [["New template", openNew], ["Rename", openRename]] as const) case_(`path 9 ${what}: blanks at the ends, the answer lost: ${what === "Rename" ? "told, sent again, done" : "recognised"}, no line`, {}, async (w, page) => {
    await open(w); await typeName(w, "  Autumn  "); w.answer = { to: /./, as: "lost", times: 1 }; await go(w); expect(await until(page, () => named(w, "Autumn"), Boolean)).toBe(1);
    if (what === "Rename") { clean("path 9 told", await message(page, L.unsure)); await go(w); } await page.waitForTimeout(1200); clean("path 9", (await says(page)).filter(t => Object.values(L).includes(t))); expect(named(w, "Autumn")).toBe(1);
  });
});

const lineOf = async (w: World) => { await w.page.waitForTimeout(900); return (await says(w.page)).filter(t => Object.values(L).includes(t) || FOREIGN.test(t)).map(t => "a line though it is stored: " + t.slice(0, 120)); };
const send = (w: World, a: Action, as: Reply) => { w.answer = { to: /./, as, times: 1 }; return a.first(w); };
const stored = async (w: World, a: Action) => [await until(w.page, () => a.done(w), Boolean) ? "" : "it isn't stored", !a.most || a.most(w) ? "" : "it was made twice"].filter(Boolean);
const PATHS: [string, (w: World, a: Action) => Promise<string[]>][] = [
  ...(["400", "empty", "unreadable"] as Reply[]).map((as): [string, (w: World, a: Action) => Promise<string[]>] => ["1 refused: " + as, async (w, a) => { await send(w, a, as); return message(w.page, L.refused); }]),
  ["1 broken-off body, stored", async (w, a) => { await send(w, a, "cut"); return [...await stored(w, a), ...a.knows && !a.resend ? await lineOf(w) : await message(w.page, a.unsure)]; }],
  ["2 503", async (w, a) => { await send(w, a, "503"); return message(w.page, a.unsure); }],
  ["3 lost, stored", async (w, a) => { await send(w, a, "lost"); return [...await stored(w, a), ...a.knows && !a.resend ? await lineOf(w) : await message(w.page, a.unsure), ...w.writes.length === 1 ? [] : [w.writes.length + " writes"]]; }],
  ["3, 4, 8 lost, not stored; again refused; then an ordinary one", async (w, a) => { await send(w, a, "dropped"); const out = await message(w.page, a.unsure); w.answer = { to: /./, as: "400", times: 1 }; await a.again(w); await w.page.waitForTimeout(900); out.push(...await message(w.page, !a.knows && (await says(w.page)).includes(a.unsure) ? a.unsure : L.refused)); await a.again(w); return [...out, ...await stored(w, a), ...await lineOf(w)]; }],
  ["6 pressed twice at once", async (w, a) => { w.hold = /^(?!DRY|DRAWING)/; await a.first(w); await until(w.page, () => w.held.length, Boolean); await w.page.locator("[data-t125-hit]").click({ force: true, timeout: 800 }).catch(() => {}); w.hold = null; for (const h of w.held.splice(0)) h.go(); return [...await stored(w, a), ...w.writes.length === 1 ? [] : [w.writes.length + " writes"], ...await lineOf(w)]; }],
  ["10 stored, the list can't be read again", async (w, a) => { if (!a.knows) return []; await openList(w); w.reads = "500"; await a.first(w); const out = [...await stored(w, a), ...await message(w.page, L.notLoaded)]; await openList(w); return [...out, ...(await lines(w)).filter(r => r.none).map(r => r.name + " left the list")]; }],
];
for (const [group, list] of [["list", LIST_ACTIONS], ["funnel", FUNNEL_ACTIONS]] as const) describe(`1280px paths ${group}`, () => { for (const a of list) it(`T125.1 save paths, case 2, 6, 12: ${a.name}`, { timeout: 240_000 }, async () => {
  // Undo is offered where the template took something of one's own away: the Thick bar.
  const wrong: string[] = [], world: Options = a.name === "Undo" ? { thick: true } : {};
  for (const [name, run] of PATHS) await inWorld(1280, world, async w => { if (a.name === "Undo") { await apply(w); await until(w.page, () => applied(w), Boolean); await w.page.waitForTimeout(500); w.writes.length = 0; } wrong.push(...(await run(w, a)).map(x => `(${name}) ${x}`)); }).catch(e => { wrong.push(`(${name}) ${(e as Error).message.split("\n")[0]!.slice(0, 240)}`); });
  expect(wrong, wrong.join("\n")).toEqual([]);
  await inWorld(1280, world, async (w, page) => { if (a.name === "Undo") { await apply(w); await until(page, () => applied(w), Boolean); await page.waitForTimeout(500); } await send(w, a, "400"); await proven(`save paths ${a.name}`, () => message(page, L.refused), "a word of the server beside it", () => plantText(page, "zebra_internal")); });
}); });
