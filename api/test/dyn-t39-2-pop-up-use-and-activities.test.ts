// T39.2: who uses a pop-up and which activities a funnel offers. Written from the page alone, before product code was read.
// Readings: names of activities are compared as shown, capitals aside; "once" = one line of the opened Usage; that the
// refusal doesn't name Spring is known and not judged; "opens after two seconds" = not there at 1.2 s, there by 4 s.
import { afterAll, beforeAll, describe, it } from "vitest";
import { API, EDITOR, SECTIONS, button, field, go, next, openStage, press, put, run, seen, until, words, yesNo, type Obj, type Page, type Stage, type Tab } from "./helpers/t39-stage";

let s: Stage, spring: Awaited<ReturnType<Stage["funnel"]>>, wait: string, welcome: string, summer = "";
const T = 120_000;
const siteActivity = () => s.db.prepare("SELECT activity, site_activity FROM sites WHERE id = 'spring'").get() as Obj;
/** The row of one section in the Sections list. */
const row = (p: Page, name: string) => p.locator("tr, li, [role=row], article, [data-section-id]").filter({ has: p.getByText(name, { exact: true }) }).filter({ visible: true }).last();
/** What Usage says of a section: the words that came with the press. */
async function usage(p: Page, name: string) {
  await go(p, SECTIONS);
  const before = (await seen(p)).split("\n");
  await button(row(p, name), /^(\d+ )?usage$|^used in/i).click();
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
  const v = p.getByRole("checkbox", { name: "finance", exact: false }).first();
  if (await v.count()) await v.check({ force: true }); else await put(p, "Verticals", "finance");
}
async function pick(p: Page, activity: string) {
  const f = field(p, "Activity"), tag = await f.evaluate((e: any) => e.tagName);
  if (tag === "SELECT") { const v = await f.evaluate((e: any, a: string) => [...e.options].find((o: any) => o.textContent.trim().toLowerCase() === a.toLowerCase())?.value, activity); await f.selectOption(v ?? activity); }
  else { await f.fill(activity); await f.press("Tab"); }
}
const chosen = (p: Page) => field(p, "Activity").evaluate((e: any) => (e.tagName === "SELECT" ? e.selectedOptions[0]?.textContent.trim() : e.value) as string);
async function openSettings(p: Page, url: string) {
  await go(p, url);
  await until(p, field(p, "Activity"), async () => { await press(p, "Name and activity").catch(() => press(p, "Settings")); });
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
    const old = await s.section("Elsewhere", [words("Elsewhere."), next(4)]);
    await s.funnel("Long ago", old, [await s.section("Elsewhere two", [words("Two."), next(5)])], "Old");
    // The rule of the pop-up, as an operator sets it.
    const p = await s.open();
    await go(p, spring.edit);
    const how = p.getByLabel("How often").filter({ visible: true });
    await until(p, p.getByText("Every screen").or(button(p, /add.*(pop-?up|rule)/i)), () => press(p, "Pop-ups"));
    if (!await how.count()) await until(p, how, () => button(p, /add.*(pop-?up|rule)/i).click());
    await put(p, "Open", "Wait");
    await put(p, "When", "Time on a screen");
    await put(p, "Seconds", "2");
    await put(p, "Where", "Every screen");
    await put(p, "How often", "Once per visitor");
    await press(p, "Save");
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
    if (!await button(row(p, "Wait"), "Delete").count()) await row(p, "Wait").getByRole("button").last().click();
    await button(p.locator("[role=menu], [popover], dialog").or(row(p, "Wait")).filter({ has: button(p, "Delete") }).last(), "Delete").click();
    await p.waitForTimeout(500);
    const sure = p.locator("dialog[open], [role=dialog], [role=alertdialog]").filter({ visible: true }).last();
    if (await sure.count()) await button(sure, /delete|yes/i).click();
    await p.waitForTimeout(1200);
    const said = (await seen(p)).split("\n").filter(w => !before.includes(w)), sent = p.sent.map(x => `${x.method} ${x.path} ${x.status}`);
    c.note(`asked ${JSON.stringify(p.asked)}; sent ${sent}; says ${JSON.stringify(said)}`);
    c.ok("set-up: no delete was sent or asked", p.sent.length + p.asked.length > 0 || said.length > 0);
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
    const add = names.find(n => /add|new|other/i.test(n));
    if (add) { await pick(p, add); await p.waitForTimeout(300); await p.locator("input:focus").or(p.getByLabel(/new activity/i)).filter({ visible: true }).first().fill("Walkers"); } else await pick(p, "Walkers");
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
    c.is("the activity", (await chosen(p)).toLowerCase(), "buyers");
    const now = await offered(p), plain = (l: string[]) => l.map(x => x.toLowerCase()).filter(x => !/add|new|choose|select/.test(x)).sort();
    c.note(`Settings offers ${JSON.stringify(now)}, the new funnel's page ${JSON.stringify(first)}`);
    // Autumn's activity of row 5 belongs to a funnel alone, like Old.
    c.is("the same names", plain(now), plain(first));
    c.is("Buyers, Readers, Old, times", [count(now, "Buyers"), count(now, "Readers"), count(now, "Old")], [1, 1, 0]);
    await p.context().close();
  }), T);
  it("row 7: Readers chosen, Save confirmed", () => run("2.7", async c => {
    const p = await s.open(); c.look(p);
    c.ok("set-up: Summer from row 6", !!summer);
    await openSettings(p, summer);
    await pick(p, "Readers");
    await press(p, "Save");
    await p.waitForTimeout(600);
    const sure = p.locator("dialog[open], [role=dialog]").filter({ visible: true }).last();
    if (await sure.count()) { c.note(`asks ${JSON.stringify((await seen(sure)).split("\n"))}`); await button(sure, /save|yes|change/i).click(); }
    await p.waitForTimeout(1500);
    c.note(`asked ${JSON.stringify(p.asked)}; sent ${p.sent.map(x => `${x.method} ${x.status}`)}`);
    await openSettings(p, summer);
    c.is("the activity after a reload", (await chosen(p)).toLowerCase(), "readers");
    await go(p, summer);
    const before = await p.getByText("Welcome", { exact: true }).filter({ visible: true }).count();
    await button(p, /^\+ ?(add )?section$/i).click();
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
