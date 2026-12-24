import "../src/admin/router";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { startEditor, type Editor, type Obj } from "./helpers/dyn-look-p05-editor";
import { hasSqlite } from "./helpers/x06-a2-sqlite";

const OLD = "brand_secondary", NEW = "brand_primary";
// "Border" and "Border colour" are one stored value: the press given last is what the save stores (S0 row 3950 (1)).
describe.skipIf(!hasSqlite)("Theme and a border colour in one save", () => {
  let editor: Editor;
  beforeAll(async () => { editor = await startEditor(); editor.page.on("dialog", d => { d.accept().catch(() => {}); }); }, 180_000);
  afterAll(() => editor?.stop());
  const row = (id: string) => editor.page.locator(`[data-insp-control="part-email/style/${id}"]`).first();
  const type = (id: string, value: string) => row(id).locator("[data-insp-input]").first().evaluate((el: any, v) => { el.value = v; for (const t of ["input", "change"]) el.dispatchEvent(new (globalThis as any).Event(t, { bubbles: true })); }, value);
  const theme = () => row("border").locator('[data-insp-option="Theme"]').evaluate((el: any) => el.click());
  const colour = (part: Obj) => part.look?.input?.["box.border.colour"] ?? part.props?.dyn?.field_appearance?.border_colour;

  it.each([["nothing stored", undefined, NEW], ["another colour stored", OLD, NEW], ["the same colour stored", NEW, NEW], ["the same colour stored, one no name means", OLD, OLD]] as const)("%s", async (_name, stored, typed) => {
    for (const order of ["theme first", "colour first"] as const) {
      const part = editor.part("part-email"); part.look = stored ? { input: { "box.border.colour": stored } } : undefined; if (!stored) delete part.look;
      delete part.props.dyn?.field_appearance; delete part.design_overrides?.border_color; editor.setPart("part-email", part);
      await editor.open("part-email", 1280); await editor.tab("Style");
      if (order === "theme first") { await theme(); await type("border-colour", typed); } else { await type("border-colour", typed); await theme(); }
      await type("label-colour", "accent");
      await editor.save();
      expect([order, colour(editor.part("part-email"))]).toEqual([order, order === "theme first" ? typed : undefined]);
      await editor.open("part-email", 1280); await editor.tab("Style");
      expect([order, await row("border-colour").locator("select").inputValue()]).toEqual([order, order === "theme first" ? typed : "Theme"]);
    }
  }, 120_000);

  it("stored in the two older fields: the exact colour picked last is stored, and Theme last clears both", async () => {
    for (const [last, wanted] of [["colour", NEW], ["theme", undefined]] as const) {
      const part = editor.part("part-email"); delete part.look;
      ((part.props.dyn ??= {}).field_appearance ??= {}).border_colour = OLD; (part.design_overrides ??= {}).border_color = "accent";
      editor.setPart("part-email", part);
      await editor.open("part-email", 1280); await editor.tab("Style");
      if (last === "colour") { await theme(); await type("border-colour", NEW); } else { await type("border-colour", NEW); await theme(); }
      await editor.save();
      const now = editor.part("part-email");
      expect([last, colour(now), now.design_overrides?.border_color]).toEqual([last, wanted, undefined]);
    }
  }, 120_000);
});
