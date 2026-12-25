import { chromium } from "playwright";
import { expect, it, vi } from "vitest";
import { snapshotToSql } from "../scripts/dyn-guard/seed-sql";
import admin from "../src/admin/router";
import themes from "./fixtures/prod-config-fixture/kv/lg-funnel-themes.json";
import { renderers } from "./helpers/dyn-look-base";
import { startRig } from "./helpers/dyn-t11-rig";
import { ctxCapture } from "./helpers/leadgen-analytics-harness";
import { PROD_CONFIG_DIR } from "./helpers/prod-config-fixture";
import { createDb, env } from "./helpers/x06-a2-sqlite";
type Obj = Record<string, any>;

it("recorded pages: number only", async () => {
  const { base, today } = await renderers({ sha: "c80f53eb1" });
  const db = createDb(); (db.exec as (s: string) => void)(snapshotToSql(PROD_CONFIG_DIR));
  const rows: string[] = []; let bad = 0;
  for (const variant of db.prepare("SELECT * FROM leadgen_funnel_variants ORDER BY id").all() as Obj[]) {
    const funnel = db.prepare("SELECT * FROM leadgen_funnels WHERE id=?").get(variant.funnel_id) as Obj;
    const site = db.prepare("SELECT * FROM leadgen_site_quotes WHERE quote_id=? ORDER BY enabled DESC").get(funnel.quote_id) as Obj | undefined;
    const draw = async (r: typeof base) => {
      let n = 0; const spy = vi.spyOn(crypto, "randomUUID").mockImplementation(() => `00000000-0000-4000-8000-${String(++n).padStart(12, "0")}`);
      try {
        const input = await r.resolve(env(db).DB, site ?? { site_id: "offline", settings_overrides_json: null, quote_id: funnel.quote_id }, funnel, variant);
        return r.page(input, (themes as Obj)[JSON.parse(funnel.theme_json ?? "{}")?.theme_id] ?? null);
      } finally { spy.mockRestore(); }
    };
    const was = await draw(base), is = await draw(today);
    const places = (h: string, k: number) => h.split(`/lg/runtime/${k}.js`).length - 1;
    const names = (h: string) => h.replace(/(\/lg\/runtime\/dyn\/[\w-]+)\.[0-9a-f]{8}\.js/g, "$1.js");
    const same = was.replaceAll("/lg/runtime/24.js", "/lg/runtime/25.js") === is, sameNames = names(was).replaceAll("/lg/runtime/24.js", "/lg/runtime/25.js") === names(is);
    if (!sameNames) bad++;
    rows.push(`v${variant.id} site-enabled=${site?.enabled ?? "-"} status=${variant.status} 24:${places(was, 24)} 25:${places(is, 25)} left24:${places(is, 24)} numberOnly=${same} exceptPackNames=${sameNames}`);
  }
  console.log("PROBE\n" + rows.join("\n"));
  expect(bad).toBe(0); expect(rows).toHaveLength(25);
}, 180_000);

it("a page of today (24) on the new Worker", async () => {
  const rig = await startRig(); const { slug, quote } = await rig.funnel("text", false);
  const api = async (method: string, path: string, body?: unknown): Promise<Obj> => {
    const { ctx, promises } = ctxCapture(); Object.assign(ctx, { exports: { PublicPage: { purgeTags: async () => ({ success: true }) } } });
    const res = await admin.request("/api/admin/leadgen" + path, { method, headers: { "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) }, rig.bindings, ctx);
    await Promise.all(promises); const t = await res.text(); if (!res.ok) throw new Error(`${path} ${res.status} ${t.slice(0, 500)}`); return t ? JSON.parse(t) : {};
  };
  await api("GET", `/quotes/${quote}/shared-page`);
  const D = rig.bindings.DB as D1Database;
  for (const { name } of (await D.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name LIKE 'leadgen_dyn%'").all<{ name: string }>()).results) await D.prepare(`DELETE FROM ${name}`).run();
  await D.prepare("UPDATE leadgen_funnels SET theme_json = NULL").run();
  for (const { name } of (await rig.bindings.CACHE.list()).keys) await rig.bindings.CACHE.delete(name);
  const browser = await chromium.launch({ args: ["--host-resolver-rules=MAP *.localhost 127.0.0.1"] });
  const walk = async (number: 24 | 25) => {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1" });
    const page = await ctx.newPage(); page.setDefaultTimeout(8000);
    const began = rig.everything().length, seen: string[] = [], errors: string[] = [], events: string[] = [];
    page.on("pageerror", e => errors.push(String(e)));
    page.on("response", r => { const u = new URL(r.url()); if (u.pathname.startsWith("/lg/")) seen.push(`${r.request().method()} ${u.pathname.replace(/lgn_\w+/, "V")} ${r.status()}`); });
    page.on("request", r => { if (r.method() === "POST" && r.url().includes("/lg/track")) for (const m of (r.postData() ?? "").matchAll(/"(?:event_type|event_name|type|event)":"([\w.-]+)"/g)) events.push(m[1]!); });
    await page.route(u => u.pathname === "/lg/" + slug, async route => {
      const res = await route.fetch(), html = await res.text();
      console.log("PROBE why " + JSON.stringify([...html.matchAll(/.{60}"dyn".{160}/g)].slice(0, 4).map(m => m[0])) + (html.match(/\/lg\/runtime\/[\w./-]+/g) ?? []).join(" "));
      expect(html.split("/lg/runtime/25.js").length - 1).toBe(2); expect(html).not.toContain("/lg/runtime/dyn/");
      await route.fulfill({ response: res, body: html.replaceAll("/lg/runtime/25.js", `/lg/runtime/${number}.js`) });
    });
    await page.goto(`${rig.origin}/lg/${slug}`);
    await page.waitForFunction("!!window.__LG_ENGINE__");
    const version = await page.evaluate("window.__LG_ENGINE__.version");
    for (const [n, value] of [[1, "alpha"], [2, "beta"], [3, "gamma"]] as const) {
      await page.getByText("SCREEN " + n).filter({ visible: true }).first().waitFor();
      if (n === 2) { await page.reload(); await page.getByText("SCREEN 2").filter({ visible: true }).first().waitFor(); }
      await page.locator("input:visible, textarea:visible").first().fill(value);
      await page.locator("button:visible").filter({ hasText: /^\s*Continue\s*$/ }).first().tap();
    }
    await page.getByText("We will call you").first().waitFor(); await page.waitForTimeout(2500);
    await page.goto("about:blank"); await page.waitForTimeout(500);
    const leads = rig.everything().slice(began).map(r => `${r.partner} ${r.method} ${JSON.stringify(JSON.parse(r.body).lead)}`);
    await ctx.close();
    return { version, errors, leads, seen: [...new Set(seen)].map(s => s.replace(`/lg/runtime/${number}.js`, "/lg/runtime/N.js")).sort(), events: [...new Set(events)].sort() };
  };
  try {
    const old = await walk(24), fresh = await walk(25);
    console.log("PROBE " + JSON.stringify(old) + "\nPROBE " + JSON.stringify(fresh));
    expect(old.version).toBe("24"); expect(fresh.version).toBe("25");
    expect(old.errors).toEqual([]); expect(old.leads).toHaveLength(1); expect(old.leads[0]).toMatch(/alpha.*beta.*gamma/);
    expect({ ...old, version: 0 }).toEqual({ ...fresh, version: 0 });
    expect(old.seen.filter(s => !/ 2\d\d$/.test(s))).toEqual([]);
  } finally { await browser.close(); await rig.stop(); }
}, 120_000);
