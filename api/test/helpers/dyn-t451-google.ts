import { createHash } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import { createRequire } from "node:module";
import { Hono } from "hono";
import { vi } from "vitest";
import type { AccessAuthVariables } from "../../src/auth/access-auth";
import type { Env } from "../../src/env";
import { canonicalJson } from "../../src/admin/conversions/actor-envelope";
import { conversionsNativeRoutes } from "../../src/admin/conversions/native-routes";
import { resolvePermanentConversionsActor } from "../../src/admin/conversions/permanent-authority";
import { putMetaProviderConfig } from "../../src/admin/conversions/provider-meta-config";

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
const MIGRATIONS = new URL("../../migrations/", import.meta.url);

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
const CHECK = "/api/admin/conversions/double-count-check";
const ALL_IDS = [META_A, META_B, FOREIGN_META, NON_META, BROKEN_META, UNKNOWN];
function check(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return { destination_connection_ids: ALL_IDS, offer_scope: { type: "all", value: "all" }, ...overrides };
}

export async function googleWarnings() {
  const db = await openDb();
  try {
    // The chosen Conversions flow's destination and single-offer scope, as on the Meta check.
    const action = "purchase_action";
    insertRawConnection(db, UNKNOWN, "google_data_manager", canonicalJson({
      schema_version: "destination_provider_connection_snapshot.v1", adapter_type: "google_data_manager",
      connection: { core_connection: {}, destination_reference: action,
        operating_account: { account_id: "1234567890", account_type: "GOOGLE_ADS" },
        login_account: null, linked_account: null, product_destination_id: "987654321" },
      production_execution_released: false,
    }), "live");
    const replies = [];
    for (const [offer, label] of [["lgo_a", action], ["lgo_b", action], ["lgo_a", "other_action"]]) {
      const r = await call(env(db), "POST", CHECK, check({
        destination_connection_ids: [UNKNOWN], offer_scope: { type: "offer", value: "lgo_a" },
        product_scope: "leadgen", google_ads: [{ offer_id: offer, label, tag_id: "AW-1234567890" }],
      }));
      replies.push({ status: r.status, body: r.json });
    }
    return replies;
  } finally { db.close(); }
}
