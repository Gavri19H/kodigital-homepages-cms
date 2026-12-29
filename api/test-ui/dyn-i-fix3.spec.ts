import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { openPlace } from "../test/helpers/quote-tabs";
import { MOCK_TEST_EVENT_CODE, MOCK_URL, startPartnerMock, type MockRequest } from "./dyn-l11-mock";
import { area, cell, connector, connectorsPath, PIXEL_IDS, saveKey, seedConnectors, seedQuote, vaultPath, type ConnectorsArea } from "./dyn-l11-seed";
import { json, LG_API, ready, shellUrl } from "./leadgen-rework-acceptance-helpers";

test.use({
  launchOptions: { args: ["--host-resolver-rules=MAP *.localhost 127.0.0.1"] },
  serviceWorkers: "block", trace: "off", video: "off", screenshot: "off",
});

let mock: Awaited<ReturnType<typeof startPartnerMock>>;
test.beforeAll(async () => { mock = await startPartnerMock(); });
test.afterAll(async () => { await mock?.close(); });
test.beforeEach(async ({ context, request }) => {
  await context.route("**/*", route => {
    const host = new URL(route.request().url()).hostname;
    const local = host === "127.0.0.1" || host === "localhost" || host === "[::1]" || host.endsWith(".localhost");
    return local ? route.continue() : route.abort();
  });
  expect((await request.post(MOCK_URL + "/__reset")).ok()).toBe(true);
});

async function openConnectors(page: Page, quoteId: string) {
  await page.goto("/admin/leadgen/quotes/" + quoteId + "/edit");
  await openPlace(page, "dyn-connectors");
  const panel = page.locator('[data-panel="dyn-connectors"]');
  await expect(panel).toBeVisible();
  return panel;
}

async function journal(request: APIRequestContext) {
  return json<MockRequest[]>(await request.get(MOCK_URL + "/__requests"), "partner journal");
}

test("an ordinary link to a test-marked quote sends test CAPI and Amplitude events and skips fbq", async ({ page, request }) => {
  const quote = await seedQuote(request);
  const fb = connector("facebook");
  const amp = connector("amplitude");
  await seedConnectors(request, quote, area([fb, amp], {
    email_given: [cell(fb, "Lead", [], { rules: { only_if_browser_fired: true } }), cell(amp, "lead_captured")],
  }));
  await saveKey(request, fb.id, "capi_token", "fixture-only-capi");
  await saveKey(request, fb.id, "test_event_code", MOCK_TEST_EVENT_CODE);
  await saveKey(request, amp.id, "api_key", "fixture-only-amplitude");

  await page.goto("/admin/leadgen/quotes/" + quote.quotePublicId + "/edit");
  await openPlace(page, "dyn-flow");
  const flow = page.locator('[data-panel="dyn-flow"]:visible');
  await flow.locator('[data-insp-screen="scr-test-links"]').click();
  const allVisits = flow.locator('[data-insp-control="scr-test-links/content/treat-every-visit-as-a-test"]');
  await flow.locator('[data-insp-entry="scr-test-links"]:visible').waitFor();
  const fold = flow.locator('details:not([open]):has([data-insp-control$="/treat-every-visit-as-a-test"]) > summary:visible');
  if (await fold.count()) await fold.click();
  await allVisits.getByRole("switch").check();
  const [saved] = await Promise.all([
    page.waitForResponse(r => r.request().method() === "PUT" && new URL(r.url()).pathname === LG_API + "/dyn/l12/flow"),
    flow.locator("[data-l12-save]:visible").click(),
  ]);
  expect(saved.ok(), `Test all visits returned HTTP ${saved.status()}`).toBe(true);
  await expect(flow.locator("[data-l12-status]:visible")).toHaveText("Saved");

  await page.addInitScript(() => {
    const calls: unknown[][] = [];
    Object.assign(window, { __fbqCalls: calls, fbq: (...args: unknown[]) => calls.push(args) });
  });
  await page.goto(shellUrl(quote.host, quote.slug));
  await ready(page);
  const email = page.locator('[data-lg-section-id="' + quote.sectionA + '"] input[type="email"]');
  await email.fill("visitor@example.com");
  await email.press("Tab");

  const posts = async () => (await journal(request)).filter(r => r.method === "POST");
  await expect.poll(async () => (await posts()).length, { timeout: 12_000 }).toBe(3);
  const sent = await posts();
  for (const id of PIXEL_IDS) {
    const capi = sent.find(r => r.path === "/graph/v20.0/" + id + "/events");
    expect(capi?.body).toMatchObject({ test_event_code: "<present>", data: [{ event_name: "Lead" }] });
    expect(capi?.matchesTestEventCode).toBe(true);
  }
  expect(sent.find(r => r.path === "/amp/2/httpapi")?.body.events).toMatchObject([
    { event_type: "lead_captured", event_properties: { test: true } },
  ]);
  expect(await page.evaluate(() => (window as Window & { __fbqCalls?: unknown[][] }).__fbqCalls)).toEqual([]);
});

test("editing a copied connector key leaves the original key's last four characters intact", async ({ page, request }) => {
  const quote = await seedQuote(request);
  const amp = connector("amplitude");
  await seedConnectors(request, quote, area([amp], { quote_started: [cell(amp, "page_view")] }));
  await saveKey(request, amp.id, "api_key", "fixture-original-1111");
  const copy = await json<{ public_id: string }>(await request.post(LG_API + "/quotes/" + quote.quotePublicId + "/duplicate", {
    data: {},
  }), "duplicate quote");
  const copied = await json<ConnectorsArea>(await request.get(connectorsPath({ quotePublicId: copy.public_id })), "copied connectors");
  expect(copied.connectors).toHaveLength(1);
  const copiedId = copied.connectors[0]!.id;
  expect(copiedId).not.toBe(amp.id);
  expect(copied.plan[0]!.cells[0]!.connector_id).toBe(copiedId);

  const panel = await openConnectors(page, copy.public_id);
  const card = panel.locator(`[data-l11-card="${copiedId}"]:visible`);
  await card.locator("[data-l11-edit]").click();
  const editor = card.locator("[data-l11-editor]:visible");
  await expect(editor.getByText("•••• 1111", { exact: true })).toBeVisible();
  await editor.getByRole("button", { name: "Replace", exact: true }).click();
  await editor.getByLabel("Amplitude API key").fill("fixture-copy-2222");
  await editor.getByRole("button", { name: "Save key", exact: true }).click();
  await expect(editor.getByText("•••• 2222", { exact: true })).toBeVisible();
  const keys = async (id: string) => json(await request.get(vaultPath(id)), "connector key metadata");
  expect(await keys(copiedId)).toEqual([expect.objectContaining({ name: "api_key", last4: "2222" })]);
  expect(await keys(amp.id)).toEqual([expect.objectContaining({ name: "api_key", last4: "1111" })]);
});

test("reloading with an unsaved connector prompts before leaving the quote", async ({ page, request }) => {
  const quote = await seedQuote(request);
  const dialogs: string[] = [];
  page.on("dialog", async dialog => {
    dialogs.push(dialog.type());
    await dialog.accept();
  });
  await openConnectors(page, quote.quotePublicId);
  await page.reload();
  expect(dialogs).toEqual([]);

  const panel = await openConnectors(page, quote.quotePublicId);
  await panel.getByRole("button", { name: "+ Connection", exact: true }).click();
  await panel.locator('[data-l11-choice="web"]').click();
  const editor = panel.locator("[data-l11-editor]");
  await editor.getByLabel("Name", { exact: true }).fill("Unsaved partner");
  const requestFold = editor.locator("details").filter({ has: page.locator("summary", { hasText: /^Request$/ }) });
  if (await requestFold.getAttribute("open") === null) await requestFold.locator(":scope > summary").click();
  await editor.getByLabel("Address", { exact: true }).fill(MOCK_URL + "/hook/unsaved");
  await editor.getByRole("button", { name: "Done", exact: true }).click();
  await expect(panel.locator("[data-l11-status]")).toHaveText("Unsaved changes");
  await page.reload();
  expect(dialogs).toEqual(["beforeunload"]);
});
