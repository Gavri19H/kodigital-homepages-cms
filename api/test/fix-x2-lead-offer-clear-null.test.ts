// FIX-X2 (conductor item b): clearing a lead-offer text box in the inspector stores NULL, as the offer's own form
// sends a cleared field (FULL-INT2 step 31 part 2, widgets/r6/p17.ts "lead-offer" provider). Driven end to end: the
// real p17 widget script registers its lead-offer provider, which PATCHes the real admin route into a real SQLite DB.
import { createContext, runInContext } from "node:vm";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import admin from "../src/admin/router";
import { inspectorWidgets } from "../src/admin/leadgen/inspector/adapter";
import "../src/admin/leadgen/inspector/widgets/r6/p17";
import { P17_FIELD_WIDGET } from "../src/admin/leadgen/inspector/widgets/r6/p17-ids";
import { call, createDb, env, hasSqlite, type SqliteDb } from "./helpers/x06-a2-sqlite";

interface Provider { read(): Promise<Record<string, unknown> | null>; write(record: Record<string, unknown>, paths: string[]): unknown }

let db: SqliteDb;
beforeEach(() => { db = createDb(); });
afterEach(() => db.close());

function hostLeadOffer(publicId: string) {
  const providers: Record<string, Provider> = {};
  const requests: { method: string; url: string; body: unknown }[] = [];
  const inspector = {
    nativePage: { ids: { offer: publicId } },
    records(owner: string, provider: Provider) { providers[owner] = provider; },
    widget() {}, readonly() {}, action() {}, onInput() {},
  };
  const location = new URL("https://cms.example/admin/leadgen/offers/" + publicId + "/edit?inspector=2");
  const document = {
    querySelector: (selector: string) => (selector === "[data-insp-screens]" ? {} : null),
    querySelectorAll: () => [], getElementById: () => null, addEventListener() {}, readyState: "complete",
  };
  const bindings = env(db);
  const fetch = async (url: string, init: RequestInit = {}) => {
    requests.push({ method: init.method ?? "GET", url, body: init.body ? JSON.parse(String(init.body)) : undefined });
    return admin.request(url, init, bindings);
  };
  const window = { __LG_INSPECTOR__: inspector, location, addEventListener() {} };
  const script = inspectorWidgets().find(def => def.id === P17_FIELD_WIDGET)!.source;
  if (script.kind !== "script") throw new Error("p17 is a script widget");
  runInContext(script.script, createContext({ window, document, location, fetch, URL, URLSearchParams, Promise,
    setTimeout, clearTimeout }));
  return { providers, requests };
}

describe.skipIf(!hasSqlite)("FIX-X2 a cleared lead-offer text box stores null", () => {
  it("the inspector's lead-offer save PATCHes null for an emptied text field, and the column is NULL", async () => {
    const created = await call(db, "POST", "/api/admin/leadgen/offers", {
      offer_name: "Local offer", activity: "quote_funnel", vertical: "auto", conversion_tracking_method: "s2s_postback",
      offer_type: "cpl", cap_enabled: false, calls_provider_api: false, bid_source: "static", placements: ["main"],
    });
    expect(created.status, JSON.stringify(created.json)).toBe(201);
    const publicId = created.json.public_id as string;
    db.prepare("UPDATE leadgen_offers SET static_headline = 'Save today' WHERE public_id = ?").run(publicId);
    const column = () => (db.prepare("SELECT static_headline FROM leadgen_offers WHERE public_id = ?").get(publicId) as
      { static_headline: string | null }).static_headline;
    expect(column()).toBe("Save today");

    const { providers, requests } = hostLeadOffer(publicId);
    await Promise.resolve();
    const lead = providers["lead-offer"];
    expect(lead, "the page registers its lead-offer provider").toBeDefined();
    const record = (await lead!.read())!;
    expect(record.static_headline).toBe("Save today");
    // The person empties the box: the engine hands the provider the edited record and the changed path.
    await lead!.write({ ...record, static_headline: "" }, ["static_headline"]);

    const patch = requests.find(r => r.method === "PATCH")!;
    expect(patch.url).toContain("/offers/" + publicId);
    expect(patch.body).toEqual({ static_headline: null });
    expect(column()).toBeNull();
  });
});
