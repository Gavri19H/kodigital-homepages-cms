// The real funnel editor in Chromium over a fresh in-memory database; every request is answered here, nothing leaves the machine.
import { chromium, type Browser, type BrowserContext, type Page, type Route } from "playwright";
import admin from "../../src/admin/router";
import { ensureDynamicRegistered } from "../../src/public/leadgen/dynamic";
import { makeKvStub } from "./leadgen-analytics-harness";
import { addSite, createDb, env, type SqliteDb } from "./x06-a2-sqlite";

const ORIGIN = "https://studio.test";
export type Obj = Record<string, any>;
export interface QuoteEditor {
  db: SqliteDb; page: Page; context: BrowserContext; quote: Obj; errors: string[];
  /** Every write the page sent, in order. */
  writes: string[];
  /** Answers a write itself when it returns a promise; `answer` lets the server answer it. */
  hold: ((route: Route, answer: () => Promise<void>) => Promise<void> | undefined) | null;
  send(method: string, path: string, body?: unknown): Promise<Obj>;
  /** Opens the editor from a blank page; `query` such as "#tab=dyn-flow". */
  open(query?: string): Promise<void>;
  save(): Promise<{ ok: string; error: string }>;
  /** What the browser asks the page before it leaves. */
  asksToStay(): Promise<boolean>;
  stop(): Promise<void>;
}

export async function quoteEditor(browser: Browser, width: number): Promise<QuoteEditor> {
  ensureDynamicRegistered();
  const db = createDb();
  addSite(db, "main", "Main", "finance");
  const { kv, store } = makeKvStub();
  kv.list = async ({ prefix } = {}) => ({ keys: [...store.keys()].filter(n => n.startsWith(prefix ?? "")).map(name => ({ name })), list_complete: true, cacheStatus: null });
  const bindings = { ...env(db), CACHE: kv };
  const ask = async (path: string, init: RequestInit) => {
    const later: Promise<unknown>[] = [];
    const res = await admin.request(path, init, bindings, { waitUntil: (p: Promise<unknown>) => { later.push(p); }, passThroughOnException() {}, props: {},
      exports: { PublicPage: { purgeTags: async () => ({ success: true, errors: [] }) } } } as never);
    await Promise.all(later);
    return res;
  };
  const send = async (method: string, path: string, body?: unknown): Promise<Obj> => {
    const res = await ask("/api/admin/leadgen" + path, { method, headers: { "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
    const text = await res.text();
    if (!res.ok) throw new Error(`${method} ${path}: ${res.status} ${text.slice(0, 300)}`);
    return JSON.parse(text) as Obj;
  };
  const day = await send("POST", "/sections", { section_name: "Your day", activity: "quote_funnel", vertical: "finance", headline_text: "Your day", status: "active",
    continue_mode: "button", content_json: { components: [{ type: "QuestionHeadline", question_id: "q_title", bind: "section_headline" }, { type: "ContinueButton", question_id: "q_next", props: { label: "Next" } }] } });
  const quote = await send("POST", "/quotes", { quote_name: "Harbour quote", funnel_name: "Harbour funnel", activity: "quote_funnel", verticals: ["finance"], status: "active" });
  await send("PUT", `/variants/${quote.funnels[0].variants[0].id}`, { sections: [{ section_id: day.id }] });
  const context = await browser.newContext({ viewport: { width, height: 900 }, serviceWorkers: "block" });
  context.setDefaultTimeout(20_000);
  const page = await context.newPage();
  const editor: QuoteEditor = {
    db, page, context, quote, errors: [], writes: [], hold: null, send,
    async open(query = "") {
      await page.goto("about:blank");
      await page.goto(`${ORIGIN}/admin/leadgen/quotes/${quote.public_id}/edit${query}`);
      await page.locator("#lg-variant-save").waitFor();
      await page.waitForFunction(() => (globalThis as any).document.readyState === "complete");
    },
    async save() {
      const top = page.locator("#lg-variant-save");
      await top.click();
      await page.waitForFunction(() => {
        const d = (globalThis as any).document, shown = (id: string) => !d.getElementById(id).hidden && d.getElementById(id).textContent !== "";
        return !d.getElementById("lg-variant-save").disabled && (shown("lg-quote-ok") || shown("lg-quote-error"));
      });
      const text = async (id: string) => (await page.locator(`#${id}:visible`).allInnerTexts()).join();
      return { ok: await text("lg-quote-ok"), error: await text("lg-quote-error") };
    },
    asksToStay: () => page.evaluate(() => !(globalThis as any).dispatchEvent(new (globalThis as any).Event("beforeunload", { cancelable: true }))),
    async stop() { await context.close(); db.close(); },
  };
  // The board draws its pictures of the screens in sandboxed frames, where a browser refuses any look at service workers. Playwright's own
  // "block" makes that look, not the page; exactly this message is left out, every other error counts.
  const sandboxed = "Failed to read the 'serviceWorker' property from 'Navigator': Service worker is disabled because the context is sandboxed and lacks the 'allow-same-origin' flag.";
  page.on("pageerror", error => { if (error.message !== sandboxed) editor.errors.push(error.message); });
  page.on("dialog", dialog => { dialog.accept().catch(() => {}); });
  await context.route("**/*", async route => {
    const req = route.request(), url = new URL(req.url());
    if (url.origin !== ORIGIN || !url.pathname.includes("/admin/leadgen/")) return route.abort();
    const answer = async () => {
      const res = await ask(url.pathname + url.search, { method: req.method(), headers: req.headers(), body: req.postData() ?? undefined });
      await route.fulfill({ status: res.status, headers: Object.fromEntries(res.headers), body: Buffer.from(await res.arrayBuffer()) }).catch(() => {});
    };
    if (req.method() === "GET") return answer();
    editor.writes.push(`${req.method()} ${url.pathname}`);
    return editor.hold?.(route, answer) ?? answer();
  });
  return editor;
}
export const launch = () => chromium.launch();
