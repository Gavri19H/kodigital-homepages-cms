import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import { PRESETS } from "../src/public/leadgen/dynamic/l11/shared/presets";
import { installPixelStubs, MOCK_URL, startPartnerMock, type MockRequest } from "./dyn-l11-mock";
import { area, cell, connector, connectorsPath, saveKey } from "./dyn-l11-seed";
import { putFlow } from "./dyn-l12-seed";
import { activateQuoteOnSite } from "./leadgen-e-seed";
import { createSection, json, LG_API, ready, shellUrl } from "./leadgen-rework-acceptance-helpers";
import { seedSharedFirstPage } from "./leadgen-shared-page-seed";
import { retryingRequest, seedActiveSite } from "./listicles-p6-seed";

test.use({ launchOptions: { args: ["--host-resolver-rules=MAP *.localhost 127.0.0.1"] } });
let mock: Awaited<ReturnType<typeof startPartnerMock>>;
test.beforeAll(async () => { mock = await startPartnerMock(); });
test.afterAll(async () => { await mock?.close(); });

test("delivers event-map rows 2, 6 and 30 and the named profile fields on a saved funnel", async ({ page, request }) => {
  await installPixelStubs(page);
  expect((await request.post(MOCK_URL + "/__reset")).ok()).toBe(true);
  const admin = retryingRequest(request);
  const tag = "names-" + randomUUID();
  const host = tag + ".localhost";
  const site = await seedActiveSite(request, host, tag);
  const quiz = await createSection(admin, "Contact " + tag, [
    { type: "FreeTextQuestion", question_id: "who", internal_field: "field_one", question_key: "first_name",
      answer_type: "string", required: true, props: { label: "First name" } },
    { type: "ButtonAnswerGroup", question_id: "goal", internal_field: "field_two", question_key: "primary_goal",
      answer_type: "enum", required: true, choices: [{ label: "More energy", value: "health_energy", analytics_id: "energy" }],
      props: { label: "Your goal", auto_advance: false } },
    { type: "EmailInputQuestion", question_id: "mail", internal_field: "field_three", question_key: "email",
      answer_type: "string", required: true, props: { label: "Email" } },
    { type: "ContinueButton", question_id: "next", props: { label: "Continue" } },
  ], { headline_text: "Welcome!", continue_mode: "button" });

  const offerName = "Offer details " + tag;
  const offer = await createSection(admin, offerName, [
    ...["summary", "detail"].map(question_id => ({ type: "TextBlock", question_id, props: {
      role: "body", text: "Plan for {{v:person}}", dyn: { vars: { spans: { person: { var: "answer:first_name" } } } },
    } })),
    { type: "BackButton", question_id: "back", props: { label: "Back" } },
  ], { headline_text: "Choose a plan" });
  const quote = await json<{ public_id: string; funnels: { variants: { public_id: string }[] }[] }>(
    await admin.post(LG_API + "/quotes", { data: { quote_name: tag, activity: "quote_funnel", verticals: ["life"] } }), "create quote");
  const variant = quote.funnels[0]!.variants[0]!.public_id;
  await json(await admin.put(LG_API + "/variants/" + variant, { data: { sections: [{ section_id: offer.id, position: 0 }] } }), "place offer");
  await seedSharedFirstPage(admin, quote.public_id, [quiz.id]);
  await putFlow(admin, quote.public_id, { v: 1, screens: [{ section: quiz.public_id, report_name: "Quiz intake" }] });

  const amp = connector("amplitude"), app = connector("app_account");
  const events = PRESETS.amplitude.defaultCells;
  const view = events.screen_seen!.find(c => c.event === "step_viewed")!;
  const answer = events.answer!.find(c => c.event === "quiz_answer")!;
  const seen = events.part_seen![0]!;
  const register = PRESETS.app_account.defaultCells.email_given![0]!;
  const plan = area([amp, app], {
    screen_seen: [cell(amp, view.event, view.fields)],
    answer: [cell(amp, answer.event, answer.fields, { rules: { screens: [quiz.public_id], parts: ["goal"] } })],
    part_seen: [cell(amp, seen.event, seen.fields, { rules: { screens: [offer.public_id], parts: ["summary", "detail"] } })],
    email_given: [
      cell(app, "", register.fields, { op: "register", rules: register.rules }),
      cell(app, "", PRESETS.app_account.operations!.profile.fields.filter(f => ["firstName", "primaryGoal"].includes(f.name)), { op: "profile" }),
    ],
  });
  await json(await admin.put(connectorsPath({ quotePublicId: quote.public_id }), { data: plan }), "save connector mappings");
  await saveKey(admin, amp.id, "api_key", "local-fixture");
  await activateQuoteOnSite(admin, quote.public_id, site, tag);

  async function journal(): Promise<MockRequest[]> {
    return json(await request.get(MOCK_URL + "/__requests"), "read stand-in requests");
  }
  async function properties(event: string): Promise<Record<string, unknown>[]> {
    return (await journal()).filter(r => r.method === "POST" && r.path === "/amp/2/httpapi")
      .flatMap(r => r.body.events).filter(e => e.event_type === event).map(e => e.event_properties);
  }

  await page.goto(shellUrl(host, tag));
  await ready(page);
  const first = page.locator('[data-lg-section-id="' + quiz.public_id + '"]');
  const second = page.locator('[data-lg-section-id="' + offer.public_id + '"]');
  await first.locator('input[data-question-id="who"]').fill("Robin");
  await first.getByRole("radio", { name: "More energy", exact: true }).click();
  const email = first.locator('input[type="email"]');
  await email.fill("robin@example.test");
  await email.press("Tab");
  await expect.poll(async () => (await journal()).filter(r => r.method === "PUT" && r.path === "/app/users/profile").map(r => r.body),
    { timeout: 15_000 }).toEqual([{ firstName: "Robin", primaryGoal: "health_energy" }]);

  // Walk 6620ff0 analytics.ts:1541–1545,1595–1599,1613–1615 and controller.ts:1821–1832.
  await expect.poll(() => properties("quiz_answer")).toMatchObject([{
    step: "Quiz intake", step_name: "Quiz intake", step_number: 1, answer: "health_energy", funnel_version: "v3",
  }]);
  for (const visit of [1, 2]) {
    await first.locator("[data-lg-continue]").click();
    await expect(second).toBeVisible();
    for (const id of ["summary", "detail"]) {
      const part = second.locator('[data-question-id="' + id + '"]');
      await expect(part).toHaveText("Plan for Robin");
      await part.scrollIntoViewIfNeeded();
    }
    const expected = Array.from({ length: visit }, () => [offerName, "Plan for Robin", "v3"]);
    await expect.poll(async () => (await properties("paywall_section_viewed")).map(p => [p.step, p.section, p.funnel_version]),
      { timeout: 15_000 }).toEqual(expected);
    if (visit === 1) {
      await second.locator('[data-lg-back][data-question-id="back"]').click();
      await expect(first).toBeVisible();
    }
  }
  await expect.poll(async () => (await properties("step_viewed")).map(p => [p.step, p.step_index, p.funnel_version]).sort(),
    { timeout: 15_000 }).toEqual([
      ["Quiz intake", 1, "v3"], [offerName, 2, "v3"], ["Quiz intake", 1, "v3"], [offerName, 2, "v3"],
    ].sort());
});
