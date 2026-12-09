import { expect, test } from "@playwright/test";
import { question, seedPopupQuote } from "./dyn-l7-seed";
import { json, LG_API, ORIGIN, ready, REAL_CHROME_UA, shellUrl } from "./leadgen-rework-acceptance-helpers";

test.use({
  baseURL: ORIGIN, userAgent: REAL_CHROME_UA,
  launchOptions: { args: ["--host-resolver-rules=MAP *.e2e.test 127.0.0.1"] },
});
test.describe.configure({ timeout: 90_000 });

const palettes = {
  light: { page_bg: "#F4F6F9", card: "#FFFFFF", text: "#1A1F36" },
  dark: { page_bg: "#17212B", card: "#263543", text: "#F5F7FA" },
};
const frames = [{ takes: 0.3, page_behind: "dims" }, { takes: 1, page_behind: "dims_blurs" }] as const;

for (const scheme of ["light", "dark"] as const) {
  for (const width of [390, 1280]) {
    for (const frame of frames) {
      test(`exit pop-up uses ${frame.takes}s and ${frame.page_behind} in ${scheme} at ${width}px`, async ({ page, request }, info) => {
        const shape = width === 390 ? "sheet" : "card";
        const quote = await seedPopupQuote(request, {
          theme: { shape, backdrop: 37 },
          layout: [{ screen: "start" }, { screen: "paywall", popup: "notice" }, { screen: "finish" }],
          rules: [{ id: "exit", popup: "notice", trigger: { kind: "leave" }, where: ["paywall"], once: false }],
        });
        await json(await request.patch(`${LG_API}/themes/${quote.themeId}`, { data: {
          roles: { ...quote.roles, ...palettes[scheme] }, dyn: { popups: { ...quote.theme, ...frame } },
        } }), "save the exit pop-up frame");
        await page.setViewportSize({ width, height: 844 });
        await page.emulateMedia({ colorScheme: scheme, reducedMotion: "no-preference" });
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
        const backdrop = dialog.locator(".lg-dyn-popup-backdrop");
        const seconds = frame.takes + "s";
        await expect(panel).toBeVisible();
        await expect(panel).toHaveCSS("animation-name", "lg-dyn-l7-" + shape + "-in");
        await expect(panel).toHaveCSS("animation-duration", seconds);
        await expect(backdrop).toHaveCSS("animation-name", "lg-dyn-l7-backdrop-in");
        await expect(backdrop).toHaveCSS("animation-duration", seconds);
        await expect(backdrop).toHaveCSS("backdrop-filter", frame.page_behind === "dims_blurs" ? "blur(4px)" : "none");
        const colours = await backdrop.evaluate((el, percent) => {
          const reference = document.createElement("span");
          reference.style.backgroundColor = `color-mix(in srgb, var(--lg-dyn-ink-backdrop) ${percent}%, transparent)`;
          el.appendChild(reference);
          const result = {
            page: getComputedStyle(el).getPropertyValue("--lg-dyn-role-page_background").trim().toLowerCase(),
            actual: getComputedStyle(el).backgroundColor, expected: getComputedStyle(reference).backgroundColor,
          };
          reference.remove();
          return result;
        }, quote.theme.backdrop);
        expect(colours.page).toBe(palettes[scheme].page_bg.toLowerCase());
        expect(colours.actual).toBe(colours.expected);
        await info.attach("exit-pop-up", { body: await page.screenshot(), contentType: "image/png" });

        // Capture both computed animations in the click turn, including the shorter 0.3s case.
        const leave = await dialog.evaluate(async host => {
          const panel = host.querySelector("[data-lg-section]")!;
          const backdrop = host.querySelector(".lg-dyn-popup-backdrop")!;
          const started = performance.now();
          const closed = new Promise<number>(resolve =>
            window.addEventListener("popup_closed", () => resolve(performance.now() - started), { once: true }));
          host.querySelector<HTMLButtonElement>("[data-lg-dyn-popup-x]")!.click();
          const animations = [panel, backdrop].map(el => {
            const style = getComputedStyle(el);
            return [style.animationName, style.animationDuration];
          });
          return { animations, elapsed: await closed };
        });
        expect(leave.animations).toEqual([["lg-dyn-l7-out", seconds], ["lg-dyn-l7-out", seconds]]);
        expect(leave.elapsed).toBeGreaterThanOrEqual(frame.takes * 1000 - 20);
        await expect(dialog).toBeHidden();
        await expect(paywall).toBeVisible();

        await page.emulateMedia({ reducedMotion: "reduce" });
        await back.click();
        await expect(panel).toHaveCSS("animation-name", "none");
        await expect(backdrop).toHaveCSS("animation-name", "none");
        expect(await dialog.evaluate(host => {
          host.querySelector<HTMLButtonElement>("[data-lg-dyn-popup-x]")!.click();
          return (host as HTMLElement).hidden;
        })).toBe(true);
      });
    }
  }
}
