// FIXES-NEEDED #14: the accountable owner adds, lists and disables Conversions
// team members from a "People" page instead of a hand-run SQL script
// (scripts/db/conversions-enroll-principal.sql). Every rule that script's
// comments carry is proven here against the REAL migrations over node:sqlite,
// through the REAL router, and the stored JSON columns are fed back to the
// REAL parsers the resolver uses — a new person must actually be able to sign
// in (resolvePermanentConversionsActor binds their first verified subject).
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { Hono } from "hono";
import { describe, expect, it } from "vitest";
import type { AccessAuthVariables } from "../src/auth/access-auth";
import type { Env } from "../src/env";
import { isUuidV7 } from "../src/admin/conversions/actor-envelope";
import {
  CMS_CONVERSIONS_CAPABILITIES,
  PermanentAuthorityError,
  parseCanonicalAccountScope,
  parseCanonicalMembershipCapabilities,
  projectCoreActorCapabilities,
  resolvePermanentConversionsActor,
} from "../src/admin/conversions/permanent-authority";
import { conversionsUi } from "../src/admin/conversions/router";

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
// A missing node:sqlite must FAIL, not silently skip the whole suite.
if (DatabaseSync === undefined) throw new Error("node:sqlite is required for the People route tests");

const OWNER = "0198f0aa-0000-7000-8000-000000000001";
const WORKSPACE = "0198f0aa-0000-7000-8000-000000000002";
const ADMIN = "0198f0aa-0000-7000-8000-000000000003";
const ELSEWHERE = "0198f0aa-0000-7000-8000-000000000004";
const OTHER_WORKSPACE = "0198f0aa-0000-7000-8000-000000000005";
const OWNER_SCOPE = '[{"account_id":"acct-a","currency":"EUR"},{"account_id":"acct-b","currency":"EUR"}]';
const ADMIN_CAPABILITIES = JSON.stringify(CMS_CONVERSIONS_CAPABILITIES.filter((c) => c !== "ownership.manage"));
const REPORTER_CAPABILITIES = '["conversions.view","reporting.view","conversions.dashboard.revenue.read"]';
const PATH = "/api/admin/conversions/people";
const MIGRATION = (name: string) => readFileSync(new URL(`../migrations/${name}.sql`, import.meta.url), "utf8");

function openDb(): Sqlite {
  const db = new DatabaseSync!(":memory:");
  db.exec(MIGRATION("0042_conversions_authority"));
  db.exec(MIGRATION("0045_conversion_authority_subject_binding"));
  db.exec(MIGRATION("0078_conversion_people_change_log"));
  const principal = db.prepare(`INSERT INTO conversion_admin_principals(
    principal_id,canonical_email,access_subject,display_name,status,is_accountable_owner,created_at,updated_at
  ) VALUES(?,?,?,?,'active',?,100,100)`);
  principal.run(OWNER, "owner@kodigital.io", "cf-owner", "Owner", 1);
  principal.run(ADMIN, "admin@kodigital.io", "cf-admin", "Admin Person", 0);
  principal.run(ELSEWHERE, "elsewhere@kodigital.io", `deployment-held:${ELSEWHERE}`, "Elsewhere", 0);
  const workspace = db.prepare(`INSERT INTO conversion_workspaces(
    workspace_id,workspace_name,status,reporting_currency,time_zone,accountable_owner_principal_id,created_at,updated_at
  ) VALUES(?,?,'active','EUR','UTC',?,100,100)`);
  workspace.run(WORKSPACE, "Main", OWNER);
  workspace.run(OTHER_WORKSPACE, "Other", OWNER);
  const membership = db.prepare(`INSERT INTO conversion_workspace_memberships(
    principal_id,workspace_id,role,status,capabilities_json,account_scope_json,created_at,updated_at
  ) VALUES(?,?,?,'active',?,?,100,100)`);
  membership.run(OWNER, WORKSPACE, "accountable_owner", JSON.stringify(CMS_CONVERSIONS_CAPABILITIES), OWNER_SCOPE);
  membership.run(ADMIN, WORKSPACE, "administrator", ADMIN_CAPABILITIES, OWNER_SCOPE);
  membership.run(ELSEWHERE, OTHER_WORKSPACE, "reporter", REPORTER_CAPABILITIES, OWNER_SCOPE);
  return db;
}

interface FakeStatement { sql: string; bindings: unknown[] }
interface D1Trace { batches: string[][]; directWrites: string[] }

// Minimal D1 over node:sqlite. batch() is one transaction, like D1.
function d1(db: Sqlite, trace: D1Trace): D1Database {
  const statement = (sql: string): FakeStatement & Record<string, unknown> => {
    const self: FakeStatement & Record<string, unknown> = {
      sql,
      bindings: [],
      bind(...values: unknown[]) { self.bindings = values; return self; },
      async first<T>() { return (db.prepare(sql).get(...self.bindings) ?? null) as T | null; },
      async all<T>() { return { results: db.prepare(sql).all(...self.bindings) as T[], success: true, meta: {} }; },
      async run() {
        trace.directWrites.push(sql);
        const result = db.prepare(sql).run(...self.bindings);
        return { success: true, meta: { changes: Number(result.changes) } };
      },
    };
    return self;
  };
  return {
    prepare: statement,
    async batch(statements: FakeStatement[]) {
      trace.batches.push(statements.map((item) => item.sql));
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

function setup(overrides: Partial<Env> = {}) {
  const db = openDb();
  const trace: D1Trace = { batches: [], directWrites: [] };
  const env = { DB: d1(db, trace), APP_ENV: "test", CONVERSIONS_UI_ENABLED: "true", ...overrides } as Env;
  return { db, trace, env };
}

function app(email: string, sub: string) {
  const router = new Hono<{ Bindings: Env; Variables: AccessAuthVariables }>();
  router.use("*", async (c, next) => {
    c.set("access", { mode: "identity", email, sub, claims: { iat: 1_700_000_000 } });
    await next();
  });
  router.route("/", conversionsUi);
  return router;
}

const AS_OWNER = ["owner@kodigital.io", "cf-owner"] as const;
const AS_ADMIN = ["admin@kodigital.io", "cf-admin"] as const;

async function call(
  env: Env,
  method: "GET" | "POST",
  path: string,
  body?: unknown,
  who: readonly [string, string] = AS_OWNER,
  headers: Record<string, string> = {},
): Promise<Response> {
  return app(who[0], who[1]).request(path, {
    method,
    headers: body === undefined ? headers : { "Content-Type": "application/json", ...headers },
    body: body === undefined ? undefined : JSON.stringify(body),
  }, env);
}

async function add(env: Env, body: Record<string, unknown>, who: readonly [string, string] = AS_OWNER) {
  return call(env, "POST", PATH, body, who);
}

async function disable(env: Env, principalId: string, who: readonly [string, string] = AS_OWNER) {
  return call(env, "POST", `${PATH}/${principalId}/disable`, {}, who);
}

function person(db: Sqlite, email: string) {
  return db.prepare(`SELECT p.principal_id,p.access_subject,p.display_name,p.status AS p_status,p.is_accountable_owner,
      m.workspace_id,m.role,m.status AS m_status,m.capabilities_json,m.account_scope_json
    FROM conversion_admin_principals p
    LEFT JOIN conversion_workspace_memberships m ON m.principal_id=p.principal_id
    WHERE p.canonical_email=?`).all(email) as Array<Record<string, unknown>>;
}

function log(db: Sqlite) {
  return db.prepare("SELECT * FROM conversion_people_change_log ORDER BY created_at,change_id").all() as Array<Record<string, unknown>>;
}

function counts(db: Sqlite) {
  return db.prepare(`SELECT
    (SELECT COUNT(*) FROM conversion_admin_principals) AS principals,
    (SELECT COUNT(*) FROM conversion_workspace_memberships) AS memberships,
    (SELECT COUNT(*) FROM conversion_people_change_log) AS changes`).get();
}

describe("0078 conversion_people_change_log migration", () => {
  it("is additive, seedless and append-only", () => {
    const { db } = setup();
    expect(log(db)).toEqual([]);
    expect(MIGRATION("0078_conversion_people_change_log")).not.toMatch(/\bINSERT\b|\bDROP\b|\bALTER\b/iu);
    db.prepare(`INSERT INTO conversion_people_change_log(change_id,workspace_id,actor_principal_id,actor_email,
      target_principal_id,target_email,action,role,capabilities_json,created_at)
      VALUES('0198f0aa-0000-7000-8000-0000000000aa',?,?,'owner@kodigital.io',?,'admin@kodigital.io','disable','administrator','[]',200)`)
      .run(WORKSPACE, OWNER, ADMIN);
    expect(() => db.prepare("UPDATE conversion_people_change_log SET role='reporter'").run()).toThrow(/immutable/u);
    expect(() => db.prepare("DELETE FROM conversion_people_change_log").run()).toThrow(/immutable/u);
    expect(() => db.prepare(`INSERT INTO conversion_people_change_log(change_id,workspace_id,actor_principal_id,actor_email,
      target_principal_id,target_email,action,role,capabilities_json,created_at)
      VALUES('0198f0aa-0000-7000-8000-0000000000ab',?,?,'owner@kodigital.io',?,'admin@kodigital.io','promote','accountable_owner','[]',200)`)
      .run(WORKSPACE, OWNER, ADMIN)).toThrow(/CHECK/u);
  });
});

describe("People routes: owner only", () => {
  it("owner lists people with role, status, owner and sign-in flags, never the access subject", async () => {
    const { env } = setup();
    const response = await call(env, "GET", PATH);
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    const text = await response.text();
    expect(text).not.toContain("cf-owner");
    expect(text).not.toContain("cf-admin");
    expect(text).not.toContain("deployment-held");
    const payload = JSON.parse(text) as { schema_version: string; can_manage: boolean; people: Array<Record<string, unknown>> };
    expect(payload.schema_version).toBe("cms_conversion_people.v1");
    expect(payload.can_manage).toBe(true);
    // Only people in the owner's workspace are listed.
    expect(payload.people.map((p) => p.email)).toEqual(["admin@kodigital.io", "owner@kodigital.io"]);
    expect(payload.people).toContainEqual({
      principal_id: ADMIN, email: "admin@kodigital.io", display_name: "Admin Person", role: "administrator",
      status: "active", is_accountable_owner: false, subject_bound: true, is_you: false, added_at: 100,
    });
    expect(payload.people.find((p) => p.principal_id === OWNER)).toMatchObject({
      role: "accountable_owner", is_accountable_owner: true, is_you: true,
    });
  });

  it("everyone who is not the accountable owner gets 403 on list, add and disable", async () => {
    const { db, env } = setup();
    const before = counts(db);
    for (const who of [AS_ADMIN, ["stranger@kodigital.io", "cf-stranger"] as const]) {
      expect((await call(env, "GET", PATH, undefined, who)).status).toBe(403);
      const added = await add(env, { email: "new@kodigital.io", display_name: "New", role: "reporter" }, who);
      expect(added.status).toBe(403);
      expect(await added.json()).toMatchObject({ error: { code: "forbidden", message: "You don't have permission to add or remove people." } });
      expect((await disable(env, ELSEWHERE, who)).status).toBe(403);
    }
    expect(counts(db)).toEqual(before);
  });

  it("answers 404 when the Conversions screens are switched off", async () => {
    const { env } = setup({ CONVERSIONS_UI_ENABLED: "false" } as Partial<Env>);
    expect((await call(env, "GET", PATH)).status).toBe(404);
  });

  it("refuses cross-site and non-JSON writes", async () => {
    const { db, env } = setup();
    const before = counts(db);
    const body = { email: "new@kodigital.io", display_name: "New", role: "reporter" };
    expect((await call(env, "POST", PATH, body, AS_OWNER, { Origin: "https://evil.example" })).status).toBe(403);
    expect((await call(env, "POST", PATH, body, AS_OWNER, { "Sec-Fetch-Site": "cross-site" })).status).toBe(403);
    const plain = await app(...AS_OWNER).request(PATH, { method: "POST", headers: { "Content-Type": "text/plain" }, body: JSON.stringify(body) }, env);
    expect(plain.status).toBe(415);
    expect(counts(db)).toEqual(before);
    // Same-origin browser writes are fine.
    expect((await call(env, "POST", PATH, body, AS_OWNER, { Origin: "http://localhost", "Sec-Fetch-Site": "same-origin" })).status).toBe(201);
  });
});

describe("People routes: listed people managers (CONVERSIONS_PEOPLE_MANAGERS)", () => {
  const MANAGERS = { CONVERSIONS_PEOPLE_MANAGERS: "owner@kodigital.io, Admin@kodigital.io" } as Partial<Env>;

  it("a listed administrator can list, add and disable, and the log names them as the actor", async () => {
    const { db, env } = setup(MANAGERS);
    const listed = await call(env, "GET", PATH, undefined, AS_ADMIN);
    expect(listed.status).toBe(200);
    expect((await listed.json() as { can_manage: boolean }).can_manage).toBe(true);
    const added = await add(env, { email: "new@kodigital.io", display_name: "New", role: "reporter" }, AS_ADMIN);
    expect(added.status).toBe(201);
    const id = person(db, "new@kodigital.io")[0]!.principal_id as string;
    expect((await disable(env, id, AS_ADMIN)).status).toBe(200);
    const actors = log(db).map((row) => (row as { actor_email: string }).actor_email);
    expect(actors).toEqual(["admin@kodigital.io", "admin@kodigital.io"]);
  });

  it("a listed administrator still cannot disable the owner or themselves", async () => {
    const { db, env } = setup(MANAGERS);
    const before = counts(db);
    expect((await disable(env, OWNER, AS_ADMIN)).status).toBe(409);
    expect((await disable(env, ADMIN, AS_ADMIN)).status).toBe(409);
    expect(counts(db)).toEqual(before);
  });

  it("when the list is set, only listed people may manage: an unlisted owner or administrator gets 403", async () => {
    const onlyAdmin = setup({ CONVERSIONS_PEOPLE_MANAGERS: "admin@kodigital.io" } as Partial<Env>);
    expect((await call(onlyAdmin.env, "GET", PATH)).status).toBe(403);
    const onlyOwner = setup({ CONVERSIONS_PEOPLE_MANAGERS: "owner@kodigital.io" } as Partial<Env>);
    expect((await call(onlyOwner.env, "GET", PATH, undefined, AS_ADMIN)).status).toBe(403);
    const added = await add(onlyOwner.env, { email: "x@kodigital.io", display_name: "X", role: "reporter" }, AS_ADMIN);
    expect(added.status).toBe(403);
  });

  it("a listed person who is only a reporter in the same workspace gets 403", async () => {
    const { db, env } = setup({ CONVERSIONS_PEOPLE_MANAGERS: "admin@kodigital.io" } as Partial<Env>);
    db.prepare("UPDATE conversion_workspace_memberships SET role='reporter',capabilities_json=? WHERE principal_id=?").run(REPORTER_CAPABILITIES, ADMIN);
    const before = counts(db);
    expect((await call(env, "GET", PATH, undefined, AS_ADMIN)).status).toBe(403);
    expect((await add(env, { email: "r@kodigital.io", display_name: "R", role: "reporter" }, AS_ADMIN)).status).toBe(403);
    expect(counts(db)).toEqual(before);
  });

  it("the save re-checks the role: an administrator demoted after the request check writes nothing", async () => {
    const { db, env } = setup(MANAGERS);
    const batch = env.DB.batch.bind(env.DB);
    env.DB.batch = (async (statements: D1PreparedStatement[]) => {
      db.prepare("UPDATE conversion_workspace_memberships SET role='reporter',capabilities_json=? WHERE principal_id=?").run(REPORTER_CAPABILITIES, ADMIN);
      return batch(statements);
    }) as D1Database["batch"];
    const before = counts(db);
    const added = await add(env, { email: "late@kodigital.io", display_name: "Late", role: "reporter" }, AS_ADMIN);
    expect(added.status).toBe(409);
    expect(counts(db)).toEqual(before);
  });
});

describe("People routes: add", () => {
  it("adds an administrator exactly like the enrolment script: placeholder subject, UUIDv7 id, canonical JSON, owner's scope", async () => {
    const { db, env, trace } = setup();
    const response = await add(env, { email: "  New.Person@KODigital.io ", display_name: " New Person ", role: "administrator" });
    expect(response.status).toBe(201);
    const payload = await response.json() as { result: string; person: Record<string, unknown> };
    expect(payload.result).toBe("added");
    expect(payload.person).toMatchObject({ email: "new.person@kodigital.io", display_name: "New Person", role: "administrator", status: "active", subject_bound: false });
    const rows = person(db, "new.person@kodigital.io");
    expect(rows).toHaveLength(1);
    const row = rows[0]!;
    expect(isUuidV7(row.principal_id)).toBe(true);
    expect(payload.person.principal_id).toBe(row.principal_id);
    expect(row.access_subject).toBe(`deployment-held:${String(row.principal_id)}`);
    expect(row).toMatchObject({ p_status: "active", is_accountable_owner: 0, workspace_id: WORKSPACE, role: "administrator", m_status: "active" });
    // Byte-exact canonical columns, accepted by the REAL parsers.
    expect(row.capabilities_json).toBe(ADMIN_CAPABILITIES);
    const capabilities = parseCanonicalMembershipCapabilities(row.capabilities_json, "administrator");
    expect(capabilities).toBeDefined();
    expect(capabilities).not.toContain("ownership.manage");
    expect(projectCoreActorCapabilities(capabilities!)).toBeDefined();
    expect(row.account_scope_json).toBe(OWNER_SCOPE);
    expect(parseCanonicalAccountScope(row.account_scope_json, "EUR")).toEqual(JSON.parse(OWNER_SCOPE));
    // The change and its log row commit in one batch; nothing is written outside it.
    expect(trace.directWrites).toEqual([]);
    expect(trace.batches).toHaveLength(1);
    expect(trace.batches[0]!.some((sql) => sql.includes("conversion_people_change_log"))).toBe(true);
    expect(log(db)).toEqual([expect.objectContaining({
      workspace_id: WORKSPACE, actor_principal_id: OWNER, actor_email: "owner@kodigital.io",
      target_principal_id: row.principal_id, target_email: "new.person@kodigital.io",
      action: "add", role: "administrator", capabilities_json: ADMIN_CAPABILITIES,
    })]);
    expect(isUuidV7(log(db)[0]!.change_id)).toBe(true);
    // First visit binds the real subject and grants exactly the administrator set.
    const authority = await resolvePermanentConversionsActor(env, {
      mode: "identity", email: "new.person@kodigital.io", sub: "cf-new-person", claims: { iat: 1_700_000_000 },
    });
    expect(authority.role).toBe("administrator");
    expect(authority.workspaceId).toBe(WORKSPACE);
    expect(authority.cmsCapabilities).toEqual(JSON.parse(ADMIN_CAPABILITIES));
    expect(person(db, "new.person@kodigital.io")[0]!.access_subject).toBe("cf-new-person");
  });

  it("adds a reporter with the read and report-only set the parser accepts", async () => {
    const { db, env } = setup();
    expect((await add(env, { email: "viewer@kodigital.io", display_name: "Viewer", role: "reporter" })).status).toBe(201);
    const row = person(db, "viewer@kodigital.io")[0]!;
    expect(row.role).toBe("reporter");
    expect(row.capabilities_json).toBe(REPORTER_CAPABILITIES);
    expect(parseCanonicalMembershipCapabilities(row.capabilities_json, "reporter")).toEqual(JSON.parse(REPORTER_CAPABILITIES));
    const authority = await resolvePermanentConversionsActor(env, {
      mode: "identity", email: "viewer@kodigital.io", sub: "cf-viewer", claims: { iat: 1_700_000_000 },
    });
    expect(authority.role).toBe("reporter");
    expect(authority.cmsCapabilities).not.toContain("connections.manage");
  });

  it("offers only administrator and reporter", async () => {
    const { db, env } = setup();
    const before = counts(db);
    for (const role of ["accountable_owner", "owner", "", undefined, "ADMINISTRATOR"]) {
      const response = await add(env, { email: "new@kodigital.io", display_name: "New", role });
      expect(response.status).toBe(400);
      expect(await response.json()).toMatchObject({ error: { code: "invalid_role" } });
    }
    expect(counts(db)).toEqual(before);
  });

  it("accepts only @kodigital.io addresses", async () => {
    const { db, env } = setup();
    const before = counts(db);
    for (const email of [
      "someone@example.com", "x@kodigital.io.example.com", "x@sub.kodigital.io", "x@kodigital.co",
      "a b@kodigital.io", "@kodigital.io", "x@@kodigital.io", "x@kodigital.io>", "x\n@kodigital.io", "", 42,
      "x+tag@kodigital.io;y@example.com", `${"a".repeat(250)}@kodigital.io`,
    ]) {
      const response = await add(env, { email, display_name: "New", role: "reporter" });
      expect(response.status, String(email)).toBe(400);
      expect(await response.json()).toMatchObject({ error: { code: "email_not_allowed", message: "Only @kodigital.io email addresses can be added." } });
    }
    expect(counts(db)).toEqual(before);
  });

  it("requires a display name", async () => {
    const { db, env } = setup();
    const before = counts(db);
    for (const display_name of ["", "   ", undefined, "x".repeat(129)]) {
      const response = await add(env, { email: "new@kodigital.io", display_name, role: "reporter" });
      expect(response.status).toBe(400);
      expect(await response.json()).toMatchObject({ error: { code: "invalid_display_name" } });
    }
    expect(counts(db)).toEqual(before);
  });

  it("never creates a second workspace membership", async () => {
    const { db, env } = setup();
    const before = counts(db);
    const response = await add(env, { email: "elsewhere@kodigital.io", display_name: "Elsewhere", role: "reporter" });
    expect(response.status).toBe(409);
    expect(await response.json()).toMatchObject({ error: { code: "other_workspace" } });
    expect(person(db, "elsewhere@kodigital.io")).toHaveLength(1);
    expect(counts(db)).toEqual(before);
  });

  it("refuses to re-add someone who already has access, or the owner", async () => {
    const { db, env } = setup();
    const before = counts(db);
    const active = await add(env, { email: "admin@kodigital.io", display_name: "Admin", role: "reporter" });
    expect(active.status).toBe(409);
    expect(await active.json()).toMatchObject({ error: { code: "already_active" } });
    const owner = await add(env, { email: "owner@kodigital.io", display_name: "Owner", role: "administrator" });
    expect(owner.status).toBe(409);
    expect(await owner.json()).toMatchObject({ error: { code: "is_owner" } });
    expect(counts(db)).toEqual(before);
  });
});

describe("People routes: disable and reactivate", () => {
  it("owner disables a person in one batch with its log row; their access stops at once", async () => {
    const { db, env, trace } = setup();
    const response = await disable(env, ADMIN);
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ result: "disabled", person: { principal_id: ADMIN, status: "disabled" } });
    expect(person(db, "admin@kodigital.io")[0]).toMatchObject({ p_status: "disabled", m_status: "suspended", access_subject: "cf-admin" });
    expect(trace.directWrites).toEqual([]);
    expect(trace.batches).toHaveLength(1);
    expect(log(db)).toEqual([expect.objectContaining({
      actor_principal_id: OWNER, target_principal_id: ADMIN, target_email: "admin@kodigital.io",
      action: "disable", role: "administrator", capabilities_json: ADMIN_CAPABILITIES,
    })]);
    await expect(resolvePermanentConversionsActor(env, {
      mode: "identity", email: "admin@kodigital.io", sub: "cf-admin", claims: { iat: 1_700_000_000 },
    })).rejects.toBeInstanceOf(PermanentAuthorityError);
    const list = await (await call(env, "GET", PATH)).json() as { people: Array<Record<string, unknown>> };
    expect(list.people.find((p) => p.principal_id === ADMIN)).toMatchObject({ status: "disabled" });
    // A second disable is a no-op refusal, not a second log row.
    expect((await disable(env, ADMIN)).status).toBe(409);
    expect(log(db)).toHaveLength(1);
  });

  it("cannot disable yourself (the accountable owner)", async () => {
    const { db, env } = setup();
    const before = counts(db);
    const response = await disable(env, OWNER);
    expect(response.status).toBe(409);
    expect(await response.json()).toMatchObject({ error: { code: "cannot_disable_self" } });
    expect(counts(db)).toEqual(before);
    expect(person(db, "owner@kodigital.io")[0]).toMatchObject({ p_status: "active", m_status: "active" });
  });

  it("cannot disable someone outside the owner's workspace or a malformed id", async () => {
    const { db, env } = setup();
    const before = counts(db);
    expect((await disable(env, ELSEWHERE)).status).toBe(404);
    expect((await disable(env, "0198f0aa-0000-7000-8000-0000000000ff")).status).toBe(404);
    expect((await disable(env, "not-a-uuid")).status).toBe(404);
    expect(counts(db)).toEqual(before);
  });

  it("re-adding a disabled person reactivates them with the new role and keeps their bound sign-in", async () => {
    const { db, env } = setup();
    expect((await disable(env, ADMIN)).status).toBe(200);
    const response = await add(env, { email: "admin@kodigital.io", display_name: "Admin Again", role: "reporter" });
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ result: "reactivated", person: { principal_id: ADMIN, role: "reporter", status: "active", subject_bound: true } });
    expect(person(db, "admin@kodigital.io")).toEqual([expect.objectContaining({
      principal_id: ADMIN, access_subject: "cf-admin", display_name: "Admin Again", p_status: "active",
      workspace_id: WORKSPACE, role: "reporter", m_status: "active",
      capabilities_json: REPORTER_CAPABILITIES, account_scope_json: OWNER_SCOPE,
    })]);
    expect(log(db).map((row) => [row.action, row.role])).toEqual([["disable", "administrator"], ["reactivate", "reporter"]]);
    const authority = await resolvePermanentConversionsActor(env, {
      mode: "identity", email: "admin@kodigital.io", sub: "cf-admin", claims: { iat: 1_700_000_000 },
    });
    expect(authority.role).toBe("reporter");
  });
});

describe("People page shell", () => {
  it("serves /admin/conversions/people as a Conversions shell page", async () => {
    const { env } = setup();
    for (const path of ["/admin/conversions/people", "/admin/conversions/people/"]) {
      const response = await call(env, "GET", path);
      expect(response.status).toBe(200);
      expect(await response.text()).toContain('id="ko-conversions-root" data-page="people"');
    }
  });
});
