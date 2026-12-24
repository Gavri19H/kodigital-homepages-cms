// C-0028 (REQUESTS 3312): after a save with a warning the section editor stays open. What was saved must still be there
// after the next save of something else. A second Continue button is such a warning. The real editor in Chromium, the
// real routes and database.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { startEditor, type Editor, type Obj } from "./helpers/dyn-look-p05-editor";
import { hasSqlite } from "./helpers/x06-a2-sqlite";

const TIMEOUT = 300_000;
describe.skipIf(!hasSqlite)("the section editor stays open after a save with a warning", () => {
  let editor: Editor;
  beforeAll(async () => { editor = await startEditor(); editor.page.on("dialog", d => { d.accept().catch(() => {}); }); }, TIMEOUT);
  afterAll(async () => { await editor?.stop(); });

  const row = (entry: string) => editor.db.prepare("SELECT content_json FROM leadgen_sections WHERE public_id = ?").get(editor.ids.sections[entry]!) as Obj;
  const control = (id: string) => editor.page.locator(`[data-insp-control="${id}"]`).first();
  const press = (id: string, option: string) => control(id).locator(`[data-insp-option="${option}"]`).first().evaluate(el => (el as any).click());
  const type = (id: string, value: string) => control(id).locator("[data-insp-input]").first().evaluate((el: any, v) => {
    el.value = v;
    for (const name of ["input", "change"]) el.dispatchEvent(new (globalThis as any).Event(name, { bubbles: true }));
  }, value);
  /** Saves; the editor stays open and says why. "meanwhile" happens between the press and the answer. */
  async function save(meanwhile?: () => Promise<void>): Promise<void> {
    const { page } = editor, sent = page.waitForResponse(res => res.request().method() === "PATCH");
    let go = () => {};
    const hold = async (route: any) => { if (route.request().method() === "PATCH") await new Promise<void>(done => { go = done; }); await route.fallback(); };
    if (meanwhile) {
      await page.route("**/api/admin/leadgen/sections/*", hold);
      const asked = page.waitForRequest(req => req.method() === "PATCH");
      await page.locator("#lg-section-save").click();
      await asked;
      await meanwhile();
      go();
    } else await page.locator("#lg-section-save").click();
    expect((await sent).status()).toBe(200);
    if (meanwhile) await page.unroute("**/api/admin/leadgen/sections/*", hold);
    await page.getByText("more than one Continue button").first().waitFor();
    await page.waitForTimeout(150);
  }
  /** The screen with two more Continue buttons while "run" runs. */
  async function warned(entry: string, run: () => Promise<void>): Promise<void> {
    const start = row(entry).content_json as string, content = JSON.parse(start);
    for (const n of [1, 2]) content.components.push({ type: "ContinueButton", question_id: "q_more_" + n, props: { label: "Continue" } });
    const put = editor.db.prepare("UPDATE leadgen_sections SET content_json = ? WHERE public_id = ?"), id = editor.ids.sections[entry]!;
    put.run(JSON.stringify(content), id);
    try { await run(); } finally { put.run(start, id); }
  }
  const PRESS: [string, string, (e: string) => Promise<void>, (e: string) => Promise<void>][] = [
    ["part-text", "alignment, then line height", e => press(e + "/style/alignment", "Right"), e => type(e + "/style/line-height", "170")],
    ["part-text", "a named size over a typed one, then alignment", e => press(e + "/style/size", "Small"), e => press(e + "/style/alignment", "Right")],
    ["part-subheadline", "a named size over a typed one, then alignment", e => press(e + "/style/size", "Small"), e => press(e + "/style/alignment", "Right")],
    ["part-headline", "alignment, then a named size", e => press(e + "/style/alignment", "Right"), e => press(e + "/style/size", "Extra large")],
  ];
  it.each(PRESS)("%s: %s", { timeout: TIMEOUT }, async (entry, _name, first, second) => {
    await warned(entry, async () => {
      const was = editor.part(entry);
      await editor.open(entry, 1280);
      await first(entry);
      await save();
      const once = editor.part(entry);
      expect(once, "the first save stores something").not.toEqual(was);
      await second(entry);
      await save();
      const twice = editor.part(entry);
      // The same two changes with a fresh editor between them: what must be stored.
      editor.setPart(entry, once);
      await editor.open(entry, 1280);
      await second(entry);
      await save();
      console.log("SECOND SAVE", entry, JSON.stringify({ was: was.look, once: once.look, twice: twice.look, fresh: editor.part(entry).look }));
      expect(twice, "the editor that stayed open stores the same").toEqual(editor.part(entry));
    });
  });

  const box = (id: string) => control(id).locator("[data-insp-input]").first().inputValue();
  const T = "part-text/style/", look = (part: Obj) => Object.values(part.look ?? {}).reduce<Obj>((all, one) => ({ ...all, ...(one as Obj) }), {});

  it("what is typed while the save runs stays, in the box and to be saved", { timeout: TIMEOUT }, () => warned("part-text", async () => {
    await editor.open("part-text", 1280);
    await press(T + "alignment", "Right");
    await save(async () => { await type(T + "line-height", "170"); await type("part-text/content/text", "Typed meanwhile."); });
    expect(look(editor.part("part-text"))).toEqual({ "text.align": "right" });
    expect(await box(T + "line-height")).toBe("170");
    expect(await box("part-text/content/text")).toBe("Typed meanwhile.");
    await save();
    expect(look(editor.part("part-text"))).toEqual({ "text.align": "right", "text.line_height": "1.7x" });
    expect(editor.part("part-text").props.text).toBe("Typed meanwhile.");
  }));

  it("the same setting changed again while the save runs: the newer one wins", { timeout: TIMEOUT }, () => warned("part-text", async () => {
    await editor.open("part-text", 1280);
    await press(T + "alignment", "Right");
    await save(() => press(T + "alignment", "Left"));
    expect(look(editor.part("part-text"))).toEqual({ "text.align": "right" });
    await save();
    expect(look(editor.part("part-text"))).toEqual({ "text.align": "left" });
  }));

  it("a setting put back to the theme's while the save runs goes with the next save", { timeout: TIMEOUT }, () => warned("part-headline", async () => {
    const size = () => look(editor.part("part-headline"))["text.size"], H = "part-headline/style/";
    await editor.open("part-headline", 1280);
    await press(H + "alignment", "Right");
    await press(H + "size", "Extra large");
    await save(() => press(H + "size", "Theme"));
    expect(size(), "saved as it was sent").toBeDefined();
    await save();
    expect(size()).toBeUndefined();
    expect(editor.part("part-headline").layout.align).toBe("end");
  }));

  it("a refused save: what it held and what was typed meanwhile both stay to be saved, the newer one wins", { timeout: TIMEOUT }, () => warned("part-text", async () => {
    const { page } = editor, before = editor.part("part-text"), at = "**/api/admin/leadgen/sections/*";
    await editor.open("part-text", 1280);
    await press(T + "alignment", "Right");
    await type("part-text/content/text", "Sent first.");
    let sent = false;
    const refuse = async (route: any) => {
      if (route.request().method() !== "PATCH") return route.fallback();
      await type(T + "line-height", "170");
      await type("part-text/content/text", "Typed meanwhile.");
      await route.fulfill({ status: 400, json: { error: "Not like this." } });
      sent = true;
    };
    await page.route(at, refuse);
    await page.locator("#lg-section-save").click();
    await expect.poll(() => sent).toBe(true);
    await page.unroute(at, refuse);
    await expect.poll(() => page.locator("#lg-section-save").isEnabled()).toBe(true);
    expect(editor.part("part-text")).toEqual(before);
    expect(await box("part-text/content/text")).toBe("Typed meanwhile.");
    await save();
    expect(look(editor.part("part-text"))).toEqual({ "text.align": "right", "text.line_height": "1.7x" });
    expect(editor.part("part-text").props.text).toBe("Typed meanwhile.");
  }));

  it("a part inside a card, and the card beside it", { timeout: TIMEOUT }, () => warned("part-card", async () => {
    await editor.open("part-card", 1280);
    const inside = () => editor.part("part-card").children.find((c: Obj) => /_body$/.test(c.question_id)) as Obj;
    const open = async (qid: string) => { await editor.page.locator(`[data-outline-qid="${qid}"] [data-outline-row]`).first().evaluate(el => (el as any).click()); await editor.page.waitForTimeout(150); };
    await open(inside().question_id);
    await press(T + "alignment", "Right");
    await save();
    expect(look(inside())).toMatchObject({ "text.align": "right" });
    await type(T + "line-height", "170");
    await save();
    expect(look(inside())).toMatchObject({ "text.align": "right", "text.line_height": "1.7x" });
    const kept = inside();
    await open(editor.part("part-card").question_id);
    await press("part-card/style/shadow", "Large");
    await save();
    expect(inside(), "the part inside keeps its settings").toEqual(kept);
  }));

  it("Undo after the save goes back to what was saved, not further", { timeout: TIMEOUT }, () => warned("part-text", async () => {
    await editor.open("part-text", 1280);
    await press(T + "alignment", "Right");
    await save();
    await type("part-text/content/text", "Not wanted.");
    await editor.page.locator('[data-studio-act="undo"]').first().evaluate(el => (el as any).click());
    await editor.page.waitForTimeout(150);
    await type(T + "line-height", "170");
    await save();
    expect(look(editor.part("part-text"))).toEqual({ "text.align": "right", "text.line_height": "1.7x" });
  }));
});
