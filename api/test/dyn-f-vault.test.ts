import { inspect } from "node:util";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import admin from "../src/admin/router";
import type { Env } from "../src/env";
import { vaultDelete, vaultGet, vaultList, vaultPut, type VaultOwner } from "../src/leadgen/dyn-vault";
import { createDb, env as sqliteEnv, type SqliteDb } from "./helpers/x06-a2-sqlite";

const prefix = "/api/admin/leadgen/dyn";
const owner: VaultOwner = { kind: "product_offer", id: "shared-id" };
const name = "partner_key";
const ownerPath = `${prefix}/vault/${owner.kind}/${owner.id}`;
const keyPath = `${ownerPath}/${name}`;
const value = "example-partner-credential-7382";
const dedicatedKey = "test-dedicated-encryption-key";

let sqlite: SqliteDb;
let noKeys: Env;
let signing: Env & { LEADGEN_CONFIG_SIGNING_KEY: string };
let db: D1Database;

beforeEach(() => {
  sqlite = createDb("0084");
  noKeys = sqliteEnv(sqlite);
  signing = { ...noKeys, LEADGEN_CONFIG_SIGNING_KEY: "test-config-signing-key" };
  db = signing.DB;
});

afterEach(() => {
  vi.restoreAllMocks();
  sqlite.close();
});

function put(path: string, input: unknown, bindings: Env = signing) {
  return admin.request(path, {
    method: "PUT",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ value: input }),
  }, bindings);
}

describe("dynamic partner key vault", () => {
  it.each(["lgok1", "lgok2"])("round-trips a registered PUT and stores ciphertext under %s", async keyId => {
    const bindings = keyId === "lgok1" ? signing : { ...signing, LEADGEN_OFFER_TOKEN_KEY: dedicatedKey };
    const saved = await put(keyPath, value, bindings);
    expect(saved.status).toBe(204);
    expect(await saved.text()).toBe("");

    const row = await db.prepare("SELECT cipher, key_id FROM leadgen_dyn_vault WHERE owner_kind = ? AND owner_id = ? AND key_name = ?")
      .bind(owner.kind, owner.id, name).first<{ cipher: string; key_id: string }>();
    expect(row?.key_id).toBe(keyId);
    expect(row?.cipher).toMatch(/^[A-Za-z0-9+/=]+\.[A-Za-z0-9+/=]+$/);
    expect(row?.cipher).not.toContain(value);
    expect(await vaultGet(db, bindings, owner, name)).toBe(value);

    const listed = await admin.request(ownerPath, {}, noKeys);
    expect(listed.status).toBe(200);
    const raw = await listed.text();
    expect(raw).not.toContain(value);
    expect(JSON.parse(raw)).toEqual([{ name, last4: "7382", updated_at: expect.any(String) }]);
    expect((await admin.request(keyPath, {}, bindings)).status).toBe(404);
  });

  it("requires admin authentication to save, list, or delete keys", async () => {
    const unauthenticated = { ...signing, DEV_BYPASS_AUTH: "false" };
    await vaultPut(db, signing, owner, name, value);
    expect((await put(keyPath, "replacement", unauthenticated)).status).toBe(401);
    expect((await admin.request(ownerPath, {}, unauthenticated)).status).toBe(401);
    expect((await admin.request(keyPath, { method: "DELETE" }, unauthenticated)).status).toBe(401);
    expect(await vaultGet(db, signing, owner, name)).toBe(value);
  });

  it("opens old entries after a dedicated key is added and uses the recorded key ID on replacement", async () => {
    const both = { ...signing, LEADGEN_OFFER_TOKEN_KEY: dedicatedKey };
    await vaultPut(db, signing, owner, name, value);
    expect(await vaultGet(db, both, owner, name)).toBe(value);

    const replacement = "replacement-test-credential";
    await vaultPut(db, both, owner, name, replacement);
    expect(await vaultGet(db, both, owner, name)).toBe(replacement);
    await expect(vaultGet(db, signing, owner, name)).rejects.toThrow(/encryption key is missing/i);
    const rotated = { ...both, LEADGEN_OFFER_TOKEN_KEY: "different-test-key" };
    await expect(vaultGet(db, rotated, owner, name)).rejects.toThrow(/could not be decrypted/i);
  });

  it("refreshes the timestamp and clears the four-character hint when a replacement has fewer than twelve characters", async () => {
    await vaultPut(db, signing, owner, name, "abcdefghi🧪xy");
    expect(await vaultList(db, owner)).toEqual([{ name, last4: "i🧪xy", updated_at: expect.any(String) }]);
    const oldTime = "2000-01-01 00:00:00";
    await db.prepare("UPDATE leadgen_dyn_vault SET updated_at = ? WHERE owner_kind = ? AND owner_id = ? AND key_name = ?")
      .bind(oldTime, owner.kind, owner.id, name).run();

    const short = "abcdefghij🧪";
    await vaultPut(db, signing, owner, name, short);
    const entries = await vaultList(db, owner);
    expect(entries).toEqual([{ name, last4: null, updated_at: expect.any(String) }]);
    expect(entries[0]?.updated_at).not.toBe(oldTime);
    expect(await vaultGet(db, signing, owner, name)).toBe(short);
  });

  it("scopes reads, lists, and deletes to the owner kind, owner ID, and key name", async () => {
    const connector: VaultOwner = { kind: "connector", id: owner.id };
    const otherOffer: VaultOwner = { ...owner, id: "other-id" };
    await vaultPut(db, signing, owner, name, value);
    for (const other of [connector, otherOffer]) {
      expect(await vaultGet(db, signing, other, name)).toBeUndefined();
      expect(await vaultList(db, other)).toEqual([]);
      await vaultDelete(db, other, name);
    }
    expect(await vaultGet(db, signing, owner, name)).toBe(value);
    expect(await vaultGet(db, signing, owner, "other_key")).toBeUndefined();
    await vaultPut(db, signing, connector, name, "connector-value");
    await vaultPut(db, signing, otherOffer, name, "other-offer-value");
    await vaultPut(db, signing, owner, "other_key", "sibling-value");

    const removed = await admin.request(keyPath, { method: "DELETE" }, noKeys);
    expect(removed.status).toBe(204);
    expect(await removed.text()).toBe("");
    expect((await admin.request(keyPath, { method: "DELETE" }, noKeys)).status).toBe(204);
    expect(await vaultGet(db, signing, owner, name)).toBeUndefined();
    expect(await vaultGet(db, signing, connector, name)).toBe("connector-value");
    expect(await vaultGet(db, signing, otherOffer, name)).toBe("other-offer-value");
    expect(await vaultGet(db, signing, owner, "other_key")).toBe("sibling-value");
  });

  it("reports a missing encryption key and preserves the previously saved value", async () => {
    await expect(vaultPut(db, noKeys, owner, name, value)).rejects.toThrow(/encryption key is missing/i);
    expect(await vaultList(db, owner)).toEqual([]);
    await vaultPut(db, signing, owner, name, value);
    const saved = await put(keyPath, "example-replacement-value", noKeys);
    expect(saved.status).toBe(503);
    expect(await saved.json()).toEqual({ error: expect.stringMatching(/encryption key is missing/i) });
    await expect(vaultGet(db, noKeys, owner, name)).rejects.toThrow(/encryption key is missing/i);
    expect(await vaultGet(db, signing, owner, name)).toBe(value);
  });

  it("validates the three owner kinds and the key name on every named operation", async () => {
    const invalidOwner = `${prefix}/vault/unknown/shared-id`;
    for (const response of [
      await put(`${invalidOwner}/${name}`, value),
      await admin.request(invalidOwner, {}, signing),
      await admin.request(`${invalidOwner}/${name}`, { method: "DELETE" }, signing),
    ]) {
      expect(response.status).toBe(400);
      expect(await response.json()).toEqual({ error: expect.stringMatching(/owner/i) });
    }
    const quote: VaultOwner = { kind: "quote", id: "quote-1" };
    const quotePath = `${prefix}/vault/quote/${quote.id}`;
    for (const invalid of ["a", "Upper", "1a", "a-b", "a".repeat(49)]) {
      await expect(vaultGet(db, signing, quote, invalid)).rejects.toThrow(/key name/i);
      const rejected = await put(`${quotePath}/${invalid}`, value);
      expect(rejected.status).toBe(400);
      expect(await rejected.json()).toEqual({ error: expect.stringMatching(/key name/i) });
      expect((await admin.request(`${quotePath}/${invalid}`, { method: "DELETE" }, signing)).status).toBe(400);
    }
    expect(await vaultList(db, quote)).toEqual([]);
    for (const valid of ["a1", "a_" + "9".repeat(46)]) {
      expect((await put(`${quotePath}/${valid}`, value)).status).toBe(204);
      expect(await vaultGet(db, signing, quote, valid)).toBe(value);
    }
  });

  it("rejects absent, non-string, empty, and oversized values", async () => {
    for (const input of [undefined, 123, "", "x".repeat(1025)]) {
      const rejected = await put(keyPath, input);
      expect(rejected.status).toBe(400);
      expect(await rejected.json()).toEqual({ error: expect.stringMatching(/value/i) });
    }
    expect(await vaultList(db, owner)).toEqual([]);
  });

  it("keeps plaintext out of console output and error responses throughout the key lifecycle", async () => {
    const methods = ["log", "info", "debug", "warn", "error", "trace", "dir", "dirxml", "table", "assert",
      "group", "groupCollapsed", "count", "countReset", "time", "timeEnd", "timeLog"] as const;
    const spies = methods.map(method => vi.spyOn(console, method).mockImplementation(() => {}));
    expect((await put(keyPath, value)).status).toBe(204);
    expect(await vaultGet(db, signing, owner, name)).toBe(value);
    expect((await admin.request(ownerPath, {}, signing)).status).toBe(200);

    const malformed = await admin.request(keyPath, { method: "PUT", body: value }, signing);
    expect(malformed.status).toBe(400);
    expect(await malformed.clone().text()).not.toContain(value);
    expect(await malformed.json()).toEqual({ error: expect.stringMatching(/JSON object/i) });
    vi.spyOn(db, "prepare").mockImplementationOnce(() => { throw new Error(value); });
    const failed = await put(keyPath, value);
    expect(failed.status).toBe(500);
    expect(await failed.json()).toEqual({ error: "The vault request could not be completed." });
    expect((await admin.request(keyPath, { method: "DELETE" }, signing)).status).toBe(204);
    expect(inspect(spies.map(spy => spy.mock.calls), { depth: null })).not.toContain(value);
  });
});
