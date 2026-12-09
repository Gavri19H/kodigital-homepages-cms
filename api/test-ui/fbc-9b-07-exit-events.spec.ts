import { expect, test, type APIRequestContext } from "@playwright/test";
import { PRESETS } from "../src/public/leadgen/dynamic/l11/shared/presets";
import { POPUP_ENDED_EVENT } from "../src/public/leadgen/dynamic/l7/popups-model";
import { settingsUrl } from "./dyn-l7-seed";
import { assignTheme, checkoutSection, exitList, four, installVisitorStubs, makeSection, offer, plansOnly, seedJourney, twelve, walkOfferAnswer } from "./dyn-l9-seed";
import { installPixelStubs, MOCK_URL, startPartnerMock, type MockRequest } from "./dyn-l11-mock";
import { area, cell, connector, connectorsPath, saveKey } from "./dyn-l11-seed";
import { putFlow } from "./dyn-l12-seed";
import { createSection, IPHONE_UA, json, LG_API, ORIGIN, ready, REAL_CHROME_UA, shellUrl } from "./leadgen-rework-acceptance-helpers";

test.use({ baseURL: ORIGIN, serviceWorkers: "block", contextOptions: { reducedMotion: "reduce" }, launchOptions: { args: [
  "--host-resolver-rules=MAP *.e2e.test 127.0.0.1", "--unsafely-treat-insecure-origin-as-secure=*.e2e.test",
] } });
test.describe.configure({ timeout: 90_000 });
let mock: Awaited<ReturnType<typeof startPartnerMock>>;
test.beforeAll(async () => { mock = await startPartnerMock(); });
test.afterAll(async () => { await mock?.close(); });

const palettes = {
  light: { page_bg: "#F4F6F9", card: "#FFFFFF", text: "#242424" },
  dark: { page_bg: "#17212B", card: "#263543", text: "#F5F7FA" },
};
async function fixture(request: APIRequestContext, scheme: keyof typeof palettes) {
  const quiz = await makeSection(request, "Walking goal", [
    { type: "FreeTextQuestion", question_id: "goal", question_key: "goal", internal_field: "walking_goal", required: true,
      answer_type: "string", props: { label: "What is your walking goal?" } },
    { type: "TwoButtonYesNo", question_id: "confirm", question_key: "confirm", internal_field: "confirmed", required: false,
      answer_type: "boolean", props: { yesLabel: "Use this goal", noLabel: "Edit my goal",
        dyn: { tick_box: { must_tick: true, must_tick_text: "Confirm your goal to continue." } } } },
  ]);
  const paywall = await checkoutSection(request, { source: { offer: offer.id }, show: plansOnly, plans_look: "list" });
  const journey = await seedJourney(request, [paywall], quiz);
  const popup = await createSection(request, "Your exit offer " + journey.quoteId, [
    { type: "TextBlock", question_id: "offer", props: { role: "body", text: "Keep your walking plan at the exit price." } },
    { type: "ContinueButton", question_id: "claim", props: { label: "Claim this offer",
      dyn: { button_action: { do: "price_list", list: exitList.key, close_popup: false } } } },
  ], { display_mode: "popup", continue_mode: "button", continue_placement: "inside_unit" });
  await json(await request.put(settingsUrl(journey.quoteId), { data: { rules: [{
    id: "exit_offer", popup: popup.public_id, where: [paywall.public_id], trigger: { kind: "back_press" },
    once: false, shape: "sheet_card",
  }] } }), "save exit offer");
  await putFlow(request, journey.quoteId, { v: 1, screens: [
    { section: quiz.public_id, report_name: "Walking goal" }, { section: paywall.public_id, back: quiz.public_id },
  ] });
  const { item } = await json<{ item: { id: string } }>(await request.post(LG_API + "/themes", { data: {
    name: "Exit offer " + scheme + " " + journey.quoteId,
    roles: { ...palettes[scheme], brand_primary: "#335D72", accent: "#B75C32", success: "#35744A", error: "#A23B42" },
    typography: { headline_font: "Inter", body_font: "Inter", base_px: 16 },
    controls: { field_height: "medium", button_size: "m", corners: "rounded" },
  } }), "create exit offer theme");
  await assignTheme(request, journey, item.id);
  const amp = connector("amplitude");
  const walk = PRESETS.amplitude.defaultCells;
  const answer = walk.answer!.find(c => c.event === "quiz_answer")!;
  function exitCell(moment: "popup_shown" | "popup_converted" | "popup_closed") {
    const preset = walk[moment]![0]!;
    return cell(amp, preset.event, preset.fields, { rules: { ...preset.rules, screens: [paywall.public_id] } });
  }
  const plan = area([amp], {
    answer: [cell(amp, answer.event, answer.fields, { rules: { screens: [quiz.public_id], parts: ["goal"] } })],
    popup_shown: [exitCell("popup_shown")], popup_converted: [exitCell("popup_converted")], popup_closed: [exitCell("popup_closed")],
  });
  await json(await request.put(connectorsPath({ quotePublicId: journey.quoteId }), { data: plan }), "save Walk event cells");
  await saveKey(request, amp.id, "api_key", "local-fixture");
  return { quiz, paywall, journey };
}

for (const width of [390, 1280]) {
  for (const scheme of ["light", "dark"] as const) {
    test.describe(`Exit offer at ${width}px in the ${scheme} theme`, () => {
      test.use({ viewport: { width, height: width === 390 ? 844 : 800 }, colorScheme: scheme,
        userAgent: width === 390 ? IPHONE_UA : REAL_CHROME_UA });
      test("reports the accepted answer and the selected plans for event-map rows 35–37", async ({ page, request }, info) => {
        expect((await request.post(MOCK_URL + "/__reset")).ok()).toBe(true);
        const { quiz, paywall, journey } = await fixture(request, scheme);
        const url = shellUrl(journey.host, journey.slug);
        await page.route("**/*", route => [ORIGIN, MOCK_URL, new URL(url).origin].includes(new URL(route.request().url()).origin)
          ? route.continue() : route.abort());
        await installPixelStubs(page);
        const response = walkOfferAnswer({ sale: "ended", exit: true });
        const types: Record<string, string> = { [four.key]: "4_week", [twelve.key]: "12_week" };
        await installVisitorStubs(page, { ...response,
          products: response.products.map(product => ({ ...product, plan_type: types[product.key] })) });
        const intake: string[] = [];
        page.on("request", req => {
          if (new URL(req.url()).pathname === "/lg/dyn/events" && req.method() === "POST") {
            intake.push(req.postDataJSON().envelope.moment);
          }
        });
        async function receipts() {
          const journal = await json<MockRequest[]>(await request.get(MOCK_URL + "/__requests"), "read Amplitude stand-in");
          return journal.filter(r => r.method === "POST" && r.path === "/amp/2/httpapi").flatMap(r => r.body.events)
            .map(e => [e.event_type, e.event_type === "quiz_answer" ? e.event_properties.answer : e.event_properties.plan]);
        }
        await page.goto("/health");
        await page.goto(url);
        await ready(page);
        const screen = (id: string) => page.locator('[data-lg-section-id="' + id + '"]');
        const input = screen(quiz.public_id).locator("input[data-lg-input],textarea[data-lg-input]").first();
        const next = screen(quiz.public_id).locator("[data-lg-continue]");
        await input.fill("draft goal");
        await next.click({ force: true });
        await expect(screen(quiz.public_id).locator('[data-lg-error-for="confirmed"]')).toHaveText("Confirm your goal to continue.");
        await expect(screen(paywall.public_id)).toBeHidden();
        expect(intake).not.toContain("answer");
        await input.fill("more energy");
        await screen(quiz.public_id).locator("[data-l2-tick]").check();
        await next.click();
        const plans = screen(paywall.public_id);
        await expect(plans.locator('[data-l9-plan="' + four.key + '"]')).toHaveAttribute("aria-checked", "true");
        await expect.poll(receipts).toEqual([["quiz_answer", "more energy"]]);

        const back = page.locator('[data-frame-region="back"] [data-lg-back]');
        const dialog = page.getByRole("dialog");
        await back.click();
        await expect(dialog.getByRole("button", { name: "Claim this offer" })).toBeVisible();
        await info.attach(`exit-offer-${scheme}-${width}`, { body: await page.screenshot(), contentType: "image/png" });
        const shown = [["quiz_answer", "more energy"], ["exit_intent_shown", "4_week"]];
        await expect.poll(receipts, { timeout: 15_000 }).toEqual(shown);
        await dialog.getByRole("button", { name: "Close", exact: true }).click();
        const dismissed = [...shown, ["exit_intent_dismissed", "4_week"]];
        await expect.poll(receipts, { timeout: 15_000 }).toEqual(dismissed);

        const alternate = plans.locator('[data-l9-plan="' + twelve.key + '"]');
        await alternate.click();
        await expect(alternate).toHaveAttribute("aria-checked", "true");
        await back.click();
        const shownAgain = [...dismissed, ["exit_intent_shown", "12_week"]];
        await expect.poll(receipts, { timeout: 15_000 }).toEqual(shownAgain);
        const claim = dialog.getByRole("button", { name: "Claim this offer" });
        await claim.click();
        await claim.click();
        await expect(dialog).toBeVisible();
        const ended = await page.evaluateHandle(name => {
          const reasons: string[] = [];
          window.addEventListener(name, event => reasons.push((event as CustomEvent).detail.reason));
          return reasons;
        }, POPUP_ENDED_EVENT);
        await page.goBack({ waitUntil: "commit" });
        await expect(dialog).toBeHidden();
        await expect(plans).toBeVisible();
        await expect(screen(quiz.public_id)).toBeHidden();
        expect(await ended.jsonValue()).toEqual(["back"]);
        const expected = [...shownAgain, ["exit_intent_converted", "12_week"]];
        await expect.poll(receipts, { timeout: 15_000 }).toEqual(expected);
        expect(intake).toEqual(["answer", "popup_shown", "popup_closed", "popup_shown", "popup_converted"]);
        await info.attach("Walk row 6 and exit rows 35–37", {
          contentType: "application/json", body: JSON.stringify({ intake, deliveries: await receipts() }, null, 2),
        });
      });
    });
  }
}
