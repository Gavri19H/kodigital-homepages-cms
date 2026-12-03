import { createHmac } from "node:crypto";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { Hono } from "hono";
import { describe, expect, it } from "vitest";
import type { AccessAuthVariables } from "../src/auth/access-auth";
import type { Env } from "../src/env";
import { canonicalJson } from "../src/admin/conversions/actor-envelope";
import {
  PROVIDER_EXECUTE_PATH,
  PROVIDER_EXECUTE_REQUEST_PURPOSE,
  handleProviderConfigurationRequest,
} from "../src/admin/conversions/provider-configuration-authority";
import { validateProviderConnectionSnapshotJson } from "../src/admin/conversions/provider-credential-aliases";
import { conversionsUi } from "../src/admin/conversions/router";
import { ACTOR_CONTEXT_HEADER, ACTOR_REQUEST_ID_HEADER } from "../src/admin/conversions/actor-envelope";
import { HAS_CONVERSIONS_CORE, coreUrl, importCore } from "./helpers/conversions-core-root";

// Part B (L8): the generic Off / Testing / Live approval for every ad platform
// other than Meta, written by the CMS and read by the engine through the same
// signed provider authority.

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
const OPERATOR = "0198f0aa-0000-7000-8000-000000000001";
const WORKSPACE = "0198f0aa-0000-7000-8000-000000000002";
const CONNECTION = "0198f0aa-0000-7000-8000-000000000003";
const REPORTER = "0198f0aa-0000-7000-8000-000000000004";
const MIGRATION = (name: string) => readFileSync(new URL(`../migrations/${name}.sql`, import.meta.url), "utf8");
const path = (adapter: string, connection = CONNECTION) =>
  `/api/admin/conversions/provider-connections/${connection}/platform/${adapter}`;

function key(byte: number): string {
  return Buffer.alloc(32, byte).toString("base64url");
}

function openDb(): Sqlite {
  const db = new DatabaseSync!(":memory:");
  db.exec(MIGRATION("0042_conversions_authority"));
  const principal = db.prepare(`INSERT INTO conversion_admin_principals(
    principal_id,canonical_email,access_subject,display_name,status,is_accountable_owner,created_at,updated_at
  ) VALUES(?,?,?,'Person','active',?,0,0)`);
  principal.run(OPERATOR, "operator@example.com", "cf-operator", 1);
  principal.run(REPORTER, "reporter@example.com", "cf-reporter", 0);
  db.prepare(`INSERT INTO conversion_workspaces(
    workspace_id,workspace_name,status,reporting_currency,time_zone,accountable_owner_principal_id,created_at,updated_at
  ) VALUES(?,'Workspace','active','USD','UTC',?,0,0)`).run(WORKSPACE, OPERATOR);
  const membership = db.prepare(`INSERT INTO conversion_workspace_memberships(
    principal_id,workspace_id,role,status,capabilities_json,account_scope_json,created_at,updated_at
  ) VALUES(?,?,?,'active',?,'[{"account_id":"account-1","currency":"USD"}]',0,0)`);
  membership.run(OPERATOR, WORKSPACE, "accountable_owner", '["conversions.view","connections.manage"]');
  membership.run(REPORTER, WORKSPACE, "reporter", '["conversions.view"]');
  db.exec(MIGRATION("0043_conversion_provider_connections"));
  db.exec(MIGRATION("0044_conversion_provider_execution_releases"));
  db.exec(MIGRATION("0065_conversion_provider_live"));
  db.exec(MIGRATION("0077_conversion_provider_all_platforms"));
  return db;
}

interface FakeStatement { sql: string; bindings: unknown[] }

function d1(db: Sqlite): D1Database {
  const statement = (sql: string): FakeStatement & Record<string, unknown> => {
    const self: FakeStatement & Record<string, unknown> = {
      sql,
      bindings: [],
      bind(...values: unknown[]) { self.bindings = values; return self; },
      async first<T>() { return (db.prepare(sql).get(...self.bindings) ?? null) as T | null; },
      async all<T>() { return { results: db.prepare(sql).all(...self.bindings) as T[], success: true, meta: {} }; },
      async run() { const result = db.prepare(sql).run(...self.bindings); return { success: true, meta: { changes: Number(result.changes) } }; },
    };
    return self;
  };
  return {
    prepare: statement,
    async batch(statements: FakeStatement[]) {
      db.exec("BEGIN");
      try {
        const results = statements.map(({ sql, bindings }) => {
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

// Core's real CMS signing fixture when the engine checkout is present, so the
// signed actor can be checked by Core's own verifier; a local key otherwise.
const ACTOR_KEY = HAS_CONVERSIONS_CORE
  ? (JSON.parse(readFileSync(coreUrl("packages/testing/fixtures/cms-core-binding.v1.json"), "utf8")) as { signing_key_b64url: string }).signing_key_b64url
  : key(7);

interface CoreStandIn {
  /** What Core says about this connection's stored Google sign-in. */
  signIn: "present" | "missing" | "not_found" | "down" | "oversized";
  requests: Request[];
}

// Stand-in for Core's GET /api/admin/conversions/v1/connections/:id. Like the
// real route it refuses anything but a GET to that path carrying a signed
// actor whose request id matches the request id header.
function coreStandIn(state: CoreStandIn): Fetcher {
  return { fetch: async (input: RequestInfo, init?: RequestInit) => {
    const request = input instanceof Request ? input : new Request(input, init);
    state.requests.push(request.clone());
    const url = new URL(request.url);
    const matched = url.pathname.match(/^\/api\/admin\/conversions\/v1\/connections\/([0-9a-f-]{36})$/);
    if (request.method !== "GET" || matched === null) return Response.json({ error: "Bad Request" }, { status: 400 });
    let envelope: { payload?: Record<string, unknown> };
    try {
      envelope = JSON.parse(request.headers.get(ACTOR_CONTEXT_HEADER) ?? "");
    } catch {
      return Response.json({ error: "Forbidden" }, { status: 403 });
    }
    if (envelope.payload?.request_id !== request.headers.get(ACTOR_REQUEST_ID_HEADER)
        || envelope.payload?.workspace_id !== WORKSPACE) return Response.json({ error: "Forbidden" }, { status: 403 });
    if (state.signIn === "down") throw new TypeError("binding unavailable");
    if (state.signIn === "not_found") return Response.json({ error: "Not Found" }, { status: 404 });
    return Response.json({ result: {
      connection_id: matched[1], adapter_type: "google_data_manager", status: "active",
      credential_present: state.signIn !== "missing", credential_version: state.signIn !== "missing" ? 1 : null,
      // Over the 256 KiB cap in bytes, though under it in characters (2 bytes each).
      ...(state.signIn === "oversized" ? { note: "é".repeat(200_000) } : {}),
    } });
  } } as unknown as Fetcher;
}

function env(db: Sqlite, core: CoreStandIn = { signIn: "present", requests: [] }): Env {
  return {
    DB: d1(db), APP_ENV: "test", CONVERSIONS_UI_ENABLED: "true",
    CONVERSIONS_ACTOR_AUDIENCE: "kodigital-conversions-core",
    CONVERSIONS_ACTOR_ENVIRONMENT: "test",
    CONVERSIONS_ACTOR_SIGNING_KEY_B64URL: ACTOR_KEY,
    CONVERSIONS_PROXY_ENABLED: "true",
    CONVERSIONS_CORE: coreStandIn(core),
    CMS_PROVIDER_EXECUTE_REQUEST_HMAC_KEY_B64URL: key(4),
    CMS_PROVIDER_EXECUTE_RESPONSE_HMAC_KEY_B64URL: key(5),
  } as Env;
}

function app(email = "operator@example.com", sub = "cf-operator") {
  const router = new Hono<{ Bindings: Env; Variables: AccessAuthVariables }>();
  router.use("*", async (c, next) => {
    c.set("access", { mode: "identity", email, sub, claims: { iat: 1_700_000_000 } });
    await next();
  });
  router.route("/", conversionsUi);
  return router;
}

const GOOGLE_SETTINGS = Object.freeze({
  destination_reference: "purchase_action",
  operating_account: { account_id: "1234567890", account_type: "GOOGLE_ADS" },
  login_account: null,
  linked_account: null,
  product_destination_id: "987654321",
});

function body(adapter: string, status: string, overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    schema_version: "cms_provider_platform_config.v1",
    adapter_type: adapter,
    status,
    settings: adapter === "google_data_manager" ? GOOGLE_SETTINGS : {},
    expected_head_row_version: null,
    ...overrides,
  };
}

async function put(environment: Env, adapter: string, value: unknown, router = app()): Promise<Response> {
  return router.request(path(adapter), {
    method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(value),
  }, environment);
}

function count(db: Sqlite, table: string, where = "1=1"): number {
  return Number((db.prepare(`SELECT COUNT(*) AS n FROM ${table} WHERE ${where}`).get() as { n: number }).n);
}

async function execute(environment: Env, db: Sqlite, adapter: string, version: number): Promise<Response> {
  const row = db.prepare(
    "SELECT snapshot_sha256 FROM conversion_provider_connection_versions WHERE config_version=?",
  ).get(version) as { snapshot_sha256: Uint8Array };
  const now = Math.floor(Date.now() / 1_000);
  const payload = {
    schema_version: "destination_provider_connection_execute_request.v1",
    workspace_id: WORKSPACE, destination_connection_id: CONNECTION, adapter_type: adapter, account_public_id: CONNECTION,
    delivery_id: "a12d9e7c-4b31-5a00-8000-000000000006", delivery_generation: 1, attempt_number: 1, native_id: null,
    first_attempt_at: "2026-07-20T00:00:00.000Z", started_at: "2026-07-20T00:00:01.000Z",
    lease_token: key(9), lease_generation: 1, dispatch_pointer_sha256: "a".repeat(64),
    expected_config_version: version, expected_snapshot_sha256: Buffer.from(row.snapshot_sha256).toString("hex"),
    issued_at: now, expires_at: now + 30, nonce: "abcdefghijklmnop",
  };
  const signature = createHmac("sha256", Buffer.from(key(4), "base64url"))
    .update(`${PROVIDER_EXECUTE_REQUEST_PURPOSE}\n${canonicalJson(payload)}`).digest("base64url");
  return handleProviderConfigurationRequest(new Request(`https://private.invalid${PROVIDER_EXECUTE_PATH}`, {
    method: "POST", headers: { "Content-Type": "application/json" }, body: canonicalJson({ payload, signature }),
  }), environment, now);
}

describeSqlite("Sending approval for every other ad platform (CMS writer)", () => {
  it("walks Google from not configured to Testing, Live and Off with one audit row per change", async () => {
    const db = openDb();
    const environment = env(db);
    const before = Math.floor(Date.now() / 1_000);
    const empty = await app().request(path("google_data_manager"), {}, environment);
    expect(empty.status).toBe(200);
    expect(await empty.json()).toEqual({
      schema_version: "cms_provider_platform_config_view.v1", connection_id: CONNECTION,
      adapter_type: "google_data_manager", configured: false, status: "disabled",
      allowed_statuses: ["disabled", "test_only", "live"], settings: null,
      head_row_version: null, config_version: null, release: null,
    });

    const testing = await (await put(environment, "google_data_manager", body("google_data_manager", "test_only"))).json<Record<string, unknown>>();
    expect(testing).toMatchObject({
      configured: true, status: "test_only", settings: GOOGLE_SETTINGS, head_row_version: 1, config_version: 1,
      release: { release_mode: "provider_test", ended: false },
    });
    const testingEnds = (testing.release as { expires_at: number }).expires_at - before;
    expect(testingEnds).toBeGreaterThanOrEqual(86_400);
    expect(testingEnds).toBeLessThanOrEqual(86_402);
    expect(db.prepare("SELECT adapter_type,purpose,status,secret_present FROM conversion_provider_credential_aliases").get())
      .toEqual({ adapter_type: "google_data_manager", purpose: "google_oauth_access_token", status: "test_only", secret_present: 1 });

    const live = await (await put(environment, "google_data_manager",
      body("google_data_manager", "live", { expected_head_row_version: 1 }))).json<Record<string, unknown>>();
    expect(live).toMatchObject({ status: "live", head_row_version: 2, release: { release_mode: "provider_live" } });
    const liveEnds = (live.release as { expires_at: number }).expires_at - before;
    expect(liveEnds).toBeGreaterThanOrEqual(31_536_000);
    expect(liveEnds).toBeLessThanOrEqual(31_536_002);
    const version = db.prepare("SELECT snapshot_json FROM conversion_provider_connection_versions WHERE config_version=2")
      .get() as { snapshot_json: string };
    expect(validateProviderConnectionSnapshotJson(version.snapshot_json, {
      adapterType: "google_data_manager", status: "live", accountPublicId: CONNECTION,
    })?.credentialAlias?.purpose).toBe("google_oauth_access_token");

    const off = await (await put(environment, "google_data_manager",
      body("google_data_manager", "disabled", { expected_head_row_version: 2 }))).json<Record<string, unknown>>();
    expect(off).toMatchObject({ status: "disabled", release: null, head_row_version: 3 });
    expect(count(db, "conversion_provider_execution_releases", "status='active'")).toBe(0);
    const audit = db.prepare(`SELECT action,from_status,to_status,config_version FROM conversion_provider_change_audit
      ORDER BY config_version`).all();
    expect(audit).toEqual([
      { action: "provider_configure", from_status: null, to_status: "test_only", config_version: 1 },
      { action: "provider_configure", from_status: "test_only", to_status: "live", config_version: 2 },
      { action: "provider_configure", from_status: "live", to_status: "disabled", config_version: 3 },
    ]);
    expect(db.prepare("PRAGMA foreign_key_check").all()).toEqual([]);
    db.close();
  });

  it.each(["google_data_manager", "taboola", "outbrain", "newsbreak"])(
    "a Live %s approval is handed to the engine as a released snapshot",
    async (adapter) => {
      const db = openDb();
      const environment = env(db);
      const saved = await put(environment, adapter, body(adapter, "live"));
      expect(saved.status).toBe(200);
      const response = await execute(environment, db, adapter, 1);
      expect(response.status).toBe(200);
      const wire = await response.json() as { payload: Record<string, unknown> };
      expect(wire.payload).toMatchObject({
        schema_version: "destination_provider_connection_execute_capability.v2",
        status: "live", production_execution_released: true,
      });
      expect(JSON.parse(String(wire.payload.snapshot_json))).toMatchObject({
        schema_version: "destination_provider_connection_snapshot.v2", adapter_type: adapter,
        connection: { core_connection: { status: "live", credential_present: adapter === "google_data_manager" } },
      });
      db.close();
    },
  );

  it("a Google Testing approval is released as test_only; an Off one is not released at all", async () => {
    const db = openDb();
    const environment = env(db);
    await put(environment, "google_data_manager", body("google_data_manager", "test_only"));
    const testing = await (await execute(environment, db, "google_data_manager", 1)).json() as { payload: Record<string, unknown> };
    expect(testing.payload).toMatchObject({ status: "test_only", production_execution_released: true });
    await put(environment, "google_data_manager", body("google_data_manager", "disabled", { expected_head_row_version: 1 }));
    const off = await (await execute(environment, db, "google_data_manager", 2)).json() as { payload: Record<string, unknown> };
    expect(off.payload).toMatchObject({ schema_version: "destination_provider_connection_execute_denial.v1", code: "disabled" });
    db.close();
  });

  it("refuses an expired approval: sending stops when the release window ends", async () => {
    const db = openDb();
    const environment = env(db);
    await put(environment, "taboola", body("taboola", "live"));
    db.exec("DROP TRIGGER trg_conversion_provider_release_identity_immutable");
    db.prepare("UPDATE conversion_provider_execution_releases SET activated_at=activated_at-40000000,expires_at=activated_at-40000000+3600").run();
    const response = await (await execute(environment, db, "taboola", 1)).json() as { payload: Record<string, unknown> };
    expect(response.payload).toMatchObject({
      schema_version: "destination_provider_connection_execute_capability.v1", production_execution_released: false,
    });
    db.close();
  });

  it("offers Testing only where the platform has a test mode", async () => {
    const db = openDb();
    const environment = env(db);
    for (const adapter of ["taboola", "outbrain", "newsbreak", "generic_https"]) {
      const response = await put(environment, adapter, body(adapter, "test_only"));
      expect(response.status).toBe(400);
      expect(await response.json()).toMatchObject({ error: { code: "status_not_offered" } });
    }
    expect(count(db, "conversion_provider_connection_versions")).toBe(0);
    const generic = await put(environment, "generic_https", body("generic_https", "live"));
    expect(generic.status).toBe(200);
    expect(await generic.json()).toMatchObject({ adapter_type: "generic_https", status: "live", allowed_statuses: ["disabled", "live"] });
    db.close();
  });

  it("refuses bad settings, a mismatched platform, another platform's connection and readers without connections.manage", async () => {
    const db = openDb();
    const environment = env(db);
    expect((await put(environment, "google_data_manager", body("google_data_manager", "live", { settings: {} }))).status).toBe(400);
    expect((await put(environment, "google_data_manager", body("google_data_manager", "live", {
      settings: { ...GOOGLE_SETTINGS, operating_account: { account_id: "bad id", account_type: "GOOGLE_ADS" } },
    }))).status).toBe(400);
    expect((await put(environment, "taboola", body("taboola", "live", { settings: { extra: 1 } }))).status).toBe(400);
    expect((await put(environment, "taboola", body("outbrain", "live"))).status).toBe(400);
    expect((await app().request(path("meta"), {}, environment)).status).toBe(404);
    expect(count(db, "conversion_provider_connection_versions")).toBe(0);
    await put(environment, "taboola", body("taboola", "live"));
    const other = await app().request(path("outbrain"), {}, environment);
    expect(other.status).toBe(404);
    const reader = await app("reporter@example.com", "cf-reporter").request(path("taboola"), {}, environment);
    expect(reader.status).toBe(403);
    const stale = await put(environment, "taboola", body("taboola", "disabled", { expected_head_row_version: 7 }));
    expect(stale.status).toBe(409);
    db.close();
  });

  it("the Activity health hook lists approvals that end within 30 days or have ended", async () => {
    const db = openDb();
    const environment = env(db);
    await put(environment, "taboola", body("taboola", "live"));
    const healthy = await (await app().request("/api/admin/conversions/provider-approval-health", {}, environment)).json();
    expect(healthy).toEqual({ schema_version: "cms_provider_approval_health.v1", items: [] });
    db.exec("DROP TRIGGER trg_conversion_provider_release_identity_immutable");
    const soon = Math.floor(Date.now() / 1_000) + 10 * 86_400;
    db.prepare("UPDATE conversion_provider_execution_releases SET expires_at=?").run(soon);
    const warned = await (await app().request("/api/admin/conversions/provider-approval-health", {}, environment)).json();
    expect(warned).toEqual({ schema_version: "cms_provider_approval_health.v1", items: [
      { connection_id: CONNECTION, adapter_type: "taboola", status: "live", expires_at: soon, state: "ending_soon" },
    ] });
    db.prepare("UPDATE conversion_provider_execution_releases SET activated_at=activated_at-100,expires_at=activated_at-50").run();
    const ended = await (await app().request("/api/admin/conversions/provider-approval-health", {}, environment)).json() as { items: Array<{ state: string }> };
    expect(ended.items.map((item) => item.state)).toEqual(["ended"]);
    db.close();
  });

  it("records a Google key reference only when Core holds a stored sign-in for the connection", async () => {
    for (const signIn of ["missing", "not_found", "down", "oversized"] as const) {
      const db = openDb();
      const core: CoreStandIn = { signIn, requests: [] };
      const response = await put(env(db, core), "google_data_manager", body("google_data_manager", "test_only"));
      expect(response.status, signIn).toBe(signIn === "missing" ? 409 : 503);
      const json = await response.json();
      if (signIn === "missing") {
        expect(json).toEqual({ error: {
          code: "sign_in_required", message: "Sign in with Google in Authentication first, then save again.",
        } });
      } else if (signIn === "not_found") {
        // Core does not know the connection: signing in again would not help (N5).
        expect(json).toEqual({ error: {
          code: "connection_unavailable",
          message: "This connection is not available in the sending service right now. Check it on the Connections screen, then try again.",
        } });
      } else {
        expect(json, signIn).toMatchObject({ error: { code: "unavailable" } });
      }
      expect(count(db, "conversion_provider_credential_aliases"), signIn).toBe(0);
      expect(count(db, "conversion_provider_connection_versions"), signIn).toBe(0);
      expect(core.requests, signIn).toHaveLength(1);
      db.close();
    }
    // No Core binding at all: fail closed.
    const db = openDb();
    const unbound = { ...env(db), CONVERSIONS_CORE: undefined } as Env;
    expect((await put(unbound, "google_data_manager", body("google_data_manager", "test_only"))).status).toBe(503);
    expect(count(db, "conversion_provider_credential_aliases")).toBe(0);
    // Off needs no sign-in and never asks Core; Taboola has no key and never asks Core.
    const core: CoreStandIn = { signIn: "missing", requests: [] };
    expect((await put(env(db, core), "google_data_manager", body("google_data_manager", "disabled"))).status).toBe(200);
    expect(count(db, "conversion_provider_credential_aliases")).toBe(0);
    db.close();
    const other = openDb();
    expect((await put(env(other, core), "taboola", body("taboola", "live"))).status).toBe(200);
    expect(core.requests).toHaveLength(0);
    other.close();
  });

  it("asks Core with the saving person's signed actor (checked by Core's own verifier when present)", async () => {
    const db = openDb();
    const core: CoreStandIn = { signIn: "present", requests: [] };
    expect((await put(env(db, core), "google_data_manager", body("google_data_manager", "test_only"))).status).toBe(200);
    expect(core.requests).toHaveLength(1);
    const request = core.requests[0]!;
    expect(new URL(request.url).pathname).toBe(`/api/admin/conversions/v1/connections/${CONNECTION}`);
    expect(request.method).toBe("GET");
    const envelope = JSON.parse(request.headers.get(ACTOR_CONTEXT_HEADER)!);
    expect(envelope.payload).toMatchObject({ workspace_id: WORKSPACE, issuer: "kodigital_cms_authority", bootstrap: false });
    if (HAS_CONVERSIONS_CORE) {
      const runtime = await importCore("packages/security/actor-envelope.mjs");
      const authority = await importCore("packages/security/protected-port-authority.mjs");
      await expect(runtime.verifyActorEnvelope(envelope, authority.createIsolatedActorVerifierCapability(
        Object.freeze(Object.assign(Object.create(null), {
          fixtureLabel: "kodigital-isolated-test",
          fixtureDigest: "32a8e45b65de7251aafd2995c229321faf889edd9525b3d9fcb36f026d1d5538",
          expectedIssuer: "kodigital_cms_authority",
          expectedAudience: "kodigital-conversions-core",
          expectedEnvironment: "test",
          requiredSchemaVersion: "actor_context.v2",
          operationId: "connections.read",
          operationScope: null,
          nowSeconds: envelope.payload.issued_at,
          clockSkewSeconds: 0,
          replayOutcome: "accept",
        })),
      ))).resolves.toMatchObject({ request_id: envelope.payload.request_id });
    }
    db.close();
  });

  it("refuses a settings save from another site and a non-JSON save, writing nothing", async () => {
    const db = openDb();
    const environment = env(db);
    for (const headers of [{ Origin: "https://evil.example" }, { "Sec-Fetch-Site": "cross-site" }] as Array<Record<string, string>>) {
      const response = await app().request(`http://localhost${path("taboola")}`, {
        method: "PUT", headers: { "Content-Type": "application/json", ...headers }, body: JSON.stringify(body("taboola", "live")),
      }, environment);
      expect(response.status).toBe(403);
    }
    const form = await app().request(`http://localhost${path("taboola")}`, {
      method: "PUT", headers: { "Content-Type": "text/plain" }, body: JSON.stringify(body("taboola", "live")),
    }, environment);
    expect(form.status).toBe(415);
    const meta = await app().request(`http://localhost/api/admin/conversions/provider-connections/${CONNECTION}/meta`, {
      method: "PUT", headers: { "Content-Type": "application/json", Origin: "https://evil.example" }, body: "{}",
    }, environment);
    expect(meta.status).toBe(403);
    expect(count(db, "conversion_provider_connection_versions")).toBe(0);
    const same = await app().request(`http://localhost${path("taboola")}`, {
      method: "PUT", headers: { "Content-Type": "application/json", Origin: "http://localhost", "Sec-Fetch-Site": "same-origin" },
      body: JSON.stringify(body("taboola", "live")),
    }, environment);
    expect(same.status).toBe(200);
    db.close();
  });

  it("the Activity health hook is only for people with connections.manage", async () => {
    const db = openDb();
    const environment = env(db);
    await put(environment, "taboola", body("taboola", "live"));
    const reader = await app("reporter@example.com", "cf-reporter").request("/api/admin/conversions/provider-approval-health", {}, environment);
    expect(reader.status).toBe(403);
    expect(await reader.json()).toEqual({ error: { code: "forbidden", message: "This action is unavailable with your access." } });
    expect(reader.headers.get("cache-control")).toBe("no-store");
    expect((await app().request("/api/admin/conversions/provider-approval-health", {}, environment)).status).toBe(200);
    db.close();
  });
});
