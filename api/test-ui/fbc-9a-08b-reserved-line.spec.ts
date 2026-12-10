import { fileURLToPath } from "node:url";
import { expect, test, type APIRequestContext } from "@playwright/test";
import { DEFAULT_OFFER_SETTINGS } from "../src/public/leadgen/dynamic/l8/model";
import { l1SettingsUrl } from "./dyn-l1-seed";
import { createProductOffer, L8_API } from "./dyn-l8-seed";
import { assignTheme, goalAnswers, makeSection, plansOnly, seedJourney } from "./dyn-l9-seed";
import { IPHONE_UA, json, LG_API, ORIGIN, ready, REAL_CHROME_UA, shellUrl } from "./leadgen-rework-acceptance-helpers";

const seconds = 15;
const palettes = {
  light: { page_bg: "#F4F6F9", card: "#FFFFFF", text: "#242424" },
  dark: { page_bg: "#17212B", card: "#263543", text: "#F5F7FA" },
};
const auditShot = fileURLToPath(new URL(
  "../../../kodigital-homepages-cms-dynfunnel-evidence/AUDIT/A3/shots/J3-07-timer-ended.png", import.meta.url,
));

test.use({ baseURL: ORIGIN, locale: "en-US", contextOptions: { reducedMotion: "reduce" },
  launchOptions: { args: ["--host-resolver-rules=MAP *.e2e.test 127.0.0.1"] } });
test.describe.configure({ timeout: 120_000 });

async function fixture(request: APIRequestContext, scheme: keyof typeof palettes) {
  const offer = await createProductOffer(request, {
    name: "Reserved discount " + scheme, provider: "stripe", mode: "test", status: "active",
    products: [{ key: "new_1", name: "Four weeks", kind: "subscription", addon: false, regular_cents: 2400,
      interval: { unit: "week", count: 4 }, provider_ref: "price_reserved_regular", labels: [] }],
    price_lists: [{ key: "new_2", name: "Timer discount", kind: "extra",
      items: [{ product: "new_1", price_cents: 1800, provider_ref: "price_reserved_discount" }] }],
    codes: { from_link: false, items: [] }, settings: DEFAULT_OFFER_SETTINGS,
  });
  const paywall = await makeSection(request, "Choose your plan", [
    { type: "Checkout", question_id: "plans", props: { source: { offer: offer.id }, show: plansOnly,
      price_shown: "total", timed_list: { list: offer.price_lists[0]!.key, timer: "t1" } } },
    { type: "TextBlock", question_id: "reserved", props: { role: "heading", text: "Discount reserved for {{v:s1}}",
      dyn: { vars: { spans: { s1: { var: "timer:t1", format: "mmss" } } } } } },
  ]);
  const journey = await seedJourney(request, [paywall]);
  await expect(await request.put(l1SettingsUrl(journey.quoteId), { data: { v: 1, calcs: [], samples: {},
    timers: [{ id: "t1", label: "Offer timer", start: paywall.public_id, seconds }] } })).toBeOK();
  const { item } = await json<{ item: { id: string } }>(await request.post(LG_API + "/themes", { data: {
    name: "Reserved discount " + scheme + " " + journey.quoteId,
    roles: { ...palettes[scheme], brand_primary: "#335D72", accent: "#B75C32", success: "#35744A", error: "#A23B42" },
    typography: { headline_font: "Inter", body_font: "Inter", base_px: 16 },
    controls: { field_height: "medium", button_size: "m", corners: "rounded" },
  } }), "create the checkout theme");
  await assignTheme(request, journey, item.id);
  const { url } = await json<{ url: string }>(await request.post(L8_API + "/test-link", { data: {
    quote: journey.quoteId, site: journey.siteId, mark: true,
  } }), "sign the checkout test link");
  const link = new URL(url);
  expect(link.hostname).toBe(journey.host);
  expect(link.pathname).toBe("/lg/" + journey.slug);
  expect(link.searchParams.get("lg_test")).toBeTruthy();
  return { journey, paywall, url: shellUrl(journey.host, journey.slug, link.search) };
}

for (const scheme of ["light", "dark"] as const) {
  test.describe(scheme + " checkout", () => {
    let seeded: Awaited<ReturnType<typeof fixture>>;
    test.beforeAll(async ({ request }) => { seeded = await fixture(request, scheme); });
    for (const width of [390, 1280]) {
      test.describe(width + "px", () => {
        test.use({ viewport: { width, height: width === 390 ? 844 : 800 }, colorScheme: scheme,
          userAgent: width === 390 ? IPHONE_UA : REAL_CHROME_UA });
        test("hides the reserved line when the plan returns to its regular price", async ({ page }, info) => {
          await page.clock.install();
          expect((await page.goto(seeded.url))?.ok()).toBe(true);
          await ready(page);
          const first = page.locator(`[data-lg-section-id="${seeded.journey.first.public_id}"]`);
          await first.getByRole("radio", { name: goalAnswers[0], exact: true }).click();
          await first.locator("[data-lg-continue]").click();
          const paywall = page.locator(`[data-lg-section-id="${seeded.paywall.public_id}"]`);
          const line = paywall.locator('[data-question-id="reserved"]');
          const price = paywall.locator("[data-l9-plan] [data-l9-price]");
          const crossed = paywall.locator("[data-l9-plan] [data-l9-crossed]");
          await expect(price).toHaveText("$18.00");
          await expect(crossed).toHaveText("$24.00");
          await expect(line).toBeVisible();
          await expect(line).toHaveText(/^Discount reserved for 00:(?:0[1-9]|1[0-5])$/);
          await info.attach("Discount running", { body: await page.screenshot(), contentType: "image/png" });
          await page.clock.fastForward(seconds * 1000);
          await expect(price).toHaveText("$24.00");
          await expect(price).toBeVisible();
          await expect(crossed).toBeHidden();
          await info.attach("J3 audit at zero", { path: auditShot, contentType: "image/png" });
          await info.attach("Checkout at zero", { body: await page.screenshot(), contentType: "image/png" });
          await expect(line).toBeHidden();
          await expect(paywall).not.toContainText("00:00", { useInnerText: true });
        });
      });
    }
  });
}
