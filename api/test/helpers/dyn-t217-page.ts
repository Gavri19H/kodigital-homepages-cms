// T217: the Event plan in two windows, and its bars. The stored draft Spring (Start, Red, Blue) of every trial, the reading of the
// refusal at the pressed button and of a bar of choices. Written from the page of the task alone; the ways through the screen are those of T140, T142 and T216.
import type { Locator, Page } from "playwright";
import type { ConnectorsArea } from "../../src/public/leadgen/dynamic/l11/shared/model";
import { API, EDITOR, openStage, type Tab } from "./t39-stage";
import { openPlace } from "./quote-tabs";
import { bounds, check, dots, event, frame, grid, nameBox, plan, save, settings, shown, words } from "./t216";
import { button, read as readPage, same, shoot, showGrid, standing, there, visible, type Shot, type Which } from "./dyn-t142-page";

export { bounds, button, check, dots, event, frame, grid, nameBox, plan, readPage, same, save, settings, shoot, showGrid, shown, standing, there, words, type Shot, type Which };
export const OTHER = "Changed in another window. Copy your change, reload, then save again.";
export const BOTH: Which[] = ["Save", "Save settings"];
export const receiptOf = (which: Which) => which === "Save" ? "Saved" : "Saved.";
const LIST = EDITOR + "/admin/leadgen/quotes";
const nothing: Shot = async () => {};
export interface Put { match: string | undefined; /** The ETag a GET gives right before it. */ now: string; status: number; body: string }
export interface Win { p: Tab; puts: Put[]; answers: never[]; /** A fault of the network put in on purpose: the If-Match that goes out instead. */ forge?: (match: string | undefined, now: string) => string | undefined }

async function settled(p: Page) { await p.evaluate("document.fonts.ready"); await frame(p); }
export const cellOf = (p: Page) => button(p, /^\s*Save cell\s*$/).locator('xpath=ancestor::*[.//input[@name="event"] or .//input[@aria-label="Event name"]][1]');
async function choose(cell: Locator, name: RegExp) {
  const bar = button(cell, name), list = visible(cell, "select").filter({ has: cell.page().locator("option").filter({ hasText: name }) });
  await there("Choice " + name, bar.or(list));
  if (await bar.count()) return bar.first().click();
  await list.first().selectOption({ index: await list.first().locator("option").filter({ hasText: name }).evaluate((e: any) => e.index) });
}
/** Presses the event, types its name, Save cell: the change stands in the page alone. */
export async function rename(p: Page, old: string, name: string) {
  await (await there("Event " + old, event(p, old))).click();
  await (await there("Event name", nameBox(p))).fill(name);
  await button(cellOf(p), /^\s*Save cell\s*$/).click();
  await nameBox(p).waitFor({ state: "hidden" });
  await there("Event " + name, event(p, name));
  await frame(p);
}
/** Saves below and waits for its "Saved": the set-up's own way. */
async function good(p: Page) {
  const [res] = await Promise.all([p.waitForResponse(r => r.request().method() === "PUT" && /\/connectors$/.test(new URL(r.url()).pathname)), save(p).click()]);
  check(res.ok(), "The set-up's Save was refused", res.status());
  await there("Saved below", shown(p, "[data-l11-status]").filter({ hasText: /^\s*Saved\.?\s*$/i }));
  await frame(p);
}
export async function connections(p: Page) {
  const tab = shown(p, '[data-insp-screen="scr-event-plan"]');
  for (let n = 0; n < 5 && !await tab.count(); n++) { await openPlace(p, "dyn-connectors"); await tab.waitFor({ timeout: 800 }).catch(() => {}); }
  if (!await shown(p, "[data-l11-add]").count()) await button(p, /^\s*Connections\s*$/).first().click();
  await there("+ Connection", shown(p, "[data-l11-add]"));
  await settled(p);
}
async function addConnection(p: Page, kind: string, name: string, picture: string, shot: Shot) {
  await shown(p, "[data-l11-add]").click();
  const entry = await there(kind + " to add", button(shown(p, "[data-l11-picker]"), new RegExp("^\\s*" + kind + "\\s*$")));
  await settled(p);
  await shot("connections-add", p, "[data-l11-picker]");
  await entry.click();
  const box = shown(p, "[data-l11-editor]");
  await (await there("Name of the connection", shown(box, "input[name=name]"))).fill(name);
  if (kind === "Google Ads") await shown(box, "input[name=tag_id]").fill("AW-123456");
  await settled(p);
  await shot(picture, p, "[data-l11-editor]");
  await button(box, /^\s*Done\s*$/).click();
  await box.waitFor({ state: "hidden" });
  await good(p);
}
async function addEvent(p: Page, name: string) {
  const pine = name === "Start", table = grid(p);
  const row = shown(table, "tbody tr").filter({ has: words(p, pine ? /^Funnel started$/i : /^Purchase$/i) });
  const heads = await shown(table, "thead th").allInnerTexts(), col = heads.findIndex(t => t.toLowerCase().includes(pine ? "pine" : "shop"));
  check(col > 0 && await row.count() === 1, "The crossing for " + name + " isn't there", { heads, table: await table.innerText() });
  await button(shown(row, ":scope > :is(td,th)").nth(col), /^\s*\+\s*$/).click();
  await (await there("Event name", nameBox(p))).fill(name);
  const cell = cellOf(p);
  if (pine) await choose(cell, /^\s*Event\s*$/i);
  else {
    await button(cell, /^\s*\+?\s*Add field\s*$/i).click();
    await choose(cell, /^\s*transaction[ _]id\s*$/i);
    const more = shown(cell, "details:not([open]) > summary").filter({ hasNotText: /^Only when/i });
    if (!await shown(cell, "select[name=source_kind],button").filter({ hasText: /Fixed value/i }).count()) for (let i = 0; i < 6 && await more.count(); i++) await more.first().click();
    await choose(cell, /^\s*Fixed value\s*$/i);
    await shown(cell, "input[name=fixed]").or(cell.getByRole("textbox", { name: /^Fixed value$/i })).filter({ visible: true }).first().fill("Order1");
  }
  await button(cell, /^\s*Save cell\s*$/).click();
  await event(p, name).waitFor();
  await good(p);
}

/** The stored draft Spring with Start, Red and Blue, fresh; `shot` sees every screen on the way. */
export async function spring(width: number, shot: Shot = nothing) {
  const stage = await openStage({ runtimeAssets: true, seedOffers: false, usVisitor: true, ordinaryBrowser: true, hasTouch: width === 390 });
  try {
    const section = (name: string) => stage.section(name, [
      { type: "QuestionHeadline", question_id: "title", props: { text: name } },
      { type: "TextBlock", question_id: "line", props: { role: "body", text: name + " text" } },
      { type: "ContinueButton", question_id: "go", props: { label: "Continue" } },
    ], { vertical: "life" });
    const welcome = await section("Welcome"), details = await section("Details");
    const quote = await stage.send("POST", "/quotes", { quote_name: "Spring", activity: "quote_funnel", verticals: ["life"], status: "draft" });
    const id = String(quote.public_id), shared = "/quotes/" + id + "/shared-page", path = API + "/dyn/l11/quotes/" + id + "/connectors", edit = "/quotes/" + id + "/edit";
    if (!(await stage.send("GET", shared)).shared_page) await stage.send("POST", shared, {});
    await stage.send("PUT", shared, { slots: [{ kind: "fixed", section_id: welcome }] });
    await stage.pages(quote.funnels[0].variants[0].public_id, [details]);
    /** What a GET of the connectors address gives: the version and what is stored. */
    const stored = async () => {
      const r = await stage.ask(path, { method: "GET" }), tag = r.headers.get("etag");
      check(r.ok && tag, "The GET of the connectors needs an ETag", [r.status, tag]);
      const area = await r.json() as ConnectorsArea;
      return { tag, connectors: area.connectors, plan: area.plan, events: area.plan.flatMap(r => r.cells.map(c => c.event)) };
    };
    /** One window: the list of funnels, then Spring opened from it. Every PUT of the connectors is written down. */
    async function window(): Promise<Win> {
      const p = await stage.open(width, width === 390 ? 844 : 900), w: Win = { p, puts: [], answers: [] };
      p.setDefaultTimeout(6000);
      await p.route(u => u.pathname === path, async route => {
        const r = route.request();
        if (r.method() !== "PUT") return route.fallback();
        const headers = await r.allHeaders(), body = r.postData() ?? "", now = (await stored()).tag;
        if (w.forge) { const match = w.forge(headers["if-match"], now); if (match === undefined) delete headers["if-match"]; else headers["if-match"] = match; }
        const put: Put = { match: headers["if-match"], now, status: 0, body };
        w.puts.push(put);
        const res = await stage.ask(path, { method: "PUT", headers, body }), text = await res.text();
        put.status = res.status;
        await route.fulfill({ status: res.status, headers: Object.fromEntries(res.headers), body: text }).catch(() => {});
      });
      return w;
    }
    async function fromList(p: Page, look: Shot = nothing) {
      if (p.url() !== LIST) await p.goto(LIST);
      const link = await there("Spring in the list", shown(p, `a[href*="${edit}"]`));
      await settled(p);
      await look("funnel-list", p, "body");
      await Promise.all([p.waitForURL(u => u.pathname.endsWith(edit), { waitUntil: "load" }), link.click()]);
      await there("The tabs of the funnel editor", shown(p, ".lg-qgroups > [role=tab]"));
      await settled(p);
    }
    const here = await window(), { p } = here;
    await fromList(p, shot);
    await shot("screens-funnel", p, "body");
    await connections(p);
    await addConnection(p, "Amplitude", "Pine", "data-amplitude", shot);
    await addConnection(p, "Google Ads", "Shop", "data-ads", shot);
    await showGrid(p);
    for (const name of ["Start", "Red", "Blue"]) await addEvent(p, name);
    const first = await stored();
    same("The set-up must store Start, Red and Blue", [...first.events].sort(), ["Blue", "Red", "Start"]);
    /** Opened from the list, the Event plan stands there, nothing sent yet. */
    async function openPlan(w: Win) {
      await fromList(w.p);
      await showGrid(w.p);
      await there("Event Start", event(w.p, "Start"));
      w.puts.length = 0; w.p.asked.length = 0;
    }
    await p.goto(LIST);
    await openPlan(here);
    return { stage, here, p, width, first, stored,
      async second() { const w = await window(); await openPlan(w); return w; },
      async close() { await stage.close(); check(!stage.partner.length, "A partner was asked", stage.partner.map(l => l.split(" ")[0])); } };
  } catch (error) { await stage.close(); throw error; }
}
export type Spring = Awaited<ReturnType<typeof spring>>;
export async function inSpring(width: number, body: (s: Spring) => Promise<void>) {
  const s = await spring(width);
  try { await body(s); } finally { await s.close(); }
}
