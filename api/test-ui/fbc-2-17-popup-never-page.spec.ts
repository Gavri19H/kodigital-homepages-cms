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
    const outline = page.locator("[data-outline-qid]:visible");
    await expect(outline).toHaveCount(2);

    // More actions holds two tools. Library sets Kind, Part settings lists the choices for this funnel.
    async function tool(id: "fn-add-part" | "fn-library", tab: string) {
      await page.locator('.studio-topbar summary[title="More actions"]').click();
      await page.locator(`[data-studio-tools] [data-insp-screen="${id}"]`).click();
      const button = page.locator(`[data-insp-entry="${id}"]:visible [data-insp-tab-btn="${tab}"]`);
      await button.click();
      await expect(button).toHaveAttribute("aria-selected", "true");
    }
    const add = page.locator('[data-insp-entry="fn-add-part"]:visible');
    const library = add.locator('[data-insp-tab="From the library"]:visible');
    const search = library.getByRole("textbox", { name: "Search sections", exact: true });
    const sections = library.locator('[data-insp-control$="/sections"] [data-x4-pick][role="button"]:visible');
    const popups = library.locator('[data-insp-control$="/pop-up-sections-their-own-group"]');
    const notice = fixture.slug + " notice";
    const paywall = fixture.slug + " paywall";
    const link = popups.getByRole("button", { name: notice + " · opens as a pop-up", exact: true });
    const find = page.locator('[data-insp-entry="fn-library"]:visible [data-insp-tab="Find"]:visible');
    async function pickKind(kind: "Page sections" | "Pop-up sections") {
      const chip = find.locator(`[data-insp-option="${kind}"]`);
      await chip.click();
      await expect(chip).toHaveAttribute("aria-pressed", "true");
    }
    async function findPopup(label: string, id: string) {
      await tool("fn-library", "Find");
      await find.locator('[data-insp-control="fn-library/find/vertical"] select:visible').selectOption("life");
      const query = find.getByRole("textbox", { name: "Search", exact: true });
      const status = find.locator("[data-fo-library-status]");
      async function filterByName() {
        const [filtered] = await Promise.all([
          page.waitForResponse(r => {
            const url = new URL(r.url());
            return url.pathname === LG_API + "/sections" && url.searchParams.get("search") === label && url.searchParams.get("vertical") === "life";
          }),
          query.fill(label),
        ]);
        expect(filtered.ok()).toBe(true);
        const result = await filtered.json();
        expect(result.items).toEqual([expect.objectContaining({ public_id: id, section_name: label, display_mode: "popup" })]);
        // This count is for the server filter, before the inspector applies Kind.
        await expect(status).toHaveText("1 sections.");
      }
      await pickKind("Page sections");
      await filterByName();
      await expect(find.locator("[data-fo-library] tbody")).toHaveText("No sections found.");
      await expect(find.locator("[data-fo-library-pick]")).toHaveCount(0);
      await pickKind("Pop-up sections");
      // Kind mirrors a second control asynchronously. Run the search with
      // that choice in place so the table is drawn for the selected kind.
      await query.clear();
      await filterByName();
      await expect(find.locator(`[data-fo-library-pick="${id}"]:visible`)).toHaveText(label);
      await tool("fn-add-part", "From the library");
      await search.fill(label);
      await expect(popups.getByText("Pop-up sections (their own group)", { exact: true })).toBeVisible();
      await expect(popups.getByText(label + " · opens as a pop-up", { exact: true })).toBeVisible();
    }

    await tool("fn-add-part", "From the library");
    await search.fill(fixture.slug);
    await expect(sections.filter({ hasText: name })).toBeEnabled();
    const pageChoice = sections.filter({ hasText: paywall });
    await expect(pageChoice).toBeVisible();
    // PAGE: the inspector draws buttons for the library rows but doesn't forward page dragging.
    expect.soft(await pageChoice.evaluate((el: HTMLElement) => el.draggable), "PAGE — draggable page section").toBe(true);
    await expect(sections.filter({ hasText: notice })).toHaveCount(0);
    await search.fill(notice);
    await search.press("ArrowDown");
    await search.press("Enter");
    await expect(sections).toHaveCount(0);
    await findPopup(notice, popup.public_id);
    await expect(link).toHaveJSProperty("draggable", false);
    await expect(page.locator("#lg-studio-canvas-frame")).toBeVisible();
    await link.dragTo(page.locator("#lg-studio-canvas"));
    await expect(outline).toHaveCount(2);
    await expect(page.locator("[data-library-gaps]")).toBeHidden();
    if (width === 1280) await test.info().attach("Add part pop-up group", { body: await add.screenshot(), contentType: "image/png" });

    // The inspector stays beside Layers. Drag the actual pop-up row onto a part too.
    await link.dragTo(outline.first());
    await expect(outline).toHaveCount(2);
    await expect(page.locator("[data-library-gaps]")).toBeHidden();
    const [tools] = await Promise.all([context.waitForEvent("page"), link.click()]);
    await expect(tools).toHaveURL(/#tab=dyn-popups$/);
    const rule = tools.locator('[data-panel="dyn-popups"]:visible [data-l7-rule]:visible');
    await expect(rule.locator('[name="popup"]')).toHaveValue(popup.public_id);
    await rule.locator('[name="kind"]').selectOption("leave");
    await rule.locator(`[name="where"][value="${current.public_id}"]`).check();
    const [ruleSave] = await Promise.all([
      tools.waitForResponse(r => r.request().method() === "PUT" && new URL(r.url()).pathname === LG_API + "/dyn/l7/settings"),
      tools.locator("[data-l7-save]:visible").click(),
    ]);
    expect(ruleSave.ok()).toBe(true);
    await expect(tools.locator("[data-l7-status]:visible")).toHaveText("Saved");
    const { rules } = await json<{ rules: PopupRule[] }>(await request.get(settingsUrl(fixture.quoteId)), "read the saved pop-up rule");
    expect(rules).toEqual([expect.objectContaining({ popup: popup.public_id, trigger: { kind: "leave" }, where: [current.public_id] })]);
    await tools.close();

    await add.locator('[data-insp-tab-btn="Search"]').click();
    const parts = add.getByRole("textbox", { name: "Search parts", exact: true });
    const results = add.locator('[data-insp-control="fn-add-part/search/found"] [data-x4-pick]:visible');
    await parts.fill(notice);
    await parts.press("Enter");
    await expect(results).toHaveCount(0);
    await parts.fill("Pop-up inside a section");
    const popupPart = results.filter({ hasText: /^Pop-up · / });
    await expect(popupPart).toBeVisible();
    await parts.press("ArrowDown");
    // PAGE: Search parts forwards input, but the arrow-key handler belongs to the retired palette.
    await expect.soft(popupPart, "PAGE — ArrowDown focuses the Pop-up part").toBeFocused({ timeout: 1000 });
    await parts.fill("Divider");
    const divider = results.filter({ hasText: /^Line · / });
    await expect(divider).toBeVisible();
    await parts.press("Enter");
    await expect.soft(outline, "PAGE — Enter adds the first search result").toHaveCount(3, { timeout: 1000 });
    if (await outline.count() === 2) await divider.press("Enter");
    await expect(outline).toHaveCount(3);
    await tool("fn-add-part", "Recent");
    await expect(add.locator('[data-insp-tab="Recent"] [data-x4-pick]:visible')).toHaveText(["Line · Recent"]);

    await tool("fn-library", "Find");
    await pickKind("Page sections");
    await tool("fn-add-part", "From the library");
    await search.fill(paywall);
    await expect(pageChoice).toBeEnabled();
    await json(await request.patch(`${LG_API}/sections/${changing.public_id}`, { data: { display_mode: "popup" } }), "save the new section kind");
    const documentBeforeSave = await page.evaluate(() => performance.timeOrigin);
    await page.locator("#lg-section-save").click();
    const [saved] = await Promise.all([
      page.waitForResponse(r => r.request().method() === "PATCH" && new URL(r.url()).pathname === LG_API + "/sections/" + current.public_id),
      page.getByRole("button", { name: "Save for all", exact: true }).click(),
    ]);
    expect(saved.ok()).toBe(true);
    expect((await saved.json()).problems).toContainEqual(expect.objectContaining({ message: expect.stringContaining("Continue button") }));
    // The list is briefly empty during the reload. Require another matching row before checking exclusion.
    await expect(search).toHaveValue(paywall);
    await expect(sections).toHaveCount(0);
    await search.fill(fixture.slug);
    await expect(sections.filter({ hasText: name })).toBeEnabled();
    await expect(pageChoice).toHaveCount(0);
    await expect(sections.filter({ hasText: notice })).toHaveCount(0);
    await findPopup(paywall, changing.public_id);
    expect(await page.evaluate(() => performance.timeOrigin)).toBe(documentBeforeSave);
    const warning = page.locator("[data-studio-save-problems]");
    await expect(warning).toBeVisible();
    await expect(warning).toContainText("Continue button");

    await page.goto(`/admin/leadgen/quotes/${fixture.quoteId}/edit#tab=builder`);
    await openPlace(page, "builder");
    for (const [selector, action] of [["[data-page-card]", "[data-add-section]"], ["[data-shared-page-card]", "[data-add-shared-section]"]] as const) {
      const card = page.locator(selector);
      await card.hover();
      await card.locator(action).click();
      const menu = page.locator("[data-template-menu]");
      await expect(menu.getByRole("menuitem", { name, exact: true })).toBeVisible();
      for (const suffix of ["notice", "paywall"]) {
        await expect(menu.getByRole("menuitem", { name: fixture.slug + " " + suffix, exact: true })).toHaveCount(0);
      }
      if (width === 1280 && selector === "[data-page-card]") {
        await test.info().attach("Board section picker", { body: await page.screenshot(), contentType: "image/png" });
      }
      await page.keyboard.press("Escape");
      await expect(menu).toBeHidden();
    }
    expect(pageWrites).toEqual([]);
    const tree = await json<StructureBody>(await request.get(`${LG_API}/quotes/${fixture.quoteId}/structure`), "read the final page placements");
    expect(tree.shared_page?.sections.map(s => s.section_public_id)).toEqual([fixture.section("start").public_id]);
    expect(tree.funnels[0]!.active_variant_pages?.map(p => p.slots.flatMap(s => s.candidates.map(c => c.section_id)))).toEqual([[current.public_id]]);
  });
}
