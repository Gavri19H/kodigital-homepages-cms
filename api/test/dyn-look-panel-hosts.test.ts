// R-j (S2 spec-fix1d; CONTRACT §6 rule 1 "One editor panel shows it."; spec 3.6b): the look panel starts and saves on
// EVERY host page that mounts it, at that host's scope (Themes page → the saved theme; quote editor → the funnel's own
// theme_json). The host list is rebuilt at run time: every call of themeScreenClientScript( or lookPanelScript( in src.
// Per host: the page as the admin router serves it (sqlite seeded from the production-config fixture, KV themes), its
// theme-screen scripts (screen host + panel) run in node:vm over test/helpers/mini-dom.ts with fetch going to the real
// admin router; the panel's screen (part-defaults) opened; the kinds listed; one Save → the plan request at the host's
// scope, and the one write it plans.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { createContext, runInContext } from "node:vm";
import { describe, expect, it } from "vitest";
import admin from "../src/admin/router";
import { savedThemeProviderScript, screenHostScript } from "../src/admin/leadgen/inspector/screen-host";
import { themeScreenClientScript } from "../src/admin/leadgen/inspector/spec/screens-theme";
import { lookPanelKinds } from "../src/admin/leadgen/look-panel/model";
import { lookPanelScript } from "../src/admin/leadgen/look-panel/panel";
import { API, b3Setup, openQuoteEditor, type B3Harness, type Exchange, useDocument } from "./helpers/dyn-look-b3";
import { ctxCapture, settle as settleAll } from "./helpers/leadgen-analytics-harness";
import { miniDocument, type MiniDocument } from "./helpers/mini-dom";
import { hasSqlite } from "./helpers/x06-a2-sqlite";

const SRC = fileURLToPath(new URL("../src/", import.meta.url));
const CALL = /\b(themeScreenClientScript|lookPanelScript)\(/;
/** Every "src/<file>:<line>" that calls themeScreenClientScript( or lookPanelScript( (definitions and comments left out). */
function callSites(): string[] {
  return (readdirSync(SRC, { recursive: true }) as string[]).filter(f => f.endsWith(".ts")).sort().flatMap(f =>
    readFileSync(join(SRC, f), "utf8").split("\n").flatMap((line, i) =>
      CALL.test(line) && !/^\s*(\/\/|\*)/.test(line) && !/function\s+(themeScreenClientScript|lookPanelScript)\(/.test(line)
        ? [`src/${f}:${i + 1}`] : []));
}

interface Page { document: MiniDocument; exchanges: Exchange[]; open(entry: string): void; settle(): Promise<void> }
interface Host { name: string; scope: "theme" | "funnel"; target(h: B3Harness): string; write(h: B3Harness): string; open(h: B3Harness): Promise<Page> }

/** The Themes page with the harness's saved theme selected (inspector v2, library tab): its v2 scripts, as served. */
async function themesPage(h: B3Harness): Promise<Page> {
  const res = await admin.request(`/admin/leadgen/themes?theme=${encodeURIComponent(h.themeId)}`, {}, h.env, ctxCapture().ctx);
  const html = await res.text();
  const first = themeScreenClientScript("theme"), last = screenHostScript(false);
  const from = html.indexOf(first), to = html.indexOf(last, from);
  if (res.status !== 200 || from < 0 || to < 0) throw new Error(`the Themes page (HTTP ${res.status}) does not serve its theme screen scripts`);
  const source = html.slice(from, to + last.length);
  if (!source.includes(savedThemeProviderScript(h.themeId))) throw new Error(`the Themes page is not open on the saved theme ${h.themeId}`);
  const document = miniDocument(html.replace(/<script\b(?![^>]*application\/json)[^>]*>[\s\S]*?<\/script>/gi, ""));
  useDocument(document); // as in a browser: the panel draws through its mount's ownerDocument
  const exchanges: Exchange[] = [];
  const pending: Promise<unknown>[] = [];
  async function call(url: string, init: RequestInit = {}) {
    const { ctx, promises } = ctxCapture();
    Object.assign(ctx, { exports: { PublicPage: { purgeTags: async () => ({ success: true }) } } });
    const reply = await admin.request(url, init, h.env, ctx);
    await settleAll(promises);
    exchanges.push({ url, method: (init.method ?? "GET").toUpperCase(), status: reply.status, reply: await reply.clone().text(),
      body: typeof init.body === "string" ? JSON.parse(init.body) : undefined });
    return reply;
  }
  const fetch = (url: string, init?: RequestInit) => { const p = call(url, init); pending.push(p); return p; };
  const location = { search: "", hash: "", pathname: "/admin/leadgen/themes" };
  const window: Record<string, unknown> = { location, alert: () => undefined, confirm: () => true, addEventListener() {}, setTimeout, clearTimeout };
  runInContext(source, createContext({ document, window, location, fetch, URLSearchParams, Event, FormData, setTimeout, clearTimeout, console }));
  const settle = async () => {
    for (let i = 0; i < 40; i++) { await Promise.allSettled(pending.slice()); await new Promise(r => setTimeout(r, 0)); }
  };
  await settle();
  const inspector = window["__LG_INSPECTOR__"] as { screens?: { open(id: string): void } } | undefined;
  if (!inspector?.screens) throw new Error("the Themes page's screen host did not start");
  return { document, exchanges, settle, open: entry => inspector.screens!.open(entry) };
}

/** Each host page file (a caller found by callSites) and how its page is booted. */
const HOSTS: Record<string, Host> = {
  "src/admin/leadgen/ui-theme-manager.ts": {
    name: "Themes page", scope: "theme", open: themesPage, target: h => h.themeId,
    write: h => `PATCH ${API}/themes/${h.themeId}`,
  },
  "src/admin/leadgen/ui-quotes.ts": {
    name: "quote editor", scope: "funnel", target: h => String(h.a.public_id),
    write: h => `PUT ${API}/funnels/${String(h.a.public_id)}/theme`,
    open: async h => {
      const ed = await openQuoteEditor(h);
      return { document: ed.document, exchanges: ed.exchanges, settle: ed.settle, open: entry => ed.inspector.screens.open(entry) };
    },
  },
};
// The panel script itself is appended inside themeScreenClientScript (checked below); that call is not a page.
const PANEL_IN_SCREEN_SCRIPT = "src/admin/leadgen/inspector/spec/screens-theme.ts";

describe("R-j: the host list", () => {
  it("every caller is a known host page (or the panel inside the theme screen script), and every host is still a caller", () => {
    const sites = callSites();
    const files = [...new Set(sites.map(s => s.replace(/:\d+$/, "")))];
    console.log(`[R-j] call sites: ${sites.join(" ")}`);
    expect(files.filter(f => f !== PANEL_IN_SCREEN_SCRIPT).sort()).toEqual(Object.keys(HOSTS).sort());
    expect(themeScreenClientScript("theme").endsWith(lookPanelScript())).toBe(true);
    expect(themeScreenClientScript("funnel-theme").endsWith(lookPanelScript())).toBe(true);
  });
});

describe.skipIf(!hasSqlite)("R-j: the panel starts and saves on every host page, at that host's scope", () => {
  for (const [file, host] of Object.entries(HOSTS)) {
    it(`${host.name} (${file}): Part defaults lists the kinds; one Save plans and writes at scope ${host.scope}`, async () => {
      const h = await b3Setup();
      h.reset();
      try {
        const p = await host.open(h);
        p.open("part-defaults");
        await p.settle();
        const listed = p.document.querySelectorAll("[data-look-kind]").map(n => n.getAttribute("data-look-kind"));
        const message = p.document.querySelector("[data-look-message]")?.textContent || "no message";
        expect(listed, `${host.name}: the panel lists no kinds (panel ${p.document.querySelector("[data-look-panel]") ? "drawn" : "not drawn"}, ${message})`)
          .toEqual(lookPanelKinds().map(k => k.role));
        const kind = p.document.querySelector('[data-look-kind="answer_card"]')!;
        kind.querySelector('[data-look-kind-toggle="answer_card"]')!.click();
        await p.settle();
        const input = kind.querySelector('[data-look-key="box.corners.all"]')?.querySelector('[data-look-input] input[type="number"]');
        expect(input, "the answer_card kind shows a Corners number box").toBeTruthy();
        input!.value = "12";
        input!.fire("change");
        const before = p.exchanges.length;
        kind.querySelector("[data-look-save]")!.click();
        await p.settle();
        const sent = p.exchanges.slice(before);
        expect(sent.find(x => x.url.endsWith("/looks/plan"))?.body).toEqual(
          { scope: host.scope, targetId: host.target(h), role: "answer_card", changes: { "box.corners.all": 12 } });
        expect(sent.filter(x => x.method !== "GET" && !x.url.endsWith("/looks/plan")).map(x => `${x.method} ${x.url} ${x.status}`))
          .toEqual([`${host.write(h)} 200`]);
        expect(kind.querySelector("[data-look-status]")?.textContent).toBe("Saved.");
      } finally {
        h.reset();
      }
    }, 120_000);
  }
});
