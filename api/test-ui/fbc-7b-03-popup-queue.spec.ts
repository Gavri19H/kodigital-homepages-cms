import { expect, test } from "@playwright/test";
import type { PopupRule } from "../src/public/leadgen/dynamic/l7/popups-model";
import { seedPopupQuote, type SeedRule } from "./dyn-l7-seed";
import { ready, REAL_CHROME_UA, shellUrl } from "./leadgen-rework-acceptance-helpers";

test.use({
  launchOptions: { args: ["--host-resolver-rules=MAP *.e2e.test 127.0.0.1"] },
  contextOptions: { reducedMotion: "reduce" }, userAgent: REAL_CHROME_UA,
});
test.describe.configure({ timeout: 90_000 });

test("A26 opens the second timed pop-up after the visitor closes the first", async ({ page, request }) => {
  const rules: (SeedRule & Pick<PopupRule, "if_another_open">)[] = [
    { id: "first", popup: "notice", where: ["start"], once: false, trigger: { kind: "time_on_screen", seconds: 2 } },
    { id: "second", popup: "terms", where: ["start"], once: false, trigger: { kind: "time_on_screen", seconds: 4 },
      if_another_open: "wait_then_open" },
  ];
  const quote = await seedPopupQuote(request, {
    layout: [{ screen: "start", popup: "notice" }, { screen: "paywall", popup: "terms" }], rules,
  });
  await page.clock.install();
  await page.goto(shellUrl(quote.host, quote.slug));
  await ready(page);
  const dialogs = page.locator("[data-lg-dyn-popup-open]");
  const first = dialogs.locator(`[data-lg-section-id="${quote.section("notice").public_id}"]`);
  const second = dialogs.locator(`[data-lg-section-id="${quote.section("terms").public_id}"]`);
  await expect(first).toBeVisible();

  await page.clock.fastForward(2100);
  await expect(first).toBeVisible();
  await expect(second).toHaveCount(0);
  await first.getByRole("button", { name: "Close", exact: true }).click();
  await expect(second).toBeVisible();
  await expect(dialogs).toHaveCount(1);

  await second.getByRole("button", { name: "Close", exact: true }).click();
  await page.clock.fastForward(4000);
  await expect(dialogs).toHaveCount(0);
  await expect(page.locator(`[data-lg-section-id="${quote.section("start").public_id}"]`)).toBeVisible();
});
