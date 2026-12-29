// B5: "Archive" in the open section keeps the section (S0, REQUESTS 3887). It asked "it can be reactivated later" and then sent DELETE,
// which removes a section no funnel uses for good. Pressed in the real editor at 390 and 1280, then brought back from the list.
// Red on the base: the row is gone.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import "../src/admin/router";
import { startEditor, type Editor, type Obj } from "./helpers/dyn-look-p05-editor";
import { hasSqlite } from "./helpers/x06-a2-sqlite";

const ORIGIN = "https://studio.test";

describe.skipIf(!hasSqlite)("Archive in the open section", () => {
  let editor: Editor;
  beforeAll(async () => {
    editor = await startEditor();
    editor.page.on("dialog", d => d.type() === "beforeunload" ||
      (d.type() === "confirm" && d.message() === "Reactivate this Section?") ? d.accept() : d.dismiss());
  }, 180_000);
  afterAll(() => editor?.stop());

  const row = (id: string) => editor.db.prepare("SELECT * FROM leadgen_sections WHERE public_id = ?").get(id) as Obj | undefined;
  /** What the page asked to change about the section (its drawings are asked for with a POST beside it). */
  const changes = (id: string) => editor.writes.filter(w => w.path === `/api/admin/leadgen/sections/${id}`).map(w => [w.method, w.path, w.body]);
  const used = () => editor.ids.sections["part-headline"]!;
  /** A copy of a section, which no funnel uses. */
  const copy = async () => {
    const res = await editor.call("POST", `/sections/${used()}/duplicate`, {}), body = JSON.parse(res.text);
    expect(res.status, res.text.slice(0, 300)).toBeLessThan(300);
    return (body.item ?? body.section ?? body).public_id as string;
  };
  const openSection = async (id: string, width: number) => {
    editor.writes.length = 0;
    await editor.page.setViewportSize({ width, height: 1000 });
    await editor.page.goto(`${ORIGIN}/admin/leadgen/sections/${id}/edit`);
    await editor.page.waitForFunction(() => (globalThis as any).__LG_INSPECTOR__?.studio);
  };
  /** As a person does it: the three dots first, when the button stands behind them. */
  const pressArchive = async (answer: "Archive" | "Cancel" = "Archive") => {
    const button = editor.page.locator("#lg-section-archive");
    if (!await button.isVisible()) await editor.page.locator('summary:has(~ * #lg-section-archive), details:has(#lg-section-archive) > summary, [aria-haspopup]:visible:near(#lg-section-save)').first().click();
    await button.click();
    // T118 asks in the editor. Check both exits before taking one.
    const title = editor.page.getByText("Archive this section?", { exact: true });
    await title.waitFor();
    const dialog = title.locator("xpath=ancestor::*[.//button[normalize-space(.)='Cancel'] and .//button[normalize-space(.)='Archive']][1]");
    const warning = dialog.getByText("Unsaved changes are lost.", { exact: true });
    if (answer === "Cancel") await warning.waitFor();
    else expect(await warning.count()).toBe(0);
    await dialog.getByRole("button", { name: answer, exact: true }).click();
    await title.waitFor({ state: "hidden" });
  };
  const same = (now: Obj | undefined, was: Obj, status: string) => {
    const { updated_at: _a, status: st, ...rest } = now ?? {}, { updated_at: _b, status: _s, ...old } = was;
    expect(st).toBe(status);
    expect(rest, "nothing else of the row changed").toEqual(old);
  };
  /** Sections > Archived shows it; Reactivate there brings it back. */
  const bringBack = async (id: string, was: Obj) => {
    await editor.page.goto(`${ORIGIN}/admin/leadgen/sections?status=archived`);
    const back = editor.page.locator(`[data-section-reactivate="${id}"]`);
    expect(await back.count(), "it stands under Archived").toBeGreaterThan(0);
    const sent = editor.page.waitForResponse(r => r.request().method() === "PATCH");
    const again = editor.page.waitForEvent("load"); // the list loads itself again; the next case may not open its page into that
    await back.first().evaluate(el => (el as unknown as { click(): void }).click());
    expect((await sent).status()).toBe(200);
    await again;
    same(row(id), was, "active");
  };

  describe.each([390, 1280])("at %i", width => {
    it.each(["a section no funnel uses", "a section in use"])("%s is kept, stands under Archived and comes back whole", async which => {
      const id = which === "a section in use" ? used() : await copy();
      await openSection(id, width);
      const was = row(id)!;
      await pressArchive();
      await editor.page.waitForURL(`${ORIGIN}/admin/leadgen/sections`);
      expect(changes(id)).toEqual([["PATCH", `/api/admin/leadgen/sections/${id}`, JSON.stringify({ status: "archived" })]]);
      same(row(id), was, "archived");
      await bringBack(id, was);
    }, 60_000);

    it("unsaved changes are named in the question, and Cancel keeps them", async () => {
      const id = await copy();
      await openSection(id, width);
      const was = row(id)!, name = editor.page.locator("#lg-section-name");
      await name.evaluate((el: any) => { el.value = "A made-up new name"; for (const type of ["input", "change"]) el.dispatchEvent(new (globalThis as any).Event(type, { bubbles: true })); });
      await pressArchive("Cancel");
      expect(changes(id)).toEqual([]);
      expect(await name.inputValue()).toBe("A made-up new name");
      expect(row(id)).toEqual(was);
    }, 60_000);

    it("a refused answer is said on the page, and the page stays", async () => {
      const id = await copy();
      await openSection(id, width);
      await editor.page.route(`**/api/admin/leadgen/sections/${id}`, route => route.fulfill({ status: 500, contentType: "application/json", body: '{"error":"Refused by this test"}' }));
      await pressArchive();
      await editor.page.locator("#lg-section-error", { hasText: /^Not archived\. Try again\.$/ }).waitFor({ state: "visible" });
      expect(editor.page.url()).toContain(`/sections/${id}/edit`);
      await editor.page.unroute(`**/api/admin/leadgen/sections/${id}`);
    }, 60_000);
  });
});
