// T119, the cases S0 decided before the build, and "S0 on these cases". At 1280; at 390 the lines that could break.
import { afterEach, describe, expect, it } from "vitest";
import { field } from "./helpers/t39-stage";
import { LINE, WALK, W03, W38, above, answered, badgeIs, differs, inside, j, js, noForeign, only, openMenu, promise, reply, rows, says, standsIn, standsOut, startWorld, unfoldRow, word, wordsOf, type How, type Which, type World } from "./helpers/dyn-t119-menu";
import { COUNT, SERVER, make } from "./helpers/dyn-t119-reply";
import { picture } from "./helpers/cms-design";

let w: World;
afterEach(async () => { await w?.close(); });
const T = { timeout: 280_000 };
const twin = (start: string) => `T119.twin(T119.bar(T119.rows().find(r => r.words.startsWith(${j(start)}))))`, inList = (t: string) => `T119.add(T119.menu(), "font-size:11.5px", ${j(t)})`;
const words = async () => (await rows(w)).filter(r => ["line", "group", "fold"].includes(r.kind)).map(r => r.words);
/** The sentence in one line inside the menu; whole on the screen, only a finding may end in … with the whole sentence in its title (S0: "sentence cut with …"). */
const oneLine = (t: string, finding = false) => () => js<string[]>(w.page, `(() => { const r = T119.rows().find(r => r.words.startsWith(${j(t)})); if (!r) return ["it isn't there"]; const g = document.createRange(); g.selectNodeContents(r.S); const L = [...g.getClientRects()].filter(q => q.width > 1), m = T119.box(T119.menu()); return new Set(L.map(q => Math.round(q.top))).size > 1 ? ["in several lines"] : r.S.scrollWidth > r.S.clientWidth + 1 && getComputedStyle(r.S).display !== "inline" && !(${finding} && getComputedStyle(r.S).textOverflow === "ellipsis" && r.title.includes(${j(t)})) ? ["cut, title " + r.title] : r.S.scrollWidth <= r.S.clientWidth + 1 && L.some(q => q.right > m.right || q.left < m.left) ? ["past the edge"] : []; })()`);

describe("1280px", () => {
  it("T119 case 1 one check throws inside the server: the line once, the other findings stay, no tick", T, async () => {
    w = await startWorld(1280); await w.open(W38); await openMenu(w); const before = await words(); let hit = 0;
    w.s.hook.gate = q => { if (w.inside.funnel && COUNT.test(q.sql)) { hit++; throw new Error("D1_ERROR: servererror"); } };
    await word(w, "Check again"); await answered(w, 2); w.s.hook.gate = null; expect(hit, "set-up: the count of live funnels ran inside scope=quotes").toBeGreaterThan(0);
    await promise(w, "T119 case 1", "said once", standsIn(w, LINE.crashed), "said twice", twin(LINE.crashed));
    await promise(w, "T119 case 1", "the other findings stay", async () => { const now = await words(); return before.filter(x => !/live funnel/i.test(x) && !now.some(y => y === x || y.replace(/\d+$/, "") === x.replace(/\d+$/, ""))).map(x => "gone: " + x); }, "the folds gone", "T119.rows().filter(r => r.kind === 'fold').forEach(r => T119.set(r.S, 'display', 'none'))");
    expect.soft(await badgeIs(w, "Checks")(), "no tick").toEqual([]); expect.soft(await noForeign(w)()).toEqual([]);
  });

  const HOW: [string, How][] = [["an error 500", "500"], ["no section found, 404", "404"], ["a reply cut in the middle", "cut"], ["a page instead of JSON", "page"]];
  for (const [what, how] of HOW) it(`T119 cases 2 to 6 ${what} from both checks, then from each one`, T, async () => {
    w = await startWorld(1280, { bay: true }); w.fail = () => how; await w.open("One"); await openMenu(w);
    await promise(w, "T119 cases 2 to 6", `${what}: said once`, standsIn(w, LINE.notLoaded), "said twice", twin(LINE.notLoaded));
    await promise(w, "T119 cases 2 to 6", `${what}: no number, no tick`, badgeIs(w, "Checks"), "the tick stands", "T119.say(T119.badge(), 'Checks \\u2713')");
    await promise(w, "T119 cases 2 to 6", `${what}: no word of the server`, noForeign(w), "the server's word", inList("servererror"));
    expect.soft((await words()).filter(x => x !== LINE.notLoaded), "no finding, and never “Nothing to fix here.”").toEqual([]);
    for (const bad of ["own", "funnel"] as Which[]) { w.fail = which => which === bad ? how : null; w.change = only({}); await w.open("One"); await openMenu(w);
      expect.soft(await standsIn(w, LINE.notLoaded)(), `only ${bad} fails`).toEqual([]); expect.soft(await badgeIs(w, "Checks")(), `only ${bad} fails: no tick`).toEqual([]); }
  });
  it("T119 cases 2 to 6 no answer within 15 seconds, at first and after Check again", T, async () => {
    w = await startWorld(1280, { bay: true }); w.change = only({}); w.fail = which => which === "funnel" ? "none" : null; await w.open("One", false); await answered(w, 1, ["own"]); await openMenu(w);
    expect.soft(await standsIn(w, LINE.notLoaded, 0)(), "not before its time").toEqual([]);
    for (let i = 0; i < 38 && (await standsIn(w, LINE.notLoaded)()).length; i++) await w.page.waitForTimeout(500);
    await promise(w, "T119 cases 2 to 6", "no answer: said once", standsIn(w, LINE.notLoaded), "said twice", twin(LINE.notLoaded)); expect.soft(await badgeIs(w, "Checks")(), "no tick").toEqual([]);
    w.fail = null; await word(w, "Check again"); await answered(w, 2, ["funnel"]); expect.soft(await badgeIs(w, "tick")(), "both answered now").toEqual([]); expect.soft(await words(), "nothing found").toEqual([LINE.none]);
  });

  it("T119 Check again keeps the old findings until the answer and ignores a late older one", T, async () => {
    w = await startWorld(1280, { bay: true }); const put = (t: string) => make({ words: t, level: "block", section: w.bay!.one, part: "t_one", key: t });
    w.change = (which, json, n) => only({ funnel: [put(["First answer", "Second answer", "Third answer"][n - 1]!)] })(which, json); await w.open("One"); await openMenu(w);
    w.hold = which => which === "funnel"; await word(w, "Check again"); await word(w, "Check again").catch(() => {}); await w.page.waitForTimeout(900);
    await promise(w, "T119 S0", "the old finding stays while the checks run", standsIn(w, "First answer"), "it is gone", "T119.set(T119.rows().find(r => r.words.startsWith('First answer')).S, 'display', 'none')");
    expect(w.held.length, "set-up: Check again was asked: " + j(w.asked.map(a => [a.which, a.n]))).toBeGreaterThan(0);
    const late = w.held.splice(0).reverse(), last = ["First answer", "Second answer", "Third answer"][late[0]!.n - 1]!; for (const h of late) { h.go(); await w.page.waitForTimeout(700); }
    await promise(w, "T119 S0", "only the newest answer shows", async () => differs("findings", await words(), [last]), "the older answer put over it", `T119.say(T119.rows().find(r => r.words.startsWith("${last}")).S, "First answer")`);
  });

  for (const [n, what, how, line] of [["8", "the section was changed elsewhere", null, LINE.other], ["10", "the save ends in Update failed 500", "500", LINE.unsure], ["S0", "the save's answer got lost", "lost", LINE.unsure]] as const) it(`T119 case ${n} ${what}: said once under Save, not in the list, not counted`, T, async () => {
    w = await startWorld(1280, { bay: true }); await w.open("One"); const id = w.bay!.one, counted = await js<{ text: string }>(w.page, "T119.count()");
    if (!how) await w.s.send("PATCH", `/sections/${id}`, { section_name: "Changed elsewhere" }); else w.save = () => how;
    await field(w.page, "Section name").fill("One more"); await w.page.locator("#lg-section-save").click(); for (let i = 0; i < 40 && (await standsOut(w, line)()).length; i++) await w.page.waitForTimeout(500);
    await picture(w.page, `state-save-${n}`); if (n !== "S0") await promise(w, `T119 case ${n}`, "under Save, once", standsOut(w, line), "said twice", `T119.twin(T119.q("body *").find(e => T119.own(e).includes(${j(line)})))`); expect.soft(await noForeign(w)()).toEqual([]);
    expect.soft((await js<{ text: string }>(w.page, "T119.count()")).text, "Checks as before").toBe(counted.text); await openMenu(w);
    const list = async () => (await words()).filter(x => /changed (in|else)|another window|not confirmed|not saved|update failed|conflict/i.test(x)).map(x => "in the list: " + x);
    await promise(w, `T119 case ${n}`, "not in the list", list, "a row of it", inList(line));
  });

  it("T119 case 11 an older funnel in the way: the sentence with its button under Save, nothing of it in the list", T, async () => {
    w = await startWorld(1280, { older: true, live: true }); await w.open("One"); await exactTitle(w, "31"); await w.page.locator("#lg-section-save").click(); await w.page.waitForTimeout(1500);
    const all = w.page.locator("[data-insp-save-all]"); if (await all.isVisible().catch(() => false)) await all.click(); await w.page.waitForTimeout(2500);
    const under = async () => js<string[]>(w.page, `(() => { const E = T119.q("body *").filter(e => !e.closest("[data-t119=menu]") && /older engine|older version|newer engine/i.test(T119.own(e))); if (E.length !== 1) return [E.length + " sentences about the older engine: " + E.map(T119.own).join(" | ")]; let p = E[0]; for (let i = 0; i < 3 && !T119.q("button, a", p).length; i++) p = p.parentElement; return T119.q("button, a", p).length ? [] : ["no button beside it"]; })()`);
    await promise(w, "T119 case 11", "the full sentence and its button under Save", under, "said twice", `T119.twin(T119.q("body *").find(e => /older engine|older version|newer engine/i.test(T119.own(e))))`);
    await openMenu(w); await promise(w, "T119 case 11", "not in the list", async () => (await words()).filter(x => /older engine|not saved/i.test(x)).map(x => "in the list: " + x), "a row of it", inList(LINE.older));
  });

  it("T119 S0 equal only when section, part, rule, words, key and Fix are the same", T, async () => {
    w = await startWorld(1280, { bay: true }); const a = { words: "The text uses {{nobody}}", level: "block" as const, section: w.bay!.one, part: "t_one", key: "k", rule: "r" };
    w.change = only({ funnel: [a, a, { ...a, part: "h_one" }, { ...a, rule: "r2" }, { ...a, key: "k2" }, { ...a, words: "Another sentence" }].map(make) }); await w.open("One"); await openMenu(w);
    await promise(w, "T119 S0", "five lines", async () => differs("lines", above(await rows(w)).length, 5), "a sixth", twin("Another sentence")); expect.soft(await badgeIs(w, "Checks (5)")()).toEqual([]);
  });
});

for (const width of [1280, 390]) describe(`${width}px`, () => {
  for (const [n, server, line] of [["12", SERVER.email, LINE.email], ["13", SERVER.waiting, LINE.waiting], ["15", SERVER.gone, LINE.gone]] as const) it(`T119 case ${n} ${width} the row says: ${line}`, T, async () => {
    w = await startWorld(width, { bay: true }); w.change = only({ funnel: [make({ words: server, level: "block", section: w.bay!.one, part: "t_one", key: "k" })] }); await w.open("One"); await openMenu(w);
    await promise(w, `T119 case ${n}`, "the approved words, once", standsIn(w, line), "the server's words", `T119.say(T119.rows().find(r => r.words.startsWith(${j(line)})).S, ${j(server)})`);
    await promise(w, `T119 case ${n}`, "in one line", oneLine(line, true), "in two lines", `(() => { const e = T119.rows().find(r => r.words.startsWith(${j(line)})).S; T119.set(e, "display", "block"); T119.set(e, "white-space", "normal"); T119.set(e, "max-width", "70px"); })()`);
    const L = above(await rows(w)); expect.soft([L.length, L[0]?.fix, /t_one/.test(L[0]?.to ?? "")], "one row that keeps its Fix").toEqual([1, 1, true]); expect.soft(await badgeIs(w, "Checks (1)")()).toEqual([]);
  });
  it(`T119 case 14 ${width} "Old finding on a live funnel" is said once as a head, not in each row`, T, async () => {
    w = await startWorld(width, { bay: true }); w.change = only({ funnel: ["The first text is empty", "The second text is empty"].map((t, i) => make({ words: SERVER.old + t, section: w.bay!.one, part: "t_one", key: "k" + i })) }); await w.open("One"); await openMenu(w);
    const once = async () => { const R = await rows(w), h = R.filter(r => /^old findings?\b/i.test(r.words)); return [...differs("heads", h.length, 1), ...h.filter(r => r.fix).map(r => "a row begins with it: " + r.words), ...["The first text is empty", "The second text is empty"].filter(t => R.filter(r => r.words === t && r.fix === 1).length !== 1).map(t => "no row of its own: " + t)]; };
    await promise(w, "T119 case 14", "once, as a head", once, "in the row again", `T119.say(T119.rows().find(r => r.words === "The first text is empty").S, ${j(SERVER.old + "The first text is empty")})`);
  });
  it(`T119 Save with Checks open ${width}: not taken, the menu closes, the line under the bar is seen whole, the focus stays on Save`, T, async () => {
    w = await startWorld(width, { bay: true }); await w.open("One"); await w.s.send("PATCH", `/sections/${w.bay!.one}`, { section_name: "Changed elsewhere" });
    await field(w.page, "Section name").fill("One more"); await openMenu(w); await w.page.locator("#lg-section-save").click();
    for (let i = 0; i < 30 && (await standsOut(w, LINE.other)()).length; i++) await w.page.waitForTimeout(500); await w.page.waitForTimeout(400); await picture(w.page, "state-save-menu-open");
    const e = `T119.q("body *").find(e => !e.closest("[data-t119=menu]") && T119.own(e).includes(${j(LINE.other)}))`;
    const seen = () => js<string[]>(w.page, `(() => { const e = ${e}; if (!e) return ["the line isn't there"]; const out = [], bar = document.querySelector("#lg-section-save").closest(".studio-topbar").getBoundingClientRect(), g = document.createRange(); g.selectNodeContents(e); const L = [...g.getClientRects()].filter(q => q.width > 1);
      if (e.scrollWidth > e.clientWidth + 1 && getComputedStyle(e).display !== "inline") out.push("cut"); for (const q of L) { if (q.top < bar.bottom - 1) out.push("over the bar by " + Math.round(bar.bottom - q.top) + " px"); if (q.left < 0 || q.right > innerWidth || q.bottom > innerHeight) out.push("past the window");
        for (let k = 0; k <= 10; k++) { const t = document.elementFromPoint(q.left + 1 + (q.width - 2) * k / 10, q.top + q.height / 2); if (!t || !(e.contains(t) || t.contains(e))) { out.push("covered by " + (t ? T119.text(t).slice(0, 40) || t.tagName : "nothing")); break; } } } return out; })()`);
    const focus = () => js<string[]>(w.page, `document.activeElement === document.querySelector("#lg-section-save") ? [] : ["the focus stands on " + (T119.text(document.activeElement).slice(0, 30) || document.activeElement.tagName)]`);
    await promise(w, "T119 Save, Checks open", "the line is seen whole under the bar", seen, "a sheet over it", `(() => { const r = T119.box(${e}); T119.add(document.body, "position:fixed;z-index:2147483647;background:#fff;height:40px;width:120px;left:" + r.left + "px;top:" + (r.top - 5) + "px", "Sheet"); })()`);
    await promise(w, "T119 Save, Checks open", "the focus stays on Save", focus, "the focus lost", async () => { await js(w.page, "document.activeElement.blur()"); }, async () => { await js(w.page, `document.querySelector("#lg-section-save").focus()`); });
    await promise(w, "T119 Save, Checks open", "the menu is closed", async () => await js<boolean>(w.page, "!!T119.menu()") ? ["the menu stands open" + ((await seen()).map(x => ", the line is " + x).join("") || ", beside the line")] : [], "the menu left open", () => openMenu(w));
  });
  it(`T119 Checks opened under the red line ${width}: the menu stands whole under it, tabs, Expand and Close can be pressed`, T, async () => {
    w = await startWorld(width, { bay: true }); await w.open("One"); await field(w.page, "Section name").fill(""); await w.page.locator("#lg-section-save").click(); await w.page.waitForTimeout(1200);
    expect(await standsOut(w, LINE.noName)(), "set-up: the red line").toEqual([]); await openMenu(w); await picture(w.page, "state-line-and-menu");
    const free = () => js<string[]>(w.page, `(() => { const e = T119.q("body *").find(e => !e.closest("[data-t119=menu]") && T119.own(e).includes(${j(LINE.noName)})); if (!e) return ["the line is gone"]; const l = T119.box(e.closest("[role=alert], [role=status], .alert") || e), m = T119.box(T119.menu()), out = []; if (m.top < l.bottom - 1) out.push("the menu begins " + Math.round(l.bottom - m.top) + " px above the line's lower edge"); if (m.bottom > innerHeight + 1 || m.left < 0 || m.right > innerWidth) out.push("past the window");
      for (const t of ["Mapping", "Check", "Design", "Expand", "Close"]) { const x = T119.word(t); if (!x) { out.push(t + " isn't there"); continue; } const r = T119.box(x), h = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); if (!h || !(x.contains(h) || h.contains(x) && T119.menu().contains(h))) out.push(t + " is covered"); } return out; })()`);
    await promise(w, "T119 line and menu", "the menu whole under the line", free, "the menu drawn over the line", "T119.set(T119.menu(), 'transform', 'translateY(-60px)')");
  });
  it(`T119 cases 1 and 2 ${width} the two lines stand whole in one line; nothing found says so`, T, async () => {
    w = await startWorld(width, { bay: true }); w.change = only({}); await w.open("One"); await openMenu(w);
    await promise(w, "T119 menu", "nothing found", async () => differs("lines", await words(), [LINE.none]), "nothing said", "T119.rows().filter(r => r.kind === 'line').forEach(r => T119.set(r.S, 'display', 'none'))");
    w.fail = () => "500"; await word(w, "Check again"); await answered(w, 2); await promise(w, "T119 case 2", "whole in one line", oneLine(LINE.notLoaded), "in two lines", `(() => { const e = T119.rows().find(r => r.words.startsWith("Checks not")).S; T119.set(e, "display", "block"); T119.set(e, "white-space", "normal"); T119.set(e, "max-width", "70px"); })()`);
  });
});

/** The Title's exact size: the Title picked, Style, Exact size. */
async function exactTitle(w: World, px: string) {
  await w.page.evaluate("document.querySelector('[data-outline-qid=\"h_one\"] [data-outline-row]')?.click()"); await w.page.waitForTimeout(400); await w.page.locator('[data-insp-tab-btn]:visible').filter({ hasText: /^Style$/ }).first().click();
  const box = w.page.locator('[data-insp-control*="exact-size"] input:visible').first(); await box.fill(px); await box.press("Tab");
}
void [WALK, W03, inside, reply, says, unfoldRow, wordsOf];
