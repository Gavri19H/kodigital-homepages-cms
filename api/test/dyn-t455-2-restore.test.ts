// T455.1, cases 3 to 5 (contract X93 (9), X129, X131): a screen that is shown again, by a reload, by Back or by coming back from
// another site, shows the answers the visit has stored; showing them tells nobody anything; and what an amount question sends
// is what stood in its box. Written blind, from the page's table. Lines "RECORD" say what the build does and judge nothing.
import { afterAll, beforeAll, describe, it } from "vitest";
import { ask, choices, ENGINES, once, startWorld, stopWorld, trial, Visit, WIDTHS, type Checks, type Engine, type Look, type Obj, type Width } from "./helpers/dyn-t455-b";

const LIMIT = 220_000;
beforeAll(startWorld, 120_000);
afterAll(stopWorld, 60_000);
const each = (name: string, more: string, body: (c: Checks, engine: Engine, width: Width) => Promise<void>) => {
  for (const engine of ENGINES) for (const width of WIDTHS) it(`${name} ${more}, ${engine} engine ${width}`, () => trial(name, engine, width, (c) => body(c, engine, width)), LIMIT);
};

// Case 3. Every kind of box the row names, beside a moved slider, a picked answer, and three that nobody touches.
const BOXES = [
  ask("NumberInputQuestion", "num", "number"), ask("FreeTextQuestion", "txt", "string"), ask("ZIPInputQuestion", "zip", "string"),
  ask("NumberRangeQuestion", "amt", "object", { min: 0, max: 50000, step: 1000, slider_type: "from_to" }), ask("NumberRangeQuestion", "lvl", "number", { min: 0, max: 100, step: 10, default: 50 }),
  ask("ButtonAnswerGroup", "car", "enum", { auto_advance: false }, { choices: choices("Sedan", "Truck") }),
  ask("FreeTextQuestion", "blank", "string"), ask("NumberInputQuestion", "numblank", "number"), ask("NumberRangeQuestion", "calm", "number", { min: 0, max: 100, step: 10, default: 45 })
];
const KINDS: [string, string][] = [["number box", "q_num"], ["text box", "q_txt"], ["ZIP box", "q_zip"], ["From/To, both ends", "q_amt"], ["moved slider", "q_lvl"], ["picked answer", "q_car"], ["text box never answered", "q_blank"], ["number box never answered", "q_numblank"], ["slider never moved", "q_calm"]];
const GIVEN = { amt_max: "42000 user_selected", amt_min: "12000 user_selected", car: "truck user_selected", lvl: "60 user_selected", num: "37 user_selected", txt: "Blue door user_selected", zip: "10001 user_selected" };
// The stage's lead form carries no From/To (an ordinary visit's lead has neither end): those two are judged by what is stored and told.
const LED = { car: "truck", lvl: 60, num: 37, txt: "Blue door", zip: "10001" };
const pickOf = (o: Obj, keys: object) => Object.fromEntries(Object.keys(keys).map((k) => [k, o[k]]));

async function answers(v: Visit) {
  await v.type(v.box("num"), "37"); await v.type(v.box("txt"), "Blue door"); await v.type(v.box("zip"), "10001");
  await v.type(v.box("amt_min"), "12000"); await v.type(v.box("amt_max"), "42000");
  await v.rail("lvl").focus(); await v.page.keyboard.press("ArrowRight");
  await v.press(v.button("Truck")); await v.page.waitForTimeout(600);
  const look = await v.look(), stored = await v.stored();
  if (JSON.stringify(pickOf(stored, GIVEN)) !== JSON.stringify(GIVEN)) throw new Error("set-up: stored after typing " + JSON.stringify(stored));
  if (!look.q_amt!.values.includes("12000") || !look.q_amt!.values.includes("42000")) throw new Error("set-up: From/To shows " + look.q_amt!.values);
  return { look, stored };
}
/** The screen as the visitor left it, box by box, and nothing told by showing it. */
async function sameScreen(c: Checks, v: Visit, how: string, was: { look: Record<string, Look>; stored: Record<string, string> }, told: Obj[], wanted = was.stored) {
  c.is(`${how}: the same screen`, await v.where(), "boxes");
  const now = await v.look();
  for (const [kind, id] of KINDS) {
    const a = was.look[id]!, b = now[id];
    c.is(`${how}: ${kind} shows`, b && [...b.values, ...b.marked], [...a.values, ...a.marked]);
    c.is(`${how}: ${kind}, words and labels`, b?.words, a.words);
    if (a.now.length) { c.is(`${how}: ${kind}, the place told to a screen reader`, b?.now, a.now); c.is(`${how}: ${kind}, the coloured track`, b?.track, a.track); }
  }
  c.is(`${how}: stored answers stay`, await v.stored(), wanted);
  c.is(`${how}: showing it tells no answer`, v.told(told).answers, {});
}
/** Continue goes on with the stored answers, and the partner gets them as from the ordinary visit. */
async function goesOn(c: Checks, v: Visit, how: string, ordinary?: { v: Visit; leads: Obj[] }) {
  const before = v.told().errors;
  await v.goOn("last");
  c.is(`${how}: Continue at once is not refused`, v.told().errors - before, 0);
  c.is(`${how}: stored after Continue`, pickOf(await v.stored(), GIVEN), GIVEN);
  const leads = await v.finish();
  c.is(`${how}: the partner's lead`, pickOf(leads.at(-1) ?? {}, LED), LED);
  c.is(`${how}: nothing sent for what was never answered`, [leads.at(-1)?.blank ?? "", leads.at(-1)?.numblank ?? ""], ["", ""]);
  if (!ordinary) return;
  c.is(`${how}: as many leads as in an ordinary visit`, leads.length, ordinary.leads.length);
  c.is(`${how}: the same lead as in an ordinary visit`, leads.at(-1), ordinary.leads.at(-1));
  c.is(`${how}: the same answers told as in an ordinary visit`, once(v.told()), once(ordinary.v.told()));
}
async function ordinaryVisit(c: Checks, engine: Engine, width: Width, place: 1 | 2 = 2) {
  const v = await Visit.open(engine, width, BOXES, { place });
  await answers(v); await v.goOn("last");
  const leads = await v.finish();
  c.record("ordinary visit: leads", leads); c.record("ordinary visit: told", v.told());
  return { v, leads };
}

describe("T455.1-3", () => {
  each("T455.1-3", "number, text, ZIP, From/To after a reload", async (c, engine, width) => {
    const ordinary = await ordinaryVisit(c, engine, width), v = await Visit.open(engine, width, BOXES), was = await answers(v);
    await sameScreen(c, v, "reload", was, await v.reload());
    await goesOn(c, v, "reload", ordinary);
  });
  each("T455.1-3", "number, text, ZIP, From/To after going on and Back, then a reload", async (c, engine, width) => {
    const ordinary = await ordinaryVisit(c, engine, width), v = await Visit.open(engine, width, BOXES), was = await answers(v);
    await v.goOn("last");
    await sameScreen(c, v, "Back", was, await v.during(() => v.back()));
    await sameScreen(c, v, "Back and reload", was, await v.reload());
    await goesOn(c, v, "Back and reload", ordinary);
  });
  // X131: text the browser puts back, here into the wrong boxes, changes nothing. X129: what the visitor types before the script does.
  each("T455.1-3", "text put back by the browser, and typed anew before the script", async (c, engine, width) => {
    const ordinary = await ordinaryVisit(c, engine, width, 1), v = await Visit.open(engine, width, BOXES, { place: 1 }), was = await answers(v);
    await v.quiet(); const said = once(v.told());
    const put = (field: string, text: string) => v.box(field).evaluate((el: any, t) => { el.value = t; }, text);
    const told = await v.reloadHeld(async () => { await put("txt", "10001"); await put("zip", "90210"); await put("num", "5"); await put("amt_min", "20000"); });
    c.record("text put back: told by it", v.told(told).answers);
    const other = Object.entries(once(v.told(told))).filter(([f, all]) => all.some((a) => !(said[f] ?? []).includes(a)));
    // The same value told once more is no fault (X131), so only another value counts here.
    await sameScreen(c, v, "text put back", was, []);
    c.is("text put back: no other value is told", other, []);
    await goesOn(c, v, "text put back", ordinary);
    const w = await Visit.open(engine, width, BOXES, { place: 1 }); await answers(w);
    await w.reloadHeld(() => w.type(w.box("zip"), "30301"));
    c.is("typed anew before the script: the ZIP box shows", (await w.look()).q_zip!.values, ["30301"]);
    c.is("typed anew before the script: the text box beside it shows", (await w.look()).q_txt!.values, ["Blue door"]);
    await w.goOn("last");
    c.is("typed anew before the script: stored after Continue", pickOf(await w.stored(), GIVEN), { ...GIVEN, zip: "30301 user_selected" });
    c.is("typed anew before the script: the lead is the ordinary one with the new ZIP", (await w.finish()).at(-1), { ...ordinary.leads.at(-1), zip: "30301" });
  });
  each("T455.1-3", "Remember off, a new tab starts at the first screen", async (c, engine, width) => {
    const v = await Visit.open(engine, width, BOXES); await answers(v);
    const tab = await v.page.context().newPage(), w = new Visit(tab, engine, width, v.url, v.ids);
    await tab.goto(v.url); await w.until("a screen in the new tab", async () => await w.where() !== "none"); await tab.waitForTimeout(1500);
    c.is("new tab: screen", await w.where(), "first");
    c.is("new tab: no answer of the visitor's", Object.entries(await w.stored()).filter(([, a]) => /user_selected/.test(a)), []);
    c.is("new tab: its box is empty", await w.box("one").inputValue(), "");
    c.is("the first tab stays as it was", await v.where(), "boxes");
  });
});

// Case 4.
const CAR = [ask("ButtonAnswerGroup", "car", "enum", { auto_advance: false, other: { enabled: true, label: "Other", choices: choices("Motorcycle", "Tractor") } }, { choices: choices("Sedan", "Truck") })];
async function tractor(c: Checks, v: Visit) {
  await v.press(v.button("Other"));
  await v.page.locator("[data-lg-other-panel]").first().focus(); await v.page.keyboard.press("t"); await v.page.waitForTimeout(600);
  const look = (await v.look()).q_car!, stored = (await v.stored()).car;
  c.record("Tractor just picked", look);
  if (stored !== "tractor user_selected" || look.list !== "open: Tractor") throw new Error(`set-up: Tractor picked: stored ${stored}, list ${look.list}`);
  return look;
}
async function otherMarked(c: Checks, v: Visit, how: string, was: Look, told: Obj[]) {
  const now = (await v.look()).q_car!;
  c.is(`${how}: the same screen`, await v.where(), "boxes");
  c.is(`${how}: the Other list stands open with the choice`, now.list, "open: Tractor");
  c.is(`${how}: marked as when it was picked`, now.marked, was.marked);
  c.is(`${how}: the question's words`, now.words, was.words);
  c.is(`${how}: stored`, (await v.stored()).car, "tractor user_selected");
  c.is(`${how}: showing it tells no answer`, v.told(told).answers, {});
}
async function otherSent(c: Checks, v: Visit, how: string, ordinary: { v: Visit; leads: Obj[] }) {
  await v.goOn("last");
  c.is(`${how}: stored after Continue`, (await v.stored()).car, "tractor user_selected");
  const leads = await v.finish();
  c.is(`${how}: the partner's lead`, leads.at(-1)?.car, "tractor");
  c.is(`${how}: leads as in an ordinary visit`, leads, ordinary.leads);
  c.is(`${how}: answers told as in an ordinary visit`, once(v.told()), once(ordinary.v.told()));
}
async function ordinaryTractor(c: Checks, engine: Engine, width: Width) { const v = await Visit.open(engine, width, CAR); await tractor(c, v); await v.goOn("last"); return { v, leads: await v.finish() }; }
/** Picked, gone on, come back within the funnel: as the row's visitor stands before leaving for the other site. */
async function beforeLeaving(c: Checks, engine: Engine, width: Width, keeps: boolean) {
  const v = await Visit.open(engine, width, CAR, { keeps }), was = await tractor(c, v);
  await v.goOn("last");
  const told = await v.during(() => v.back());
  return { v, was, told };
}

describe("T455.1-4", () => {
  each("T455.1-4", "Back from another site, the page loaded anew", async (c, engine, width) => {
    const ordinary = await ordinaryTractor(c, engine, width), { v, was, told } = await beforeLeaving(c, engine, width, false);
    await otherMarked(c, v, "Back inside the funnel", was, told);
    await otherMarked(c, v, "Back from another site", was, await v.awayAndBack());
    await otherMarked(c, v, "and a reload", was, await v.reload());
    await otherSent(c, v, "Back from another site", ordinary);
    const s = await Visit.open(engine, width, CAR); await tractor(c, s); await s.press(s.button("Sedan")); await s.page.waitForTimeout(600);
    const sedan = (await s.look()).q_car!; c.record("Sedan picked after Tractor", sedan);
    c.is("Sedan after Tractor, Back from another site: tells no answer", s.told(await s.awayAndBack()).answers, {});
    const after = (await s.look()).q_car!;
    c.is("Sedan after Tractor, Back from another site: marked", after.marked, sedan.marked);
    c.that("Sedan after Tractor, Back from another site: the list does not show Tractor", after.list !== "open: Tractor", after.list, "closed or without a choice");
    c.is("Sedan after Tractor, Back from another site: stored", (await s.stored()).car, "sedan user_selected");
    const u = await Visit.open(engine, width, CAR), fresh = (await u.look()).q_car!; await u.awayAndBack();
    c.is("nothing picked, Back from another site: looks as at first", (await u.look()).q_car, fresh);
    c.is("nothing picked, Back from another site: stored", (await u.stored()).car ?? "nothing", "nothing");
  });
  each("T455.1-4", "Back from another site, the page out of the browser's memory", async (c, engine, width) => {
    const ordinary = await ordinaryTractor(c, engine, width);
    let { v, was } = await beforeLeaving(c, engine, width, true), n = v.all.length;
    const why = await v.awayAndBackKept(); await v.quiet();
    let told = v.all.slice(n), how = "Back from another site, page kept by the browser";
    if (why) {
      process.stdout.write(`T455 | T455.1-4 | the browser's own page memory, ${engine} engine ${width} | wanted the kept page | saw ${why} | NOT HERE: ${why}; the two events of a kept page are sent by hand\n`);
      ({ v, was } = await beforeLeaving(c, engine, width, false)); told = await v.keptByHand(); how = "page kept, its two events by hand";
    }
    await otherMarked(c, v, how, was, told);
    await otherSent(c, v, how, ordinary);
  });
});

// Case 5. The amount, and a number question with a default beside it.
const SUM = [ask("CurrencyInputQuestion", "sum", "currency", { default: 1500 }), ask("NumberInputQuestion", "cnt", "number", { default: 3 })];
const amount = (s: unknown) => { const t = String(s ?? "").replace(/[^\d.]/g, ""); return t === "" ? "nothing" : String(Number(t)); };
interface Three { shown: Record<string, string>; stored: Record<string, string> }
/** What the boxes show beside what is stored at this moment. */
async function agrees(c: Checks, v: Visit, when: string, source: string | null, wanted?: Record<string, string>): Promise<Three> {
  const look = await v.look(), stored = await v.stored(), out: Three = { shown: {}, stored: {} };
  c.record(`${when}: boxes and stored`, { sum: look.q_sum?.values, cnt: look.q_cnt?.values, stored: { sum: stored.sum, cnt: stored.cnt } });
  for (const [f, name] of [["sum", "amount"], ["cnt", "number"]] as const) {
    // On the funnel's first page the tab's store is written only at the first press: until then the default the page told counts.
    const told = v.told().defaults.find((d) => d.startsWith(f + " "))?.slice(f.length + 1);
    if (stored[f] === undefined && told) c.record(`${when}: the ${name} is not written yet, the page told the default`, told);
    const [value, from] = (stored[f] ?? (told ? told + " default_applied" : "")).split(" ");
    out.shown[f] = amount(look["q_" + f]?.values[0]); out.stored[f] = amount(value);
    c.is(`${when}: the ${name} box shows what is stored`, out.shown[f], out.stored[f]);
    if (wanted) c.is(`${when}: the ${name} box shows`, out.shown[f], wanted[f]);
    if (source && from) c.is(`${when}: whose answer the stored ${name} is`, from, source);
  }
  return out;
}
/** On to the end: the partner gets what stood in the boxes when Continue was pressed. */
async function sends(c: Checks, v: Visit, when: string, wanted?: Record<string, string>) {
  const { q_sum, q_cnt } = await v.look(), saw = { sum: amount(q_sum?.values[0]), cnt: amount(q_cnt?.values[0]) };
  await v.goOn("last");
  const kept = await v.stored(), leads = await v.finish(), lead = leads.at(-1);
  c.record(`${when}: leads`, leads); c.record(`${when}: told`, v.told());
  c.that(`${when}: a lead went out`, leads.length > 0, leads.length, "at least one");
  // "Nothing" on both sides would agree too: where a value belongs there, it is asked for by name.
  if (wanted) { c.is(`${when}: the visitor saw at Continue`, saw, wanted); c.is(`${when}: the lead holds`, { sum: amount(lead?.sum), cnt: amount(lead?.cnt) }, wanted); }
  c.is(`${when}: stored is what the visitor saw`, { sum: amount(kept.sum?.split(" ")[0]), cnt: amount(kept.cnt?.split(" ")[0]) }, saw);
  c.is(`${when}: sent is what the visitor saw`, { sum: amount(lead?.sum), cnt: amount(lead?.cnt) }, saw);
}

describe("T455.1-5", () => {
  // X129: a default that nobody touched is no answer of the visitor's: never told as one, kept as "default_applied".
  each("T455.1-5", "amount with a default, untouched", async (c, engine, width) => {
    const untouched = (v: Visit, when: string) => { const t = v.told(); c.is(`${when}: nothing told as the visitor's answer`, [t.answers.sum ?? [], t.answers.cnt ?? []], [[], []]); };
    const start = { sum: "1500", cnt: "3" }, p = await Visit.open(engine, width, SUM, { place: 1 });
    await agrees(c, p, "untouched, first page of the funnel", "default_applied", start); await sends(c, p, "untouched, first page of the funnel", start); untouched(p, "untouched, first page of the funnel");
    const v = await Visit.open(engine, width, SUM); await agrees(c, v, "untouched, first entry", "default_applied", start);
    await v.reload(); await agrees(c, v, "untouched, reload", "default_applied", start);
    await v.goOn("last"); await v.back(); await agrees(c, v, "untouched, Back", "default_applied", start);
    await v.quiet();
    const twice = v.told().defaults;
    c.is("untouched: the default is told once, not at every showing", twice.length, new Set(twice).size);
    await sends(c, v, "untouched, after reload and Back", start); untouched(v, "untouched, after reload and Back");
  });
  each("T455.1-5", "amount with a default, changed to 2500", async (c, engine, width) => {
    const v = await Visit.open(engine, width, SUM), own = { sum: "2500", cnt: "7" };
    await v.type(v.box("sum"), "2500"); await v.type(v.box("cnt"), "7");
    await agrees(c, v, "changed", "user_selected", own);
    c.is("changed, reload: tells no answer", v.told(await v.reload()).answers, {}); await agrees(c, v, "changed, reload", "user_selected", own);
    await v.goOn("last"); await v.back(); await agrees(c, v, "changed, Back", "user_selected", own);
    await sends(c, v, "changed, after reload and Back", own);
    const { sum, cnt } = once(v.told());
    c.is("changed: told as the visitor's answer", { sum, cnt }, { sum: ["2500 user_selected"], cnt: ["7 user_selected"] });
  });
  each("T455.1-5", "amount with a default, emptied", async (c, engine, width) => {
    const none = { sum: "nothing", cnt: "nothing" }, v = await Visit.open(engine, width, SUM);
    await v.type(v.box("sum"), "1"); await v.type(v.box("sum"), ""); await v.type(v.box("cnt"), "1"); await v.type(v.box("cnt"), "");
    await agrees(c, v, "emptied", null, none);
    await v.goOn("last"); await v.back(); await agrees(c, v, "emptied, Back", null);
    await v.reload(); await agrees(c, v, "emptied, Back and reload", null);
    await sends(c, v, "emptied, after Back and reload");
    const s = await Visit.open(engine, width, SUM);
    await s.type(s.box("sum"), "1"); await s.type(s.box("sum"), ""); await s.type(s.box("cnt"), "1"); await s.type(s.box("cnt"), "");
    await sends(c, s, "emptied, Continue at once", none);
  });
});

// Case 3, a date with nothing but its Clear (x) button switched on: the newer engine draws that button, so a page with it loads that engine.
describe("T455.1-3 date", () => {
  for (const [more, props] of [["no default", {}], ["with a default", { defaultValue: "2027-05-20" }]] as [string, Obj][]) for (const width of WIDTHS) it(`T455.1-3 date with Clear, ${more} ${width}`, () => trial("T455.1-3 date with Clear", "newer", width, async (c) => {
    const v = await Visit.open("newer", width, [ask("DateQuestion", "day", "string", { ...props, dyn: { input_look: { clear_button_box: true } } })]);
    const look = () => v.page.evaluate(`(() => { const q = document.querySelector('[data-lg-question="q_day"]'), seen = (e) => e.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }) && e.getBoundingClientRect().width > 1;
      const x = [...(q.closest("[data-lg-section]") || document).querySelectorAll("button")].find((e) => seen(e) && (/^\\s*[×✕x]\\s*$/i.test(e.textContent) || /clear/i.test(e.getAttribute("aria-label") || ""))); if (x) x.setAttribute("data-t455-x", "");
      return { date: (q.matches("input") ? q : q.querySelector("input")).value, x: !!x }; })()`) as Promise<{ date: string; x: boolean }>;
    if (props.defaultValue) c.is("set-up: the default is the stored answer or told as default", [(await v.stored()).day ?? "", ...v.told().defaults].some((x) => x.includes(String(props.defaultValue))), true);
    if (props.defaultValue) c.is("the default date on arrival, with the x", await look(), { date: props.defaultValue, x: true });
    await v.box("day").fill("2027-03-15"); await v.box("day").blur(); await v.page.waitForTimeout(600);
    c.is("answered: the date and the x", await look(), { date: "2027-03-15", x: true });
    c.is("answered: stored", (await v.stored()).day, "2027-03-15 user_selected");
    await v.reload();
    const again = await look();
    c.is("after a reload: the date and the x", again, { date: "2027-03-15", x: true });
    if (!again.x) return;
    await v.press(v.page.locator("[data-t455-x]").first()); await v.page.waitForTimeout(600);
    c.is("the x empties it", await look(), { date: "", x: false });
    c.is("the x: the date is no answer any more", /2027/.test((await v.stored()).day ?? ""), false);
  }), LIMIT);
});
