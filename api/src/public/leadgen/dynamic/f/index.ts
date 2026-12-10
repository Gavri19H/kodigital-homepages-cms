import { vaultDeleteHandler, vaultListHandler, vaultPutHandler } from "../../../../admin/leadgen/dynamic/vault-handlers";
import { registerDynAdminRoute, registerDynOptionGroup } from "../registry";
import { hiddenOption } from "./hidden-option";
import { outlineNameOption } from "../keys/2";

export function register(): void {
  registerDynOptionGroup(hiddenOption);
  registerDynOptionGroup(outlineNameOption);
  const ownerPath = "vault/:owner_kind/:owner_id";
  const keyPath = `${ownerPath}/:key_name`;
  registerDynAdminRoute({ lane: "f", method: "PUT", path: keyPath, handler: vaultPutHandler });
  registerDynAdminRoute({ lane: "f", method: "GET", path: ownerPath, handler: vaultListHandler });
  registerDynAdminRoute({ lane: "f", method: "DELETE", path: keyPath, handler: vaultDeleteHandler });
  registerDynAdminRoute({
    lane: "f", method: "GET", path: "variables",
    handler: async c => (await import("../../../../admin/leadgen/dynamic/variables-handlers")).listVariablesHandler(c),
  });
  registerDynAdminRoute({
    lane: "f", method: "GET", path: "check/section/:id",
    handler: async c => (await import("../../../../admin/leadgen/dynamic/check")).sectionCheckHandler(c),
  });
}
