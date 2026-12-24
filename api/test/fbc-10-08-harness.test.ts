import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { openAndSave, sqliteDumps, type Dump, type OpenSaveIO, type Report } from "../scripts/dyn-guard/open-and-save";
import { leadgenPublicRouter } from "../src/public/leadgen/runtime-routes";
import { addSite, call, createDb, env, hasSqlite, type SqliteDb } from "./helpers/x06-a2-sqlite";
import { markNewerEngine, markOlderEngine } from "./helpers/dyn-look-engine-marker";

const base = "/api/admin/leadgen";
const site = "harness-site";
type Row = Record<string, unknown>;
type Id = { id: number; public_id: string };
const ident = (name: string) => '"' + name.replaceAll('"', '""') + '"';

function rawDump(db: SqliteDb): Dump {
  const tables = db.prepare("SELECT name FROM sqlite_schema WHERE type='table' ORDER BY name").all() as { name: string }[];
  return Object.fromEntries(tables.map(({ name }) => [name, db.prepare(`SELECT * FROM ${ident(name)} ORDER BY rowid`).all() as Row[]]));
}

// Independent oracle: flatten each raw SQLite dump into individual addressed
// cells, then take the symmetric difference. No harness diff or key helper.
function expectedChanges(db: SqliteDb, before: Dump, after: Dump): Report["rows"] {
  const cells = new Map<string, Report["rows"][number]>();
  function take(snapshot: Dump, side: "before" | "after") {
    for (const [table, entries] of Object.entries(snapshot)) {
      const info = db.prepare(`PRAGMA table_info(${ident(table)})`).all() as { pk: number; name: string }[];
      let columns = info.filter(c => c.pk).sort((a, b) => a.pk - b.pk).map(c => c.name);
      if (table === "sqlite_sequence") columns = ["name"];
      if (table === "leadgen_section_answer_maps") columns = ["section_id", "question_id", "offer_id", "offer_payload_field_path"];
      for (const entry of entries) {
        const key = Object.fromEntries(columns.map(c => [c, entry[c]]));
        for (const [column, value] of Object.entries(entry)) {
          const id = JSON.stringify([table, key, column]);
          const cell = cells.get(id) ?? { table, key, column, before: { absent: true }, after: { absent: true } };
          cell[side] = value;
          cells.set(id, cell);
        }
      }
    }
  }
  take(before, "before");
  take(after, "after");
  return [...cells.values()].filter(c => JSON.stringify(c.before) !== JSON.stringify(c.after));
}

function ordered(changes: Report["rows"]) {
  const address = (c: Report["rows"][number]) => JSON.stringify([c.table, c.key, c.column]);
  return [...changes].sort((a, b) => address(a).localeCompare(address(b)));
}

async function fixture(db: SqliteDb) {
  async function request<T = Id>(method: string, path: string, body?: unknown, status = 200): Promise<T> {
    const result = await call(db, method, base + path, body);
    expect(result.status, method + " " + path + " " + JSON.stringify(result.json)).toBe(status);
    return result.json as T;
  }
  addSite(db, site, "Harness site", "finance");
  const domain = site + ".example";
  db.prepare("INSERT INTO domains (site_id, hostname, status) VALUES (?, ?, 'active')").run(site, domain);
  const scope = { activity: "quote_funnel", vertical: "finance" };
  const offer = await request("POST", "/offers", { ...scope, offer_name: "Coverage", offer_type: "cpl", placements: ["default"],
    conversion_tracking_method: "s2s_postback", calls_provider_api: false, bid_source: "static", cap_enabled: false }, 201);
  await request("POST", `/offers/${offer.id}/payload-schemas`, { schema_json: { version: 1, root: { type: "object", children: [
    { path: "data.coverage", name: "coverage", type: "string", source: "answer", internal_field: "coverage", required: true },
  ] } } }, 201);
  const mapping = { question_id: "choice", offer_id: offer.id, offer_payload_field_path: "data.coverage",
    provider_expected_type: "string", required_for_offer: true, output_value_map: { family: "F", individual: "I" } };
  const section = await request("POST", "/sections", { ...scope, section_name: "Insurance", headline_text: "Which coverage?",
    content_json: { components: [
      { type: "QuestionHeadline", question_id: "heading", bind: "section_headline" },
      { type: "ButtonAnswerGroup", question_id: mapping.question_id, question_key: "coverage_key", internal_field: "coverage",
        answer_type: "enum", choices: [
          { label: "Family", value: "family", analytics_id: "family" },
          { label: "Individual", value: "individual", analytics_id: "individual" },
        ] },
      { type: "ContinueButton", question_id: "continue" },
    ] }, selected_offers: [offer.id], answer_maps: [mapping] }, 201);
  const intro = await request("POST", "/sections", { ...scope, section_name: "Introduction", headline_text: "Ready?",
    content_json: { components: [{ type: "TwoButtonYesNo", question_id: "ready", internal_field: "ready", answer_type: "boolean" }, { type: "ContinueButton", question_id: "continue" }] } }, 201);
  const quote = await request<Id & { funnels: (Id & { variants: Id[] })[] }>("POST", "/quotes",
    { activity: scope.activity, quote_name: "Coverage quote", verticals: [scope.vertical] }, 201);
  const funnel = quote.funnels[0]!, a = funnel.variants[0]!;
  const q = "/quotes/" + quote.public_id, f = "/funnels/" + funnel.public_id;
  await request("POST", q + "/shared-page", { sections: [{ section_id: intro.public_id }] }, 201);
  await request("PUT", "/variants/" + a.public_id, {
    pages: [{ name: "Eligibility", slots: [{ kind: "fixed", section_id: section.public_id }] }],
  });
  const experiment = await request("POST", f + "/experiments", {}, 201);
  await request("POST", "/experiments/" + experiment.public_id + "/start", {});
  const b = await request("POST", "/variants/" + a.public_id + "/fork", {}, 201);
  await request("PUT", "/variants/" + b.public_id, { lander_headline: "B introduction" });
  await request("PUT", f + "/theme", { theme_json: { version: 1, palette: { brand_primary: "#123456" } } });
  await request("PUT", f + "/frame", { frame_config_json: { version: 1, template: "centered", footer: { trust_text: "Coverage" } } });
  await request("PATCH", f, { meta_pixel_id: "114422" });
  const rule = await request("POST", q + "/routing-rules", { rule_name: "Tag visits", priority: 1, match_mode: "all",
    conditions_json: { groups: [] }, feed_name: "coverage", target_funnel_id: funnel.public_id }, 201);
  await request("PUT", q + "/activation/" + site, { enabled: true, slug: "coverage" });

  const popup = await request("POST", "/sections", { ...scope, section_name: "More information", headline_text: "Details", display_mode: "popup",
    content_json: { components: [{ type: "TextBlock", question_id: "detail", props: { text: "Coverage details" } }] } }, 201);
  const areas: [string, unknown][] = [
    ["/dyn/l1/variables?quote_id=" + quote.id, { v: 1, calcs: [], timers: [], samples: {} }],
    ["/dyn/l7/settings?quote=" + quote.public_id, { rules: [{ id: "details", popup: popup.public_id, trigger: { kind: "manual" }, where: [], once: true }] }],
    ["/dyn/l12/flow?quote_id=" + quote.id, { v: 1, remember: { days: 7 }, screens: [{ section: intro.public_id, report_name: "Start" }],
      ab_names: [{ variant: b.public_id, name: "Alternate" }] }],
    ["/dyn/l6/progress?quote=" + quote.public_id, { counter: { hide_on: [] } }],
    ["/dyn/l11/quotes/" + quote.public_id + "/connectors", { v: 1, connectors: [], plan: [] }],
  ];
  await markNewerEngine(db, funnel.public_id); // CR-S2-8: the fixture's pop-up rule (quote pop-up settings) is a newer-engine feature
  for (const [path, body] of areas) await request("PUT", path, body);
  const publicUrl = "https://" + domain + "/lg/coverage";
  const page = async (url: string) => {
    if (url === publicUrl) {
      const tenant = env(db);
      // The public resolver batches SELECTs. The admin twin batches writes.
      tenant.DB.batch = <T>(queries: D1PreparedStatement[]) => Promise.all(queries.map(q => q.all<T>()));
      Object.assign(tenant.CACHE, { async getWithMetadata() { return { value: null, metadata: null }; } });
      const response = await leadgenPublicRouter.request(url, { headers: { Cookie: "ko_sid=00000000-0000-4000-8000-000000000000" } }, tenant);
      expect(response.status).toBe(200);
      const html = await response.text();
      expect(html).toContain('id="lg-config"');
      return Buffer.from(html);
    }
    const result = await request<{ preview: { css: string; pages: string[] } }>("POST", url, { mode: "all", site_id: site });
    expect(result.preview.pages.every(p => typeof p === "string" && p.length > 0)).toBe(true);
    return Buffer.from(JSON.stringify(result));
  };
  const io: OpenSaveIO = { admin: (method, path, body) => call(db, method, path, body), dump: () => rawDump(db) };
  return { io, section, intro, popup, offer, mapping, a, b, q, f, rule, areas, page, publicUrl,
    urls: [publicUrl, ...[a, b].map(v => "/variants/" + v.public_id + "/preview")] };
}

describe.skipIf(!hasSqlite)("contract §1 measure 5, L10-08 — open and save", () => {
  let db: SqliteDb;
  beforeEach(() => {
    vi.stubGlobal("__LG_DYN_LANES_OFF__", false);
    db = createDb();
  });
  afterEach(() => { db.close(); vi.unstubAllGlobals(); });

  it("accounts for all cells, both versions, published settings and each editor request", async () => {
    const { io, section, intro, popup, offer, a, b, q, f, rule, areas, urls, page } = await fixture(db);
    const before = rawDump(db);
    const firstPages = await Promise.all(urls.map(page));
    const writes = new Map<string, unknown>();
    const requests: { route: string; status: number }[] = [];
    const report = await openAndSave({ ...io, page, async admin(method, path, body) {
      const result = await io.admin(method, path, body);
      const route = method + " " + path;
      requests.push({ route, status: result.status });
      if (method !== "GET") {
        expect(writes.has(route)).toBe(false);
        writes.set(route, body);
      }
      return result;
    } }, { pages: urls });
    const after = rawDump(db);
    const secondPages = await Promise.all(urls.map(page));
    expect(ordered(report.rows)).toEqual(ordered(expectedChanges(db, before, after)));
    expect(report.routes.filter(r => r.status !== 200 || r.error)).toEqual([]);
    expect(report.routes.map(({ route, status }) => ({ route, status }))).toEqual(requests);
    const expected = [
      ...[section, intro, popup].map(s => ["PATCH", "/sections/" + s.public_id]),
      ...[a, b].map(v => ["PUT", "/variants/" + v.public_id]), ["PUT", q + "/shared-page"],
      ["PUT", f + "/theme"], ["PUT", f + "/frame"], ["PATCH", f], ["PATCH", "/routing-rules/" + rule.public_id],
      ["PUT", q + "/activation/" + site], ...areas.map(([path]) => ["PUT", path]),
    ].map(([verb, path]) => verb + " " + base + path);
    expect([...writes.keys()].sort()).toEqual(expected.sort());
    expect(writes.get("PATCH " + base + "/sections/" + section.public_id)).toMatchObject({
      selected_offers: [offer.id], answer_maps: [{ question_id: "choice", offer_payload_field_path: "data.coverage" }],
    });
    // INT-M19 gate fix (a19bd09e INT-M18): the guard's board save sends the stored page name back.
    expect(writes.get("PUT " + base + "/variants/" + a.public_id)).toEqual({
      pages: [{ name: "Eligibility", slots: [{ kind: "fixed", section_id: section.public_id }] }],
    });
    expect(writes.get("PUT " + base + "/variants/" + b.public_id)).toMatchObject({
      lander_headline: "B introduction", funnel_design_id: "default-funnel",
    });
    expect(report.pages.map(({ url, equal }) => ({ url, equal }))).toEqual(
      urls.map((url, i) => ({ url, equal: firstPages[i]!.equals(secondPages[i]!) })));
    report.pages.forEach((p, i) => {
      expect(p.error).toBeUndefined();
      const a = firstPages[i]!, b = secondPages[i]!;
      const marked = new Uint8Array(Math.max(a.length, b.length));
      for (const [from, until] of p.byte_ranges ?? []) marked.fill(1, from, until);
      expect(marked.every((mark, offset) => mark === Number(a[offset] !== b[offset]))).toBe(true);
    });
    expect(report.equal).toBe(report.rows.length === 0 && report.pages.every(p => p.equal));
    const changedTables = [...new Set(report.rows.map(c => c.table))].join(", ");
    console.info(`Fixture: ${writes.size} saves, ${requests.length} requests, ${report.rows.length} differing cells (${changedTables}), ` +
      `${report.pages.filter(p => p.equal).length}/${report.pages.length} page captures equal.`);
  });

  it("matches this handler's observed no-edit mapping version and answer-map IDs", async () => {
    const { io, section } = await fixture(db);
    const before = rawDump(db);
    const report = await openAndSave(io, { only: "sections" });
    const after = rawDump(db);
    expect(report.routes.every(r => r.status === 200 && !r.error)).toBe(true);
    const bindings = (r: Report["rows"][number]) =>
      (r.table === "leadgen_sections" && r.key.id === section.id && r.column === "section_mapping_version") ||
      (r.table === "leadgen_section_answer_maps" && r.key.section_id === section.id && r.column === "id");
    expect(ordered(report.rows.filter(bindings))).toEqual(ordered(expectedChanges(db, before, after).filter(bindings)));
    console.info("No-edit section PATCH: " + report.rows.filter(bindings).length + " mapping-version or answer-map ID differences.");
    expect(ordered(report.rows)).toEqual(ordered(expectedChanges(db, before, after)));
    expect(report.equal).toBe(report.rows.length === 0);
  });

  it("lists exactly a real headline change and a deleted and reinserted answer binding, including its new ID", async () => {
    const { io, section, offer, mapping, urls, page } = await fixture(db);
    const target = base + "/sections/" + section.public_id;
    const before = rawDump(db);
    const report = await openAndSave({ ...io, page, async admin(method, path, body) {
      if (method !== "PATCH" || path !== target) return io.admin(method, path, body);
      const clear = await call(db, "PATCH", target, { answer_maps: [], selected_offers: [offer.id] });
      expect(clear.status).toBe(200);
      return call(db, "PATCH", target, { ...(body as Row), headline_text: "Coverage after editing", answer_maps: [mapping] });
    } }, { only: "sections", pages: urls });
    expect(report.routes.filter(r => r.status !== 200 || r.error)).toEqual([]);
    expect(ordered(report.rows)).toEqual(ordered(expectedChanges(db, before, rawDump(db))));
    expect(report.rows).toContainEqual({ table: "leadgen_sections", key: { id: section.id }, column: "headline_text",
      before: "Which coverage?", after: "Coverage after editing" });
    const id = report.rows.find(c => c.table === "leadgen_section_answer_maps" && c.column === "id")!;
    expect(id.key).toEqual({ section_id: section.id, question_id: "choice", offer_id: offer.id, offer_payload_field_path: "data.coverage" });
    expect(Number(id.after)).toBeGreaterThan(Number(id.before));
    expect(report.pages.some(p => !p.equal && p.first_diff_offset !== undefined)).toBe(true);
    expect(report.equal).toBe(false);
  });

  it("keeps a failed real GET and PATCH in the report and continues with the other sections", async () => {
    const { io, section, intro, popup } = await fixture(db);
    const before = rawDump(db);
    const report = await openAndSave({ ...io, admin(method, path, body) {
      if (method === "GET" && path === base + "/sections/" + section.public_id) return call(db, method, base + "/sections/0");
      if (method === "PATCH" && path.endsWith(intro.public_id)) return call(db, method, path, { section_name: "" });
      return io.admin(method, path, body);
    } }, { only: "sections" });
    expect(report.routes).toContainEqual(expect.objectContaining({ route: "GET " + base + "/sections/" + section.public_id, status: 404 }));
    expect(report.routes).toContainEqual(expect.objectContaining({ id: intro.public_id, status: 400 }));
    expect(report.routes).toContainEqual({ route: "PATCH " + base + "/sections/" + popup.public_id, id: popup.public_id, status: 200 });
    expect(report.routes.some(r => r.id === section.public_id && r.route.startsWith("PATCH"))).toBe(false);
    expect(ordered(report.rows)).toEqual(ordered(expectedChanges(db, before, rawDump(db))));
    expect(report.equal).toBe(false);
  });

  it("compares a single deliberate PATCH to its raw SQLite effects, including the CLI dump's keys", async () => {
    const { json, status } = await call(db, "POST", base + "/sections", { activity: "quote_funnel", vertical: "finance",
      section_name: "Single edit", headline_text: "Original", content_json: { components: [
        { type: "TwoButtonYesNo", question_id: "edit", internal_field: "edit", answer_type: "boolean" },
      ] } });
    expect(status, JSON.stringify(json)).toBe(201);
    const sql = sqliteDumps(batch => batch.split(";\n").map(query => db.prepare(query).all() as Row[]));
    const before = rawDump(db);
    const initial = await sql.dump();
    expect(Object.keys(initial)).toEqual(Object.keys(before));
    expect(sql.primaryKeys.leadgen_dyn_quote_settings).toEqual(["quote_id", "area"]);
    const report = await openAndSave({ dump: sql.dump, admin(method, path, body) {
      return call(db, method, path, method === "PATCH" ? { ...(body as Row), headline_text: "Deliberate change" } : body);
    } }, { only: "sections", primaryKeys: sql.primaryKeys });
    expect(report.routes.filter(r => r.route.startsWith("PATCH"))).toEqual([
      { route: "PATCH " + base + "/sections/" + json.public_id, id: json.public_id, status: 200 },
    ]);
    expect(ordered(report.rows)).toEqual(ordered(expectedChanges(db, before, rawDump(db))));
    expect(report.rows).toContainEqual({ table: "leadgen_sections", key: { id: json.id }, column: "headline_text",
      before: "Original", after: "Deliberate change" });
    expect(report.equal).toBe(false);
  });

  it("discovers the enabled site and reports a failed page read even when the admin requests succeed", async () => {
    const { io, page, publicUrl } = await fixture(db);
    let reads = 0;
    const before = rawDump(db);
    const report = await openAndSave({ ...io, async page(url) {
      if (++reads === 1) return page(url);
      const missing = await call(db, "POST", base + "/variants/0/preview", {});
      throw new Error("Preview HTTP " + missing.status);
    } }, { only: "sections" });
    expect(reads).toBe(2);
    expect(report.pages).toEqual([{ url: publicUrl, equal: false, error: "After: Preview HTTP 404" }]);
    expect(report.routes.every(r => r.status === 200)).toBe(true);
    expect(ordered(report.rows)).toEqual(ordered(expectedChanges(db, before, rawDump(db))));
    expect(report.equal).toBe(false);
  });

  it.each(["older", "newer"] as const)("restricts a quotes run to stored settings and preserves inheritance (%s funnel)", async kind => {
    const created = await call(db, "POST", base + "/quotes", { activity: "quote_funnel", verticals: ["finance"], quote_name: "Inherited" });
    expect(created.status).toBe(201);
    const { funnels, id: quoteId, public_id: quote } = created.json as unknown as Id & { funnels: Id[] };
    if (kind === "older") await markOlderEngine(db, funnels[0]!.public_id); // nothing stored; a new funnel stores its engine
    const before = rawDump(db);
    const report = await openAndSave({ dump: () => rawDump(db), admin: (method, path, body) => call(db, method, path, body) }, { only: "quotes" });
    expect(report.routes.every(r => r.status === 200 && !r.error)).toBe(true);
    expect(report.routes.filter(r => !r.route.startsWith("GET"))).toEqual([
      { route: "PATCH " + base + "/funnels/" + funnels[0]!.public_id, id: funnels[0]!.public_id, status: 200 },
      // INT-F10: every quote area without a stored row is also opened and saved unchanged; none may create a row.
      ...["/dyn/l1/variables?quote_id=" + quoteId, "/dyn/l7/settings?quote=" + quote, "/dyn/l12/flow?quote_id=" + quoteId,
        "/dyn/l6/progress?quote=" + quote, "/dyn/l11/quotes/" + quote + "/connectors"]
        .map(path => ({ route: "PUT " + base + path, id: quote, status: 200 })),
    ]);
    const after = rawDump(db);
    expect(after.leadgen_dyn_quote_settings).toEqual([]);
    expect(after.leadgen_funnels![0]).toMatchObject({ theme_json: kind === "older" ? null : '{"engine":"dyn"}', frame_config_json: null });
    expect(ordered(report.rows)).toEqual(ordered(expectedChanges(db, before, after)));
  });
});
