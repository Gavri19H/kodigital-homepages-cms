import { afterEach, expect, it } from "vitest";
import admin from "../src/admin/router";
import { leadgenConfigKey, leadgenShellKey } from "../src/cache/cache-keys";
import { makeKvStub } from "./helpers/leadgen-analytics-harness";
import { addSite, createDb, env, type SqliteDb } from "./helpers/x06-a2-sqlite";

type Entity = { id: number; public_id: string };
type Quote = Entity & { funnels: (Entity & { variants: Entity[] })[] };
const site = "popup-site";
let db: SqliteDb;
let bindings: ReturnType<typeof env>;

function setup(migration: string) {
  db = createDb(migration);
  bindings = env(db);
  const { kv, store } = makeKvStub();
  bindings.CACHE = Object.assign(kv, {
    async list({ prefix = "" }) {
      const keys = [...store.keys()].filter(name => name.startsWith(prefix)).map(name => ({ name }));
      return { keys, list_complete: true };
    },
  });
  addSite(db, site, "Pop-ups", "health");
}

afterEach(() => db.close());

async function write<T>(method: string, path: string, body: unknown, status = 200): Promise<T> {
  const response = await admin.request("/api/admin/leadgen/" + path, {
    method, headers: { "content-type": "application/json" }, body: JSON.stringify(body),
  }, bindings);
  const text = await response.text();
  expect(response.status, text).toBe(status);
  return JSON.parse(text) as T;
}

function content(questionId: string) {
  return { components: [{ type: "TwoButtonYesNo", question_id: questionId,
    question_key: questionId, internal_field: questionId, answer_type: "boolean" }] };
}

function section(name: string, display_mode?: "popup") {
  return write<Entity>("POST", "sections", { section_name: name, headline_text: name,
    activity: "quote_funnel", vertical: "life", content_json: content("insured"), display_mode }, 201);
}

async function warmQuote(slug: string) {
  const quote = await write<Quote>("POST", "quotes", { quote_name: slug, activity: "quote_funnel", verticals: ["life"] }, 201);
  const funnel = quote.funnels[0]!;
  const variant = funnel.variants[0]!;
  db.prepare("INSERT INTO leadgen_site_quotes (quote_id, site_id, slug, enabled) VALUES (?, ?, ?, 1)")
    .run(quote.id, site, slug);
  const version = () => (db.prepare("SELECT content_version FROM leadgen_funnel_variants WHERE id = ?")
    .get(variant.id) as { content_version: number }).content_version;
  const before = version();
  const keys = [leadgenShellKey(site, slug, funnel.public_id, variant.public_id, before, 0, 1),
    leadgenConfigKey(site, funnel.public_id, variant.public_id, before, 0, 1)];
  for (const key of keys) await bindings.CACHE.put(key, slug);
  return { quote, variant, before, version, cached: () => Promise.all(keys.map(key => bindings.CACHE.get(key))) };
}

it("PATCH of an unplaced pop-up bumps and evicts only the quote that references its public ID", async () => {
  setup("0084");
  const using = await warmQuote("using");
  const neighbor = await warmQuote("neighbor");
  const popup = await section("Rule-only", "popup");
  const unrelated = await section("Unrelated", "popup");
  const settings = db.prepare("INSERT INTO leadgen_dyn_quote_settings (quote_id, area, json) VALUES (?, ?, ?)");
  settings.run(using.quote.id, "popups", JSON.stringify({ rules: [{ popup: popup.public_id }, { popup: popup.public_id }] }));
  settings.run(neighbor.quote.id, "popups", JSON.stringify({ note: "Archived reference to " + popup.public_id }));
  expect(db.prepare("SELECT section_id FROM leadgen_funnel_variant_sections").all()).toEqual([]);

  await write("PATCH", "sections/" + unrelated.public_id, { content_json: content("covered") });
  expect(using.version()).toBe(using.before);
  expect(neighbor.version()).toBe(neighbor.before);
  expect(await using.cached()).toEqual(["using", "using"]);
  expect(await neighbor.cached()).toEqual(["neighbor", "neighbor"]);

  await write("PATCH", "sections/" + popup.public_id, { content_json: content("covered") });
  expect(using.version()).toBe(using.before + 1);
  expect(neighbor.version()).toBe(neighbor.before);
  expect(await using.cached()).toEqual([null, null]);
  expect(await neighbor.cached()).toEqual(["neighbor", "neighbor"]);
});

it("keeps version bumps and KV eviction for placed sections on a pre-0084 database", async () => {
  setup("0083");
  const using = await warmQuote("legacy");
  const placed = await section("Placed");
  db.prepare("INSERT INTO leadgen_funnel_variant_sections (variant_id, section_id, position) VALUES (?, ?, 0)")
    .run(using.variant.id, placed.id);

  await write("PATCH", "sections/" + placed.public_id, { content_json: content("covered") });
  expect(using.version()).toBe(using.before + 1);
  expect(await using.cached()).toEqual([null, null]);
});
