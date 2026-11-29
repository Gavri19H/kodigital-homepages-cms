import { createHash } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import { createRequire } from "node:module";
import { Hono } from "hono";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AccessAuthVariables } from "../src/auth/access-auth";
import type { Env } from "../src/env";
import { canonicalJson } from "../src/admin/conversions/actor-envelope";
import { conversionsNativeRoutes } from "../src/admin/conversions/native-routes";
import { resolvePermanentConversionsActor } from "../src/admin/conversions/permanent-authority";
import { putMetaProviderConfig } from "../src/admin/conversions/provider-meta-config";

// Real node:sqlite built from every migration, wrapped as D1, so the routes
// run their real SQL against the real schema (including 0080).

type Statement = { run(...values: unknown[]): { changes: number | bigint }; get(...values: unknown[]): unknown; all(...values: unknown[]): unknown[] };
type Sqlite = { exec(sql: string): void; prepare(sql: string): Statement; close(): void };
type DatabaseCtor = new (path: string) => Sqlite;

function databaseCtor(): DatabaseCtor | undefined {
  try {
    return (createRequire(import.meta.url)("node:sqlite") as { DatabaseSync: DatabaseCtor }).DatabaseSync;
  } catch {
    return undefined;
  }
}

const DatabaseSync = databaseCtor();
const describeSqlite = DatabaseSync === undefined ? describe.skip : describe;
const MIGRATIONS = new URL("../migrations/", import.meta.url);

const OWNER = "0198f0aa-0000-7000-8000-000000000001";
const WORKSPACE = "0198f0aa-0000-7000-8000-000000000002";
const REPORTER = "0198f0aa-0000-7000-8000-000000000003";
const VIEWLESS = "0198f0aa-0000-7000-8000-000000000004";
const OTHER_WORKSPACE = "0198f0aa-0000-7000-8000-000000000005";
const OUTSIDER = "0198f0aa-0000-7000-8000-000000000006";
const META_A = "0198f0aa-0000-7000-8000-0000000000a1";
const META_B = "0198f0aa-0000-7000-8000-0000000000b1";
const FOREIGN_META = "0198f0aa-0000-7000-8000-0000000000c1";
const NON_META = "0198f0aa-0000-7000-8000-0000000000d1";
const BROKEN_META = "0198f0aa-0000-7000-8000-0000000000e1";
const UNKNOWN = "0198f0aa-0000-7000-8000-0000000000f1";
const DATASET_A = "111111111";
const DATASET_B = "222222222";

const PEOPLE = {
  owner: { email: "owner@example.com", sub: "cf-owner" },
  reporter: { email: "reporter@example.com", sub: "cf-reporter" },
  viewless: { email: "viewless@example.com", sub: "cf-viewless" },
  outsider: { email: "outsider@example.com", sub: "cf-outsider" },
} as const;
type Person = keyof typeof PEOPLE;

function d1(db: Sqlite, fail?: (sql: string) => boolean): D1Database {
  const statement = (sql: string) => {
    let bindings: unknown[] = [];
    const guard = () => {
      if (fail?.(sql)) throw new Error("D1_ERROR: simulated outage");
    };
    const self = {
      sql,
      get bindings() { return bindings; },
      bind(...values: unknown[]) { bindings = values; return self; },
      async first<T>() { guard(); return (db.prepare(sql).get(...bindings) ?? null) as T | null; },
      async all<T>() { guard(); return { results: db.prepare(sql).all(...bindings) as T[], success: true, meta: {} }; },
      async run() { guard(); const result = db.prepare(sql).run(...bindings); return { success: true, meta: { changes: Number(result.changes) } }; },
    };
    return self;
  };
  return {
    prepare: statement,
    async batch(statements: Array<{ sql: string; bindings: unknown[] }>) {
      db.exec("BEGIN");
      try {
        const results = statements.map(({ sql, bindings }) => {
          // Like D1: a statement with RETURNING gives back its rows.
          if (/\bRETURNING\b/i.test(sql)) {
            return { success: true, meta: { changes: 1 }, results: db.prepare(sql).all(...bindings) };
          }
          const result = db.prepare(sql).run(...bindings);
          return { success: true, meta: { changes: Number(result.changes) }, results: [] };
        });
        db.exec("COMMIT");
        return results;
      } catch (error) {
        db.exec("ROLLBACK");
        throw error;
      }
    },
  } as unknown as D1Database;
}

function env(db: Sqlite, overrides: Partial<Env> = {}, fail?: (sql: string) => boolean): Env {
  return { DB: d1(db, fail), APP_ENV: "test", CONVERSIONS_UI_ENABLED: "true", ...overrides } as Env;
}

function app(person: Person = "owner") {
  const router = new Hono<{ Bindings: Env; Variables: AccessAuthVariables }>();
  router.use("*", async (c, next) => {
    c.set("access", { mode: "identity", ...PEOPLE[person], claims: { iat: 1_700_000_000 } });
    await next();
  });
  router.route("/", conversionsNativeRoutes);
  return router;
}

async function call(
  environment: Env,
  method: string,
  path: string,
  body?: unknown,
  person: Person = "owner",
  contentType = "application/json",
): Promise<{ status: number; json: Record<string, unknown>; headers: Headers }> {
  const response = await app(person).request(path, {
    method,
    headers: body === undefined ? {} : { "Content-Type": contentType },
    body: body === undefined ? undefined : typeof body === "string" ? body : JSON.stringify(body),
  }, environment);
  return { status: response.status, json: await response.json<Record<string, unknown>>(), headers: response.headers };
}

function sha(value: string): Buffer {
  return createHash("sha256").update(value).digest();
}

function insertRawConnection(db: Sqlite, connectionId: string, adapter: string, snapshotJson: string, status: string): void {
  db.prepare(`INSERT INTO conversion_provider_connection_versions(
    workspace_id,destination_connection_id,config_version,adapter_type,account_public_id,snapshot_json,
    snapshot_sha256,credential_alias_id,credential_purpose,created_at,created_by_principal_id
  ) VALUES(?,?,1,?,'account-1',?,?,NULL,NULL,1,?)`).run(WORKSPACE, connectionId, adapter, snapshotJson, sha(snapshotJson), OWNER);
  db.prepare(`INSERT INTO conversion_provider_connection_heads(
    destination_connection_id,workspace_id,current_config_version,current_snapshot_sha256,status,updated_at,row_version
  ) VALUES(?,?,1,?,?,1,1)`).run(connectionId, WORKSPACE, sha(snapshotJson), status);
}

function insertOffer(
  db: Sqlite,
  publicId: string,
  values: { name?: string; type?: string; status?: string; on?: number; dataset?: string | null; event?: string | null },
): void {
  db.prepare(`INSERT INTO leadgen_offers(
    public_id,offer_name,activity,vertical,conversion_tracking_method,offer_type,status,
    clickout_meta_conversion,clickout_meta_dataset_id,clickout_meta_event_name
  ) VALUES(?,?,'insurance','auto','s2s_postback',?,?,?,?,?)`).run(
    publicId, values.name ?? `Example Partner ${publicId}`, values.type ?? "cpc", values.status ?? "active",
    values.on ?? 1, values.dataset === undefined ? DATASET_A : values.dataset, values.event ?? null,
  );
}

function metaBody(status: string, datasetId: string): Record<string, unknown> {
  return {
    schema_version: "cms_meta_provider_config.v1",
    status,
    dataset_id: datasetId,
    action_source: "other",
    test_event_code: status === "test_only" ? "TEST42" : null,
    expected_head_row_version: null,
  };
}

async function openDb(): Promise<Sqlite> {
  const db = new DatabaseSync!(":memory:");
  for (const file of readdirSync(MIGRATIONS).filter((name) => /^\d{4}_.*\.sql$/.test(name)).sort()) {
    db.exec(readFileSync(new URL(file, MIGRATIONS), "utf8"));
  }
  const principal = db.prepare(`INSERT INTO conversion_admin_principals(
    principal_id,canonical_email,access_subject,display_name,status,is_accountable_owner,created_at,updated_at
  ) VALUES(?,?,?,'Person','active',?,0,0)`);
  principal.run(OWNER, PEOPLE.owner.email, PEOPLE.owner.sub, 1);
  principal.run(REPORTER, PEOPLE.reporter.email, PEOPLE.reporter.sub, 0);
  principal.run(VIEWLESS, PEOPLE.viewless.email, PEOPLE.viewless.sub, 0);
  principal.run(OUTSIDER, PEOPLE.outsider.email, PEOPLE.outsider.sub, 0);
  const workspace = db.prepare(`INSERT INTO conversion_workspaces(
    workspace_id,workspace_name,status,reporting_currency,time_zone,accountable_owner_principal_id,created_at,updated_at
  ) VALUES(?,'Workspace','active','USD','UTC',?,0,0)`);
  workspace.run(WORKSPACE, OWNER);
  workspace.run(OTHER_WORKSPACE, OWNER);
  const membership = db.prepare(`INSERT INTO conversion_workspace_memberships(
    principal_id,workspace_id,role,status,capabilities_json,account_scope_json,created_at,updated_at
  ) VALUES(?,?,?,'active',?,'[{"account_id":"account-1","currency":"USD"}]',0,0)`);
  membership.run(OWNER, WORKSPACE, "accountable_owner", '["conversions.view","connections.manage","activity.replay"]');
  membership.run(REPORTER, WORKSPACE, "reporter", '["conversions.view"]');
  membership.run(VIEWLESS, WORKSPACE, "reporter", '["reporting.view"]');

  // Meta destinations written by the real CMS writer, so the snapshots are
  // exactly what production stores.
  const environment = env(db);
  const owner = await resolvePermanentConversionsActor(environment, {
    mode: "identity", ...PEOPLE.owner, claims: { iat: 1_700_000_000 },
  });
  await putMetaProviderConfig(environment, owner, META_A, metaBody("test_only", DATASET_A));
  await putMetaProviderConfig(environment, owner, META_B, metaBody("disabled", DATASET_B));
  await putMetaProviderConfig(environment, { ...owner, workspaceId: OTHER_WORKSPACE }, FOREIGN_META, metaBody("live", DATASET_A));
  // A non-Meta destination and a Meta row whose snapshot does not validate,
  // both naming dataset A: neither may produce a warning.
  insertRawConnection(db, NON_META, "newsbreak", canonicalJson({
    schema_version: "destination_provider_connection_snapshot.v1", adapter_type: "newsbreak",
    connection: { core_connection: {}, dataset_id: DATASET_A }, production_execution_released: false,
  }), "test_only");
  insertRawConnection(db, BROKEN_META, "meta", canonicalJson({ adapter_type: "meta", dataset_id: DATASET_A }), "disabled");

  insertOffer(db, "lgo_a", { type: "cpc" });
  insertOffer(db, "lgo_b", { type: "cpl", status: "paused", event: "Contact" });
  insertOffer(db, "lgo_c", { status: "archived" });
  insertOffer(db, "lgo_d", { on: 0 });
  insertOffer(db, "lgo_e", { dataset: "333333333" });
  insertOffer(db, "lgo_f", { type: "cpl", dataset: DATASET_B });
  return db;
}

function auditRows(db: Sqlite): Array<Record<string, unknown>> {
  return db.prepare(`SELECT workspace_id,principal_id,action,target_id,result,http_status,detail,created_at
FROM conversion_admin_action_audit ORDER BY rowid`).all() as Array<Record<string, unknown>>;
}

const CHECK = "/api/admin/conversions/double-count-check";
const REVIEW = "/api/admin/conversions/health-review";
const POSTBACK = "/api/admin/conversions/test-postback";
const ALL_IDS = [META_A, META_B, FOREIGN_META, NON_META, BROKEN_META, UNKNOWN];
const FORBIDDEN = { error: { code: "forbidden", message: "You do not have permission for this action. Ask the accountable owner." } };

function check(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return { destination_connection_ids: ALL_IDS, offer_scope: { type: "all", value: "all" }, ...overrides };
}

function warning(offerId: string, connectionId: string, datasetId: string, eventName: string) {
  return {
    offer_id: offerId, offer_label: `Example Partner ${offerId}`, dataset_id: datasetId,
    destination_connection_id: connectionId, event_name: eventName,
  };
}

const EXPECTED_ALL = [
  warning("lgo_a", META_A, DATASET_A, "Purchase"),
  warning("lgo_b", META_A, DATASET_A, "Contact"),
  warning("lgo_f", META_B, DATASET_B, "Lead"),
];

describeSqlite("Conversions native routes: shared gates", () => {
  it("answers 404 for every route when the Conversions UI flag is off", async () => {
    const db = await openDb();
    const off = env(db, { CONVERSIONS_UI_ENABLED: "false" });
    for (const [method, path, body] of [
      ["POST", CHECK, check()], ["GET", REVIEW, undefined], ["POST", REVIEW, { reviewed_through: "2026-11-29T00:00:00.000Z" }],
      ["POST", POSTBACK, { url: "https://post.kodigital.app/v1/in/0198f0aa-0000-7000-8000-000000000999" }],
    ] as const) {
      const response = await call(off, method, path, body);
      expect(response.status).toBe(404);
      expect(response.headers.get("cache-control")).toBe("no-store");
    }
    db.close();
  });

  it("refuses a write from another site (Origin or Sec-Fetch-Site) before anything runs, and accepts this site", async () => {
    const db = await openDb();
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    try {
      const writes = [
        [CHECK, check()],
        [REVIEW, { reviewed_through: "2026-11-29T00:00:00.000Z" }],
        [POSTBACK, { url: "https://post.kodigital.app/v1/in/0198f0aa-0000-7000-8000-000000000999" }],
      ] as const;
      for (const [path, body] of writes) {
        for (const headers of [{ Origin: "https://evil.example" }, { "Sec-Fetch-Site": "cross-site" }, { "Sec-Fetch-Site": "same-site" }] as Array<Record<string, string>>) {
          const response = await app().request(`http://localhost${path}`, {
            method: "POST", headers: { "Content-Type": "application/json", ...headers }, body: JSON.stringify(body),
          }, env(db));
          expect(response.status, `${path} ${JSON.stringify(headers)}`).toBe(403);
          expect(await response.json()).toEqual(FORBIDDEN);
        }
        const form = await app().request(`http://localhost${path}`, {
          method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: "a=1",
        }, env(db));
        expect(form.status, path).toBe(415);
      }
      expect(fetchMock).not.toHaveBeenCalled();
      expect(Number((db.prepare("SELECT COUNT(*) AS n FROM conversion_health_reviews").get() as { n: number }).n)).toBe(0);
      const same = await app().request("http://localhost" + CHECK, {
        method: "POST",
        headers: { "Content-Type": "application/json", Origin: "http://localhost", "Sec-Fetch-Site": "same-origin" },
        body: JSON.stringify(check()),
      }, env(db));
      expect(same.status).toBe(200);
    } finally {
      vi.unstubAllGlobals();
      db.close();
    }
  });

  it("refuses an unknown person with 403 and a database outage during sign-in with 503", async () => {
    const db = await openDb();
    const outsider = await call(env(db), "POST", CHECK, check(), "outsider");
    expect(outsider.status).toBe(403);
    expect(outsider.json).toEqual({ error: { code: "forbidden", message: "Conversions access is unavailable." } });
    const down = await call(env(db, {}, () => true), "GET", REVIEW);
    expect(down.status).toBe(503);
    expect(down.json).toEqual({ error: { code: "unavailable", message: "Conversions access is unavailable." } });
    db.close();
  });
});

describeSqlite("POST /api/admin/conversions/double-count-check", () => {
  it("warns for each on-click offer sharing a dataset with a chosen Meta destination", async () => {
    const db = await openDb();
    const response = await call(env(db), "POST", CHECK, check());
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(response.headers.get("x-content-type-options")).toBe("nosniff");
    // lgo_c archived, lgo_d switched off, lgo_e other dataset; the foreign,
    // non-Meta, broken and unknown destinations are silently skipped.
    expect(response.json).toEqual({ warnings: EXPECTED_ALL });
    db.close();
  });

  it("lets any member with conversions.view run it and refuses one without", async () => {
    const db = await openDb();
    expect((await call(env(db), "POST", CHECK, check(), "reporter")).json).toEqual({ warnings: EXPECTED_ALL });
    const viewless = await call(env(db), "POST", CHECK, check(), "viewless");
    expect(viewless.status).toBe(403);
    expect(viewless.json).toEqual(FORBIDDEN);
    db.close();
  });

  it("filters by public id for an offer scope, warns on every offer for offer groups, and is empty for listicles", async () => {
    const db = await openDb();
    const environment = env(db);
    expect((await call(environment, "POST", CHECK, check({ offer_scope: { type: "offer", value: "lgo_b" } }))).json)
      .toEqual({ warnings: [EXPECTED_ALL[1]] });
    expect((await call(environment, "POST", CHECK, check({ offer_scope: { type: "offer", value: "lgo_c" } }))).json)
      .toEqual({ warnings: [] });
    expect((await call(environment, "POST", CHECK, check({ offer_scope: { type: "offer_group", value: "group-1" } }))).json)
      .toEqual({ warnings: EXPECTED_ALL });
    expect((await call(environment, "POST", CHECK, check({ product_scope: "leadgen" }))).json).toEqual({ warnings: EXPECTED_ALL });
    expect((await call(environment, "POST", CHECK, check({ product_scope: "both" }))).json).toEqual({ warnings: EXPECTED_ALL });
    expect((await call(environment, "POST", CHECK, check({ product_scope: "listicles" }))).json).toEqual({ warnings: [] });
    expect((await call(environment, "POST", CHECK, check({ destination_connection_ids: [] }))).json).toEqual({ warnings: [] });
    db.close();
  });

  it("skips foreign-workspace, non-Meta, invalid-snapshot and unknown destinations", async () => {
    const db = await openDb();
    for (const id of [FOREIGN_META, NON_META, BROKEN_META, UNKNOWN]) {
      const response = await call(env(db), "POST", CHECK, check({ destination_connection_ids: [id] }));
      expect(response.status).toBe(200);
      expect(response.json).toEqual({ warnings: [] });
    }
    db.close();
  });

  it("caps the list at 50 warnings, sorted by offer", async () => {
    const db = await openDb();
    for (let index = 0; index < 60; index += 1) insertOffer(db, `lgo_z${String(index).padStart(2, "0")}`, {});
    const response = await call(env(db), "POST", CHECK, check({ destination_connection_ids: [META_A] }));
    const warnings = response.json.warnings as Array<{ offer_id: string }>;
    expect(warnings).toHaveLength(50);
    expect(warnings.map((item) => item.offer_id)).toEqual([...warnings.map((item) => item.offer_id)].sort());
    expect(warnings[0]!.offer_id).toBe("lgo_a");
    db.close();
  });

  it("rejects malformed requests with 400 invalid_request", async () => {
    const db = await openDb();
    const environment = env(db);
    const ids = (count: number) => Array.from({ length: count }, (_, index) => `0198f0aa-0000-7000-8000-${String(index).padStart(12, "0")}`);
    for (const body of [
      check({ destination_connection_ids: ids(7) }),
      check({ destination_connection_ids: [META_A, META_A] }),
      check({ destination_connection_ids: ["not-a-uuid"] }),
      check({ destination_connection_ids: META_A }),
      check({ offer_scope: { type: "site", value: "x" } }),
      check({ offer_scope: { type: "offer", value: "" } }),
      check({ offer_scope: { type: "offer", value: "x".repeat(257) } }),
      check({ offer_scope: { type: "all", value: "all", extra: 1 } }),
      check({ offer_scope: { type: "all" } }),
      check({ product_scope: "articles" }),
      check({ extra: true }),
      { offer_scope: { type: "all", value: "all" } },
      [],
      "{not json",
      check({ padding: "x".repeat(17_000) }),
    ]) {
      const response = await call(environment, "POST", CHECK, body);
      expect(response.status, JSON.stringify(body).slice(0, 80)).toBe(400);
      expect(response.json).toEqual({ error: { code: "invalid_request", message: "Some values are missing or not valid." } });
    }
    expect((await call(environment, "POST", CHECK, check(), "owner", "text/plain")).status).toBe(415);
    db.close();
  });

  it("answers 503 when the database fails while reading offers", async () => {
    const db = await openDb();
    const response = await call(env(db, {}, (sql) => sql.includes("FROM leadgen_offers")), "POST", CHECK, check());
    expect(response.status).toBe(503);
    expect(response.json).toEqual({ error: { code: "unavailable", message: "The service is unavailable. Try again." } });
    db.close();
  });
});

describeSqlite("/api/admin/conversions/health-review", () => {
  const NOW = Date.parse("2026-11-29T10:00:00.000Z");
  beforeEach(() => { vi.spyOn(Date, "now").mockReturnValue(NOW); });
  afterEach(() => { vi.restoreAllMocks(); });

  it("starts empty and tells each person whether they may mark it reviewed", async () => {
    const db = await openDb();
    expect((await call(env(db), "GET", REVIEW)).json).toEqual({ review: null, can_review: true });
    expect((await call(env(db), "GET", REVIEW, undefined, "reporter")).json).toEqual({ review: null, can_review: false });
    expect((await call(env(db), "GET", REVIEW, undefined, "viewless")).status).toBe(403);
    db.close();
  });

  it("stores the later of the saved and the given time, so an older time never moves it back", async () => {
    const db = await openDb();
    const environment = env(db);
    const first = await call(environment, "POST", REVIEW, { reviewed_through: "2026-11-29T09:00:00Z" });
    expect(first.status).toBe(200);
    expect(first.json).toEqual({
      review: { reviewed_through: "2026-11-29T09:00:00.000Z", reviewed_by: OWNER, reviewed_at: "2026-11-29T10:00:00.000Z", row_version: 1 },
      can_review: true,
    });
    const older = await call(environment, "POST", REVIEW, { reviewed_through: "2026-11-28T00:00:00.000Z" });
    expect(older.json).toMatchObject({ review: { reviewed_through: "2026-11-29T09:00:00.000Z", row_version: 2 } });
    const newer = await call(environment, "POST", REVIEW, { reviewed_through: "2026-11-29T11:30:00+02:00" });
    expect(newer.json).toMatchObject({ review: { reviewed_through: "2026-11-29T09:30:00.000Z", row_version: 3 } });
    expect((await call(environment, "GET", REVIEW, undefined, "reporter")).json).toEqual({
      review: { reviewed_through: "2026-11-29T09:30:00.000Z", reviewed_by: OWNER, reviewed_at: "2026-11-29T10:00:00.000Z", row_version: 3 },
      can_review: false,
    });
    db.close();
  });

  it("refuses a time more than 60 seconds in the future and accepts one just inside", async () => {
    const db = await openDb();
    const environment = env(db);
    const future = await call(environment, "POST", REVIEW, { reviewed_through: new Date(NOW + 61_000).toISOString() });
    expect(future.status).toBe(400);
    expect(future.json).toEqual({ error: { code: "invalid_request", message: "Some values are missing or not valid." } });
    expect((await call(environment, "GET", REVIEW)).json).toEqual({ review: null, can_review: true });
    const inside = await call(environment, "POST", REVIEW, { reviewed_through: new Date(NOW + 59_000).toISOString() });
    expect(inside.json).toMatchObject({ review: { reviewed_through: "2026-11-29T10:00:59.000Z" } });
    db.close();
  });

  it("rejects invalid times and bodies", async () => {
    const db = await openDb();
    for (const body of [
      { reviewed_through: "not a date" }, { reviewed_through: 1_764_400_000_000 }, { reviewed_through: "" },
      { reviewed_through: "2026-11-29T09:00:00.000Z", extra: 1 }, {}, { reviewed_through: "-001000-01-01T00:00:00.000Z" },
    ]) {
      expect((await call(env(db), "POST", REVIEW, body)).status, JSON.stringify(body)).toBe(400);
    }
    db.close();
  });

  it("writes one append-only audit row per Mark reviewed (who, workspace, when, what)", async () => {
    const db = await openDb();
    const environment = env(db);
    await call(environment, "POST", REVIEW, { reviewed_through: "2026-11-29T09:00:00Z" });
    await call(environment, "POST", REVIEW, { reviewed_through: "2026-11-28T00:00:00.000Z" });
    expect(auditRows(db)).toEqual([
      { workspace_id: WORKSPACE, principal_id: OWNER, action: "health_review", target_id: null, result: "saved", http_status: null, detail: "2026-11-29T09:00:00.000Z", created_at: NOW / 1_000 },
      // The stored moment (never moved back), not the older one that was asked for (N4).
      { workspace_id: WORKSPACE, principal_id: OWNER, action: "health_review", target_id: null, result: "saved", http_status: null, detail: "2026-11-29T09:00:00.000Z", created_at: NOW / 1_000 },
    ]);
    expect(() => db.exec("UPDATE conversion_admin_action_audit SET result='saved'")).toThrow(/append_only/);
    expect(() => db.exec("DELETE FROM conversion_admin_action_audit")).toThrow(/append_only/);
    db.close();
  });

  it("answers with the stored row from the save itself: no separate read that could fail after saving (N4)", async () => {
    const db = await openDb();
    // Every single read of the review table fails; only the batch works.
    const environment = env(db, {}, (sql) => /^SELECT\b.*conversion_health_reviews/s.test(sql.trim()));
    const response = await call(environment, "POST", REVIEW, { reviewed_through: "2026-11-29T09:00:00.000Z" });
    expect(response.status).toBe(200);
    expect(response.json).toEqual({
      review: { reviewed_through: "2026-11-29T09:00:00.000Z", reviewed_by: OWNER, reviewed_at: "2026-11-29T10:00:00.000Z", row_version: 1 },
      can_review: true,
    });
    expect(auditRows(db)).toHaveLength(1);
    db.close();
  });

  it("saves nothing when the audit row cannot be written (crash after the first write)", async () => {
    const db = await openDb();
    db.exec(`CREATE TRIGGER test_audit_down BEFORE INSERT ON conversion_admin_action_audit
BEGIN SELECT RAISE(ABORT,'simulated audit outage'); END`);
    const response = await call(env(db), "POST", REVIEW, { reviewed_through: "2026-11-29T09:00:00.000Z" });
    expect(response.status).toBe(503);
    expect(Number((db.prepare("SELECT COUNT(*) AS n FROM conversion_health_reviews").get() as { n: number }).n)).toBe(0);
    db.exec("DROP TRIGGER test_audit_down");
    expect((await call(env(db), "POST", REVIEW, { reviewed_through: "2026-11-29T09:00:00.000Z" })).status).toBe(200);
    expect(auditRows(db)).toHaveLength(1);
    db.close();
  });

  it("two people marking reviewed at once both get audited and the later time wins", async () => {
    const db = await openDb();
    db.prepare("UPDATE conversion_workspace_memberships SET role='administrator',capabilities_json=? WHERE principal_id=?")
      .run('["conversions.view","activity.replay"]', REPORTER);
    const environment = env(db);
    const [first, second] = await Promise.all([
      call(environment, "POST", REVIEW, { reviewed_through: "2026-11-29T08:00:00.000Z" }),
      call(environment, "POST", REVIEW, { reviewed_through: "2026-11-29T09:00:00.000Z" }, "reporter"),
    ]);
    expect([first.status, second.status]).toEqual([200, 200]);
    expect((await call(environment, "GET", REVIEW)).json).toMatchObject({ review: { reviewed_through: "2026-11-29T09:00:00.000Z", row_version: 2 } });
    expect(auditRows(db).map((row) => row.principal_id).sort()).toEqual([OWNER, REPORTER].sort());
    db.close();
  });

  it("lets only people with activity.replay mark it reviewed", async () => {
    const db = await openDb();
    const response = await call(env(db), "POST", REVIEW, { reviewed_through: "2026-11-29T09:00:00.000Z" }, "reporter");
    expect(response.status).toBe(403);
    expect(response.json).toEqual(FORBIDDEN);
    expect(Number((db.prepare("SELECT COUNT(*) AS n FROM conversion_health_reviews").get() as { n: number }).n)).toBe(0);
    expect(auditRows(db)).toEqual([]);
    db.close();
  });
});

describeSqlite("POST /api/admin/conversions/test-postback", () => {
  const LINK_ID = "0198f0aa-0000-7000-8000-000000000777";
  const TOKEN = "tok_9f8e7d6c5b4a3f2e1d0c";
  const GOOD = `https://post.kodigital.app/v1/in/${LINK_ID}?kd_token=${TOKEN}&click_id=abc&payout=12.50`;
  let fetchMock: ReturnType<typeof vi.fn>;
  beforeEach(() => {
    fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
  });
  afterEach(() => { vi.unstubAllGlobals(); });

  it("refuses every link that is not this engine's inbound link, without calling it", async () => {
    const db = await openDb();
    for (const url of [
      `http://post.kodigital.app/v1/in/${LINK_ID}`,
      `https://example.com/v1/in/${LINK_ID}`,
      `https://evil.post.kodigital.app/v1/in/${LINK_ID}`,
      `https://post.kodigital.app.example.com/v1/in/${LINK_ID}`,
      `https://post.kodigital.app:8443/v1/in/${LINK_ID}`,
      `https://user:pass@post.kodigital.app/v1/in/${LINK_ID}`,
      `https://user@post.kodigital.app/v1/in/${LINK_ID}`,
      `https://post.kodigital.app/v1/out/${LINK_ID}`,
      `https://post.kodigital.app/v1/in/${LINK_ID}/extra`,
      `https://post.kodigital.app/v1/in/short`,
      `https://post.kodigital.app/v1/in/${LINK_ID}#frag`,
      `https://post.kodigital.app/v1/in/${LINK_ID}?x=${"a".repeat(8_200)}`,
      "post.kodigital.app/v1/in/" + LINK_ID,
      "not a link",
      42,
    ]) {
      const response = await call(env(db), "POST", POSTBACK, { url });
      expect(response.status, String(url).slice(0, 80)).toBe(400);
      expect(response.json).toEqual({
        error: { code: "invalid_url", message: "Use the inbound link from this connection (it starts with https://post.kodigital.app/v1/in/)." },
      });
    }
    expect(fetchMock).not.toHaveBeenCalled();
    db.close();
  });

  it("rejects a bad method or body with invalid_request", async () => {
    const db = await openDb();
    for (const body of [
      { url: GOOD, method: "PUT" },
      { url: GOOD, method: "GET", body: { a: 1 } },
      { url: GOOD, body: { a: 1 } },
      { url: GOOD, method: "POST", body: [1, 2] },
      { url: GOOD, method: "POST", body: { big: "x".repeat(16_400) } },
      { url: GOOD, extra: 1 },
    ]) {
      expect((await call(env(db), "POST", POSTBACK, body)).json).toMatchObject({ error: { code: "invalid_request" } });
    }
    expect(fetchMock).not.toHaveBeenCalled();
    db.close();
  });

  it("requires connections.manage", async () => {
    const db = await openDb();
    const response = await call(env(db), "POST", POSTBACK, { url: GOOD }, "reporter");
    expect(response.status).toBe(403);
    expect(response.json).toEqual(FORBIDDEN);
    expect(fetchMock).not.toHaveBeenCalled();
    db.close();
  });

  it("sends a GET once with manual redirects and hides the token in the summary", async () => {
    const db = await openDb();
    fetchMock.mockResolvedValue(new Response(`accepted for kd_token=${TOKEN} raw ${encodeURIComponent(TOKEN)} click abc`, { status: 202 }));
    const response = await call(env(db), "POST", POSTBACK, { url: GOOD });
    expect(response.status).toBe(200);
    expect(response.json).toEqual({ status: 202, ok: true, summary: "accepted for kd_token=[hidden] raw [hidden] click abc" });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe(GOOD);
    expect(init.method).toBe("GET");
    expect(init.redirect).toBe("manual");
    expect(init.signal).toBeInstanceOf(AbortSignal);
    expect(init.body).toBeUndefined();
    db.close();
  });

  it("sends a POST with a JSON body and reports an upstream refusal", async () => {
    const db = await openDb();
    fetchMock.mockResolvedValue(new Response(JSON.stringify({ error: { code: "unknown_link" } }), { status: 404 }));
    const response = await call(env(db), "POST", POSTBACK, { url: GOOD, method: "POST", body: { payout: 3 } });
    expect(response.json).toEqual({ status: 404, ok: false, summary: '{"error":{"code":"unknown_link"}}' });
    const [, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(init.method).toBe("POST");
    expect(init.body).toBe('{"payout":3}');
    expect(init.headers).toEqual({ "content-type": "application/json" });
    db.close();
  });

  it("cuts the summary to 300 characters after hiding values", async () => {
    const db = await openDb();
    fetchMock.mockResolvedValue(new Response(`${"x".repeat(296)}${TOKEN}${"y".repeat(500)}`, { status: 200 }));
    const response = await call(env(db), "POST", POSTBACK, { url: GOOD });
    const summary = response.json.summary as string;
    expect(summary).toHaveLength(300);
    expect(summary).toBe(`${"x".repeat(296)}[hid`);
    expect(summary).not.toContain(TOKEN.slice(0, 4));
    db.close();
  });

  it("audits each test postback: a 'sending' row before the request, then the outcome", async () => {
    const db = await openDb();
    fetchMock.mockResolvedValueOnce(new Response("ok", { status: 202 }));
    fetchMock.mockResolvedValueOnce(new Response("no", { status: 404 }));
    fetchMock.mockRejectedValueOnce(new TypeError("fetch failed"));
    await call(env(db), "POST", POSTBACK, { url: GOOD });
    await call(env(db), "POST", POSTBACK, { url: GOOD, method: "POST", body: { payout: 3 } });
    expect((await call(env(db), "POST", POSTBACK, { url: GOOD })).status).toBe(502);
    const rows = auditRows(db);
    expect(rows.map((row) => [row.result, row.http_status, row.detail])).toEqual([
      ["sending", null, "GET"], ["accepted", 202, "GET"],
      ["sending", null, "POST"], ["refused", 404, "POST"],
      ["sending", null, "GET"], ["unreachable", null, "GET"],
    ]);
    for (const row of rows) {
      expect(row).toMatchObject({ workspace_id: WORKSPACE, principal_id: OWNER, action: "test_postback", target_id: LINK_ID });
      expect(Math.abs(Number(row.created_at) - Date.now() / 1_000)).toBeLessThan(60);
      expect(JSON.stringify(row)).not.toContain(TOKEN);
    }
    db.close();
  });

  it("sends nothing when the 'sending' audit row cannot be written", async () => {
    const db = await openDb();
    db.exec(`CREATE TRIGGER test_audit_down BEFORE INSERT ON conversion_admin_action_audit
BEGIN SELECT RAISE(ABORT,'simulated audit outage'); END`);
    const response = await call(env(db), "POST", POSTBACK, { url: GOOD });
    expect(response.status).toBe(503);
    expect(fetchMock).not.toHaveBeenCalled();
    db.close();
  });

  it("still answers with the result when only the outcome row fails (the 'sending' row is kept)", async () => {
    const db = await openDb();
    fetchMock.mockImplementation(async () => {
      db.exec(`CREATE TRIGGER test_audit_down BEFORE INSERT ON conversion_admin_action_audit
BEGIN SELECT RAISE(ABORT,'simulated audit outage'); END`);
      return new Response("ok", { status: 200 });
    });
    const response = await call(env(db), "POST", POSTBACK, { url: GOOD });
    expect(response.json).toEqual({ status: 200, ok: true, summary: "ok" });
    expect(auditRows(db).map((row) => row.result)).toEqual(["sending"]);
    db.close();
  });

  it("records accepted or refused with the status when the answer came back but its text cannot be read (N3)", async () => {
    const db = await openDb();
    const unreadable = (status: number) => new Response(new ReadableStream({
      pull(controller) { controller.error(new TypeError("connection reset while reading")); },
    }), { status });
    fetchMock.mockResolvedValueOnce(unreadable(202));
    fetchMock.mockResolvedValueOnce(unreadable(500));
    const accepted = await call(env(db), "POST", POSTBACK, { url: GOOD });
    expect(accepted).toMatchObject({ status: 200, json: { status: 202, ok: true, summary: "" } });
    const refused = await call(env(db), "POST", POSTBACK, { url: GOOD });
    expect(refused).toMatchObject({ status: 200, json: { status: 500, ok: false, summary: "" } });
    expect(auditRows(db).map((row) => [row.result, row.http_status])).toEqual([
      ["sending", null], ["accepted", 202], ["sending", null], ["refused", 500],
    ]);
    db.close();
  });

  it("answers 502 when the link cannot be reached or times out", async () => {
    const db = await openDb();
    fetchMock.mockRejectedValueOnce(new TypeError("fetch failed"));
    fetchMock.mockRejectedValueOnce(new DOMException("The operation timed out.", "TimeoutError"));
    for (let attempt = 0; attempt < 2; attempt += 1) {
      const response = await call(env(db), "POST", POSTBACK, { url: GOOD });
      expect(response.status).toBe(502);
      expect(response.json).toEqual({
        error: { code: "postback_unreachable", message: "The postback link could not be reached. Try again." },
      });
    }
    db.close();
  });
});
