import { expect, it, onTestFinished } from "vitest";
import { paymentErrorKey, paymentText, paymentTextDefaults, type PaymentTextKey } from "../src/public/leadgen/dynamic/l10/shared/texts";
import { LG_DYN_PACKS } from "../src/public/leadgen/dynamic/packs.generated";
import { leadgenPublicRouter } from "../src/public/leadgen/runtime-routes";
import { addSite, createDb, env as sqliteEnv } from "./helpers/x06-a2-sqlite";

it("lets a copied quote override every payment label independently of the English defaults", () => {
  for (const key of Object.keys(paymentTextDefaults) as PaymentTextKey[]) {
    expect(paymentText()(key)).toBe(paymentTextDefaults[key]);
    expect(paymentText({ [key]: "続ける" })(key)).toBe("続ける");
  }
  expect(paymentText({ paypro_hold_order: "Pedido {order}, referencia {order}" })("paypro_hold_order", { order: "$&" }))
    .toBe("Pedido $&, referencia $&");
  expect(paymentText({ revised_total: "Importe actualizado" })("revised_total", { total: "¥1,812" })).toBe("Importe actualizado ¥1,812");
  expect(paymentErrorKey("RATE_LIMIT_EXCEEDED", "technical")).toBe("rate_limited");
  expect(paymentErrorKey("toString", "technical")).toBe("technical");
});

it("serves the hashed checkout UI pack advertised by a real prepare error", async () => {
  const db = createDb();
  onTestFinished(() => db.close());
  addSite(db, "checkout", "Checkout", "health");
  db.prepare("INSERT INTO domains (site_id, hostname, kind, is_primary, status) VALUES (?, ?, ?, ?, ?)").run(
    "checkout", "checkout.example", "canonical", 1, "active",
  );
  const env = { ...sqliteEnv(db), LEADGEN_CONFIG_SIGNING_KEY: "test-only-key" };
  const origin = "https://checkout.example";
  const response = await leadgenPublicRouter.request(origin + "/lg/dyn/pay/prepare", {
    method: "POST", body: "{}", headers: { "Content-Type": "application/json", Origin: origin },
  }, env);
  expect(response.status).toBe(400);
  expect(await response.json()).toMatchObject({ error: { code: "VALIDATION_BODY" } });
  for (const [header, name] of [["X-Lg-Checkout-Pack", "l10-checkout"], ["X-Lg-Form-Pack", "l10-form"]] as const) {
    const url = response.headers.get(header);
    const pack = LG_DYN_PACKS[name]!;
    expect(url).toBe("/lg/runtime/dyn/" + pack.file);
    const asset = await leadgenPublicRouter.request(origin + url, {}, env);
    expect(asset.status).toBe(200);
    expect(await asset.text()).toBe(pack.js);
  }
});
