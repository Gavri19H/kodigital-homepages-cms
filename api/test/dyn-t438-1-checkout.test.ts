import type { Page } from "playwright";
import { afterAll, expect, it, describe } from "vitest";
import { closeBrowser, openShop, type Setup } from "./helpers/t07-checkout";

const offerPath = "/lg/dyn/l8/offer";
const missing = "Prices missing.";
const soldOut = "Sold out.";
const sections: NonNullable<Setup["checkout"]>["sections"] = offer => {
  const screen = (id: string, line: string, part?: unknown) => [
    { type: "TextBlock", question_id: id + "_line", props: { role: "body", text: line } },
    ...(part ? [part] : []),
    { type: "ContinueButton", question_id: id + "_go", props: { label: "Continue" } },
  ];
  return {
    welcome: screen("first", "Your address", {
      type: "EmailInputQuestion", question_id: "shop_email", question_key: "email", internal_field: "email",
      answer_type: "string", required: true, props: { label: "Email" },
    }),
    checkout: [{ name: "Checkout", components: screen("order", "Your plan", {
      type: "Checkout", question_id: "shop_checkout", props: {
        source: { offer }, mode: "buy", plans_look: "theme", price_shown: "total",
        show: { plans: true, summary: false, payment: true, guarantee: false },
        texts: { load_error: missing, no_offer: soldOut },
      },
    }) }],
    thanks: screen("last", "Thanks"),
  };
};

const next = (page: Page) => page.getByRole("button", { name: "Continue", exact: true });
const retry = (page: Page) => page.getByRole("button", { name: "Retry", exact: true });
const pay = (page: Page) => page.getByRole("button", { name: /^Pay\b/i });
const checkout = (page: Page) => page.getByText("Your plan", { exact: true }).filter({ visible: true });
const field = (page: Page) => page.locator("input:visible:not([type=radio]):not([type=checkbox])").first();
// A marked visit also posts to ?reached=1. Let that report through untouched.
function priceRequest(method: string, address: string) {
  const url = new URL(address);
  return method === "POST" && url.pathname === offerPath && !url.search;
}
import { check, look, once } from "./helpers/dyn-t438-see";
import { cardScript, THANKS } from "./helpers/t07-checkout";
afterAll(closeBrowser);
const price = { regular: 2499 };
const sale = { typed: price, charged: price, source: "offer" } as const;

async function missingPrices(width: number) {
  const scripts: string[] = [];
  let down = true;
  const shop = await openShop({
    ...sale, width,
    async arrange({ ok, quote }) {
      const funnel = (await ok("GET", "/quotes/" + quote.public_id)).funnels[0];
      const at = "/funnels/" + funnel.public_id + "/frame", now = await ok("GET", at);
      await ok("PUT", at, { frame_config_json: { ...(now.frame_config_json ?? now.frame_config ?? { version: 1, template: "centered" }), back: { style: "text", position: "in_card", label: "Back", history_fallback: false } } });
    },
    async before(page) {
      page.on("request", req => {
        const path = new URL(req.url()).pathname;
        if (/\/(l9|l10)[.-]/.test(path)) scripts.push(path.split("/").pop()!);
      });
      // Model a CSS engine that discards unsupported selectors, including rules added after entry.
      await page.addInitScript(() => {
        const w = globalThis as any, supports = w.CSS.supports.bind(w.CSS);
        w.CSS.supports = (...args: string[]) => !args.join("").includes(":has(") && supports(...args);
        const strip = () => {
          for (const sheet of w.document.styleSheets) {
            try {
              for (let i = sheet.cssRules.length - 1; i >= 0; i--)
                if (sheet.cssRules[i].selectorText?.includes(":has(")) sheet.deleteRule(i);
            } catch { /* cross-origin style */ }
          }
        };
        new w.MutationObserver(strip).observe(w.document, { subtree: true, childList: true });
      });
    },
    checkout: {
      single: true, paypro: false, separatePages: true,
      emailOffer: { name: "Club", product: "Four", ref: "price_four" },
      sections(...args) {
        const result = sections(...args);
        result.checkout.unshift({ name: "About", components: [
          { type: "TextBlock", question_id: "about", props: { role: "body", text: "About the club" } },
          { type: "ContinueButton", question_id: "about_go", props: { label: "Continue" } },
        ] });
        return result;
      },
      async intercept(req, res) {
        if (!down || !priceRequest(req.method, req.url)) return;
        res.setHeader("content-type", "application/json");
        res.writeHead(400).end(JSON.stringify({ error: "bad_request" }));
        return "handled";
      },
      async reply() {}, async partner() {}, opened() {},
      confirm() { throw Error("Unexpected payment"); },
    },
  });
  try {
    const { page } = shop;
    await field(page).fill("reader@example.com");
    await field(page).press("Tab");
    const action = await look(next(page));
    const initial = scripts.slice();
    await next(page).tap();
    await page.getByText("About the club").waitFor();
    await next(page).tap();
    await checkout(page).waitFor();
    await retry(page).waitFor();
    const shown = await next(page).count();
    const button = await look(retry(page));
    const notice = await retry(page).evaluate(btn => {
      const w = globalThis as any;
      const host = (btn as any).closest("[data-l9-mode]");
      const walker = w.document.createTreeWalker(host, 4);
      let node;
      while ((node = walker.nextNode())) {
        if (!node.nodeValue.includes("Prices missing.")) continue;
        const range = w.document.createRange();
        range.selectNodeContents(node);
        const box = range.getBoundingClientRect(), b = (btn as any).getBoundingClientRect();
        const style = w.getComputedStyle(node.parentElement);
        return { gap: Math.max(b.left - box.right, box.left - b.right, b.top - box.bottom, box.top - b.bottom),
          colour: style.color, font: style.fontFamily, fits: box.left >= 0 && box.right <= w.innerWidth };
      }
    });
    down = false;
    await retry(page).tap();
    await pay(page).first().waitFor();
    const ready = await next(page).count();
    await page.locator("[data-lg-back]:visible").first().tap();
    await page.getByText("About the club").waitFor();
    return { initial, action, shown, ready, restored: await next(page).count(), button, notice };
  } finally { await shop.close(); }
}

describe("piece 3", () => {
  for (const width of [390, 1280]) {
    const see = once(() => missingPrices(width));
    it("T438.1-1 P06:R7-323 " + width, async () => {
      const { shown, ready, restored } = await see();
      check("Enter without :has(), Retry, Back", { shown, ready, restored }, "Continue hidden until Back",
        !shown && !ready && restored === 1);
    }, 30000);
    it("T438.1-2 S0:LOADING-NOTICE-PLAIN " + width, async () => {
      const { notice } = await see();
      check("Continue with prices unavailable", notice, "Prices missing. in page error colour with 8px space",
        !!notice && notice.gap >= 8 && notice.fits && notice.colour !== "rgb(0, 0, 0)");
    }, 30000);
    it("T438.1-3 S0:RETRY-BUTTON-PLAIN " + width, async () => {
      const { button, action } = await see();
      check("Continue with prices unavailable", button, "Retry styled like Continue " + JSON.stringify(action),
        button.readable && button.height >= 40 && button.font === action.font && button.radius === action.radius &&
        button.background === action.background && button.colour === action.colour && button.size === action.size);
    }, 30000);
    it("T438.1-4 P09:R7-325 " + width, async () => {
      const { initial } = await see();
      check("Open email two screens before Checkout", initial, "only the base l9 script",
        initial.length === 1 && /^l9\./.test(initial[0]!));
    }, 30000);
  }
});

// T34's existing customer and T07's payment element. Deliver its normal change
// event again when the buyer edits the field, with a different method id.
async function editable(page: Page) {
  await page.addInitScript(() => { (globalThis as any).__standInCardInput = true; });
  await page.route("https://js.stripe.com/**", route => route.fulfill({
    contentType: "application/javascript",
    body: cardScript.replace('field.placeholder = "Test card";', `
      field.placeholder = "Test card";
      field.addEventListener("input", () => {
        window.changedCard = true;
        fire("change", { complete:true, empty:false, value:{ type:"card" } });
      });`).replace('id: "pm_fixture"', 'id: window.changedCard ? "pm_second" : "pm_fixture"'),
  }));
}

import { openShop as trial, closeBrowser as closeTrials } from "./helpers/dyn-t48-shop";
import { FINALIZE, INTENT } from "./helpers/dyn-t68-till";
afterAll(closeTrials);

async function free(width: number, fails: boolean) {
  const s = await trial({ width, plans: ["T"], before: side => { if (fails) side.prices = "fails"; } });
  try {
    await s.until(one => fails ? one.retry : one.payable, 0, 25000);
    const ready = fails ? s.moments.at(-1)?.retry : s.moments.at(-1)?.payable;
    return { ready: !!ready, text: await s.page.locator("body").innerText(),
      crossed: s.moments.at(-1)?.crossed, total: await s.page.locator(".lg-dyn-pay-total:visible").allInnerTexts() };
  } finally { await s.close(); }
}
const openings = new Map<number, ReturnType<typeof free>>();
function opening(width: number) {
  if (!openings.has(width)) openings.set(width, free(width, false));
  return openings.get(width)!;
}
const revised = /total is now|confirm this amount/i;
describe("piece 4", () => {
  for (const width of [390, 1280]) {
    it("T438.1-6 S0:CREDIT-CARD-CHANGE " + width, async () => {
      const shop = await openShop({ ...sale, width, balance: { cents: -500, createReply: "normal" }, before: editable });
      try {
        const { page, side } = shop;
        await page.getByRole("button", { name: "Pay $24.99", exact: true }).tap();
        const confirm = page.getByRole("button", { name: "Pay $19.99", exact: true });
        await confirm.waitFor();
        const first = side.charges.length;
        await page.getByLabel("Test card").fill("different card");
        await confirm.tap();
        await expect.poll(async () => (await page.getByText(THANKS).isVisible()) ||
          (await confirm.isVisible() && await confirm.isEnabled())).toBe(true);
        check("Change card and confirm $19.99 once", { first, charges: side.charges, said: await page.locator("body").innerText() },
          "one $19.99 charge", !first && side.charges.length === 1 && side.charges[0]?.cents === 1999);
      } finally { await shop.close(); }
    }, 30000);
    it("T438.1-12 S0:TRIAL-TOTAL-SENTENCE " + width, async () => {
      const seen = await opening(width);
      check("Open free trial", seen, "ready without revised total before Pay", seen.ready && !revised.test(seen.text));
    }, 40000);
  }
});

// T68 intent and finalization boundaries, with T71's independent wallet confirmation.
// The two full forms share the same offer and page. Hold only the first request.
async function forms(width: number, phase: "intent" | "finalize" | "wallet" | "remove") {
  let release!: () => void, reached!: () => void;
  const hold = new Promise<void>(r => { release = r; });
  let seenRequest = false;
  reached = () => { seenRequest = true; };
  let intents = 0, finalizes = 0;
  const shop = await openShop({
    ...sale, width, wallet: true, terminalCheckout: "single",
    async arrange({ ok, shown, quote }) {
      const section = async (name: string, components: unknown[]) => (await ok("POST", "/sections", {
        section_name: name, activity: "quote_funnel", vertical: "life", headline_text: name, status: "active",
        continue_mode: "button", content_json: { components },
      })).id;
      const first = await section("Two forms", [
        { type: "FreeTextQuestion", question_id: "which", question_key: "goal", internal_field: "goal",
          answer_type: "string", props: { label: "Goal" } },
        ...[1, 2].map(i => ({ type: "Checkout", question_id: "buy_" + i,
          ...(phase === "remove" && i === 1 && { conditional: { when: "goal", op: "eq", value: "yes" } }),
          props: { source: { offer: shown }, mode: "buy", plans_look: "theme", price_shown: "total",
            show: { plans: true, summary: true, payment: true, guarantee: false } } })),
        { type: "ContinueButton", question_id: "go", props: { label: "Continue" } },
      ]);
      const thanks = await section("Thanks", [{ type: "TextBlock", question_id: "done", props: { role: "body", text: THANKS } }]);
      await ok("PUT", "/variants/" + (quote as any).funnels[0].variants[0].public_id,
        { pages: [first, thanks].map(section_id => ({ slots: [{ kind: "fixed", section_id }] })) });
    },
    async before(page) {
      await page.route("**/lg/dyn/pay/stripe/**", async route => {
        const path = new URL(route.request().url()).pathname;
        if (path === INTENT) intents++;
        if (path === FINALIZE) finalizes++;
        if (phase === "finalize" ? path === FINALIZE && finalizes === 1 : path === INTENT && intents === 1) {
          reached();
          await hold;
          if (phase === "finalize") return route.fulfill({ status: 500, json: { error: "upstream" } });
        }
        await route.continue();
      });
    },
  });
  try {
    const { page } = shop;
    await next(page).click();
    const goal = page.getByRole("textbox").first();
    if (phase === "remove") { await goal.fill("yes"); await goal.press("Tab"); }
    const hosts = page.locator("[data-l9-mode=buy]:visible");
    const a = hosts.first().locator(".lg-dyn-pay-submit:visible");
    const b = hosts.last().locator(".lg-dyn-pay-submit:visible");
    await hosts.nth(1).locator(".lg-dyn-pay-submit:visible").waitFor();
    if (phase === "wallet" || phase === "remove") await hosts.last().locator("[data-stand-in-wallet]").first().waitFor({ state: "attached" });
    await b.click({ trial: true });
    const before = await look(a);
    await a.click();
    await expect.poll(() => seenRequest, { timeout: 10000, message: "Pay did not reach " + phase }).toBe(true);
    const during = await look(a);
    if (phase === "remove") {
      await goal.fill("no");
      await goal.press("Tab");
      await hosts.nth(1).waitFor({ state: "hidden" });
    }
    const sibling = await hosts.last().innerText();
    const enabled = await b.isVisible() && await b.isEnabled();
    const attempt = async () => {
      if (phase === "wallet" || phase === "remove") {
        const wallet = hosts.last().locator("[data-stand-in-wallet]");
        if (await wallet.count()) await wallet.first().evaluate(el => (el as any).confirmApplePay());
      } else if (await b.isVisible() && await b.isEnabled()) await b.click({ timeout: 1000 }).catch(() => {});
      await page.waitForTimeout(500);
    };
    await attempt();
    const whileHeld = intents;
    release();
    let error = "", retry = false;
    if (phase === "finalize") {
      const again = page.locator(".lg-dyn-pay-retry:visible").first();
      await again.waitFor();
      error = await page.locator("body").innerText();
      await attempt();
      if (await again.isVisible()) { await again.click(); retry = true; }
    }
    await page.getByText(THANKS).waitFor({ timeout: 5000 }).catch(() => {});
    return { before, during, enabled, sibling, error, retry, whileHeld, intents, finalizes, charges: shop.side.charges.length };
  } finally { release(); await shop.close(); }
}

describe("piece 5", () => {
  for (const width of [390, 1280]) {
    const start = once(() => forms(width, "intent"));
    const finish = once(() => forms(width, "finalize"));
    it("T438.3-25 S0:WAITING-PAY-LOOKS-READY " + width, async () => {
      const { before, during } = await start();
      check("Press Pay and hold intent", during, "visible busy change on Pay itself", during.busy === "true" &&
        during.readable && (during.spinner || during.opacity !== before.opacity || during.background !== before.background ||
          during.text !== before.text || during.colour !== before.colour));
    }, 45000);
    it("T438.3-19 S0:TWO-FORMS-ONE-OWNER " + width, async () => {
      const seen = [await start(), await finish()];
      check("Press second Pay during intent, settlement and retry", seen, "only original payment and its retry",
        seen.every(s => !s.enabled && s.whileHeld === 1 && s.intents === 1 && s.charges === 1) &&
        seen[1]!.retry && seen[1]!.finalizes >= 2);
    }, 90000);
    it("T438.3-20 S0:TWO-CHECKOUTS-WALLET " + width, async () => {
      const seen = [await forms(width, "wallet"), await forms(width, "remove")];
      check("Confirm second wallet with first form visible then hidden", seen, "no second intent or sale",
        seen.every(s => s.whileHeld === 1 && s.intents === 1 && s.charges <= 1) && seen[0]!.charges === 1);
    }, 90000);
    it("T438.3-17 S0:TWO-CHECKOUTS-WORDS " + width, async () => {
      const a = await start(), b = await finish(), failed = await free(width, true), opened = await opening(width);
      check("Press Pay, hold, lose finalization and open free trial with and without prices",
        { sibling: a.sibling, error: b.error, failed, opened }, "explain blocked Pay and possible charge, no stale or revised prices",
        !a.enabled && /processing|in progress|finishing|please wait/i.test(a.sibling) &&
        /may|might|possible|could have/i.test(b.error) && /charged|taken|debited/i.test(b.error) &&
        failed.ready && failed.crossed?.length === 0 && opened.ready && !revised.test(opened.text));
    }, 150000);
  }
});

// T21's unlabeled trial and T59's split checkout, on one screen. The
// plans-only host is controlled by a real answer, not a DOM visibility edit.
async function reveal(width: number, declined: boolean) {
  const responses: any[] = [], unauthorized: string[] = [], answers: string[] = [];
  const shop = await openShop({
    width, source: "offer", typed: { regular: 2499, first: 699 }, charged: { regular: 2999, first: 699 },
    week: 399, weekFirst: true,
    async before(page) {
      await editable(page);
      page.on("response", async r => {
        const path = new URL(r.url()).pathname;
        if (r.status() === 401) unauthorized.push(path);
        if (/\/lg\/dyn\/(?:l8\/offer|pay\/(?:stripe|prepare))/.test(path)) responses.push(await r.json().catch(() => null));
      });
      page.on("request", r => {
        if (/answers?|submit/.test(new URL(r.url()).pathname)) answers.push(new URL(r.url()).pathname);
      });
    },
    async arrange({ ok, card, quote, side }) {
      const offer = await ok("GET", "/dyn/l8/offers/" + card);
      const first = offer.products.find((p: any) => p.name === "One week").key;
      const checkout = (plans: boolean) => ({
        type: "Checkout", question_id: plans ? "plans" : "payment",
        ...(plans && { conditional: { when: "goal", op: "eq", value: "yes" } }),
        props: { source: { offer: card }, picked_first: first, mode: "buy", price_shown: "total", plans_look: "theme",
          show: { plans, payment: !plans, summary: false, guarantee: false },
          ...(plans && { plan_cards_look: { line_under_button: "Renews at {renews_at} every {period}" } }) },
      });
      const screen = await ok("POST", "/sections", {
        section_name: "Payment", activity: "quote_funnel", vertical: "life", headline_text: "Payment", status: "active",
        continue_mode: "button", content_json: { components: [
          { type: "FreeTextQuestion", question_id: "goal", question_key: "goal", internal_field: "goal",
            answer_type: "string", props: { label: "Goal" } },
          checkout(true), checkout(false), { type: "ContinueButton", question_id: "go", props: { label: "Continue" } },
        ] },
      });
      await ok("PUT", "/variants/" + (quote as any).funnels[0].variants[0].public_id,
        { pages: [{ slots: [{ kind: "fixed", section_id: screen.id }] }] });
      if (declined) {
        const bank = side.browser.bind(side);
        side.browser = (op, secret, wallet) => op === "pay" ?
          { error: { type: "card_error", code: "card_declined", message: "Your card was declined." } } :
          bank(op, secret, wallet);
      }
    },
  });
  try {
    const { page } = shop;
    const input = page.getByLabel("Test card");
    await input.fill("still here");
    const old = await input.elementHandle();
    if (!old) throw new Error("Test card input missing after typing");
    const count = answers.length;
    await page.locator("[data-lg-section]:visible [data-lg-continue]").first().evaluate((el: any) => el.click());
    await page.waitForTimeout(100);
    const blocked = answers.slice(count);
    if (declined) {
      await page.locator(".lg-dyn-pay-submit:visible").click();
      await page.locator(".lg-dyn-pay-retry:visible").waitFor();
    }
    const goal = page.getByRole("textbox").first();
    await goal.fill("yes");
    await goal.press("Tab");
    await page.getByText(/^Renews at/).first().waitFor();
    await page.waitForTimeout(500);
    const line = await page.getByText(/^Renews at/).first().innerText();
    const plan = await page.evaluate(() => (globalThis as any).__LG_DYN_READY__?.["ready:plan_type"]);
    const same = await old.evaluate((el: any) => el.isConnected && el.value === "still here");
    const types = [...JSON.stringify(responses).matchAll(/"plan(?:_type|Type)":"([^"]+)"/g)].map(x => x[1]);
    return { plan, types, blocked, unauthorized, line, same };
  } finally { await shop.close(); }
}
describe("piece 7", () => {
  for (const width of [390, 1280]) {
    const typed = once(() => reveal(width, false)), refused = once(() => reveal(width, true));
    it("T438.1-5 P09:R7-226 " + width, async () => {
      const seen = await refused();
      check("Blocked Continue then submit unlabeled trial", seen, "no unauthorized call or reported answers, consistent 1_week_trial",
        !seen.unauthorized.length && !seen.blocked.length && seen.plan === "1_week_trial" &&
        seen.types.filter(t => t === "1_week_trial").length >= 2);
    }, 45000);
    it("T438.1-11 S0:REVEALED-LINE-NEW-FORM " + width, async () => {
      const a = await typed(), b = await refused();
      check("Reveal renewal while typing and after decline", { a, b }, "same typed card and real $29.99 renewal",
        a.same && [a,b].every(s => s.line.includes("$29.99")));
    }, 90000);
  }
});

import { manyBuyers } from "./helpers/t26-member";

// T47 terminal purchase with the T75 popup rule. For the paid end, open
// the overlay with Back. For a popup sale, open it before pressing Pay.
async function terminal(width: number, kind: "end" | "popup" | "plain" | "rtl") {
  const waiting: string[] = [];
  const success = kind === "rtl" ? "התשלום הצליח" : "Payment successful!";
  const shop = await openShop({
    width, typed: { regular: 1299 }, charged: { regular: 1299 }, terminalCheckout: "single",
    async before(page) {
      await page.exposeFunction("recordWait", (s: string) => { waiting.push(s); });
      await page.addInitScript((success: string) => {
        const w = globalThis as any;
        let previous = "", live = false;
        w.announced = 0;
        new w.MutationObserver(() => {
          const buffer = w.document.querySelector("[data-lg-buffering]");
          if (buffer?.getClientRects().length && buffer.innerText !== previous) {
            previous = buffer.innerText;
            w.recordWait(previous);
          }
          const now = [...w.document.querySelectorAll('[role=status],[aria-live=polite]')]
            .some((e: any) => e.getClientRects().length && e.innerText.includes(success));
          if (now && !live) w.announced++;
          live = now;
        }).observe(w.document, { subtree: true, childList: true, attributes: true, characterData: true });
      }, success);
    },
    async arrange({ ok, quote, shown, side }) {
      manyBuyers(side);
      if (kind === "plain") return;
      const block = (id: string, text: string) => ({ type: "TextBlock", question_id: id, props: { role: "body", text } });
      const buy = (id: string) => ({ type: "Checkout", question_id: id, props: {
        source: { offer: shown }, mode: "buy", show: { plans: true, summary: true, payment: true, guarantee: false },
        plans_look: "theme", price_shown: "total", ...(kind === "rtl" && { texts: { payment_success: success } }),
      } });
      const section = (name: string, components: unknown[], popup = false) => ok("POST", "/sections", {
        section_name: name, activity: "quote_funnel", vertical: "life", headline_text: name, status: "active",
        continue_mode: "button", ...(popup && { display_mode: "popup" }), content_json: { components },
      });
      const main = await section("Paywall", [block("headline", "Your membership"), buy("buy_here"),
        { type: "ContinueButton", question_id: "on", props: { label: "Continue" } }]);
      const screens = [main];
      if (kind !== "rtl") {
        const popup = await section("Offer", [block("title", "Membership details"), ...(kind === "popup" ? [buy("popup_buy")] : [])], true);
        screens.push(popup);
      }
      await ok("PUT", "/variants/" + (quote as any).funnels[0].variants[0].public_id,
        { sections: screens.map((s, position) => ({ section_id: s.id, position })) });
      if (screens.length > 1) await ok("PUT", "/dyn/l7/settings?quote=" + quote.public_id, { rules: [
        { id: "exit", popup: screens[1]!.public_id, trigger: { kind: "back_press" }, where: [main.public_id], once: false },
      ] });
    },
  });
  try {
    const { page } = shop;
    const dialog = page.locator('[role="dialog"]:visible').filter({ hasText: "Membership details" });
    const overlay = async () => {
      await page.evaluate(() => (globalThis as any).history.back());
      await dialog.waitFor();
    };
    await next(page).click();
    await page.getByText("Test card", { exact: true }).first().waitFor();
    if (kind === "popup") await overlay();
    await (kind === "popup" ? dialog : page).locator(".lg-dyn-pay-submit:visible").first().click();
    const line = page.getByText(success, { exact: true }).filter({ visible: true });
    if (kind === "popup") {
      await expect.poll(() => shop.side.charges.length).toBe(1);
      await dialog.getByText(success, { exact: true }).waitFor({ timeout: 3000 }).catch(() => {});
    } else await page.locator("[data-l9-paid-end]:visible").waitFor();
    if (kind === "end") await overlay();
    const active = kind === "popup" ? dialog.getByText(success, { exact: true }) : line;
    const view = await active.count() ? await look(active.first()) : undefined;
    const announcements = await page.evaluate(() => (globalThis as any).announced as number);
    const said = await page.locator("body").innerText();
    if (kind === "end") {
      await page.keyboard.press("Escape");
      await dialog.waitFor({ state: "hidden" });
    }
    return { view, announcements, said, waiting, after: await line.count(), paid: shop.side.charges.length };
  } finally { await shop.close(); }
}
describe("piece 8", () => {
  for (const width of [390, 1280]) {
    it("T438.1-8 S0:POPUP-HIDES-PAID " + width, async () => {
      const s = await terminal(width, "end");
      check("Open details on paid end and close", s, "success above popup and after closing",
        !!s.view?.readable && s.after === 1 && s.paid === 1);
    }, 45000);
    it("T438.1-9 S0:POPUP-CHECKOUT-SENTENCE " + width, async () => {
      const s = await terminal(width, "popup");
      check("Pay in overlay with underlying checkout", s, "one visible success in dialog", !!s.view?.readable && s.paid === 1);
    }, 45000);
    it("T438.1-10 S0:PAID-WAIT-PROVIDERS " + width, async () => {
      const s = await terminal(width, "plain");
      check("Pay on last screen", s.waiting, "purchase wording while waiting",
        s.waiting.length > 0 && s.waiting.every(t => /pay|purchase|order|plan/i.test(t) && !/provider|partner network/i.test(t)));
    }, 45000);
    it("T438.2-16 S0:SUCCESS-LINE-SPOKEN " + width, async () => {
      const s = await terminal(width, "rtl");
      check("Pay with Hebrew success text", s, "one polite RTL success", s.announcements === 1 &&
        !!s.view?.live && s.view.direction === "rtl" && s.view.readable && s.after === 1);
    }, 45000);
  }
});
