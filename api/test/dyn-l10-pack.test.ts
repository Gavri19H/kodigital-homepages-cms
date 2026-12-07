import { runInNewContext } from "node:vm";
import { afterEach, expect, it, onTestFinished, vi } from "vitest";
import { mintPublicId } from "../src/leadgen/ids";
import type { LeadgenPublicConfig } from "../src/public/leadgen/config-dto";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { LG_DYN_ENGINE_FILE } from "../src/public/leadgen/dynamic/client/dyn-engine.generated";
import * as l10 from "../src/public/leadgen/dynamic/l10";
import { LG_DYN_PACK_MAX_BYTES, LG_DYN_PACKS } from "../src/public/leadgen/dynamic/packs.generated";
import {
  __resetDynamicRegistryForTests, dynAlwaysPacks, dynComponents, dynOptionGroups, dynPublicRoutes,
  dynQuoteAreas, dynSectionFields, dynThemeGroups, packsFor, usesDynamic,
} from "../src/public/leadgen/dynamic/registry";
import { leadgenPublicRouter } from "../src/public/leadgen/runtime-routes";
import { parseHtml } from "./helpers/mini-dom";
import { addSite, createDb, env as sqliteEnv } from "./helpers/x06-a2-sqlite";

function isPaymentPack(name: string): boolean {
  return name === "l10" || name.startsWith("l10-");
}

afterEach(() => {
  vi.restoreAllMocks();
  __resetDynamicRegistryForTests();
});

it("ships an ASCII payment host and keeps each payment pack within its byte budget", () => {
  expect(LG_DYN_PACKS.l10).toBeDefined();
  for (const [name, pack] of Object.entries(LG_DYN_PACKS).filter(([name]) => isPaymentPack(name))) {
    expect(Buffer.byteLength(pack.js, "utf8"), name).toBe(pack.bytes);
    expect(pack.bytes, name).toBeLessThanOrEqual(LG_DYN_PACK_MAX_BYTES);
    expect(pack.js, name).not.toMatch(/[^\x00-\x7f]/);
  }
});

it("installs the payment host without requests and preloads only Stripe.js when the paywall opens", async () => {
  const activity: string[] = [];
  const head = { appendChild: vi.fn() };
  const document = {
    head,
    createElement(tag: string) {
      activity.push("createElement " + tag);
      return { tag };
    },
  };
  const events = new EventTarget();
  const engine = { config: { quote_id: "quote", sections: [] } };
  const register = vi.fn<(_name: string, hooks: { boot(api: typeof engine): void }) => void>();
  const window = {
    location: new URL("https://quote.example/offer"), document, URL, CustomEvent,
    sessionStorage: { getItem: () => null },
    addEventListener: events.addEventListener.bind(events), dispatchEvent: events.dispatchEvent.bind(events),
    fetch: async () => { activity.push("fetch"); return Response.json({}); },
    XMLHttpRequest: class { constructor() { activity.push("XMLHttpRequest"); } },
    Image: class { constructor() { activity.push("Image"); } },
    __LG_DYN__: {
      register, loadPack: async () => { activity.push("loadPack"); },
      payment: undefined as { mount?: unknown } | undefined,
    },
  };
  runInNewContext(LG_DYN_PACKS.l10!.js, Object.assign(window, { window }));
  await new Promise<void>(resolve => setImmediate(resolve));
  expect(typeof window.__LG_DYN__.payment?.mount).toBe("function");
  expect(activity).toEqual([]);
  expect(head.appendChild).not.toHaveBeenCalled();

  register.mock.calls[0]![1].boot(engine);
  await new Promise<void>(resolve => setImmediate(resolve));
  expect(activity).toEqual([]);
  expect(head.appendChild).not.toHaveBeenCalled();

  window.dispatchEvent(new Event("paywall_seen"));
  await new Promise<void>(resolve => setImmediate(resolve));
  expect(activity).toEqual(["createElement link"]);
  expect(head.appendChild).toHaveBeenCalledExactlyOnceWith({
    tag: "link", rel: "preload", as: "script", href: "https://js.stripe.com/v3/",
  });
});

it("registers payment routes without registering quote features or an always-loaded pack", () => {
  ensureDynamicRegistered();
  expect(dynPublicRoutes().some(route => route.lane === "l10")).toBe(true);
  for (const entries of [dynComponents(), dynOptionGroups(), dynSectionFields(), dynQuoteAreas(), dynThemeGroups(), dynAlwaysPacks()]) {
    expect(entries.filter(entry => entry.lane === "l10")).toEqual([]);
  }
});

it.each([
  { name: "plain", timing: null },
  { name: "dynamic", timing: JSON.stringify({ mode: "timer", seconds: 3 }) },
])("serves identical bytes for a $name quote without Checkout before and after L10 registration", async ({ timing }) => {
  const db = createDb();
  onTestFinished(() => db.close());
  addSite(db, "quote", "Quote", "health");
  db.prepare("INSERT INTO domains (site_id, hostname, status) VALUES ('quote', 'quote.example', 'active')").run();
  db.prepare("INSERT INTO leadgen_quotes (id, public_id, quote_name, activity, verticals_json, status) VALUES (1, ?, 'Quote', 'quote_funnel', '[]', 'active')")
    .run(mintPublicId("quote"));
  db.prepare("INSERT INTO leadgen_site_quotes (site_id, quote_id, enabled, slug) VALUES ('quote', 1, 1, 'offer')").run();
  db.prepare("INSERT INTO leadgen_funnels (id, public_id, quote_id, funnel_name, status) VALUES (1, ?, 1, 'Offer', 'active')")
    .run(mintPublicId("funnel"));
  db.prepare("INSERT INTO leadgen_funnel_variants (id, public_id, funnel_id) VALUES (1, ?, 1)").run(mintPublicId("funnel_variant"));
  db.prepare(`INSERT INTO leadgen_sections (id, public_id, section_name, activity, vertical, headline_text, content_json, continue_timing_json)
    VALUES (1, ?, 'Welcome', 'quote_funnel', 'health', 'Welcome', ?, ?)`)
    .run(mintPublicId("section"), JSON.stringify({ components: [{ type: "ContinueButton", question_id: "next" }] }), timing);
  db.prepare("INSERT INTO leadgen_funnel_variant_sections (variant_id, section_id, position) VALUES (1, 1, 0)").run();

  const env = sqliteEnv(db);
  env.DB.batch = <T>(queries: D1PreparedStatement[]) => Promise.all(queries.map(q => q.all<T>()));
  env.EDGE_INNER = "1"; // Force both requests through the renderer, bypassing the HTML cache.
  async function render() {
    const response = await leadgenPublicRouter.request("https://quote.example/lg/offer", {}, env);
    expect(response.status).toBe(200);
    return Buffer.from(await response.arrayBuffer());
  }

  __resetDynamicRegistryForTests();
  const skipL10 = vi.spyOn(l10, "register").mockImplementationOnce(() => {});
  ensureDynamicRegistered();
  expect(skipL10).toHaveBeenCalledOnce();
  const before = await render();
  skipL10.mockRestore();
  __resetDynamicRegistryForTests();
  ensureDynamicRegistered();
  const after = await render();
  expect(after.equals(before)).toBe(true);

  const html = after.toString("utf8");
  expect(html).not.toMatch(/\/lg\/runtime\/dyn\/l10[.-]|js\.stripe\.com|store\.payproglobal\.com/);
  const doc = parseHtml(html);
  const config: LeadgenPublicConfig = JSON.parse(doc.querySelector("#lg-config")!.textContent);
  expect(usesDynamic(config)).toBe(timing !== null);
  const { first, later } = packsFor(config);
  expect([...first, ...later].filter(isPaymentPack)).toEqual([]);
  const scripts = doc.querySelectorAll("script[src]").map(script => script.getAttribute("src"));
  expect(scripts.includes("/lg/runtime/dyn/" + LG_DYN_ENGINE_FILE)).toBe(timing !== null);
});
