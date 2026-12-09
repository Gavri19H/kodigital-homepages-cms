import { fileURLToPath } from "node:url";
import { devices, expect, test, type APIRequestContext } from "@playwright/test";
import { seedQuote, useTheme } from "./dyn-l6-seed";
import { IPHONE_UA, json, LG_API, ready, REAL_CHROME_UA, shellUrl } from "./leadgen-rework-acceptance-helpers";

const links = { ios: "/get-app-proof/ios", android: "/get-app-proof/android", other: "/get-app-proof/other" };
const palettes = {
  light: { page_bg: "#F4F6F9", card: "#FFFFFF", text: "#242424" },
  dark: { page_bg: "#17212B", card: "#263543", text: "#F5F7FA" },
};
const visitors = [
  { platform: "ios", userAgent: IPHONE_UA, width: 390, height: 844 },
  { platform: "android", userAgent: devices["Pixel 7"]!.userAgent, width: 390, height: 844 },
  { platform: "other", userAgent: REAL_CHROME_UA, width: 1280, height: 800 },
] as const;

test.use({ locale: "en-US", launchOptions: { args: ["--host-resolver-rules=MAP *.e2e.test 127.0.0.1"] } });
test.describe.configure({ timeout: 120_000 });

async function fixture(request: APIRequestContext, scheme: keyof typeof palettes) {
  const props = { app_store_rating: "4.8", google_play_rating: "4.9", dyn: { button_action: { do: "link", links, new_tab: true } } };
  const quote = await seedQuote(request, [{ name: "Get the app", parts: [{ type: "GetApp", question_id: "download", props }] },
    { name: "Badge looks", parts: ["store_badge", "rating", "button_look"].map(badge_look => ({
      type: "GetApp", question_id: badge_look, props: { ...props, badge_look },
    })) }]);
  const { item } = await json<{ item: { id: string } }>(await request.post(`${LG_API}/themes`, { data: {
    name: `${quote.slug} ${scheme}`,
    roles: { ...palettes[scheme], brand_primary: "#335D72", accent: "#B75C32", success: "#35744A", error: "#A23B42" },
    typography: { headline_font: "Inter", body_font: "Inter", base_px: 16 },
    controls: { field_height: "medium", button_size: "m", corners: "rounded" },
  } }), "create Get the app theme");
  await useTheme(request, quote, item.id);
  return shellUrl(quote.host, quote.slug);
}

for (const scheme of ["light", "dark"] as const) {
  test.describe(`Get the app in the ${scheme} theme`, () => {
    let url: string;
    test.beforeAll(async ({ request }) => { url = await fixture(request, scheme); });
    for (const { platform, userAgent, width, height } of visitors) {
      test.describe(`${platform} at ${width}px`, () => {
        test.use({ userAgent, viewport: { width, height }, colorScheme: scheme });
        test("shows both ratings side by side and opens one device link per tap", async ({ page, context }, info) => {
          await context.route("**/get-app-proof/*", route => route.fulfill({ contentType: "text/plain", body: "Download" }));
          expect((await page.goto(url))?.ok()).toBe(true);
          await ready(page);
          const part = page.locator('[data-lg-dyn-id="download"]');
          const badges = part.getByRole("link");
          const apple = part.getByRole("link", { name: /App Store/ });
          const google = part.getByRole("link", { name: /Google Play/ });
          await expect(badges).toHaveCount(2);
          await expect.poll(() => part.evaluate(el =>
            getComputedStyle(el).getPropertyValue("--lg-dyn-role-text_primary").trim().toUpperCase(),
          )).toBe(palettes[scheme].text);
          await expect(apple.getByText("4.8", { exact: true })).toBeVisible();
          await expect(google.getByText("4.9", { exact: true })).toBeVisible();
          for (const badge of [apple, google]) await expect(badge).toHaveAttribute("href", links[platform]);
          await page.evaluate(() => document.fonts.ready);
          const fit = await badges.evaluateAll(([first, second]) => {
            const a = first!.getBoundingClientRect(), b = second!.getBoundingClientRect();
            return a.top === b.top && a.right <= b.left && a.left >= 0 && b.right <= window.innerWidth &&
              [first!, second!].every(el => el.scrollWidth <= el.clientWidth + 1);
          });
          expect(fit).toBe(true);
          const audit = new URL(`../../../kodigital-homepages-cms-dynfunnel-evidence/AUDIT/A2/walk-forced/FORCED-43-${width}.png`, import.meta.url);
          await info.attach("Walk reference", { path: fileURLToPath(audit), contentType: "image/png" });
          await info.attach("Get the app", { body: await page.screenshot(), contentType: "image/png" });

          const events = await page.evaluateHandle(() => {
            const observed: unknown[] = [];
            window.addEventListener("app_link_opened", event => observed.push((event as CustomEvent).detail));
            return observed;
          });
          const [tab] = await Promise.all([
            context.waitForEvent("page"),
            (platform === "ios" ? google : apple).click(),
          ]);
          await expect(tab).toHaveURL(new URL(links[platform], url).href);
          expect(await events.jsonValue()).toEqual([{ platform, url: links[platform] }]);

          await page.getByRole("button", { name: "Continue", exact: true }).click();
          const looks = page.locator("[data-lg-get-app-look]:visible");
          await expect(looks).toHaveCount(3);
          await expect(looks.locator(".lg-get-app-stars")).toHaveCount(2);
          await expect(looks.locator("a.lg-btn")).toHaveCount(2);
          expect(await looks.evaluateAll(rows => rows.every(row => {
            const [a, b] = Array.from(row.querySelectorAll("a"), link => link.getBoundingClientRect());
            return a && b && a.top === b.top && a.right <= b.left && a.left >= 0 && b.right <= window.innerWidth &&
              Array.from(row.querySelectorAll("*")).every(el => el.getBoundingClientRect().width <= el.parentElement!.getBoundingClientRect().width + 1);
          }))).toBe(true);
          await info.attach("Three badge looks", { body: await page.screenshot(), contentType: "image/png" });
          await info.attach("Walk paywall badges", { path: fileURLToPath(new URL("../cmp-walk/38-00.png", audit)), contentType: "image/png" });
        });
      });
    }
  });
}
