import { expect, test, type Page } from "@playwright/test";
import { PRESETS } from "../src/public/leadgen/dynamic/l11/shared/presets";
import type { DynEventEnvelope } from "../src/public/leadgen/dynamic/shared/moments";
import { installPixelStubs, MOCK_URL, type PixelCall } from "./dyn-l11-mock";
import { area, cell, connector, GOAL_CHOICES, PIXEL_IDS, QUESTION_KEYS, seedConnectors, seedQuote } from "./dyn-l11-seed";
import { putFlow } from "./dyn-l12-seed";
import { json, LG_API, ready, shellUrl } from "./leadgen-rework-acceptance-helpers";

test.use({ launchOptions: { args: ["--host-resolver-rules=MAP *.localhost 127.0.0.1"] } });

async function facebookCalls(page: Page, id: string) {
  return page.evaluate(id => {
    const calls = (window as Window & { __L11_PIXELS__?: PixelCall[] }).__L11_PIXELS__ ?? [];
    return calls.filter(call => call.vendor === "facebook" && call.args[1] === id).map(call => call.args);
  }, id);
}

test("the walk Lead refreshes email matching and a returning reload posts only the Results screen", async ({ page, request }) => {
  const quote = await seedQuote(request);
  await json(await request.patch(`${LG_API}/sections/${quote.sectionB}`, {
    data: { headline_text: "Results" },
  }), "name the Results screen");
  await putFlow(request, quote.quotePublicId, { v: 1, remember: { days: 30 } });
  const fb = connector("facebook");
  const hook = connector("web");
  const walkCells = (moment: "quote_started" | "email_given") =>
    PRESETS.facebook_server.defaultCells[moment]?.map(({ event, fields, rules }) => cell(fb, event, fields, { rules }));
  await seedConnectors(request, quote, area([fb, hook], {
    quote_started: walkCells("quote_started"), email_given: walkCells("email_given"),
    screen_seen: [cell(hook, "seen")],
  }));

  await installPixelStubs(page);
  await page.route(MOCK_URL + "/pixel/facebook**", route => route.fulfill({
    status: 204, headers: { "Access-Control-Allow-Origin": "*" },
  }));
  const posts: DynEventEnvelope[] = [];
  await page.route("**/lg/dyn/events", async route => {
    const { envelope } = route.request().postDataJSON() as { envelope: DynEventEnvelope };
    posts.push(envelope);
    await route.fulfill({ json: { ok: true } });
  });
  const seen = () => posts.filter(e => e.moment === "screen_seen").map(e => [e.props.screen_id, e.props.position]);
  await page.goto(shellUrl(quote.host, quote.slug));
  await ready(page);
  const contact = page.locator(`[data-lg-section-id="${quote.sectionA}"]`);
  const results = page.locator(`[data-lg-section-id="${quote.sectionB}"]`);
  await expect(contact).toBeVisible();
  await expect.poll(seen).toEqual([[quote.sectionA, 1]]);
  await contact.locator(`[data-lg-input][data-question-id="${QUESTION_KEYS.firstName}"]`).fill("Robin");
  await contact.getByRole("radio", { name: GOAL_CHOICES[0].label, exact: true }).click();
  const email = contact.locator('input[type="email"]');
  await email.fill("Walker@Example.com");
  await email.press("Tab");
  for (const id of PIXEL_IDS) {
    await expect.poll(async () => (await facebookCalls(page, id)).slice(-3)).toEqual([
      ["trackSingle", id, "PageView", {}, { eventID: expect.any(String) }],
      ["init", id, expect.objectContaining({ em: "walker@example.com" })],
      ["trackSingle", id, "Lead", {}, { eventID: expect.any(String) }],
    ]);
  }

  await contact.locator("[data-lg-continue]").click();
  await expect(results).toBeVisible();
  await expect.poll(seen).toEqual([[quote.sectionA, 1], [quote.sectionB, 2]]);
  await page.waitForFunction(id =>
    JSON.parse(localStorage.getItem("lgd:p:" + id) ?? "null")?.v.section_index === 1 &&
    sessionStorage.getItem("lg-dyn-evq:" + id) === null, quote.quotePublicId);
  posts.length = 0;
  await page.reload();
  await ready(page);
  await page.waitForFunction(() => {
    const engine = (window as Window & { __LG_ENGINE__?: { getState(): { funnel_attempt_id: string } } }).__LG_ENGINE__;
    return Boolean(engine?.getState().funnel_attempt_id);
  });
  await expect(results).toBeVisible();
  await expect(contact).toBeHidden();
  await expect.poll(seen).toEqual([[quote.sectionB, 2]]);
});
