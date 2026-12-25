// The real editor over the real admin router and one in-memory database, for several tabs at once.
import { chromium, type Page } from "playwright";
import admin from "../src/admin/router";
import { setDynamicLanesForTestFile } from "./setup-dyn-lanes";
import { FUNNEL, seed } from "./helpers/dyn-look-s6-apply";
import { markNewerEngine } from "./helpers/dyn-look-engine-marker";
import { ctxCapture, makeKvStub } from "./helpers/leadgen-analytics-harness";
import { env } from "./helpers/x06-a2-sqlite";

export type Obj = Record<string, any>;
export type Row = Record<string, any>;
export const EDITOR = "https://editor.invalid", LG = "/api/admin/leadgen";
/** Changes a save on its way to the server (the self-check drops a value here). */
export type Tamper = (body: Obj, path: string) => Obj;

export const COST: Record<string, [number, number]> = {};
/** `given`: a database that is filled already (the screens outside the parts). */
export async function startHost(tabs: number, given?: { db: any; environment: any }) {
  setDynamicLanesForTestFile("/dyn-ts-p1.test.ts"); // this file drives the newer engine
  const db = given?.db ?? seed();
  if (!given) await markNewerEngine(db, FUNNEL);
  const { kv, store } = makeKvStub();
  const bindings = given?.environment ?? { ...env(db), CACHE: Object.assign(kv, {
    list: async ({ prefix = "" } = {}) => ({ keys: [...store.keys()].filter((k: any) => k.startsWith(prefix)).map(name => ({ name })), list_complete: true, cacheStatus: null }),
  }), MEDIA: { get: async () => null } } as any;
  // One request at a time: the database holds one transaction.
  let queue: Promise<unknown> = Promise.resolve();
  const ask = (path: string, init: RequestInit): Promise<{ status: number; type: string; headers: Record<string, string>; body: Buffer }> => {
    const run = queue.then(async () => {
      const at = performance.now();
      const { ctx, promises } = ctxCapture();
      Object.assign(ctx, { exports: { PublicPage: { purgeTags: async () => ({ success: true }) } } });
      const res = await admin.request(path, init, bindings, ctx);
      const body = Buffer.from(await res.arrayBuffer());
      await Promise.all(promises);
      const cost = COST[(init.method ?? 'GET') + ' ' + path.split('?')[0]!.replace(/[a-z]+_[0-9A-Z]{26}/g, '*')] ??= [0, 0]; cost[0]!++; cost[1]! += performance.now() - at;
      return { status: res.status, type: res.headers.get("content-type") ?? "text/plain", headers: Object.fromEntries(res.headers as any), body };
    });
    queue = run.catch(() => {});
    return run;
  };
  const api = async (method: string, path: string, body?: unknown) => {
    const r = await ask(LG + path, { method, headers: { "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
    const text = r.body.toString("utf8");
    let json: Obj = {};
    try { json = JSON.parse(text); } catch { /* not JSON: the text says why */ }
    return { status: r.status, json, text };
  };
  const browser = await chromium.launch();
  const open = async () => {
    const context = await browser.newContext({ viewport: { width: 1280, height: 1400 } });
    context.setDefaultTimeout(20000);
    const page = await context.newPage(), tab = { page, tamper: null as Tamper | null, saves: [] as Obj[], pending: 0, last: Date.now() };
    page.on("dialog", d => void d.accept().catch(() => {}));
    await context.route("**/*", async route => {
      const req = route.request(), url = new URL(req.url());
      if (url.origin !== EDITOR) return route.abort();
      tab.pending++;
      const write = req.method() !== "GET" && url.pathname.startsWith(LG);
      let data = req.postData() ?? undefined;
      if (write && data && tab.tamper) { try { data = JSON.stringify(tab.tamper(JSON.parse(data), url.pathname)); } catch { /* not JSON */ } }
      const res = await ask(url.pathname + url.search, { method: req.method(), headers: req.headers(), body: data }).catch(e => ({ status: 500, type: "text/plain", headers: {}, body: Buffer.from(String(e)) }));
      if (write && ["PATCH", "PUT", "POST"].includes(req.method())) tab.saves.push({ method: req.method(), path: url.pathname, status: res.status, sent: data, text: res.status < 300 ? "" : res.body.toString("utf8").slice(0, 400) });
      await route.fulfill({ status: res.status, headers: res.headers, body: res.body }).catch(() => {});
      tab.pending--; tab.last = Date.now();
    });
    return tab;
  };
  const list = [];
  for (let i = 0; i < tabs; i++) list.push(await open());
  return { db, api, tabs: list, stop: async () => { await browser.close(); if (!given) db.close(); } };
}
export type Host = Awaited<ReturnType<typeof startHost>>;
export type Tab = Host["tabs"][number];
export type { Page };
