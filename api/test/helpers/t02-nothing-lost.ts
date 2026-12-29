import { fixtureRevision } from "./variables-fixture";
// T02 kit: the real admin router and the real visitor router over one in-memory database, both opened in one Chromium
// the way a person opens them. Nothing leaves this machine: every request that is not the editor's or the visitor
// page's is answered here or cut off, and what the server sends to a partner is caught and kept.
import { chromium, type Browser, type Page } from "playwright";
import { vi } from "vitest";
import admin from "../../src/admin/router";
import { ensureDynamicRegistered } from "../../src/public/leadgen/dynamic";
import { leadgenPublicRouter } from "../../src/public/leadgen/runtime-routes";
import { snapshotToSql } from "../../scripts/dyn-guard/seed-sql";
import { ctxCapture, makeKvStub } from "./leadgen-analytics-harness";
import { PROD_CONFIG_DIR } from "./prod-config-fixture";
import { addSite, createDb, env as makeEnv } from "./x06-a2-sqlite";

export type Obj = Record<string, any>;
export const EDITOR = "https://editor.test";
export const VISITOR = "https://sample.example";
export const PARTNER = "https://partner.example";
export const API = "/api/admin/leadgen";
export const WIDTHS = [390, 1280] as const;

export interface Sent { method: string; path: string; status: number; body: Obj | null }
type Refuse = ((r: { method: string; path: string; body: string | null }) => Response | "lost" | null) | null;

export async function openKit({ seedOffers = true, usVisitor = false, hasTouch = false, ordinaryBrowser = false } = {}) {
  (globalThis as Obj).__LG_DYN_LANES_OFF__ = false; // test/setup-dyn-lanes.ts turns the parts off for files not named dyn-*
  ensureDynamicRegistered();
  const database = createDb() as unknown as Obj;
  if (seedOffers) database.exec(snapshotToSql(PROD_CONFIG_DIR)); // the committed fixture, for its product offer with three plans
  database.prepare("INSERT INTO media(filename,storage_key,mime_type) VALUES ('hero.webp','hero.webp','image/webp')").run();
  const { kv, store } = makeKvStub();
  Object.assign(kv, { async list({ prefix = "" } = {}) {
    return { keys: [...store.keys()].filter(n => n.startsWith(prefix)).map(name => ({ name })), list_complete: true, cursor: "" };
  } });
  const env: Obj = { ...makeEnv(database as never), CACHE: kv, LEADGEN_OFFER_TOKEN_KEY: crypto.randomUUID(), LEADGEN_CONFIG_SIGNING_KEY: crypto.randomUUID() };
  const sent: Sent[] = [];                 // writes of the editor
  const partner: string[] = [];            // everything a partner got: address and body, from server and browser
  const rule: { refuse: Refuse } = { refuse: null };

  vi.spyOn(globalThis, "fetch").mockImplementation(async (input: any, init?: any) => {
    const url = String(input?.url ?? input);
    const body = init?.body ?? (input instanceof Request ? await input.clone().text() : "");
    partner.push(`${init?.method ?? input?.method ?? "GET"} ${url} ${typeof body === "string" ? body : String(body)}`);
    return Response.json({ ok: true });
  });

  async function ask(path: string, init: { method: string; headers?: Obj; body?: string | FormData | null }) {
    const { ctx, promises } = ctxCapture();
    Object.assign(ctx, { exports: { PublicPage: { purgeTags: async () => ({ success: true, errors: [] }) } } });
    const res = await admin.request(path, { ...init, body: init.method === "GET" ? undefined : init.body ?? undefined } as RequestInit, env as never, ctx);
    await Promise.all(promises);
    return res;
  }
  async function send(method: string, path: string, body?: unknown, headers: Obj = {}): Promise<Obj> {
    const res = await ask(API + path, { method, headers: { "content-type": "application/json", ...await fixtureRevision(method, path, () => ask(API + path, { method: "GET" })), ...headers }, body: body === undefined ? null : JSON.stringify(body) });
    const text = await res.text();
    if (!res.ok) throw new Error(`${method} ${path}: ${res.status} ${text.slice(0, 400)}`);
    return JSON.parse(text) as Obj;
  }

  let browser: Browser | null = null;
  async function open(width: number, height = 900, editorOrigin?: string): Promise<Page> {
    browser ??= await chromium.launch();
    const editor = editorOrigin ?? EDITOR;
    const context = await browser.newContext({ baseURL: editorOrigin, viewport: { width, height }, serviceWorkers: "block", hasTouch,
      ...(usVisitor && { locale: "en-US" }),
      ...(ordinaryBrowser && { userAgent: "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/" + browser.version() + " Safari/537.36" }) });
    const page = await context.newPage();
    page.setDefaultTimeout(10_000);
    page.on("dialog", d => { d.accept().catch(() => {}); });
    await context.route("**/*", async route => {
      const r = route.request(), url = new URL(r.url()), method = r.method();
      const path = url.pathname + url.search;
      if (url.origin === editor && /^\/(api\/)?admin\//.test(url.pathname)) {
        if (/double-count-check/.test(path)) return route.fulfill({ json: { warnings: [] } });
        const forced = rule.refuse?.({ method, path, body: r.postData() }) ?? null;
        if (forced === "lost") return route.abort("connectionreset");
        const res = forced ?? await ask(path, { method, headers: r.headers(), body: r.postData() });
        const body = Buffer.from(await res.arrayBuffer());
        if (method !== "GET") {
          let json: Obj | null = null;
          try { json = JSON.parse(r.postData() ?? "null"); } catch { /* not JSON */ }
          sent.push({ method, path, status: res.status, body: json });
        }
        return route.fulfill({ status: res.status, headers: Object.fromEntries(res.headers), body }).catch(() => {});
      }
      if (url.origin === VISITOR && url.pathname.startsWith("/lg")) {
        const { ctx, promises } = ctxCapture();
        Object.assign(ctx, { exports: { PublicPage: { purgeTags: async () => ({ success: true }) } } });
        const request = new Request(url.href, { method, headers: { ...await r.allHeaders(), "cf-connecting-ip": "192.0.2.1" },
          body: method === "GET" || method === "HEAD" ? undefined : r.postDataBuffer() ?? undefined } as RequestInit);
        if (usVisitor) Object.defineProperty(request, "cf", { value: { country: "US", regionCode: "NY", region: "New York" } });
        const res = await leadgenPublicRouter.request(request, undefined, { ...env, EDGE_INNER: "1" }, ctx);
        const body = Buffer.from(await res.arrayBuffer());
        await Promise.all(promises);
        return route.fulfill({ status: res.status, headers: Object.fromEntries(res.headers), body }).catch(() => {});
      }
      if (r.resourceType() === "image" && /hero/.test(url.href)) return route.fulfill({ contentType: "image/svg+xml",
        body: '<svg xmlns="http://www.w3.org/2000/svg" width="600" height="400"><rect width="600" height="400" fill="#7aa7c7"/></svg>' });
      if (/^https?:/.test(url.protocol) && url.origin !== editor && url.origin !== VISITOR) partner.push(`browser ${method} ${url.href} ${r.postData() ?? ""}`);
      return route.abort();
    });
    return page;
  }

  /** A quote of invented screens, one per page, on the newer engine. */
  async function quote(name: string, screens: Array<{ headline: string; parts: Obj[]; continue_mode?: string }>) {
    const sections: string[] = [];
    for (const [i, s] of screens.entries()) {
      sections.push(String((await send("POST", "/sections", {
        section_name: `${name} ${i + 1}`, activity: "quote_funnel", vertical: "life", headline_text: s.headline, status: "active",
        continue_mode: s.continue_mode ?? "button", content_json: { components: s.parts },
      })).public_id));
    }
    const made = await send("POST", "/quotes", { quote_name: name, funnel_name: name, activity: "quote_funnel", verticals: ["life"], status: "active" });
    const id = String(made.public_id ?? made.quote?.public_id), funnel = String(made.funnels[0].public_id), variant = String(made.funnels[0].variants[0].public_id);
    await send("PUT", `/variants/${variant}`, { pages: sections.map((section_id, i) => ({ name: `Page ${i + 1}`, slots: [{ kind: "fixed", section_id }] })) });
    const { token } = await send("GET", `/dyn/looks-move/${funnel}/compare`);
    await send("POST", `/dyn/looks-move/${funnel}`, { token });
    return { id, funnel, variant, sections };
  }
  /** Puts a quote on the invented site, so that the visitor page is served at /lg. */
  function live(q: { id: string }) {
    if (!database.prepare("SELECT 1 FROM domains WHERE hostname='sample.example'").get()) {
      addSite(database as never, "sample", "Example", "finance");
      database.prepare("INSERT INTO domains (site_id, hostname, status) VALUES ('sample', 'sample.example', 'active')").run();
    }
    const row = database.prepare("SELECT id FROM leadgen_quotes WHERE public_id = ?").get(q.id) as { id: number };
    database.prepare("DELETE FROM leadgen_site_quotes WHERE site_id = 'sample'").run();
    database.prepare("INSERT INTO leadgen_site_quotes (site_id, quote_id, enabled) VALUES ('sample', ?, 1)").run(row.id);
  }
  /** The parts of a section as the row holds them. */
  const stored = (section: string): Obj[] =>
    JSON.parse((database.prepare("SELECT content_json FROM leadgen_sections WHERE public_id = ?").get(section) as Obj).content_json).components;
  return { database, env, rule, send, ask, open, quote, live, stored, sent, partner,
    async close() { await browser?.close(); vi.restoreAllMocks(); } };
}
