import { execFileSync } from "node:child_process";
import { expect, test } from "@playwright/test";
import {
  d1Query, json, LG_API, LOCAL_D1_NAME, ready, REAL_CHROME_UA, seedRoutingQuote, shellUrl,
} from "./leadgen-rework-acceptance-helpers";

test.use({
  launchOptions: { args: ["--host-resolver-rules=MAP *.e2e.test 127.0.0.1"] },
  userAgent: REAL_CHROME_UA,
});

test("A10: a stored page 1 overlap shows the shared question once on the public route", async ({ page, request }) => {
  const question = "How often do you walk?";
  const seed = await seedRoutingQuote(request, {
    tag: "a10-overlap", sharedHeadline: question, sharedQuestionField: "walks",
    funnels: [{ headline: "Walking habits", field: "habits", pages: 2 }], activate: false,
  });
  // Reproduce an old record before activation and the visitor's first request.
  const sharedSection = `SELECT section_id FROM leadgen_funnel_variant_sections WHERE quote_id = ${seed.quoteId}`;
  const variant = `SELECT v.id FROM leadgen_funnel_variants v JOIN leadgen_funnels f ON f.id = v.funnel_id
    WHERE f.quote_id = ${seed.quoteId}`;
  execFileSync("npx", ["wrangler", "d1", "execute", LOCAL_D1_NAME, "--local", "--command",
    `UPDATE leadgen_funnel_variant_sections SET section_id = (${sharedSection})
     WHERE variant_id = (${variant}) AND position = 0`,
  ], { cwd: process.cwd(), stdio: "pipe", timeout: 120_000 });
  expect(d1Query(`SELECT COUNT(*) AS copies FROM leadgen_funnel_variant_sections
    WHERE section_id = (${sharedSection}) AND (quote_id = ${seed.quoteId} OR variant_id = (${variant}))`))
    .toEqual([{ copies: 2 }]);
  await json(await request.put(`${LG_API}/quotes/${seed.quotePublicId}/activation/${seed.siteId}`, {
    data: { enabled: true, slug: seed.slug },
  }), "activate the seeded quote");

  await page.goto(shellUrl(seed.host, seed.slug));
  await ready(page);
  const shared = page.locator("[data-lg-section]").filter({ has: page.getByText(question, { exact: true }) });
  const headline = shared.getByText(question, { exact: true });
  await expect(headline).toHaveCount(1);
  await expect(headline).toBeVisible();
  await shared.locator('[data-lg-choice="yes"]').click();
  await shared.locator("[data-lg-continue]").click();
  await expect(page.getByText("Walking habits page 2", { exact: true })).toBeVisible();
});
