import { afterEach, beforeEach, expect, it } from "vitest";
import type { Env } from "../src/env";
import { runCheck } from "../src/admin/leadgen/dynamic/check";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { validateOfferDoc } from "../src/public/leadgen/dynamic/l8/model";
import { InvalidProductOffer, loadProductOffer, saveProductOffer } from "../src/public/leadgen/dynamic/l8/store";
import { hasSnapshot, loadSellSnapshot } from "./helpers/sell-snapshot";
import { createDb, env as sqliteEnv, type SqliteDb } from "./helpers/x06-a2-sqlite";

// M1: the snapshot's "Walk PayPro" offer has a Black Friday sale whose three items have no coupon ID.
// Every buyer offered that price dead-ends (prepare 403 PRICE_LIST_NOT_ALLOWED). Saving it is refused with
// the product named; the walk funnel's publish check names it (block, or a warning while the funnel is live).
const walkPayPro = "lgpo_01M99E3Y6D6ZSPSMBBEJ06ZQ3E";
const walkQuote = { id: 16, public_id: "lgq_01M99DB8M0K7Y53H7NS2S9TE17", quote_name: "Walk challenge (CMS build)" };
const walkFitQuote = { id: 17, public_id: "lgq_01M9AX1KXYHGXDQWSVBRFYKE31", quote_name: "Walk-fit style (CMS build)" };
let sqlite: SqliteDb;
let env: Env;

beforeEach(() => {
  ensureDynamicRegistered();
  sqlite = createDb();
  loadSellSnapshot(sqlite);
  env = sqliteEnv(sqlite);
});
afterEach(() => sqlite.close());

const offerRow = () => sqlite.prepare("SELECT updated_at FROM leadgen_dyn_product_offers WHERE public_id = ?").get(walkPayPro);

it.skipIf(!hasSnapshot)("refuses to save the Walk PayPro offer while its sale items have no coupon ID, naming each product", async () => {
  const doc = (await loadProductOffer(env.DB, walkPayPro))!;
  const sale = doc.price_lists.findIndex(list => list.name === "Black Friday");
  expect(doc.price_lists[sale]!.items.map(item => item.provider_ref)).toEqual(["", "", ""]);
  const names = new Map(doc.products.map(product => [product.key, product.name]));
  const expected = doc.price_lists[sale]!.items.map((item, at) => ({
    path: `price_lists[${sale}].items[${at}].provider_ref`,
    message: `Enter the coupon ID for ${names.get(item.product)} in "Black Friday". Without it, buyers cannot pay this price.`,
  }));
  expect(validateOfferDoc(doc).issues.map(({ path, message }) => ({ path, message }))).toEqual(expected);
  expect(expected.map(row => row.message).join(" ")).toMatch(/4-Week.*1-Week.*12-Week/);

  const before = offerRow();
  // A real edit (an untouched Save is a no-op per the ruling; see r2-sell-minor1-offer-noop-save).
  const error = await saveProductOffer(env.DB, walkPayPro, { ...doc, name: "Walk PayPro edited" }).catch((caught: unknown) => caught);
  expect(error).toBeInstanceOf(InvalidProductOffer);
  expect(offerRow()).toEqual(before);

  // With the coupon IDs entered, the same offer saves.
  doc.price_lists[sale]!.items.forEach((item, at) => { item.provider_ref = "MT-BF-" + at; });
  expect(validateOfferDoc(doc).issues).toEqual([]);
  expect(await saveProductOffer(env.DB, walkPayPro, doc)).not.toBeNull();
});

it.skipIf(!hasSnapshot)("the walk publish check names the sale with no coupon ID: block when not live, warning while live", async () => {
  sqlite.prepare("UPDATE leadgen_site_quotes SET enabled = 0 WHERE quote_id = 16").run();
  const draft = (await runCheck(env.DB, walkQuote)).filter(finding => finding.rule === "price_list_coupon");
  expect(draft.length).toBeGreaterThan(0);
  for (const finding of draft) {
    expect(finding).toMatchObject({ level: "block", tab: "content",
      message: 'Price list "Black Friday" in Walk PayPro has no coupon ID for 4-Week, 1-Week, 12-Week: buyers offered that price cannot pay. Enter the coupon ID in the offer.' });
  }
  expect(new Set(draft.map(finding => finding.section))).toContain("lgs_01M99E0ZY56BKHT7B44JAP2DJN");

  sqlite.prepare("UPDATE leadgen_site_quotes SET enabled = 1 WHERE id = 7").run();
  const live = (await runCheck(env.DB, walkQuote)).filter(finding => finding.rule === "price_list_coupon");
  expect(live.map(finding => finding.key)).toEqual(draft.map(finding => finding.key));
  expect(new Set(live.map(finding => finding.level))).toEqual(new Set(["warning"]));
});

it.skipIf(!hasSnapshot)("walk-fit, whose Stripe offer has every coupon ID, gets no such row", async () => {
  expect((await runCheck(env.DB, walkFitQuote)).filter(finding => finding.rule === "price_list_coupon")).toEqual([]);
});
