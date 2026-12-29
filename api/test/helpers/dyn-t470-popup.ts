import { createContext, Script } from "node:vm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { dynQuoteTabs } from "../../src/admin/leadgen/dynamic/slots";
import { inspectorClientScript, renderInspectorV2 } from "../../src/admin/leadgen/inspector/engine";
import { studioRecordsScript } from "../../src/admin/leadgen/inspector/studio-records";
import { newPopupScript } from "../../src/admin/leadgen/studio/new-popup";
import admin from "../../src/admin/router";
import { ensureDynamicRegistered } from "../../src/public/leadgen/dynamic";
import { resolveQuoteDyn } from "../../src/public/leadgen/resolver";
import { ctxCapture } from "./leadgen-analytics-harness";
import { miniDocument, type MiniNode } from "./mini-dom";
import { createDb, env, type SqliteDb } from "./x06-a2-sqlite";
export function popupCases() {
  // The funnel's pop-up rules are one stored list with several writers: the menus (studio/new-popup.ts), the settings of
  // the open pop-up (inspector/studio-records.ts) and the Pop-ups tab (l7/popups-tab-script.ts). None of them may remove a
  // rule it never saw. Real scripts against the real server, without a browser.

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
  async function studio(width: number) {
    const content = { components: buttons() };
    const document = miniDocument(`<button id="lg-section-save"></button><button data-part-id="part-scratch" data-part-seed='{"type":"Stack","defaultProps":{}}'></button>`
      + renderInspectorV2({ live: false, quoteId: 1, sectionPublicId: exit } as any, { entries: ["part-older", "part-exit-offer", "part-popup"] } as any));
    const window: Obj = { innerWidth:width, location: { search: "" }, addEventListener() {} };
    const context = createContext({ document, window, URLSearchParams, fetch: server, dirty: false, setTimeout, console });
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
      read: () => record.rules,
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


  for (const width of [390,1280]) it(`T470.1-3 P10:R8-160 new and legacy overlap on Save ${width}`, async () => {
    const legacy = stored();
    legacy[1]!.if_another_open = "skip_time";
    expect((await put(legacy)).status).toBe(200);
    const page = await studio(width);
    await page.open();
    const popup = (await page.pick())!;
    await page.saveSection();
    expect(await page.change("shape", "sheet")).toBe("");
    const reopened = await studio(width);
    await reopened.open();
    expect(await visitorLoads()).toContain(popup.id);
    for (const rules of [stored(), reopened.read()]) {
      expect(rules.slice(0,2)).toEqual([{ ...legacy[0], shape:"sheet" }, legacy[1]]);
      const seen = rules.find((r: Obj) => r.popup === popup.id)?.if_another_open;
      expect(seen, `New Scratch card → Save → reopen saw ${seen}, expected Wait, then open`).toBe("wait_then_open");
    }
  });
}
