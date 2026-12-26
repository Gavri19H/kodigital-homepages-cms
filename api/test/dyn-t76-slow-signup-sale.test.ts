import { afterAll, describe, expect, it, vi } from "vitest";
import { setTimeout as wait } from "node:timers/promises";
import { checkTicket } from "../src/public/leadgen/dynamic/l10/server/offer";
import { closeBrowser, openShop, type Kit, type Shop, type Setup } from "./helpers/t07-checkout";
import { markNewerEngine } from "./helpers/dyn-look-engine-marker";

const failed = "Registration failed. Please try again.";
const refused = "We couldn't load this plan's price, so nothing was charged. Please try again.";
const coupon = "FIXTURE_SALE";
const full = "$24.99", sale = "$12.49";
const now = () => performance.now();
const intent = "/lg/dyn/pay/stripe/intent", prepare = "/lg/dyn/pay/prepare";
afterAll(closeBrowser, 30_000);

describe.each([390, 1280])("T76 at %i", width => {
  const visit = (scenario: Scenario, check: (v: Visit) => Promise<void>) => run(width, scenario, check);

  describe("T76.1 new account", () => {
    it("1 waits on Pay without asking for sign-in at nine seconds", async () => {
      await visit("hold", async v => {
        await v.atSecond(9);
        await v.waiting();
        v.registrations(1);
        v.unpaid();
      });
    }, 30_000);

    it("2 accepts the registration at twelve seconds", async () => {
      await visit("slow", async v => {
        await v.ready(full);
        v.registrations(1);
        v.unpaid();
      });
    }, 35_000);

    it("3 double tap after twelve seconds buys once and reaches Thanks", async () => {
      await visit("slow", async v => {
        await v.ready(full);
        await v.pressTwice();
        await v.paid(2499);
        v.registrations(1);
      });
    }, 45_000);

    it("4 returns to Email with the field error at fifteen seconds", async () => {
      await visit("hold", async v => {
        await v.timeout();
        v.unpaid();
      });
    }, 35_000);

    it("5 Continue retries the unchanged email once and opens payment", async () => {
      await visit("hold", async v => {
        await v.timeout();
        await v.retry();
        await v.ready(full);
        v.registrations(2);
        v.unpaid();
      });
    }, 45_000);
  });

  describe("T76.2 noon UTC", () => {
    it("1 shows the sale on the plan, total and Pay button", async () => {
      await visit("sale", async v => {
        await v.ready(sale);
        v.unpaid();
      });
    }, 25_000);

    it("2 pays the sale price before noon", async () => {
      await visit("sale", async v => {
        await v.ready(sale);
        await v.press();
        await v.paid(1249);
      });
    }, 30_000);

    it("3 intent reaches the worker at noon and needs a fresh press at full price", async () => {
      await visit("sale", async v => {
        await v.crossNoon();
        await v.requote();
      });
    }, 30_000);

    it("4 the fresh press buys once without a coupon", async () => {
      await visit("sale", async v => {
        await v.crossNoon();
        await v.requote();
        await v.press();
        await v.paid(2499);
      });
    }, 40_000);

    it("5 double tap at 12:00:05 with the browser still showing the sale", async () => {
      await visit("sale", async v => {
        await v.ready(sale);
        v.server(5000);
        await v.pressTwice();
        await v.requote(true);
      });
    }, 30_000);

    it("6 prepare reaches the worker at 12:00:05", async () => {
      await visit("prepare", async v => {
        await v.requote(true);
      });
    }, 30_000);

    it("7 the server waits for the app profile across noon", async () => {
      await visit("sale", async v => {
        await v.ready(sale);
        await v.slowProfile();
        await v.requote();
      });
    }, 30_000);

    it("8 same tab reload after noon returns to the full price", async () => {
      await visit("sale", async v => {
        await v.ready(sale);
        await v.reloadAfterNoon();
        await v.ready(full);
        v.unpaid();
      });
    }, 35_000);
  });
});

type Scenario = "hold" | "slow" | "sale" | "prepare";
type Visit = ReturnType<typeof controls>;
type Entry = {
  from: "browser" | "server"; path: string; method: string; body: string;
  status?: number; reply?: string;
};
function gate() {
  let release!: () => void;
  const waiting = new Promise<void>(resolve => { release = resolve; });
  return { waiting, release };
}

let serial = 0;
async function run(width: number, scenario: Scenario, check: (v: Visit) => Promise<void>) {
  const state = fixture(scenario);
  let shop: Shop | undefined;
  try {
    vi.stubEnv("CLOUDFLARE_CF_FETCH_ENABLED", "false");
    if (state.sale) state.server(-60_000);
    shop = await openShop({ ...state.setup, width });
    const v = controls(shop, state);
    await v.enter();
    await check(v);
    if (state.sale) {
      for (const x of state.log.filter(x => x.path === intent || x.path === prepare)) {
        expect(x.body).not.toMatch(/"(?:starts?_?at|ends?_?at|sale_?(?:start|end)\w*)"\s*:/i);
        expect(x.body).not.toContain(new Date(state.noon).toISOString().slice(0, 16));
        expect(x.body).not.toContain(String(state.noon / 1000));
      }
    }
  } catch (error) {
    const text = await shop?.page.locator("body").innerText().catch(() => "");
    throw new Error(String(error) + "\n" + text?.slice(-600) + "\n" + state.log.map(x =>
      x.from + " " + x.method + " " + x.path + " " + (x.status ?? "pending")).join("\n") + "\n" + shop?.side.calls.join(", "), { cause: error });
  } finally {
    state.abandon.release();
    state.tapped.release();
    try { await shop?.close(); } finally {
      vi.useRealTimers();
      vi.unstubAllEnvs();
    }
  }
}

function fixture(scenario: Scenario) {
  const timedSale = scenario === "sale" || scenario === "prepare";
  const noon = new Date().setUTCHours(12, 0, 0, 0);
  // Only move the worker's Date. Browser timers and elapsed sign-up time run in real time.
  const server = (offset: number) => { vi.setSystemTime(noon + offset); };
  const buyer = { id: String(++serial).padStart(24, "0"), email: "signup-" + crypto.randomUUID() + "@example.com",
    token: crypto.randomUUID() };
  const abandon = gate(), tapped = gate();
  const log: Entry[] = [], attempts: { at: number; email: string }[] = [];
  const pending = new Map<Request, Entry>();
  const state = {
    scenario, sale: timedSale, server, noon, buyer, log, attempts, abandon, tapped,
    retry: false, double: false, confirms: 0, pending,
    hold: scenario === "prepare" ? prepare : "", profile: false, crossed: "",
    env: undefined as Kit["env"] | undefined, list: "", offer: "",
  };
  const screen = (name: string, part?: unknown) => [
    { type: "TextBlock", question_id: "line_" + name.toLowerCase(), props: { role: "body", text: name + " screen" } },
    ...(part ? [part] : []),
    { type: "ContinueButton", question_id: "next_" + name.toLowerCase(), props: { label: "Continue" } },
  ];
  const price = { regular: 2499 };
  const setup: Setup = {
    typed: price, charged: price, source: "offer",
    ...(timedSale && { sale: { typed: 1249, off: 1250, endsAt: new Date(noon).toISOString() } }),
    async before(page) {
      if (timedSale) await page.clock.setFixedTime(noon - 60_000);
      await page.addInitScript("window.__standInCardInput = true");
    },
    async arrange({ env, sqlite, quote, card, side, ok }) {
      side.reportPaidSubscription = false;
      await markNewerEngine(sqlite);
      const path = "/dyn/l11/quotes/" + quote.public_id + "/connectors";
      const id = crypto.randomUUID(), { revision } = await ok("GET", path);
      await ok("PUT", path, { v: 1, revision, connectors: [
        { id, kind: "app_account", name: "App", app_account: { base_url: side.home } },
      ], plan: [{ moment: "email_given", cells: [{ key: "signup", connector_id: id, op: "register", event: "", rules: {},
        fields: [{ name: "email", source: { template: "{{v:a}}", spans: { a: { var: "ready:m_email" } } } }] }] }] });
      if (timedSale) {
        const [list] = (await ok("GET", "/dyn/l8/offers/" + card)).price_lists;
        expect(list.name).toBe("Sale");
        expect(Date.parse(list.ends_at)).toBe(noon);
        state.env = env;
        state.offer = card;
        state.list = list.id;
      }
    },
    checkout: {
      single: true, paypro: false, opened() {},
      sections(offer) {
        return {
          welcome: screen("Email", { type: "EmailInputQuestion", question_id: "q_email", question_key: "email",
            internal_field: "email", answer_type: "string", required: true, props: { label: "Email" } }),
          checkout: [{ name: "Pay", components: screen("Pay", { type: "Checkout", question_id: "buy", props: {
            mode: "buy", source: { offer }, plans_look: "theme", price_shown: "total",
            show: { plans: true, summary: true, payment: true, guarantee: false } } }) }],
          thanks: screen("Thanks"),
        };
      },
      registration: { buyer, async register(req) {
        const at = now();
        const x: Entry = { from: "browser", method: req.method, path: new URL(req.url).pathname, body: await req.text() };
        log.push(x);
        attempts.push({ at, email: JSON.parse(x.body).email });
        if (scenario === "hold" && !state.retry) {
          await abandon.waiting;
          x.status = 503;
          return Response.json({ success: false }, { status: 503 });
        }
        if (scenario === "slow") await wait(Math.ceil(12_000 - (now() - at)));
        x.status = 200;
        x.reply = JSON.stringify({ success: true, data: { accessToken: buyer.token, user: { id: buyer.id, email: buyer.email } } });
        return new Response(x.reply);
      } },
      async intercept(req) {
        const path = new URL(req.url).pathname;
        if (!path.includes("/pay/")) return;
        const entry: Entry = { from: "browser", path, method: req.method, body: await req.clone().text() };
        log.push(entry);
        pending.set(req, entry);
        // T07 calls this hook after receiving the body, before invoking worker.fetch.
        if (state.hold === path) {
          state.hold = "";
          server(path === prepare ? 5000 : 0);
          state.crossed = path;
        }
        if (state.double && path === intent) await tapped.waiting;
      },
      async reply(_path, status, bytes, request) {
        const entry = pending.get(request);
        if (entry) {
          pending.delete(request);
          entry.status = status;
          entry.reply = bytes.toString();
        }
      },
      async partner(req, res, from) {
        const path = new URL(req.url).pathname;
        const x: Entry = { from, method: req.method, path, body: await req.text() };
        log.push(x);
        if (state.profile && from === "server" && path === "/users/profile" && req.method === "GET"
            && log.some(entry => entry.path === intent && !entry.status)) {
          state.profile = false;
          await wait(2000);
          server(1000);
          state.crossed = "profile";
        }
        x.status = res.status;
        x.reply = await res.text();
      },
      confirm(side, secret) {
        state.confirms++;
        const result = side.browser("pay", secret, false);
        log.push({ from: "browser", method: "Stripe.js", path: "confirm", body: secret, reply: JSON.stringify(result),
          status: result.error ? 400 : 200 });
        return result;
      },
    },
  };
  return Object.assign(state, { setup });
}

function controls({ page, side }: Shop, s: ReturnType<typeof fixture>) {
  const email = page.locator("input[data-lg-field=email]:visible, input[type=email]:visible").first();
  const next = page.getByRole("button", { name: "Continue", exact: true }).first();
  const pay = page.locator(".lg-dyn-pay-submit:visible:enabled");
  const card = page.getByLabel("Test card", { exact: true });
  const onPay = page.getByText("Pay screen", { exact: true }).filter({ visible: true });
  const thanks = page.getByText("Thanks screen", { exact: true });
  const error = page.locator("[data-lg-error-for=email]:visible");
  const refusal = page.getByText(refused, { exact: true }).filter({ visible: true });
  const elapsed = () => now() - s.attempts[0]!.at;
  const atSecond = (n: number) => wait(Math.max(0, 1000 * n - elapsed()));
  function registrations(n: number) {
    expect(s.attempts.map(a => a.email)).toEqual(Array(n).fill(s.buyer.email));
  }
  async function enter() {
    await page.locator('#lg-funnel-root[data-lg-ready="1"]').waitFor({ state: "attached" });
    await email.pressSequentially(s.buyer.email, { delay: 12 });
    await email.press("Tab");
    await next.tap();
    await expect.poll(() => s.attempts[0]?.email, { timeout: 5000 }).toBe(s.buyer.email);
  }
  async function waiting() {
    expect(await onPay.isVisible()).toBe(true);
    expect(await pay.count()).toBe(0);
    expect(await page.getByRole("button", { name: /^pay\b/i, disabled: false }).count()).toBe(0);
    expect(await page.locator("body").innerText()).not.toMatch(/sign[ -]?in|log[ -]?in|registration failed/i);
  }
  async function timeout() {
    await atSecond(14.6);
    expect(await error.isVisible()).toBe(false);
    expect(await onPay.isVisible()).toBe(true);
    await error.waitFor({ timeout: 1500 });
    expect((await error.innerText()).trim()).toBe(failed);
    expect(elapsed()).toBeLessThan(16_000);
    expect(await email.inputValue()).toBe(s.buyer.email);
    expect(await onPay.isVisible()).toBe(false);
    expect(await page.getByText("Email screen", { exact: true }).isVisible()).toBe(true);
    const field = (await email.boundingBox())!, message = (await error.boundingBox())!;
    expect(Math.abs(field.y - message.y)).toBeLessThan(field.height + 80);
    registrations(1);
  }
  async function ready(amount: string) {
    if (s.scenario === "slow") {
      await atSecond(12);
      await expect.poll(() => s.log.find(x => x.path === "/auth/register")?.status).toBe(200);
    }
    await pay.waitFor({ timeout: 6000 });
    if (!s.sale) {
      await card.waitFor({ timeout: 3000 });
      expect(await card.isEditable()).toBe(true);
    }
    expect(await onPay.isVisible()).toBe(true);
    expect((await pay.innerText()).trim()).toBe("Pay " + amount);
    if (s.sale) {
      const price = page.locator("[data-l9-plan]:visible [data-l9-price]:visible");
      const today = page.locator("[data-l9-total]:visible");
      expect((await price.innerText()).trim()).toBe(amount);
      expect((await today.locator("[data-l9-label]:visible").innerText()).trim()).toMatch(/^Total today:?$/);
      expect((await today.locator("[data-l9-amount]:visible").innerText()).trim()).toBe(amount);
    }
    await pay.tap({ trial: true });
  }
  async function press() {
    await card.fill("4242 4242 4242 4242");
    await pay.tap();
  }
  async function pressTwice() {
    await card.fill("4242 4242 4242 4242");
    await pay.tap({ trial: true });
    const box = (await pay.boundingBox())!;
    const tap = () => page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
    s.double = true;
    await tap();
    await wait(80);
    await tap();
    s.tapped.release();
  }
  function confirmations() {
    // Count even rejected/repeated confirmations of the same intent.
    return s.confirms + s.log.filter(x => x.from === "server" && x.method === "POST" &&
      (/\/(confirm|pay)$/.test(x.path) || new URLSearchParams(x.body).get("confirm") === "true")).length;
  }
  function unpaid() {
    expect(confirmations()).toBe(0);
    expect(side.charges).toEqual([]);
  }
  async function settle() {
    await expect.poll(() => s.pending.size, { timeout: 5000 }).toBe(0);
    await wait(500);
    expect(s.pending.size).toBe(0);
  }
  async function paid(cents: number) {
    if (s.sale) await expect.poll(() => side.charges.length, { timeout: 8000 }).toBeGreaterThan(0);
    else await thanks.waitFor();
    await settle();
    expect(confirmations()).toBe(1);
    expect(side.charges).toEqual([{ way: "card", cents, currency: "usd" }]);
    const subscriptions = s.log.filter(x => x.path === "/v1/subscriptions" && x.method === "POST");
    expect(side.paidSubscriptions).toHaveLength(1);
    const paidId = side.paidSubscriptions[0]?.id;
    const creation = subscriptions.find(x => x.reply && JSON.parse(x.reply).id === paidId);
    expect(creation, "creation of the paid subscription").toBeDefined();
    const form = new URLSearchParams(creation!.body);
    expect(form.get("discounts[0][coupon]") ?? form.get("coupon")).toBe(cents === 1249 ? coupon : null);
  }
  async function crossNoon() {
    await ready(sale);
    s.server(-1000);
    s.hold = intent;
    await press();
  }
  async function slowProfile() {
    s.server(-1000);
    s.profile = true;
    await press();
  }
  async function requote(either = false) {
    const path = s.scenario === "prepare" ? prepare : intent;
    await expect.poll(() => s.log.some(x => x.path === path && x.status), { timeout: 6500 }).toBe(true);
    const request = s.log.find(x => x.path === path)!;
    const body = JSON.parse(request.body);
    expect(body.offer_id).toBe(s.offer);
    expect(body.price_list_id).toBe(s.list);
    const ticket = await checkTicket(s.env!, body);
    expect(ticket.t).toBe(true);
    expect(ticket.pl).toContain(s.list);
    if (s.double || path === prepare) expect(Date.now()).toBe(s.noon + 5000);
    else if (s.crossed === "profile") expect(Date.now()).toBe(s.noon + 1000);
    else {
      expect(s.crossed).toBe(intent);
      expect(Date.now()).toBe(s.noon);
    }
    await settle();
    unpaid();
    expect(await page.evaluate(() => Date.now())).toBeLessThan(s.noon);
    const fresh = page.getByRole("button", { name: "Pay " + full, exact: true, disabled: false });
    await (either ? fresh.or(refusal).first() : fresh).waitFor({ timeout: 4500 });
    if (!either || !await refusal.isVisible()) await ready(full);
    unpaid();
  }
  async function reloadAfterNoon() {
    s.server(5000);
    await page.clock.setFixedTime(s.noon + 5000);
    await page.reload();
    await page.locator('#lg-funnel-root[data-lg-ready="1"]').waitFor({ state: "attached" });
    await email.or(onPay).first().waitFor();
    if (await email.isVisible()) {
      if (!await email.inputValue()) await email.fill(s.buyer.email);
      await next.tap();
    }
  }
  return { enter, atSecond, waiting, timeout, retry: async () => { s.retry = true; await next.tap(); },
    ready, press, pressTwice, paid, unpaid, crossNoon, requote, slowProfile, reloadAfterNoon, registrations, server: s.server };
}
