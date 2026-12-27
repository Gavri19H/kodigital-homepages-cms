// T119.1 The number on Checks: this screen's blocks and errors, each once. Six rows, from the page of the task only.
import { afterEach, describe, expect, it } from "vitest";
import { field } from "./helpers/t39-stage";
import { BAD, LINE, above, answered, badge, badgeIs, differs, inside, j, js, levelOf, only, openMenu, pick, promise, reply, rows, same, standsOut, startWorld, stops, unfoldRow, withRows, rowsOf, type Obj, type World } from "./helpers/dyn-t119-menu";
import { make } from "./helpers/dyn-t119-reply";
import { picture } from "./helpers/cms-design";

let w: World;
afterEach(async () => { await w?.close(); });
const T = { timeout: 280_000 };
const twiceOnBay = (which: string, json: Obj) => which === "funnel" ? withRows(json, rowsOf(json).flatMap(r => [r, { ...r }])) : json;
const parts = (L: Obj[]): Obj[] => L.flatMap(c => [c, ...parts([...(c.children ?? []), ...(c.items ?? []).filter((x: Obj) => x?.type)])]);
/** The first Text, also inside other parts; without one the first question. */
function firstText(section: string): string {
  const L = parts(w.s.stored(section)), t = L.find(c => c.type === "TextBlock") ?? L.find(c => c.question_key || c.internal_field || c.answer_type) ?? L.find(c => !/headline|Continue|Visual/i.test(c.type));
  return String((t ?? L[0])!.question_id);
}
const names = Array.from({ length: 43 }, (_, i) => `Walk ${String(i + 1).padStart(2, "0")} `);
const plus = "(() => { const b = T119.badge(); T119.say(b, 'Checks (7)'); })()";

async function screens(L: string[]) {
  const wrong: string[] = [];
  for (const start of L) {
    const name = Object.keys(w.sections).find(n => n.startsWith(start)); if (!name) { wrong.push(`${start} isn't in the fixture`); continue; }
    try {
      await w.open(name);
      const n = new Set(reply(w, "own").filter(stops).map(same)).size, want = n ? `Checks (${n})` : "Checks"; // Walk's own check knows only warnings: none of them counts, all of them take the tick away
      if (reply(w, "funnel").some(stops)) wrong.push(`${name}: set-up, the funnel has a block: ${j(reply(w, "funnel").filter(stops)[0])}`);
      if (!reply(w, "funnel").some(r => /warn/i.test(levelOf(r)))) wrong.push(`${name}: set-up, the funnel has no warning: ${j(reply(w, "funnel")[0] ?? null)}`);
      wrong.push(...(await badgeIs(w, want)()).map(x => `${name}, before: ${x}`));
      await pick(w, firstText(w.sections[name][0])); await w.page.waitForTimeout(200);
      wrong.push(...(await badgeIs(w, want)()).map(x => `${name}, a part picked: ${x}`));
    } catch (e) { wrong.push(`${name}: ${(e as Error).message.slice(0, 260)}`); }
  }
  return wrong;
}
describe("1280px", () => {
  for (let g = 0; g < 4; g++) it(`T119.1 row 1 1280 Walk ${g * 11 + 1} to ${Math.min(43, g * 11 + 11)}: no number for warnings and for the rest of the funnel, before and after a pick`, T, async () => {
    w = await startWorld(1280); { const bad = await screens(names.slice(g * 11, g * 11 + 11)); expect.soft(bad, j(bad).slice(0, 4000)).toEqual([]); }
    await promise(w, "T119.1 row 1", "the number", badgeIs(w, "Checks"), "the whole funnel counted", plus);
  });
});
describe("390px", () => {
  it("T119.1 row 1 390 Walk 01, 03, 16, 37 and 38", T, async () => {
    w = await startWorld(390); { const bad = await screens(["Walk 01 ", "Walk 03 ", "Walk 16 ", "Walk 37 ", "Walk 38 "]); expect.soft(bad, j(bad).slice(0, 4000)).toEqual([]); }
    await promise(w, "T119.1 row 1", "the number", badgeIs(w, "Checks"), "the whole funnel counted", plus);
  });
});
for (const width of [1280, 390]) describe(`${width}px`, () => {
  it(`T119.1 row 1 ${width} the tick: only when both answered without a block, error or warning; what is there twice counts once`, T, async () => {
    w = await startWorld(width, { bay: true }); const one = w.bay!.one, block = (key: string, words = "The text uses {{nobody}}"): Obj => make({ words, level: "block", key, section: one, part: "t_one" });
    const is = async (what: string, change: World["change"], want: string) => { w.change = change; await w.open("One"); expect.soft(await badgeIs(w, want)(), what).toEqual([]); };
    await is("nothing found", only({}), "tick");
    await is("a pass beside the tick", only({ funnel: [make({ words: "All prices are right", level: "pass", section: one })] }), "tick");
    await is("a warning of this screen", only({ funnel: [make({ words: "The picture is large", section: one, part: "t_one" })] }), "Checks");
    await is("a warning of the rest", only({ funnel: [make({ words: "The picture is large", section: w.bay!.two, part: "t_two" })] }), "Checks");
    await is("a block of the rest", only({ funnel: [make({ words: "The text uses {{nobody}}", level: "block", section: w.bay!.two, part: "t_two" })] }), "Checks");
    await is("the same block three times and one with another key", only({ funnel: [block("a"), block("a"), block("a"), block("b")] }), "Checks (2)");
    w.hold = which => which === "funnel"; w.change = only({}); await w.open("One", false); await answered(w, 1, ["own"]);
    expect.soft(await badgeIs(w, "Checks")(), "one check hasn't answered yet: no tick").toEqual([]);
    w.hold = null; for (const h of w.held.splice(0)) h.go(); await answered(w); expect.soft(await badgeIs(w, "tick")(), "now both have").toEqual([]);
    await promise(w, "T119.1 row 1", "the tick", badgeIs(w, "tick"), "a warning with a number", "T119.say(T119.badge(), 'Checks (1)'); T119.q('svg', T119.badge()).forEach(e => T119.set(e, 'display', 'none'))");
  });

  it(`T119.1 rows 1 and 2 ${width} Bay's One: Checks (1), before and after a pick; Bay (1) holds Two's block and its Fix`, T, async () => {
    w = await startWorld(width, { bay: true }); w.change = twiceOnBay; await w.open("One");
    expect(reply(w, "funnel").filter(stops).length, "set-up: the server finds both texts, sent twice: " + j(reply(w, "funnel")).slice(0, 900)).toBeGreaterThanOrEqual(4);
    await promise(w, "T119.1 row 1", "One before a pick", badgeIs(w, "Checks (1)"), "both screens counted", "T119.say(T119.badge(), 'Checks (2)')");
    await pick(w, "t_one"); expect.soft(await badgeIs(w, "Checks (1)")(), "with its Text picked").toEqual([]);
    await w.page.reload({ waitUntil: "domcontentloaded" }); await answered(w, 2); await openMenu(w);
    expect.soft(await badgeIs(w, "Checks (1)")(), "after a reload").toEqual([]);
    const own = async () => { const L = above(await rows(w)).filter(r => /nobody/.test(r.words)); return differs("One's own blocks above the folds", L.map(r => r.fix), [1]); };
    await promise(w, "T119.1 row 2", "One's block stands once above", own, "One's block twice", "T119.twin(T119.bar(T119.rows().find(r => /nobody/.test(r.words))))");
    const fold = async () => { const F = (await rows(w)).filter(r => r.kind === "fold").map(r => [r.name, r.n]); return differs("folds", F, [["Bay", 1]]); };
    await promise(w, "T119.1 row 2", "one fold: Bay with 1", fold, "the fold counts both", "T119.say(T119.rows().find(r => r.kind === 'fold').S, 'Bay \\u00b7 2')");
    expect.soft(inside(await rows(w), "Bay"), "closed as it opens").toEqual([]);
    expect.soft(await unfoldRow(w, "fold", "Bay"), "Bay unfolds").toBe(true);
    const two = async () => { const L = inside(await rows(w), "Bay"), out = differs("lines in Bay with their Fix", L.map(r => r.fix), [1]); if (out.length) return out;
      if (!/nobody/.test(L[0]!.words)) out.push("not Two's block: " + L[0]!.words); for (const x of [w.bay!.two, "t_two", w.bay!.id]) if (!L[0]!.to.includes(x)) out.push(`Fix doesn't name ${x}: ${L[0]!.to}`); if (!/content/i.test(L[0]!.to)) out.push("Fix doesn't lead to Content: " + L[0]!.to); return out; };
    await promise(w, "T119.1 row 2", "Fix points to Two's Text", two, "Fix points to One", `(() => { const e = T119.rows().filter(r => r.F).at(-1).F; for (const a of [...e.attributes]) e.setAttribute(a.name, a.value.replaceAll(${j(w.bay!.two)}, ${j(w.bay!.one)})); })()`, () => w.page.reload());
  });

  it(`T119.1 rows 3 and 4 ${width} an empty name is refused and counts once; named First it is stored`, T, async () => {
    w = await startWorld(width, { bay: true }); w.change = twiceOnBay; await w.open("One");
    const name = () => (w.s.db.prepare("SELECT section_name AS n FROM leadgen_sections WHERE public_id = ?").get(w.bay!.one) as Obj).n as string;
    const box = field(w.page, "Section name"); await box.fill(""); await w.page.locator("#lg-section-save").click();
    const nameAndText = badgeIs(w, "Checks (2)");
    await answered(w, 2, ["own"], nameAndText);
    await promise(w, "T119.1 row 3", "One stays stored", async () => differs("stored name", name(), "One"), "a store that takes the empty name", async () => { w.s.db.prepare("UPDATE leadgen_sections SET section_name = '' WHERE public_id = ?").run(w.bay!.one); }, async () => { w.s.db.prepare("UPDATE leadgen_sections SET section_name = 'One' WHERE public_id = ?").run(w.bay!.one); });
    await promise(w, "T119.1 row 3", "the name and the text count", nameAndText, "only the text counted", "T119.say(T119.badge(), 'Checks (1)')");
    const line = `T119.q("body *").find(e => T119.own(e).includes(${j(LINE.noName)}))`;
    await promise(w, "T119.1 row 3", "the sentence once", standsOut(w, LINE.noName), "said twice", `T119.twin(${line})`);
    const under = async () => js<string[]>(w.page, `(() => { const e = ${line}, s = document.querySelector("#lg-section-save"); if (!e) return ["no sentence"]; const a = e.getBoundingClientRect(), b = s.getBoundingClientRect(); return a.top >= b.bottom - 1 && a.top - b.bottom < 60 ? [] : ["the sentence stands " + Math.round(a.top - b.bottom) + " px under Save"]; })()`);
    await promise(w, "T119.1 row 3", "it stands under the bar", under, "the sentence at the foot", `(() => { const e = ${line}; T119.set(e, "position", "fixed"); T119.set(e, "top", "700px"); })()`);
    await picture(w.page, "state-no-name"); await openMenu(w); await picture(w.page, "state-no-name-menu"); 
    await promise(w, "T119.1 row 3", "one row of it in the list, with its Fix", async () => differs("rows", above(await rows(w)).filter(r => r.words.includes(LINE.noName)).map(r => r.fix), [1]), "the row twice", `T119.twin(T119.bar(T119.rows().find(r => r.words.includes(${j(LINE.noName)}))))`);
    await w.page.keyboard.press("Escape"); if (await js(w.page, "!!T119.menu()")) await js(w.page, "T119.word('Close')?.click()");
    await box.fill("First");
    await Promise.all([
      // Editing can start checks in the old document. Count only requests from the new one.
      w.page.waitForEvent("framenavigated", frame => frame === w.page.mainFrame()).then(() => { w.asked.length = 0; }),
      w.page.waitForEvent("domcontentloaded"),
      w.page.locator("#lg-section-save").click(),
    ]);
    const textOnly = badgeIs(w, "Checks (1)");
    await answered(w, 1, ["own", "funnel"], textOnly);
    await promise(w, "T119.1 row 4", "First is stored", async () => differs("stored name", name(), "First"), "nothing stored", async () => { w.s.db.prepare("UPDATE leadgen_sections SET section_name = 'One' WHERE public_id = ?").run(w.bay!.one); }, async () => { w.s.db.prepare("UPDATE leadgen_sections SET section_name = 'First' WHERE public_id = ?").run(w.bay!.one); });
    await promise(w, "T119.1 row 4", "only the text is left", textOnly, "the name still counted", "T119.say(T119.badge(), 'Checks (2)')");
    expect.soft(await standsOut(w, LINE.noName, 0)(), "the sentence is gone").toEqual([]);
  });
});

/** Publishing is the site's own save, sent to the server; the width of a window has no part in it. */
const publish = async () => { const r = await w.s.ask(`/api/admin/leadgen/quotes/${w.bay!.id}/activation/bay`, { method: "PUT", headers: { "content-type": "application/json" }, body: j({ enabled: true, slug: "bay" }) }); return { status: r.status, text: await r.text() }; };
const link = () => { const r = w.s.db.prepare("SELECT l.enabled AS e, l.slug AS s FROM leadgen_site_quotes l JOIN leadgen_quotes q ON q.id = l.quote_id WHERE q.public_id = ?").all(w.bay!.id) as Obj[]; return r.filter(x => x.e).map(x => x.s); };
describe("server", () => {
  it("T119.1 row 5 Publish Bay is refused and names both texts, the link stays off", T, async () => {
    w = await startWorld(1280, { bay: true }); const r = await publish();
    const refused = async (t = r) => [...t.status >= 400 && t.status < 500 ? [] : [`status ${t.status}: ${t.text.slice(0, 300)}`], ...(t.text.match(/nobody/g) ?? []).length >= 2 ? [] : ["not both texts named: " + t.text.slice(0, 900)], ...differs("links on", link(), [])];
    expect(await refused()).toEqual([]);
    await promise(w, "T119.1 row 5", "refused, link off", refused, "the link switched on in the store", async () => { w.s.link("bay", w.bay!.id, "bay", true); });
  });
  it("T119.1 row 6 after both texts are saved as Dear friend Bay is published at bay", T, async () => {
    w = await startWorld(1280, { bay: true }); expect((await publish()).status, "still refused").toBeGreaterThanOrEqual(400);
    for (const s of [w.bay!.one, w.bay!.two]) await w.s.send("PATCH", `/sections/${s}`, { content_json: { components: w.s.stored(s).map(c => c.type === "TextBlock" ? { ...c, props: { ...c.props, text: "Dear friend" } } : c) } });
    const r = await publish(); expect(r.status, r.text.slice(0, 900)).toBeLessThan(300);
    await promise(w, "T119.1 row 6", "link on at bay", async () => differs("links on", link(), ["bay"]), "the link switched off in the store", async () => { w.s.db.prepare("UPDATE leadgen_site_quotes SET enabled = 0 WHERE site_id = 'bay'").run(); }, async () => { w.s.db.prepare("UPDATE leadgen_site_quotes SET enabled = 1 WHERE site_id = 'bay'").run(); });
    const again = await w.s.ask(`/api/admin/leadgen/quotes/${w.bay!.id}/activation`, { method: "GET" }); expect(await again.text(), "read again").toMatch(/"slug":"bay"/);
  });
});
void [BAD, badge];
