import { expect, it } from "vitest";
import { animation, openEditor, reload, save, world } from "./helpers/dyn-t226-page";
import { saveSection } from "./helpers/dyn-look-section-save";
import { pickIn, readLists } from "./helpers/dyn-t235-pieces";

for (const width of [390, 1280]) {
  it(`Save rejects a replacement without confirmation at ${width}`, async () => {
    const w = await world(["part-phone"], width === 390);
    try {
      const one = w.parts.get("part-phone")!, p = await openEditor(w.s, one, width);
      await animation(p, one.q);
      await pickIn(p, "Loop", "Pulse");
      // Let the PATCH succeed, then return a loaded editor with the wrong status.
      await p.route("**/sections/*/edit*", route => route.fulfill({
        contentType: "text/html",
        body: '<button id="lg-section-save">Save</button><p data-insp-save-status>Not confirmed</p>',
      }));
      await expect(saveSection(p, { timeout: 6000, everyone: true })).rejects.toThrow(/expected visible Saved\..*Not confirmed/);
      expect(p.sent.filter(r => r.method === "PATCH").map(r => r.status)).toEqual([200]);
    } finally { await w.close(); }
  }, 60_000);

  it(`Animation survives reload with an image pending at ${width}`, async () => {
    const w = await world(["part-phone"], width === 390);
    try {
      const one = w.parts.get("part-phone")!, p = await openEditor(w.s, one, width);
      await animation(p, one.q);
      await pickIn(p, "Entrance", "Slide in");
      await pickIn(p, "Loop", "Pulse");
      await save(p);
      expect(await p.locator("body:not([inert]) [data-insp-save-status]:visible").innerText()).toBe("Saved.");

      // The new editor is usable before window.load. Hold only an unrelated image
      // until the page closes, so waiting for load cannot accidentally pass.
      await p.route("**/pending-image.png", () => {});
      await p.addInitScript(`if (self === top) document.addEventListener("DOMContentLoaded", () => {
        const image = document.createElement("img");
        image.hidden = true;
        image.src = "/pending-image.png";
        document.body.append(image);
      })`);
      await reload(p);
      await animation(p, one.q);
      // T436 (cbd6fdb150) projects the legacy "Slide in" choice to motion.in.type=slide on reload.
      const entrance = p.locator('select[aria-label="Entrance"]:visible');
      const lists = await readLists(p);
      expect(await p.evaluate("document.readyState")).toBe("interactive");
      expect([await entrance.inputValue(), lists.Entrance?.picked, lists.Loop?.picked]).toEqual(["slide", "Slide", "Pulse"]);
    } finally { await w.close(); }
  }, 60_000);
}
