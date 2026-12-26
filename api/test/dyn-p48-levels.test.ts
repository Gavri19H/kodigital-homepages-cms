import { expect, it } from "vitest";
import { publishLevel, publishStateOf } from "../src/admin/leadgen/dynamic/check/live";
import { addSite } from "./helpers/x06-a2-sqlite";
import { publishChecks } from "./helpers/publish-checks";
const p = publishChecks();
it("split levels: draft, live, paused", async () => {
  const offers = [await p.offer("Club"), await p.offer("Pass")];
  const auction = await p.save("POST", "/auctions", { quote_id: p.quote.id, auction_name: "Plans split", auction_type: "static" }, 201);
  await p.save("PUT", `/dyn/l8/auctions/${auction.public_id}/members`, { members: offers.map(o => ({ offer: o.id, share: 50 })) });
  const plans = await p.section("Plans", [{ type: "Checkout", question_id: "pay", props: { source: { auction: auction.public_id } } }]);
  await p.place([plans]);
  const level = async () => { const state = await publishStateOf(p.env.DB, p.quote.id); return (await p.rows("checkout_not_connected")).map((r: any) => publishLevel("checkout_not_connected", r.severity === "error" ? "block" : "warning", state)).join(); }; // eslint-disable-line
  const seen: string[] = [await level()];
  addSite(p.sqlite as never, "p48", "Shop", "health");
  const site = { site_id: "p48" };
  p.sqlite.prepare("INSERT INTO leadgen_site_quotes (site_id, quote_id, enabled, slug) VALUES (?, ?, 1, 'p48')").run(site.site_id, p.quote.id);
  seen.push(await level());
  p.sqlite.prepare("UPDATE leadgen_site_quotes SET enabled = 0, updated_at = '2099-01-01 00:00:00'").run();
  seen.push(await level());
  for (const name of ["stripe_secret_key", "stripe_publishable_key"]) p.sqlite.prepare("INSERT INTO leadgen_dyn_vault (owner_kind, owner_id, key_name, cipher, key_id) VALUES ('product_offer', ?, ?, 'sealed', 'k1')").run(offers[0]!.id, name);
  seen.push(await level());
  process.stdout.write("\nP48 levels " + JSON.stringify(seen) + "\n");
  expect(seen).toEqual(["block,block", "warning,warning", "block,block", "warning"]);
});
