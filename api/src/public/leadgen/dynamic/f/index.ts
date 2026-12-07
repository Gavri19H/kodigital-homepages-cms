import { vaultDeleteHandler, vaultListHandler, vaultPutHandler } from "../../../../admin/leadgen/dynamic/vault-handlers";
import { registerDynAdminRoute } from "../registry";

export function register(): void {
  const ownerPath = "vault/:owner_kind/:owner_id";
  const keyPath = `${ownerPath}/:key_name`;
  registerDynAdminRoute({ lane: "f", method: "PUT", path: keyPath, handler: vaultPutHandler });
  registerDynAdminRoute({ lane: "f", method: "GET", path: ownerPath, handler: vaultListHandler });
  registerDynAdminRoute({ lane: "f", method: "DELETE", path: keyPath, handler: vaultDeleteHandler });
  registerDynAdminRoute({
    lane: "f", method: "GET", path: "variables",
    handler: async c => (await import("../../../../admin/leadgen/dynamic/variables-handlers")).listVariablesHandler(c),
  });
}
