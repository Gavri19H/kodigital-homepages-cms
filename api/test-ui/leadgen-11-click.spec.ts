// Ticket #11 D3 — browser proof of "When a card is clicked: Open in a new tab
// and hide" on the REAL page (Studio's play preview blocks inline handlers,
// play.ts:351 `script-src-attr 'none'`, so only a real page can prove it).
//
// Seeds the shared live funnel (leadgen-fix-p1-seed.ts: admin HTTP APIs only).
// The mock provider answers with two carriers (Acme Life 12.50, Zenith Shield
// 9.75). Each test sets the auction through the admin API, then drives the
// funnel to its results page:
//   1. new_tab_hide: a click opens a second page; the results page loses that
//      company; the last click shows the no-results state.
//   2. new_tab_hide + share Fill "When nothing else is left" (Show at most 1):
//      the second company stays hidden until the first is clicked, then appears.
//   3. keep: today's behaviour (same tab, no flag on the cards).
//
// ASSUMPTION (share settings API, contract task C1): PATCH
// /auctions/:id/buckets/:bucket_id takes `shares[].settings`, and GET returns
// `shares[].settings` with every setting filled. This file only merges the two
// values it changes over what GET returned.

import { test, expect, request as playwrightRequest, type APIRequestContext, type Page } from "@playwright/test";
import { seedFixP1Funnel, type SeededFixP1Funnel } from "./leadgen-fix-p1-seed";
import { PW_PORT } from "./utils/base-url";

const ORIGIN = `http://127.0.0.1:${PW_PORT}`;
const LG_API = "/api/admin/leadgen";
const REAL_CHROME_UA =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36";

test.use({
  launchOptions: { args: ["--host-resolver-rules=MAP *.e2e.test 127.0.0.1"] },
  userAgent: REAL_CHROME_UA,
});

let seeded: SeededFixP1Funnel;
let admin: APIRequestContext;

test.beforeAll(async () => {
  admin = await playwrightRequest.newContext({ baseURL: ORIGIN });
  seeded = await seedFixP1Funnel(admin, { hostPrefix: "lg-11click", slug: "fix-11-click" });
});
test.afterAll(async () => {
  await admin.dispose();
});

interface ShareApi { public_id: string; name: string; share_pct: number; settings: Record<string, unknown> }
interface BucketApi { public_id: string; shares: ShareApi[] }

// Set the auction's click choice and the first share's fill. `fill` null = fill off.
// A spare card only fills an EMPTY slot (applyBackfill), so the fill case shows
// up to 2 cards with the lowest accepted bid at 90% of the top bid: Acme (12.50)
// takes slot 1, Zenith (9.75) falls below 11.25 and becomes the hidden spare.
async function configure(click: "keep" | "new_tab_hide", fill: "on_nothing_left" | null): Promise<void> {
  const auctionUrl = `${LG_API}/auctions/${seeded.auctionId}`;
  const buckets = (await (await admin.get(`${auctionUrl}/buckets`)).json()) as { items: BucketApi[] };
  const bucket = buckets.items[0]!;
  const first = bucket.shares[0]!;
  // Fill needs the click choice first (K11) and "keep" needs the fill off first.
  const saveShare = async () =>
    admin.patch(`${auctionUrl}/buckets/${bucket.public_id}`, {
      data: {
        shares: [
          {
            public_id: first.public_id,
            name: first.name,
            share_pct: first.share_pct,
            settings: fill === null
              ? { ...first.settings, floor_type: "percentage_of_max", floor_value: 10, show_at_most: 0, backfill: "disabled", backfill_trigger: "on_slot_exhaustion" }
              : { ...first.settings, floor_type: "percentage_of_max", floor_value: 90, show_at_most: 2, backfill: "enabled", backfill_trigger: fill },
          },
        ],
      },
    });
  const saveClick = async () => admin.patch(auctionUrl, { data: { click_behavior: click } });
  const order = fill === null ? [saveShare, saveClick] : [saveClick, saveShare];
  for (const step of order) {
    const res = await step();
    expect(res.ok(), `${await res.text()}`).toBe(true);
  }
}

function shellUrl(): string {
  return `http://${seeded.host}:${PW_PORT}/lg/${seeded.slug}`;
}

// Funnel to its results page: shared page, "Yes", zip, Continue -> /lg/auction.
async function reachResults(page: Page): Promise<void> {
  await page.goto(shellUrl(), { waitUntil: "load" });
  await expect(page.locator('#lg-funnel-root[data-lg-ready="1"]')).toHaveCount(1, { timeout: 10_000 });
  await page.locator("[data-lg-continue]").first().click();
  const s1 = page.locator('[data-lg-section][data-lg-index="1"]');
  await s1.locator('[data-lg-choice="true"]').click();
  const s2 = page.locator('[data-lg-section][data-lg-index="2"]');
  await expect(s2).toBeVisible();
  await s2.locator("[data-lg-input]").first().fill("90210");
  await Promise.all([
    page.waitForResponse((r) => r.url().includes("/lg/auction"), { timeout: 20_000 }),
    s2.locator("[data-lg-continue]").click(),
  ]);
  await expect(page.locator("[data-lg-banners]")).toBeVisible();
}

const card = (page: Page, name: string) => page.locator("a.lg-banner", { hasText: name });
const root = (page: Page) => page.locator("#lg-funnel-root");

test.describe("ticket 11 D3: click opens a new tab and hides that company", () => {
  test("new_tab_hide: a click opens a second page, the company leaves the results, the last click shows the no-results state", async ({ page, context }) => {
    test.setTimeout(90_000);
    await configure("new_tab_hide", null);
    await reachResults(page);
    await expect(page.locator("a.lg-banner")).toHaveCount(2);
    await expect(card(page, "Acme Life")).toHaveAttribute("data-lg-hide-on-click", "1");
    await expect(card(page, "Acme Life")).toHaveAttribute("target", "_blank");

    const [popup] = await Promise.all([context.waitForEvent("page"), card(page, "Acme Life").click()]);
    expect(popup, "a second page opened").toBeTruthy();
    await popup.close();
    // The results page stays on the funnel and loses only that company.
    expect(page.url()).toContain(`/lg/${seeded.slug}`);
    await expect(card(page, "Acme Life")).toBeHidden();
    await expect(card(page, "Zenith Shield")).toBeVisible();
    await expect(root(page)).not.toHaveAttribute("data-lg-auction", "unfilled");

    // Last click: nothing is left and there is no "nothing else left" card.
    const [popup2] = await Promise.all([context.waitForEvent("page"), card(page, "Zenith Shield").click()]);
    await popup2.close();
    await expect(page.locator("a.lg-banner:visible")).toHaveCount(0);
    await expect(root(page)).toHaveAttribute("data-lg-auction", "unfilled");
    await expect(page.locator("[data-lg-no-match]")).toBeVisible();
  });

  test("new_tab_hide with 'When nothing else is left': the spare card appears after the last click, then the no-results state", async ({ page, context }) => {
    test.setTimeout(90_000);
    await configure("new_tab_hide", "on_nothing_left");
    await reachResults(page);
    // Acme is shown; Zenith is on the page as the hidden "nothing else left" spare.
    await expect(card(page, "Acme Life")).toBeVisible();
    await expect(page.locator('a.lg-banner[data-lg-reserve="empty"]')).toHaveCount(1);
    await expect(card(page, "Zenith Shield")).toHaveAttribute("data-lg-reserve", "empty");
    await expect(card(page, "Zenith Shield")).toBeHidden();

    const [popup] = await Promise.all([context.waitForEvent("page"), card(page, "Acme Life").click()]);
    await popup.close();
    await expect(card(page, "Acme Life")).toBeHidden();
    await expect(card(page, "Zenith Shield")).toBeVisible();
    await expect(root(page)).not.toHaveAttribute("data-lg-auction", "unfilled");

    const [popup2] = await Promise.all([context.waitForEvent("page"), card(page, "Zenith Shield").click()]);
    await popup2.close();
    await expect(page.locator("a.lg-banner:visible")).toHaveCount(0);
    await expect(root(page)).toHaveAttribute("data-lg-auction", "unfilled");
    await expect(page.locator("[data-lg-no-match]")).toBeVisible();
  });

  test("keep: today's behaviour, the click leaves in the same tab and the cards carry no flag", async ({ page, context }) => {
    test.setTimeout(90_000);
    await configure("keep", null);
    await reachResults(page);
    const first = card(page, "Acme Life");
    await expect(first).toBeVisible();
    await expect(first).not.toHaveAttribute("data-lg-hide-on-click", /.*/);
    await expect(first).not.toHaveAttribute("target", /.*/);
    await expect(first).not.toHaveAttribute("onclick", /.*/);
    let opened = 0;
    context.on("page", () => { opened += 1; });
    await Promise.all([page.waitForURL(/\/health/, { timeout: 15_000 }), first.click()]);
    expect(opened, "no second page opened").toBe(0);
  });
});
