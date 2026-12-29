import { openPlace } from "../test/helpers/quote-tabs";
import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import { installPixelStubs, MOCK_URL, startPartnerMock, type MockRequest } from "./dyn-l11-mock";
import {
  area, cell, connector, connectorsPath, field, fixed, GA4_MEASUREMENT_ID, GOAL_CHOICES, PIXEL_IDS,
  QUESTION_KEYS, saveKey, seedConnectors, seedQuote,
} from "./dyn-l11-seed";
import { ready, shellUrl } from "./leadgen-rework-acceptance-helpers";

test.use({
  launchOptions: { args: ["--host-resolver-rules=MAP *.localhost 127.0.0.1"] },
  trace: "off", video: "off", screenshot: "off",
});

let mock: Awaited<ReturnType<typeof startPartnerMock>>;
test.beforeAll(async () => { mock = await startPartnerMock(); });
test.afterAll(async () => { await mock?.close(); });

test("copies the operator's account plan and delivers each configured event once", async ({ page, request }) => {
  await installPixelStubs(page);
  expect((await request.post(MOCK_URL + "/__reset")).ok()).toBe(true);
  const source = await seedQuote(request, { secret: true });
  const target = await seedQuote(request, { secret: true });
  const app = connector("app_account"), fb = connector("facebook"), amp = connector("amplitude");
  const ga = connector("ga4_server"), loops = connector("loops");
  fb.facebook!.pixel_ids = [PIXEL_IDS[0]];
  const connections = [app, fb, amp, ga, loops];
  const contact = field("email", "ready:m_email", "contact");

  // The saved funnel's operator chose Screen seen on its next screen to submit the form.
  await seedConnectors(request, source, area(connections, {
    email_given: [cell(app, "", [field("email", "ready:m_email")], { op: "register" })],
    screen_seen: [cell(app, "", [field("password", "answer:" + QUESTION_KEYS.password),
      field("firstName", "answer:" + QUESTION_KEYS.firstName)], {
      op: "set_password", rules: { screens: [source.sectionB], how_often: "page", require: ["password"] },
    })],
    account_made: [
      cell(fb, "CompleteRegistration", [], { rules: { only_if_browser_fired: true } }),
      cell(amp, "account_created"), cell(ga, "account_created", [fixed("tid", GA4_MEASUREMENT_ID)]),
      cell(loops, "nameCaptured", [contact]), cell(loops, "accountCreated", [contact]),
    ],
  }));
  const ours = connections.map(c => ({ ...c, id: randomUUID() }));
  await seedConnectors(request, target, area(ours, {}));
  for (const c of ours) {
    if (c.preset === "amplitude" || c.preset === "loops") await saveKey(request, c.id, "api_key", "local-fixture");
    if (c.facebook) await saveKey(request, c.id, "capi_token", "local-fixture");
  }

  await page.goto("/admin/leadgen/quotes/" + target.quotePublicId + "/edit");
  const panel = page.locator('[data-panel="dyn-connectors"]:visible');
  const grid = panel.locator("[data-l11-grid]:visible");
  async function openPlan() {
    await openPlace(page, "dyn-connectors");
    const plan = panel.locator('[data-insp-screen="scr-event-plan"]:visible');
    await expect(plan).toBeVisible();
    if (!await grid.isVisible()) await plan.click();
    await expect(grid).toBeVisible();
  }
  await openPlan();
  await panel.getByRole("button", { name: "Copy plan", exact: true }).click();
  const copy = panel.getByRole("dialog", { name: "Copy plan", exact: true });
  await copy.getByLabel("Saved funnel", { exact: true }).selectOption(source.quotePublicId);
  const rows = copy.locator("[data-l11-copy-cells] tr");
  await expect(rows).toHaveCount(7);
  await expect(rows.locator("td:nth-child(3)")).toHaveText([
    "Set the password", "Create the account", "CompleteRegistration", "account_created", "account_created", "nameCaptured", "accountCreated",
  ]);
  for (const [i, c] of connections.entries()) {
    await copy.locator('[data-l11-source-ref="' + c.id + '"]').selectOption(ours[i]!.id);
  }
  const screen = copy.locator('[data-l11-source-ref="' + source.sectionB + '"]');
  await expect(screen).toHaveValue("");
  const apply = copy.getByRole("button", { name: "Copy", exact: true });
  await expect(apply).toBeDisabled();
  await screen.selectOption(target.sectionB);
  await expect(copy.locator("[data-l11-copy-status]")).toHaveText("7 events will be added.");
  await apply.click();
  await expect(copy).toBeHidden();
  const events = grid.locator("[data-l11-cell-key]:visible");
  await expect(events).toHaveCount(7);
  const [saved] = await Promise.all([
    page.waitForResponse(r => r.request().method() === "PUT" && new URL(r.url()).pathname === connectorsPath(target)),
    panel.locator("[data-l11-save]:visible").click(),
  ]);
  expect(saved.ok()).toBe(true);
  await expect(panel.locator("[data-l11-status]:visible")).toHaveText("Saved");
  await page.reload();
  await openPlan();
  await expect(events).toHaveCount(7);

  const journal = async (): Promise<MockRequest[]> => {
    const response = await request.get(MOCK_URL + "/__requests");
    expect(response.ok()).toBe(true);
    return response.json();
  };
  await page.goto(shellUrl(target.host, target.slug));
  await ready(page);
  const first = page.locator('[data-lg-section-id="' + target.sectionA + '"]');
  await first.locator('[data-lg-input][data-question-id="' + QUESTION_KEYS.firstName + '"]').fill("Robin");
  await first.getByRole("radio", { name: GOAL_CHOICES[0].label }).click();
  const email = first.locator('input[type="email"]');
  await email.fill("member@example.com");
  await email.press("Tab");
  const password = first.locator('input[type="password"]');
  await password.fill("fixture-" + randomUUID());
  await password.press("Tab");
  await expect.poll(async () => (await journal()).filter(r => r.method === "POST" && r.path === "/app/auth/register").length).toBe(1);
  await first.locator("[data-lg-continue]").click();
  await expect(page.locator('[data-lg-section-id="' + target.sectionB + '"]')).toBeVisible();

  await expect.poll(async () => {
    const requests = await journal();
    const browser = requests.filter(r => r.path === "/pixel/facebook").map(r => JSON.parse(r.query.args!));
    const server = requests.filter(r => r.path === "/graph/v20.0/" + PIXEL_IDS[0] + "/events").flatMap(r => r.body.data);
    const ampEvents = requests.filter(r => r.path === "/amp/2/httpapi").flatMap(r => r.body.events);
    return {
      saves: requests.filter(r => r.path === "/app/users/profile" && r.method === "PUT").length,
      browser: browser.map(args => args.slice(0, 3)),
      server: server.map(e => e.event_name),
      sameEvent: Boolean(browser[0]?.[4]?.eventID && browser[0][4].eventID === server[0]?.event_id),
      amplitude: ampEvents.map(e => e.event_type),
      ga4: requests.filter(r => r.path === "/g/collect").map(r => r.query.en),
      loops: requests.filter(r => r.path === "/loops/api/v1/events/send").map(r => r.body.eventName).sort(),
    };
  }, { timeout: 15_000 }).toEqual({
    saves: 1, browser: [["trackSingle", PIXEL_IDS[0], "CompleteRegistration"]],
    server: ["CompleteRegistration"], sameEvent: true, amplitude: ["account_created"], ga4: ["account_created"],
    loops: ["accountCreated", "nameCaptured"],
  });
});
