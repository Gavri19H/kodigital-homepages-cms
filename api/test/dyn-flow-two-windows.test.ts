// Two windows on one funnel's Flow settings: the Flow tab and the settings panel, the shipped scripts over the real routes, no browser.
// The same setting changed twice is named once and the next Save is a decision; different settings, and different rows of a list, both
// stay; a save whose answer was lost is taken for the window's own. Run: cd api && npx vitest run test/dyn-flow-two-windows.test.ts
import { createContext, runInContext, runInNewContext } from "node:vm";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { dynQuoteTabs } from "../src/admin/leadgen/dynamic/slots";
import { inspectorClientScript, renderInspectorV2 } from "../src/admin/leadgen/inspector/engine";
import { studioRecordsScript } from "../src/admin/leadgen/inspector/studio-records";
import admin from "../src/admin/router";
import { mintPublicId } from "../src/leadgen/ids";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import type { L12Settings } from "../src/public/leadgen/dynamic/l12/area";
import { markNewerEngine } from "./helpers/dyn-look-engine-marker";
import { miniDocument } from "./helpers/mini-dom";
import { createDb, env, type SqliteDb } from "./helpers/x06-a2-sqlite";

const [first, second, third, fourth] = [1, 2, 3, 4].map(() => mintPublicId("section")) as [string, string, string, string], url = "/api/admin/leadgen/dyn/l12/flow?quote_id=1";
const start: L12Settings = { v: 1, remember: { days: 5 }, links: [{ id: "k1", section: first, who: "anyone" }], screens: [{ section: second, report_name: "Second" }] } as never;
const told = (names: string) => `Someone else changed ${names}. Save again to use yours.`;
const LOST = "No answer from the server, so it isn't sure that this is stored. Save again.";

describe("two windows on the Flow settings", () => {
  let db: SqliteDb, bindings: ReturnType<typeof env>;
  beforeAll(() => { vi.stubGlobal("__LG_DYN_LANES_OFF__", false); ensureDynamicRegistered(); });
  afterAll(() => vi.unstubAllGlobals());
  beforeEach(async () => {
    db = createDb();
    bindings = env(db);
    db.prepare("INSERT INTO leadgen_quotes (id, public_id, quote_name, activity, verticals_json) VALUES (1, ?, 'Flow', 'quote_funnel', '[]')").run(mintPublicId("quote"));
    db.prepare("INSERT INTO leadgen_funnels (id, public_id, quote_id, funnel_name, status) VALUES (1, ?, 1, 'Flow', 'active')").run(mintPublicId("funnel"));
    await markNewerEngine(db);
    db.prepare("INSERT INTO leadgen_funnel_variants (id, public_id, funnel_id) VALUES (1, ?, 1)").run(mintPublicId("funnel_variant"));
    for (const [i, id] of [first, second, third, fourth].entries()) {
      db.prepare("INSERT INTO leadgen_sections (id, public_id, section_name, activity, vertical, headline_text, content_json) VALUES (?, ?, ?, 'quote_funnel', 'life', 'Page', '{\"components\":[]}')").run(i + 1, id, `Page ${i + 1}`);
      db.prepare("INSERT INTO leadgen_funnel_variant_sections (variant_id, section_id, position) VALUES (1, ?, ?)").run(i + 1, i);
    }
    expect((await admin.request(url, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(start) }, bindings)).status).toBe(200);
  });
  afterEach(() => { db.close(); });
  const stored = () => JSON.parse((db.prepare("SELECT json FROM leadgen_dyn_quote_settings WHERE quote_id = 1 AND area = 'flow'").get() as { json: string }).json) as Record<string, any>;
  type Net = { lose: boolean; puts: number; before: (() => Promise<unknown>) | null };
  const over = (net: Net) => async (path: string, init: RequestInit = {}) => {
    const put = init.method === "PUT";
    if (put && net.before) { const act = net.before; net.before = null; await act(); }
    const reply = await admin.request(path, init, bindings);
    if (put) { net.puts++; if (net.lose) { net.lose = false; throw new TypeError("Failed to fetch"); } }
    return reply;
  };
  async function tab() {
    const net: Net = { lose: false, puts: 0, before: null }, flow = dynQuoteTabs().find(item => item.key === "flow")!;
    const document = miniDocument(`<div data-quote-public-id="lgq_x">${await flow.render({ quoteId: 1, db: bindings.DB })}</div>`), form = document.querySelector("[data-l12-flow]")!;
    runInNewContext(flow.script!, { document, fetch: over(net), navigator: {} });
    await vi.waitFor(() => expect(form.querySelector("fieldset")!.hasAttribute("disabled")).toBe(false));
    const status = form.querySelector("[data-l12-status]")!, button = form.querySelector("[data-l12-save]")!;
    const type = (node: any, value: string | boolean) => { if (typeof value === "boolean") node.checked = value; else node.value = value; node.fire("input"); node.fire("change"); };
    return { net, form, button, set: (name: string, value: string | boolean) => type(form.querySelector(`[name="${name}"]`)!, value),
      screen: (id: string, name: string, value: string) => type(form.querySelector(`[data-l12-screen="${id}"]`)!.querySelector(`[name="${name}"]`)!, value),
      link(id: string, section: string) { type(form.querySelector(`[data-l12-link="${id}"]`)!.querySelector('[name="section"]')!, section); },
      add(section: string) { form.querySelector("[data-l12-add]")!.click(); type(form.querySelectorAll("[data-l12-link]").at(-1)!.querySelector('[name="section"]')!, section); },
      async save() { status.textContent = ""; button.click(); await vi.waitFor(() => { expect(status.textContent).not.toBe(""); expect(form.querySelector("fieldset")!.hasAttribute("disabled")).toBe(false); }); return status.textContent; } };
  }
  /** The settings panel on the same funnel: its own record of the Flow settings and the save its buttons use. */
  async function panel() {
    const net: Net = { lose: false, puts: 0, before: null }, document = miniDocument(renderInspectorV2({ quoteId: 1, sectionPublicId: first, live: false }, { entries: ["fn-visits"] }));
    const window = { location: { search: "" } } as any, context = createContext({ document, window, location: window.location, URLSearchParams, fetch: over(net) });
    let flow: any;
    runInContext(inspectorClientScript(), context);
    const register = window.__LG_INSPECTOR__.records;
    window.__LG_INSPECTOR__.records = (owner: string, provider: unknown) => { if (owner === "quote-area:flow") flow = provider; register(owner, provider); };
    runInContext(studioRecordsScript(), context);
    let shown = JSON.parse(JSON.stringify(await flow.read()));
    return { net, async save(change: (settings: any) => void, path: string): Promise<string> { change(shown); try { await flow.write(JSON.parse(JSON.stringify(shown)), [path]); return "Saved"; } catch (error) { return (error as Error).message; } } };
  }

  it("the tab: the same setting is named once, what was typed stays, and the next Save uses it", async () => {
    const [a, b] = [await tab(), await tab()];
    a.set("days", "9");
    expect(await a.save()).toBe("Saved");
    b.set("days", "30");
    expect(await b.save()).toBe(told("Remember progress"));
    expect([stored().remember, b.form.querySelector('[name="days"]')!.value, b.net.puts]).toEqual([{ days: 9 }, "30", 0]);
    expect(await b.save()).toBe("Saved");
    expect(stored().remember).toEqual({ days: 30 });
  });
  it("the tab: different settings, different screens and different fields of one screen all stay", async () => {
    const [a, b] = [await tab(), await tab()];
    a.set("days", "9");
    a.screen(first, "report_name", "First");
    a.screen(second, "address", "second");
    await a.save();
    b.set("codes", true);
    b.screen(second, "report_name", "Mine");
    expect(await b.save()).toBe("Saved");
    expect(stored()).toMatchObject({ remember: { days: 9 }, codes: true });
    expect(stored().screens).toEqual(expect.arrayContaining([{ section: first, report_name: "First" }, { section: second, report_name: "Mine", address: "second" }]));
  });
  it("the tab: the clash names the setting and its screen", async () => {
    const [a, b] = [await tab(), await tab()];
    a.screen(second, "report_name", "Theirs");
    await a.save();
    b.screen(second, "report_name", "Mine");
    b.set("codes", true);
    expect(await b.save()).toBe(told('Name in reports on "Page 2"'));
    expect(stored().codes).toBeUndefined();
    expect(await b.save()).toBe("Saved");
    expect(stored()).toMatchObject({ codes: true, screens: [{ section: second, report_name: "Mine" }] });
  });
  it("the tab: a link added in each window: both links are kept, each with its own id, and can be changed afterwards", async () => {
    const [a, b] = [await tab(), await tab()];
    a.add(second);
    expect(await a.save()).toBe("Saved");
    b.add(third);
    expect(await b.save()).toBe("Saved");
    const links = stored().links as { id: string; section: string }[];
    expect(links.map(link => link.section)).toEqual([first, second, third]);
    expect(new Set(links.map(link => link.id)).size).toBe(3);
    b.link(links[2]!.id, fourth);
    expect(await b.save()).toBe("Saved");
    expect((stored().links as { section: string }[]).map(link => link.section)).toEqual([first, second, fourth]);
  });
  it.each(["days", "link"])("the tab: the answer to a save is lost, then changed again (%s): taken for its own, no clash, no reload", async what => {
    const a = await tab();
    if (what === "days") a.set("days", "9"); else a.add(second);
    a.net.lose = true;
    expect(await a.save()).toBe(LOST);
    expect(what === "days" ? stored().remember.days : stored().links.length).toBe(what === "days" ? 9 : 2);
    expect(a.button.disabled).toBe(false);
    if (what === "days") a.set("days", "10"); else a.add(third);
    expect(await a.save()).toBe("Saved");
    if (what === "days") expect(stored().remember).toEqual({ days: 10 });
    else expect((stored().links as { section: string }[]).map(link => link.section)).toEqual([first, second, third]);
  });
  it("the tab: the answer lost, then put back to the old value: Save is on and stores the old value", async () => {
    const a = await tab();
    a.set("days", "9");
    a.net.lose = true;
    await a.save();
    a.set("days", "5");
    expect(a.button.disabled).toBe(false);
    expect(await a.save()).toBe("Saved");
    expect(stored()).toEqual(start);
  });
  it("the tab: the answer lost, and somebody else changed it since: named", async () => {
    const a = await tab();
    a.set("days", "9");
    a.net.lose = true;
    await a.save();
    const b = await tab();
    b.set("days", "30");
    await b.save();
    a.set("days", "10");
    expect(await a.save()).toBe(told("Remember progress"));
    expect(stored().remember).toEqual({ days: 30 });
  });
  it("the tab: another save lands between the read and the write: both stay", async () => {
    const [a, b] = [await tab(), await tab()];
    b.set("codes", true);
    b.net.before = async () => { a.set("days", "9"); await a.save(); };
    expect(await b.save()).toBe("Saved");
    expect(stored()).toMatchObject({ codes: true, remember: { days: 9 } });
  });
  it.each([["remember", { days: 9 }, { days: 30 }, "Remember progress"], ["ads", { extra_click_ids: ["one"] }, { extra_click_ids: ["two"] }, "Keep ad details"],
    ["test_all", true, undefined, "Treat every visit as a test"]] as const)("the panel: %s changed in both windows is named, and the next Save uses this window's", async (key, theirs, mine, name) => {
    if (key === "test_all") { const p = await panel(); await p.save(s => { s.test_all = true; }, key); }
    const [a, b] = [await panel(), await panel()];
    const put = (value: unknown) => (s: any) => { if (value === undefined) delete s[key]; else s[key] = value; };
    if (key === "test_all") { expect(await a.save(put(undefined), key)).toBe("Saved"); expect(await b.save(put(undefined), key)).toBe("Saved"); return; }
    expect(await a.save(put(theirs), key)).toBe("Saved");
    expect(await b.save(put(mine), key)).toBe(told(name));
    expect(stored()[key]).toEqual(theirs);
    expect(await b.save(() => {}, key)).toBe("Saved");
    expect(stored()[key]).toEqual(mine);
  });
  it("the panel and the tab on one list: a lost answer in the panel is its own, the tab's row stays", async () => {
    const [p, t] = [await panel(), await tab()];
    p.net.lose = true;
    expect(await p.save(s => { s.screens.push({ section: first, report_name: "First" }); }, "screens")).not.toBe("Saved");
    expect(stored().screens).toHaveLength(2);
    t.screen(second, "address", "second");
    expect(await t.save()).toBe("Saved");
    expect(await p.save(s => { s.screens[1].report_name = "Again"; }, "screens")).toBe("Saved");
    expect(stored().screens).toEqual([{ section: second, report_name: "Second", address: "second" }, { section: first, report_name: "Again" }]);
  });
  it("nothing changed: neither sends anything", async () => {
    const t = await tab();
    t.button.disabled = false;
    expect(await t.save()).toBe("Nothing to save.");
    expect(t.net.puts).toBe(0);
  });
});
