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

function addSettings(quote: Entity, area: string, value: unknown) {
  db.prepare("INSERT INTO leadgen_dyn_quote_settings (quote_id, area, json) VALUES (?, ?, ?)")
    .run(quote.id, area, JSON.stringify(value));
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
  addSettings(using.quote, "popups", { rules: [{ popup: popup.public_id }, { popup: popup.public_id }] });
  addSettings(neighbor.quote, "popups", { note: "Archived reference to " + popup.public_id });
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

it("GET usage names each quote with an exact reference to the unplaced pop-up", async () => {
  setup("0084");
  const { quote } = await warmQuote("using");
  const neighbor = await warmQuote("neighbor");
  const popup = await section("Rule-only", "popup");
  addSettings(quote, "popups", { rules: [{ popup: popup.public_id }, { popup: popup.public_id }] });
  addSettings(quote, "flow", { section_id: popup.public_id });
  addSettings(neighbor.quote, "popups", { rules: [{ popup: popup.public_id + "1" }], note: "See " + popup.public_id });

  const response = await admin.request("/api/admin/leadgen/sections/" + popup.public_id + "/usage", {}, bindings);
  expect(response.status).toBe(200);
  expect(await response.json()).toEqual({
    usage: {
      variants: [{
        quote_id: quote.id, quote_public_id: quote.public_id, quote_name: "using", quote_status: "draft",
        funnel_public_id: null, funnel_name: null, variant_public_id: null, variant_label: null,
        variant_status: null, position: null, named_in: "popup", // R7-294: the server says what the row is
      }],
      rules: [],
    },
    live_funnels: 1, // contract C23, L10-07: usage reply gains live_funnels
  });
});

it("DELETE protects a pop-up used only by quote settings until its last reference is removed", async () => {
  setup("0084");
  const { quote } = await warmQuote("using");
  const popup = await section("Rule-only", "popup");
  const path = "sections/" + popup.public_id;
  addSettings(quote, "popups", { rules: [{ popup: popup.public_id }] });

  const conflict = await write("DELETE", path, undefined, 409);
  expect(conflict).toEqual({
    error: "This section is used by quotes — archive it instead",
    usage: { variants: [expect.objectContaining({ quote_public_id: quote.public_id, quote_name: "using" })], rules: [] },
  });
  const archived = await write<{ status: string }>("PATCH", path, { status: "archived" });
  expect(archived.status).toBe("archived");
  expect(await write("DELETE", path, undefined, 409)).toEqual(conflict);

  db.prepare("UPDATE leadgen_dyn_quote_settings SET json = ? WHERE quote_id = ? AND area = ?")
    .run(JSON.stringify({ note: "Former pop-up " + popup.public_id }), quote.id, "popups");
  expect(await write("DELETE", path, undefined)).toEqual({
    ok: true, id: popup.id, public_id: popup.public_id, deleted: "hard",
  });
  expect(db.prepare("SELECT id FROM leadgen_sections WHERE id = ?").get(popup.id)).toBeUndefined();
});

it.each(["0083", "0084"])("preserves usage and delete responses without quote settings on %s", async (migration) => {
  setup(migration);
  const { quote } = await warmQuote("legacy");
  const placed = await section("Shared");
  const path = "/api/admin/leadgen/sections/" + placed.public_id;
  db.prepare("INSERT INTO leadgen_funnel_variant_sections (quote_id, section_id, position) VALUES (?, ?, ?)")
    .run(quote.id, placed.id, 0);
  const usage = {
    variants: [{
      quote_id: quote.id, quote_public_id: quote.public_id, quote_name: "legacy", quote_status: "draft",
      funnel_public_id: null, funnel_name: null, variant_public_id: null, variant_label: null,
      variant_status: null, position: 0,
    }],
    rules: [],
  };

  const used = await admin.request(path + "/usage", {}, bindings);
  expect(used.status).toBe(200);
  // contract C23, L10-07: usage reply gains live_funnels
  expect(await used.text()).toBe(JSON.stringify({ usage, live_funnels: 1 }));
  const blocked = await admin.request(path, { method: "DELETE" }, bindings);
  expect(blocked.status).toBe(409);
  expect(await blocked.text()).toBe(JSON.stringify({ error: "This section is used by quotes — archive it instead", usage }));

  db.prepare("DELETE FROM leadgen_funnel_variant_sections WHERE quote_id = ? AND section_id = ?").run(quote.id, placed.id);
  const unused = await admin.request(path + "/usage", {}, bindings);
  // contract C23, L10-07: usage reply gains live_funnels
  expect(await unused.text()).toBe(JSON.stringify({ usage: { variants: [], rules: [] }, live_funnels: 0 }));
  const deleted = await admin.request(path, { method: "DELETE" }, bindings);
  expect(deleted.status).toBe(200);
  expect(await deleted.text()).toBe(JSON.stringify({ ok: true, id: placed.id, public_id: placed.public_id, deleted: "hard" }));
});

it("a placement-blocked DELETE also names the detached quote and preserves existing placement details", async () => {
  setup("0084");
  const placed = await warmQuote("placed");
  const detached = await warmQuote("detached");
  const popup = await section("Also placed", "popup");
  const path = "sections/" + popup.public_id;
  db.prepare("INSERT INTO leadgen_funnel_variant_sections (variant_id, section_id, position) VALUES (?, ?, ?)")
    .run(placed.variant.id, popup.id, 3);
  const before = await write<{ usage: { variants: unknown[] } }>("DELETE", path, undefined, 409);
  expect(before.usage.variants).toEqual([expect.objectContaining({
    quote_name: "placed", variant_public_id: placed.variant.public_id, position: 3,
  })]);

  addSettings(placed.quote, "popups", { rules: [{ popup: popup.public_id }] });
  addSettings(detached.quote, "popups", { rules: [{ popup: popup.public_id }] });
  expect(await write("DELETE", path, undefined, 409)).toEqual({
    error: "This section is used by quotes — archive it instead",
    usage: {
      // contract part-answers-table#A1, L1-22 (re-applied by L1-INT2-1)
      variants: [
        expect.objectContaining({ quote_name: "detached", quote_public_id: detached.quote.public_id }),
        {
          quote_id: placed.quote.id, quote_public_id: placed.quote.public_id, quote_name: "placed", quote_status: "draft",
          funnel_public_id: null, funnel_name: null, variant_public_id: null, variant_label: null,
          variant_status: null, position: null, named_in: "popup", // R7-294
        },
        ...before.usage.variants,
      ],
      rules: [],
    },
  });
});
