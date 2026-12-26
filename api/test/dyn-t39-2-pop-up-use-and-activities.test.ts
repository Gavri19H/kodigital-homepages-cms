// T39.2: who uses a pop-up and which activities a funnel offers. Written from the page alone, before product code was read.
// Readings: names of activities are compared as shown, capitals aside; "once" = one line of the opened Usage; that the
// refusal doesn't name Spring is known and not judged; "opens after two seconds" = not there at 1.2 s, there by 4 s.
import { afterAll, beforeAll, describe, it } from "vitest";
import { EDITOR, SECTIONS, button, field, go, next, openStage, press, put, run, seen, until, words, type Obj, type Page, type Stage } from "./helpers/t39-stage";

let s: Stage, spring: Awaited<ReturnType<Stage["funnel"]>>, wait: string, welcome: string, summer = "";
const T = 120_000;
const siteActivity = () => s.db.prepare("SELECT activity, site_activity FROM sites WHERE id = 'spring'").get() as Obj;
/** The row of one section in the Sections list. */
const row = (p: Page, name: string) => p.locator("tr, li, [role=row], article, [data-section-id]").filter({ has: p.getByText(name, { exact: true }) }).filter({ visible: true }).last();
/** Opens the row's menu; it may stand anywhere on the page. */
const menu = (p: Page, name: string) => until(p, button(p, "Usage"), () => button(row(p, name), `More actions for ${name}`).click());
/** What Usage says of a section: the words that came with the press. */
async function usage(p: Page, name: string) {
  await go(p, SECTIONS);
  const before = (await seen(p)).split("\n");
  await menu(p, name);
  await press(p, "Usage");
  await p.waitForTimeout(900);
  const now = (await seen(p)).split("\n");
  for (const w of before) { const i = now.indexOf(w); if (i >= 0) now.splice(i, 1); }
  return now;
}
/** The names the Activity choice offers. */
async function offered(p: Page): Promise<string[]> {
  const f = field(p, "Activity");
  await f.click();
  await p.waitForTimeout(400);
  return f.evaluate((e: any) => {
    const d = (globalThis as any).document, list = e.tagName === "SELECT" ? e.options : e.list?.options ?? d.getElementById(e.getAttribute("aria-controls") ?? "")?.querySelectorAll("[role=option]") ?? [];
    return [...list].filter((o: any) => !o.disabled).map((o: any) => (o.textContent.trim() || o.label || o.value) as string);
  });
}
const count = (all: string[], name: string) => all.filter(x => x.toLowerCase() === name.toLowerCase()).length;
async function newFunnel(p: Page, name: string) {
  await go(p, `${EDITOR}/admin/leadgen/quotes/new`);
  await field(p, "Funnel name").fill(name);
  await p.getByLabel(/^Verticals \*/).selectOption("finance");
}
async function pick(p: Page, activity: string) {
  const f = field(p, "Activity"), tag = await f.evaluate((e: any) => e.tagName);
  if (tag === "SELECT") { const v = await f.evaluate((e: any, a: string) => [...e.options].find((o: any) => o.textContent.trim().toLowerCase() === a.toLowerCase())?.value, activity); await f.selectOption(v ?? activity); }
  else { await f.fill(activity); await f.press("Tab"); }
}
/** Settings, the menu beside the funnel's name; the activity it shows. */
const chip = (p: Page) => p.locator("[data-quote-activity]").filter({ visible: true }).first();
const shown = async (p: Page) => (await chip(p).innerText()).replace(/^Activity:\s*|\s*▾\s*$/g, "").trim();
async function openSettings(p: Page, url: string) { await go(p, url); await until(p, chip(p), () => button(p, "Settings").click()); }
/** Opens its activity choice. */
async function openChoice(p: Page) {
  const choice = p.locator("details[open] select").filter({ visible: true }).first();
  await until(p, choice, () => chip(p).click());
  for (let i = 0; i < 20 && await choice.locator("option").count() < 2; i++) await p.waitForTimeout(150);
  return { choice, names: await choice.locator("option").evaluateAll((l: any[]) => l.map(o => o.textContent.trim() as string)) };
}

describe("T39.2: who uses a pop-up and which activities a funnel offers", () => {
  beforeAll(async () => {
    s = await openStage();
    await s.send("POST", "/offers", { offer_name: "Cover", provider: "Cover", activity: "Buyers", vertical: "finance", conversion_tracking_method: "s2s_postback", offer_type: "cpc", placements: ["pl-39"], calls_provider_api: true, bid_source: "response", cap_enabled: false });
    welcome = await s.section("Welcome", [words("Good to see you."), next(1)], { activity: "Readers" });
    const second = await s.section("Second", [words("The second page."), next(2)], { activity: "Readers" });
    wait = await s.section("Wait", [words("One moment, please."), next(3)], { activity: "Readers", display_mode: "popup" });
    spring = await s.funnel("Spring", welcome, [second], "Readers");
    s.link("spring", spring.id, null);
    await s.send("POST", "/quotes", { quote_name: "Long ago", funnel_name: "Long ago", activity: "Old", verticals: ["finance"], status: "active" });
    // The rule of the pop-up, as an operator sets it.
    const p = await s.open();
    await go(p, spring.edit);
    await until(p, button(p, "Add a pop-up rule"), () => press(p, "Pop-ups"));
    await until(p, p.getByLabel("How often").filter({ visible: true }), () => press(p, "Add a pop-up rule"));
    await put(p, "Open", "Wait");
    await put(p, "When", "Time on a screen");
    await put(p, "Seconds", "2");
    if (!await p.getByText("Every screen", { exact: true }).filter({ visible: true }).count()) throw new Error("set-up: not on every screen");
    await put(p, "How often", "Once per visitor");
    await p.locator("[data-l7-save]:visible").click();
    await p.waitForTimeout(1500);
    await p.context().close();
    const rule = JSON.stringify(s.db.prepare("SELECT json FROM leadgen_dyn_quote_settings WHERE quote_id = ? AND json LIKE ?").all(s.rowId("leadgen_quotes", spring.id), `%${wait}%`));
    if (!rule.includes(wait)) throw new Error("set-up: the pop-up rule was not stored");
  }, 180_000);
  afterAll(async () => { await s?.close(); });

  it("row 1: Usage of Wait", () => run("2.1", async c => {
    const p = await s.open(); c.look(p);
    const said = await usage(p, "Wait"), all = said.join(" ").replace(/\s+/g, " ");
    c.note(`says ${JSON.stringify(said)}`);
    c.is("'Pop-up of quote Spring', times", (all.match(/Pop-up of quote Spring/g) ?? []).length, 1);
    c.is("Spring named, times", (all.match(/Spring/g) ?? []).length, 1);
    c.ok("a shared first page is named", !/shared first page/i.test(all));
    await p.context().close();
  }), T);
  it("row 2: Usage of Welcome", () => run("2.2", async c => {
    const p = await s.open(); c.look(p);
    const said = await usage(p, "Welcome"), all = said.join(" ").replace(/\s+/g, " ");
    c.note(`says ${JSON.stringify(said)}`);
    c.ok("not 'Spring › shared first page'", /Spring › shared first page/i.test(all));
    c.ok("called a pop-up", !/pop-up of/i.test(all));
    await p.context().close();
  }), T);
  it("row 3: Spring opened as a visitor", () => run("2.3", async c => {
    const p = await s.open(390, 800); c.look(p);
    await p.goto("https://spring.test/lg");
    await p.getByText("Good to see you.").waitFor();
    const from = Date.now(), pop = p.getByText("One moment, please.");
    await p.waitForTimeout(1200);
    c.is("open after 1.2 s", await pop.isVisible(), false);
    await pop.waitFor({ timeout: 5000 });
    const ms = Date.now() - from;
    c.note(`opened after ${ms} ms`);
    c.ok("not about two seconds", ms > 1500 && ms < 4000, ms);
    c.ok("not on Welcome", await p.getByText("Good to see you.").count() > 0);
    await p.context().close();
  }), T);
  it("row 4: Delete confirmed on Wait", () => run("2.4", async c => {
    const p = await s.open(); c.look(p);
    await go(p, SECTIONS);
    const before = (await seen(p)).split("\n");
    await menu(p, "Wait");
    await press(p, "Delete"); // the browser's own question is answered with OK
    await p.waitForTimeout(1200);
    const said = (await seen(p)).split("\n").filter(w => !before.includes(w)), sent = p.sent.map(x => `${x.method} ${x.path} ${x.status}`);
    c.note(`asked ${JSON.stringify(p.asked)}; sent ${sent}; says ${JSON.stringify(said)}`);
    c.ok("set-up: no delete was sent or asked", p.sent.some(x => x.method === "DELETE") && p.asked.length > 0);
    c.ok("not refused in words", /use|pop-?up|can.t|cannot/i.test([...said, ...p.asked].join(" ")) );
    c.ok("a delete went through", !p.sent.some(x => x.status >= 200 && x.status < 300));
    await go(p, SECTIONS);
    c.is("Wait in the list after a reload", await row(p, "Wait").count() > 0, true);
    c.is("Wait in the store", (s.db.prepare("SELECT status FROM leadgen_sections WHERE public_id = ?").get(wait) as Obj | undefined)?.status, "active");
    await p.context().close();
  }), T);
  let names: string[] = [];
  it("row 5: Summer's Activity opened, a new one can be added", () => run("2.5", async c => {
    const p = await s.open(); c.look(p);
    await newFunnel(p, "Summer");
    names = await offered(p);
    c.note(`offers ${JSON.stringify(names)}`);
    c.is("Buyers, Readers, Old, times", [count(names, "Buyers"), count(names, "Readers"), count(names, "Old")], [1, 1, 0]);
    // A new one, on a funnel of its own.
    await newFunnel(p, "Autumn");
    const add = names.find(n => /^\+/.test(n));
    if (add) { await pick(p, add); await p.waitForTimeout(300); await p.getByLabel(/new activity/i).filter({ visible: true }).first().fill("Walkers"); } else await pick(p, "Walkers");
    await press(p, "Create funnel");
    await p.waitForTimeout(1500);
    c.is("the new funnel's activity", (s.db.prepare("SELECT activity FROM leadgen_quotes WHERE quote_name = 'Autumn'").get() as Obj | undefined)?.activity, "Walkers");
    await p.context().close();
  }), T);
  it("row 6: Buyers chosen, Create funnel pressed", () => run("2.6", async c => {
    const p = await s.open(); c.look(p);
    await newFunnel(p, "Summer");
    const first = await offered(p);
    await pick(p, "Buyers");
    await press(p, "Create funnel");
    await p.waitForURL(/quotes\/[^/]+\/edit/, { timeout: 15_000 });
    summer = p.url();
    await openSettings(p, summer);
    c.is("the name", (await seen(p)).includes("Summer"), true);
    c.is("the activity", await shown(p), "Buyers");
    const { names: now } = await openChoice(p), plain = (l: string[]) => l.filter(x => !/^\+|…$/.test(x)).sort();
    c.note(`Settings offers ${JSON.stringify(now)}, the new funnel's page ${JSON.stringify(first)}`);
    c.is("the same names", plain(now), plain(first));
    c.is("Buyers, Readers, Old, times", [count(now, "Buyers"), count(now, "Readers"), count(now, "Old")], [1, 1, 0]);
    await p.context().close();
  }), T);
  it("row 7: Readers chosen, Save confirmed", () => run("2.7", async c => {
    const p = await s.open(); c.look(p);
    c.ok("set-up: Summer from row 6", !!summer);
    await openSettings(p, summer);
    const { choice } = await openChoice(p);
    await choice.selectOption({ label: "Readers" });
    await button(p.locator("details[open]"), /^save/i).click(); // the browser's own question is answered with OK
    await p.waitForTimeout(1800);
    c.note(`asked ${JSON.stringify(p.asked)}; sent ${p.sent.map(x => `${x.method} ${x.status}`)}`);
    await openSettings(p, summer);
    c.ok("not asked to confirm", p.asked.length > 0);
    c.is("the activity after a reload", await shown(p), "Readers");
    await go(p, summer);
    const before = await p.getByText("Welcome", { exact: true }).filter({ visible: true }).count();
    await button(p, /^[+＋] ?section$/i).click();
    await p.waitForTimeout(1000);
    const there = await p.getByText("Welcome", { exact: true }).filter({ visible: true }).count() > before
      || (await p.locator("option").allTextContents()).some(x => /^Welcome\b/.test(x.trim()));
    c.ok("Welcome isn't offered under + section", there);
    await p.context().close();
  }), T);
  it("row 8: the site's stored activity", () => run("2.8", async c => {
    c.note(JSON.stringify(siteActivity()));
    c.is("sites.activity", siteActivity().activity, "main");
    c.is("sites.site_activity", siteActivity().site_activity, "main");
  }), T);
});
