// T84. A Test offer and a marked visit are independent. Only the worker may
// issue the checkout address. Keep the whole reply even when the line breaks.
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import type { Page } from "playwright";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { closeBrowser, EDITOR, emailQuestion, FOUR_PLAN, go, HOST, startShop, text, wait, WIDTHS, type Shop } from "./helpers/dyn-t74-shop";

const app = "https://account.example.test", buyer = { id: "Buyer_A", email: "buyer@example.test" };
const listed = ["Other", buyer.id], pay = "Pay $24.99";
type Link = "ordinary" | "marked" | "forced";
type Example = { ids: string[]; link: Link; embedded?: boolean; live?: boolean; missingSecret?: boolean; cut?: boolean };
const mint = (path: string) => path.includes("paypro") && path.includes("mint");
const store = (url: URL) => /paypro/i.test(url.hostname);
const timeout = 30_000;

// Ephemeral certificate, shared only for this file. No key material in the repository.
let tls: { key: Buffer; cert: Buffer };
beforeAll(() => {
  const dir = mkdtempSync(".t84-");
  try {
    const key = dir + "/key.pem";
    const cert = execFileSync("openssl", ["req", "-newkey", "rsa:2048", "-nodes", "-x509", "-days", "1",
      "-subj", "/CN=" + HOST, "-keyout", key], { stdio: ["ignore", "pipe", "pipe"] });
    tls = { key: readFileSync(key), cert };
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
afterAll(closeBrowser);

async function arrange(shop: Shop, example: Example, secret: string) {
  const { send, env } = shop, mode = example.live ? "live" : "test";
  Object.assign(env, { CLOUDFLARE_CF_FETCH_ENABLED: "false" });
  const { id } = await send("POST", "/dyn/l8/offers", {
    name: "Shop", provider: "paypro", mode, status: "active",
    products: [{ ...FOUR_PLAN, name: "A", provider_ref: "9900001", app_plan_id: "100000000000000000000001" }],
    price_lists: [], codes: { from_link: false, items: [] },
    settings: { wallets: { apple_pay: false, google_pay: false }, currency: { code: "USD", show: "offer", rates: [] },
      labels: [], ltv: { enabled: false, cache_seconds: 0, timeout_ms: 2000 } },
    label_settings: { static: { origin: "fixture" } },
    payment_settings: { identity: "app_account", plan_source: "offer", app_api_base: app, ltv: { enabled: false },
      paypro: { delivery: example.embedded ? "iframe" : "redirect" }, test_user_ids: listed },
  });
  const path = "/dyn/l8/offers/" + id;
  const keys = { paypro_signing_key: randomUUID(), app_internal_key: randomUUID(), ...(!example.missingSecret && { paypro_secret_key: secret }) };
  for (const [slot, value] of Object.entries(keys)) await send("PUT", `/dyn/vault/product_offer/${id}/${mode}_${slot}`, { value });
  if (example.ids !== listed) {
    const saved = await send("GET", path);
    await send("PUT", path, { ...saved, payment_settings: { ...saved.payment_settings, test_user_ids: example.ids.length ? example.ids : undefined } });
  }
  const saved = await send("GET", path);
  expect(saved.mode).toBe(mode);
  expect(saved.payment_settings.test_user_ids ?? []).toEqual(example.ids);
  const quote = await shop.quote("Plans");
  const first = await shop.screen("Email", [text("intro", "Your address"), emailQuestion, go("enter")]);
  const checkout = await shop.screen("Pay", [text("details", "Payment details"), { type: "Checkout", question_id: "shop_checkout",
    props: { source: { offer: id }, mode: "buy", plans_look: "theme", price_shown: "total",
      show: { plans: true, summary: true, payment: true, guarantee: false } } }, go("next")]);
  const thanks = await shop.screen("Thanks", [text("end", "That is all."), go("done")]);
  await shop.lay(quote, first, [checkout, thanks]);
  const connectors = "/dyn/l11/quotes/" + quote.ref + "/connectors", account = randomUUID();
  await send("PUT", connectors, { v: 1, revision: (await send("GET", connectors)).revision,
    connectors: [{ id: account, name: "App", kind: "app_account", app_account: { base_url: app } }],
    plan: [{ moment: "email_given", cells: [{ key: "make", event: "", connector_id: account, op: "register",
      rules: { on_existing: "reset_password" }, fields: [{ name: "email", source: { template: "{{v:a}}", spans: { a: { var: "ready:m_email" } } } }] }] }] });
  shop.live(quote);
  return { quote, id, path };
}

interface Exchange {
  from: "browser" | "worker";
  url: URL;
  method: string;
  body: string;
  status: number;
  reply: string;
}
function recorder(example: Example) {
  const token = randomUUID(), calls: Exchange[] = [], openings: URL[] = [], charges: URL[] = [];
  const mints = () => calls.filter(c => c.from === "browser" && c.method === "POST" && mint(c.url.pathname));
  let cuts = 0, delivered = 0;
  function received(url: URL, method: string, body: string) {
    if (!url.pathname.includes("/pay/") && !mint(url.pathname)) return;
    const call: Exchange = { from: "browser", url, method, body, status: 0, reply: "" };
    calls.push(call);
    return async (status: number, bytes: Buffer) => {
      call.status = status;
      call.reply = bytes.toString();
      if (method !== "POST" || !mint(url.pathname)) return;
      if (example.embedded) await wait(3000);
      if (example.cut && !cuts && bytes.length > 1) {
        cuts++;
        return "cut" as const;
      }
      delivered++;
    };
  }
  async function outside(from: Exchange["from"], request: Request, navigation = false) {
    const url = new URL(request.url), { method } = request, body = await request.text();
    const success = (data: unknown) => Response.json({ success: true, data });
    function answer() {
      if (store(url)) {
        if (navigation) openings.push(url);
        if (method === "POST" || url.pathname.endsWith("/paid")) charges.push(url);
        return new Response("<!doctype html><p>Local checkout</p><button onclick=\"fetch('/paid',{method:'POST'})\">Pay here</button>",
          { headers: { "content-type": "text/html" } });
      }
      if (url.origin === app) {
        if (method === "OPTIONS") return new Response(null, { status: 204 });
        if (from === "browser" && method === "POST" && url.pathname === "/auth/register") return success({ user: buyer, accessToken: token });
        if (request.headers.get("authorization") !== "Bearer " + token) return Response.json({}, { status: 401 });
        if (url.pathname === "/users/checkout-opened") return success({});
        if (url.pathname === "/users/profile") return success({ user: buyer });
        if (url.pathname === "/stripe/subscription/status") return success({ isPremium: false, hasPrimarySubscription: false,
          primarySubscription: null, specialSubscription: null, pendingPayproOrder: null, payproOrderOutcomes: [], payproMonetaryReceipts: [] });
      }
      return Response.json({}, { status: 404 });
    }
    const response = answer();
    calls.push({ from, url, method, body, status: response.status, reply: await response.clone().text() });
    return response;
  }
  async function connect(page: Page) {
    await page.context().route(/^https?:\/\//, async route => {
      const req = route.request(), url = new URL(req.url());
      if (url.hostname === HOST) return route.continue();
      const response = await outside("browser", new Request(url, { method: req.method(), headers: req.headers(), body: req.postData() }), req.isNavigationRequest());
      const headers = { ...Object.fromEntries(response.headers), "access-control-allow-origin": "*",
        "access-control-allow-methods": "*", "access-control-allow-headers": "*, authorization, content-type, x-idempotency-key" };
      await route.fulfill({ status: response.status, headers, body: await response.text() });
    });
  }
  return { calls, openings, charges, mints, received, connect, outside, finished: () => cuts + delivered, cuts: () => cuts };
}

async function press(page: Page, twice: boolean) {
  const button = page.getByRole("button", { name: pay, exact: true }).filter({ visible: true });
  await button.tap({ trial: true });
  const box = (await button.boundingBox())!;
  const tap = () => page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
  await tap();
  if (twice) { await wait(80); await tap(); }
}

function addresses(reply: string): URL[] {
  const found: URL[] = [];
  try {
    JSON.parse(reply, (_, value) => {
      if (typeof value === "string" && /^https?:\/\//i.test(value)) found.push(new URL(value));
      return value;
    });
  } catch { throw new Error("Invalid checkout reply: " + reply.slice(0, 180)); }
  return found;
}

async function buy(width: number, example: Example, outcome: "refusal" | "blocked" | "open") {
  const log = recorder(example), secret = randomUUID();
  const shop = await startShop({ tls, received: log.received });
  try {
    shop.side.answer = request => log.outside("worker", request);
    const { quote, id } = await arrange(shop, example, secret);
    const marked = example.link !== "ordinary", forced = example.link === "forced";
    // With Mark on the signed lg_test token carries the force choice too.
    const link = await shop.send("POST", "/dyn/l8/test-link", { quote: quote.ref, mark: true, ...(forced && { force: id }) });
    const url = new URL(link.url);
    expect(url.searchParams.has("lg_test")).toBe(true);
    if (forced) {
      expect(link.warning).toBeUndefined();
      expect(link.explainer).toContain(id);
    }
    const visit = await shop.visitor(quote, width, log.connect, shop.site + url.pathname + (marked ? url.search : ""));
    const { page } = visit;
    await visit.typeInto("q_email", buyer.email);
    await page.locator("input:visible").first().press("Tab");
    await visit.named("Continue").tap();
    await page.getByText("Payment details", { exact: true }).filter({ visible: true }).waitFor();
    const lines = async () => (await page.locator("body").innerText()).split(/\n+/).map(s => s.trim()).filter(Boolean);
    const before = await lines();
    const failed: string[] = [];
    page.on("requestfailed", request => { if (mint(new URL(request.url()).pathname)) failed.push(request.failure()?.errorText ?? ""); });
    await press(page, !!example.embedded);
    await expect.poll(log.finished, { timeout: 9000 }).toBeGreaterThan(0);
    if (example.cut) {
      expect(log.cuts()).toBe(1);
      await expect.poll(() => failed.length, { timeout: 4000 }).toBeGreaterThan(0);
    }
    if (outcome === "open") await page.getByText("Local checkout", { exact: true }).waitFor();
    // Include late opens, retries and the response to a second tap.
    await wait(example.cut ? 3000 : 1200);
    const mints = log.mints();
    const accounts = log.calls.filter(c => c.url.origin === app && c.method !== "OPTIONS");
    expect(accounts.some(c => c.from === "browser" && c.url.pathname === "/auth/register" && c.method === "POST" &&
      c.status === 200 && JSON.parse(c.body).email === buyer.email), "registered the buyer").toBe(true);
    const profiles = accounts.filter(c => c.from === "worker" && c.url.pathname === "/users/profile");
    if (outcome !== "blocked" || example.cut) expect(profiles.length, "server verified the buyer").toBeGreaterThan(0);
    for (const c of accounts) {
      if (c.url.pathname === "/users/profile" || c.url.pathname === "/stripe/subscription/status") expect(c.status).toBe(200);
    }
    expect(mints.length).toBeGreaterThan(0);
    expect(log.finished()).toEqual(mints.length);
    if (example.embedded) expect(mints).toHaveLength(1);
    const issued = mints.flatMap(c => addresses(c.reply));
    const sent = log.calls.filter(c => store(c.url) && c.url.pathname !== "/favicon.ico");
    expect(log.charges).toEqual([]);
    if (outcome === "open") {
      expect(issued).toHaveLength(1);
      expect(log.openings).toHaveLength(1);
      expect(sent).toHaveLength(1);
      const opening = log.openings[0]!;
      expect(opening.href).toBe(issued[0]!.href);
      const query = opening.searchParams;
      expect(query.get("products[1][id]")).toBe("9900001");
      expect(query.get("x-userId")).toBe(buyer.id);
      expect(query.get("currency")).toBe("USD");
      expect(query.getAll("use-test-mode")).toEqual(example.live ? [] : ["true"]);
      expect(query.getAll("secret-key")).toEqual(example.live ? [] : [secret]);
      expect([...query.keys()].filter(k => /price|amount|total/i.test(k))).toEqual([]);
      expect(sent[0]!.body).toBe("");
      return;
    }
    expect({ issued: issued.length, openings: log.openings.length, requests: sent.length }).toEqual({ issued: 0, openings: 0, requests: 0 });
    if (outcome === "refusal") {
      for (const c of mints) {
        expect(c.status).toBeGreaterThanOrEqual(400);
        expect(c.status).toBeLessThan(500);
      }
      const added = (await lines()).filter(line => !before.includes(line));
      const reason = added.join(" ");
      if (example.embedded) {
        const messages = added.filter(line => /\btest(?:ing|ers?)?\b/i.test(line));
        expect(messages, "no repeated refusal").toEqual([...new Set(messages)]);
      }
      expect(reason).toMatch(/\btest(?:ing|ers?)?\b/i);
      expect(reason).toMatch(/\b(account|buyer|user|email|list|listed|approved|allowed|authori[sz]ed|invited|eligible|registered|enabled|tester|ID)s?\b/i);
      expect(reason).toMatch(/\b(only|not|cannot|can['’]t|isn['’]t|aren['’]t|unavailable|restricted|unlisted|ineligible|must|limited|refused|denied|blocked)\b/i);
    }
  } catch (error) {
    if (error instanceof Error) error.message += "\n" + JSON.stringify({ calls: log.calls.map(c => [c.from, c.method, c.url.pathname, c.status]),
      openings: log.openings.length, charges: log.charges.length, errors: shop.errors.slice(-3) });
    throw error;
  } finally { await shop.close(); }
}

for (const width of WIDTHS) describe("T84.1 PayPro at " + width, () => {
  it("1. Payment explains the list and the no-real-money rule after reload", async () => {
    const shop = await startShop({ tls });
    try {
      const { path } = await arrange(shop, { ids: listed, link: "marked" }, randomUUID());
      const { page } = await shop.editor(width);
      await page.goto(EDITOR + "/admin/leadgen" + path);
      await page.reload();
      const tab = page.locator('[data-insp-tab-btn="Payment" i]:visible').first();
      const field = page.locator('input[name="test_user_ids"]:visible').first();
      if (await page.locator('[data-insp-native="product-offer"]').count()) {
        await tab.click();
        if (!await field.isVisible()) await page.locator("summary:visible").filter({ hasText: /^\s*Payment settings\s*$/ }).first().click();
      }
      await field.waitFor();
      await field.scrollIntoViewIfNeeded();
      expect((await field.inputValue()).split(/[,\s]+/)).toEqual(listed);
      // The help can be inside the label, just after it, or linked by aria-describedby.
      const label = field.locator("..");
      const parts = [await label.innerText()];
      const next = label.locator("xpath=following-sibling::*[1]").filter({ visible: true });
      if (await next.count() && !await next.locator("input, select").count()) parts.push(await next.innerText());
      for (const id of (await field.getAttribute("aria-describedby") ?? "").split(/\s+/).filter(Boolean)) {
        const linked = page.locator(`[id="${id}"]:visible`);
        if (await linked.count()) parts.push(await linked.innerText());
      }
      const help = parts.join(" ").replace(/\s+/g, " ");
      expect(help).toMatch(/Test user IDs/i);
      expect(help).toMatch(/\b(only|refus\w*|reject\w*|block\w*|restrict\w*|cannot|can['’]t|must|denied|limited)\b/i);
      expect(help).toMatch(/\b(no|never|without|not|doesn['’]t|won['’]t|cannot|can['’]t)\b.{0,65}\b(real|money|charge\w*)\b/i);
    } finally { await shop.close(); }
  }, timeout);

  for (const link of ["ordinary", "marked"] as const) {
    for (const ids of [["Other"], [], ["buyer_a"]]) {
      it(`2. ${link}, list "${ids}" refuses with a reason`, () => buy(width, { ids, link }, "refusal"), timeout);
    }
    it(`4. ${link}, listed opens exactly one Test checkout`, () => buy(width, { ids: listed, link }, "open"), timeout);
  }
  it("3. embedded, two taps and a three-second reply give one refusal", () =>
    buy(width, { ids: ["Other"], link: "marked", embedded: true }, "refusal"), timeout);
  it("5a. forcing Shop blocks checkout even with the keys", () => buy(width, { ids: listed, link: "forced" }, "blocked"), timeout);
  it("5b. no Test or shared secret blocks checkout with signing intact", () =>
    buy(width, { ids: listed, link: "marked", missingSecret: true }, "blocked"), timeout);
  it("6. ordinary Live checkout omits both Test fields", () => buy(width, { ids: [], link: "ordinary", live: true }, "open"), timeout);
  it("7. even the complete reply behind a one-byte cut issues no address", () =>
    buy(width, { ids: ["Other"], link: "marked", cut: true }, "blocked"), timeout);
});
