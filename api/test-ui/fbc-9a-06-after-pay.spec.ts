import { execFileSync } from "node:child_process";
import { test } from "./payment-gate";
import { expect, type APIRequestContext, type Page } from "@playwright/test";
import type { LgDynRuntime } from "../src/public/leadgen/dynamic/client/hooks";
import { assignTheme, goalAnswers, makeSection, seedJourney, textSection, type Journey } from "./dyn-l9-seed";
import { installStripeStub, L10_ACCOUNT_TOKEN, L10_MOCK_BASE, L10_PROFILE, startL10Mock } from "./dyn-l10-mock";
import { seedProductOffer } from "./dyn-l10-seed";
import { IPHONE_UA, json, LG_API, ORIGIN, PORT, ready, REAL_CHROME_UA, shellUrl } from "./leadgen-rework-acceptance-helpers";

declare const window: Window & { __LG_DYN__: LgDynRuntime };

test.use({
  baseURL: ORIGIN, serviceWorkers: "block", trace: "off",
  launchOptions: { args: [
    "--host-resolver-rules=MAP *.e2e.test 127.0.0.1",
    "--unsafely-treat-insecure-origin-as-secure=*.e2e.test",
  ] },
});
test.describe.configure({ timeout: 120_000 });

const palettes = {
  light: { page_bg: "#F4F6F9", card: "#FFFFFF", text: "#242424" },
  dark: { page_bg: "#17212B", card: "#263543", text: "#F5F7FA" },
};
let mock: Awaited<ReturnType<typeof startL10Mock>>;

// Stripe.js traffic is intercepted in the browser. The Worker uses its own
// binding for provider requests. Check the running local server before seeding
// or opening a checkout, including when Playwright reuses an existing server.
function workerUsesMock(pid: string): boolean {
  while (/^\d+$/.test(pid) && pid !== "0" && pid !== "1") {
    const line = execFileSync("ps", ["-ww", "-p", pid, "-o", "ppid=", "-o", "command="], { encoding: "utf8" }).trim();
    const [parent, ...args] = line.split(/\s+/);
    if (args.includes("dev") && args.some(arg => arg.split("/").includes("wrangler") || arg.endsWith("/wrangler.js"))) {
      const binding = "DYN_STRIPE_API_BASE:";
      const values = args.map((arg, i) => args[i - 1] === "--var" ? arg : arg.startsWith("--var=") ? arg.slice(6) : "");
      const stripe = values.filter(value => value.startsWith(binding));
      return !args.some(arg => ["--remote", "--remote=true", "-r"].includes(arg)) &&
        stripe.length === 1 && stripe[0] === binding + L10_MOCK_BASE + "/stripe";
    }
    if (!parent || parent === pid) break;
    pid = parent;
  }
  return false;
}

test.beforeAll(async () => {
  const listeners = execFileSync("lsof", ["-nP", "-t", "-iTCP:" + PORT, "-sTCP:LISTEN"], { encoding: "utf8" }).trim().split(/\s+/);
  expect(listeners.every(workerUsesMock), "Start the local Worker with --var DYN_STRIPE_API_BASE:" + L10_MOCK_BASE + "/stripe").toBe(true);
  mock = await startL10Mock();
});
test.afterAll(async () => { await mock?.close(); });

async function signedLink(request: APIRequestContext, journey: Journey) {
  const result = await json<{ url: string }>(await request.post(LG_API + "/dyn/l8/test-link", {
    data: { quote: journey.quoteId, site: journey.siteId, mark: true },
  }), "mint a signed test visit");
  const url = new URL(result.url);
  expect(url.hostname).toBe(journey.host);
  expect(url.hostname.endsWith(".e2e.test")).toBe(true);
  expect(url.pathname).toBe("/lg/" + journey.slug);
  expect(Boolean(url.searchParams.get("lg_test"))).toBe(true);
  return shellUrl(journey.host, journey.slug, url.search);
}

// Wave B owns the Checkout projector. Supply only its future field on the
// real projected part while the visitor is still on the preceding screen.
async function setProjectedDestination(page: Page, checkoutId: string, destination: string) {
  const applied = await page.evaluate(({ checkoutId, destination }) => {
    let applied = false;
    window.__LG_DYN__.register("a27-test-projection", { boot(engine) {
      const section = engine.config.sections.find(section => section.section_public_id === checkoutId);
      const checkout = section?.components.find(part => part.type === "Checkout");
      if (checkout) {
        checkout.props.after_payment = { after_payment_go: destination };
        applied = true;
      }
    } });
    return applied;
  }, { checkoutId, destination });
  expect(applied).toBe(true);
}

async function seedCheckout(request: APIRequestContext, scheme: keyof typeof palettes) {
  const offer = await seedProductOffer(request, { row: "A27" });
  const checkout = await makeSection(request, "Checkout", [{
    type: "Checkout", question_id: "a27_checkout", props: {
      source: { offer: offer.id }, mode: "buy", show: { plans: true, summary: true, payment: true, guarantee: false },
    },
  }]);
  const next = await textSection(request, "Payment details");
  const chosen = await textSection(request, "Your membership");
  const journey = await seedJourney(request, [checkout, next, chosen]);
  const { item } = await json<{ item: { id: string } }>(await request.post(LG_API + "/themes", { data: {
    name: "Checkout " + scheme + " " + journey.quoteId,
    roles: { ...palettes[scheme], brand_primary: "#315D69", accent: "#B75C32", success: "#35744A", error: "#A23B42" },
    typography: { headline_font: "Inter", body_font: "Inter", base_px: 16 },
    controls: { field_height: "medium", button_size: "m", corners: "rounded" },
  } }), "create the checkout theme");
  await assignTheme(request, journey, item.id);
  return { checkout, next, chosen, journey, offer, url: await signedLink(request, journey) };
}

for (const scheme of ["light", "dark"] as const) {
  test.describe("Paid Checkout in the " + scheme + " theme", () => {
    let seeded: Awaited<ReturnType<typeof seedCheckout>>;
    test.beforeAll(async ({ request }) => { seeded = await seedCheckout(request, scheme); });

    for (const width of [390, 1280]) {
      test.describe(width + "px", () => {
        test.use({ viewport: { width, height: width === 390 ? 844 : 800 }, colorScheme: scheme,
          userAgent: width === 390 ? IPHONE_UA : REAL_CHROME_UA });
        for (const destination of ["chosen", "next"] as const) {
          test("payment opens the " + destination + " screen", async ({ page, request }) => {
            const { checkout, next, chosen, journey, offer, url } = seeded;
            expect((await request.post(L10_MOCK_BASE + "/__reset")).ok()).toBe(true);
            mock.expectStripeKey(offer.stripeSecretKey);
            await installStripeStub(page, mock);
            await page.addInitScript(account => { Object.assign(window, { __LG_DYN_ACCOUNT__: account }); }, {
              userId: L10_PROFILE.id, email: L10_PROFILE.email, accessToken: L10_ACCOUNT_TOKEN,
            });
            let auctions = 0;
            await page.route("**/lg/auction", route => { auctions++; return route.abort(); });
            const events: Array<{ event_type: string; section_id: string }> = [];
            page.on("request", req => {
              if (req.method() === "POST" && new URL(req.url()).pathname === "/lg/track") events.push(...req.postDataJSON().events);
            });

            expect((await page.goto(url))?.ok()).toBe(true);
            await ready(page);
            expect(await page.evaluate(() => Boolean(sessionStorage.getItem("lgd:test")))).toBe(true);
            if (destination === "chosen") await setProjectedDestination(page, checkout.public_id, chosen.public_id);
            const screen = (id: string) => page.locator(`[data-lg-section-id="${id}"]`);
            const first = screen(journey.first.public_id);
            await first.getByRole("radio", { name: goalAnswers[0], exact: true }).click();
            await first.locator("[data-lg-continue]").click();
            const pay = screen(checkout.public_id).locator("[data-l9-pay]");
            await expect(pay.locator('[data-l10-element="payment"]')).toBeVisible();
            await expect.poll(() => pay.evaluate(el => getComputedStyle(el).getPropertyValue("--lg-dyn-role-page_background").trim().toUpperCase()))
              .toBe(palettes[scheme].page_bg);
            const [finalized] = await Promise.all([
              page.waitForResponse(r => r.request().method() === "POST" && new URL(r.url()).pathname === "/lg/dyn/pay/stripe/finalize"),
              pay.locator("button[data-lg-pay-confirm]").click(),
            ]);
            expect(finalized.ok()).toBe(true);
            expect(await finalized.request().headerValue("x-lg-test") === new URL(url).searchParams.get("lg_test")).toBe(true);
            expect(mock.paidInvoiceCents()).toBeGreaterThan(0);
            const target = destination === "chosen" ? chosen : next;
            await expect(screen(target.public_id)).toBeVisible();
            await expect(screen(destination === "chosen" ? next.public_id : chosen.public_id)).toBeHidden();
            await expect(screen(checkout.public_id)).toBeHidden();
            await expect(page.locator("[data-lg-no-match]")).toBeHidden();
            await expect.poll(() => events.filter(event =>
              (event.event_type === "section_continue" && event.section_id === checkout.public_id) ||
              (event.event_type === "section_view" && event.section_id === target.public_id),
            ).map(event => event.event_type)).toEqual(["section_continue", "section_view"]);
            expect(auctions).toBe(0);
          });
        }
      });
    }
  });
}
