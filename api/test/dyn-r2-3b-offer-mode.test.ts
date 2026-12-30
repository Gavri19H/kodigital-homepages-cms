// Release 2, lane 3b, "pass stored offer mode to reading": Save on top cuts the reading of the reply by the way of bidding
// it has just stored. The page's real HTML and its own two scripts (the offer form's and the builder's) run here in Node,
// against the real admin routes and a SQLite built from every migration.
// Expectations: what release 1 (84deeef36) sends for the same input, read there once and written down.
import { createContext, runInContext } from "node:vm";
import { describe, expect, it } from "vitest";
import admin from "../src/admin/router";
import { miniDocument, MiniNode } from "./helpers/mini-dom";
import { call, createDb, env, page, type SqliteDb } from "./helpers/x06-a2-sqlite";

type Obj = Record<string, any>;
type Way = "static_no_request" | "request_static_bid" | "request_dynamic_bid";
const PROVIDER: Way = "request_dynamic_bid", FIXED: Way = "static_no_request", MANUAL: Way = "request_static_bid";
const START = { fields: { provider_id: "name", bid: "cpc" } };
const SCHEMA = { version: 1, root: { type: "object", children: [{ name: "zip", path: "zip", type: "string", source: "static", value: "1" }] } };

// What a browser has and mini-dom has not; each only where it is missing.
const missing: Record<string, PropertyDescriptor> = {
  defaultChecked: { get(this: MiniNode) { return this.hasAttribute("checked"); } },
  defaultValue: { get(this: MiniNode) { return this.tagName === "TEXTAREA" ? this.textContent : this.getAttribute("value") ?? ""; } },
  parentElement: { get(this: MiniNode) { return this.parentNode; } },
  nextSibling: { get(this: MiniNode) { const all = this.parentNode?.childNodes; return all?.[all.indexOf(this) + 1] ?? null; } },
};
for (const [name, how] of Object.entries(missing)) {
  if (!(name in MiniNode.prototype)) Object.defineProperty(MiniNode.prototype, name, { configurable: true, ...how });
}
const classes = Object.getOwnPropertyDescriptor(MiniNode.prototype, "classList")!.get!;
Object.defineProperty(MiniNode.prototype, "classList", { configurable: true, get(this: MiniNode) {
  const list = classes.call(this);
  return { toggle(name: string, on = !list.contains(name)) { list[on ? "add" : "remove"](name); return on; }, ...list };
} });

async function stored(way: Way) {
  (globalThis as Obj)["__LG_DYN_LANES_OFF__"] = false;
  const db: SqliteDb = createDb();
  const must = async (path: string, body: unknown) => {
    const res = await call(db, "POST", path, body);
    if (res.status !== 201) throw new Error(`set-up: ${path} ${res.status} ${JSON.stringify(res.json)}`);
    return res.json as Obj;
  };
  const offer = await must("/api/admin/leadgen/offers", {
    offer_name: "Local partner", activity: "quote_funnel", vertical: "business_loans", provider: "Local provider",
    conversion_tracking_method: "s2s_postback", offer_type: "cpl", calls_provider_api: way !== FIXED,
    bid_source: way === PROVIDER ? "response" : "static", ...(way === PROVIDER ? {} : { static_bid_value: 9, static_bid_currency: "USD" }),
    cap_enabled: false, placements: ["main"],
  });
  const api = `/api/admin/leadgen/offers/${offer.public_id}`;
  await must(api + "/payload-schemas", { schema_json: SCHEMA, carrier_parse_json: START });
  db.prepare("UPDATE leadgen_offer_payload_schemas SET sample_response_json = ?").run(JSON.stringify({ price: 4, data: { price: 5 } }));
  const route = `/admin/leadgen/offers/${offer.public_id}/edit`;
  return { db, route };
}
/** The page as the server draws it now, with its own script running. */
async function load(db: SqliteDb, route: string) {
  const document = miniDocument(await page(db, route));
  // mini-dom keeps no :checked.
  for (const el of [document as unknown as MiniNode, document.getElementById("lg-editor-form")!]) {
    const query = el.querySelector.bind(el);
    el.querySelector = (css: string) => css.endsWith(":checked")
      ? el.querySelectorAll(css.slice(0, -8)).find(e => e.checked) ?? null : query(css);
  }
  const sent: { method: string; url: string; body: Obj }[] = [];
  const location = { href: "https://cms.example" + route, pathname: route, search: "", hash: "", origin: "https://cms.example",
    reload() {}, replace() {}, assign() {} }; // loading again leaves this page as it is
  // The 20-second watch on an answer never fires here.
  const later = (fn: () => void, ms = 0) => ms > 5000 ? 0 : setTimeout(fn, 0);
  const window: Obj = { location, addEventListener() {}, removeEventListener() {}, setTimeout: later, clearTimeout() {}, confirm: () => true,
    matchMedia: () => ({ matches: false, addEventListener() {} }),
    sessionStorage: { getItem: () => null, setItem() {}, removeItem() {} } };
  const fetch = async (url: string, init: RequestInit = {}) => {
    if (init.method && init.method !== "GET") sent.push({ method: init.method, url, body: JSON.parse(String(init.body ?? "{}")) });
    return admin.request(url, init, env(db));
  };
  const context = createContext({ window, document, location, fetch, setTimeout: later, clearTimeout() {}, console, URL, URLSearchParams, Event,
    sessionStorage: window.sessionStorage, history: { replaceState() {} }, navigator: {} });
  // The form's own script and the builder's stand in one script tag, in the page's order.
  const own = document.querySelectorAll("script").filter(s => s.textContent.includes("function collectBody(errors)"));
  if (own.length !== 1 || !own[0]!.textContent.includes("window.lgPayloadBuilder = {")) throw new Error(`set-up: ${own.length} scripts with the form's Save`);
  runInContext(own[0]!.textContent, context);
  window.showToast = () => {}; // drawing the message is not what is asked here
  const box = (field: string) => document.querySelector(`[data-parse-field="${field}"] [data-parse-input]`)!;
  const versions = () => sent.filter(s => s.method === "POST" && s.url.endsWith("/payload-schemas")).map(s => s.body.carrier_parse_json);
  const idle = async (done: () => boolean, what: string) => {
    for (let i = 0; i < 400 && !done(); i++) await new Promise(r => setTimeout(r, 5));
    if (!done()) throw new Error(`${what} did not finish: ${JSON.stringify(sent)}`);
  };
  return {
    type(field: string, text: string) { const el = box(field); el.value = text; el.fire("input"); el.fire("change"); },
    shown: () => ({ says: document.getElementById("lg-editor-status")!.textContent, wrong: document.getElementById("lg-editor-error")!.textContent,
      bid: box("bid").value, click_url: box("click_url").value }),
    /** Clicks into the field's box, then on the sample path. */
    chip(field: string, path: string) {
      box(field).fire("focusin");
      document.querySelectorAll("[data-parse-chip]").find(c => c.getAttribute("data-parse-chip") === path)!.click();
    },
    pick(to: Way) {
      const radio = document.querySelectorAll('[name="auction_mode"]').find(r => r.value === to)!;
      radio.checked = true; radio.fire("change");
      if (to !== PROVIDER) { const bid = document.querySelector('[name="static_bid_value"]')!; if (!bid.value) bid.value = "9"; }
    },
    /** Presses Save on top; gives the way it stored and the readings it sent. */
    async save() {
      const from = sent.length;
      let answer: string | undefined;
      const button = document.getElementById("lg-editor-save") as unknown as { click(): void; lgSave(...a: unknown[]): Promise<string> };
      const own = button.lgSave;
      button.lgSave = (...a) => own(...a).then(words => (answer = words));
      try { button.click(); await idle(() => answer !== undefined, "Save"); } finally { button.lgSave = own; }
      if (answer) throw new Error("Save refused: " + answer);
      await new Promise(r => setTimeout(r, 20));
      const now = sent.slice(from);
      return { bid_source: now.find(s => s.method === "PATCH")!.body.bid_source,
        readings: now.filter(s => s.method === "POST" && s.url.endsWith("/payload-schemas")).map(s => s.body.carrier_parse_json) };
    },
    /** Presses Save the reading. */
    async read() {
      const many = versions().length, button = document.getElementById("lg-parse-save")!;
      button.click();
      await idle(() => versions().length > many && !button.disabled, "Save the reading");
      return versions().at(-1);
    },
    stored: () => JSON.parse(String((db.prepare(`SELECT s.carrier_parse_json AS r FROM leadgen_offers o
      JOIN leadgen_offer_payload_schemas s ON s.id = o.active_payload_schema_id`).get() as Obj).r)),
  };
}
type Page = Awaited<ReturnType<typeof load>>;
async function on(way: Way, body: (p: Page, reopen: () => Promise<Page>) => Promise<void>) {
  const { db, route } = await stored(way);
  try { await body(await load(db, route), () => load(db, route)); } finally { db.close(); }
}

const OWN = { fields: { provider_id: "name", bid: ["price", "data.price"], click_url: ["link", "data.link", "url"] } };
const ONE = { fields: { provider_id: "name", bid: "price, data.price", click_url: "link, data.link, url" } };
const write = (p: Page) => { p.type("bid", "price, data.price"); p.type("click_url", "link, data.link, url"); };

describe("Save on top stores the reading by the way of bidding it stores", () => {
  it.each([
    { name: "asked from the partner", from: PROVIDER, to: PROVIDER },
    { name: "changed from a fixed price to the partner's", from: FIXED, to: PROVIDER },
    { name: "changed from a manual bid to the partner's", from: MANUAL, to: PROVIDER },
  ])("bid $name: each path is a path of its own", ({ from, to }) => on(from, async p => {
    if (to !== from) p.pick(to);
    write(p);
    expect(await p.save()).toEqual({ bid_source: "response", readings: [OWN] });
    expect(p.stored()).toEqual(OWN);
  }));

  it("bid from the partner: a second Save without a change leaves the same", () => on(PROVIDER, async p => {
    write(p);
    await p.save();
    expect(await p.save()).toEqual({ bid_source: "response", readings: [] });
    expect(p.stored()).toEqual(OWN);
    // Not how often the page loads again: since T443 a typed reading counts as unsaved, and only the visible Save, not this hidden button, clears that.
    expect(p.shown()).toEqual({ says: "Saved", wrong: "", bid: "price, data.price", click_url: "link, data.link, url" });
  }));

  it("bid from the partner: Save on the page loaded again leaves the same", () => on(PROVIDER, async (p, reopen) => {
    write(p);
    await p.save();
    const again = await reopen();
    expect(await again.save()).toEqual({ bid_source: "response", readings: [] });
    expect(await again.read()).toEqual(OWN);
    expect(again.stored()).toEqual(OWN);
  }));

  it("bid from the partner: Save the reading, right after Save on top, sends the same again", () => on(PROVIDER, async p => {
    write(p);
    await p.save();
    expect(await p.read()).toEqual(OWN);
    expect(p.stored()).toEqual(OWN);
  }));

  it("bid from the partner: a sample path pressed after Save on top is added as a plain path", () => on(PROVIDER, async p => {
    p.type("bid", "price");
    await p.save();
    p.chip("bid", "data.price");
    expect(await p.save()).toEqual({ bid_source: "response", readings: [{ fields: { provider_id: "name", bid: ["price", "data.price"] } }] });
  }));

  it.each([
    { name: "fixed price", from: FIXED, to: FIXED },
    { name: "manual bid", from: MANUAL, to: MANUAL },
    { name: "partner's bid changed to a fixed price", from: PROVIDER, to: FIXED },
    { name: "partner's bid changed to a manual one", from: PROVIDER, to: MANUAL },
  ])("$name: the text keeps its commas, and stays so", ({ from, to }) => on(from, async p => {
    if (to !== from) p.pick(to);
    write(p);
    expect(await p.save()).toEqual({ bid_source: "static", readings: [ONE] });
    expect(await p.save()).toEqual({ bid_source: "static", readings: [] });
    expect(await p.read()).toEqual(ONE);
    expect(p.stored()).toEqual(ONE);
  }));
});
