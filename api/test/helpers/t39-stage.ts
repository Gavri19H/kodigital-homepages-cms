// T39 stage: the real admin router and the real visitor router over one in-memory store, in Chromium (T02's kit), with
// several sites, a media library, a clipboard that writes down or refuses, and a store whose reads can be held or fail.
import { AsyncLocalStorage } from "node:async_hooks";
import { readFileSync } from "node:fs";
import type { Locator, Page } from "playwright";
import { expect } from "vitest";
import { leadgenPublicRouter } from "../../src/public/leadgen/runtime-routes";
import { png } from "./media-browser";
import { API, EDITOR, openKit, type Obj } from "./t02-nothing-lost";
import { ctxCapture } from "./leadgen-analytics-harness";
import { addSite } from "./x06-a2-sqlite";

export { API, EDITOR, type Obj, type Page, type Locator };
export interface Sent { method: string; path: string; status: number; body: string }
interface Where { method: string; path: string }
type Gate = (q: { sql: string; binds: unknown[]; method: string; path: string }) => Promise<void> | void;
const FIX = new URL("../fixtures/t39/", import.meta.url);

/** Runs in every page before its scripts: what is copied is written down; `window.__refuse` = how many copies to refuse next. */
const CLIPBOARD = `(() => { const w = window; w.__copied = []; w.__refused = []; w.__refuse = 0;
  const take = t => { if (w.__refuse > 0) { w.__refuse--; w.__refused.push(t); return false; } w.__copied.push(t); return true; };
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: t => take(String(t)) ? Promise.resolve() : Promise.reject(new DOMException('Write permission denied.', 'NotAllowedError')),
    write: () => Promise.reject(new DOMException('Write permission denied.', 'NotAllowedError')), readText: async () => w.__copied.at(-1) ?? '' } });
  document.execCommand = c => { if (c !== 'copy') return false; const t = String(getSelection() || '') || document.activeElement?.value || ''; if (w.__refused.includes(t)) return false; return take(t); };
})()`;

export async function openStage({ seedOffers = true, usVisitor = false, runtimeAssets = false, hasTouch = false, ordinaryBrowser = false } = {}) {
  const kit = await openKit({ seedOffers, usVisitor, hasTouch, ordinaryBrowser }), db = kit.database; db.exec("PRAGMA foreign_keys = ON"); // the committed fixture switches it off, the real store has it on
  if (usVisitor) kit.env.CLOUDFLARE_CF_FETCH_ENABLED = "false";
  const hosts = new Set<string>(), media = new Map<string, { bytes: Buffer; type: string }>();
  const als = new AsyncLocalStorage<Where>(), hook: {
    gate: Gate | null;
    beforeReply?: (write: Sent, response: Response) => Promise<void>;
  } = { gate: null };
  const real = kit.env.DB as Obj;
  const wrap = (sql: string, stmt: Obj, binds: unknown[] = []): Obj => {
    const fresh = () => binds.length ? real.prepare(sql).bind(...binds) : stmt; // as the real store: every bind is a statement of its own
    const pass = async () => { await hook.gate?.({ sql, binds, method: "", path: "", ...als.getStore() }); };
    return { bind: (...a: unknown[]) => wrap(sql, stmt, a), pass, sql, binds, fresh, raw: async () => { await pass(); return (await fresh().all()).results.map((r: Obj) => Object.values(r)); },
      first: async (column?: string) => { await pass(); const r = await fresh().first(); return column && r ? r[column] : r; }, all: async () => { await pass(); return fresh().all(); }, run: async () => { await pass(); return fresh().run(); } };
  };
  kit.env.DB = { prepare: (sql: string) => wrap(sql, real.prepare(sql)), async batch(list: Obj[]) {
    for (const s of list) await s.pass();
    db.exec("BEGIN");
    try { const out = []; for (const s of list) out.push(await (/^\s*(select|with)\b/i.test(s.sql) ? s.fresh().all() : s.fresh().run())); db.exec("COMMIT"); return out; } catch (e) { db.exec("ROLLBACK"); throw e; }
  } };
  kit.env.MEDIA = { async put(key: string, body: ArrayBuffer | Blob, o?: Obj) { media.set(key, { bytes: Buffer.from(body instanceof Blob ? await body.arrayBuffer() : body), type: o?.httpMetadata?.contentType ?? "" }); return { key }; },
    async get() { return null; }, async head() { return null; }, async delete(key: string) { media.delete(key); } };

  async function open(width = 1280, height = 1000): Promise<Page & { sent: Sent[]; asked: string[]; said: string[] }> {
    const page = await kit.open(width, height) as Page & { sent: Sent[]; asked: string[]; said: string[] };
    page.sent = []; page.asked = []; page.said = [];
    page.removeAllListeners("dialog"); // OK is pressed, a question for a value keeps what stands in it
    page.on("dialog", d => { page.asked.push(d.message()); d.accept(d.defaultValue()).catch(() => {}); });
    page.on("pageerror", e => { page.said.push(e.message); });
    await page.context().addInitScript(CLIPBOARD);
    await page.context().route("**/*", async route => {
      const r = route.request(), url = new URL(r.url()), method = r.method(), path = url.pathname + url.search;
      const asset = runtimeAssets ? url.pathname.replace(/^\/cdn-cgi\/image\/[^/]+\/media\//, "/media/") : url.pathname;
      const file = /^\/(?:media|r2)\/(.+)$/.exec(asset), kept = file && media.get(decodeURIComponent(file[1]!));
      if (kept) { // as a file server does: videos are asked for in ranges
        const range = /bytes=(\d+)-(\d*)/.exec(r.headers().range ?? ""), from = Number(range?.[1] ?? 0), to = range?.[2] ? Number(range[2]) : kept.bytes.length - 1;
        return route.fulfill({ status: range ? 206 : 200, headers: { "content-type": kept.type, "accept-ranges": "bytes", ...(range ? { "content-range": `bytes ${from}-${to}/${kept.bytes.length}` } : {}) }, body: kept.bytes.subarray(from, to + 1) }).catch(() => {});
      }
      if (url.origin === EDITOR && /^\/(api\/)?admin\//.test(url.pathname) && !/double-count-check/.test(path)) {
        const body = r.postData(), one: Sent = { method, path, status: 0, body: body ?? "" };
        if (method !== "GET") page.sent.push(one);
        const res = await als.run({ method, path }, () => kit.ask(path, { method, headers: r.headers(), body }));
        one.status = res.status;
        if (method !== "GET" && hook.beforeReply) await hook.beforeReply(one, res.clone());
        return route.fulfill({ status: res.status, headers: Object.fromEntries(res.headers), body: Buffer.from(await res.arrayBuffer()) }).catch(() => {});
      }
      if (hosts.has(url.hostname) || (runtimeAssets && url.origin === EDITOR && url.pathname.startsWith("/lg/runtime/"))) {
        const { ctx, promises } = ctxCapture();
        Object.assign(ctx, { exports: { PublicPage: { purgeTags: async () => ({ success: true }) } } });
        if (method !== "GET") page.sent.push({ method, path, status: 0, body: r.postData() ?? "" });
        const request = new Request(url.href, { method, headers: { ...await r.allHeaders(), "cf-connecting-ip": "192.0.2.1" },
          body: method === "GET" || method === "HEAD" ? undefined : r.postDataBuffer() ?? undefined } as RequestInit);
        if (usVisitor) Object.defineProperty(request, "cf", { value: { country: "US", regionCode: "NY", region: "New York" } });
        const res = await leadgenPublicRouter.request(request, undefined, { ...kit.env, EDGE_INNER: "1" }, ctx);
        const body = Buffer.from(await res.arrayBuffer());
        await Promise.all(promises);
        return route.fulfill({ status: res.status, headers: Object.fromEntries(res.headers), body }).catch(() => {});
      }
      return route.fallback();
    });
    return page;
  }

  /** A site with its address; `quote` null = a site without this funnel. */
  function site(id: string, host = `${id}.test`) {
    if (hosts.has(host)) return;
    addSite(db as never, id, id, "finance");
    db.prepare("UPDATE sites SET domain = ? WHERE id = ?").run(host, id);
    db.prepare("INSERT INTO domains (site_id, hostname, status) VALUES (?, ?, 'active')").run(id, host);
    hosts.add(host);
  }
  const rowId = (table: string, publicId: string) => (db.prepare(`SELECT id FROM ${table} WHERE public_id = ?`).get(publicId) as Obj).id as number;
  function link(siteId: string, quote: string, slug: string | null, enabled = true) {
    site(siteId);
    db.prepare("INSERT INTO leadgen_site_quotes (site_id, quote_id, enabled, slug) VALUES (?, ?, ?, ?)").run(siteId, rowId("leadgen_quotes", quote), enabled ? 1 : 0, slug);
  }
  async function section(name: string, parts: Obj[], more: Obj = {}) {
    return String((await kit.send("POST", "/sections", { section_name: name, headline_text: name, activity: "quote_funnel", vertical: "finance", status: "active", continue_mode: "button",
      content_json: { components: parts }, ...more })).public_id);
  }
  /** A dynamic funnel: one shared first page, then pages of its own. */
  async function funnel(name: string, shared: string, own: string[], activity = "quote_funnel") {
    const made = await kit.send("POST", "/quotes", { quote_name: name, funnel_name: name, activity, verticals: ["finance"], status: "active" });
    const id = String(made.public_id ?? made.quote?.public_id), f = String(made.funnels[0].public_id), variant = String(made.funnels[0].variants[0].public_id);
    if (!(await kit.send("GET", `/quotes/${id}/shared-page`)).shared_page) await kit.send("POST", `/quotes/${id}/shared-page`, {});
    await kit.send("PUT", `/quotes/${id}/shared-page`, { slots: [{ kind: "fixed", section_id: shared }] });
    await pages(variant, own);
    const { token } = await kit.send("GET", `/dyn/looks-move/${f}/compare`);
    await kit.send("POST", `/dyn/looks-move/${f}`, { token });
    return { id, funnel: f, variant, edit: `${EDITOR}/admin/leadgen/quotes/${id}/edit?funnel=${f}` };
  }
  const pages = (variant: string, own: string[]) => kit.send("PUT", `/variants/${variant}`, { pages: own.map((section_id, i) => ({ name: `Page ${i + 1}`, slots: [{ kind: "fixed", section_id }] })) });
  /** Two videos (a red and a blue ball that runs from left to right in 1.5 s) and a green picture in a site's library. */
  function library(siteId: string) {
    const put = (name: string, type: string, bytes: Buffer) => { media.set(name, { bytes, type });
      db.prepare("INSERT INTO media (filename, storage_key, mime_type, size_bytes, width, height, site_id) VALUES (?, ?, ?, ?, 160, 120, ?)").run(name, name, type, bytes.length, siteId); };
    put("red-ball.webm", "video/webm", readFileSync(new URL("ball-red.webm", FIX)));
    put("blue-ball.webm", "video/webm", readFileSync(new URL("ball-blue.webm", FIX)));
    put("still-picture.png", "image/png", png(160, 120, 90));
  }
  return { ...kit, db, hook, open, site, link, section, funnel, pages, library, rowId };
}
export type Stage = Awaited<ReturnType<typeof openStage>>;
export type Tab = Awaited<ReturnType<Stage["open"]>>;

export const yesNo = (label: string, key: string): Obj => ({ type: "TwoButtonYesNo", question_id: `q_${key}`, question_key: key, internal_field: key, answer_type: "boolean", required: true,
  props: { label, auto_advance: false } });
export const next = (n = 1): Obj => ({ type: "ContinueButton", question_id: `b_next${n}`, props: { label: "Continue" } });
export const words = (text: string, n = 1): Obj => ({ type: "TextBlock", question_id: `t_words${n}`, props: { role: "body", text } });

/* ---------- a case and its line ---------- */

export interface Case { is(what: string, got: unknown, want: unknown): void; ok(what: string, right: boolean, got?: unknown): void; note(s: string): void; look(p: Page): void }
export async function run(row: string, body: (c: Case) => Promise<void>) {
  const bad: string[] = [], notes: string[] = [];
  let at: Page | null = null;
  const c: Case = { note: s => { notes.push(s); }, look: p => { at = p; },
    is(what, got, want) { if (JSON.stringify(got) !== JSON.stringify(want)) bad.push(`${what}: ${JSON.stringify(got)}, not ${JSON.stringify(want)}`); },
    ok(what, right, got) { if (!right) bad.push(got === undefined ? what : `${what} (${JSON.stringify(got)})`); } };
  try { await body(c); } catch (e) {
    bad.push(`stopped: ${String((e as Error).message).split("\n").slice(0, 4).join(" ").slice(0, 400)}`);
    if (at) console.log(`T39 row ${row} stood at ${(at as Page).url()}\n${await (at as Page).locator("body").ariaSnapshot({ timeout: 3000 }).catch(() => "")}`.slice(0, 7000));
  }
  console.log(`T39 row ${row} | ${bad.length ? "WRONG" : "RIGHT"} | ${notes.join("; ")}${bad.length ? ` || ${bad.join(" | ")}` : ""}`);
  expect(bad).toEqual([]);
}

/* ---------- the page as a person sees it ---------- */

/** The words a person sees, one line per piece; what fields hold counts too. */
export const seen = (p: Page | Locator): Promise<string> => ("goto" in p ? p.locator("body") : p).first().evaluate((root: any) => {
  const out: string[] = [];
  for (const e of [root, ...root.querySelectorAll("*")]) {
    if (/^(SCRIPT|STYLE|TEMPLATE|OPTION)$/.test(e.tagName) || !e.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })) continue;
    const own = [...e.childNodes].filter((n: any) => n.nodeType === 3).map((n: any) => n.data).join(" ").replace(/\s+/g, " ").trim();
    if (own) out.push(own);
    if (/^(INPUT|TEXTAREA)$/.test(e.tagName) && e.value) out.push(e.value);
  }
  return out.join("\n");
});
/** Presses until something stands there: a press can come before the page listens. */
export async function until(p: Page, there: Locator, press: () => Promise<unknown>, tries = 25) {
  for (let i = 0; i < tries && !await there.first().isVisible(); i++) { await press().catch(() => {}); await p.waitForTimeout(200); }
  await there.first().waitFor();
}
/** The visible button (or tab, link, menu entry) of this name. */
export const button = (p: Page | Locator, name: string | RegExp) => {
  const o = { name, exact: true };
  return p.getByRole("button", o).or(p.getByRole("tab", o)).or(p.getByRole("link", o)).or(p.getByRole("menuitem", o)).or(p.locator("summary").filter({ hasText: name })).filter({ visible: true }).first();
};
const slug = (label: string) => label.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
/** The control a label names: the inspector's own box of that name, else the field the label belongs to. */
export const box = (p: Page, label: string) => p.locator(`[data-insp-control$="/${slug(label)}"]`).filter({ visible: true }).first();
/** A label's own words, also with what stands behind them: "Keep progress for (days)", "Activity *". */
const named = (label: string) => new RegExp(`^${label.replace(/[()?]/g, "\\$&")}( \\*| \\(.*\\)| — .*)?$`);
export const field = (p: Page, label: string) => p.locator(`[data-insp-control$="/${slug(label)}"]`).locator("input, select, textarea").or(p.getByLabel(named(label))).filter({ visible: true }).first();
export async function press(p: Page | Locator, name: string | RegExp) { await button(p, name).click(); }
/** Puts a value the way a person does: ticks, picks, presses the option or types. */
export async function put(p: Page, label: string, value: string | boolean) {
  if (typeof value === "boolean") { const t = box(p, label).locator("input[type=checkbox]").or(p.getByRole("checkbox", { name: named(label) })).filter({ visible: true }).first(); if (await t.isChecked() !== value) await t.setChecked(value, { force: true }); return; }
  const option = box(p, label).getByRole("button", { name: value, exact: true });
  if (await option.count()) return option.first().click();
  const f = field(p, label);
  if (await f.evaluate((e: any) => e.tagName) === "SELECT") { // an option may say more than the name, "Welcome (page 1)"
    const options = await f.locator("option").evaluateAll((l: any[]) => l.map(o => [o.value, o.textContent.replace(/\\s+/g, " ").trim()] as [string, string]));
    const it = options.find(o => o[1] === value) ?? options.find(o => o[1].includes(value));
    if (!it) throw new Error(`${label} doesn't offer ${value}: ${JSON.stringify(options.map(o => o[1]))}`);
    return void await f.selectOption(it[0]);
  }
  await f.fill(value);
  await f.press("Tab");
}
/** Loads a page afresh and waits until it has settled. */
export async function go(p: Page, url: string) { await p.goto(url); await p.waitForLoadState("load"); await p.waitForTimeout(700); }
export const editSection = (section: string, quote?: string) => `${EDITOR}/admin/leadgen/sections/${section}/edit${quote ? `?quote_id=${quote}` : ""}`;
export const SECTIONS = `${EDITOR}/admin/leadgen/sections`;
/** Opens every closed fold around a control, from the outside in, as a person does. */
export async function unfold(p: Page, control: string) {
  const at = p.locator(`[data-insp-control="${control}"]`).first();
  for (let i = 0; i < 6 && !await at.isVisible(); i++) { await at.locator("xpath=ancestor::details[not(@open)]").first().locator("xpath=./summary").click(); await p.waitForTimeout(200); }
}
