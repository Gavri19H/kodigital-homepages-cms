// T46.2: the Board offers the same activities as Settings: those that offers and sections use, and the funnel's own. Written
// from the page (tasks/T46-tester.md) and from the screen alone, before any product code was read. The real funnel page over the
// real Worker, with a store of its own for every case.
// Readings: names count without a difference between capitals and small letters. An activity marked 'Custom (kept)' counts under its own
// name. The store also holds the activities of the test kit's product offers; they may be offered as well.
import { describe, it } from "vitest";
import { EDITOR, button, go, openStage, run, until, type Case, type Locator, type Page, type Stage, type Tab } from "./helpers/t39-stage";

const T = 120_000, NEW = "+ New activity";
interface World { s: Stage; p: Tab; summer: string; spring: string; old: string }
interface Offered { names: string[]; chosen: string }

async function world(width: number, c: Case, body: (w: World) => Promise<void>) {
  const s = await openStage();
  try {
    await s.send("POST", "/offers", { offer_name: "Cover", provider: "Cover", activity: "Buyers", vertical: "finance", conversion_tracking_method: "s2s_postback", offer_type: "cpc", placements: ["pl-39"], calls_provider_api: true, bid_source: "response", cap_enabled: false });
    await section(s, "First", "Readers");
    const quote = async (name: string, activity: string) => String((await s.send("POST", "/quotes", { quote_name: name, funnel_name: name, activity, verticals: ["finance"], status: "active" })).public_id);
    const summer = await quote("Summer", "Buyers"), spring = await quote("Spring", "Readers"), old = await quote("Long ago", "Old");
    const p = await s.open(width); c.look(p);
    await body({ s, p, summer, spring, old });
  } finally { await s.close(); }
}
const section = (s: Stage, name: string, activity: string) => s.send("POST", "/sections", { section_name: name, headline_text: name, activity, vertical: "finance", status: "active", continue_mode: "button",
  content_json: { components: [{ type: "ContinueButton", question_id: "b_next", props: { label: "Continue" } }] } });
const url = (quote: string) => `${EDITOR}/admin/leadgen/quotes/${quote}/edit`;
const stored = async (s: Stage, quote: string) => { const q = await s.send("GET", `/quotes/${quote}`); return (q.quote ?? q).activity as string; };

const read = (choice: Locator): Promise<Offered> => choice.evaluate((e: any) => {
  const name = (o: any) => { const t = o.textContent.replace(/\s+/g, " ").trim().replace(/\s*[—–·:(-]*\s*custom \(kept\)\)?$/i, ""); return t || o.value; };
  return { names: [...e.options].map(name), chosen: e.selectedOptions[0] ? name(e.selectedOptions[0]) : "" };
});
const control = (p: Page) => p.locator('[data-insp-control$="name-and-activity/activity"]').filter({ visible: true }).first();
/** The funnel page, freshly loaded; Board, Name and activity, its Activity opened. */
async function board(p: Page, quote: string) {
  await go(p, url(quote));
  const tab = p.locator('[data-insp-tab-btn="Name and activity"]').filter({ visible: true });
  await until(p, tab, () => button(p, "Board").click());
  const choice = control(p).locator("select");
  await until(p, choice, () => tab.first().click());
  await choice.click(); await p.waitForTimeout(500); await p.keyboard.press("Escape");
  return { choice, ...await read(choice) };
}
/** Settings beside the funnel's name; the activity pressed, its choice opened. */
async function settings(p: Page, quote: string) {
  await go(p, url(quote));
  const chip = p.locator("[data-quote-activity]").filter({ visible: true }).first(), choice = p.locator("details[open] select").filter({ visible: true }).first();
  await until(p, chip, () => button(p, "Settings").click());
  await until(p, choice, () => chip.click());
  for (let i = 0; i < 20 && await choice.locator("option").count() < 2; i++) await p.waitForTimeout(150);
  return read(choice);
}
const times = (o: Offered, name: string) => o.names.filter(n => n.toLowerCase() === name.toLowerCase()).length;
function offers(c: Case, where: string, o: Offered, chosen: string, once: string[], never: string[] = []) {
  c.note(`${where}: ${o.names.join(" / ")}; chosen ${o.chosen}`);
  c.is(`${where}: chosen`, o.chosen, chosen);
  for (const n of once) c.is(`${where}: ${n} is there`, times(o, n), 1);
  for (const n of never) c.is(`${where}: ${n} is there`, times(o, n), 0);
  c.is(`${where}: the last one`, o.names.at(-1), NEW);
}
async function save(p: Tab) {
  const before = p.sent.length;
  await button(p, "Save").click();
  const done = () => p.sent.slice(before).filter(x => /\/quotes\//.test(x.path) && !/preview|check|\/plan\b/.test(x.path) && x.status);
  for (let i = 0; i < 60 && !done().length; i++) await p.waitForTimeout(150);
  await p.waitForTimeout(800);
  if (!done().length || p.sent.slice(before).some(x => x.status >= 300)) throw new Error(`the save: ${JSON.stringify(p.sent.slice(before).map(x => [x.method, x.path, x.status]))}`);
}
async function walkers(w: World) {
  const { choice } = await board(w.p, w.summer);
  await choice.selectOption({ label: NEW });
  const type = control(w.p).locator("input").or(w.p.getByLabel(/new activity|activity name/i)).filter({ visible: true }).first();
  await type.waitFor(); await type.fill("Walkers"); await type.press("Tab");
  await save(w.p);
}

for (const width of [1280, 390]) describe(`T46.2 at ${width}`, () => {
  const row = (n: number, words: string, body: (c: Case, w: World) => Promise<void>) => it(`row ${n}: ${words}`, () => run(`46.2-${n}@${width}`, c => world(width, c, w => body(c, w))), T);

  row(1, "Summer's Board offers what the offer and the section use, not Old", async (c, w) => offers(c, "BOARD", await board(w.p, w.summer), "Buyers", ["Buyers", "Readers"], ["Old"]));
  row(2, "Summer's Settings offers the same", async (c, w) => offers(c, "SETTINGS", await settings(w.p, w.summer), "Buyers", ["Buyers", "Readers"], ["Old"]));
  row(3, "Long ago keeps Old on the Board", async (c, w) => offers(c, "BOARD", await board(w.p, w.old), "Old", ["Old", "Buyers", "Readers"]));
  row(4, "Readers chosen on the Board stays after Save and a reload, in both places", async (c, w) => {
    const { choice } = await board(w.p, w.summer);
    await choice.selectOption({ label: "Readers" }); await save(w.p);
    c.is("the store", await stored(w.s, w.summer), "Readers");
    c.is("BOARD", (await board(w.p, w.summer)).chosen, "Readers");
    c.is("SETTINGS", (await settings(w.p, w.summer)).chosen, "Readers");
  });
  row(5, "a new activity is Summer's own; Spring's Board doesn't offer it", async (c, w) => {
    await walkers(w);
    c.is("the store", await stored(w.s, w.summer), "Walkers");
    offers(c, "Summer's BOARD", await board(w.p, w.summer), "Walkers", ["Walkers"]);
    offers(c, "Spring's BOARD", await board(w.p, w.spring), "Readers", ["Readers"], ["Walkers"]);
  });
  row(6, "a section with it makes Spring offer it once, in both places", async (c, w) => {
    await walkers(w); await section(w.s, "Second", "Walkers");
    offers(c, "Spring's BOARD", await board(w.p, w.spring), "Readers", ["Walkers", "Readers"]);
    offers(c, "Spring's SETTINGS", await settings(w.p, w.spring), "Readers", ["Walkers", "Readers"]);
  });
});
