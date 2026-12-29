import { expect, test } from "@playwright/test";
import { openPlace } from "../test/helpers/quote-tabs";
import type { StructureBody } from "../src/admin/leadgen/quotes-tabs/shared";
import { seedPopupQuote, settingsUrl, type PopupRule } from "./dyn-l7-seed";
import { createSection, json, LG_API } from "./leadgen-rework-acceptance-helpers";

test.describe.configure({ timeout: 90_000 });

for (const width of [1280, 390]) {
  test(`C27 keeps pop-ups out of page pickers before and after a Studio save at ${width}px`, async ({ page, request, context }) => {
    await page.setViewportSize({ width, height: 900 });
    const fixture = await seedPopupQuote(request, {
      layout: [{ screen: "start", popup: "notice" }, { screen: "paywall" }], rules: [],
    });
    const popup = fixture.section("notice");
    const changing = fixture.section("paywall");
    const name = fixture.slug + " library page";
    // The duplicate-Continue warning keeps this actual Studio document open
    // after Save. A full navigation would hide a stale library cache.
    const current = await createSection(request, name, [
      { type: "ContinueButton", question_id: "first_continue" },
      { type: "ContinueButton", question_id: "second_continue" },
    ]);
    await json(await request.put(`${LG_API}/variants/${fixture.variantId}`, {
      data: { pages: [{ name: "Welcome", slots: [{ kind: "fixed", section_id: current.public_id }] }] },
    }), "place the editor section and return the other screen to the library");

    const pageWrites: string[] = [];
    context.on("request", req => {
      const path = new URL(req.url()).pathname;
      if (req.method() !== "GET" && (path.startsWith(LG_API + "/variants/") || path.endsWith("/shared-page"))) {
        pageWrites.push(req.method() + " " + path);
      }
    });
    await page.goto(`/admin/leadgen/sections/${current.public_id}/edit?inspector=2&quote_id=${fixture.quoteId}`);
    const layers = page.locator('[data-rail-tab="layers"]');
    const addTab = page.locator('[data-rail-tab="add"]');
    const outline = page.locator("[data-outline-qid]");
    await expect(outline).toHaveCount(2);
    await addTab.click();
    const add = page.locator("[data-part-palette] .studio-parts");
    const libraryTab = add.getByRole("tab", { name: "Library", exact: true });
    await libraryTab.click();
    const library = add.locator("[data-library-box]");
    const search = library.getByLabel("Search sections");
    const pageChoice = (id: string) => library.locator(`[data-library-section="${id}"]`);
    await expect(pageChoice(current.public_id)).toBeEnabled();
    await expect(pageChoice(changing.public_id)).toHaveAttribute("draggable", "true");
    await expect(pageChoice(popup.public_id)).toHaveCount(0);
    await library.getByRole("button", { name: "life", exact: true }).click();
    await search.fill(fixture.slug + " notice");
    await search.press("ArrowDown");
    await search.press("Enter");
    await expect(library.locator("[data-library-status]")).toHaveText("No sections found.");
    await expect(library.locator("[data-library-sections] li")).toHaveCount(0);
    await library.getByRole("button", { name: "Pop-up sections", exact: true }).click();
    await expect(library.getByRole("heading", { name: "Pop-up sections (their own group)" })).toBeVisible();
    const link = library.locator(`[data-library-popup="${popup.public_id}"]`);
    await expect(link).toHaveAttribute("draggable", "false");
    await expect(page.locator("#lg-studio-canvas-frame")).toBeVisible();
    await link.dragTo(page.locator("#lg-studio-canvas"));
    await expect(outline).toHaveCount(2);
    await expect(library.locator("[data-library-gaps]")).toBeHidden();
    if (width === 1280) await test.info().attach("Add part pop-up group", { body: await add.screenshot(), contentType: "image/png" });

    // Add and Layers share the rail. Reveal the destination while the pointer is held.
    await link.hover();
    await page.mouse.down();
    try {
      await layers.focus();
      await layers.press("Enter");
      await outline.first().hover();
    } finally {
      await page.mouse.up();
    }
    await expect(outline).toHaveCount(2);
    await addTab.click();
    await libraryTab.click();
    await expect(library.locator("[data-library-gaps]")).toBeHidden();
    const [tools] = await Promise.all([context.waitForEvent("page"), link.click()]);
    await expect(tools).toHaveURL(/#tab=dyn-popups$/);
    const rule = tools.locator('[data-panel="dyn-popups"]:visible [data-l7-rule]:visible');
    await expect(rule.locator('[name="popup"]')).toHaveValue(popup.public_id);
    await rule.locator('[name="kind"]').selectOption("leave");
    await rule.locator(`[name="where"][value="${current.public_id}"]`).check();
    await tools.locator("[data-l7-save]:visible").click();
    await expect(tools.locator("[data-l7-status]:visible")).toHaveText("Saved");
    const { rules } = await json<{ rules: PopupRule[] }>(await request.get(settingsUrl(fixture.quoteId)), "read the saved pop-up rule");
    expect(rules).toEqual([expect.objectContaining({ popup: popup.public_id, trigger: { kind: "leave" }, where: [current.public_id] })]);
    await tools.close();

    await add.getByRole("tab", { name: "Parts", exact: true }).click();
    const parts = add.getByRole("searchbox", { name: "Search parts" });
    await parts.fill(fixture.slug + " notice");
    await parts.press("Enter");
    await expect(add.locator("[data-part-results] [data-part-id]")).toHaveCount(0);
    await parts.fill("Pop-up inside a section");
    await parts.press("ArrowDown");
    await expect(add.locator('[data-part-results] [data-part-id="part-popup"]')).toBeFocused();
    await parts.fill("Divider");
    await parts.press("Enter");
    await expect(outline).toHaveCount(3);
    await addTab.click();
    await add.getByRole("tab", { name: "Recent", exact: true }).click();
    await expect(add.locator("#lg-add-recent-panel [data-part-id]")).toHaveCount(1);
    await expect(add.locator("#lg-add-recent-panel [data-part-id]")).toHaveAttribute("data-part-id", "part-divider");

    await libraryTab.click();
    await library.getByRole("button", { name: "Page sections", exact: true }).click();
    await search.fill(fixture.slug + " paywall");
    await expect(pageChoice(changing.public_id)).toBeEnabled();
    await json(await request.patch(`${LG_API}/sections/${changing.public_id}`, { data: { display_mode: "popup" } }), "save the new section kind");
    const documentBeforeSave = await page.evaluate(() => performance.timeOrigin);
    await page.locator("#lg-section-save").click();
    const [saved] = await Promise.all([
      page.waitForResponse(r => r.request().method() === "PATCH" && new URL(r.url()).pathname === LG_API + "/sections/" + current.public_id),
      page.getByRole("button", { name: "Save for all", exact: true }).click(),
    ]);
    expect(saved.ok()).toBe(true);
    expect((await saved.json()).problems).toContainEqual(expect.objectContaining({ message: expect.stringContaining("Continue button") }));
    await expect(library.locator("[data-library-status]")).toHaveText("No sections found.");
    await expect(library.locator("[data-library-sections] li")).toHaveCount(0);
    await library.getByRole("button", { name: "Pop-up sections", exact: true }).click();
    await expect(library.locator(`[data-library-popup="${changing.public_id}"]`)).toBeVisible();
    expect(await page.evaluate(() => performance.timeOrigin)).toBe(documentBeforeSave);
    const warning = page.locator("[data-studio-save-problems]");
    await expect(warning).toBeVisible();
    await expect(warning).toContainText("Continue button");

    await page.goto(`/admin/leadgen/quotes/${fixture.quoteId}/edit#tab=builder`);
    await openPlace(page, "builder");
    for (const selector of ["[data-page-card] [data-add-section]", "[data-shared-col] [data-add-shared-section]"]) {
      await page.locator(selector).first().click();
      const menu = page.locator("[data-template-menu]");
      await expect(menu.getByRole("menuitem", { name, exact: true })).toBeVisible();
      for (const suffix of ["notice", "paywall"]) {
        await expect(menu.getByRole("menuitem", { name: fixture.slug + " " + suffix, exact: true })).toHaveCount(0);
      }
      if (width === 1280 && selector.startsWith("[data-page-card]")) {
        await test.info().attach("Board section picker", { body: await page.screenshot(), contentType: "image/png" });
      }
      await page.keyboard.press("Escape");
    }
    expect(pageWrites).toEqual([]);
    const tree = await json<StructureBody>(await request.get(`${LG_API}/quotes/${fixture.quoteId}/structure`), "read the final page placements");
    expect(tree.shared_page?.sections.map(s => s.section_public_id)).toEqual([fixture.section("start").public_id]);
    expect(tree.funnels[0]!.active_variant_pages?.map(p => p.slots.flatMap(s => s.candidates.map(c => c.section_id)))).toEqual([[current.public_id]]);
  });
}
