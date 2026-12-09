import { fileURLToPath } from "node:url";
import { expect, test } from "@playwright/test";
import type { LgDynRuntime } from "../src/public/leadgen/dynamic/client/hooks";
import type { ButtonAction } from "../src/public/leadgen/dynamic/l4/shared/types";
import type { PopupsSettings } from "../src/public/leadgen/dynamic/l7/popups-model";
import { installPixelStubs } from "./dyn-l11-mock";
import { installVisitorStubs, walkOfferAnswer } from "./dyn-l9-seed";
import { IPHONE_UA, ready, REAL_CHROME_UA } from "./leadgen-rework-acceptance-helpers";

declare const window: Window & {
  __LG_DYN__: LgDynRuntime;
  __LG_ENGINE__?: { getState(): { funnel_attempt_id: string } };
};
const audit = new URL("../../../kodigital-homepages-cms-dynfunnel-evidence/AUDIT/A2/walkA-1280-alt/", import.meta.url);

type Part = { props: { label?: string }; dyn?: { button_action?: ButtonAction } };
type WalkConfig = {
  sections: { section_public_id: string; components: Part[] }[];
  dyn: { quote: { popups: PopupsSettings } };
};
function declineTarget(part: Part) {
  const action = part.dyn?.button_action;
  if (action?.do === "popup_close" && /^No thanks/i.test(part.props.label ?? "")) return action.then_screen;
}

test.use({ serviceWorkers: "block", trace: "off",
  launchOptions: { args: ["--host-resolver-rules=MAP *.e2e.test 127.0.0.1"] } });

for (const scheme of ["light", "dark"] as const) {
  for (const width of [390, 1280]) {
    test.describe(`Walk exit offer, ${scheme}, ${width}px`, () => {
      test.use({ colorScheme: scheme, viewport: { width, height: width === 390 ? 844 : 800 },
        userAgent: width === 390 ? IPHONE_UA : REAL_CHROME_UA });

      test("declining on checkout returns to the paywall and only a fresh Back can open its Back offer", async ({ page }, info) => {
        const key = "FBC_A19_" + scheme.toUpperCase() + "_URL";
        const value = process.env[key];
        if (!value) throw new Error(`Set ${key} to the corrected Walk build's signed ${scheme} test link.`);
        const url = new URL(value);
        expect(url.pathname).toMatch(/^\/lg\/[^/]+$/);
        expect(Boolean(url.searchParams.get("lg_test"))).toBe(true);
        await installPixelStubs(page);
        await page.route("**/lg/dyn/events", route => route.fulfill({ status: 204 }));
        await installVisitorStubs(page, walkOfferAnswer({ sale: "active", exit: true }));
        await page.clock.install();
        await page.goto(new URL("/health", url).href);
        await page.goto(url.href);
        await ready(page);
        await expect.poll(() => page.evaluate(() => Boolean(window.__LG_ENGINE__?.getState().funnel_attempt_id))).toBe(true);

        const config: WalkConfig = JSON.parse((await page.locator("#lg-config").textContent())!);
        const exitOffer = config.sections.find(screen => screen.components.some(declineTarget));
        const paywallId = exitOffer?.components.map(declineTarget).find(Boolean);
        if (!exitOffer || !paywallId) throw new Error("Walk P2 needs its saved No thanks action set to Close, then Walk 38 paywall.");
        const rules = config.dyn.quote.popups.rules;
        expect(rules.some(rule => (!rule.where.length || rule.where.includes(paywallId)) &&
          rule.trigger.kind === "condition" && JSON.stringify(rule.trigger.condition).includes('"dyn:l9:back_from_payment"')),
        "The paywall has its saved Came back from payment without paying rule").toBe(true);
        const exitRule = rules.find(rule => rule.popup === exitOffer.section_public_id && rule.trigger.kind === "back_press");
        const checkoutId = exitRule?.where[0];
        if (!exitRule || !checkoutId) throw new Error("Walk checkout needs its saved Back rule.");
        const section = (id: string) => page.locator(`[data-lg-section-id="${id}"]`);
        const paywall = section(paywallId);
        // Set up at the saved paywall with the normal engine navigation. The checkout
        // tap, both browser Back presses, and the authored decline use the visitor UI.
        const checkout = section(checkoutId);
        if (!(await checkout.isVisible())) {
          if (!(await paywall.isVisible())) {
            await page.evaluate(id => {
              window.__LG_DYN__.register("a19-paywall-entry", { boot(engine) {
                engine.goTo(engine.config.sections.findIndex(screen => screen.section_public_id === id));
              } });
            }, paywallId);
          }
          await expect(paywall).toBeVisible();
          await paywall.locator("[data-lg-dyn-button]").filter({ hasText: /get my plan/i }).first().click();
        }
        await expect(checkout).toBeVisible();
        await expect(checkout.getByRole("button", { name: "Fake pay", exact: true })).toBeVisible();
        const backFromPayment = () => page.evaluate(() => window.__LG_DYN__.c("ruleValue", "dyn:l9:back_from_payment"));
        expect(await backFromPayment()).toBe("no");

        const moments = await page.evaluateHandle(() => {
          const events: { name: string; rule?: string; reason?: string }[] = [];
          for (const name of ["popup_shown", "popup_closed", "popup_converted"]) {
            window.addEventListener(name, event => {
              const { rule, reason } = (event as CustomEvent).detail;
              events.push({ name, rule, ...(reason && { reason }) });
            });
          }
          return events;
        });
        const dialog = page.locator("[data-lg-dyn-popup-open]");
        await page.goBack({ waitUntil: "commit" });
        const decline = dialog.locator(`[data-lg-section-id="${exitRule.popup}"]`).getByText(/^No thanks/i);
        await expect(decline).toBeVisible();
        await info.attach("A2 exit offer reference", { path: fileURLToPath(new URL("39--after-exit-intent.png", audit)), contentType: "image/png" });
        await info.attach("Checkout exit offer", { body: await page.screenshot(), contentType: "image/png" });
        await decline.click();
        await expect(paywall).toBeVisible();
        await expect(checkout).toBeHidden();
        await page.clock.runFor(2100);
        await info.attach("A2 decline reference", { path: fileURLToPath(new URL("39--exit-no-thanks.png", audit)), contentType: "image/png" });
        await info.attach("Paywall after No thanks", { body: await page.screenshot(), contentType: "image/png" });
        expect(await backFromPayment()).toBe("yes");
        expect(await moments.jsonValue()).toEqual([
          { name: "popup_shown", rule: exitRule.id }, { name: "popup_closed", rule: exitRule.id, reason: "action" },
        ]);
        await expect(dialog).toHaveCount(0);

        const paywallBack = rules.filter(rule => (!rule.where.length || rule.where.includes(paywallId)) &&
          (rule.trigger.kind === "leave" || rule.trigger.kind === "back_press"));
        await page.goBack({ waitUntil: "commit" });
        if (paywallBack.length) {
          await expect(dialog).toBeVisible();
          const shown = (await moments.jsonValue()).filter(event => event.name === "popup_shown");
          expect(shown).toHaveLength(2);
          expect(paywallBack.map(rule => rule.id)).toContain(shown[1]!.rule);
        } else {
          // Walk versions with a pointer-only paywall rule let browser Back leave.
          await expect(paywall).toBeHidden();
        }
      });
    });
  }
}
