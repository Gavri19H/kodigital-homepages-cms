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
      // An empty status line beside a visible canvas: its drawing has settled. Nobody double-clicks a drawing that is being replaced.
      await page.locator("[data-preview-status]:empty").waitFor({ state: "attached" });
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
      // Enter added an undo step, so this Save must confirm in the same document.
      const original = await page.evaluateHandle(() => (globalThis as any).document);
      await save.click();
      await page.locator('[data-insp-save-status]').filter({ hasText: /^Saved\.$/ }).waitFor({ timeout: 15_000 });
      expect(await original.evaluate(doc => doc === (globalThis as any).document)).toBe(true);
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
}

for (const width of [320, 390, 1280]) {
  it(`the first press on a part leaves the canvas in its place at ${width}, with wider letters too`, async () => {
    const stage = await openStage({ seedOffers: false });
    try {
      const page = await openAt(stage, editSection(await stage.section("Before", [words("Hello"), next()])), width, "#lg-section-save");
      const canvas = page.locator("#lg-studio-canvas-frame"), text = page.frameLocator("#lg-studio-canvas-frame").locator('[data-question-id="t_words1"]');
      await text.waitFor();
      // GitHub's and Windows' letters are wider than a Mac's: there the row of tools broke and the canvas dropped by 32 px.
      await page.addStyleTag({ content: ".studio-canvas-controls button,.studio-canvas-controls span{letter-spacing:1px!important}" });
      expect(await ready(page)).toBe(true);
      const top = (await canvas.boundingBox())!.y;
      await text.click();
      await page.locator('[data-toolbar-cluster="structure"] [data-studio-act="move-up"]').waitFor();
      expect((await canvas.boundingBox())!.y).toBe(top);
      // Everything in the row stands inside the desk, nothing is cut or lies over its neighbour.
      expect(await page.locator(".studio-canvas-controls").evaluate(row => {
        const desk = row.closest(".builder-desk")!.getBoundingClientRect(), all = [...row.querySelectorAll("button")].filter(b => b.getClientRects().length);
        return all.flatMap((b, i) => { const r = b.getBoundingClientRect(), before = all[i - 1]?.getBoundingClientRect();
          return r.left < desk.left || r.right > desk.right || b.scrollWidth > b.clientWidth + 1 || before && r.left < before.right - 1 ? [b.textContent + " " + Math.round(r.left) + "-" + Math.round(r.right)] : []; });
      })).toEqual([]);
    } finally { await stage.close(); }
  }, 40_000);
}
