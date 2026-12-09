import { createHash } from "node:crypto";
import { expect, test } from "@playwright/test";
import { PRESETS } from "../src/public/leadgen/dynamic/l11/shared/presets";
import { checkoutSection, four, installVisitorStubs, makeSection, offer, plansOnly, seedJourney, walkOfferAnswer } from "./dyn-l9-seed";
import { installPixelStubs, MOCK_URL, startPartnerMock, type MockRequest, type PixelCall } from "./dyn-l11-mock";
import { area, cell, connector, connectorsPath, PIXEL_IDS, saveKey, type Cell, type Connector } from "./dyn-l11-seed";
import { json, ready, shellUrl } from "./leadgen-rework-acceptance-helpers";

test.use({ serviceWorkers: "block", launchOptions: { args: [
  "--host-resolver-rules=MAP *.e2e.test 127.0.0.1", "--unsafely-treat-insecure-origin-as-secure=*.e2e.test",
] } });
let mock: Awaited<ReturnType<typeof startPartnerMock>>;
test.beforeAll(async () => { mock = await startPartnerMock(); });
test.afterAll(async () => { await mock?.close(); });

const email = "Walker@example.test";
const pixel = PIXEL_IDS[0];
function configured(conn: Connector, cells: Omit<Cell, "key" | "connector_id">[]) {
  return cells.map(c => cell(conn, c.event, c.fields, c));
}

test("sends row 8 and I3/I4 before the paywall and matches both row 13 checkout copies", async ({ page, request }, info) => {
  expect((await request.post(MOCK_URL + "/__reset")).ok()).toBe(true);
  await installPixelStubs(page);
  await installVisitorStubs(page, walkOfferAnswer({ sale: "ended", exit: false }));
  const contact = await makeSection(request, "Your email", [{
    type: "EmailInputQuestion", question_id: "contact", question_key: "email", internal_field: "contact_address",
    answer_type: "string", required: true, props: { label: "Email" },
  }]);
  const source = { offer: offer.id };
  const plans = await checkoutSection(request, { source, show: plansOnly });
  const pay = await checkoutSection(request, { source, show: { plans: false, summary: true, payment: true, guarantee: false } });
  const journey = await seedJourney(request, [plans, pay], contact);
  const app = connector("app_account"), fb = connector("facebook"), amp = connector("amplitude");
  fb.facebook!.pixel_ids = [pixel];
  const facebook = PRESETS.facebook_server.defaultCells, amplitude = PRESETS.amplitude.defaultCells;
  const leadAndIdentifies = configured(amp, amplitude.email_given!);
  const saved = area([app, fb, amp], {
    quote_started: configured(fb, facebook.quote_started!),
    email_given: [...configured(app, PRESETS.app_account.defaultCells.email_given!),
      ...configured(fb, facebook.email_given!), ...leadAndIdentifies],
    screen_seen: configured(amp, [amplitude.screen_seen!.find(c => c.event === "step_viewed")!]),
    checkout_opened: configured(fb, facebook.checkout_opened!),
  });
  await json(await request.put(connectorsPath({ quotePublicId: journey.quoteId }), { data: saved }), "save Walk event plan");
  await saveKey(request, amp.id, "api_key", "local-fixture");
  await saveKey(request, fb.id, "capi_token", "local-fixture");

  const trace: { name: string; cells?: string[]; eventId?: string }[] = [];
  page.on("request", req => {
    const url = new URL(req.url());
    if (url.pathname === "/pixel/facebook" && req.method() === "GET") {
      const args = JSON.parse(url.searchParams.get("args")!);
      trace.push({ name: "Facebook " + args[2], eventId: args[4].eventID });
    } else if (url.pathname === "/lg/dyn/events" && req.method() === "POST") {
      const { envelope, cells } = req.postDataJSON();
      const name = envelope.moment === "screen_seen" ? "screen_seen " + envelope.props.screen_id : envelope.moment;
      trace.push({ name, cells, eventId: envelope.event_id });
    }
  });
  let release!: () => void;
  const held = new Promise<void>(resolve => { release = resolve; });
  const register = MOCK_URL + "/app/auth/register";
  await page.route(register, async route => {
    if (route.request().method() === "POST") await held;
    await route.continue();
  });

  try {
    await page.goto(shellUrl(journey.host, journey.slug));
    await ready(page);
    // The mock SDK has drained its initial PageView. Subsequent pixel requests record the live call order.
    await expect.poll(() => trace.some(e => e.name === "Facebook PageView")).toBe(true);
    const screen = (id: string) => page.locator('[data-lg-section-id="' + id + '"]');
    await screen(contact.public_id).locator('input[type="email"]').fill(email);
    await Promise.all([
      page.waitForRequest(r => r.url() === register && r.method() === "POST"),
      screen(contact.public_id).locator("[data-lg-continue]").click(),
    ]);
    await screen(plans.public_id).locator('[data-l9-plan="' + four.key + '"]').click();
    await screen(plans.public_id).locator("[data-lg-continue]").click();
    await expect(screen(pay.public_id)).toBeVisible();
    await expect.poll(() => trace.some(e => e.name === "checkout_opened")).toBe(true);

    const emailPost = trace.filter(e => e.name === "email_given");
    expect(emailPost).toHaveLength(1);
    expect(emailPost[0]!.cells).toEqual(leadAndIdentifies.map(c => c.key));
    const lead = trace.filter(e => e.name === "Facebook Lead");
    expect(lead).toHaveLength(1);
    expect(lead[0]!.eventId).toBe(emailPost[0]!.eventId);
    const nextScreen = trace.findIndex(e => e.name === "screen_seen " + plans.public_id);
    expect(nextScreen).toBeGreaterThan(trace.indexOf(lead[0]!));
    expect(nextScreen).toBeGreaterThan(trace.indexOf(emailPost[0]!));
    expect(trace.findIndex(e => e.name === "checkout_opened")).toBeGreaterThan(nextScreen);
  } finally { release(); }

  const calls = await page.evaluate(() => ((window as Window & { __L11_PIXELS__?: PixelCall[] }).__L11_PIXELS__ ?? [])
    .filter(call => call.vendor === "facebook").map(call => call.args));
  const track = calls.findIndex(args => args[0] === "trackSingle" && args[2] === "InitiateCheckout");
  const eventId = trace.find(e => e.name === "checkout_opened")!.eventId;
  expect(calls[track - 1]).toEqual(["init", pixel, expect.objectContaining({ em: email.toLowerCase() })]);
  expect(calls[track]).toEqual(["trackSingle", pixel, "InitiateCheckout",
    expect.objectContaining({ value: expect.any(Number), currency: "USD" }), { eventID: eventId }]);
  async function partnerReceipts() {
    const journal = await json<MockRequest[]>(await request.get(MOCK_URL + "/__requests"), "read partner deliveries");
    const ampEvents = journal.filter(r => r.path === "/amp/2/httpapi").flatMap(r => r.body.events);
    const metaEvents = journal.filter(r => r.path === "/graph/v20.0/" + pixel + "/events").flatMap(r => r.body.data);
    return {
      leads: ampEvents.filter(e => e.event_type === "lead").length,
      identifies: ampEvents.filter(e => e.event_type === "$identify" && e.user_id === email.toLowerCase()).map(e => e.user_properties),
      checkout: metaEvents.filter(e => e.event_name === "InitiateCheckout"),
    };
  }
  await expect.poll(partnerReceipts, { timeout: 15_000 }).toMatchObject({
    leads: 1, identifies: expect.arrayContaining([
      expect.objectContaining({ $set: { email: email.toLowerCase() }, $setOnce: { first_identified_at: expect.any(String) } }),
      expect.objectContaining({ $set: expect.objectContaining({ quiz_completed: true }) }),
    ]),
    checkout: [{ event_id: eventId, user_data: { em: createHash("sha256").update(email.toLowerCase()).digest("hex") } }],
  });
  const receipts = await partnerReceipts();
  expect(receipts.identifies).toHaveLength(2);
  await info.attach("Event-map rows 8, I3, I4 and 13", { contentType: "application/json", body: JSON.stringify({
    emailCells: leadAndIdentifies.map(c => ({ event: c.event, key: c.key })), requests: trace,
    checkoutMatching: calls[track - 1], receipts,
  }, null, 2) });
});
