// S0 rows 3989 (3), 4077 (6), 4111: a value that was sent and is not stored is named after Save, with the value. Never a plain
// "Saved.". Red by dropping one value on purpose, on the way to the server. Every kind of setting: dyn-look-b5-not-stored-table.
import "../src/admin/router";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { valuesNotStored } from "../src/admin/leadgen/inspector/not-stored";
import { startEditor, type Editor, type Obj } from "./helpers/dyn-look-p05-editor";
import { addSite, hasSqlite } from "./helpers/x06-a2-sqlite";

const part = (props: Obj, more: Obj = {}): Obj => ({ components: [{ type: "Stack", question_id: "s", children: [{ type: "EmailInputQuestion", question_id: "q", props, ...more }] }] });
const nameOf = (node: Obj, path: string) => ({ id: "id:" + path, label: `${node.type}: ${path}` });

it("names what was sent and did not come back, and only that", () => {
  const names = (sent: Obj, opened: Obj | null, answer: Obj) => valuesNotStored(sent, opened, answer, nameOf);
  const both = { dyn: { look: { border: "own_1D4ED8", label: "own_ea580c" } } };
  expect(names(part(both), part({}), part({ dyn: { look: { label: "own_ea580c" } } }))).toEqual(["EmailInputQuestion: props.dyn.look.border"]);
  expect(names(part(both), null, { components: [] })).toHaveLength(6); // the part itself is gone: its types and its values
  expect(names(part(both), part({}), part({ dyn: { look: { border: "own_1d4ed8", label: "own_ea580c" } } }))).toEqual([]);
  expect(names(part({ dyn: { c: "#1D4ED8" } }), part({}), part({ dyn: { c: "own_1d4ed8" } }))).toEqual([]);
  expect(names(part({ label: "Mail " }), part({}), part({ label: "Mail" }))).toEqual([]);
  expect(names(part({ label: "Mail" }), part({ label: "Mail" }), part({ label: "Another window's" }))).toEqual([]); // not changed here
  expect(names(part({}), part({ label: "Mail" }), part({ label: "Mail" }))).toEqual(["EmailInputQuestion: props.label"]); // taken away, and still there
  expect(names(part({}), part({ label: "Mail" }), part({}))).toEqual([]);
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
      expect(node.props.dyn.field_appearance.border_colour.toLowerCase()).toMatch(/^(own_|#)1d4ed8$/);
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
    await said().filter({ hasText: /^Not stored: [^:]+: Border colour \(#1d4ed8\)\. Everything else is saved\. Set it again and press Save\.$/i }).waitFor();
    expect(await said().textContent()).not.toContain("Label colour");
    expect(JSON.stringify(editor.part(PART)).toLowerCase()).toContain("ea580c");
    expect(JSON.stringify(editor.part(PART)).toLowerCase()).not.toContain("1d4ed8");
    await pick("border-colour", COLOUR);
    await editor.save();
    expect(JSON.stringify(editor.part(PART)).toLowerCase()).toContain("1d4ed8");
  }, 90_000);

  it("beside another message, each said once: two losing saves, then the theme's own save fails too", async () => {
    await open();
    for (const other of ["#00AA00", "#AA0000"]) {
      await pick("border-colour", COLOUR);
      await pick("label-colour", other);
      drop = true;
      try { await press(); } finally { drop = false; }
      await said().filter({ hasText: /^Not stored: / }).waitFor();
      expect((await said().textContent())!.match(/Not stored/g)).toHaveLength(1);
      await editor.page.waitForTimeout(300);
    }
    // An owner whose save fails after the section's: both are said, and "everything else is saved" is not.
    await editor.page.evaluate(() => { const api = (globalThis as any).__LG_INSPECTOR__; api.saveOwners = async () => ({ failed: [{ owner: "theme", message: "No connection." }] }); });
    await pick("border-colour", COLOUR);
    await pick("label-colour", "#0000AA");
    drop = true;
    try { await press(); } finally { drop = false; }
    await said().filter({ hasText: /Not stored: / }).waitFor();
    const text = (await said().textContent())!;
    expect(text).toMatch(/^Saved the section, but could not save .+: No connection\. Save again to retry\. Not stored: [^:]+: Border colour \(#1d4ed8\)\. Set it again/i);
    expect(text).not.toContain("Everything else is saved");
  }, 90_000);

  it("a good save stays a good save when another part is picked before the answer comes", async () => {
    await open();
    await pick("border-colour", COLOUR);
    let answer = () => {};
    const held = new Promise<void>(done => { answer = done; });
    const wait = async (route: any) => { if (route.request().method() === "PATCH") await held; await route.fallback(); };
    await editor.page.route("**/api/admin/leadgen/sections/*", wait);
    try {
      const loaded = editor.page.waitForEvent("load");
      await editor.page.locator("#lg-section-save").click();
      const all = editor.page.locator("[data-insp-save-all]");
      await editor.page.waitForTimeout(500);
      if (await all.isVisible()) await all.click();
      await editor.page.locator("[data-outline-qid] [data-outline-row]").first().evaluate((el: any) => el.click());
      answer();
      await loaded;
    } finally { answer(); await editor.page.unroute("**/api/admin/leadgen/sections/*", wait); }
    expect(await said().isVisible()).toBe(false);
    expect(JSON.stringify(editor.part(PART)).toLowerCase()).toContain("1d4ed8");
  }, 90_000);

  it("a good save says nothing and loads the page again", async () => {
    await open();
    await pick("border-colour", COLOUR);
    await pick("label-colour", LABEL);
    await editor.save();
    expect(await said().isVisible()).toBe(false);
  }, 90_000);

  it("Edit a copy looks at the result too: the copy opens only when it holds everything", async () => {
    if (!editor.db.prepare("SELECT 1 FROM sites WHERE id = 'copy-live'").get()) {
      addSite(editor.db, "copy-live", "Example", "finance");
      editor.db.prepare("INSERT INTO domains (site_id, hostname, status) VALUES ('copy-live', 'copy-live.example', 'active')").run();
      editor.db.prepare("INSERT INTO leadgen_site_quotes (site_id, quote_id, enabled) SELECT 'copy-live', id, 1 FROM leadgen_quotes WHERE public_id = ?").run(editor.ids.quote);
    }
    await open();
    await pick("border-colour", COLOUR);
    await pick("label-colour", LABEL);
    const at = editor.page.url();
    drop = true;
    try {
      await editor.page.locator("[data-insp-edit-copy]").waitFor();
      await editor.page.locator("[data-insp-edit-copy]").evaluate((el: any) => el.click());
      await editor.page.locator("[data-insp-copy-variants] button").first().evaluate((el: any) => el.click());
      await editor.page.locator("[data-insp-save-status]").filter({ hasText: /copy for this funnel was made, but this is not stored in it: [^:]+: Border colour \(#1d4ed8\)\./i }).waitFor();
    } finally { drop = false; }
    expect(editor.page.url()).toBe(at);
  }, 90_000);
});
