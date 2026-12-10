import { expect, test, type APIRequestContext } from "@playwright/test";
import { choiceQuestion, seedL2Quote } from "./dyn-l2-seed";
import { json, LG_API, ready, REAL_CHROME_UA, shellUrl } from "./leadgen-rework-acceptance-helpers";

test.use({
  launchOptions: { args: ["--host-resolver-rules=MAP *.e2e.test 127.0.0.1"] },
  userAgent: REAL_CHROME_UA,
});
test.describe.configure({ timeout: 120_000 });

const palettes = {
  light: { page_bg: "#F4F6F9", card: "#FFFFFF", text: "#242424" },
  dark: { page_bg: "#17212B", card: "#263543", text: "#F5F7FA" },
};
const messages = {
  Walk: { text: "Your walking route is ready." },
  Swim: { text: "Your swim plan is ready." },
};

async function seedToast(request: APIRequestContext, scheme: keyof typeof palettes) {
  const question = choiceQuestion("activity", "Choose an activity", Object.keys(messages));
  const quote = await seedL2Quote(request, [{
    ...question,
    props: { ...question.props, dyn: { after_answer: { then: "message_stay", messages } } },
  }]);
  const { item } = await json<{ item: { id: string } }>(await request.post(`${LG_API}/themes`, {
    data: {
      name: quote.slug,
      roles: { ...palettes[scheme], brand_primary: "#315D69", accent: "#B75C32", success: "#35744A", error: "#A23B42" },
      extra_roles: { surface_wash: palettes[scheme].card },
      typography: { headline_font: "Inter", body_font: "Inter", base_px: 16 },
      controls: { field_height: "medium", button_size: "m", corners: "rounded" },
      dyn: { toast: { appear: "rise_bottom", leave: "fade_out" } },
    },
  }), "save the short-message theme");
  await json(await request.put(`${LG_API}/funnels/${quote.funnelPublicId}/theme`, {
    data: { theme_json: { theme_id: item.id } },
  }), "assign the saved theme");
  return quote;
}

for (const scheme of ["light", "dark"] as const) {
  for (const width of [390, 1280]) {
    test(`the answer toast rises in the ${scheme} theme at ${width}px`, async ({ page, request }) => {
      const quote = await seedToast(request, scheme);
      await page.setViewportSize({ width, height: 844 });
      await page.emulateMedia({ colorScheme: scheme, reducedMotion: "no-preference" });
      await page.goto(shellUrl(quote.host, quote.slug), { waitUntil: "domcontentloaded" });
      await ready(page);
      const screen = page.locator(`[data-lg-section-id="${quote.first.public_id}"]`);
      const toast = page.locator('[data-l2-toast][role="status"]');
      await screen.locator('button[data-lg-choice="Walk"]').click();
      await expect(toast).toHaveText(messages.Walk.text);

      // Sample the running CSS animation at its endpoints. The L2 sheet has
      // already been injected by the same pack that created this toast.
      const motion = await toast.evaluate(el => {
        const style = getComputedStyle(el);
        const animation = el.getAnimations().find(a =>
          a instanceof CSSAnimation && a.animationName === "lg-dyn-toast-appear");
        if (!animation) throw new Error(`Expected the theme entrance, got ${style.animationName}`);
        animation.pause();
        animation.currentTime = 0;
        const start = el.getBoundingClientRect();
        animation.finish();
        return {
          distance: start.top - el.getBoundingClientRect().top,
          height: start.height,
          pageColor: style.getPropertyValue("--lg-dyn-role-page_background").trim().toLowerCase(),
          leave: style.getPropertyValue("--lg-dyn-toast-leave").trim(),
        };
      });
      expect(motion.height).toBeGreaterThan(0);
      expect(motion.distance).toBeCloseTo(motion.height, 1);
      expect(motion.pageColor).toBe(palettes[scheme].page_bg.toLowerCase());
      expect(motion.leave).toBe("fade_out");

      await page.emulateMedia({ colorScheme: scheme, reducedMotion: "reduce" });
      await screen.locator('button[data-lg-choice="Swim"]').click();
      await expect(toast).toHaveText(messages.Swim.text);
      await expect(toast).toHaveCSS("animation-name", "none");
      await expect(screen).toBeVisible();
    });
  }
}
