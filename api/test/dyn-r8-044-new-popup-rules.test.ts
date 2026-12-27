import { popupDocument, popupGlobals, ruleRows, ruleDetail, changeRuleField } from "./helpers/popup-tab";
// The funnel's pop-up rules are one stored list with several writers: the menus (studio/new-popup.ts), the settings of
// the open pop-up (inspector/studio-records.ts) and the Pop-ups tab (l7/popups-tab-script.ts). None of them may remove a
// rule it never saw. Real scripts against the real server, without a browser.
import { createContext, Script } from "node:vm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { dynQuoteTabs } from "../src/admin/leadgen/dynamic/slots";
import { inspectorClientScript, renderInspectorV2 } from "../src/admin/leadgen/inspector/engine";
import { studioRecordsScript } from "../src/admin/leadgen/inspector/studio-records";
import { newPopupScript } from "../src/admin/leadgen/studio/new-popup";
import admin from "../src/admin/router";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { resolveQuoteDyn } from "../src/public/leadgen/resolver";
import { ctxCapture } from "./helpers/leadgen-analytics-harness";
import { miniDocument, type MiniNode } from "./helpers/mini-dom";
import { createDb, env, type SqliteDb } from "./helpers/x06-a2-sqlite";

type Obj = Record<string, any>;
const quote = "lgq_00000000000000000000000001", exit = "lgs_00000000000000000000000SCR", other = "lgs_00000000000000000000000THR";
const RULES = "/dyn/l7/settings";
let db: SqliteDb;
/** Stands between a page and the server for one request. "lost": the server took it, the answer never came. */
let between: ((method: string, path: string, take: () => Promise<Response>) => Promise<Response> | null) | null;
let writes: Obj[][];

async function server(path: string, init: Obj = {}) {
  const method = init.method ?? "GET", { ctx, promises } = ctxCapture();
  const take = async () => {
    const res = await admin.request(path, { method, headers: init.headers, body: init.body }, env(db), ctx);
    await Promise.allSettled(promises);
    if (method === "PUT" && path.includes(RULES) && res.ok) writes.push(stored());
    return res;
  };
  return between?.(method, path, take) ?? take();
}
const stored = (): Obj[] => JSON.parse((db.prepare("SELECT json FROM leadgen_dyn_quote_settings WHERE area = 'popups'").get() as Obj | undefined)?.json ?? '{"rules":[]}').rules;
const names = () => stored().map(rule => (db.prepare("SELECT section_name AS n FROM leadgen_sections WHERE public_id = ?").get(rule.popup) as Obj).n);
const put = (rules: Obj[]) => server("/api/admin/leadgen" + RULES + "?quote=" + quote, { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ rules }) });
/** What a colleague's window stores meanwhile. */
const colleague = (change: (rules: Obj[]) => Obj[]) => db.prepare("UPDATE leadgen_dyn_quote_settings SET json = ? WHERE area = 'popups'").run(JSON.stringify({ rules: change(stored()) }));
const settle = () => new Promise(resolve => setTimeout(resolve, 60));
const isRulePut = (method: string, path: string) => method === "PUT" && path.includes(RULES);

beforeEach(async () => {
  ensureDynamicRegistered();
  db = createDb();
  between = null;
  writes = [];
  db.prepare("INSERT INTO leadgen_quotes (id, public_id, quote_name, activity, verticals_json) VALUES (1, ?, 'Harbour', 'quote_funnel', '[]')").run(quote);
  db.prepare("INSERT INTO leadgen_funnels (id, public_id, quote_id, funnel_name, status) VALUES (1, 'lgf_00000000000000000000000001', 1, 'Way', 'active')").run();
  for (const [id, name] of [[exit, "Exit offer"], [other, "Other"]]) {
    db.prepare("INSERT INTO leadgen_sections (public_id, section_name, activity, vertical, headline_text, content_json, display_mode) VALUES (?, ?, 'quote_funnel', 'life', 'Wait', ?, 'popup')").run(id, name, JSON.stringify({ components: buttons() }));
  }
  const rule = (id: string, popup: string) => ({ id, popup, trigger: { kind: "leave" }, where: [], once: true });
  expect((await put([rule("exitrule", exit), rule("otherrule", other)])).status).toBe(200);
  writes = [];
});
afterEach(() => { db.close(); });
const buttons = (): Obj[] => [
  { type: "ContinueButton", question_id: "claim", props: { dyn: { button_action: { do: "price_list", list: "x", close_popup: true } } } },
  { type: "ContinueButton", question_id: "b1", props: {} }, { type: "ContinueButton", question_id: "b2", props: {} }];

/** The Studio with the pop-up "Exit offer" open: its settings, its menus and its Save. */
async function studio() {
  const content = { components: buttons() };
  const document = miniDocument(`<button id="lg-section-save"></button><button data-part-id="part-scratch" data-part-seed='{"type":"Stack","defaultProps":{}}'></button>`
    + renderInspectorV2({ live: false, quoteId: 1, sectionPublicId: exit } as any, { entries: ["part-older", "part-exit-offer", "part-popup"] } as any));
  const window: Obj = { location: { search: "" }, addEventListener() {} };
  const context = createContext({ ...popupGlobals, document, window, URLSearchParams, fetch: server, dirty: false, setTimeout, console });
  new Script(inspectorClientScript()).runInContext(context);
  const client = window.__LG_INSPECTOR__, state = { public_id: exit, display_mode: "popup", content };
  let picked = "b1", provider: Obj | undefined;
  client.studio = { state: () => state, selected: () => content.components.find(part => part.question_id === picked), draftSection: () => ({ content, activity: "quote_funnel", vertical: "life" }), on() {} };
  client.records("section", { label: "Section", read: () => ({ public_id: exit, display_mode: "popup", dyn: {} }), write() {} });
  const register = client.records;
  client.records = (owner: string, given: Obj, ...rest: unknown[]) => { if (owner === "quote-area:popups") provider = given; register(owner, given, ...rest); };
  new Script(studioRecordsScript()).runInContext(context);
  const walk = (nodes: Obj[], depth: number, visit: (node: Obj) => void): void => nodes.forEach(node => { visit(node); walk(node.children ?? [], depth + 1, visit); });
  let ids = 0;
  new Function("inspectorApi", "document", "window", "fetch", "state", "walkTree", "makeInspectorNode", "studioSaveButton", "saveBusy", "savedSectionBody", newPopupScript)(
    client, document, window, server, state, walk, (type: string) => ({ type, question_id: "n" + ++ids, props: {} }), {}, () => false, { content_json: JSON.stringify(content) });
  const host = Object.assign(document.createElement("p"), { isConnected: true }) as MiniNode;
  let record: Obj;
  const page = {
    host,
    async open() { expect(await client.openPopupRule(null)).toBeTruthy(); await settle(); record = JSON.parse(JSON.stringify(await provider!.read())); },
    async pick(part = "b1") {
      picked = part;
      const popup = await client.studio.newPopup("scratch", part, quote, host) as Obj | null;
      if (popup) content.components.find(node => node.question_id === part)!.props = { dyn: { button_action: { do: "popup_open", popup: popup.id } } };
      return popup;
    },
    async undoAndRemove(popup: Obj, part = "b1") {
      content.components.find(node => node.question_id === part)!.props = {};
      client.studio.newPopupLeft(popup.id, host);
      host.querySelectorAll("button").find(el => el.textContent === "Remove it")!.click();
      await settle();
    },
    /** Changes one setting of the open pop-up's rule and saves the pop-up settings, as the page's Save does. */
    change(key: string, value: unknown) { record.rules[0][key] = value; return page.save(key); },
    save(...keys: string[]): Promise<string> { return Promise.resolve(provider!.write(JSON.parse(JSON.stringify(record)), keys.map(key => "rules.0." + key))).then(() => "", (error: Error) => error.message); },
    async saveSection() {
      const res = await server("/api/admin/leadgen/sections/" + exit, { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ content_json: content }) });
      expect(res.status).toBe(200);
    },
  };
  return page;
}
/** The pop-ups the visitor's page loads for this funnel. */
async function visitorLoads() {
  const settings = (db.prepare("SELECT json_group_object(area, json) AS j FROM leadgen_dyn_quote_settings WHERE quote_id = 1").get() as Obj).j;
  return [...(await resolveQuoteDyn(env(db).DB, settings, { quoteId: 1, funnelId: 1, variantId: 1 } as any)).popupIds];
}

describe("one page", () => {
  it.each(["before", "after"])("the pop-up settings opened %s the pick: one Save keeps the new pop-up's rule, and visitors get the pop-up", async when => {
    const page = await studio();
    if (when === "before") await page.open();
    const popup = (await page.pick())!;
    if (when === "after") await page.open();
    await page.saveSection();
    expect(await page.change("once", false)).toBe("");
    expect(names()).toEqual(["Exit offer", "Other", "Scratch card"]);
    expect(stored()[0]!.once).toBe(false);
    expect(await visitorLoads()).toContain(popup.id);
    // And the next one, from the same open page.
    expect(await page.change("shape", "sheet")).toBe("");
    expect([names().length, stored()[0]!.shape, stored()[0]!.once]).toEqual([3, "sheet", false]);
  });

  it("two pop-ups, a Save between them and one after", async () => {
    const page = await studio();
    await page.open();
    await page.pick("b1");
    expect(await page.change("once", false)).toBe("");
    await page.pick("b2");
    expect(await page.change("shape", "sheet")).toBe("");
    expect(names()).toEqual(["Exit offer", "Other", "Scratch card", "Scratch card 2"]);
  });

  it.each(["before", "after"])("Undo and “Remove it”, settings opened %s the pick: the next Save is taken and never brings the rule back", async when => {
    const page = await studio();
    if (when === "before") await page.open();
    const popup = (await page.pick())!;
    if (when === "after") await page.open();
    await page.undoAndRemove(popup);
    expect(await page.change("once", false)).toBe("");
    expect([names(), stored()[0]!.once]).toEqual([["Exit offer", "Other"], false]);
  });

  it("a second pop-up while the settings are being saved: whichever arrives first, both count", async () => {
    for (const late of ["the settings", "the pop-up"]) {
      const page = await studio(), before = stored().length;
      await page.open();
      let free!: () => void, held = false;
      const gate = new Promise<void>(resolve => { free = resolve; });
      between = (method, path, take) => {
        if (!isRulePut(method, path) || held) return null;
        held = true;
        return gate.then(take);
      };
      const once = stored()[0]!.once;
      const first: Promise<unknown> = late === "the settings" ? page.change("once", !once) : page.pick();
      await settle();
      const second: Promise<unknown> = late === "the settings" ? page.pick() : page.change("once", !once);
      await second;
      free();
      expect(await Promise.all([first, second].map(p => p.then(got => got === "" || !!(got as Obj)?.id)))).toEqual([true, true]);
      expect([late, stored().length, stored()[0]!.once]).toEqual([late, before + 1, !once]);
      between = null;
    }
  });

  it.each(["lost", "never sent"])("the settings' answer never comes (%s): the next Save goes on, with the new pop-up's rule", async how => {
    const page = await studio();
    await page.open();
    await page.pick("b1");
    let hit = false;
    between = (method, path, take) => {
      if (!isRulePut(method, path) || hit) return null;
      hit = true;
      return (how === "lost" ? take() : Promise.resolve()).then(() => { throw new TypeError("Failed to fetch"); });
    };
    expect(await page.change("once", false)).not.toBe("");
    await page.pick("b2");
    expect(await page.save("once")).toBe("");
    expect([names().length, stored()[0]!.once]).toEqual([4, false]);
  });
});

describe("somebody else at the same time", () => {
  it("another rule, or another setting of this rule: both changes stand", async () => {
    const page = await studio();
    await page.open();
    colleague(([mine, second]) => [{ ...second!, once: false }, { ...mine!, shape: "sheet" }]); // also in another order
    expect(await page.change("once", false)).toBe("");
    expect(stored()).toMatchObject([{ id: "otherrule", once: false }, { id: "exitrule", once: false, shape: "sheet" }]);
  });

  it("the same setting: said once, nothing is stored; the next Save counts", async () => {
    const page = await studio();
    await page.open();
    colleague(([mine, ...rest]) => [{ ...mine!, shape: "sheet" }, ...rest]);
    expect(await page.change("shape", "card")).toBe("Someone else changed this setting. Save again to use yours.");
    expect([stored()[0]!.shape, writes]).toEqual(["sheet", []]);
    expect(await page.save("shape")).toBe("");
    expect(stored()[0]!.shape).toBe("card");
  });

  it("the rule was removed: said, and it is not brought back", async () => {
    const page = await studio();
    await page.open();
    colleague(([, second]) => [second!]);
    expect(await page.change("once", false)).toBe("This pop-up rule changed in another editor. Reload the page to review it.");
    expect(names()).toEqual(["Other"]);
  });

  it("a rule stored while the menu stores its own: both stay, and never more than one pop-up is made", async () => {
    const page = await studio();
    let hits = 0;
    between = (method, path, take) => {
      if (!isRulePut(method, path) || ++hits > 1) return null;
      colleague(rules => [...rules, { ...rules[1]!, id: "colleague" }]);
      return take();
    };
    expect(await page.pick()).toBeTruthy();
    expect(names()).toEqual(["Exit offer", "Other", "Other", "Scratch card"]);
  });
});

describe("the Pop-ups tab in another window", () => {
  async function tab() {
    const found = dynQuoteTabs().find(item => item.key === "popups")!;
    const document = popupDocument(await found.render({ db: env(db).DB, quoteId: 1 }));
    new Script(found.script!).runInContext(createContext({ ...popupGlobals, document, window: { ...popupGlobals, location: { search: "" }, addEventListener() { } }, fetch: server }));
    await vi.waitFor(() => expect(ruleRows(document)).toHaveLength(stored().length));
    const save = document.querySelector("[data-l7-save]")!, status = document.querySelector("[data-l7-status]")!;
    return {
      document,
      async everyTime() {
        const often = ruleDetail(document, 0).querySelector('[name="once"]')!;
        changeRuleField(document, 0, "once", often.value === "always" ? "visitor" : "always");
        save.click();
        await settle();
        return status.textContent;
      },
    };
  }
  it("is refused in words when a menu made a pop-up since; opened again it saves, twice in a row", async () => {
    const old = await tab(), page = await studio();
    await page.pick();
    expect(await old.everyTime()).toBe("Changed in another window. Copy your change, reload, then save again.");
    expect([names(), stored()[0]!.once]).toEqual([["Exit offer", "Other", "Scratch card"], true]);
    const fresh = await tab();
    expect(await fresh.everyTime()).toBe("Saved.");
    expect(await fresh.everyTime()).toBe("Saved.");
    expect(names()).toHaveLength(3);
  });
  it("one window: the table and the settings panel beside it save in turn, and nobody is refused", async () => {
    const events: Obj = {};
    const found = dynQuoteTabs().find(item => item.key === "popups")!;
    const document = popupDocument('<div id="lg-quote-editor"></div>' + await found.render({ db: env(db).DB, quoteId: 1 })
      + renderInspectorV2({ live: false, quoteId: 1 } as any, { entries: ["part-older", "fn-popups"] } as any)) as Obj;
    // The page's own events, which the small DOM does not carry.
    document.addEventListener = (type: string, fn: () => void) => { (events[type] ??= []).push(fn); };
    const dispatchEvent = (event: Obj) => (events[event.type] ?? []).forEach((fn: (e: Obj) => void) => fn(event));
    document.dispatchEvent = dispatchEvent;
    document.querySelector("[data-l7-quote]").dispatchEvent = dispatchEvent;
    const window: Obj = { location: { search: "" }, addEventListener() {}, crypto };
    const context = createContext({
      ...popupGlobals, document, window, URLSearchParams, fetch: server, dirty: false, setTimeout, console, crypto,
      CustomEvent: class { type: string; detail: unknown; constructor(type: string, init: Obj) { this.type = type; this.detail = init.detail; } } });
    new Script(inspectorClientScript()).runInContext(context);
    let provider!: Obj;
    const client = window.__LG_INSPECTOR__, register = client.records;
    client.records = (owner: string, given: Obj, ...rest: unknown[]) => { if (owner === "quote-area:popups") provider = given; register(owner, given, ...rest); };
    client.funnelContext = async () => ({ quote_id: 1 });
    new Script(studioRecordsScript()).runInContext(context);
    new Script(found.script!).runInContext(context);
    await vi.waitFor(() => expect(ruleRows(document as ReturnType<typeof popupDocument>)).toHaveLength(2));
    await settle();
    const status = document.querySelector("[data-l7-status]"), save = document.querySelector("[data-l7-save]");
    const often = async (value: string) => {
      changeRuleField(document as ReturnType<typeof popupDocument>, 0, "once", value);
      save.click();
      await settle();
      return status.textContent;
    };
    const overlap = async (value: string) => {
      const record = JSON.parse(JSON.stringify(await provider.read()));
      record.rules[0].if_another_open = value;
      return Promise.resolve(provider.write(record, ["rules.0.if_another_open"])).then(() => "", (error: Error) => error.message);
    };
    expect([await overlap("wait_then_open"), await often("always"), await overlap("replace"), await often("visitor")]).toEqual(["", "Saved.", "", "Saved."]);
    expect(stored()[0]).toMatchObject({ if_another_open: "replace", once: true });
  });
  it("is refused when it empties the list too", async () => {
    const path = "/api/admin/leadgen" + RULES + "?quote=" + quote, tag = (await server(path)).headers.get("ETag");
    await (await studio()).pick();
    const res = await server(path, { method: "PUT", headers: { "content-type": "application/json", ...(tag && { "If-Match": tag }) }, body: '{"rules":[]}' });
    expect([res.status, names().length]).toEqual([412, 3]);
  });
});
