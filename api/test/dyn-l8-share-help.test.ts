// R7-429 "say how offers are split by percentage": the line stands beside the shares, in both auction editors.
import { afterEach, beforeEach, expect, it } from "vitest";
import { mintPublicId } from "../src/leadgen/ids";
import { __resetDynamicRegistryForTests } from "../src/public/leadgen/dynamic/registry";
import { miniDocument } from "./helpers/mini-dom";
import { createDb, page, type SqliteDb } from "./helpers/x06-a2-sqlite";

const id = mintPublicId("auction");
let db: SqliteDb;
beforeEach(() => {
  __resetDynamicRegistryForTests();
  db = createDb();
  db.prepare("INSERT INTO leadgen_auctions (public_id, auction_name, auction_type) VALUES (?, 'Plans', 'static')").run(id);
});
afterEach(() => { db.close(); __resetDynamicRegistryForTests(); });

it.each([
  ["product offers", `/admin/leadgen/dyn/l8/auctions/${id}`, "#l8-members-form"],
  ["offers in a Bucket", `/admin/leadgen/auction/${id}/edit`, "#lg-bk-form"],
])("tells how to split %s by percentage beside the shares", async (_what, path, form) => {
  const editor = miniDocument(await page(db, path)).querySelector(form)!;
  // T40 shortened the explanation beside the product split. The Bucket keeps its own wording.
  const split = form === "#l8-members-form"
    ? "Share % splits the visitors. Each keeps the same offer until the shares change."
    : "by percentage, give each offer its own share";
  expect(editor.querySelectorAll(".form-help").filter(node => node.textContent.includes(split))).toHaveLength(1);
});
