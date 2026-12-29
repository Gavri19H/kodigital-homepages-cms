// T59 checkout with timed pre-payment pages and WF 053-b summary settings.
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

function sections(offer: string, promo: boolean, linked: boolean, split?: Split) {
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
  if (promo) Object.assign(buy.props,{price_shown:"per_day",show_day_total:true,show_save_line:true,
    texts:{discount_line:"{%} introductory price discount",day_total:"Total per day:",total:"Total {amount}",save_line:"You just saved {amount} ({%} off)"}});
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
    checkout: promo ? [{ name: "Review", components: [text("review_line","Review"),next("review_next")] }, ...checkout] :
      [...["line","bars","cycle"].map(kind => ({ name: kind, components: [
        text("title_"+kind, "Preparing "+kind),
        { type: "Visual", question_id: "plot_"+kind, props: {
          kind, fill: { mode: "time", seconds: 2, show: "percent" },
          ...(kind === "line" ? { start:{num:85},end:{num:70},line:{shape:"ease_out",points:4,labels:"words",area:true,gradient:true,start_word:"Now",end_word:"Goal"} }
            : kind === "bars" ? {bars:{direction:"across",items:[{value:{num:100},label:"Preparing"}],shares:false}}
            : {cycle:{nodes:["Stress","Sleep","Energy","Food","Weight"].map(label=>({lit:{always:true},label}))}}),
        } },
      ] })), ...checkout],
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

export async function openCheckout(width: number, visit: Visit) {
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
    arrange: async kit => {
      await configure(kit, !!promo);
      const {sqlite,quote,ok} = kit;
      if (!promo) {
        sqlite.prepare("UPDATE leadgen_sections SET continue_timing_json=? WHERE section_name IN ('line','bars','cycle')").run(JSON.stringify({mode:"visual"}));
        return;
      }
      const named = (name:string) => (sqlite.prepare("SELECT public_id FROM leadgen_sections WHERE section_name=?").get(name) as {public_id:string}).public_id;
      sqlite.prepare("UPDATE leadgen_sections SET display_mode='popup' WHERE section_name='Checkout'").run();
      await ok("PUT", "/dyn/l7/settings?quote="+quote.public_id, {rules:[
        {id:"sheet",popup:named("Checkout"),where:[named("Review")],once:true,shape:"sheet_card",trigger:{kind:"time_on_screen",seconds:1}}
      ]});
    },
    async before(page) {
      await page.addInitScript({ content: `
        window.__standInBoxed = true;
        window.__standInGoogle = ${!!promo};
        window.addEventListener("lg-dyn-timer-end", e => { if (e.detail.id === "timer:t1") window.saleEnded = true; });
      ` });
      if (!promo) {
        await page.clock.install();
        await page.addInitScript("window.finished=[];window.addEventListener('lg:visual-finished',e=>window.finished.push(e.detail.part))");
      }
    },
    checkout: {
      separatePages: true, single: visit !== "two-plans", paypro: false, emailOffer: { name: "Shop", product: "Four", ref: "price_fixture4", promo },
      sections: offer => sections(offer, !!promo, !promo && visit !== "unlinked", split),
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
      if (!promo) {
        for (const kind of ["line","bars","cycle"]) {
          const section = page.locator("[data-lg-section]:visible").filter({hasText:"Preparing "+kind});
          await section.waitFor();
          const visual = section.locator(".lg-dyn-visual").first();
          const sample = () => visual.evaluate((el:any) => {
            const path = el.querySelector("[data-lg-dyn-plot] path[stroke-dasharray]");
            const bar = el.querySelector("[data-lg-dyn-bars] > * > :nth-child(2) > *");
            return [el.innerText, path?.getAttribute("stroke-dashoffset"),bar?.style.width,
              Array.from(el.querySelectorAll("svg *"),(e:any)=>e.style.visibility)].join("|");
          });
          const first = await sample();
          await page.clock.runFor(800);
          const second = await sample();
          expect.soft(second,kind+" should be animating before next").not.toBe(first);
          await page.clock.runFor(1450);
          expect.soft(await section.isVisible(),kind+" should advance on finish").toBe(false);
        }
        expect(await page.evaluate("window.finished.length"),"expected exactly three visual finish events").toBe(3);
      }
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

    async diagnostics() {
      return { log, calls: side.calls, charges: side.charges, unknown: side.unknown, text: await page.locator("body").innerText().catch(() => "") };
    },
    async close() { unblock(); await shop.close(); },
  };
}

