import { readFileSync, readdirSync } from "node:fs";
import { createRequire } from "node:module";
import { Hono } from "hono";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AccessAuthVariables } from "../src/auth/access-auth";
import type { Env } from "../src/env";
import { conversionsUi } from "../src/admin/conversions/router";

// Route inventory for the CMS-only Conversions routes (router.ts, which mounts
// people.ts and native-routes.ts). Rule: every route that can change state
// checks a permission AND writes an append-only audit row; a POST that only
// reads is listed as read-only and must change nothing. A new state-changing
// route without an entry here fails the first test. (The /v1 proxy to the
// engine is not here: the engine checks and audits those operations.)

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
const ADMIN = "0198f0aa-0000-7000-8000-000000000003";
const READER = "0198f0aa-0000-7000-8000-000000000004";
const TARGET = "0198f0aa-0000-7000-8000-000000000005";
const META_CONNECTION = "0198f0aa-0000-7000-8000-0000000000a1";
const PLATFORM_CONNECTION = "0198f0aa-0000-7000-8000-0000000000b1";
const LINK = "0198f0aa-0000-7000-8000-0000000000c1";

const PEOPLE = {
  owner: { email: "owner@kodigital.io", sub: "cf-owner" },
  admin: { email: "admin@kodigital.io", sub: "cf-admin" },
  reader: { email: "reader@kodigital.io", sub: "cf-reader" },
} as const;
type Person = keyof typeof PEOPLE;

function d1(db: Sqlite): D1Database {
  const statement = (sql: string) => {
    let bindings: unknown[] = [];
    const self = {
      sql,
      get bindings() { return bindings; },
      bind(...values: unknown[]) { bindings = values; return self; },
      async first<T>() { return (db.prepare(sql).get(...bindings) ?? null) as T | null; },
      async all<T>() { return { results: db.prepare(sql).all(...bindings) as T[], success: true, meta: {} }; },
      async run() { const result = db.prepare(sql).run(...bindings); return { success: true, meta: { changes: Number(result.changes) } }; },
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

function openDb(): Sqlite {
  const db = new DatabaseSync!(":memory:");
  for (const file of readdirSync(MIGRATIONS).filter((name) => /^\d{4}_.*\.sql$/.test(name)).sort()) {
    db.exec(readFileSync(new URL(file, MIGRATIONS), "utf8"));
  }
  const principal = db.prepare(`INSERT INTO conversion_admin_principals(
    principal_id,canonical_email,access_subject,display_name,status,is_accountable_owner,created_at,updated_at
  ) VALUES(?,?,?,'Person','active',?,0,0)`);
  principal.run(OWNER, PEOPLE.owner.email, PEOPLE.owner.sub, 1);
  principal.run(ADMIN, PEOPLE.admin.email, PEOPLE.admin.sub, 0);
  principal.run(READER, PEOPLE.reader.email, PEOPLE.reader.sub, 0);
  principal.run(TARGET, "target@kodigital.io", "cf-target", 0);
  db.prepare(`INSERT INTO conversion_workspaces(
    workspace_id,workspace_name,status,reporting_currency,time_zone,accountable_owner_principal_id,created_at,updated_at
  ) VALUES(?,'Workspace','active','USD','UTC',?,0,0)`).run(WORKSPACE, OWNER);
  const membership = db.prepare(`INSERT INTO conversion_workspace_memberships(
    principal_id,workspace_id,role,status,capabilities_json,account_scope_json,created_at,updated_at
  ) VALUES(?,?,?,'active',?,'[{"account_id":"account-1","currency":"USD"}]',0,0)`);
  membership.run(OWNER, WORKSPACE, "accountable_owner", '["conversions.view","connections.manage","activity.replay"]');
  membership.run(ADMIN, WORKSPACE, "administrator", '["conversions.view","connections.manage","activity.replay"]');
  membership.run(READER, WORKSPACE, "reporter", '["conversions.view","reporting.view"]');
  membership.run(TARGET, WORKSPACE, "reporter", '["conversions.view"]');
  return db;
}

function env(db: Sqlite): Env {
  return { DB: d1(db), APP_ENV: "test", CONVERSIONS_UI_ENABLED: "true" } as Env;
}

function app(person: Person) {
  const router = new Hono<{ Bindings: Env; Variables: AccessAuthVariables }>();
  router.use("*", async (c, next) => {
    c.set("access", { mode: "identity", ...PEOPLE[person], claims: { iat: 1_700_000_000 } });
    await next();
  });
  router.route("/", conversionsUi);
  return router;
}

function tableCounts(db: Sqlite): Record<string, number> {
  const tables = (db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name").all() as Array<{ name: string }>)
    .map((row) => row.name);
  return Object.fromEntries(tables.map((name) => [name, Number((db.prepare(`SELECT COUNT(*) AS n FROM "${name}"`).get() as { n: number }).n)]));
}

interface InventoryEntry {
  /** Who may call it: a CMS capability, or "owner" (the accountable owner only). */
  readonly permission: "connections.manage" | "activity.replay" | "conversions.view" | "owner";
  /** The append-only audit table it writes, or "read_only" for a POST that changes nothing. */
  readonly audit: "conversion_provider_change_audit" | "conversion_people_change_log" | "conversion_admin_action_audit" | "read_only";
  /** Rows a successful call adds to the audit table. */
  readonly auditRows: number;
  readonly path: string;
  readonly body: unknown;
  /** Allowed person used for the success call. */
  readonly allowed: Person;
}

const INVENTORY: Readonly<Record<string, InventoryEntry>> = {
  "PUT /api/admin/conversions/provider-connections/:connection_id/meta": {
    permission: "connections.manage", audit: "conversion_provider_change_audit", auditRows: 1, allowed: "admin",
    path: `/api/admin/conversions/provider-connections/${META_CONNECTION}/meta`,
    body: {
      schema_version: "cms_meta_provider_config.v1", status: "disabled", dataset_id: "111111111",
      action_source: "other", test_event_code: null, expected_head_row_version: null,
    },
  },
  "PUT /api/admin/conversions/provider-connections/:connection_id/platform/:adapter_type": {
    permission: "connections.manage", audit: "conversion_provider_change_audit", auditRows: 1, allowed: "admin",
    path: `/api/admin/conversions/provider-connections/${PLATFORM_CONNECTION}/platform/taboola`,
    body: { schema_version: "cms_provider_platform_config.v1", adapter_type: "taboola", status: "live", settings: {}, expected_head_row_version: null },
  },
  "POST /api/admin/conversions/people": {
    permission: "owner", audit: "conversion_people_change_log", auditRows: 1, allowed: "owner",
    path: "/api/admin/conversions/people",
    body: { email: "new.person@kodigital.io", display_name: "New Person", role: "reporter" },
  },
  "POST /api/admin/conversions/people/:principal_id/disable": {
    permission: "owner", audit: "conversion_people_change_log", auditRows: 1, allowed: "owner",
    path: `/api/admin/conversions/people/${TARGET}/disable`,
    body: {},
  },
  "POST /api/admin/conversions/double-count-check": {
    permission: "conversions.view", audit: "read_only", auditRows: 0, allowed: "reader",
    path: "/api/admin/conversions/double-count-check",
    body: { destination_connection_ids: [META_CONNECTION], offer_scope: { type: "all", value: "all" } },
  },
  "POST /api/admin/conversions/health-review": {
    permission: "activity.replay", audit: "conversion_admin_action_audit", auditRows: 1, allowed: "admin",
    path: "/api/admin/conversions/health-review",
    body: { reviewed_through: "2026-11-29T09:00:00.000Z" },
  },
  "POST /api/admin/conversions/test-postback": {
    permission: "connections.manage", audit: "conversion_admin_action_audit", auditRows: 2, allowed: "admin",
    path: "/api/admin/conversions/test-postback",
    body: { url: `https://post.kodigital.app/v1/in/${LINK}?kd_token=tok_0123456789abcdef` },
  },
};

const WRITE_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);

function stateChangingRoutes(): string[] {
  return [...new Set(conversionsUi.routes
    .filter((route) => WRITE_METHODS.has(route.method) && route.path.startsWith("/api/admin/conversions/"))
    .map((route) => `${route.method} ${route.path}`))].sort();
}

async function send(db: Sqlite, person: Person, entry: InventoryEntry, headers: Record<string, string> = {}): Promise<Response> {
  const method = Object.keys(INVENTORY).find((key) => INVENTORY[key] === entry)!.split(" ")[0]!;
  return app(person).request(`http://localhost${entry.path}`, {
    method,
    headers: { "Content-Type": "application/json", ...headers },
    body: JSON.stringify(entry.body),
  }, env(db));
}

function refusedPerson(entry: InventoryEntry): Person {
  // The reader has neither connections.manage nor activity.replay; the
  // administrator has everything except ownership.
  if (entry.permission === "owner") return "admin";
  if (entry.permission === "conversions.view") throw new Error("no member without conversions.view in this fixture");
  return "reader";
}

describeSqlite("CMS Conversions route inventory: permission + audit on every state-changing route", () => {
  beforeEach(() => {
    vi.spyOn(Date, "now").mockReturnValue(Date.parse("2026-11-29T10:00:00.000Z"));
    vi.stubGlobal("fetch", vi.fn(async () => new Response("accepted", { status: 202 })));
  });
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("lists every state-changing route (a new one must be added here with its permission and audit table)", () => {
    expect(stateChangingRoutes()).toEqual(Object.keys(INVENTORY).sort());
  });

  for (const [route, entry] of Object.entries(INVENTORY)) {
    if (entry.permission !== "conversions.view") {
      it(`${route}: refuses a person without ${entry.permission} and changes nothing`, async () => {
        const db = openDb();
        const before = tableCounts(db);
        const response = await send(db, refusedPerson(entry), entry);
        expect(response.status).toBe(403);
        expect(tableCounts(db)).toEqual(before);
        expect(globalThis.fetch).not.toHaveBeenCalled();
        db.close();
      });
    }

    it(`${route}: refuses a request from another site and changes nothing`, async () => {
      const db = openDb();
      const before = tableCounts(db);
      const response = await send(db, entry.allowed, entry, { Origin: "https://evil.example" });
      expect(response.status).toBe(403);
      expect(tableCounts(db)).toEqual(before);
      expect(globalThis.fetch).not.toHaveBeenCalled();
      db.close();
    });

    it(entry.audit === "read_only"
      ? `${route}: is read-only and changes nothing`
      : `${route}: writes ${entry.auditRows} audit row(s) to ${entry.audit} naming who and when`, async () => {
      const db = openDb();
      const before = tableCounts(db);
      const response = await send(db, entry.allowed, entry);
      expect(response.status, await response.clone().text()).toBeLessThan(300);
      const after = tableCounts(db);
      if (entry.audit === "read_only") {
        expect(after).toEqual(before);
        db.close();
        return;
      }
      expect(after[entry.audit]! - before[entry.audit]!).toBe(entry.auditRows);
      const actor = entry.allowed === "owner" ? OWNER : ADMIN;
      const actorColumn = entry.audit === "conversion_people_change_log" ? "actor_principal_id" : "principal_id";
      const rows = db.prepare(`SELECT workspace_id,${actorColumn} AS actor,created_at FROM ${entry.audit}`).all() as Array<Record<string, unknown>>;
      for (const row of rows) {
        expect(row).toMatchObject({ workspace_id: WORKSPACE, actor });
        expect(Number(row.created_at)).toBe(Date.parse("2026-11-29T10:00:00.000Z") / 1_000);
      }
      expect(() => db.exec(`DELETE FROM ${entry.audit}`)).toThrow();
      db.close();
    });
  }
});
