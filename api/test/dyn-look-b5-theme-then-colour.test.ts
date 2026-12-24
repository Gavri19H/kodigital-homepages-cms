import "../src/admin/router";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { startEditor, type Editor, type Obj } from "./helpers/dyn-look-p05-editor";
import { markNewerEngine } from "./helpers/dyn-look-engine-marker";
import { hasSqlite } from "./helpers/x06-a2-sqlite";

const OLD = "brand_secondary", NEW = "brand_primary";
describe.skipIf(!hasSqlite)("Theme, then a colour, in one save", () => {
  let editor: Editor;
  beforeAll(async () => { editor = await startEditor(); editor.page.on("dialog", d => { d.accept().catch(() => {}); }); }, 180_000);
  afterAll(() => editor?.stop());
  const row = (id: string) => editor.page.locator(`[data-insp-control="part-email/style/${id}"]`).first();
  const type = (id: string, value: string) => row(id).locator("[data-insp-input]").first().evaluate((el: any, v) => { el.value = v; for (const t of ["input", "change"]) el.dispatchEvent(new (globalThis as any).Event(t, { bubbles: true })); }, value);
  const theme = () => row("border").locator('[data-insp-option="Theme"]').evaluate((el: any) => el.click());
  const colour = (part: Obj) => part.look?.input?.["box.border.colour"] ?? part.props?.dyn?.field_appearance?.border_colour;

  it.each([["nothing stored", undefined, NEW], ["another colour stored", OLD, NEW], ["the same colour stored", NEW, NEW]] as const)("%s", async (_name, stored, typed) => {
    for (const order of ["theme first", "colour first"] as const) {
      const part = editor.part("part-email"); part.look = stored ? { input: { "box.border.colour": stored } } : undefined; if (!stored) delete part.look;
      delete part.props.dyn?.field_appearance; delete part.design_overrides?.border_color; editor.setPart("part-email", part);
      await editor.open("part-email", 1280); await editor.tab("Style");
      const marked = await row("border").locator('[aria-pressed="true"]').allInnerTexts();
      if (order === "theme first") { await theme(); await type("border-colour", typed); } else { await type("border-colour", typed); await theme(); }
      await type("label-colour", "accent");
      let said = ""; try { await editor.save(); } catch (e) { said = String(e).slice(0, 200); }
      console.log("TRY " + JSON.stringify({ _name, order, marked, colour: colour(editor.part("part-email")), look: editor.part("part-email").look, said }));
    }
  }, 120_000);
  void expect; void markNewerEngine;
});
