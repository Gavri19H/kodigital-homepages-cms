import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { describe, expect, it, onTestFinished } from "vitest";
import { normaliseShell } from "../scripts/dyn-guard/normalise";
import { assetRefs, byteDiff, checkPage, publishedPages } from "../scripts/dyn-guard/run";
import { kvPutCommands, snapshotToSql } from "../scripts/dyn-guard/seed-sql";
import { parseClientUa } from "../src/analytics/listicle-quality";
import { pickVariantByBucket } from "../src/public/leadgen/ab-hash";
import * as resolver from "../src/public/leadgen/resolver";

type Table = { name: string; sql: string; rows: Record<string, unknown>[] };
type Schema = Pick<Table, "name" | "sql">;

// The catalog covers the whole database. Only manifest.tables have row files.
function snapshot(tables: Table[], excluded: Schema[] = []): string {
  const dir = mkdtempSync(join(tmpdir(), "dyn-f-guard-"));
  onTestFinished(() => rmSync(dir, { recursive: true, force: true }));
  function put(name: string, data: unknown): void {
    writeFileSync(join(dir, name), JSON.stringify(data));
  }
  const catalog = [...tables.map(({ name, sql }) => ({ name, sql })), ...excluded];
  put("_tables.json", [{ success: true, results: catalog }]);
  put("manifest.json", {
    tables: Object.fromEntries(tables.map(({ name, rows }) => [name, rows.length])),
    excluded: excluded.map(({ name }) => name),
    kv_keys: 1,
    published_pages: [],
  });
  for (const { name, rows } of tables) put(name + ".json", rows);
  mkdirSync(join(dir, "kv"));
  put("kv/lg-funnel-themes.json", { example: { name: "Synthetic theme" } });
  return dir;
}

function database(tables: Schema[]): DatabaseSync {
  const db = new DatabaseSync(":memory:");
  onTestFinished(() => db.close());
  for (const { sql } of tables) db.exec(sql);
  return db;
}

describe("snapshotToSql on SQLite", () => {
  it("round-trips nulls, numbers, quoted multiline text, NULs and binary values", () => {
    const caption = "O'Brien said \"yes\";\n第二行\\end";
    const nulText = "before\u0000after";
    const table = {
      name: "answers",
      sql: 'CREATE TABLE answers (id INTEGER PRIMARY KEY, amount, optional TEXT DEFAULT \'fallback\', "say""what" TEXT, note TEXT, bytes BLOB)',
      rows: [
        { id: 0, amount: -1.25, optional: null, 'say"what': caption, note: nulText, bytes: [0, 39, 10, 255] },
        { bytes: { type: "Buffer", data: [] }, note: "", 'say"what': "", optional: "", amount: 0, id: 1 },
      ],
    };
    const sql = snapshotToSql(snapshot([table]));
    expect(sql).toMatch(/^PRAGMA\s+defer_foreign_keys\s*=\s*true\s*;\s*PRAGMA\s+foreign_keys\s*=\s*OFF\s*;/i);
    expect(sql).toMatch(/X'00270AFF'/i);
    const db = database([table]);
    db.exec(sql);
    expect(db.prepare(`
      SELECT id, amount, typeof(amount) AS number_type, optional, "say""what" AS caption,
             typeof(note) AS note_type, hex(note) AS note_hex, typeof(bytes) AS storage, hex(bytes) AS bytes
      FROM answers ORDER BY id
    `).all()).toEqual([
      { id: 0, amount: -1.25, number_type: "real", optional: null, caption,
        note_type: "text", note_hex: Buffer.from(nulText).toString("hex").toUpperCase(), storage: "blob", bytes: "00270AFF" },
      { id: 1, amount: 0, number_type: "integer", optional: "", caption: "",
        note_type: "text", note_hex: "", storage: "blob", bytes: "" },
    ]);
  });

  it("orders acyclic parents before children regardless of catalog or file order", () => {
    const tables = [
      { name: "a_child", sql: "CREATE TABLE a_child (id INTEGER PRIMARY KEY, parent_id INTEGER REFERENCES z_parent(id))",
        rows: [{ id: 1, parent_id: 2 }] },
      { name: "z_parent", sql: "CREATE TABLE z_parent (id INTEGER PRIMARY KEY)", rows: [{ id: 2 }] },
    ];
    const sql = snapshotToSql(snapshot(tables));
    expect(snapshotToSql(snapshot([...tables].reverse()))).toBe(sql);
    const db = database(tables);
    db.exec(`
      CREATE TABLE insertion_order (name TEXT);
      CREATE TRIGGER watch_parent AFTER INSERT ON z_parent BEGIN INSERT INTO insertion_order VALUES ('parent'); END;
      CREATE TRIGGER watch_child AFTER INSERT ON a_child BEGIN INSERT INTO insertion_order VALUES ('child'); END;
    `);
    db.exec(sql);
    expect(db.prepare("SELECT name FROM insertion_order ORDER BY rowid").all()).toEqual([{ name: "parent" }, { name: "child" }]);
  });

  it("commits a two-table FK cycle with enforcement enabled and every reference intact", () => {
    const tables = [
      { name: "quotes", sql: "CREATE TABLE quotes (id INTEGER PRIMARY KEY, default_funnel INTEGER NOT NULL REFERENCES funnels(id))",
        rows: [{ id: 1, default_funnel: 2 }] },
      { name: "funnels", sql: "CREATE TABLE funnels (id INTEGER PRIMARY KEY, quote_id INTEGER NOT NULL REFERENCES quotes(id))",
        rows: [{ id: 2, quote_id: 1 }] },
      { name: "a_slot", sql: "CREATE TABLE a_slot (id INTEGER PRIMARY KEY, funnel_id INTEGER REFERENCES funnels(id))",
        rows: [{ id: 3, funnel_id: 2 }] },
    ];
    const sql = snapshotToSql(snapshot(tables));
    expect(snapshotToSql(snapshot([...tables].reverse()))).toBe(sql);
    const db = database(tables);
    // SQLite ignores foreign_keys=OFF inside this transaction, as D1 does.
    db.exec("PRAGMA foreign_keys=ON; BEGIN;");
    db.exec(sql);
    db.exec("COMMIT;");
    expect(db.prepare("PRAGMA foreign_keys").get()).toEqual({ foreign_keys: 1 });
    expect(db.prepare("PRAGMA foreign_key_check").all()).toEqual([]);
    expect(db.prepare(`
      SELECT q.id AS quote, f.id AS funnel, s.id AS slot FROM quotes q
      JOIN funnels f ON f.id = q.default_funnel AND f.quote_id = q.id
      JOIN a_slot s ON s.funnel_id = f.id
    `).all()).toEqual([{ quote: 1, funnel: 2, slot: 3 }]);
  });

  it("replaces migration defaults with the captured rows and preserves excluded tables", () => {
    const tables = [
      { name: "catalog", sql: "CREATE TABLE catalog (id INTEGER PRIMARY KEY, label TEXT)",
        rows: [{ id: 1, label: "snapshot" }] },
      { name: "empty_lookup", sql: "CREATE TABLE empty_lookup (id INTEGER PRIMARY KEY)", rows: [] },
    ];
    const excluded = [{ name: "unexported", sql: "CREATE TABLE unexported (id INTEGER PRIMARY KEY)" }];
    const db = database([...tables, ...excluded]);
    db.exec(`
      INSERT INTO catalog VALUES (1, 'default'), (2, 'migration only');
      INSERT INTO empty_lookup VALUES (7);
      INSERT INTO unexported VALUES (8);
    `);
    db.exec(snapshotToSql(snapshot(tables, excluded)));
    expect(db.prepare("SELECT * FROM catalog").all()).toEqual(tables[0]!.rows);
    expect(db.prepare("SELECT * FROM empty_lookup").all()).toEqual([]);
    expect(db.prepare("SELECT * FROM unexported").all()).toEqual([{ id: 8 }]);
  });
});

it("maps the captured theme value to its CACHE key and source file", () => {
  const dir = snapshot([]);
  expect(kvPutCommands(dir)).toEqual([{ key: "lg-funnel-themes", path: join(dir, "kv", "lg-funnel-themes.json") }]);
});

function shell(visitor: number): string {
  const nonce = visitor === 1 ? "YWJjZA==" : "eHl6MQ==";
  const requestId = visitor === 1 ? "cfb96a5d-3750-4000-8000-000000000001" : "cfb96a5d-3750-4000-8000-000000000002";
  return [
    '<!doctype html><html data-request-id="' + requestId + '"><head>',
    '<meta http-equiv="Content-Security-Policy" content="script-src \'nonce-' + nonce + '\'">',
    '</head><body><h1>Offer A</h1>',
    '<script type="application/json" id="lg-config">{"content_version":5,"funnel_variant_id":"lgn_fixture"}</script>',
    '<script nonce="' + nonce + '">window.__LG_ASSIGNMENT__=' + JSON.stringify({
      funnel_variant_id: "lgn_fixture", variant_label: "A", traffic_allocation_bp: 7000,
      assignment_bucket: visitor, assignment_id: "session-" + visitor, assignment_reason: "ab_hash",
    }) + ';</script></body></html>',
  ].join("");
}

describe("normaliseShell", () => {
  it("equates renders that differ only in CSP/script nonce, request id and per-visitor assignment", () => {
    expect(shell(1)).not.toBe(shell(2));
    expect(normaliseShell(shell(1))).toBe(normaliseShell(shell(2)));
  });

  it("detects one changed byte of page copy, stable assignment data or inline config", () => {
    const first = normaliseShell(shell(1));
    for (const [before, after] of [
      ["Offer A", "Offer B"], ['"variant_label":"A"', '"variant_label":"B"'],
      ['"traffic_allocation_bp":7000', '"traffic_allocation_bp":7001'], ["ab_hash", "ab_hasH"],
      ['"content_version":5', '"content_version":6'],
    ] as const) {
      expect(normaliseShell(shell(2).replace(before, after)), before).not.toBe(first);
    }
  });

  it("preserves lookalikes in authored text, inline code and stable config JSON byte for byte", () => {
    const html = [
      '<p>nonce="example" ko_sid=example request_id=example</p>',
      '<script>const info={"assignment_bucket":42,"funnel_attempt_id":"example","request_id":"example"};</script>',
      '<script type="application/json" id="lg-config"> { "updated_at":123, "created_at":122, "description":"nonce-example" } </script>',
      '<script>window.__LG_ASSIGNMENT__={"funnel_variant_id":"lgn_fixture","assignment_bucket":null,"assignment_reason":"single_control"};</script>',
    ].join("");
    expect(normaliseShell(html)).toBe(html);
  });
});

describe("guard comparisons", () => {
  it("finds same-origin script and JSON paths in page order-independent references", () => {
    const html = [
      '<script defer src="runtime/v3.js?b=1&amp;c=2#boot"></script>',
      '<link href="/lg/runtime/v3.js?b=1&amp;c=2" as="script" rel="preload">',
      '<link rel="preload" as="fetch" type="application/json" href="config/lgn_fixture">',
      '<script src="https://other.example/lg/runtime/external.js"></script>',
      '<script src="/outside/scripts/extra.js"></script>',
      '<link rel="preload" as="font" href="/lg/runtime/lgfonts/page.woff2">',
      '<script>fetch("/lg/attempt?vid=fixture")</script>',
      '<script type="module">import "./runtime/entry.js"; export { part } from "./runtime/shared.js";</script>',
      '<script type="module">import("./runtime/lazy.js"); // import "/lg/comment.js"</script>',
      '<script id="lg-dyn" type="application/json">{"later":["/lg/runtime/later.js"]}</script>',
    ].join("");
    expect(assetRefs(html, new URL("https://tenant.example/lg/quote"))).toEqual([
      "/lg/config/lgn_fixture", "/lg/runtime/entry.js", "/lg/runtime/later.js", "/lg/runtime/lazy.js",
      "/lg/runtime/shared.js", "/lg/runtime/v3.js?b=1&c=2",
    ]);
  });

  it("reports UTF-8 byte offsets and bounded diff context, including unequal lengths", () => {
    const prefix = "é".repeat(100);
    const suffix = "z".repeat(150);
    const old = Buffer.from(prefix + "A" + suffix);
    const result = byteDiff(old, Buffer.from(prefix + "B" + suffix));
    expect(result.first_diff_offset).toBe(Buffer.byteLength(prefix));
    expect(result.diff_context?.old).toContain("A");
    expect(result.diff_context?.new).toContain("B");
    expect(result.diff_context!.old.length).toBeLessThanOrEqual(120);
    expect(result.diff_context!.new.length).toBeLessThanOrEqual(120);
    expect(byteDiff(old, old)).toMatchObject({ first_diff_offset: null, diff_context: null });
    expect(byteDiff(old, old.subarray(0, -1)).first_diff_offset).toBe(old.length - 1);
  });
});

const tenantHost = "tenant.example";
const quotePath = "/lg/sample";
const enginePath = "/lg/runtime/23.js";
const quoteId = "lgq_fixture";
const variantIds = ["lgn_default", "lgn_campaign", "lgn_unrouted"];

function pageFixture(catchAll = false) {
  const dir = snapshot([]);
  const files = {
    manifest: { published_pages: [{
      site_host: [tenantHost], site_id: "site_fixture", slug: "sample", quote_id: 1,
      quote_public_id: quoteId, funnel_ids: [11, 12, 13], variant_ids: [21, 22, 23],
    }] },
    leadgen_quotes: [{ id: 1, public_id: quoteId, default_funnel_id: 11, status: "active" }],
    leadgen_funnels: [11, 12, 13].map(id => ({ id, quote_id: 1, display_order: id, status: "active" })),
    leadgen_funnel_variants: variantIds.map((public_id, i) => ({
      id: 21 + i, public_id, funnel_id: 11 + i, variant_label: "control", status: "active", traffic_allocation_bp: 10000,
    })),
    leadgen_funnel_ab_tests: [],
    leadgen_quote_routing_rules: [{
      id: 31, public_id: "rule_fixture", quote_id: 1, status: "active", target_funnel_id: 12, priority: 1,
      conditions_json: JSON.stringify({ groups: [{ field: "utm_campaign", op: "eq", value: "partner" }] }),
      match_mode: "all", conditions_hash: "hash_fixture",
    }],
  };
  if (catchAll) files.leadgen_quote_routing_rules.unshift({
    ...files.leadgen_quote_routing_rules[0]!, id: 32, priority: 0, conditions_json: '{"groups":[]}', target_funnel_id: 13,
  });
  for (const [name, value] of Object.entries(files)) writeFileSync(join(dir, name + ".json"), JSON.stringify(value));
  const evidence = join(dir, "page-evidence");
  mkdirSync(evidence);
  const pages = publishedPages(dir, { ...resolver, parseClientUa, pickVariantByBucket });
  expect(pages).toHaveLength(1);
  return { page: pages[0]!, evidence };
}

function siteReader(broken: boolean) {
  const calls: { side: string; host: string; path: string; cookie?: string; post?: Record<string, unknown> }[] = [];
  const read: Parameters<typeof checkPage>[2] = async (side, host, visitor, post) => {
    calls.push({ side, host, path: visitor.path, cookie: visitor.cookie, post });
    const url = new URL(visitor.path, "https://" + tenantHost);
    const config = (id: string) => ({ quote_id: quoteId, funnel_variant_id: id, content_version: 1, sections: [] });
    const response = (type: string, body: string, cookie = "") => ({ type, bytes: Buffer.from(body), cookie });
    if (url.pathname === quotePath) {
      const id = !broken && url.searchParams.get("utm_campaign") === "partner" ? "lgn_campaign" : "lgn_default";
      const html = '<!doctype html><main id="lg-funnel-root"></main><script type="application/json" id="lg-config">'
        + JSON.stringify(config(id)) + '</script><script src="' + enginePath + '"></script>';
      return response("text/html", html, visitor.cookie ?? "ko_sid=00000000-0000-4000-8000-" + String(calls.length).padStart(12, "0"));
    }
    if (url.pathname === enginePath) return response("application/javascript", broken && side === "new" ? "void 1;" : "void 0;");
    const configId = /^\/lg\/config\/([^/]+)$/.exec(url.pathname)?.[1];
    if (configId && variantIds.includes(configId)) {
      if (broken && configId === "lgn_unrouted") throw new Error("HTTP 404 on synthetic config");
      return response("application/json", JSON.stringify(config(configId)));
    }
    const previewId = /^\/api\/admin\/leadgen\/variants\/([^/]+)\/preview$/.exec(url.pathname)?.[1];
    if (previewId && variantIds.includes(previewId) && post) {
      const html = "<section>" + previewId + "</section>";
      const preview = post.mode === "section" ? { css: "body{}", html } : { css: "body{}", desktop: html, mobile: html };
      return response("application/json", JSON.stringify({ preview, config: config(previewId) }));
    }
    throw new Error("Unexpected fixture route " + visitor.path);
  };
  return { read, calls };
}

it("proves default, campaign-routed and preview-only variants through their actual paths", async () => {
  const { page, evidence } = pageFixture();
  const { read, calls } = siteReader(false);
  const report = await checkPage(page, evidence, read);
  expect(report.errors).toEqual([]);
  expect(report.comparisons.length).toBeGreaterThan(0);
  expect(report.comparisons.every(c => c.equal)).toBe(true);
  expect(report.variants.map(v => v.variant_id).sort()).toEqual([...variantIds].sort());
  for (const proof of report.variants) {
    expect(proof.public_shell_required).toBe(proof.variant_id !== "lgn_unrouted");
    expect(proof.paths.join(" ")).toMatch(/config/i);
    expect(proof.paths.join(" ")).toMatch(/preview/i);
    const shellPaths = proof.paths.filter(path => path.startsWith("GET " + quotePath));
    if (proof.variant_id === "lgn_default") expect(shellPaths).toContain("GET " + quotePath);
    if (proof.variant_id === "lgn_campaign") expect(shellPaths).toContain("GET " + quotePath + "?utm_campaign=partner");
    if (proof.variant_id === "lgn_unrouted") expect(shellPaths).toEqual([]);
  }
  for (const side of ["old", "new"]) {
    const seen = calls.filter(call => call.side === side);
    expect(seen.filter(call => call.path === quotePath && !call.cookie)).toHaveLength(3);
    expect(seen.some(call => call.path === quotePath + "?utm_campaign=partner")).toBe(true);
    expect(seen.some(call => call.path === enginePath)).toBe(true);
    for (const id of variantIds) {
      expect(seen.some(call => call.path === "/lg/config/" + id && call.host === tenantHost)).toBe(true);
      const previews = seen.filter(call => call.path === "/api/admin/leadgen/variants/" + id + "/preview");
      expect(previews.some(call => call.post?.mode === "section" && call.post.site_id === "site_fixture")).toBe(true);
      expect(previews.some(call => call.post && Object.keys(call.post).length === 0)).toBe(true);
      expect(previews.every(call => call.host === "127.0.0.1")).toBe(true);
    }
    expect(seen.filter(call => call.path.startsWith("/lg/")).every(call => call.host === tenantHost)).toBe(true);
  }
});

it("fails changed engine bytes, matching HTTP errors and an unwitnessed public variant", async () => {
  const { page, evidence } = pageFixture();
  const { read } = siteReader(true);
  const report = await checkPage(page, evidence, read);
  const engine = report.comparisons.find(c => c.path.includes(enginePath));
  expect(engine).toMatchObject({ equal: false, first_diff_offset: 5 });
  expect(readFileSync(resolve(evidence, engine!.files.old!), "utf8")).toBe("void 0;");
  expect(readFileSync(resolve(evidence, engine!.files.new!), "utf8")).toBe("void 1;");
  const missing = report.comparisons.find(c => c.path.includes("/lg/config/lgn_unrouted"));
  expect(missing).toMatchObject({ equal: false, old_sha: null, new_sha: null });
  expect(missing?.errors).toHaveLength(2);
  expect(report.errors.join(" ")).toContain("lgn_campaign");
});

it("excludes the default and lower-priority rule targets shadowed by an unconditional entry rule", () => {
  expect([...pageFixture(true).page.publicRequired]).toEqual(["lgn_unrouted"]);
});

it("detects a returning visitor's changed assignment even when all anonymous responses match", async () => {
  const { page, evidence } = pageFixture();
  const { read } = siteReader(false);
  const result = await checkPage(page, evidence, async (side, host, visitor, post) => {
    const reply = await read(side, host, visitor, post);
    if (side === "new" && visitor.path === quotePath && visitor.cookie) {
      return { ...reply, bytes: Buffer.from(reply.bytes.toString().replace("lgn_default", "lgn_campaign")) };
    }
    return reply;
  });
  expect(result.comparisons.some(row => row.path === "GET " + quotePath && !row.equal)).toBe(true);
});

it("compares imported script chunks and terminates on a cyclic module reference", async () => {
  const { page, evidence } = pageFixture();
  const { read } = siteReader(false);
  const chunk = "/lg/runtime/chunk.js";
  const result = await checkPage(page, evidence, async (side, host, visitor, post) => {
    if (visitor.path === enginePath || visitor.path === chunk) {
      const source = visitor.path === enginePath ? 'import "./chunk.js";' : 'export * from "./23.js";\n' + (side === "old" ? "1" : "2");
      return { type: "text/javascript", bytes: Buffer.from(source), cookie: visitor.cookie ?? "" };
    }
    return read(side, host, visitor, post);
  });
  const chunks = result.comparisons.filter(row => row.path === "GET " + chunk);
  expect(chunks.length).toBeGreaterThan(0);
  // contract §1 measure 5, L10-22
  const body = chunks.filter(row => row.part === "asset.js");
  expect(body.length).toBeGreaterThan(0);
  expect(body.every(row => !row.equal && row.first_diff_offset !== null)).toBe(true);
  for (const part of ["headers", "status"]) {
    const metadata = chunks.filter(row => row.part === part);
    expect(metadata).toHaveLength(body.length);
    expect(metadata.every(row => row.equal)).toBe(true);
  }
  expect(result.comparisons.filter(row => row.path === "GET " + enginePath)).toHaveLength(chunks.length);
});
