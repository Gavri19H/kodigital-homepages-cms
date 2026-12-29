import type { Env } from "../env";
import { resolveOfferApiToken, sealOfferApiToken, type OfferApiTokenVaultColumns } from "./offer-api-token";

const OWNER_KINDS = ["product_offer", "connector", "quote"] as const;
const KEY_NAME = /^[a-z][a-z0-9_]{1,47}$/;
const MISSING_KEY = "The vault encryption key is missing in this environment.";

export interface VaultOwner {
  kind: (typeof OWNER_KINDS)[number];
  id: string;
}

interface VaultKeyInfo {
  name: string;
  last4: string | null;
  updated_at: string;
}

export class VaultError extends Error {
  constructor(readonly status: 400 | 500 | 503, message: string) {
    super(message);
  }
}

export function assertVaultOwner(owner: { kind?: string; id?: string }): asserts owner is VaultOwner {
  if (!OWNER_KINDS.some(kind => kind === owner.kind)) {
    throw new VaultError(400, "Choose a product offer, connector, or quote as the vault owner.");
  }
  if (typeof owner.id !== "string" || owner.id.trim() === "") {
    throw new VaultError(400, "An owner ID is required.");
  }
}

function validateEntry(owner: VaultOwner, name: string): void {
  assertVaultOwner(owner);
  if (typeof name !== "string" || !KEY_NAME.test(name)) {
    throw new VaultError(400, "Use 2 to 48 lowercase letters, digits, or underscores for the key name. Start with a letter.");
  }
}

export async function vaultPut(db: D1Database, env: Env, owner: VaultOwner, name: string, plaintext: string): Promise<void> {
  validateEntry(owner, name);
  if (typeof plaintext !== "string" || plaintext.length === 0) {
    throw new VaultError(400, "Enter a non-empty key value.");
  }
  const sealed = await sealOfferApiToken(env, plaintext, 8192, 12288);
  if (!sealed.ok) {
    if (sealed.code === "key_missing") throw new VaultError(503, MISSING_KEY);
    throw new VaultError(400, "The key value is too long to store.");
  }

  const characters = Array.from(plaintext);
  const last4 = characters.length >= 12 ? characters.slice(-4).join("") : null;
  await db.prepare(`INSERT INTO leadgen_dyn_vault (owner_kind, owner_id, key_name, cipher, key_id, last4)
    VALUES (?, ?, ?, ?, ?, ?)
    ON CONFLICT (owner_kind, owner_id, key_name) DO UPDATE SET
      cipher = excluded.cipher, key_id = excluded.key_id, last4 = excluded.last4, updated_at = excluded.updated_at`)
    .bind(owner.kind, owner.id, name, sealed.cipher, sealed.keyId, last4)
    .run();
}

export async function vaultGet(db: D1Database, env: Env, owner: VaultOwner, name: string): Promise<string | undefined> {
  validateEntry(owner, name);
  const row = await db.prepare(`SELECT cipher AS api_token_cipher, key_id AS api_token_key_id FROM leadgen_dyn_vault
    WHERE owner_kind = ? AND owner_id = ? AND key_name = ?`)
    .bind(owner.kind, owner.id, name)
    .first<OfferApiTokenVaultColumns>();
  if (row === null) return undefined;

  const result = await resolveOfferApiToken(env, row);
  if (result.kind === "stored") return result.value;
  if (result.kind === "failed" && result.code === "key_missing") throw new VaultError(503, MISSING_KEY);
  throw new VaultError(500, "The stored key could not be decrypted. Enter it again.");
}

export async function vaultList(db: D1Database, owner: VaultOwner): Promise<VaultKeyInfo[]> {
  assertVaultOwner(owner);
  const { results } = await db.prepare(`SELECT key_name AS name, last4, updated_at FROM leadgen_dyn_vault
    WHERE owner_kind = ? AND owner_id = ? ORDER BY key_name`)
    .bind(owner.kind, owner.id)
    .all<VaultKeyInfo>();
  return results;
}

export async function vaultDelete(db: D1Database, owner: VaultOwner, name: string): Promise<void> {
  validateEntry(owner, name);
  await db.prepare("DELETE FROM leadgen_dyn_vault WHERE owner_kind = ? AND owner_id = ? AND key_name = ?")
    .bind(owner.kind, owner.id, name)
    .run();
}

// RULING C-32: an offer's key for one mode ("<mode>_<shared name>", l8/model.ts productOfferModeKeyName), else its
// shared key. Every checkout and editor reader of a product offer's key goes through these, so an offer without a
// mode key reads exactly what it read before (one extra local lookup, no other change).
export type ProductOfferKeyMode = "test" | "live";

export function productOfferModeKey(shared: string, mode: ProductOfferKeyMode): string {
  return `${mode}_${shared}`;
}

export async function productOfferKeyGet(
  db: D1Database, env: Env, offerId: string, shared: string, mode: ProductOfferKeyMode,
): Promise<string | undefined> {
  const owner: VaultOwner = { kind: "product_offer", id: offerId };
  const own = await vaultGet(db, env, owner, productOfferModeKey(shared, mode));
  return own ?? vaultGet(db, env, owner, shared);
}

/** Whether a vault listing holds the key a mode reads (its own key or the shared one). */
export function productOfferKeyListed(names: ReadonlySet<string>, shared: string, mode: ProductOfferKeyMode): boolean {
  return names.has(productOfferModeKey(shared, mode)) || names.has(shared);
}

/** The sealed value a mode reads, unopened (its own key's cipher, else the shared key's), for fingerprints. */
export async function productOfferKeyCipher(
  db: D1Database, offerId: string, shared: string, mode: ProductOfferKeyMode,
): Promise<string | null> {
  for (const name of [productOfferModeKey(shared, mode), shared]) {
    const row = await db.prepare(`SELECT cipher FROM leadgen_dyn_vault WHERE owner_kind = 'product_offer' AND owner_id = ? AND key_name = ?`)
      .bind(offerId, name).first<{ cipher: string }>();
    if (row) return row.cipher;
  }
  return null;
}
