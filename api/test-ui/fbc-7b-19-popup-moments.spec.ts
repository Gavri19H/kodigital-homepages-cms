import { expect, test } from "@playwright/test";
import { POPUP_ENDED_EVENT } from "../src/public/leadgen/dynamic/l7/popups-model";
import type { DynEventEnvelope } from "../src/public/leadgen/dynamic/shared/moments";
import { activityQuestion, seedQuote, visual } from "./dyn-l6-seed";
import { settingsUrl } from "./dyn-l7-seed";
import { startPartnerMock } from "./dyn-l11-mock";
import { area, cell, connector, connectorsPath } from "./dyn-l11-seed";
import { createSection, json, LG_API, ORIGIN, ready, REAL_CHROME_UA, shellUrl } from "./leadgen-rework-acceptance-helpers";

test.use({ baseURL: ORIGIN, userAgent: REAL_CHROME_UA, serviceWorkers: "block",
  contextOptions: { reducedMotion: "reduce" },
  launchOptions: { args: ["--host-resolver-rules=MAP *.e2e.test 127.0.0.1"] } });
test.describe.configure({ timeout: 90_000 });
let partner: Awaited<ReturnType<typeof startPartnerMock>>;
test.beforeAll(async () => { partner = await startPartnerMock(); });
test.afterAll(async () => { await partner?.close(); });

test("reports the pause question and exit offer with only the three funnel screens taking positions", async ({ page, request }, info) => {
  const quote = await seedQuote(request, [
    { name: "Start" },
    { name: "Preparing your plan", parts: [visual("loader", { kind: "ring",
      fill: { mode: "time", seconds: 10, show: "percent", pause_for_popup: true } })] },
    { name: "Your plan" },
  ]);
  const [start, preparing, finish] = quote.screens.map(s => s.public_id);
  const ask = await createSection(request, quote.slug + " activity", [activityQuestion], {
    display_mode: "popup", continue_mode: "auto_advance", continue_placement: "inside_unit",
  });
  const exit = await createSection(request, quote.slug + " exit", [
    { type: "TextBlock", question_id: "exit-text", props: { role: "body", text: "Stay and see your plan." } },
  ], { display_mode: "popup", continue_mode: "button" });
  await json(await request.put(settingsUrl(quote.quoteId), { data: { rules: [
    { id: "pause", popup: ask.public_id, where: [preparing], trigger: { kind: "time_on_screen", seconds: 1 }, once: "screen_visit" },
    { id: "exit", popup: exit.public_id, where: [preparing], trigger: { kind: "back_press" }, once: false },
  ] } }), "save pause and exit rules");
  await json(await request.put(`${LG_API}/funnels/${quote.funnelId}/frame`, { data: {
    frame_config_json: { template: "centered", back: { style: "text", position: "in_card", history_fallback: false } },
  } }), "place the frame Back button");
  const hook = connector("web");
  const plan = area([hook], {
    screen_seen: [cell(hook, "screen_seen")], popup_shown: [cell(hook, "popup_shown")],
    popup_answered: [cell(hook, "popup_answered")], popup_converted: [cell(hook, "popup_converted")],
    popup_closed: [cell(hook, "popup_closed")],
  });
  await json(await request.put(connectorsPath({ quotePublicId: quote.quoteId }), { data: plan }), "save the local event plan");

  const url = shellUrl(quote.host, quote.slug);
  const localOrigins = new Set([ORIGIN, new URL(url).origin]);
  await page.route("**/*", route => localOrigins.has(new URL(route.request().url()).origin) ? route.continue() : route.abort());
  const intake: DynEventEnvelope[] = [];
  page.on("request", req => {
    if (req.method() === "POST" && new URL(req.url()).pathname === "/lg/dyn/events") intake.push(req.postDataJSON().envelope);
  });
  await page.goto(url);
  await ready(page);
  const log = await page.evaluateHandle(names => {
    const events: [string, Record<string, unknown>][] = [];
    for (const name of names) window.addEventListener(name, event => events.push([name, (event as CustomEvent).detail]));
    return events;
  }, ["popup_shown", "popup_answered", "popup_converted", POPUP_ENDED_EVENT, "popup_closed"]);
  const section = (id: string) => page.locator(`[data-lg-section-id="${id}"]`);
  await section(start!).locator("[data-lg-continue]").click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.locator(`[data-lg-section-id="${ask.public_id}"]`)).toBeVisible();
  await dialog.getByRole("radio", { name: "Walk", exact: true }).click();
  await expect(dialog).toBeHidden();
  await expect(section(preparing!)).toBeVisible();
  await page.locator('[data-frame-region="back"] [data-lg-back]').click();
  await expect(dialog.locator(`[data-lg-section-id="${exit.public_id}"]`)).toBeVisible();
  await dialog.getByRole("button", { name: "Close", exact: true }).click();
  await expect(dialog).toBeHidden();
  await section(preparing!).locator("[data-lg-continue]").click();
  await expect(section(finish!)).toBeVisible();
  await expect.poll(() => intake.some(e => e.moment === "screen_seen" && e.props.screen_id === finish)).toBe(true);

  const pauseProps = { popup: ask.public_id, rule: "pause", source: "rule:pause" };
  const exitProps = { popup: exit.public_id, rule: "exit", source: "rule:exit" };
  const expected = [
    ["popup_shown", pauseProps], ["popup_answered", pauseProps], ["popup_converted", pauseProps],
    [POPUP_ENDED_EVENT, { ...pauseProps, reason: "answer" }],
    ["popup_shown", exitProps], ["popup_closed", { ...exitProps, reason: "x" }],
  ];
  const events = await log.jsonValue();
  await info.attach("pop-up moments and reported screens", { contentType: "application/json", body: JSON.stringify({ events, intake }, null, 2) });
  expect(events).toEqual(expected);
  expect(intake.filter(e => e.moment !== "screen_seen").map(e => [e.moment, e.props]))
    .toEqual(expected.filter(([name]) => name !== POPUP_ENDED_EVENT));
  expect(intake.filter(e => e.moment === "screen_seen").map(e => [e.props.screen_id, e.props.position]))
    .toEqual([[start, 1], [preparing, 2], [finish, 3]]);
});
