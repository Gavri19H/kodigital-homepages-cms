// N-14: event values that had no producer become ready variables an event-plan cell can pick.
//  - ready:back_from_payment  live paywall_view back_from_payment (boolean)  scout/funnel/src/client/analytics.ts:1623,
//                             set when the visitor goes back from payment     scout/funnel/src/client/controller.ts:724,1877
//  - ready:addon_bought       live coaching_upsell_accepted (boolean, default false, true once the add-on is bought)
//                             scout/funnel/src/domain/funnel.ts:136; controller.ts:3382,3404,3438; sent at controller.ts:3473
//  - ready:m_ecommerce        live { items:[{item_id,item_name,price,quantity:1}], value, currency, transaction_id }
//                             scout/funnel/src/client/analytics.ts:587-614 (Meta custom key: src/events/destinations.ts:35)
import { Hono } from "hono";
import { createContext, runInContext } from "node:vm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import admin from "../src/admin/router";
import type { Env } from "../src/env";
import { mintPublicId } from "../src/leadgen/ids";
import * as foundation from "../src/public/leadgen/dynamic/f";
import * as l11 from "../src/public/leadgen/dynamic/l11";
import { eventsHandler } from "../src/public/leadgen/dynamic/l11/server/events";
import type { Cell, CellField, Connector, ConnectorsArea } from "../src/public/leadgen/dynamic/l11/shared/model";
import { PRESETS } from "../src/public/leadgen/dynamic/l11/shared/presets";
import * as l9 from "../src/public/leadgen/dynamic/l9";
import { LG_DYN_PACKS } from "../src/public/leadgen/dynamic/packs.generated";
import { __resetDynamicRegistryForTests, registerDynamicLanes } from "../src/public/leadgen/dynamic/registry";
import { DYN_READY_GLOBAL } from "../src/public/leadgen/dynamic/shared/actions";
import { createDb, env, type SqliteDb } from "./helpers/x06-a2-sqlite";

const picked = (name: string, ref: string, group?: CellField["group"]): CellField =>
  ({ name, ...(group && { group }), source: { template: "{{v:x}}", spans: { x: { var: ref } } } });

describe("N-14 the values are listed in the variable picker", () => {
  let sqlite: SqliteDb;
  beforeEach(() => {
    sqlite = createDb("0092");
    __resetDynamicRegistryForTests();
    registerDynamicLanes([foundation, l9, l11]);
  });
  afterEach(() => {
    sqlite.close();
    __resetDynamicRegistryForTests();
  });

  it("offers Came back from payment, Bought an add-on and This moment: ecommerce", async () => {
    const response = await admin.request("/api/admin/leadgen/dyn/variables", {}, env(sqlite));
    expect(response.status).toBe(200);
    const { groups } = await response.json() as { groups: { group: string; items: { id: string; label: string; valueType: string }[] }[] };
    const items = new Map(groups.flatMap(group => group.items.map(item => [item.id, { ...item, group: group.group }])));
    expect(items.get("ready:back_from_payment")).toMatchObject({ group: "Checkout", valueType: "bool", label: "Came back from payment without paying" });
    expect(items.get("ready:addon_bought")).toMatchObject({ group: "Checkout", valueType: "bool", label: "Bought an add-on on this visit" });
    expect(items.get("ready:m_ecommerce")).toMatchObject({ group: "This moment", label: "This moment: ecommerce" });
  });

  it("the walk preset picks the produced values instead of values nobody sends", () => {
    const cells = Object.values(PRESETS.amplitude.defaultCells).flat();
    const refs = (event: string) => cells.filter(cell => cell!.event === event).flatMap(cell => cell!.fields)
      .flatMap(field => "template" in field.source ? Object.values(field.source.spans).map(span => [field.name, span.var]) : []);
    expect(refs("paywall_view")).toContainEqual(["back_from_payment", "ready:back_from_payment"]);
    expect(refs("accelerator_upsell_viewed")).toContainEqual(["coaching_upsell_accepted", "ready:addon_bought"]);
  });
});

describe("N-14 the shipped l9-memory pack publishes back_from_payment and addon_bought", () => {
  function storage(initial: Record<string, string> = {}) {
    const data = new Map(Object.entries(initial));
    return { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => { data.set(k, v); }, removeItem: (k: string) => { data.delete(k); } };
  }
  function tab(session: ReturnType<typeof storage>) {
    type Hooks = { boot(engine: unknown): void; screenEnter(index: number): void };
    let hooks!: Hooks;
    const listeners = new Map<string, Array<() => void>>();
    const context = createContext({
      sessionStorage: session, localStorage: storage(), document: { addEventListener() {} },
      addEventListener(type: string, fn: () => void) { listeners.set(type, [...(listeners.get(type) ?? []), fn]); },
      __LG_DYN__: { register(_name: string, registered: Hooks) { hooks = registered; } },
    });
    context.window = context;
    runInContext(LG_DYN_PACKS["l9-memory"]!.js, context);
    const engine: Record<string, unknown> = { config: { quote_id: "lgq_walk", sections: [] } };
    hooks.boot(engine);
    const ready = () => context[DYN_READY_GLOBAL] as Record<string, unknown>;
    const emit = (moment: string) => (listeners.get(moment) ?? []).forEach(fn => fn());
    return { hooks, ready, emit, markPaid: () => (engine.l9PurchaseMemory as { markPaid(): void }).markPaid() };
  }

  it("back_from_payment is false, true after going back from a shown payment form, false once paid", () => {
    const session = storage();
    const visit = tab(session);
    expect(visit.ready()["ready:back_from_payment"]).toBe(false);
    session.setItem("lg_dyn_l9_pending", JSON.stringify({ quote: "lgq_walk", sectionIndex: 3, mode: "buy" }));
    visit.hooks.screenEnter(2);
    expect(visit.ready()["ready:back_from_payment"]).toBe(true);
    visit.markPaid();
    expect(visit.ready()["ready:back_from_payment"]).toBe(false);
  });

  it("addon_bought is false until an add-on is accepted and stays true for the tab", () => {
    const session = storage();
    const visit = tab(session);
    expect(visit.ready()["ready:addon_bought"]).toBe(false);
    visit.emit("addon_accepted");
    expect(visit.ready()["ready:addon_bought"]).toBe(true);
    visit.hooks.screenEnter(5);
    expect(visit.ready()["ready:addon_bought"]).toBe(true);
    expect(tab(session).ready()["ready:addon_bought"]).toBe(true);
    expect(tab(storage()).ready()["ready:addon_bought"]).toBe(false);
  });
});

describe("N-14 This moment: ecommerce is sent by the server and the browser pixel", () => {
  const quoteId = 41;
  let sqlite: SqliteDb;
  let bindings: Env;
  let quote: string;
  const pending: Promise<unknown>[] = [];
  const fetchPartner = vi.fn<typeof fetch>();
  const partner: Connector = {
    id: crypto.randomUUID(), name: "Shop partner", kind: "web",
    web: { method: "POST", url: "https://custom.example/events", body: "json", headers: [] },
  };
  const cell: Cell = { key: "buy", connector_id: partner.id, event: "purchase", rules: {}, fields: [picked("ecommerce", "ready:m_ecommerce")] };
  const purchase = {
    transaction_id: "pi_walk_1", amount: 37.25, currency: "cad", plan_id: "twelve", plan_type: "12_week", kind: "plan",
  };
  const expected = {
    items: [{ item_id: "twelve", item_name: "12_week", price: 37.25, quantity: 1 }], value: 37.25, currency: "CAD", transaction_id: "pi_walk_1",
  };

  beforeEach(async () => {
    sqlite = createDb("0092");
    bindings = { ...env(sqlite), LEADGEN_CONFIG_SIGNING_KEY: "fixture-only-events-signing-key" };
    quote = mintPublicId("quote");
    await bindings.DB.prepare(`INSERT INTO leadgen_quotes (id, public_id, quote_name, activity, verticals_json)
      VALUES (?, ?, 'Walk', 'quote_funnel', '[]')`).bind(quoteId, quote).run();
    const area: ConnectorsArea = { v: 1, connectors: [partner], plan: [{ moment: "purchase", cells: [cell] }] };
    await bindings.DB.prepare("INSERT INTO leadgen_dyn_quote_settings (quote_id, area, json) VALUES (?, ?, ?)")
      .bind(quoteId, "connectors", JSON.stringify(area)).run();
    fetchPartner.mockReset().mockImplementation(async () => new Response(null, { status: 204 }));
    vi.stubGlobal("fetch", fetchPartner);
  });
  afterEach(async () => {
    await Promise.all(pending.splice(0));
    vi.unstubAllGlobals();
    sqlite.close();
  });

  it("the server fills the picked ecommerce from the purchase moment's own facts", async () => {
    const router = new Hono<{ Bindings: Env }>().post("/lg/dyn/events", eventsHandler);
    const body = {
      envelope: { moment: "purchase", event_id: crypto.randomUUID(), quote_id: quote, variant_id: mintPublicId("funnel_variant"),
        visitor_id: "lgv-fixture", ts: Date.now(), props: purchase },
      cells: [cell.key], values: {}, page: { url: "https://quote.example/buy", referrer: "" },
    };
    const res = await router.request("/lg/dyn/events", { method: "POST", body: JSON.stringify(body), headers: { "content-type": "application/json" } },
      bindings, { waitUntil(work) { pending.push(work); }, passThroughOnException() {}, props: {} });
    expect(res.status).toBe(202);
    await Promise.all(pending);
    const sent = fetchPartner.mock.calls.map(([, init]) => JSON.parse(String(init?.body)) as Record<string, unknown>);
    expect(sent).toHaveLength(1);
    expect(sent[0]!.ecommerce).toEqual(expected);
  });

  it("the shipped l11-pixels pack sends it as Facebook custom data", () => {
    const fbq = vi.fn();
    const context = createContext({
      __LG_DYN__: { actions: Object.create(null) }, location: { href: "https://quote.example/buy" }, fbq, document: {},
    });
    context.window = context;
    runInContext(LG_DYN_PACKS["l11-pixels"]!.js, context);
    let run!: (cell: unknown, ctx: unknown) => string[];
    (context.__LG_DYN__ as { actions: Record<string, (fn: unknown) => void> }).actions["l11-pixels"]!((fn: typeof run) => { run = fn; });
    const fired = run({ k: "buy", c: "fb", e: "Purchase", f: [{ n: "ecommerce", g: "custom", s: cell.fields[0]!.source }] }, {
      plan: { fb: { pixel_ids: ["123456"] } }, eventId: "pi_walk_1", values: () => undefined, props: purchase, test: false,
    });
    expect(fired).toEqual(["123456"]);
    const track = fbq.mock.calls.find(call => call[0] === "trackSingle")!;
    expect(track[3]).toEqual({ ecommerce: expected });
  });
});
