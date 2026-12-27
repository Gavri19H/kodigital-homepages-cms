// T128 rows 4, 5, 8, 9, S0's cases 4, 5 and 11, pairs 5 to 7 and THE WINDOW top to bottom: New and Edit, the actions, refusals at a field.
import { describe, expect, it } from "vitest";
import { ACTIONS, L, LONG, MORE, WINTER, action, addCondition, cancel, cards, clean, condition, enter, fill, form, inWorld, isOpen, js, lineProven, message, nameIt, noLine, openEdit, openNew, plantText, press, proven, reword, save, typeNew, until, type Obj, type Options, type World } from "./helpers/dyn-t128-page";

const T = { timeout: 90_000 };
type Page = World["page"];
const words = (page: Page) => js<string>(page, "T128.text(T128.panel() || T128.dialog())");
const near = (page: Page, line: string, find: string) => js<number | null>(page, `T128.near(${JSON.stringify(line)}, ${find})`);
const NAME = "T128.field(/^Rule name/)", FIRST = "T128.conditions()[0]";
/** The window's measures: its width, whole in the window, title and buttons in sight wherever it is scrolled. */
const frame = async (page: Page, width: number, title: string) => { const out: string[] = []; for (const end of [0, 1]) {
  const m = await js<Obj>(page, `(() => { const p = T128.panel(); if (!p) return { none: true }; for (const e of [p, ...p.querySelectorAll("*")]) if (e.scrollHeight > e.clientHeight + 1 && /auto|scroll/.test(getComputedStyle(e).overflowY)) e.scrollTop = ${end} * e.scrollHeight; const r = T128.box(p), inside = e => { if (!e) return false; const b = T128.box(e); return b.top >= Math.max(0, r.top) - 1 && b.bottom <= Math.min(innerHeight, r.bottom) + 1; }, h = T128.q("*", p).find(e => T128.own(e) === ${JSON.stringify(title)}), x = T128.q("button", p).find(e => h && T128.box(e).left > T128.box(h).right && Math.abs(T128.box(e).top + T128.box(e).height / 2 - T128.box(h).top - T128.box(h).height / 2) < 8);
    return { left: r.left, right: innerWidth - r.right, top: r.top, bottom: innerHeight - r.bottom, width: r.width, title: inside(h), close: !!x && r.right - T128.box(x).right < 24, buttons: ["Cancel", "Save rule"].every(t => inside(T128.press(new RegExp("^" + t + "$"), p)[0])) }; })()`);
  if (m.none) return ["no white window around Rule name and Save rule"]; const at = end ? " at the end" : "";
  if (width === 1280 ? Math.abs(m.width - 560) > 1 || Math.abs(m.left - m.right) > 20 /* a scroll bar */ : Math.abs(m.left - 10) > 1 || Math.abs(m.right - 10) > 1) out.push(`the window is ${m.width} wide, ${m.left} and ${m.right} from the sides`);
  if (m.top < -1 || m.bottom < -1) out.push(`the window leaves the screen by ${Math.min(m.top, m.bottom)} px`);
  if (!m.title) out.push(`"${title}" isn't in sight${at}`); if (!m.close) out.push("no × at the title's right end" + at); if (!m.buttons) out.push("Cancel and Save rule aren't in sight" + at); } return [...new Set(out)]; };
const GONE = [/Checkpoint/i, /up to 80/i, /Matches when/i, /in plain language/i, /1 highest/i];
const tidy = async (page: Page, title: string) => { const t = await words(page), out = GONE.filter(g => g.test(t)).map(g => "still there: " + g); for (const w of [title, "1 is first", "Rule name", "Priority", "Conditions", "Actions"]) if (!t.toLowerCase().includes(w.toLowerCase())) out.push("not there: " + w);
  const row = await js<number>(page, "Math.abs(T128.box(T128.field(/^Rule name/)).top - T128.box(T128.field(/^Priority/)).top)"); if (row > 1) out.push(`Rule name and Priority aren't side by side: ${row} px`); return out; };
/** The three common actions as switch rows, a box only where the switch is on, the rare ones folded. */
const folded = async (page: Page, on: string[], open: string[] = []) => { const a = (await form(page)).actions, out: string[] = []; for (const [k, x] of Object.entries(a)) { const label = ACTIONS[k as keyof typeof ACTIONS], rare = MORE.includes(label);
  if (rare && !open.includes(k)) { if (x) out.push(label + " isn't folded away"); continue; } if (!x) { out.push(label + " isn't there"); continue; }
  if (x.size !== "26x15") out.push(`${label}: switch ${x.size}`); if (x.on !== on.includes(k)) out.push(`${label} is ${x.on}`); if (x.box !== on.includes(k)) out.push(`${label}: box ${x.box ? "though off" : "missing"}`); }
  if (open.length < 3 && !await js<number>(page, "T128.press(/^More actions/, T128.dialog()).length")) out.push("no More actions"); return out; };
const sentence = async (page: Page, parts: string[]) => { const all = (await js<string[]>(page, "T128.pageSays(T128.dialog())")).filter(t => /^When /.test(t) && t.length < 200); return all.length === 1 && parts.every(p => all[0]!.includes(p)) && /\.$/.test(all[0]!) ? [] : [`the last line should name ${parts.join(", ")}: ${JSON.stringify(all)}`]; };

for (const width of [1280, 390]) describe(`${width}px rows`, () => {
  const case_ = (name: string, run: (w: World, page: Page) => Promise<void>, o: Options = {}) => it("T128.1 " + name, T, () => inWorld(width, o, run));
  case_(`row 4 ${width}: + Rule opens a new rule: its place, its words, its switches`, async (w, page) => {
    await openNew(w); await proven(`row 4 window ${width}`, () => frame(page, width, "New rule"), "the window 200 px to the right", () => js(page, `T128.panel().style.setProperty("translate", "200px 0px", "important")`));
    await enter(w); await openNew(w); await proven(`row 4 words ${width}`, () => tidy(page, "New rule"), "Checkpoint again", () => js(page, `T128.panel().append(Object.assign(document.createElement("p"), { textContent: "Checkpoint" }))`));
    await enter(w); await openNew(w); await proven(`row 4 actions ${width}`, () => folded(page, []), "a second open box", () => js(page, `{ const l = T128.q("*", T128.dialog()).find(e => T128.WORDS.tag.test(T128.own(e))); l.after(document.createElement("input")); }`));
    expect(w.writes).toEqual([]);
  });
  case_(`row 4 ${width}: + Condition: a pale box, joined match choices, one navy button`, async (w, page) => {
    await openNew(w); await addCondition(page);
    const look = () => js<string[]>(page, `(() => { const c = ${FIRST}, out = []; if (!c) return ["no condition"]; const g = T128.pale(c); if (g !== "#f7f9fc") out.push("the condition stands on " + (g || "white")); const b = T128.bar(), r = b.map(x => T128.box(x.e)); if (b.length !== 2 || Math.abs(r[0].top - r[1].top) > 1 || Math.abs(r[1].left - r[0].right) > 1.5) out.push("Match all and Match any aren't one bar: " + JSON.stringify(b.map(x => x.name))); if (b.filter(x => x.on).length !== 1) out.push("not one of them navy"); const m = T128.mains(); if (m.join() !== "Save rule") out.push("navy buttons: " + m.join(", ")); if (!T128.press(/^\\+ ?or$/, T128.dialog()).length) out.push("no + or"); return out; })()`);
    await proven(`row 4 look ${width}`, look, "the box white", () => js(page, `{ let p = ${FIRST}.what; const end = T128.panel(); for (p = p.parentElement; p && p !== end; p = p.parentElement) p.style.setProperty("background", "#fff", "important"); }`));
  });
  case_(`row 5 ${width}: no name: the line at Rule name, the window stays, nothing is added`, async (w, page) => {
    await typeNew(w, { name: "" }); await save(page); await lineProven(`row 5 ${width}`, page, L.noName); const gap = await near(page, L.noName, NAME); expect(gap, "px between the line and its box").not.toBeNull(); expect(gap!).toBeLessThan(24);
    expect([await isOpen(page), w.rules().length]).toEqual([true, 1]); await page.reload(); await nameItAfter(w);
  });
  case_(`rows 8 and 9 ${width}: Edit shows exactly what is stored; Match any twice is Match any alone, nothing is written`, async (w, page) => {
    expect((await cards(w))[0]!.state).toBe("On"); await openEdit(w); clean("Edit rule", [...await tidy(page, "Edit rule"), ...await frame(page, width, "Edit rule"), ...await folded(page, ["tag"])]);
    const f = async () => { const x = await form(page), c = x.conditions; return x.name === WINTER && x.priority === "1" && x.match.join() === "match all" && c.length === 1 && c[0]![0] === "UTM Source" && /^is\b/.test(c[0]![1] ?? "") && c[0]![2] === "facebook" && x.actions.tag?.value === "winter" ? [] : ["the window holds something else: " + JSON.stringify(x)]; };
    await proven(`row 8 ${width}`, f, "another value", () => js(page, `${FIRST}.value.value = "spring"`));
    for (const n of [1, 2]) { await press(page, /^Match any$/i, "T128.dialog()"); expect((await form(page)).match, "press " + n).toEqual(["match any"]); } expect(w.writes).toEqual([]);
  });
});
const nameItAfter = async (w: World) => { await enter(w); expect((await cards(w)).length).toBe(1); };
describe("1280px in between", () => {
  const case_ = (name: string, run: (w: World, page: Page) => Promise<void>, o: Options = {}) => it("T128.1 " + name, T, () => inWorld(1280, o, run));
  case_("case 11: a custom field without its name is told at the field; nothing is sent", async (w, page) => {
    await typeNew(w); const what = await js<string>(page, `[...${FIRST}.what.options].map(o => o.text.trim()).find(t => /^Custom/i.test(t)) || ""`); expect(what, "the list offers a custom field").not.toBe("");
    await fill(page, FIRST + ".what", what, "what the condition looks at"); if (await js<boolean>(page, `!!${FIRST}.value`)) await fill(page, FIRST + ".value", "google", "the value");
    await save(page); await lineProven("case 11", page, L.noField); expect([w.writes, await isOpen(page)]).toEqual([[], true]); expect(await near(page, L.noField, FIRST + ".what") ?? 999, "px from the condition").toBeLessThan(60);
  });
  case_("case 11: no condition at all is allowed", async (w, page) => { await openNew(w); await nameIt(page, "Everybody"); await action(page, "tag", "all"); await save(page); await until(page, () => w.rules().length, n => n === 2); expect(w.rules().find(r => r.rule_name === "Everybody")!.conditions).toEqual({ groups: [] }); clean("no line", await noLine(page)); });
  case_("a rule without any action, is told by the page: what was typed stays, nothing is sent", async (w, page) => { await openNew(w); await nameIt(page, "Search"); await condition(page, "UTM Source", "google"); const typed = JSON.stringify(await form(page)); await save(page); await lineProven("no action", page, L.noAction); expect([JSON.stringify(await form(page)), w.rules().length, w.writes]).toEqual([typed, 1, []]); });
  case_("a refusal of the name by the server stands at Rule name, in the page's words", async (w, page) => { await typeNew(w); w.answer = { as: "field", times: 1 }; await save(page); await lineProven("refused at the field", page, L.noName); expect(await near(page, L.noName, NAME) ?? 999).toBeLessThan(24); });
  case_("each action: off no box, on its box; stored as chosen, all in one rule", async (w, page) => {
    await openNew(w); await nameIt(page, "Search"); await condition(page, "UTM Source", "google"); await condition(page, "UTM Campaign", "sale", 1); for (const [k, v] of [["target", "West"], ["tag", "spring"], ["only", w.offer.offer_name]] as const) await action(page, k, v);
    clean("three on", await folded(page, ["target", "tag", "only"])); await proven("the last line", () => sentence(page, ["google", "sale", "West", "spring", w.offer.offer_name]), "the second condition left out", () => reword(page, "T128.dialog()", "/sale/g", "it"));
    await save(page); await until(page, () => w.rules().length, n => n === 2); const r = w.rules().find(x => x.rule_name === "Search")!; expect([r.target_funnel_id, r.feed_name, r.force_offer_id, r.conditions.groups.length]).toEqual([w.west.id, "spring", w.offer.id, 2]);
  });
  case_("More actions opens the rare ones, closed by default", async (w, page) => { await openNew(w); await press(page, /^More actions/, "T128.dialog()"); clean("open", await folded(page, [], ["multiplier", "percent", "redirect"])); });
  for (const [stored, key, value] of [["percent", "percent", "20"], ["multiplier", "multiplier", "1.5"]] as const) case_(`pair 6: a stored ${ACTIONS[key]} stands open${stored === "multiplier" ? " and stays as it was when the name is changed" : ""}`, async (w, page) => {
    await openEdit(w); const a = (await form(page)).actions[key]; expect([a?.on, a?.value], JSON.stringify(a)).toEqual([true, value]);
    if (stored === "multiplier") { await nameIt(page, "Winter two"); await save(page); await until(page, () => w.rules()[0]!.rule_name, n => n === "Winter two"); expect([w.rules()[0]!.rule_name, w.rules()[0]!.value_multiplier, w.rules()[0]!.feed_name]).toEqual(["Winter two", 1.5, "winter"]); }
  }, { stored });
  case_("pair 7: a stored condition the window doesn't know is kept", async (w, page) => { const old = JSON.stringify(w.rules()[0]!.conditions); await openEdit(w); expect(await js<string>(page, `T128.q("input, select", T128.dialog()).map(e => e.matches("select") ? e.selectedOptions[0]?.text : e.value).join(" | ")`), "it is shown").toMatch(/moon_phase[\s\S]*full/); await nameIt(page, "Winter two"); await save(page); await until(page, () => w.rules()[0]!.rule_name, n => n === "Winter two"); expect([w.rules()[0]!.rule_name, JSON.stringify(w.rules()[0]!.conditions)]).toEqual(["Winter two", old]); }, { strange: true });
  case_("+ or: a second value inside the same box is stored with the same or_group", async (w, page) => { await typeNew(w); await press(page, /^\+ ?or$/, "T128.dialog()"); const n = await js<number>(page, "T128.conditions().length"); expect(n).toBe(2); await fill(page, "T128.conditions()[1].what", "UTM Source", "the second"); await fill(page, "T128.conditions()[1].value", "bing", "the second value"); await save(page); await until(page, () => w.rules().length, x => x === 2); const c = w.rules()[1]!.conditions; const g = c.groups as Obj[]; expect(g.map(x => x.value), JSON.stringify(c)).toEqual(["google", "bing"]); expect([!!g[0]!.or_group, g[0]!.or_group === g[1]!.or_group], "one or-group: " + JSON.stringify(c)).toEqual([true, true]); });
  case_("× takes a condition away, Cancel sends nothing and keeps nothing", async (w, page) => { await typeNew(w); await condition(page, "UTM Campaign", "sale", 1); await js(page, `(() => { const v = T128.box(T128.conditions()[1].value), b = T128.q("button", T128.dialog()).filter(e => { const r = T128.box(e); return r.left >= v.right - 2 && Math.abs(r.top + r.height / 2 - v.top - v.height / 2) < 10; }); T128.hit(b.pop()); })()`); await page.locator("[data-t128-hit]").first().click(); await page.waitForTimeout(200); expect((await form(page)).conditions.map(c => c[2])).toEqual(["google"]); await cancel(page); expect([await isOpen(page), w.writes]).toEqual([false, []]); await openNew(w); expect(await js(page, NAME + ".value")).toBe(""); });
  case_("a name of 80 letters stands whole in the window", async (w, page) => { await openEdit(w); expect((await form(page)).name).toBe(LONG); }, { long: true });
  case_("one refusal at a time: a line goes when the same Save succeeds", async (w, page) => { await typeNew(w); w.answer = { as: "400", times: 1 }; await save(page); clean("told", await message(page, L.refused)); await save(page); await until(page, () => w.rules().length, n => n === 2); await page.waitForTimeout(600); await proven("gone after the good Save", () => noLine(page), "the line left standing", () => plantText(page, L.refused)); });
});
