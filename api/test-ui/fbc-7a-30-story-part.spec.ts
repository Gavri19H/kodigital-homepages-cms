import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { expect, test } from "@playwright/test";
import { seedQuote, useTheme } from "./dyn-l6-seed";
import { IPHONE_UA, json, LG_API, ORIGIN, ready, REAL_CHROME_UA, shellUrl } from "./leadgen-rework-acceptance-helpers";

test.use({ baseURL: ORIGIN, serviceWorkers: "block", contextOptions: { reducedMotion: "reduce" },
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

const themes = {
  light: { page_bg: "#F5F7FA", card: "#FFFFFF", text: "#192836", brand_primary: "#285D97" },
  dark: { page_bg: "#17212B", card: "#253340", text: "#F1F6FC", brand_primary: "#9AC8FF" },
};

for (const width of [390, 1280]) {
  for (const scheme of ["light", "dark"] as const) {
    test.describe(`Story slides, ${scheme} theme, ${width}px`, () => {
      test.use({ viewport: { width, height: width === 390 ? 844 : 800 }, colorScheme: scheme,
        userAgent: width === 390 ? IPHONE_UA : REAL_CHROME_UA });
      test("plays four slides with a picture and a visitor answer, then opens the next screen", async ({ page, request }, info) => {
        const buffer = await readFile(new URL("../../docs/leadgen/source-of-truth/images/Image19.png", import.meta.url));
        const media = await json<{ item: { storage_key: string } }>(await request.post("/api/admin/media/upload", {
          multipart: { file: { name: `story-${randomUUID()}.png`, mimeType: "image/png", buffer } },
        }), "upload the slide picture");
        const slides = [
          { text: "First slide", time: 1.6 },
          { text: "A picture", picture: media.item.storage_key, time: 3 },
          { text: "Hello {{v:name}}", time: 2 },
          { text: "Last slide", time: 1 },
        ];
        const quote = await seedQuote(request, [
          { name: "Your name", parts: [{ type: "FreeTextQuestion", question_id: "name", question_key: "nickname",
            internal_field: "visitor_name", answer_type: "string", props: { label: "Name" } }] },
          { name: "Story", parts: [{ type: "Story", question_id: "story_part", props: {
            slides, dyn: { vars: { spans: { name: { var: "answer:nickname" } } } },
          } }] },
          { name: "Finished" },
        ]);
        await json(await request.patch(`${LG_API}/sections/${quote.screens[1]!.public_id}`, {
          data: { continue_timing: { mode: "slides" } },
        }), "move on when the slides finish");
        const roles = { ...themes[scheme], accent: "#AB6938", success: "#358753", error: "#B13F45" };
        const { item } = await json<{ item: { id: string } }>(await request.post(`${LG_API}/themes`, { data: {
          name: `${quote.slug} ${scheme}`, roles, typography: { headline_font: "Inter", body_font: "Inter", base_px: 16 },
          controls: { field_height: "medium", button_size: "m", corners: "rounded" },
        } }), "create the story theme");
        await useTheme(request, quote, item.id);

        await page.clock.install();
        expect((await page.goto(shellUrl(quote.host, quote.slug)))?.ok()).toBe(true);
        await ready(page);
        const screen = (index: number) => page.locator(`[data-lg-section-id="${quote.screens[index]!.public_id}"]`);
        const waitForScreen = (index: number) => expect.poll(async () => {
          if (!await screen(index).isVisible()) await page.clock.runFor(16);
          return screen(index).isVisible();
        }).toBe(true);
        await screen(0).locator('[data-lg-input][data-lg-field="visitor_name"]').fill("Ari");
        await page.clock.pauseAt(await page.evaluate(() => Date.now() + 1000));
        await screen(0).locator("[data-lg-continue]").press("Enter");
        await waitForScreen(1);
        await page.clock.runFor(100);
        const host = screen(1).locator('[data-lg-dyn="Story"]');
        const active = host.locator("[data-lg-slide-active]");
        await expect(host.locator("[data-lg-slide]")).toHaveCount(4);
        for (const [i, caption] of ["First slide", "A picture", "Hello Ari", "Last slide"].entries()) {
          await expect(active).toHaveText(caption);
          await expect(active).toBeVisible();
          const text = active.locator("[data-lg-story-text]");
          await expect(text).toHaveCSS("text-align", "center");
          await expect(text).toHaveCSS("color", scheme === "light" ? "rgb(25, 40, 54)" : "rgb(241, 246, 252)");
          if (i === 1) {
            const picture = active.locator("img");
            await expect(picture).toHaveAttribute("src", "/media/" + media.item.storage_key);
            await expect.poll(() => picture.evaluate(img => (img as HTMLImageElement).naturalWidth)).toBeGreaterThan(0);
          }
          await info.attach(`story-${scheme}-${width}-slide-${i + 1}`, { body: await screen(1).screenshot(), contentType: "image/png" });
          await page.clock.runFor(slides[i]!.time * 1000);
        }
        await waitForScreen(2);
        await expect(screen(1)).toBeHidden();
      });
    });
  }
}
