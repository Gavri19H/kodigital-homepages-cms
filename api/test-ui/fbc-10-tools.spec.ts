import { randomUUID } from "node:crypto";
import { openMore, openPlace } from "../test/helpers/quote-tabs";
import { expect, test } from "@playwright/test";
import { json, LG_API } from "./leadgen-rework-acceptance-helpers";

test.use({ viewport: { width: 1920, height: 1000 } });

test("C1: a new funnel creates its first shared and funnel-page sections from the board", async ({ page, request }) => {
  const activity = "C1-" + randomUUID();
  const quote = await json<{ public_id: string }>(await request.post(LG_API + "/quotes", {
    data: { quote_name: "First section", activity, verticals: ["life", "auto"] },
  }), "create a quote with an empty section library");
  await page.goto("/admin/leadgen/quotes/" + quote.public_id + "/edit");
  await openPlace(page, "activation");
  await expect(page.locator('[data-panel="activation"]')).toBeVisible();

  await openMore(page);
  await page.locator(".builder-why > summary").click();
  await page.locator("#lg-publish-why").getByRole("button", { name: "Add the shared page's first section", exact: true }).click();
  await expect(page.locator('[data-panel="builder"]')).toBeVisible();
  const items = page.locator("[data-template-menu]").getByRole("menuitem");
  await expect(items).toHaveText(["+ New section"]);
  await expect(items.first()).toBeFocused();
  await page.keyboard.press("Enter");
  const shared = page.locator("[data-shared-col] [data-sec-chip]");
  await expect(shared.locator(".lg-sc-name")).toHaveText(["New section"], { timeout: 20_000 });
  const sharedSectionId = await shared.getAttribute("data-section-public-id");

  await page.locator("[data-funnel-col] [data-add-page]").click();
  // The provisional first page has no section picker until the board reads back its page id.
  const card = page.locator("[data-page-card]");
  await expect(card).toHaveAttribute("data-page-public-id", /.+/, { timeout: 20_000 });
  await card.hover();
  await card.locator("[data-add-section]").click();
  await expect(items).toHaveText(["+ New section", "New section"]);
  await items.first().click();
  const placed = page.locator("[data-page-card] [data-sec-chip]");
  await expect(placed.locator(".lg-sc-name")).toHaveText(["New section"], { timeout: 20_000 });
  const funnelSectionId = await placed.getAttribute("data-section-public-id");
  expect(funnelSectionId).not.toBe(sharedSectionId);

  await page.reload();
  await expect(shared).toHaveAttribute("data-section-public-id", sharedSectionId!);
  await expect(placed).toHaveAttribute("data-section-public-id", funnelSectionId!);
  const library = await json<{ items: { public_id: string; section_name: string; vertical: string }[] }>(
    await request.get(LG_API + "/sections", { params: { activity } }), "read the activity's saved sections",
  );
  expect(library.items.map(section => section.public_id).sort()).toEqual([sharedSectionId, funnelSectionId].sort());
  expect(library.items.map(section => [section.section_name, section.vertical])).toEqual([
    ["New section", "life"], ["New section", "life"],
  ]);
});
