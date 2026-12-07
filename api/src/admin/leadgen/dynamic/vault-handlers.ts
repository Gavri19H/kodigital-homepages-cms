import { assertVaultOwner, vaultDelete, VaultError, vaultList, vaultPut, type VaultOwner } from "../../../leadgen/dyn-vault";
import type { AdminContext } from "../offers-handlers";

function requestOwner(c: AdminContext): VaultOwner {
  const owner = { kind: c.req.param("owner_kind"), id: c.req.param("owner_id") };
  assertVaultOwner(owner);
  return owner;
}

function vaultErrorResponse(c: AdminContext, error: unknown): Response {
  if (error instanceof VaultError) return c.json({ error: error.message }, error.status);
  return c.json({ error: "The vault request could not be completed." }, 500);
}

export async function vaultPutHandler(c: AdminContext): Promise<Response> {
  try {
    const owner = requestOwner(c);
    // JSON parser errors can include part of the pasted key.
    const body = await c.req.json<unknown>().catch(() => null);
    if (body === null || typeof body !== "object" || !("value" in body) || typeof body.value !== "string") {
      return c.json({ error: "Send a JSON object with a string in the value field." }, 400);
    }
    await vaultPut(c.env.DB, c.env, owner, c.req.param("key_name") ?? "", body.value);
    return c.body(null, 204);
  } catch (error) {
    return vaultErrorResponse(c, error);
  }
}

export async function vaultListHandler(c: AdminContext): Promise<Response> {
  try {
    return c.json(await vaultList(c.env.DB, requestOwner(c)));
  } catch (error) {
    return vaultErrorResponse(c, error);
  }
}

export async function vaultDeleteHandler(c: AdminContext): Promise<Response> {
  try {
    await vaultDelete(c.env.DB, requestOwner(c), c.req.param("key_name") ?? "");
    return c.body(null, 204);
  } catch (error) {
    return vaultErrorResponse(c, error);
  }
}
