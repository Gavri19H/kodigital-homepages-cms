import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { describe, expect, it } from "vitest";
import { canonicalJson } from "../src/admin/conversions/actor-envelope";

// 0077 rebuilds the four provider tables to let every ad platform be approved.
// These proofs pin what the rebuild must never do: lose or alter a row, drift an
// index or trigger from 0043/0044/0065, or leave a dangling foreign key, and
// that the widened CHECKs still refuse the wrong mode for a platform.

type Statement = { run(...values: unknown[]): unknown; get(...values: unknown[]): unknown; all(...values: unknown[]): unknown[] };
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
const PRINCIPAL = "0198f0aa-0000-7000-8000-000000000001";
const WORKSPACE = "0198f0aa-0000-7000-8000-000000000002";
const MIGRATION = (name: string) => readFileSync(new URL(`../migrations/${name}.sql`, import.meta.url), "utf8");
const TABLES = [
  "conversion_provider_connection_versions",
  "conversion_provider_connection_heads",
  "conversion_provider_execution_releases",
  "conversion_provider_change_audit",
] as const;

function connectionId(index: number): string {
  return `0198f0aa-0000-7000-8000-${String(100 + index).padStart(12, "0")}`;
}

function releaseId(index: number, suffix: string): string {
  return `0198f0aa-0000-7000-8${suffix}00-${String(200 + index).padStart(12, "0")}`;
}

function snapshot(connection: string, status: string, adapter = "meta"): string {
  return canonicalJson({
    schema_version: "destination_provider_connection_snapshot.v1",
    adapter_type: adapter,
    connection: { core_connection: { destination_connection_id: connection, status }, dataset_id: "12345" },
    production_execution_released: false,
  });
}

const sha = (value: string) => createHash("sha256").update(value).digest();

// Twelve Meta destinations through 0065: each with two versions, a head, a
// revoked release, an active/expired one (half of them live), an alias and an
// audit row per release, so every foreign key between the four tables is used.
function openSeeded(): Sqlite {
  const db = new DatabaseSync!(":memory:");
  db.exec(MIGRATION("0042_conversions_authority"));
  db.prepare(`INSERT INTO conversion_admin_principals(
    principal_id,canonical_email,access_subject,display_name,status,is_accountable_owner,created_at,updated_at
  ) VALUES(?,'owner@example.com','cf-owner','Owner','active',1,0,0)`).run(PRINCIPAL);
  db.prepare(`INSERT INTO conversion_workspaces(
    workspace_id,workspace_name,status,reporting_currency,time_zone,accountable_owner_principal_id,created_at,updated_at
  ) VALUES(?,'Workspace','active','USD','UTC',?,0,0)`).run(WORKSPACE, PRINCIPAL);
  db.exec(MIGRATION("0043_conversion_provider_connections"));
  db.exec(MIGRATION("0044_conversion_provider_execution_releases"));
  db.exec(MIGRATION("0065_conversion_provider_live"));
  for (let index = 0; index < 12; index += 1) {
    const connection = connectionId(index);
    const alias = `0198f0aa-0000-7000-8000-${String(300 + index).padStart(12, "0")}`;
    db.prepare(`INSERT INTO conversion_provider_credential_aliases(
      credential_alias_id,workspace_id,destination_connection_id,adapter_type,purpose,status,secret_present,
      created_at,created_by_principal_id,updated_at,updated_by_principal_id,row_version
    ) VALUES(?,?,?,'meta','meta_access_token','test_only',1,1,?,1,?,1)`).run(alias, WORKSPACE, connection, PRINCIPAL, PRINCIPAL);
    const live = index % 2 === 1;
    for (const version of [1, 2]) {
      const raw = snapshot(connection, version === 1 ? "test_only" : live ? "live" : "test_only");
      db.prepare(`INSERT INTO conversion_provider_connection_versions(
        workspace_id,destination_connection_id,config_version,adapter_type,account_public_id,snapshot_json,
        snapshot_sha256,credential_alias_id,credential_purpose,created_at,created_by_principal_id
      ) VALUES(?,?,?,'meta',?,?,?,?,'meta_access_token',?,?)`).run(
        WORKSPACE, connection, version, connection, raw, sha(raw), alias, index * 10 + version, PRINCIPAL,
      );
    }
    const head = snapshot(connection, live ? "live" : "test_only");
    db.prepare(`INSERT INTO conversion_provider_connection_heads(
      destination_connection_id,workspace_id,current_config_version,current_snapshot_sha256,status,updated_at,row_version
    ) VALUES(?,?,2,?,?,?,?)`).run(connection, WORKSPACE, sha(head), live ? "live" : "test_only", 1_000 + index, 1 + index);
    for (const [suffix, status] of [["a", "revoked"], ["b", index % 3 === 0 ? "expired" : "active"]] as const) {
      const mode = suffix === "b" && live ? "meta_live" : "meta_test_event";
      const span = mode === "meta_live" ? 31_536_000 : 3_600;
      db.prepare(`INSERT INTO conversion_provider_execution_releases(
        release_id,workspace_id,destination_connection_id,config_version,source_snapshot_sha256,
        adapter_type,account_public_id,release_mode,approval_packet_sha256,status,
        activated_at,expires_at,activated_by_principal_id,updated_at,updated_by_principal_id,row_version
      ) VALUES(?,?,?,2,?,'meta',?,?,?,?,?,?,?,?,?,?)`).run(
        releaseId(index, suffix), WORKSPACE, connection, sha(head), connection, mode, sha(`${connection}${suffix}`), status,
        2_000 + index, 2_000 + index + span, PRINCIPAL, 2_500 + index, PRINCIPAL, suffix === "a" ? 2 : 1,
      );
      db.prepare(`INSERT INTO conversion_provider_change_audit(
        audit_id,workspace_id,destination_connection_id,principal_id,action,from_status,to_status,
        config_version,release_id,created_at
      ) VALUES(?,?,?,?,'meta_configure','test_only',?,2,?,?)`).run(
        `0198f0aa-0000-7000-8${suffix}00-${String(400 + index).padStart(12, "0")}`, WORKSPACE, connection, PRINCIPAL,
        live ? "live" : "test_only", releaseId(index, suffix), 3_000 + index,
      );
    }
  }
  return db;
}

function digest(db: Sqlite): Record<string, { rows: number; sha256: string }> {
  return Object.fromEntries(TABLES.map((table) => {
    const columns = (db.prepare(`SELECT name,type FROM pragma_table_info('${table}') ORDER BY cid`).all() as
      Array<{ name: string; type: string }>).map(({ name, type }) => type === "BLOB" ? `hex(${name})` : `${name},typeof(${name})`);
    const rows = db.prepare(`SELECT ${columns.join(",")} FROM ${table} ORDER BY 1,2,3`).all();
    return [table, { rows: rows.length, sha256: createHash("sha256").update(JSON.stringify(rows)).digest("hex") }];
  }));
}

function schemaObjects(db: Sqlite, type: "index" | "trigger"): Record<string, string> {
  const rows = db.prepare(
    `SELECT name,sql FROM sqlite_master WHERE type=? AND sql IS NOT NULL AND tbl_name IN (${TABLES.map(() => "?").join(",")}) ORDER BY name`,
  ).all(type, ...TABLES) as Array<{ name: string; sql: string }>;
  return Object.fromEntries(rows.map(({ name, sql }) => [name, sql]));
}

function insertRelease(db: Sqlite, id: string, adapter: string, mode: string, span: number, connection: string, version = 3): void {
  db.prepare(`INSERT INTO conversion_provider_execution_releases(
    release_id,workspace_id,destination_connection_id,config_version,source_snapshot_sha256,
    adapter_type,account_public_id,release_mode,approval_packet_sha256,status,
    activated_at,expires_at,activated_by_principal_id,updated_at,updated_by_principal_id,row_version
  ) SELECT ?,workspace_id,destination_connection_id,config_version,snapshot_sha256,?,account_public_id,?,?,'revoked',10,?,?,10,?,2
    FROM conversion_provider_connection_versions WHERE destination_connection_id=? AND config_version=?`).run(
    id, adapter, mode, sha(id), 10 + span, PRINCIPAL, PRINCIPAL, connection, version,
  );
}

function insertVersion(db: Sqlite, connection: string, adapter: string): void {
  const raw = snapshot(connection, "live", adapter);
  db.prepare(`INSERT INTO conversion_provider_connection_versions(
    workspace_id,destination_connection_id,config_version,adapter_type,account_public_id,snapshot_json,
    snapshot_sha256,credential_alias_id,credential_purpose,created_at,created_by_principal_id
  ) VALUES(?,?,3,?,?,?,?,NULL,NULL,9,?)`).run(WORKSPACE, connection, adapter, connection, raw, sha(raw), PRINCIPAL);
}

describeSqlite("0077 all-platforms provider migration", () => {
  it("keeps every row of the four tables byte-identical across the rebuild", () => {
    const db = openSeeded();
    const before = digest(db);
    expect(Object.values(before).map(({ rows }) => rows)).toEqual([24, 12, 24, 24]);
    db.exec(MIGRATION("0077_conversion_provider_all_platforms"));
    expect(digest(db)).toEqual(before);
    expect(db.prepare("PRAGMA foreign_key_check").all()).toEqual([]);
    expect(db.prepare("PRAGMA integrity_check").all()).toEqual([{ integrity_check: "ok" }]);
    db.close();
  });

  it("recreates every index and trigger verbatim, keeps STRICT, and drops the stash", () => {
    const db = openSeeded();
    const indexes = schemaObjects(db, "index");
    const triggers = schemaObjects(db, "trigger");
    expect(Object.keys(indexes)).toHaveLength(6);
    expect(Object.keys(triggers)).toHaveLength(9);
    db.exec(MIGRATION("0077_conversion_provider_all_platforms"));
    expect(schemaObjects(db, "index")).toEqual(indexes);
    expect(schemaObjects(db, "trigger")).toEqual(triggers);
    expect(db.prepare("SELECT name FROM sqlite_master WHERE name LIKE 'l8_stash%'").all()).toEqual([]);
    for (const table of TABLES) {
      expect((db.prepare("SELECT sql FROM sqlite_master WHERE type='table' AND name=?").get(table) as { sql: string }).sql)
        .toMatch(/\) STRICT$/);
    }
    db.close();
  });

  it("keeps the triggers, foreign keys and one-active-release index enforcing", () => {
    const db = openSeeded();
    db.exec(MIGRATION("0077_conversion_provider_all_platforms"));
    expect(() => db.prepare("DELETE FROM conversion_provider_connection_versions").run()).toThrow(/immutable/i);
    expect(() => db.prepare("UPDATE conversion_provider_connection_versions SET created_at=1").run()).toThrow(/immutable/i);
    expect(() => db.prepare("DELETE FROM conversion_provider_connection_heads").run()).toThrow(/protected/i);
    expect(() => db.prepare("DELETE FROM conversion_provider_execution_releases").run()).toThrow(/protected/i);
    expect(() => db.prepare("UPDATE conversion_provider_execution_releases SET expires_at=expires_at+1").run()).toThrow(/immutable/i);
    expect(() => db.prepare("DELETE FROM conversion_provider_change_audit").run()).toThrow(/append_only/i);
    expect(() => db.prepare(`UPDATE conversion_provider_connection_heads SET current_config_version=9
      WHERE destination_connection_id=?`).run(connectionId(0))).toThrow(/FOREIGN KEY/i);
    const active = db.prepare("SELECT * FROM conversion_provider_execution_releases WHERE status='active' LIMIT 1")
      .get() as Record<string, unknown>;
    expect(() => db.prepare(`INSERT INTO conversion_provider_execution_releases(
      release_id,workspace_id,destination_connection_id,config_version,source_snapshot_sha256,
      adapter_type,account_public_id,release_mode,approval_packet_sha256,status,
      activated_at,expires_at,activated_by_principal_id,updated_at,updated_by_principal_id,row_version
    ) VALUES('0198f0aa-0000-7000-8c00-000000000999',?,?,2,?,'meta',?,'meta_live',?,'active',1,2,?,1,?,1)`).run(
      WORKSPACE, active.destination_connection_id, active.source_snapshot_sha256, active.account_public_id,
      active.approval_packet_sha256, PRINCIPAL, PRINCIPAL,
    )).toThrow(/UNIQUE/i);
    db.close();
  });

  it("lets every platform be approved, each only with its own modes and windows", () => {
    const db = openSeeded();
    const others = ["google_data_manager", "taboola", "outbrain", "newsbreak", "generic_https"];
    // Before 0077 a non-Meta release (and a generic_https version) is refused.
    insertVersion(db, connectionId(20), "google_data_manager");
    expect(() => insertRelease(db, "0198f0aa-0000-7000-8d00-000000000001", "google_data_manager", "provider_live", 100, connectionId(20)))
      .toThrow(/CHECK/i);
    expect(() => insertVersion(db, connectionId(21), "generic_https")).toThrow(/CHECK/i);
    db.exec(MIGRATION("0077_conversion_provider_all_platforms"));
    others.forEach((adapter, index) => {
      const connection = connectionId(30 + index);
      insertVersion(db, connection, adapter);
      const id = (n: number) => `0198f0aa-0000-7000-8d00-0000000${String(index).padStart(2, "0")}00${n}`;
      expect(() => insertRelease(db, id(1), adapter, "provider_test", 86_400, connection)).not.toThrow();
      expect(() => insertRelease(db, id(2), adapter, "provider_live", 31_622_400, connection)).not.toThrow();
      expect(() => insertRelease(db, id(3), adapter, "provider_test", 86_401, connection)).toThrow(/CHECK/i);
      expect(() => insertRelease(db, id(4), adapter, "provider_live", 31_622_401, connection)).toThrow(/CHECK/i);
      expect(() => insertRelease(db, id(5), adapter, "meta_live", 100, connection)).toThrow(/CHECK/i);
      expect(() => insertRelease(db, id(6), adapter, "meta_test_event", 100, connection)).toThrow(/CHECK/i);
    });
    // Meta keeps exactly its old modes and windows.
    insertVersion(db, connectionId(40), "meta");
    expect(() => insertRelease(db, "0198f0aa-0000-7000-8e00-000000000001", "meta", "meta_test_event", 3_600, connectionId(40))).not.toThrow();
    expect(() => insertRelease(db, "0198f0aa-0000-7000-8e00-000000000002", "meta", "meta_test_event", 3_601, connectionId(40))).toThrow(/CHECK/i);
    expect(() => insertRelease(db, "0198f0aa-0000-7000-8e00-000000000003", "meta", "provider_live", 100, connectionId(40))).toThrow(/CHECK/i);
    expect(() => insertRelease(db, "0198f0aa-0000-7000-8e00-000000000004", "meta", "meta_live", 31_622_401, connectionId(40))).toThrow(/CHECK/i);
    // A credential alias is still only allowed for Meta and Google.
    expect(() => db.prepare(`INSERT INTO conversion_provider_connection_versions(
      workspace_id,destination_connection_id,config_version,adapter_type,account_public_id,snapshot_json,
      snapshot_sha256,credential_alias_id,credential_purpose,created_at,created_by_principal_id
    ) VALUES(?,?,4,'taboola',?,'{}',?,'0198f0aa-0000-7000-8000-000000000300','meta_access_token',9,?)`).run(
      WORKSPACE, connectionId(32), connectionId(32), sha("x"), PRINCIPAL,
    )).toThrow(/CHECK|FOREIGN KEY/i);
    db.close();
  });

  it("accepts the provider_configure audit action and still refuses unknown actions", () => {
    const db = openSeeded();
    db.exec(MIGRATION("0077_conversion_provider_all_platforms"));
    const insert = (auditId: string, action: string) => db.prepare(`INSERT INTO conversion_provider_change_audit(
      audit_id,workspace_id,destination_connection_id,principal_id,action,from_status,to_status,
      config_version,release_id,created_at
    ) VALUES(?,?,?,?,?,NULL,'disabled',2,NULL,5)`).run(auditId, WORKSPACE, connectionId(1), PRINCIPAL, action);
    expect(() => insert("0198f0aa-0000-7000-8000-000000000a01", "provider_configure")).not.toThrow();
    expect(() => insert("0198f0aa-0000-7000-8000-000000000a02", "meta_configure")).not.toThrow();
    expect(() => insert("0198f0aa-0000-7000-8000-000000000a03", "drop_everything")).toThrow(/CHECK/i);
    db.close();
  });
});
