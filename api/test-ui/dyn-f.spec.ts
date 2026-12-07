import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { seedDynSliceQuote, seedPlainQuote } from "./dyn-f-seed";
import { activateQuoteOnSite, fetchSectionDetail } from "./leadgen-e-seed";
import { json, LG_API, ready, shellUrl } from "./leadgen-rework-acceptance-helpers";

test.use({ launchOptions: { args: ["--host-resolver-rules=MAP *.e2e.test 127.0.0.1"] } });

const plainEngine = /^\/lg\/runtime\/\d+\.js$/;
const dynamicEngine = /^\/lg\/runtime\/dyn\/engine\.[0-9a-f]{8}\.js$/;

function runtimeScriptSources(page: Page) {
  return page.locator('script[src^="/lg/runtime/"]').evaluateAll((scripts) =>
    scripts.map((script) => script.getAttribute("src")),
  );
}

async function pickAlpha(
  page: Page,
  quote: { sectionA: { public_id: string }; sectionB: { public_id: string } },
  expectedText: string,
): Promise<void> {
  await ready(page);
  const first = page.locator(`[data-lg-section-id="${quote.sectionA.public_id}"]`);
  await first.getByRole("radio", { name: "Alpha", exact: true }).click();
  const next = first.locator("[data-lg-continue]");
  if (await next.isVisible()) await next.click();

  const second = page.locator(`[data-lg-section-id="${quote.sectionB.public_id}"]`);
  await expect(second.getByText(expectedText, { exact: true })).toBeVisible();
}

for (const viewport of [{ width: 375, height: 812 }, { width: 1280, height: 800 }]) {
  const size = `${viewport.width}×${viewport.height}`;

  test(`SF-02 plain quote loads the existing engine only (${size})`, async ({ page, request }) => {
    const quote = await seedPlainQuote(request);
    await page.setViewportSize(viewport);
    const dynamicRequests: string[] = [];
    page.on("request", (req) => {
      const path = new URL(req.url()).pathname;
      if (path.startsWith("/lg/runtime/dyn/")) dynamicRequests.push(path);
    });

    await page.goto(shellUrl(quote.host, quote.slug));
    expect(await runtimeScriptSources(page)).toEqual([expect.stringMatching(plainEngine)]);
    await expect(page.locator("#lg-dyn, #lg-dyn-theme")).toHaveCount(0);
    await pickAlpha(page, quote, "Thanks");
    expect(dynamicRequests).toEqual([]);
  });

  test(`F-6 answer variable shows in a later text (${size})`, async ({ page, request }, testInfo) => {
    const quote = await seedDynSliceQuote(request);
    await page.setViewportSize(viewport);
    await page.goto(shellUrl(quote.host, quote.slug));
    const sources = await runtimeScriptSources(page);
    expect(sources).toContainEqual(expect.stringMatching(dynamicEngine));
    expect(sources).not.toContainEqual(expect.stringMatching(plainEngine));
    await pickAlpha(page, quote, "You picked Alpha");
    await page.screenshot({ path: testInfo.outputPath("answer-variable.png"), fullPage: true });
  });
}

interface QuotePage {
  page_id: string;
  slots: Array<{ candidates: Array<{ section_id: string }> }>;
}

interface QuoteStructure {
  quote: { public_id: string };
  funnels: Array<{
    variants: Array<{ public_id: string }>;
    active_variant_public_id: string;
    active_variant_pages: QuotePage[];
  }>;
  shared_page: QuotePage | null;
}

async function readStructure(request: APIRequestContext, quoteId: string): Promise<QuoteStructure> {
  return json<QuoteStructure>(await request.get(`${LG_API}/quotes/${quoteId}/structure`), `read quote ${quoteId}`);
}

async function duplicateQuote(request: APIRequestContext, quoteId: string, options: { copy_sections?: true } = {}) {
  const copy = await json<{ public_id: string }>(
    await request.post(`${LG_API}/quotes/${quoteId}/duplicate`, { data: options }),
    `duplicate quote ${quoteId}`,
  );
  expect(copy.public_id).not.toBe(quoteId);
  return readStructure(request, copy.public_id);
}

function sectionIdsOnPage(page: QuotePage): string[] {
  return page.slots.flatMap((slot) => slot.candidates.map((candidate) => candidate.section_id));
}

function variantPageSectionIds(quote: QuoteStructure): string[][] {
  return quote.funnels.flatMap((funnel) => {
    // /structure exposes pages for the active variant. It is the only variant on these fixtures.
    expect(funnel.variants.map((variant) => variant.public_id)).toEqual([funnel.active_variant_public_id]);
    return funnel.active_variant_pages.map(sectionIdsOnPage);
  });
}

test("CP-01 copy the screens too gives the copy its own sections", async ({ page, request }) => {
  const quote = await seedDynSliceQuote(request);
  await page.goto(shellUrl(quote.host, quote.slug));
  const copy = await duplicateQuote(request, quote.quotePublicId, { copy_sections: true });
  const original = await readStructure(request, quote.quotePublicId);
  expect(original.shared_page).not.toBeNull();
  const sharedIds = sectionIdsOnPage(original.shared_page!);
  const variantIds = variantPageSectionIds(original);
  expect(sharedIds).toEqual([quote.sectionA.public_id]);
  expect(variantIds).toEqual([[quote.sectionB.public_id]]);

  const copiedPages = variantPageSectionIds(copy);
  expect(copiedPages).toEqual([[expect.any(String)]]);
  const copiedBId = copiedPages[0]![0]!;
  expect(copy.shared_page).not.toBeNull();
  expect(copy.shared_page!.page_id).not.toBe(original.shared_page!.page_id);
  const copiedSharedIds = sectionIdsOnPage(copy.shared_page!);
  expect(copiedSharedIds).toEqual([expect.any(String)]);
  expect(copiedSharedIds).not.toContain(copiedBId);
  const copiedIds = [...copiedSharedIds, ...copiedPages.flat()];
  for (const originalId of [...sharedIds, ...variantIds.flat()]) {
    expect(copiedIds).not.toContain(originalId);
  }

  const copiedB = await fetchSectionDetail(request, copiedBId);
  expect(copiedB.content_json.components).toMatchObject([{
    type: "TextBlock",
    props: { text: "You picked {{v:s1}}", dyn: { vars: { spans: { s1: { var: "answer:dyn_pick" } } } } },
  }]);
  const text = copiedB.content_json.components[0]!;
  const copyText = "Copy text {{v:s1}}";
  text.props = { ...text.props, text: copyText };
  await json(
    await request.patch(`${LG_API}/sections/${copiedBId}`, { data: { content_json: copiedB.content_json } }),
    `edit copied section ${copiedBId}`,
  );
  // Check both persisted rows independently of the public shell cache.
  const savedCopy = await fetchSectionDetail(request, copiedBId);
  expect(savedCopy.content_json.components[0]?.props?.text).toBe(copyText);
  const savedOriginal = await fetchSectionDetail(request, quote.sectionB.public_id);
  expect(savedOriginal.content_json.components[0]?.props?.text).toBe("You picked {{v:s1}}");

  await page.reload();
  await pickAlpha(page, quote, "You picked Alpha");

  const copySlug = `${quote.slug}-copy`;
  await activateQuoteOnSite(request, copy.quote.public_id, quote.siteId, copySlug);
  const response = await page.goto(shellUrl(quote.host, copySlug));
  expect(response?.status()).toBe(200);
  await expect(page.locator("#lg-funnel-root")).toHaveAttribute("data-quote-id", copy.quote.public_id);
  await pickAlpha(page, { sectionA: { public_id: copiedSharedIds[0]! }, sectionB: savedCopy }, "Copy text Alpha");
});

test("CP-01 default copy still shares sections (today's behaviour)", async ({ request }) => {
  const quote = await seedDynSliceQuote(request);
  const copy = await duplicateQuote(request, quote.quotePublicId);
  const original = await readStructure(request, quote.quotePublicId);
  const originalPages = variantPageSectionIds(original);
  expect(originalPages).toEqual([[quote.sectionB.public_id]]);
  expect(variantPageSectionIds(copy)).toEqual(originalPages);
});
