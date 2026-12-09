import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { question, seedPopupQuote, type SeedRule } from "./dyn-l7-seed";
import { json, LG_API, ORIGIN, ready, REAL_CHROME_UA, shellUrl } from "./leadgen-rework-acceptance-helpers";

test.use({ baseURL: ORIGIN, userAgent: REAL_CHROME_UA,
  launchOptions: { args: ["--host-resolver-rules=MAP *.e2e.test 127.0.0.1"] } });
test.describe.configure({ timeout: 90_000 });

const palettes = {
  light: { page_bg: "#F4F6F9", card: "#FFFFFF", text: "#1A1F36" },
  dark: { page_bg: "#17212B", card: "#263543", text: "#F5F7FA" },
};
const height = 844;

async function openExit(page: Page, request: APIRequestContext, scheme: keyof typeof palettes, width: number,
  frame: { shape: "card" | "full"; close_button: "none" | "top_right"; tap_outside_closes: boolean }, fullRule = false) {
  const exit: SeedRule & { shape?: "full" } = {
    id: "exit", popup: "notice", where: ["paywall"], once: false, trigger: { kind: "leave" },
  };
  if (fullRule) exit.shape = "full";
  const quote = await seedPopupQuote(request, {
    layout: [{ screen: "start" }, { screen: "paywall", popup: "notice" }, { screen: "finish" }], rules: [exit],
  });
  await json(await request.patch(`${LG_API}/themes/${quote.themeId}`, { data: {
    roles: { ...quote.roles, ...palettes[scheme] },
    dyn: { popups: { ...quote.theme, ...frame, width_desktop: 400 } },
  } }), "save the pop-up frame on the assigned theme");
  await page.setViewportSize({ width, height });
  await page.emulateMedia({ colorScheme: scheme, reducedMotion: "reduce" });
  await page.goto(shellUrl(quote.host, quote.slug));
  await ready(page);
  const start = page.locator(`[data-lg-section-id="${quote.section("start").public_id}"]`);
  const paywall = page.locator(`[data-lg-section-id="${quote.section("paywall").public_id}"]`);
  await start.getByRole("radio", { name: question.match.label, exact: true }).click();
  await start.locator("[data-lg-continue]").click();
  await expect(paywall).toBeVisible();
  const back = page.locator('[data-frame-region="back"] [data-lg-back]');
  await back.click();
  const dialog = page.getByRole("dialog");
  const panel = dialog.locator(`[data-lg-section-id="${quote.section("notice").public_id}"]`);
  await expect(panel).toBeVisible();
  return { back, dialog, panel, paywall, close: dialog.getByRole("button", { name: "Close", exact: true }) };
}

for (const scheme of ["light", "dark"] as const) {
  for (const width of [390, 1280]) {
    for (const closeButton of ["none", "top_right"] as const) {
      test(`exit card with ${closeButton} in ${scheme} at ${width}px`, async ({ page, request }, info) => {
        const tapOutside = closeButton === "top_right";
        const p = await openExit(page, request, scheme, width, {
          shape: "card", close_button: closeButton, tap_outside_closes: tapOutside,
        });
        await expect(p.dialog).toHaveClass(/lg-dyn-popup--card/);
        await expect(p.panel).toHaveCSS("width", width === 1280 ? "400px" : "342px");
        if (width === 1280 && closeButton === "none") {
          await page.setViewportSize({ width: 390, height });
          await expect(p.panel).toHaveCSS("width", "342px");
          await page.setViewportSize({ width, height });
          await expect(p.panel).toHaveCSS("width", "400px");
        }
        await expect(p.close).toHaveCount(closeButton === "none" ? 0 : 1);
        if (closeButton === "top_right") {
          const panel = (await p.panel.boundingBox())!, button = (await p.close.boundingBox())!;
          expect(button.y).toBeCloseTo(panel.y, 0);
          expect(button.x + button.width).toBeCloseTo(panel.x + panel.width, 0);
        }
        await info.attach("exit-card", { body: await page.screenshot(), contentType: "image/png" });
        await p.dialog.locator(".lg-dyn-popup-backdrop").click({ position: { x: 4, y: 4 } });
        if (tapOutside) {
          await expect(p.dialog).toBeHidden();
          await p.back.click();
          await p.close.click();
        } else {
          await expect(p.panel).toBeVisible();
          await p.panel.locator("[data-lg-continue]").click();
        }
        await expect(p.dialog).toBeHidden();
        await expect(p.paywall).toBeVisible();
      });
    }

    test(`full-screen exit in ${scheme} at ${width}px`, async ({ page, request }, info) => {
      const fullRule = width === 1280;
      const p = await openExit(page, request, scheme, width, {
        shape: fullRule ? "card" : "full", close_button: "none", tap_outside_closes: false,
      }, fullRule);
      await expect(p.dialog).toHaveClass(/lg-dyn-popup--full/);
      expect(await p.panel.boundingBox()).toEqual({ x: 0, y: 0, width, height });
      await expect(p.panel).toHaveCSS("border-radius", "0px");
      const colour = palettes[scheme].card;
      const rgb = [1, 3, 5].map(i => parseInt(colour.slice(i, i + 2), 16)).join(", ");
      await expect(p.panel).toHaveCSS("background-color", `rgb(${rgb})`);
      await expect(p.close).toHaveCount(0);
      await info.attach("full-screen-exit", { body: await page.screenshot(), contentType: "image/png" });
      await page.keyboard.press("Escape");
      await expect(p.dialog).toBeHidden();
      await expect(p.paywall).toBeVisible();
    });
  }
}
