import type { Page, Request as BrowserRequest } from "playwright";
import { afterAll, describe, expect, it } from "vitest";
import { closeBrowser, openShop, type Setup } from "./helpers/t07-checkout";

afterAll(closeBrowser, 30_000);

const pay = "Pay $24.99";
const pricingError = "Prices could not load. Please try again.";
const registrationError = "Registration failed. Please try again.";
const shopError = "We couldn't open secure checkout. Please try again.";
const taking = "Taking you to secure checkout...";
const seconds = "This takes a few seconds";
const button = (page: Page, name: string | RegExp) => page.getByRole("button", { name, exact: true });
const words = (page: Page, text: string) => page.getByText(text, { exact: true }).filter({ visible: true });
const emailBox = (page: Page) => page.locator("input:visible").first();
const wait = (ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms));
const soon = { timeout: 5000, interval: 50 };

function gate() {
  let release!: () => void;
  const pending = new Promise<void>(done => { release = done; });
  return { pending, release };
}

function catalogue(request: BrowserRequest) {
  const url = new URL(request.url());
  if (request.method() !== "POST" || url.pathname !== "/lg/dyn/l8/offer" || url.searchParams.get("reached") === "1") return false;
  const body = request.postData() ?? "";
  return !(/"reached"\s*:\s*(?:"1"|1\b)/.test(body) || new URLSearchParams(body).get("reached") === "1");
}

type Scenario = {
  prices?: "hold" | "fail four";
  registration?: "slow" | "fail";
  shop?: "redirect" | "embedded" | "lose reply";
  reduced?: boolean;
  stay?: boolean;
};
type Exchange = { path: string; request: string; status: number; reply: string };
let sequence = 0;

const sections: NonNullable<Setup["checkout"]>["sections"] = offer => {
  const section = (id: string, text: string, part?: unknown) => [
    { type: "TextBlock", question_id: id + "_line", props: { role: "body", text } },
    ...(part ? [part] : []),
    { type: "ContinueButton", question_id: id + "_next", props: { label: "Continue" } },
  ];
  return {
    welcome: section("welcome", "Your address", {
      type: "EmailInputQuestion", question_id: "shop_email", question_key: "email", internal_field: "email",
      answer_type: "string", required: true, props: { label: "Email" },
    }),
    checkout: [{ name: "Pay", components: section("payment", "Payment details", {
      type: "Checkout", question_id: "shop_checkout", props: {
        source: { offer }, mode: "buy", plans_look: "theme", price_shown: "total",
        show: { plans: true, summary: true, payment: true, guarantee: false },
      },
    }) }],
    thanks: section("thanks", "Thanks"),
  };
};

async function visit(width: number, scenario: Scenario) {
  const serial = ++sequence;
  const email = `buyer${serial}@example.com`;
  const id = "49" + String(serial).padStart(22, "0");
  const token = "fixture-buyer-" + serial;
  const prices = Array.from({ length: 5 }, gate), shopPage = gate(), closing = gate();
  const exchanges: Exchange[] = [], openings: string[] = [];
  const received: number[] = [], requests: string[] = [];
  const registrations: { start: number; email: string; end?: number }[] = [];
  const answers: number[] = [];
  const price = { regular: 2499 };
  let lost = 0;
  const shop = await openShop({
    typed: price, charged: price, width, source: "offer", payproOpens: !!scenario.shop,
    checkout: {
      single: true, paypro: !!scenario.shop, sections,
      registration: {
        buyer: { id, email, token },
        delivery: scenario.shop === "embedded" ? "iframe" : "redirect",
        async register(request) {
          const body = await request.text();
          const call: typeof registrations[number] = { start: Date.now(), email: JSON.parse(body).email };
          registrations.push(call);
          if (scenario.registration) {
            const delay = gate();
            const timer = setTimeout(delay.release, 5000);
            await Promise.race([delay.pending, closing.pending]);
            clearTimeout(timer);
          }
          const failed = scenario.registration === "fail";
          const response = failed ? Response.json({ success: false }, { status: 503 })
            : Response.json({ success: true, data: { accessToken: token, user: { id, email } } });
          call.end = Date.now();
          exchanges.push({ path: new URL(request.url).pathname, request: body, status: response.status, reply: await response.clone().text() });
          return response;
        },
      },
      async partner(request, response) {
        exchanges.push({ path: new URL(request.url).pathname, request: await request.text(), status: response.status, reply: await response.text() });
      },
      async reply(path, status, body) {
        if (!path.includes("paypro") || !path.includes("mint")) return;
        if (scenario.shop === "lose reply" && status === 200 && body.length > 1) {
          lost++;
          return "drop";
        }
      },
      async opened(url) {
        openings.push(url);
        // Playwright can't look at a page whose next page is pending, so the shop doesn't come at all.
        if (scenario.stay) return "stay";
        if (scenario.shop !== "embedded") await shopPage.pending;
      },
      confirm: (side, secret) => side.browser("pay", secret, false),
    },
    async arrange({ ok, quote, side }) {
      const path = `/dyn/l11/quotes/${quote.public_id}/connectors`;
      const saved = await ok("GET", path);
      const app = "22222222-2222-4222-8222-222222222222";
      await ok("PUT", path, {
        v: 1, revision: saved.revision,
        connectors: [{ id: app, name: "App", kind: "app_account", app_account: { base_url: side.home } }],
        plan: [{ moment: "email_given", cells: [{
          key: "make", event: "", connector_id: app, op: "register", rules: { on_existing: "reset_password" },
          fields: [{ name: "email", source: { template: "{{v:a}}", spans: { a: { var: "ready:m_email" } } } }],
        }] }],
      });
    },
    async before(page) {
      if (scenario.reduced) await page.emulateMedia({ reducedMotion: "reduce" });
      await page.addInitScript(({ taking, seconds, watchCover, watchPrices }) => {
        const w = globalThis as any;
        w.__standInCardInput = true;
        if (!watchCover && !watchPrices) return;
        // Remember even a single painted frame of the cover or a stand-in price.
        const watch = () => {
          const text = w.document.body?.innerText ?? "";
          if (watchCover && (text.includes(taking) || text.includes(seconds))) w.t49CoverSeen = true;
          if (watchPrices && /[$€£¥]|\b(?:USD|\d+[.,]\d{2})\b/i.test(text)) w.t49PriceSeen = text;
          w.requestAnimationFrame(watch);
        };
        w.requestAnimationFrame(watch);
      }, { taking, seconds, watchCover: scenario.shop === "embedded" || scenario.shop === "lose reply", watchPrices: !!scenario.prices });
      page.on("requestfinished", async request => {
        const path = new URL(request.url()).pathname;
        if (path === "/auth/register" && request.method() === "POST") {
          answers.push((await request.response())?.status() ?? 0);
          return;
        }
        if (!catalogue(request)) return;
        const response = await request.response();
        const status = response?.status() ?? 0;
        received.push(status);
        exchanges.push({ path, request: request.postData() ?? "", status,
          reply: await response?.text().catch(() => "closed") ?? "" });
      });
      await page.route("**/lg/dyn/l8/offer*", async route => {
        const request = route.request();
        if (!catalogue(request)) return route.fallback();
        const index = requests.push(request.postData() ?? "") - 1;
        if (scenario.prices) await prices[index]?.pending;
        if (scenario.prices === "fail four" && index < 4) {
          return route.fulfill({ status: 503, json: { success: false } });
        }
        return route.fallback();
      });
    },
  });
  const { page } = shop;
  async function enter() {
    const box = emailBox(page);
    await box.fill("");
    await box.pressSequentially(email, { delay: 10 });
    await box.press("Tab");
    expect(await box.inputValue()).toBe(email);
    if (!scenario.prices) {
      await expect.poll(() => received[0], soon).toBe(200);
      await paint(page);
    }
    await button(page, "Continue").tap();
    await words(page, "Payment details").waitFor();
    if (scenario.prices) await expect.poll(() => requests.length, soon).toBe(1);
    await expect.poll(() => registrations[0]?.email, soon).toBe(email);
    if (!scenario.registration) {
      await expect.poll(() => answers[0], soon).toBe(200);
      await paint(page);
    }
  }
  return {
    ...shop, enter, registrations, answers, received, requests, prices, exchanges, openings, shopPage,
    get lost() { return lost; },
    async close() {
      closing.release();
      prices.forEach(price => price.release());
      shopPage.release();
      await shop.close();
    },
  };
}

type Visit = Awaited<ReturnType<typeof visit>>;

async function paint(page: Page) {
  await page.evaluate(() => new Promise<void>(done => {
    const w = globalThis as any;
    w.requestAnimationFrame(() => w.requestAnimationFrame(() => done()));
  }));
}

// Look for actual rotation between paints, including spinners made with CSS pseudo-elements.
// Ignore a running animation on a hidden screen or behind an opaque layer.
async function spinners(page: Page) {
  return page.evaluate(async () => {
    const w = globalThis as any, doc = w.document;
    const found = [];
    for (const motion of doc.getAnimations()) {
      const effect = motion.effect, node = effect?.target;
      if (!node || !effect.getKeyframes().some((frame: any) => frame.rotate || /rotate/i.test(frame.transform))) continue;
      const style = () => w.getComputedStyle(node, effect.pseudoElement);
      const angle = () => style().transform + " " + style().rotate;
      const first = angle();
      found.push({ motion, node, angle, first });
    }
    if (found.length) await new Promise(done => w.setTimeout(done, 113));
    return found.flatMap(({ motion, node, angle, first }) => {
      if (motion.playState !== "running" || angle() === first || !node.checkVisibility({ opacityProperty: true, visibilityProperty: true })) return [];
      const { x, y, width, height } = node.getBoundingClientRect();
      const cx = x + width / 2, cy = y + height / 2;
      const top = doc.elementFromPoint(cx, cy);
      if (width < 6 || height < 6 || !(node.contains(top) || top?.contains(node))) return [];
      return [{ x: Number(x), y: Number(y), width: Number(width), height: Number(height) }];
    });
  });
}

async function spinner(page: Page) {
  await expect.poll(async () => (await spinners(page)).length, { timeout: 1800 }).toBeGreaterThan(0);
}

async function noSale(v: Visit) {
  await paint(v.page);
  expect(await v.page.evaluate(() => (globalThis as any).t49PriceSeen)).toBeUndefined();
  expect(await button(v.page, /^pay\b/i).count()).toBe(0);
  expect(v.side.charges).toEqual([]);
  expect(v.side.confirmations).toBe(0);
}

async function plan(v: Visit) {
  await expect.poll(() => v.received.at(-1), soon).toBe(200);
  await words(v.page, "A").first().waitFor();
  await expect.poll(() => v.page.locator("body").innerText(), soon).toContain("$24.99");
  await expect.poll(() => spinners(v.page), soon).toEqual([]);
  expect(await v.page.locator("body").innerText()).not.toContain(pricingError);
  expect(await button(v.page, "Retry").count()).toBe(0);
}

async function ready(page: Page) {
  const target = button(page, pay);
  await target.waitFor();
  await expect.poll(() => target.isEnabled(), soon).toBe(true);
  return target;
}

async function processing(v: Visit, loading: boolean) {
  const { page } = v;
  await expect.poll(() => page.locator("body").innerText(), { timeout: 1500 }).toMatch(/\bProcessing\b/);
  if (loading) await spinner(page);
  expect(v.registrations[0]?.end).toBeUndefined();
  expect(await page.locator("body").innerText()).toMatch(/\bProcessing\b/);
  expect(await page.getByRole("button", { name: /^pay\b/i, disabled: false }).count()).toBe(0);
  expect(v.side.charges).toEqual([]);
}

async function lateRegistration(v: Visit, both: boolean) {
  if (both) {
    expect(v.received).toEqual([]);
    await processing(v, true);
    v.prices[0]!.release();
    await expect.poll(() => v.received[0], soon).toBe(200);
    await paint(v.page);
  }
  await processing(v, false);
  // Keep sampling up to the five-second reply.
  while (Date.now() - v.registrations[0]!.start < 4650) {
    await wait(200);
    await processing(v, false);
  }
  await answer(v, 200);
}

async function answer(v: Visit, status: number) {
  await expect.poll(() => v.answers[0], { timeout: 6000 }).toBe(status);
  const call = v.registrations[0]!;
  expect(call.end! - call.start).toBeGreaterThanOrEqual(4990);
}

async function failures(v: Visit, verify: boolean) {
  const { page } = v;
  for (let i = 0; i < 4; i++) {
    await expect.poll(() => v.requests.length, { timeout: 20_000 }).toBe(i + 1);
    v.prices[i]!.release();
    await expect.poll(() => v.received[i], soon).toBe(503);
    if (verify || i === 3) {
      // The sentence and Retry stand in one element.
      await expect.poll(() => page.locator("body").innerText(), { timeout: 900, interval: 50 }).toContain(pricingError);
      const retry = button(page, "Retry");
      await retry.waitFor({ timeout: 2000 });
      expect(await retry.isEnabled()).toBe(true);
      await noSale(v);
    }
  }
  expect(v.received).toEqual([503, 503, 503, 503]);
  expect(v.requests).toHaveLength(4);
}

async function retry(v: Visit) {
  await failures(v, false);
  await button(v.page, "Retry").tap();
  await expect.poll(() => v.requests.length, soon).toBe(5);
  expect(v.received).toHaveLength(4);
}

async function press(v: Visit, twice = false) {
  const target = await ready(v.page);
  await target.scrollIntoViewIfNeeded();
  const box = (await target.boundingBox())!;
  // Locator.tap can wait for the very navigation whose pending state we need to inspect.
  const tap = () => v.page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
  await tap();
  if (twice) { await wait(80); await tap(); }
}

async function held(v: Visit) {
  await expect.poll(() => v.openings.length, soon).toBeGreaterThan(0);
  expect(v.page.url()).toContain("/lg/plans");
  expect(v.page.context().pages()).toEqual([v.page]);
}

async function noCover(page: Page) {
  await expect.poll(async () => (await words(page, taking).count()) + (await words(page, seconds).count()), soon).toBe(0);
  expect(await page.evaluate(() => (globalThis as any).t49CoverSeen)).toBeUndefined();
}

async function covered(page: Page) {
  await expect.poll(() => page.locator("body").innerText(), { timeout: 2000 })
    .toMatch(new RegExp(`${taking.replaceAll(".", "\\.")}\\s+${seconds}`));
}

async function cover(page: Page) {
  await covered(page);
  await expect.poll(async () => (await spinners(page)).length, { timeout: 1800 }).toBeGreaterThan(0);
  const turns = await spinners(page);
  expect(turns).toHaveLength(1);
  expect(turns[0]!.width).toBeLessThan(page.viewportSize()!.width / 2);
  const png = (await page.screenshot({ timeout: 3000 })).toString("base64");
  // Check the painted viewport, including its edges. Text on the covered checkout
  // can still be present in innerText. Exempt only the two lines and spinner.
  const result = await page.evaluate(async ({ png, lines, turn }) => {
    const w = globalThis as any, doc = w.document;
    const image = new w.Image();
    image.src = "data:image/png;base64," + png;
    await image.decode();
    const canvas = doc.createElement("canvas");
    const width = canvas.width = image.width, height = canvas.height = image.height;
    const ctx = canvas.getContext("2d");
    ctx.drawImage(image, 0, 0);
    const data = ctx.getImageData(0, 0, width, height).data;
    const boxes = [turn];
    for (const line of lines) {
      const node = Array.from<any>(doc.querySelectorAll("body *")).reverse().find(element =>
        element.innerText?.trim() === line && element.checkVisibility({ opacityProperty: true, visibilityProperty: true }));
      if (!node) throw Error("Missing cover line " + line);
      const range = doc.createRange();
      range.selectNodeContents(node);
      boxes.push(range.getBoundingClientRect());
    }
    const ink = boxes.map(() => 0);
    let outside = 0;
    for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
      const i = 4 * (y * width + x);
      if (Math.min(data[i], data[i + 1], data[i + 2]) === 255) continue;
      const at = boxes.findIndex(b => x >= b.x - 2 && x <= b.x + b.width + 2 && y >= b.y - 2 && y <= b.y + b.height + 2);
      if (at < 0) outside++;
      else ink[at]!++;
    }
    return { outside, ink, full: width === w.innerWidth && height === w.innerHeight };
  }, { png, lines: [taking, seconds], turn: turns[0]! });
  expect(result.full).toBe(true);
  expect(result.outside).toBe(0);
  for (const pixels of result.ink) expect(pixels).toBeGreaterThan(10);
}

async function redirect(v: Visit) {
  await press(v);
  await held(v);
  v.shopPage.release();
  await words(v.page, "The PayPro shop").waitFor();
  expect(v.page.url()).toBe(v.openings[0]);
  expect(v.page.context().pages()).toEqual([v.page]);
}

async function returnFromShop(v: Visit) {
  await v.page.evaluate(() => { (globalThis as any).t49Original = true; });
  await redirect(v);
  const { page } = v;
  await page.goBack({ waitUntil: "commit", timeout: 8000 });
  await page.waitForURL(url => url.pathname === "/lg/plans", { waitUntil: "commit" });
  expect(await page.evaluate(() => !!(globalThis as any).t49Original)).toBe(false);
  await noCover(page);
  // A new document can resume on Email. In either case require a working checkout.
  await words(page, "Your address").or(words(page, "Payment details")).first().waitFor();
  if (await words(page, "Your address").count()) await v.enter();
  await ready(page);
}

// This browser keeps no left page in memory (BackForwardCacheDisabledForDelegate), so the page
// gets the two events a browser sends when it puts the page away and brings it back.
async function restored(v: Visit) {
  const { page } = v;
  await press(v);
  await held(v);
  await covered(page);
  await page.evaluate(() => {
    const w = globalThis as any;
    for (const name of ["pagehide", "pageshow"]) w.dispatchEvent(new w.PageTransitionEvent(name, { persisted: true }));
  });
  await noCover(page);
  await ready(page);
  await again(v);
}

/** Pay works a second time: the shop opens once more, in place of the unpaid first one. */
async function again(v: Visit) {
  expect(v.openings).toHaveLength(1);
  await press(v);
  await expect.poll(() => v.openings.length, soon).toBe(2);
  await covered(v.page);
}

/** The shop never answers, or the buyer presses the browser's Stop: the page stays where it is. */
async function stalled(v: Visit) {
  await press(v);
  await held(v);
  await covered(v.page);
  await expect.poll(async () => (await v.page.locator("body").innerText()).includes(taking), { timeout: 20_000 }).toBe(false);
  await noCover(v.page);
  await ready(v.page);
  await again(v);
}

for (const width of [390, 1280]) describe(`T49 at ${width}`, () => {
  function check(label: string, scenario: Scenario, judge: (v: Visit) => Promise<void>) {
    it(label, async () => {
      const v = await visit(width, scenario);
      try {
        await v.enter();
        await judge(v);
        expect(v.side.charges).toEqual([]);
      } catch (error) {
        const trace = v.exchanges.map(({ path, status }) => [path, status]);
        const seen = await Promise.race([v.page.evaluate(() => (globalThis as any).document.body.innerText).catch(() => "no page"), wait(2000)]);
        if (error instanceof Error) error.message += "\n" + JSON.stringify({ seen, trace, calls: v.side.calls, shops: v.openings.length });
        throw error;
      } finally { await v.close(); }
    }, scenario.prices === "fail four" ? 80_000 : 30_000);
  }

  check("1.1 – registered, still waiting for prices", { prices: "hold" }, async v => {
    await spinner(v.page);
    expect(v.received).toEqual([]);
    await noSale(v);
  });
  check("1.1 – no rotation with reduced motion", { prices: "hold", reduced: true }, async v => {
    await paint(v.page);
    expect(await spinners(v.page)).toEqual([]);
    await noSale(v);
  });
  check("1.2 – plan replaces the spinner", { prices: "hold" }, async v => {
    expect(v.received).toEqual([]);
    v.prices[0]!.release();
    await plan(v);
  });
  for (const both of [false, true]) {
    const order = both ? "release prices first" : "prices ready";
    const prices = both ? "hold" as const : undefined;
    check("1.3 – processing until registration answers, " + order, { registration: "slow", prices },
      v => lateRegistration(v, both));
    check("1.4 – five-second success, " + order, { registration: "slow", prices }, async v => {
      if (both) v.prices[0]!.release();
      await answer(v, 200);
      await ready(v.page);
      const card = v.page.getByLabel("Test card");
      await card.waitFor();
      expect(await card.isEditable()).toBe(true);
      expect(await v.page.locator("body").innerText()).not.toMatch(/\bProcessing\b/);
    });
    check("1.5 – five-second failure, " + order, { registration: "fail", prices }, async v => {
      if (both) v.prices[0]!.release();
      await answer(v, 503);
      await words(v.page, "Your address").waitFor();
      const failure = words(v.page, registrationError);
      await failure.waitFor();
      const box = emailBox(v.page);
      expect(await box.inputValue()).toBe(v.registrations[0]!.email);
      const field = (await box.boundingBox())!, message = (await failure.boundingBox())!;
      expect(Math.abs(message.y - field.y)).toBeLessThan(field.height + 80);
      expect(await words(v.page, "Payment details").count()).toBe(0);
    });
  }
  check("1.6 – four failures with Retry and no price or purchase", { prices: "fail four" }, v => failures(v, true));
  check("1.7 – manual Retry shows the spinner again", { prices: "fail four" }, async v => {
    await retry(v);
    await spinner(v.page);
    expect(await v.page.locator("body").innerText()).not.toContain(pricingError);
    expect(await button(v.page, "Retry").count()).toBe(0);
    await noSale(v);
  });
  check("1.8 – fifth request brings back the plan", { prices: "fail four" }, async v => {
    await retry(v);
    v.prices[4]!.release();
    await plan(v);
  });

  check("2.1 – only the secure checkout cover while the shop waits", { shop: "redirect", stay: true }, async v => {
    await press(v);
    await held(v);
    await cover(v.page);
  });
  check("2.1 – no rotation with reduced motion", { shop: "redirect", stay: true, reduced: true }, async v => {
    await press(v);
    await held(v);
    await covered(v.page);
    expect(await spinners(v.page)).toEqual([]);
  });
  check("2.2 – two quick taps open the shop once", { shop: "redirect" }, async v => {
    await press(v, true);
    await held(v);
    await wait(500);
    expect(v.openings).toHaveLength(1);
  });
  check("2.3 – shop takes the same tab", { shop: "redirect" }, redirect);
  check("2.4 – browser Back, fresh", { shop: "redirect" }, returnFromShop);
  check("2.4 – browser Back, restored", { shop: "redirect", stay: true }, restored);
  check("2.4 – the shop never comes", { shop: "redirect", stay: true }, stalled);
  check("2.5 – embedded shop stays in Pay", { shop: "embedded" }, async v => {
    await press(v);
    await held(v);
    await expect.poll(() => v.page.frames().some(frame => frame.parentFrame() && frame.url() === v.openings[0]), soon).toBe(true);
    const frame = v.page.frames().find(frame => frame.url() === v.openings[0])!;
    await frame.getByText("The PayPro shop").waitFor();
    expect(await (await frame.frameElement()).isVisible()).toBe(true);
    await words(v.page, "Payment details").waitFor();
    await noCover(v.page);
  });
  check("2.6 – losing a successful shop address reply", { shop: "lose reply" }, async v => {
    await press(v);
    await expect.poll(() => v.lost, soon).toBe(1);
    await words(v.page, shopError).waitFor();
    await noCover(v.page);
    expect(v.openings).toEqual([]);
    expect(v.page.context().pages()).toEqual([v.page]);
  });
});
