import { setImmediate as settle } from "node:timers/promises";
import { runInNewContext } from "node:vm";
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from "vitest";
import { dialogs } from "./answer-dialog";
import admin from "../../src/admin/router";
import { collect, load, touch } from "../../src/admin/leadgen/inspector/binder";
import { CATALOGUE } from "../../src/admin/leadgen/inspector/catalogue.generated";
import { checkConformance, formatProblems } from "../../src/admin/leadgen/inspector/conformance";
import { inspectorClientScript } from "../../src/admin/leadgen/inspector/engine";
import { SPEC_FILES } from "../../src/admin/leadgen/inspector/spec";
import { spec } from "../../src/admin/leadgen/inspector/spec/screens-funnel";
import { inspectorWidgets } from "../../src/admin/leadgen/inspector/widgets";
import { PUBLISH_EDITOR_SCRIPT_V2 } from "../../src/admin/leadgen/quotes-tabs/funnel";
import { messagesScript } from "../../src/admin/leadgen/studio/messages";
import { withFrameDefaultOn } from "../../src/admin/leadgen/quotes-tabs/templates";
import { SITE_BRANDING_SCRIPT } from "../../src/admin/leadgen/quotes-tabs/shared";
import { resolveActivatedFunnel } from "../../src/public/leadgen/resolver";
import { ALL_KEYS } from "../../src/public/leadgen/dynamic/keys";
import { miniDocument, MiniNode } from "./mini-dom";
import { addSite, call, createDb, env, page, type SqliteDb } from "./x06-a2-sqlite";
import { markNewerEngine } from "./dyn-look-engine-marker";
export function publishCases() {

  beforeAll(()=>{vi.stubGlobal("__LG_DYN_LANES_OFF__",false);});
  const original = { other: { labels: ["  keep  "], enabled: false }, ga4_measurement_id: "G-OLD" };
  const analyticsId = "per-site/analytics-id-for-this-funnel-on-this-site";
  const api = "/api/admin/leadgen";
  type Entity = { id: number; public_id: string };
  type Quote = Entity & { funnels: { variants: Entity[] }[] };
  let db: SqliteDb;
  let quote: Quote;
  let activation: string;

  // DOM primitives used by the two islands when a control moves between parents.
  const domMethods: PropertyDescriptorMap = {
    contains: { value(this: MiniNode, node: MiniNode) { return this === node || this.all().includes(node); } },
    insertBefore: { value(this: MiniNode, node: MiniNode, next: MiniNode | null) {
      if (node === next) return node;
      node.parentNode?.removeChild(node);
      const at = next ? this.childNodes.indexOf(next) : this.childNodes.length;
      if (at < 0) throw new Error("Missing insertion point");
      this.childNodes.splice(at, 0, node);
      node.parentNode = this;
      return node;
    } },
  };
  beforeAll(() => {
    for (const [name, descriptor] of Object.entries(domMethods)) {
      Object.defineProperty(MiniNode.prototype, name, { ...descriptor, configurable: true });
    }
  });
  afterAll(() => {
    for (const name of Object.keys(domMethods)) Reflect.deleteProperty(MiniNode.prototype, name);
    vi.unstubAllGlobals();
  });

  async function request<T>(method: string, path: string, body: unknown, status = 200) {
    const result = await call(db, method, api + path, body);
    expect(result.status, path + " " + JSON.stringify(result.json)).toBe(status);
    return result.json as T;
  }

  beforeEach(async () => {
    db = createDb();
    quote = await request<Quote>("POST", "/quotes", { quote_name: "Member cover", activity: "quote_funnel", verticals: ["health"] }, 201);
    const quotePath = "/quotes/" + quote.public_id;
    activation = quotePath + "/activation";
    async function screen(name: string) {
      return request<Entity>("POST", "/sections", {
        section_name: name, headline_text: name, activity: "quote_funnel", vertical: "health", status: "active",
        content_json: { components: [{ type: "ContinueButton", question_id: "continue" }] },
      }, 201);
    }
    const welcome = await screen("Welcome");
    const details = await screen("Details");
    await request("PUT", quotePath + "/shared-page", { slots: [{ kind: "fixed", section_id: welcome.id }] });
    await request("PUT", "/variants/" + quote.funnels[0]!.variants[0]!.public_id, {
      pages: [{ slots: [{ kind: "fixed", section_id: details.id }] }],
    });
    addSite(db, "east", "East", "health");
    addSite(db, "west", "West", "health");
    await request("PUT", activation + "/west", { enabled: true, slug: "enrol", settings_overrides: original });
  });
  afterEach(() => { db.close(); });

  function resolve(site_id: string, quote_slug: string) {
    return resolveActivatedFunnel(env(db), { site_id, quote_slug, session_id: "browser" });
  }

  function stored() {
    return db.prepare(`SELECT id, site_id, quote_id, enabled, slug, settings_overrides_json
      FROM leadgen_site_quotes WHERE quote_id = ? ORDER BY site_id`).all(quote.id);
  }
  function writes() { return (db.prepare("SELECT total_changes() AS count").get() as { count: number }).count; }

  async function openPublish(width:number) {
    const path = "/admin/leadgen/quotes/" + quote.public_id + "/edit";
    const html = await page(db, path + "?inspector=2");
    const document = miniDocument(html);
    const script = withFrameDefaultOn(PUBLISH_EDITOR_SCRIPT_V2);
    const asked = dialogs(document);
    const window = Object.assign(new MiniNode("window"), { innerWidth:width, location: { href: path, hash: "", reload: vi.fn() } });
    const environment = env(db);
    const fetch = vi.fn((url: string, init?: RequestInit) => admin.request(url, init, environment));
    const context = { document, window, fetch, crypto, setTimeout, clearTimeout };
    expect(html.includes(script)).toBe(true);
    expect(html).toContain(SITE_BRANDING_SCRIPT);
    runInNewContext(messagesScript, context);
    runInNewContext(script, context);
    runInNewContext(SITE_BRANDING_SCRIPT, context);
    const list = document.getElementById("lg-activation-list")!;
    function source(site: string) {
      const row = list.querySelector('[data-site-id="' + site + '"]')!;
      return {
        row, toggle: row.querySelector("[data-site-enabled]")!, address: row.querySelector("[data-site-slug]")!,
        visitors: row.querySelector("[data-preview-url]")!, analytics: row.querySelector("[data-site-analytics]")!,
        save: row.querySelector("[data-save-activation]")!, deactivate: row.querySelector("[data-deactivate]")!,
      };
    }
    const east = source("east"), west = source("west");
    const inspector = runInNewContext(inspectorClientScript() + "\nwindow.__LG_INSPECTOR__", context);
    inspector.populate("fn-publish", quote);
    const field = (id: string) => document.querySelector('[data-insp-control="fn-publish/' + id + '"]')!;
    const requests = () => fetch.mock.calls.filter(([, init]) => init?.method && init.method !== "GET")
      .map(([url, init]) => ({ url, method: init!.method, body: init!.body && JSON.parse(String(init!.body)) }));
    return { inspector, document, east, west, field, requests, asked };
  }


  for(const width of [390,1280]) it(`T470.1-19 P10:R8-024 Publish twice without edits ${width}`, async () => {
    const before=stored();
    const first=await resolve("west","enrol");
    expect(first?.ga4_measurement_id).toBe(original.ga4_measurement_id);
    const {west,document}=await openPublish(width);
    document.querySelector('[data-insp-tab-btn="Sites"]')!.click();
    west.row.setAttribute("open","");
    for(const n of [1,2]){
      expect(west.analytics.value).toBe(original.ga4_measurement_id);
      west.save.click();
      await settle();
      expect(stored(),"Publish Save "+n+" must preserve all overrides").toEqual(before);
      const after=await resolve("west","enrol");
      expect(after?.ga4_measurement_id,"Publish Save "+n+" visitor GA").toBe(first?.ga4_measurement_id);
    }
    expect((await openPublish(width)).west.analytics.value).toBe(original.ga4_measurement_id);
  });
}
