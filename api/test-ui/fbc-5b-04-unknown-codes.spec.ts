import { LEADGEN_TEMPLATE_VERSION } from "../src/cache/cache-keys";
import { expect, test } from "@playwright/test";
import { seedQuote } from "./dyn-l6-seed";
import { ready, shellUrl } from "./leadgen-rework-acceptance-helpers";

test.use({ launchOptions: { args: ["--host-resolver-rules=MAP *.e2e.test 127.0.0.1"] } });

const offer = "⏱ This offer ends in {{ minv:s1}}";
const renewal = "We’ve automatically applied the discount to your first month period. After the first month, " +
  "your subscription will be automatically renew{{v:s1} per month and will then be continuously renewed every month " +
  "until you cancel. To cancel, please navigate to the Subscription Page in your account.}ed at the full price of ";
const step = "Screen {{v:s1}}. Unknown {{v:zz}}. Broken {{v:s1}.";

for (const useValues of [true, false]) {
  test(useValues ? "the public paywall removes bad codes and fills the picked value"
    : "the classic public paywall keeps its original copy and script", async ({ request, page }) => {
    const quote = await seedQuote(request, [
      { name: "Your offer", parts: [
        { type: "TextBlock", question_id: "offer", props: { role: "body", text: offer } },
        { type: "TextBlock", question_id: "renewal", props: { role: "legal", text: renewal } },
        { type: "TextBlock", question_id: "step", props: {
          role: "body", text: step, ...(useValues && { dyn: { vars: { spans: { s1: { var: "ready:screen_number" } } } } }),
        } },
      ] },
      { name: "Finish" },
    ]);
    await page.goto(shellUrl(quote.host, quote.slug));
    await ready(page);
    const screen = page.locator(`[data-lg-section-id="${quote.screens[0]!.public_id}"]`);
    const body = screen.locator('[data-question-id="offer"]');
    const legal = screen.locator('[data-question-id="renewal"]');
    const picked = screen.locator('[data-question-id="step"]');
    for (const part of [body, legal, picked]) await expect(part).toBeVisible();

    if (useValues) {
      await expect(body).toHaveText("⏱ This offer ends in");
      await expect(legal).toHaveText(renewal.replace("{{v:s1}", "").replace(".}ed", ".ed"));
      await expect(picked).toHaveText("Screen 1. Unknown . Broken .");
      await expect(picked.locator('[data-lg-var="ready:screen_number"]')).toHaveText("1");
      expect(await screen.innerText()).not.toMatch(/[{}]/);
    } else {
      await expect(page.locator(`script[src="/lg/runtime/${LEADGEN_TEMPLATE_VERSION}.js"]`)).toHaveCount(1);
      await expect(page.locator('script[src^="/lg/runtime/dyn/"]')).toHaveCount(0);
      await expect(body).toHaveText(offer);
      await expect(legal).toHaveText(renewal);
      await expect(picked).toHaveText(step);
    }
  });
}
