import { expect, test } from "@playwright/test";
import { openPlace } from "../test/helpers/quote-tabs";
import { createProductOffer } from "./dyn-l8-seed";
import { CONTINUE_ONLY, createSection, type Created, json, LG_API, uniqueTag } from "./leadgen-rework-acceptance-helpers";
import { seedActiveSite } from "./listicles-p6-seed";

test.use({ viewport: { width: 1280, height: 900 } });

const messages = {
  dead_end: "Screen 2 has no way forward",
  back_only: "Screen 2 can only go back",
  hidden_screen: "Screen 2 is hidden from every visitor",
  popup_never_opens: "never opens: no trigger",
  raw_code: "“{{v:missing}}” is not a known value",
  payment_keys: "Checkout offer has no payment keys",
} as const;
type Rule = keyof typeof messages;
const fixQueries: Record<Rule, string> = {
  dead_end: "tab=timing",
  back_only: "tab=show%20when",
  hidden_screen: "tab=show%20when",
  popup_never_opens: "tab=content",
  raw_code: "q=copy&tab=content",
  payment_keys: "q=pay&tab=content",
};
type Row = { path: string; severity: string; message: string; fix_url: string };

for (const rule of Object.keys(messages) as Rule[]) {
  for (const live of [false, true]) {
    const shape = live ? "live" : "new";
    test(`${shape} funnel shows ${rule} in the Activation panel and honors its publish level`, async ({ page }, info) => {
      test.setTimeout(120_000);
      const request = page.request;
      const tag = uniqueTag("preflight");
      const site = await seedActiveSite(request, tag + ".e2e.test", tag);
      const quote = await json<Created & { funnels: { variants: Created[] }[] }>(await request.post(LG_API + "/quotes", {
        data: { quote_name: tag, activity: "quote_funnel", verticals: ["life"] },
      }), "create funnel");
      const quoteUrl = LG_API + "/quotes/" + quote.public_id;
      const activation = quoteUrl + "/activation/" + site;
      const variant = quote.funnels[0]!.variants[0]!;
      const shared = await createSection(request, tag + " Welcome", [
        { type: "TwoButtonYesNo", question_id: "coverage", internal_field: "covered", answer_type: "boolean" }, ...CONTINUE_ONLY,
      ]);
      await json(await request.put(quoteUrl + "/shared-page", {
        data: { slots: [{ kind: "fixed", section_id: shared.public_id }] },
      }), "save shared first page");
      const screen = await createSection(request, tag + " Details", CONTINUE_ONLY);
      await json(await request.put(LG_API + "/variants/" + variant.public_id, {
        data: { pages: [{ slots: [{ kind: "fixed", section_id: screen.public_id }] }] },
      }), "place the screen");
      if (live) await json(await request.put(activation, { data: { enabled: true, slug: tag } }), "enable the clean funnel");

      let target = screen;
      if (rule === "popup_never_opens") {
        target = await createSection(request, tag + " Help", CONTINUE_ONLY, { display_mode: "popup" });
        await json(await request.put(LG_API + "/dyn/l7/settings?quote=" + quote.public_id, {
          data: { rules: [{ id: "help", popup: target.public_id, trigger: { kind: "manual" }, where: [], once: true }] },
        }), "save pop-up without an opener");
      } else if (rule === "back_only" || rule === "hidden_screen") {
        const conditions = rule === "back_only" ? [{ when: "dyn:l12:opened_with_back", op: "eq", value: "yes" }]
          : [true, false].map(value => ({ when: "covered", op: "eq", value }));
        await json(await request.put(LG_API + "/dyn/l12/flow?quote_id=" + quote.public_id, {
          data: { v: 1, screens: [{ section: screen.public_id, show_when: { match: "all", conditions } }] },
        }), "save screen rule");
      } else {
        let components: unknown[];
        if (rule === "payment_keys") {
          const offer = await createProductOffer(request, {
            name: tag + " Membership", mode: "test", provider: "stripe", status: "active", price_lists: [],
            codes: { from_link: false, items: [] }, products: [{ name: "Four weeks", kind: "subscription", addon: false,
              regular_cents: 900, interval: { unit: "week", count: 4 }, provider_ref: "price_membership", labels: [] }],
            settings: { wallets: { apple_pay: false, google_pay: false }, labels: [],
              currency: { code: "USD", show: "offer", rates: [] }, ltv: { enabled: false, cache_seconds: 0, timeout_ms: 1000 } },
          });
          components = [{ type: "Checkout", question_id: "pay", props: { source: { offer: offer.id } } }];
        } else {
          const copy = { type: "TextBlock", question_id: "copy", props: { text: rule === "raw_code" ? "{{v:missing}}" : "Details" } };
          components = rule === "raw_code" ? [copy, ...CONTINUE_ONLY] : [copy];
        }
        await json(await request.patch(LG_API + "/sections/" + screen.public_id, {
          data: { content_json: { components } },
        }), "save screen content");
      }

      await page.goto(`/admin/leadgen/quotes/${quote.public_id}/edit`, { waitUntil: "domcontentloaded" });
      await openPlace(page, "activation");
      const publish = page.locator('[data-insp-entry="fn-publish"]:visible');
      await publish.locator('[data-insp-tab-btn="Status"]').click();
      await publish.locator("[data-check-toggle]").click();
      const panel = page.locator("#lg-preflight-panel");
      await expect(panel).toBeVisible();
      await panel.scrollIntoViewIfNeeded();
      await info.attach(`activation-${rule}-${shape}`, { body: await page.screenshot(), contentType: "image/png" });
      // A draft must clear all six blocks. On a live funnel only missing keys still block publishing.
      const blocked = !live || rule === "payment_keys";
      const severity = blocked ? "error" : "warning";
      const row = panel.locator(`[data-problem-path^="activation.check.${rule}."]`);
      await expect(row).toHaveCount(1);
      await expect(row).toHaveAttribute("data-problem-severity", severity);
      await expect(row.getByRole("img", { name: blocked ? "Error" : "Warning", exact: true })).toBeVisible();
      const message = row.locator("[data-check-said]");
      await expect(message).toBeVisible();
      await expect(message).toContainText(messages[rule]);
      // PAGE: Launch strips this prefix from the visible finding. Still require it on the activation response.
      const prefix = live && !blocked && rule !== "popup_never_opens" ? "Old finding on a live funnel: " : "";
      const fix = `/admin/leadgen/sections/${target.public_id}/edit?${fixQueries[rule]}`;
      await expect(row.getByRole("link", { name: "Fix ›", exact: true })).toHaveAttribute("href", fix);
      const chip = blocked ? "Blocked · 1 error" : live && rule === "popup_never_opens" ? "Ready · 2 warnings" : "Ready · 1 warning";
      await expect(publish.locator("#lg-publish-check output")).toHaveText(chip);
      const path = await row.getAttribute("data-problem-path");
      const visibleText = await message.innerText();
      const text = prefix && !visibleText.startsWith(prefix) ? prefix + visibleText : visibleText;
      await publish.locator('[data-insp-tab-btn="Sites"]').click();
      const siteRow = publish.locator(`.lg-site-row[data-site-id="${site}"]`);
      if (await siteRow.getAttribute("open") === null) await siteRow.locator("summary").click();
      await siteRow.locator("[data-site-enabled]").check();
      // An unchanged live address is a no-op.
      const slug = live ? tag + "-edit" : tag;
      await siteRow.locator("[data-site-slug]").fill(slug);
      const writes: string[] = [];
      page.on("request", r => {
        if (r.method() === "PUT" && new URL(r.url()).pathname === activation) writes.push(r.url());
      });
      await siteRow.locator("[data-save-activation]").click();
      // PAGE: a known block opens Check before any PUT. Exercise the same rejection at the server too.
      if (blocked) {
        await expect(panel).toBeVisible();
        await expect(row).toBeVisible();
        expect(writes).toEqual([]);
      }
      const response = blocked
        ? await request.put(activation, { data: { enabled: true, slug } })
        : (await Promise.all([
          page.waitForResponse(r => r.request().method() === "PUT" && new URL(r.url()).pathname === activation),
          page.locator("[data-publish-anyway]").click(),
        ]))[0];
      expect(response.status()).toBe(blocked ? 409 : 200);
      expect(writes).toHaveLength(blocked ? 0 : 1);
      const body = await response.json();
      const problems: Row[] = blocked ? body.problems : body.activation_preflight.problems;
      expect(problems.filter(p => p.path === path)).toEqual([expect.objectContaining({ severity, message: text, fix_url: fix })]);
      expect(problems.filter(p => p.severity === "error").map(p => p.path)).toEqual(blocked ? [path] : []);
      await expect(panel).toHaveAttribute("data-preflight-state", blocked ? "blocked" : "pass");
      if (prefix) expect(visibleText, "PAGE — live finding in Status > Check").toContain(prefix);
    });
  }
}
