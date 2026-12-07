import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { mintPublicId } from "../src/leadgen/ids";
import { __resetDynamicRegistryForTests } from "../src/public/leadgen/dynamic/registry";
import { call, createDb, env, type SqliteDb } from "./helpers/x06-a2-sqlite";

const endpoint = "/api/admin/leadgen/dyn/screens";

describe("GET dynamic screens through the admin router", () => {
  let sqlite: SqliteDb;
  let db: D1Database;
  const quoteId = 17;
  const quotePublicId = mintPublicId("quote");

  function addQuote(id: number, publicId: string) {
    return db.prepare(`INSERT INTO leadgen_quotes (id, public_id, quote_name, activity, verticals_json)
      VALUES (?, ?, 'Quote', 'quote_funnel', '[]')`).bind(id, publicId).run();
  }

  async function addVariant(owner: number) {
    const funnel = await db.prepare("INSERT INTO leadgen_funnels (public_id, quote_id, funnel_name) VALUES (?, ?, 'Funnel')")
      .bind(mintPublicId("funnel"), owner).run();
    const variant = await db.prepare("INSERT INTO leadgen_funnel_variants (public_id, funnel_id) VALUES (?, ?)")
      .bind(mintPublicId("funnel_variant"), funnel.meta.last_row_id).run();
    return variant.meta.last_row_id;
  }

  async function addSection(id: number, name: string, headline: string, mode: "popup" | "screen" | null) {
    const publicId = mintPublicId("section");
    await db.prepare(`INSERT INTO leadgen_sections
      (id, public_id, section_name, headline_text, display_mode, activity, vertical, content_json)
      VALUES (?, ?, ?, ?, ?, 'quote_funnel', 'life', '{"components":[]}')`)
      .bind(id, publicId, name, headline, mode).run();
    return publicId;
  }

  beforeEach(async () => {
    sqlite = createDb("0084");
    db = env(sqlite).DB;
    await addQuote(quoteId, quotePublicId);
  });

  afterEach(() => {
    __resetDynamicRegistryForTests();
    sqlite.close();
  });

  it("lists each placed screen in order for both quote identifiers and marks only pop-ups", async () => {
    const variant = await addVariant(quoteId);
    const secondVariant = await addVariant(quoteId);
    const otherQuote = 18;
    await addQuote(otherQuote, mintPublicId("quote"));
    const otherVariant = await addVariant(otherQuote);

    const welcome = await addSection(4, "Welcome", "Start here", null);
    const details = await addSection(3, "Details", "Tell us more", "screen");
    const popup = await addSection(1, "Help", "How it works", "popup");
    const finish = await addSection(2, "Finish", "", null);
    const summary = await addSection(6, "Summary", "Your details", "screen");
    await addSection(5, "Other quote", "Elsewhere", "popup");

    const place = db.prepare(`INSERT INTO leadgen_funnel_variant_sections
      (quote_id, variant_id, position, section_id) VALUES (?, ?, ?, ?)`);
    await place.bind(quoteId, null, 0, 4).run();
    await place.bind(null, variant, 2, 2).run();
    await place.bind(null, variant, 1, 1).run();
    await place.bind(null, variant, 0, 3).run();
    await place.bind(null, secondVariant, 0, 3).run();
    await place.bind(null, secondVariant, 1, 6).run();
    await place.bind(otherQuote, null, 0, 5).run();
    await place.bind(null, otherVariant, 0, 5).run();

    const screens = [
      { id: welcome, name: "Welcome", headline: "Start here", popup: false },
      { id: details, name: "Details", headline: "Tell us more", popup: false },
      { id: popup, name: "Help", headline: "How it works", popup: true },
      { id: finish, name: "Finish", headline: "", popup: false },
      { id: summary, name: "Summary", headline: "Your details", popup: false },
    ];
    for (const id of [quoteId, quotePublicId]) {
      expect(await call(sqlite, "GET", `${endpoint}?quote_id=${id}`)).toEqual({ status: 200, json: { screens } });
    }
  });

  it("returns an empty list for a quote with no placements", async () => {
    expect(await call(sqlite, "GET", `${endpoint}?quote_id=${quotePublicId}`))
      .toEqual({ status: 200, json: { screens: [] } });
  });

  it("returns the quote 404 for missing, malformed and unknown identifiers", async () => {
    for (const suffix of ["", "?quote_id=wrong", "?quote_id=999", "?quote_id=" + mintPublicId("quote")]) {
      expect(await call(sqlite, "GET", endpoint + suffix)).toEqual({ status: 404, json: { error: "Quote not found" } });
    }
  });
});
