import { expect } from "vitest";
import { openShop, type Setup } from "./t07-checkout";
export { closeBrowser } from "./t07-checkout";

export type Scenario =
  | { watchCheckout: () => void; late: boolean; pay?: "allows only A" | "picks A"; layout?: "two pickers" | "pay only A" | "pay first" | "separate summary" }
  | { look: "dim" | "above" | "spinner"; fault: "decline" | "paypro" | "lost" };
export type Checkout = Awaited<ReturnType<typeof openCheckout>>;
type Payment = { attempt_id: string; subscription_id?: string; replaces_attempt_id?: string };
type Exchange = { method: string; path: string; request: string; status: number; reply: string };
const prices = "/lg/dyn/l8/offer";
const finalize = "/lg/dyn/pay/stripe/finalize";
const email = "buyer@example.com";

function layout(scenario: Scenario): NonNullable<Setup["checkout"]>["sections"] {
  return (offer, first, second) => {
    const section = (id: string, text: string, part?: unknown) => [
      { type: "TextBlock", question_id: id + "_heading", props: { role: "body", text } },
      ...(part ? [part] : []),
      { type: "ContinueButton", question_id: id + "_next", props: { label: "Continue" } },
    ];
    const split = "watchCheckout" in scenario;
    if (!first || (split && !second)) throw Error("Missing product in the saved offer");
    const two = split && scenario.layout === "two pickers";
    const separate = split && scenario.layout === "separate summary";
    const checkout = (id: string, part: "choose" | "summary" | "pay", products?: string[]) => ({
      type: "Checkout", question_id: id,
      props: {
        source: { offer }, mode: "buy", plans_look: "theme", price_shown: "total",
        show: {
          plans: part === "choose" || !split, summary: part === (separate ? "summary" : "pay"),
          payment: part === "pay", guarantee: false,
        },
        ...(products && { products }),
        ...(part === "choose" && !two && { picked_first: second }),
        ...(part === "pay" && split && scenario.pay === "picks A" && { picked_first: first }),
        ...(!split && { pay_look: {
          while_paying: scenario.look === "spinner" ? "spinner_button" : "dim_form",
          messages_show: scenario.look === "above" ? "box_above_form" : "under_pay_button",
        } }),
      },
    });
    const parts = [];
    if (two) parts.push({ name: "First choice", components: section("first", "First choice", checkout("first_plan", "choose", [first])) });
    if (split) parts.push({ name: "Choose", components: section("choose", "Choose a plan",
      checkout("choose_plan", "choose", two ? [first, second!] : undefined)) });
    if (separate) parts.push({ name: "Summary", components: section("summary", "Order details",
      checkout("summary_order", "summary")) });
    const payProducts = split && (scenario.layout === "pay only A" || scenario.pay === "allows only A") ? [first] : undefined;
    parts.push({ name: "Pay", components: section("pay", "Payment details", checkout("pay_order", "pay", payProducts)) });
    if (split && scenario.layout === "pay first") parts.reverse();
    return {
      welcome: section("welcome", "Welcome", { type: "EmailInputQuestion", question_id: "shop_email", question_key: "email",
        internal_field: "email", answer_type: "string", required: true, props: { label: "Email" } }),
      checkout: parts,
      thanks: section("thanks", "Thanks"),
    };
  };
}

export async function openCheckout(scenario: Scenario) {
  const fault = "fault" in scenario ? scenario.fault : undefined;
  const late = "late" in scenario && scenario.late;
  const exchanges: Exchange[] = [], openings: string[] = [], confirmations: string[] = [];
  const checkoutOpened: string[] = [];
  const mints: Payment[] = [], finalizes: Payment[] = [], intentRequests: Payment[] = [];
  let dropped = 0, held = 0, received = 0;
  let release!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  const shop = await openShop({
    typed: { regular: 1299 }, charged: { regular: 1299 }, week: 699, source: "offer",
    width: 390, payproOpens: fault === "paypro",
    checkout: {
      single: !!fault, paypro: fault === "paypro", sections: layout(scenario),
      async partner(request, response) {
        const url = new URL(request.url);
        exchanges.push({ method: request.method, path: url.pathname + url.search, request: await request.text(),
          status: response.status, reply: await response.text() });
      },
      async reply(path, status, body) {
        if (status < 200 || status >= 300) return;
        if (path === prices && late) {
          held++;
          await gate;
        }
        if (path === finalize && fault === "lost" && !dropped && JSON.parse(body.toString()).transactionId) {
          dropped++;
          return "drop";
        }
      },
      opened(url) { openings.push(url); },
      confirm(side, secret) {
        const read = side.browser("read", secret, false);
        confirmations.push(read.paymentIntent?.id ?? "unknown");
        if (fault === "decline" && read.paymentIntent) {
          return { error: { type: "card_error", code: "card_declined", decline_code: "generic_decline", message: "Your card was declined." } };
        }
        return side.browser("pay", secret, false);
      },
    },
    async before(page) {
      await page.addInitScript(() => Object.assign(globalThis, { __standInCardInput: true }));
      if ("watchCheckout" in scenario) await page.addInitScript(scenario.watchCheckout);
      // Every connection hears the moments of the page as events of the window; this funnel has none, so listen there.
      await page.exposeFunction("t43Opened", (type: string) => { checkoutOpened.push(type); });
      await page.addInitScript(() => (globalThis as any).addEventListener("checkout_opened", (e: any) => (globalThis as any).t43Opened(e.detail?.plan_type)));
      page.on("requestfinished", async request => {
        if (new URL(request.url()).pathname === prices && (await request.response())?.ok()) received++;
      });
      page.on("request", request => {
        const path = new URL(request.url()).pathname;
        if (request.method() !== "POST") return;
        if (!path.startsWith("/lg/dyn/pay/")) return;
        if (path.endsWith("/intent")) intentRequests.push(request.postDataJSON());
        if (path === finalize) finalizes.push(request.postDataJSON());
        if (path.includes("paypro") && path.includes("mint")) mints.push(request.postDataJSON());
      });
    },
  });
  const { page } = shop;
  return {
    ...shop, exchanges, openings, confirmations, mints, finalizes, intentRequests, checkoutOpened,
    get dropped() { return dropped; },
    async enter() {
      const field = page.locator("input[type=email]:visible, input:visible").first();
      await field.fill(email);
      await field.press("Tab");
      expect(await field.inputValue()).toBe(email);
      const next = page.getByRole("button", { name: "Continue", exact: true });
      if (!late) {
        await expect.poll(() => received, { timeout: 8000 }).toBeGreaterThan(0);
        // Let the page consume the completed offer before moving on.
        await page.evaluate(() => new Promise<void>(resolve => {
          const w = globalThis as any; // eslint-disable-line @typescript-eslint/no-explicit-any
          w.requestAnimationFrame(() => w.requestAnimationFrame(() => resolve()));
        }));
      }
      await next.tap();
      if (late) {
        await page.getByText("Choose a plan", { exact: true }).waitFor();
        await page.getByText("Payment details", { exact: true }).waitFor();
        await expect.poll(() => held, { timeout: 5000 }).toBeGreaterThan(0);
        expect(received).toBe(0);
        release();
        await expect.poll(() => received, { timeout: 5000 }).toBeGreaterThan(0);
      }
    },
    async close() { release(); await shop.close(); },
  };
}
