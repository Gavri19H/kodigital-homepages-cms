import { expect, test, type APIRequestContext } from "@playwright/test";
import type { LgDynRuntime } from "../src/public/leadgen/dynamic/client/hooks";
import { POPUP_ENDED_EVENT } from "../src/public/leadgen/dynamic/l7/popups-model";
import { EVENT_VISUAL_FINISHED } from "../src/public/leadgen/dynamic/shared/actions";
import { activityQuestion, seedQuote, useTheme, visual } from "./dyn-l6-seed";
import { settingsUrl } from "./dyn-l7-seed";
import { createSection, IPHONE_UA, json, LG_API, ORIGIN, ready, REAL_CHROME_UA, shellUrl } from "./leadgen-rework-acceptance-helpers";

test.use({ baseURL: ORIGIN, serviceWorkers: "block", contextOptions: { reducedMotion: "no-preference" },
  launchOptions: { args: ["--host-resolver-rules=MAP *.e2e.test 127.0.0.1"] } });
test.describe.configure({ timeout: 90_000 });
test.beforeEach(async ({ context }) => {
  const local = new URL(ORIGIN);
  await context.route("**/*", route => {
    const url = new URL(route.request().url());
    const tenant = url.hostname.endsWith(".e2e.test") && url.port === local.port && url.protocol === local.protocol;
    return url.origin === local.origin || tenant ? route.continue() : route.abort();
  });
});

const roles = {
  light: { brand_primary: "#285D97", page_bg: "#F5F7FA", card: "#FFFFFF", text: "#192836" },
  dark: { brand_primary: "#9AC8FF", page_bg: "#17212B", card: "#253340", text: "#F1F6FC" },
};
const emailQuestion = {
  type: "EmailInputQuestion", question_id: "contact", question_key: "plan_email", internal_field: "contact_email",
  required: true, answer_type: "string", props: { label: "Where should we send your plan?" },
};
type Mode = "choice" | "typed";

async function fixture(request: APIRequestContext, mode: Mode, scheme: keyof typeof roles) {
  const quote = await seedQuote(request, [
    { name: "Begin" },
    { name: "Preparing your walking plan", parts: [visual("loader", {
      kind: "ring", title: "Preparing your plan", fill: { mode: "time", seconds: 4, show: "percent", pause_for_popup: true },
    })] },
    { name: "Your plan" },
  ]);
  const { item } = await json<{ item: { id: string } }>(await request.post(`${LG_API}/themes`, { data: {
    name: `${quote.slug} ${scheme}`, roles: { ...roles[scheme], accent: "#C08044", success: "#358753", error: "#B13F45" },
    typography: { headline_font: "Inter", body_font: "Inter", base_px: 16 },
    controls: { field_height: "medium", button_size: "m", corners: "rounded" },
  } }), "create the loader theme");
  await useTheme(request, quote, item.id);
  const parts = mode === "choice" ? [activityQuestion] : [
    emailQuestion, { type: "ContinueButton", question_id: "confirm", props: { label: "Continue" } },
  ];
  const popup = await createSection(request, `${quote.slug} pause question`, parts, {
    display_mode: "popup", continue_mode: mode === "choice" ? "auto_advance" : "button", continue_placement: "inside_unit",
  });
  const loader = quote.screens[1]!.public_id;
  await json(await request.put(settingsUrl(quote.quoteId), { data: { rules: [{
    id: "pause-question", popup: popup.public_id, where: [loader], trigger: { kind: "time_on_screen", seconds: 1 },
    shape: "card", once: "screen_visit",
  }] } }), "show the question one second into the loader");
  return { quote, loader, popup: popup.public_id };
}

for (const width of [390, 1280]) {
  for (const scheme of ["light", "dark"] as const) {
    test.describe(`A25 at ${width}px in the ${scheme} theme`, () => {
      test.use({ viewport: { width, height: width === 390 ? 844 : 800 }, hasTouch: width === 390,
        userAgent: width === 390 ? IPHONE_UA : REAL_CHROME_UA, colorScheme: scheme });
      for (const mode of ["choice", "typed"] as const) {
        test(`saves the ${mode} answer before closing and resumes the loader`, async ({ page, request }, info) => {
          const { quote, loader, popup } = await fixture(request, mode, scheme);
          const field = mode === "choice" ? activityQuestion.internal_field : emailQuestion.internal_field;
          const key = mode === "choice" ? activityQuestion.question_key : emailQuestion.question_key;
          const value = mode === "choice" ? "walk" : "visitor@example.test";
          await page.clock.install();
          await page.goto(shellUrl(quote.host, quote.slug));
          await ready(page);
          await expect.poll(() => page.evaluate(() => (window as unknown as {
            __LG_ENGINE__: { getState(): { funnel_attempt_id: string } };
          }).__LG_ENGINE__.getState().funnel_attempt_id)).toBeTruthy();
          await page.clock.pauseAt(await page.evaluate(() => Date.now() + 1000));

          const screen = page.locator(`[data-lg-section-id="${loader}"]`);
          const count = screen.locator("[data-lg-dyn-count]");
          const percent = async () => parseInt(await count.innerText(), 10);
          const log = await page.evaluateHandle(({ key, field, loader, popup, ended, finished }) => {
            const { __LG_ENGINE__: engine, __LG_DYN__: runtime } = window as unknown as {
              __LG_ENGINE__: { getAnswers(): Record<string, unknown> }; __LG_DYN__: LgDynRuntime;
            };
            const el = document.querySelector(`[data-lg-section-id="${loader}"]`)!;
            const events: { name: string; answer: unknown; percent: number }[] = [];
            const record = (name: string) => events.push({ name, answer: engine.getAnswers()[field],
              percent: parseInt(el.querySelector("[data-lg-dyn-count]")!.textContent!, 10) });
            runtime.register("a25-proof", { answer: answered => { if (answered === key) record("answer"); } });
            for (const name of ["popup_shown", "popup_converted", "popup_closed", ended]) {
              window.addEventListener(name, event => { if ((event as CustomEvent).detail.popup === popup) record(name); });
            }
            el.addEventListener(finished, () => record("finished"));
            return events;
          }, { key, field, loader, popup, ended: POPUP_ENDED_EVENT, finished: EVENT_VISUAL_FINISHED });

          await page.locator(`[data-lg-section-id="${quote.screens[0]!.public_id}"] [data-lg-continue]`).click();
          await expect.poll(async () => {
            if (!await screen.isVisible()) await page.clock.runFor(32);
            return screen.isVisible();
          }).toBe(true);
          await page.clock.runFor(1250);
          const dialog = page.getByRole("dialog");
          await expect(dialog.locator(`[data-lg-section-id="${popup}"]`)).toBeVisible();
          const held = await percent();
          expect(held).toBeGreaterThan(0);
          expect(held).toBeLessThan(50);
          await page.clock.runFor(5000);
          expect(await percent()).toBe(held);

          if (mode === "choice") {
            const answer = dialog.getByRole("radio", { name: "Walk", exact: true });
            if (width === 390) await answer.tap(); else await answer.click();
          } else {
            const input = dialog.locator("[data-lg-input]");
            const submit = dialog.locator("[data-lg-continue]");
            await input.fill("unfinished@");
            await submit.click();
            await page.clock.runFor(250);
            await expect(dialog.locator("[data-lg-error-for='contact_email']")).toBeVisible();
            expect(await percent()).toBe(held);
            await input.fill(value);
            await expect(dialog).toBeVisible();
            await submit.click();
          }
          await page.clock.runFor(350);
          await expect(dialog).toBeHidden();
          await expect(screen).toBeVisible();
          await expect(page.locator(`[data-lg-section-id="${quote.screens[2]!.public_id}"]`)).toBeHidden();
          const closed = await log.jsonValue();
          const names = closed.map(event => event.name);
          expect(names.filter(name => name !== "answer")).toEqual(["popup_shown", "popup_converted", POPUP_ENDED_EVENT]);
          if (mode === "choice") expect(names).toEqual(["popup_shown", "answer", "popup_converted", POPUP_ENDED_EVENT]);
          expect(closed.slice(-2)).toEqual([
            { name: "popup_converted", answer: value, percent: held }, { name: POPUP_ENDED_EVENT, answer: value, percent: held },
          ]);
          await page.clock.runFor(500);
          const resumed = await percent();
          expect(resumed).toBeGreaterThan(held);
          expect(resumed).toBeLessThan(held + 25);
          await page.clock.runFor(4000);
          expect(await percent()).toBe(100);
          const complete = await log.jsonValue();
          expect(complete.filter(event => event.name === "finished")).toHaveLength(1);
          await info.attach("pause-and-ask-events", { body: JSON.stringify(complete, null, 2), contentType: "application/json" });
        });
      }
    });
  }
}
