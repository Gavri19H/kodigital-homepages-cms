// S0 rows 3989 (3), 4077 (6): a value that was sent, or stands in the panel, and is not stored is named after Save. Never a plain "Saved".
// Red by dropping one value on purpose: on the way to the server, and in the editor before it is sent.
import "../src/admin/router";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { valuesNotStored } from "../src/admin/leadgen/inspector/not-stored";
import { startEditor, type Editor, type Obj } from "./helpers/dyn-look-p05-editor";
import { hasSqlite } from "./helpers/x06-a2-sqlite";

const part = (props: Obj, more: Obj = {}): Obj => ({ components: [{ type: "Stack", question_id: "s", children: [{ type: "EmailInputQuestion", question_id: "q", props, ...more }] }] });
const nameOf = (node: Obj, path: string) => ({ id: "id:" + path, label: `${node.type}: ${path}` });

it("names what was sent and did not come back, and only that", () => {
  const names = (sent: Obj, opened: Obj | null, answer: Obj) => valuesNotStored(sent, opened, answer, nameOf);
  const both = { dyn: { look: { border: "own_1D4ED8", label: "own_ea580c" } } };
  expect(names(part(both), part({}), part({ dyn: { look: { label: "own_ea580c" } } }))).toEqual(["EmailInputQuestion: props.dyn.look.border"]);
  expect(names(part(both), null, { components: [] })).toHaveLength(6); // the part itself is gone: its types and its values
  expect(names(part(both), part({}), part({ dyn: { look: { border: "own_1d4ed8", label: "own_ea580c" } } }))).toEqual([]);
  expect(names(part({ label: "Mail " }), part({}), part({ label: "Mail" }))).toEqual([]);
  expect(names(part({ label: "Mail" }), part({ label: "Mail" }), part({ label: "Another window's" }))).toEqual([]); // not changed here
  expect(names(part({}), part({ label: "Mail" }), part({ label: "Mail" }))).toEqual([]); // taken away: no value sent
  expect(names(part({ chip: "raised" }), part({}), part({}, { unmatched_presets: ["id:props.chip"] }))).toEqual([]);
});

describe.skipIf(!hasSqlite).each([390, 1280])("in the editor at %i", width => {
  const PART = "part-email", COLOUR = "#1D4ED8", LABEL = "#EA580C";
  let editor: Editor;
  let drop = false;
  beforeAll(async () => {
    editor = await startEditor();
    await editor.page.route("**/api/admin/leadgen/sections/*", async route => {
      const sent = route.request().postData();
      if (!drop || route.request().method() !== "PATCH" || !sent) return route.fallback();
      const body = JSON.parse(sent), content = JSON.parse(body.content_json);
      const node = content.components[1];
      expect(node.props.dyn.field_appearance.border_colour.toLowerCase()).toBe("own_1d4ed8");
      delete node.props.dyn.field_appearance.border_colour;
      await route.fallback({ postData: JSON.stringify({ ...body, content_json: JSON.stringify(content) }) });
    });
  }, 180_000);
  afterAll(() => editor?.stop());

  const row = (id: string) => editor.page.locator(`[data-insp-control="${PART}/style/${id}"]:visible`);
  const said = () => editor.page.locator("#lg-section-error");
  const pick = async (id: string, value: string) => {
    await row(id).locator("[data-insp-input]").first().evaluate((el: any, value: string) => {
      if (el.tagName === "SELECT" && ![...el.options].some((o: any) => o.value === value)) { const o = el.ownerDocument.createElement("option"); o.value = value; el.append(o); }
      el.value = value; for (const type of ["input", "change"]) el.dispatchEvent(new (globalThis as any).Event(type, { bubbles: true }));
    }, value);
  };
  const open = async () => {
    const bare = editor.part(PART);
    delete bare.look; delete bare.props.dyn?.field_appearance; delete bare.design_overrides?.border_color;
    editor.setPart(PART, bare);
    await editor.open(PART, width);
    await editor.tab("Style");
  };
  const press = async () => {
    const sent = editor.page.waitForResponse(res => res.request().method() === "PATCH");
    await editor.page.locator("#lg-section-save").click();
    const all = editor.page.locator("[data-insp-save-all]");
    if (await Promise.race([sent.then(() => false), all.waitFor().then(() => true, () => false)])) await all.click();
    expect((await sent).status()).toBe(200);
  };

  it("a value dropped on the way is named, the page stays, and setting it again stores it", async () => {
    await open();
    await pick("border-colour", COLOUR);
    await pick("label-colour", LABEL);
    drop = true;
    try { await press(); } finally { drop = false; }
    await said().filter({ hasText: /^Not stored: .*Border colour\. Everything else is saved\./ }).waitFor();
    expect(await said().textContent()).not.toContain("Label colour");
    expect(JSON.stringify(editor.part(PART)).toLowerCase()).toContain("ea580c");
    expect(JSON.stringify(editor.part(PART)).toLowerCase()).not.toContain("1d4ed8");
    await pick("border-colour", COLOUR);
    await editor.save();
    expect(JSON.stringify(editor.part(PART)).toLowerCase()).toContain("1d4ed8");
  }, 90_000);

  it("a value the panel shows and the editor never sent is named too", async () => {
    await open();
    await pick("border-colour", COLOUR);
    // The editor forgets that this setting was touched; the panel goes on showing it.
    await editor.page.evaluate(() => (globalThis as any).__LG_INSPECTOR__.acceptSavedParts([], true));
    expect((await row("border-colour").locator("[data-insp-input]").first().inputValue()).toLowerCase()).toMatch(/1d4ed8$/);
    await pick("label-colour", LABEL);
    await press();
    await said().filter({ hasText: /^Not stored: .*Border colour/ }).waitFor();
  }, 90_000);

  it("a good save says nothing and loads the page again", async () => {
    await open();
    await pick("border-colour", COLOUR);
    await pick("label-colour", LABEL);
    await editor.save();
    expect(await said().isVisible()).toBe(false);
  }, 90_000);
});
