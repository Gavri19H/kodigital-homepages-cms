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
      let n = 0;
      for (const fr of page.frames()) await fr.evaluate(() => { const w = window as any, d = document; for (const t of ["pointerdown", "mousedown", "click", "dblclick", "focusout", "focusin"]) d.addEventListener(t, e => console.info("EV " + Math.round((e as any).clientX ?? -1) + "," + Math.round((e as any).clientY ?? -1) + " " + Math.round(performance.now()) + " " + (w.parent === w ? "page " : "canvas ") + t + " " + (e as any).detail + " " + (e.target as any).tagName + " " + ((e.target as any).closest?.("[data-question-id]")?.getAttribute("data-question-id") ?? "")), true);
        new MutationObserver(l => { for (const m of l) if (m.type === "attributes" || (w.parent !== w && [...m.removedNodes].some(n => n.nodeType === 1))) console.info("MU " + Math.round(performance.now()) + " " + m.type + " " + (m.target as any).tagName + "." + String((m.target as any).className).slice(0, 40) + " " + (m.attributeName ?? "")); }).observe(d.documentElement, { subtree: true, childList: true, attributes: true, attributeFilter: ["contenteditable", "data-studio-selected", "inert"] }); }).catch(() => {});
      page.on("console", m => { if (/^(EV|MU) /.test(m.text()) && n++ < 90) console.log(m.text()); else if (m.type() === "error" || m.type() === "warning") console.log("CON", m.text().slice(0, 200)); }); page.on("framenavigated", f => console.log("NAV", f.url().slice(-60))); page.on("request", r => console.log("REQ", r.method(), r.url().slice(-90)));
      await text.dblclick(); console.log("DBL done");
      const editing = frame.locator('[contenteditable="true"]');
      await editing.waitFor({ timeout: 8000 }).catch(async e => { console.log("WORDS", (await page.locator("body").innerText()).replace(/\s+/g, " ").slice(0, 700)); console.log("BOX", JSON.stringify(await text.boundingBox()), JSON.stringify(await page.locator("#lg-studio-canvas-frame").boundingBox()), await frame.locator("body").innerHTML().then(h => h.slice(0, 900))); throw e; });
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
}
