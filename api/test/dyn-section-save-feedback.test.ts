import { expect, it } from "vitest";
import { hold, isHeld } from "./helpers/dyn-t260";
import { line, openAt } from "./helpers/dyn-t308-pieces";
import { ready } from "./helpers/page-ready";
import { waitForSectionSaved } from "./helpers/dyn-look-section-save";
import { API, editSection, next, openStage, words } from "./helpers/t39-stage";

for (const width of [390, 1280]) {
  it(`canvas typing during Save at ${width}`, async () => {
    const stage = await openStage({ seedOffers: false });
    try {
      const id = await stage.section("Before", [words("Hello"), next()]);
      const page = await openAt(stage, editSection(id), width, "#lg-section-save");
      const save = page.locator("#lg-section-save");
      const frame = page.frameLocator("#lg-studio-canvas-frame");
      const text = frame.locator('[data-question-id="t_words1"]');
      const stored = async () => {
        const section = await stage.send("GET", "/sections/" + id);
        const tree = typeof section.content_json === "string" ? JSON.parse(section.content_json) : section.content_json;
        return [section.section_name, tree.components[0].props.text];
      };
      await page.locator("#lg-section-name").fill("After");
      await text.waitFor();
      expect(await ready(page)).toBe(true);
      const patch = await hold(page, r => r.method() === "PATCH" && new URL(r.url()).pathname === API + "/sections/" + id);
      await save.click();
      await isHeld(patch, "first Save");
      await text.dblclick();
      const editing = frame.locator('[contenteditable="true"]');
      await editing.waitFor();
      await page.keyboard.press("ControlOrMeta+a");
      await page.keyboard.type("Still typing");
      // Watch the original document too, including the first frame before a mistaken reload.
      const confirmations: string[] = [];
      page.on("console", msg => { if (msg.text() === "premature confirmation") confirmations.push(msg.text()); });
      await page.evaluate(() => {
        const w = globalThis as any, status = w.document.querySelector("[data-insp-save-status]");
        new w.MutationObserver(() => {
          if (status.textContent === "Saved." && status.getClientRects().length) console.info("premature confirmation");
        }).observe(status, { childList: true, subtree: true, attributes: true });
      });
      await patch.letGo();
      await page.locator("#lg-section-save:not(:disabled)").waitFor();
      expect(await stored()).toEqual(["After", "Hello"]);
      expect(await line(page, "Saved.").count()).toBe(0);
      expect(await editing.innerText()).toBe("Still typing");
      expect(confirmations).toEqual([]);
      await page.keyboard.press("Enter");
      await Promise.all([waitForSectionSaved(page, 15_000, true), save.click()]);
      expect(await stored()).toEqual(["After", "Still typing"]);
    } finally { await stage.close(); }
  }, 40_000);

  it(`Back restores Save at ${width}`, async () => {
    const stage = await openStage({ seedOffers: false });
    try {
      const id = await stage.section("Before", [words("Hello"), next()]);
      const page = await openAt(stage, editSection(id), width, "#lg-section-save");
      const name = page.locator("#lg-section-name"), save = page.locator("#lg-section-save");
      await name.click();
      await name.press("ControlOrMeta+a");
      await name.pressSequentially("Restored");
      await page.goto("about:blank");
      await page.goBack();
      expect(await ready(page)).toBe(true);
      // No fill or focus after Back. The browser itself must put the draft back.
      expect(await name.inputValue()).toBe("Restored");
      expect((await stage.send("GET", "/sections/" + id)).section_name).toBe("Before");
      expect(await save.isEnabled()).toBe(true);
      expect(await line(page, "Saved.").count()).toBe(0);
      await Promise.all([waitForSectionSaved(page, 15_000, true), save.click()]);
      expect((await stage.send("GET", "/sections/" + id)).section_name).toBe("Restored");
    } finally { await stage.close(); }
  }, 40_000);

  it(`one confirmation across reload at ${width}`, async () => {
    const stage = await openStage({ seedOffers: false });
    try {
      const id = await stage.section("Before", [words("Hello"), next()]);
      const url = editSection(id);
      const page = await openAt(stage, url, width, "#lg-section-save");
      const save = page.locator("#lg-section-save");
      const name = page.locator("#lg-section-name");
      const saved = line(page, "Saved.");
      const patch = API + "/sections/" + id;
      const document = await hold(page, r => r.isNavigationRequest() && new URL(r.url()).pathname === new URL(url).pathname);
      const widgets = await hold(page, r => r.resourceType() === "script" && r.url().includes("/inspector-widgets."));

      await name.fill("After");
      // Chromium answers no question from outside while a navigation is held (measured), so the page itself
      // reports the moment the user can read the word, and whether the editor is closed for typing by then.
      await page.evaluate(() => {
        const w = globalThis as any, status = w.document.querySelector("[data-insp-save-status]");
        new w.MutationObserver(() => {
          if (status.textContent !== "Saved." || !status.getClientRects().length) return;
          w.requestAnimationFrame(() => console.info("confirmation in view, inert " + w.document.body.inert));
        }).observe(status, { childList: true, characterData: true, subtree: true, attributes: true });
      });
      const seen: string[] = [];
      page.on("console", message => { if (message.text().startsWith("confirmation in view")) seen.push(message.text()); });
      await save.click({ noWaitAfter: true });
      await isHeld(document, "return to the section");
      expect(page.sent.filter(r => r.path === patch && r.method === "PATCH").map(r => r.status)).toEqual([200]);
      // The original document must already show success, even if the next GET never answers.
      await expect.poll(() => seen[0], { message: "before navigation", timeout: 3000 }).toBe("confirmation in view, inert true");

      const committed = page.waitForEvent("framenavigated", frame => frame === page.mainFrame());
      await document.letGo();
      await committed;
      await isHeld(widgets, "replacement editor widgets");
      // The parser has reached the blocking script. No initialization code can have fixed the button yet.
      await page.locator('script[src*="/inspector-widgets."]').waitFor({ state: "attached" });
      expect(await page.locator("body:not([inert])").count()).toBe(1);
      expect.soft(await save.evaluate((button: any) => button.disabled), "first button on the new page").toBe(true);
      expect.soft(await save.getAttribute("aria-disabled")).toBe("true");
      expect.soft(await saved.count(), "while the widgets load").toBe(1);
      await widgets.letGo();
      await page.waitForLoadState("load");
      expect(await name.inputValue()).toBe("After");
      expect(await saved.count()).toBe(1);
      expect(await save.isDisabled()).toBe(true);

      await name.fill("New edit");
      expect(await saved.count()).toBe(0);
      expect(await save.isEnabled()).toBe(true);
      await stage.send("PATCH", "/sections/" + id, { section_name: "Another window" });
      await save.click();
      await page.locator("#lg-section-error").waitFor();
      expect(await page.locator("#lg-section-error").innerText()).toContain("Changed in another window");
      expect(await saved.count()).toBe(0);
      await page.reload();
      expect(await saved.count(), "an ordinary reload cannot repeat the confirmation").toBe(0);
    } finally {
      await stage.close();
    }
  }, 30_000);
}
