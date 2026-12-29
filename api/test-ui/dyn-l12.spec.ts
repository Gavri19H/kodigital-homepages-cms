import {
  expect, test, type APIRequestContext, type Browser, type BrowserContext, type Locator,
  type Page, type Response, type TestInfo,
} from "@playwright/test";
import { DYN_READY_GLOBAL } from "../src/public/leadgen/dynamic/shared/actions";
import { openPlace } from "../test/helpers/quote-tabs";
import { attachCheckout, createProductOffer, walkLikeOffer } from "./dyn-l8-seed";
import { flowPath, putFlow, seedL12Quote, type L12Quote } from "./dyn-l12-seed";
import { fetchSectionDetail } from "./leadgen-e-seed";
import { json, LG_API, ready, shellUrl, type Created } from "./leadgen-rework-acceptance-helpers";

const desktop = { width: 1280, height: 800 };
type Viewport = typeof desktop;
const dayMs = 24 * 60 * 60 * 1000;

test.use({
  viewport: desktop,
  launchOptions: { args: [
    "--host-resolver-rules=MAP *.e2e.test 127.0.0.1",
    // The local Worker serves HTTP. Allow its test tenants to set the production Secure cookie.
    "--unsafely-treat-insecure-origin-as-secure=*.e2e.test",
  ] },
});
test.setTimeout(120_000);

async function openFlow(page: Page, quote: L12Quote) {
  await page.setViewportSize(desktop);
  await page.goto(`/admin/leadgen/quotes/${quote.quotePublicId}/edit`);
  await openPlace(page, "dyn-flow");
  const tab = page.locator('button.lg-qtab[data-tab="dyn-flow"]:visible');
  await expect(tab).toHaveAccessibleName("Flow");
  const panel = page.locator('[data-panel="dyn-flow"]:has(section[data-l12-flow][data-quote-id])');
  await expect(panel).toBeVisible();
  await expect(panel.locator('[data-insp-entry="fn-visits"]')).toBeVisible();
  return panel;
}

async function saveFlow(page: Page, panel: Locator) {
  const saved = page.waitForResponse(response =>
    response.request().method() === "PUT" && new URL(response.url()).pathname === `${LG_API}/dyn/l12/flow`,
  );
  await panel.locator("[data-l12-save]:visible").click();
  expect((await saved).ok()).toBe(true);
  await expect(panel.locator("[data-l12-status]")).toHaveText("Saved");
}

function localVisitorLink(quote: L12Quote, published: string) {
  const link = new URL(published);
  expect(link.hostname).toBe(quote.host);
  expect(link.pathname).toBe(`/lg/${quote.slug}`);
  // Keep the generated destination and query, using the local Worker's protocol and port.
  const local = new URL(shellUrl(quote.host, quote.slug));
  link.protocol = local.protocol;
  link.port = local.port;
  return link.href;
}

async function addPaywallLink(page: Page, panel: Locator, quote: L12Quote, who: "A returning visitor" | "Anyone") {
  await panel.locator('[data-insp-tab-btn="Links to a screen"]:visible').click();
  await panel.locator("[data-l12-add]:visible").click();
  const row = panel.locator("[data-l12-link]");
  await row.getByLabel("Screen", { exact: true }).selectOption({ label: quote.sectionC.name });
  const audience = row.getByRole("group", { name: "Audience", exact: true });
  await expect(audience.locator('[aria-pressed="true"]')).toHaveText("Returning visitors");
  if (who === "Anyone") await audience.getByRole("button", { name: who, exact: true }).click();
  await saveFlow(page, panel);
  const link = row.locator("[data-l12-site-links] input[readonly]:visible");
  await expect(link).toHaveValue(`https://${quote.host}/lg/${quote.slug}?lg_screen=${quote.sectionC.public_id}`);
  return localVisitorLink(quote, await link.inputValue());
}

async function visit(page: Page, url: string) {
  const response = await page.goto(url);
  if (!response) throw new Error("Visitor navigation returned no document");
  expect(response.status()).toBe(200);
  await ready(page);
  // The ready attribute precedes the attempt response, which can still change the displayed screen.
  await page.waitForFunction(() => {
    const engine = (window as Window & { __LG_ENGINE__?: { getState(): { funnel_attempt_id: string } } }).__LG_ENGINE__;
    return Boolean(engine?.getState().funnel_attempt_id);
  });
  return response;
}

async function newVisitorPage(context: BrowserContext, viewport: Viewport, url: string) {
  const page = await context.newPage();
  await page.setViewportSize(viewport);
  await visit(page, url);
  return page;
}

async function expectScreen(page: Page, section: Created) {
  const visible = page.locator("#lg-funnel-root [data-lg-section-id]:visible");
  await expect(visible).toHaveCount(1);
  await expect(visible).toHaveAttribute("data-lg-section-id", section.public_id);
}

async function walkToPace(page: Page, quote: L12Quote) {
  await expectScreen(page, quote.sectionA);
  await page.getByRole("radio", { name: "Walk more", exact: true }).click();
  await expectScreen(page, quote.sectionB);
}

async function leaveAtPace(context: BrowserContext, viewport: Viewport, quote: L12Quote) {
  const page = await newVisitorPage(context, viewport, shellUrl(quote.host, quote.slug));
  await walkToPace(page, quote);
  await page.close();
}

async function capture(page: Page, testInfo: TestInfo, name: string) {
  await page.screenshot({ path: testInfo.outputPath(`${name}.png`), fullPage: true });
}

async function checkFreshLink(
  browser: Browser, viewport: Viewport, url: string, section: Created, testInfo: TestInfo, screenshot: string,
) {
  const fresh = await browser.newContext({ viewport });
  try {
    const page = await fresh.newPage();
    await visit(page, url);
    await expectScreen(page, section);
    await capture(page, testInfo, screenshot);
  } finally {
    await fresh.close();
  }
}

async function expectExpiry(page: Page, key: string, days: number) {
  const exp = await page.evaluate(key => {
    const item = localStorage.getItem(key);
    return item === null ? null : JSON.parse(item).exp;
  }, key);
  const expected = Date.now() + days * dayMs;
  expect(exp, `${key} expiry`).toBeGreaterThanOrEqual(expected - dayMs);
  expect(exp, `${key} expiry`).toBeLessThanOrEqual(expected + dayMs);
}

async function expectReadyValues(page: Page, expected: Record<string, unknown>) {
  await expect.poll(() => page.evaluate(({ name, keys }) => {
    const store = (window as Window & { [DYN_READY_GLOBAL]?: Record<string, unknown> })[name];
    return Object.fromEntries(keys.map(key => [key, store?.[key]]));
  }, { name: DYN_READY_GLOBAL, keys: Object.keys(expected) } as const)).toEqual(expected);
}

async function expectNoTrackingSetCookie(response: Response) {
  expect(response.request().resourceType()).toBe("document");
  expect(response.headers()["content-type"]).toContain("text/html");
  // Playwright's headers() omits cookie headers. Read all Set-Cookie values from this navigation.
  const cookies = await response.headerValues("set-cookie");
  const setsTrackingCookie = cookies.some(value => /(?:^|[\n,])\s*(?:_fbc|lgd[^=;,\s]*)\s*=/i.test(value));
  expect(setsTrackingCookie, "document sets an _fbc or lgd cookie").toBe(false);
}

async function duplicate(request: APIRequestContext, quoteId: string, options: { copy_sections?: true } = {}) {
  const copy = await json<{ public_id: string }>(
    await request.post(`${LG_API}/quotes/${quoteId}/duplicate`, { data: options }), "duplicate flow quote",
  );
  expect(copy.public_id).not.toBe(quoteId);
  return copy.public_id;
}

async function paywallIdInStructure(request: APIRequestContext, quoteId: string) {
  type VariantPage = { slots: Array<{ candidates: Array<{ section_id: string }> }> };
  const structure = await json<{ funnels: Array<{ active_variant_pages: VariantPage[] }> }>(
    await request.get(`${LG_API}/quotes/${quoteId}/structure`), "read copied quote structure",
  );
  const pages = structure.funnels[0]!.active_variant_pages;
  expect(pages).toHaveLength(2);
  const candidates = pages[1]!.slots[0]!.candidates;
  expect(candidates).toHaveLength(1);
  const sectionId = candidates[0]!.section_id;
  expect(sectionId).toBeTruthy();
  return sectionId;
}

async function readFlow(request: APIRequestContext, id: string) {
  type StoredFlow = { links?: Array<{ id: string; section: string; who: string }>; [key: string]: unknown };
  const result = await json<{ settings: StoredFlow }>(await request.get(flowPath(id)), "read flow settings");
  return result.settings;
}

for (const viewport of [{ width: 375, height: 812 }, desktop]) {
  const size = `${viewport.width}×${viewport.height}`;

  test(`FL-01 remember progress continues where the visitor stopped, and is off by default (${size})`, async ({ page, context, request }, testInfo) => {
    const quote = await seedL12Quote(request);
    const panel = await openFlow(page, quote);
    await panel.locator('[data-insp-tab-btn="Progress"]:visible').click();
    const remember = panel.locator('[data-insp-control="fn-visits/progress/remember-progress"]').getByRole("switch");
    await expect(remember).not.toBeChecked();
    await remember.check();
    const days = panel.locator('[data-insp-control="fn-visits/progress/keep-progress-for"] input:visible');
    await expect(days).toHaveValue("30");
    await days.fill("30");
    await saveFlow(page, panel);

    await leaveAtPace(context, viewport, quote);
    const resumed = await newVisitorPage(context, viewport, shellUrl(quote.host, quote.slug));
    await expectScreen(resumed, quote.sectionB);
    await expectExpiry(resumed, `lgd:p:${quote.quotePublicId}`, 30);
    await capture(resumed, testInfo, "resumed-pace");
    await resumed.getByRole("button", { name: "Back", exact: true }).click();
    await expectScreen(resumed, quote.sectionA);
    await expect(resumed.getByRole("radio", { name: "Walk more", exact: true })).toBeChecked();
    await capture(resumed, testInfo, "restored-goal-answer");

    const plain = await seedL12Quote(request);
    await leaveAtPace(context, viewport, plain);
    const restarted = await newVisitorPage(context, viewport, shellUrl(plain.host, plain.slug));
    await expectScreen(restarted, plain.sectionA);
    await expect(restarted.getByRole("radio", { name: "Walk more", exact: true })).not.toBeChecked();
    expect(await restarted.evaluate(() => Object.keys(localStorage).filter(key => key.startsWith("lgd:p:")))).toEqual([]);
    await capture(restarted, testInfo, "default-goal");
  });

  test(`FL-02 an email link opens a chosen screen for a known visitor (${size})`, async ({ page, context, browser, request }, testInfo) => {
    const quote = await seedL12Quote(request, { v: 1, remember: { days: 30 } });
    const panel = await openFlow(page, quote);
    const returningLink = await addPaywallLink(page, panel, quote, "A returning visitor");

    await leaveAtPace(context, viewport, quote);
    const known = await newVisitorPage(context, viewport, returningLink);
    await expectScreen(known, quote.sectionC);
    await expect(known.getByText("Paywall screen", { exact: true })).toBeVisible();
    await expect.poll(() => known.url().includes("lg_screen")).toBe(false);
    await capture(known, testInfo, "returning-link-paywall");
    await checkFreshLink(browser, viewport, returningLink, quote.sectionA, testInfo, "returning-link-fresh-goal");

    // Both links address the same screen. Replace the returning-only row before testing Anyone.
    await panel.locator("[data-l12-link]").getByRole("button", { name: "Remove", exact: true }).click();
    const anyoneLink = await addPaywallLink(page, panel, quote, "Anyone");
    await checkFreshLink(browser, viewport, anyoneLink, quote.sectionC, testInfo, "anyone-link-fresh-paywall");
  });

  test(`FL-03 first and latest ad, click ids and link codes are kept for 90 days (${size})`, async ({ page, request }, testInfo) => {
    const quote = await seedL12Quote(request, { v: 1, ads: {}, codes: true });
    await page.setViewportSize(viewport);
    const first = await visit(page, shellUrl(quote.host, quote.slug,
      "?utm_source=fb&utm_campaign=c1&fbclid=ABC&gclid=G1&ttclid=T1&aleid=A1&alart=B1&promo=save10&ref=frienda"));
    await expectNoTrackingSetCookie(first);
    await expectReadyValues(page, { "ready:ad_first_source": "fb", "ready:ad_latest_source": "fb" });
    await capture(page, testInfo, "first-ad");

    // A new tab opened by the first page inherits its visit-scoped sessionStorage for link codes.
    const opened = page.waitForEvent("popup");
    await page.evaluate(() => { window.open("about:blank", "_blank"); });
    const next = await opened;
    await next.setViewportSize(viewport);
    const second = await visit(next, shellUrl(quote.host, quote.slug, "?utm_source=google"));
    await expectNoTrackingSetCookie(second);
    await expectReadyValues(next, {
      "ready:ad_first_source": "fb", "ready:ad_first_campaign": "c1", "ready:ad_latest_source": "google",
      "ready:click_fbclid": "ABC", "ready:click_gclid": "G1", "ready:click_ttclid": "T1",
      "ready:click_aleid": "A1", "ready:click_alart": "B1",
      "ready:link_discount_code": "SAVE10", "ready:link_referral_code": "FRIENDA",
      "ready:visitor_id": expect.stringMatching(/^lgv_/),
    });
    await expectExpiry(next, "lgd:ad", 90);
    const fbc = await next.evaluate(() => /(?:^|;\s*)_fbc=([^;]*)/.exec(document.cookie)?.[1]);
    expect(fbc).toMatch(/^fb\.1\.\d{13}\.ABC$/);
    await capture(next, testInfo, "latest-ad");
  });

  test(`WF-12 no consent banner is shown (owner ruling: privacy out of scope) and tracking still works (${size})`, async ({ page, request }, testInfo) => {
    const quote = await seedL12Quote(request, { v: 1, ads: {} });
    await page.setViewportSize(viewport);
    await visit(page, shellUrl(quote.host, quote.slug, "?utm_source=fb"));
    await expectScreen(page, quote.sectionA);
    await expectReadyValues(page, { "ready:ad_first_source": "fb" });
    await expect(page.getByText(/cookie|consent/i).filter({ visible: true })).toHaveCount(0);
    await capture(page, testInfo, "tracking-without-banner");
  });

  test(`DR-11 editing a copy never changes the original (${size})`, async ({ page, request }, testInfo) => {
    const original = await seedL12Quote(request, { v: 1, remember: { days: 30 } });
    const copyId = await duplicate(request, original.quotePublicId, { copy_sections: true });
    const copyC = await paywallIdInStructure(request, copyId);
    expect(copyC).not.toBe(original.sectionC.public_id);
    const section = await fetchSectionDetail(request, copyC);
    const text = section.content_json.components[0]!;
    expect(text).toMatchObject({ type: "TextBlock", props: { text: "Paywall screen" } });
    text.props = { ...text.props, text: "Copy paywall" };
    await json(await request.patch(`${LG_API}/sections/${copyC}`, {
      data: { content_json: section.content_json },
    }), "edit the copied paywall");
    expect((await fetchSectionDetail(request, copyC)).content_json.components[0]?.props?.text).toBe("Copy paywall");
    expect((await fetchSectionDetail(request, original.sectionC.public_id)).content_json.components[0]?.props?.text)
      .toBe("Paywall screen");

    await page.setViewportSize(viewport);
    await visit(page, shellUrl(original.host, original.slug));
    await walkToPace(page, original);
    await page.getByRole("radio", { name: "Easy", exact: true }).click();
    await expectScreen(page, original.sectionC);
    await expect(page.getByText("Paywall screen", { exact: true })).toBeVisible();
    await capture(page, testInfo, "original-paywall-after-copy-edit");
  });

  test(`D13 noindex: a dynamic quote's page stays out of search engines (${size})`, async ({ page, request }, testInfo) => {
    const dynamic = await seedL12Quote(request, { v: 1, test_all: true });
    await page.setViewportSize(viewport);
    const response = await visit(page, shellUrl(dynamic.host, dynamic.slug));
    const html = await response.text();
    const robots = '<meta name="robots" content="noindex">';
    expect(html).toContain(robots);
    expect(html).toMatch(/<script\b[^>]*\bsrc=["']\/lg\/runtime\/dyn\/engine\.[0-9a-f]{8}\.js["']/);
    await expectScreen(page, dynamic.sectionA);
    await capture(page, testInfo, "dynamic-noindex");

    const plain = await seedL12Quote(request);
    const plainResponse = await visit(page, shellUrl(plain.host, plain.slug));
    expect(await plainResponse.text()).toContain(robots);
    await expectScreen(page, plain.sectionA);
    await capture(page, testInfo, "plain-noindex");
  });

  test(`D13 test visits: every-visit test flag and the signed test link (${size})`, async ({ page, context, request }, testInfo) => {
    const marked = await seedL12Quote(request, { v: 1, test_all: true });
    await page.setViewportSize(viewport);
    await visit(page, shellUrl(marked.host, marked.slug));
    await expectReadyValues(page, { "ready:test_visit": true });
    await capture(page, testInfo, "every-visit-test");

    const ordinary = await seedL12Quote(request, { v: 1 });
    await visit(page, shellUrl(ordinary.host, ordinary.slug));
    await expectReadyValues(page, { "ready:test_visit": false });
    await capture(page, testInfo, "ordinary-visit");

    const offer = await createProductOffer(request, walkLikeOffer("paypro"));
    // Test links lists only offers used by this quote.
    await attachCheckout(request, ordinary, { offer: offer.id });
    const panel = await openFlow(page, ordinary);
    await panel.locator('[data-insp-screen="scr-test-links"]').click();
    const mark = panel.locator('[data-insp-control$="/mark-as-a-test-visit"]').getByRole("switch");
    const make = panel.locator('[data-insp-action="test-link"]:visible').filter({ hasText: /^Make test link$/ });
    await expect(mark).toBeChecked();
    const input = panel.locator('[data-insp-control="scr-test-links/content/test-link"] [data-insp-input]');
    async function mint(marked: boolean) {
      const [response] = await Promise.all([
        page.waitForResponse(r => r.request().method() === "POST" && new URL(r.url()).pathname === `${LG_API}/dyn/l8/test-link`),
        make.click(),
      ]);
      expect(response.status()).toBe(200);
      expect(response.request().postDataJSON()).toEqual({
        quote: ordinary.quotePublicId, mark: marked, ...(!marked && { force: offer.id }),
      });
      const result = await response.json() as { url: string };
      await expect(input).toBeVisible();
      await expect.poll(async () => (await input.inputValue()) === result.url, { message: "show the newly minted link" }).toBe(true);
      await expect(input).toHaveValue(marked ? /[?&]lg_test=[^&#]+/ : /[?&]lg_offer=[^&#]+/);
      return localVisitorLink(ordinary, await input.inputValue());
    }
    const url = await mint(true);
    const token = new URL(url).searchParams.get("lg_test");
    expect(Boolean(token), "generated link has a test token in its query").toBe(true);
    const signed = await newVisitorPage(context, viewport, url);
    await expectReadyValues(signed, { "ready:test_visit": true });
    expect(await signed.evaluate(token => sessionStorage.getItem("lgd:test") === token, token)).toBe(true);
    await expect.poll(() => signed.url().includes("lg_test")).toBe(false);
    await capture(signed, testInfo, "signed-test-visit");

    const force = panel.locator('[data-insp-control$="/force-a-product-offer"] select:visible');
    await force.selectOption(offer.id);
    await expect(force.locator("option:checked")).toHaveText(offer.name);
    await mark.uncheck();
    await expect(input).toHaveValue("");
    const forcedUrl = await mint(false);
    expect(new URL(forcedUrl).searchParams.has("lg_test")).toBe(false);
    const forced = await newVisitorPage(context, viewport, forcedUrl);
    await expectReadyValues(forced, { "ready:test_visit": false });
  });
}

test("CP-01-e a copy carries the flow settings", async ({ request }) => {
  const original = await seedL12Quote(request);
  const link = { id: "paywall", section: original.sectionC.public_id, who: "returning" };
  const settings = { v: 1, remember: { days: 30 }, links: [link], ads: {}, codes: true, test_all: true };
  await putFlow(request, original.quotePublicId, settings);
  const saved = await readFlow(request, original.quotePublicId);
  expect(saved).toMatchObject(settings);

  const ownScreens = await duplicate(request, original.quotePublicId, { copy_sections: true });
  const ownC = await paywallIdInStructure(request, ownScreens);
  expect(ownC).not.toBe(original.sectionC.public_id);
  expect(await readFlow(request, ownScreens)).toStrictEqual({ ...saved, links: [{ ...saved.links![0], section: ownC }] });

  const sharedScreens = await duplicate(request, original.quotePublicId);
  expect(await paywallIdInStructure(request, sharedScreens)).toBe(original.sectionC.public_id);
  expect(await readFlow(request, sharedScreens)).toStrictEqual(saved);
});
