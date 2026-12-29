import { expect, vi } from "vitest";
import { openShop, type Kit, type Shop } from "./t07-checkout";
import { markNewerEngine } from "./dyn-look-engine-marker";

const timerParts = {
  "payment-only": ["payment"], "plans-and-summary": ["plans", "summary"], "plans-only": ["plans"],
  "two-plans": ["payment"], "two-sections": ["plans"],
};
type Split = keyof typeof timerParts;
export type Visit = Split | "sale" | "hold" | "unlinked" | "FLASH" | "OTHER";
export type Checkout = Awaited<ReturnType<typeof openCheckout>>;
const prepare = "/lg/dyn/pay/prepare";
const pay = ".lg-dyn-pay-submit:visible:enabled:not([aria-disabled=true])";
const summary = "[data-l9-summary]:visible";
const plan = "[data-l9-plan]:visible";
const fields = "[data-stand-in-field]";
const text = (id: string, line: string) => ({ type: "TextBlock", question_id: id, props: { role: "body", text: line } });
const next = (id: string) => ({ type: "ContinueButton", question_id: id, props: { label: "Continue" } });

function sections(edit: Record<string,unknown>, offer: string, promo: boolean, linked: boolean, split?: Split) {
  const reservation = text("reserved", "Discount reserved for {{v:time}}");
  const buy = { type: "Checkout", question_id: "buy", props: {
    source: { offer }, mode: "buy", show: { plans: promo, payment: true, summary: true, guarantee: false },
    plans_look: promo ? "cards" : "theme", price_shown: "total", pay_look: { card_fields: "boxed" },
    ...(linked && { timed_list: { list: "flash", timer: "t1" } }),
    ...(promo && {
      plan_cards_look: { badge_look: "pill" }, show_save_line: true, only_on_discount: false,
      texts: { choice_wallet: "Fast payment", discount_line: "intro discount" },
    }),
  } };
  Object.assign(buy.props, edit);
  const parts = split ? (["plans", "summary", "payment"] as const).map(part => ({
    ...buy, question_id: part, props: {
      ...buy.props, plans_look: "cards", show_save_line: true, only_on_discount: false,
      show: { plans: part === "plans", summary: part === "summary", payment: part === "payment", guarantee: false },
      timed_list: timerParts[split].includes(part) ? buy.props.timed_list : undefined,
    },
  })) : [buy];
  const timedLine = { ...reservation, props: { ...reservation.props,
    dyn: { vars: { spans: { time: { var: "timer:t1", format: "mmss" } } } },
  } };
  const heading = [text("buy_line", "Checkout"), ...(promo ? [] : [timedLine])];
  // Payment re-enters before the section holding its timer.
  const [plans, summary, payment] = parts;
  const checkout = split === "two-sections" ? [
    { name: "Checkout", components: [...heading, payment] },
    { name: "Order", components: [plans, summary, next("buy_next")] },
  ] : [{ name: "Checkout", components: [...heading, ...parts, next("buy_next")] }];
  return {
    welcome: [text("email_line", "Email"), {
      type: "EmailInputQuestion", question_id: "shop_email", question_key: "email", internal_field: "email",
      answer_type: "string", required: true, props: { label: "Email address" },
    }, next("email_next")],
    checkout,
    thanks: [text("thanks_line", "Thanks"), next("thanks_next")],
  };
}

async function configure({ sqlite, ok, card, side, quote }: Kit, promo: boolean) {
  side.coupon("FLASH", 2000);
  const path = "/dyn/l8/offers/" + card;
  const doc = await ok("GET", path);
  const four = doc.products[0];
  // A lower first charge needs no second provider price.
  if (!promo) four.first_cents = 1999;
  doc.price_lists = [{ key: "flash", name: "Flash", kind: promo ? "code" : "extra",
    ...(promo && { label: "Applied promo code" }),
    items: [{ product: four.key, price_cents: 999, provider_ref: "FLASH" }] }];
  const second = doc.products[1];
  if (second) {
    second.first_cents = 3199;
    doc.price_lists[0].items.push({ product: second.key, price_cents: 2000, provider_ref: "FLASH" });
  }
  if (promo) {
    doc.codes = { from_link: true, items: [{ code: "FLASH", kind: "discount", list: "flash" }] };
    doc.settings.wallets = { apple_pay: false, google_pay: true, layout: "choice" };
  }
  await ok("PUT", path, doc);

  const funnel = (quote.funnels as { public_id: string }[])[0]!.public_id;
  const palette = promo
    ? { page_background: "#FFFFFF", card_background: "#FFFFFF", text_primary: "#242424", error: "#B00020" }
    : { page_background: "#1C1F2F", card_background: "#263543", text_primary: "#FFFFFF" };
  await ok("PUT", "/funnels/" + funnel + "/theme", { theme_json: { version: 1, palette } });
  await markNewerEngine(sqlite, funnel);
  await ok("PUT", "/funnels/" + funnel + "/frame", { frame_config_json: {
    version: 1, template: "centered", progress: { style: "bar" }, section_slot: { continue_placement: "below_unit" },
    back: { style: "arrow_only", position: "in_card", label: "Back", history_fallback: false },
  } });
  if (promo) {
    await ok("PUT", "/dyn/l12/flow?quote_id=" + quote.public_id, { v: 1, ads: {}, codes: true });
  } else {
    const checkout = sqlite.prepare("SELECT public_id FROM leadgen_sections WHERE section_name = 'Checkout'").get() as { public_id: string };
    await ok("PUT", "/dyn/l1/variables?quote_id=" + quote.public_id, {
      v: 1, samples: {}, calcs: [], timers: [{ id: "t1", label: "Sale", start: checkout.public_id, seconds: 60 }],
    });
  }
}

export async function openCheckout(width: number, visit: Visit, edit: Record<string,unknown> = {}) {
  const promo = visit === "FLASH" || visit === "OTHER" ? visit : undefined;
  const split = visit in timerParts ? visit as Split : undefined;
  const email = `visitor-${crypto.randomUUID()}@example.com`;
  const log: string[] = [];
  let unblock!: () => void;
  const gate = new Promise<void>(resolve => { unblock = resolve; });
  let holding = false;
  const shop = await openShop({
    width, typed: { regular: 2999 }, charged: { regular: 2999 },
    ...(visit === "two-plans" && { weekTyped: 4000, otherCharged: { regular: 4000 } }),
    country: promo ? { code: "IL", currency: "ILS", rate: 4, decimals: 2 } : undefined,
    arrange: kit => configure(kit, !!promo),
    async before(page) {
      await page.addInitScript({ content: `
        window.__standInBoxed = true;
        window.__standInGoogle = ${!!promo};
        window.addEventListener("lg-dyn-timer-end", e => { if (e.detail.id === "timer:t1") window.saleEnded = true; });
      ` });
      if (!promo && visit !== "sale") await page.clock.install();
    },
    checkout: {
      single: visit !== "two-plans", paypro: false, emailOffer: { name: "Shop", product: "Four", ref: "price_fixture4", promo },
      sections: offer => sections(edit, offer, !!promo, !promo && visit !== "unlinked", split),
      async partner(request, response) {
        const path = new URL(request.url).pathname;
        const form = new URLSearchParams(await request.text());
        log.push([request.method, path, response.status, form.get("items[0][price]"), form.get("discounts[0][coupon]")].filter(Boolean).join(" "));
      },
      async reply(path, status, body) {
        if (path !== prepare || status !== 200) return;
        const { amountCents } = JSON.parse(body.toString());
        log.push("prepare " + amountCents);
        if (visit === "hold" && !holding && amountCents === 999) {
          holding = true;
          await gate;
        }
      },
      confirm: (side, secret) => side.browser("pay", secret, false),
      opened() {},
    },
  });
  const { page, side } = shop;
  const ready = async () => {
    await page.locator(summary + " [data-l9-total]").waitFor();
    // The card may be mounted but hidden while a wallet is selected.
    if (promo) await page.locator(fields).first().waitFor({ state: "attached" });
  };
  const enabled = async () => {
    const button = page.locator(pay);
    await button.waitFor();
    await button.tap({ trial: true });
  };
  const remaining = async () => {
    const match = /Discount reserved for\s*(\d{2}):(\d{2})/.exec(await page.locator("body").innerText());
    return match ? Number(match[1]) * 60 + Number(match[2]) : -1;
  };
  return {
    page, side, enabled, remaining,
    async enter() {
      const input = page.locator("input[type=email]:visible, input:visible").first();
      await input.fill(email);
      await input.press("Tab");
      await page.getByRole("button", { name: "Continue", exact: true }).tap();
      await ready();
    },
    async reload() { await page.reload({ waitUntil: "domcontentloaded" }); await ready(); },
    async nextTick(before: number) {
      await expect.poll(remaining, { timeout: 3500 }).toBeLessThan(before);
      return remaining();
    },
    async expire() {
      // Keep the actual one-minute timer, its persisted deadline and the worker's clock in step.
      const now = Date.now;
      vi.spyOn(Date, "now").mockImplementation(() => now() + 61_000);
      await page.clock.fastForward(61_000);
      await page.waitForFunction("window.saleEnded === true", undefined, { timeout: 4000 });
      await enabled();
    },
    async held() { await expect.poll(() => holding, { timeout: 8000 }).toBe(true); },
    async release() {
      const late = page.waitForResponse(async response => new URL(response.url()).pathname === prepare &&
        response.ok() && (await response.json()).amountCents === 999);
      unblock();
      await (await late).finished();
      await page.waitForLoadState("networkidle");
    },
    async pay(taps: number) {
      const button = page.locator(pay);
      await button.scrollIntoViewIfNeeded();
      const rect = await button.boundingBox();
      if (!rect) throw Error("No Pay button to tap");
      // Repeat at the same coordinates even if the first tap disabled or replaced the button.
      const tap = () => page.touchscreen.tap(rect.x + rect.width / 2, rect.y + rect.height / 2);
      await tap();
      if (taps === 2) { await page.waitForTimeout(80); await tap(); }
      await expect.poll(() => side.charges.length, { timeout: 8000 }).toBeGreaterThan(0);
      await page.waitForLoadState("networkidle");
    },
    async methods() {
      const wallet = await page.locator("[data-stand-in-wallet]:visible").innerText();
      const choices = page.locator(".lg-dyn-pay-method:visible");
      return {
        selected: await choices.filter({ has: page.locator("input:checked") }).innerText(),
        wallet,
        card: await choices.filter({ has: page.locator("input[value=card]:enabled") }).innerText(),
      };
    },
    async card() { await page.getByText("Credit card", { exact: true }).tap(); },
    readability: () => readability(page),
    async diagnostics() {
      return { log, calls: side.calls, charges: side.charges, unknown: side.unknown, text: await page.locator("body").innerText().catch(() => "") };
    },
    async close() { unblock(); await shop.close(); },
  };
}

// This test is type-checked with the worker libraries. Only these callbacks run in the DOM.
type InPage = any; // eslint-disable-line @typescript-eslint/no-explicit-any

export async function inspect({ page }: Pick<Shop, "page">) {
  const read = (selector: string) => page.locator(selector).allInnerTexts().then(rows => rows.join(" ").trim());
  const saving = page.locator(summary + " [data-l9-save]:visible");
  const crossed = await page.locator("[data-l9-checkout]:visible *").evaluateAll(nodes => {
    const g = globalThis as InPage;
    return (nodes as InPage[]).filter(el => el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }) &&
      (el.matches("s,del,[data-l9-crossed]") || g.getComputedStyle(el).textDecorationLine.includes("line-through")))
      .map(el => String(el.innerText));
  });
  return {
    text: await page.locator("body").innerText(),
    plan: await read(plan),
    planPrice: await read(plan + " [data-l9-price]:visible"),
    chips: await page.locator(plan + " [data-l9-badge]:visible").allInnerTexts(),
    crossed,
    summary: await read(summary),
    discounts: await page.locator(summary + " [data-l9-discount]:visible").allInnerTexts(),
    total: await read(summary + " [data-l9-total]:visible"),
    saving: (await saving.allInnerTexts()).join(" "),
    savingColor: await saving.evaluateAll(nodes => nodes.map(el => (globalThis as InPage).getComputedStyle(el).color).join(" ")),
    button: await read(pay),
    byPay: await page.locator(".lg-dyn-pay-charge:visible + " + pay)
      .evaluateAll(nodes => nodes.map(node => (node as InPage).previousElementSibling.innerText).join(" ")),
  };
}

async function readability(page: Shop["page"]) {
  return page.evaluate(({ summary, fields, pay }) => {
    const g = globalThis as InPage, doc = g.document;
    const issues: string[] = [];
    const width = doc.documentElement.clientWidth;
    if (doc.documentElement.scrollWidth > width || doc.body.scrollWidth > width) issues.push("Page scrolls sideways");
    const rgba = (css: string): number[] => (css.match(/[\d.]+/g) ?? []).map(Number);
    const over = (front: number[], back: number[]) => {
      const alpha = front[3] ?? 1;
      return front.slice(0, 3).map((v, i) => alpha * v + (1 - alpha) * back[i]!);
    };
    const luminance = (rgb: number[]) => rgb.reduce((sum, value, i) => {
      const v = value / 255;
      return sum + [0.2126, 0.7152, 0.0722][i]! * (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
    }, 0);
    function check(el: InPage) {
      const label = el.textContent.trim();
      if (!el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }) || !el.getClientRects().length || !label) {
        issues.push("Invisible " + (label || el.outerHTML.slice(0, 80)));
        return;
      }
      const style = g.getComputedStyle(el);
      const range = doc.createRange();
      range.selectNodeContents(el);
      const rects: InPage[] = [...range.getClientRects()].filter(rect => rect.width && rect.height);
      if (!rects.length || rects.some(r => r.left < -1 || r.right > width + 1)) issues.push("Outside page " + label);
      const layers: number[][] = [];
      for (let node = el; node; node = node.parentElement) {
        const css = g.getComputedStyle(node);
        layers.unshift(rgba(css.backgroundColor));
        const box = node.getBoundingClientRect();
        if (css.overflowX !== "visible" && (node.scrollWidth > node.clientWidth + 1 ||
          rects.some(r => r.left < box.left - 1 || r.right > box.right + 1))) issues.push("Clipped horizontally " + label);
        if (["hidden", "clip"].includes(css.overflowY) &&
          rects.some(r => r.top < box.top - 1 || r.bottom > box.bottom + 1)) issues.push("Clipped vertically " + label);
      }
      let bg = [255, 255, 255];
      for (const layer of layers) bg = over(layer, bg);
      const a = luminance(bg), b = luminance(over(rgba(style.color), bg));
      const ratio = (Math.max(a, b) + .05) / (Math.min(a, b) + .05);
      const large = parseFloat(style.fontSize) >= (parseInt(style.fontWeight) >= 700 ? 18.66 : 24);
      if (!(ratio >= (large ? 3 : 4.5))) issues.push(label + " contrast " + ratio.toFixed(2));
    }
    const parts = (selector: string, min: number) => {
      const nodes = doc.querySelectorAll(selector);
      if (nodes.length < min) issues.push("Missing " + selector);
      for (const node of nodes) check(node);
    };
    parts(summary + " [data-l9-label]", 2);
    parts(summary + " [data-l9-amount]", 2);
    parts(fields, 3);
    parts(pay, 1);
    return issues;
  }, { summary: "[data-l9-summary]", fields, pay: ".lg-dyn-pay-submit" });
}
