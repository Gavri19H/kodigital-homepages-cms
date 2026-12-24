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
    const answer = await sent;
    expect(answer.status(), answer.ok() ? "" : await answer.text()).toBe(200);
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

  // S0's list, REQUESTS 3364.
  const outline = async (qid: string) => {
    await editor.page.locator(`[data-outline-qid="${qid}"] [data-outline-row]`).first().evaluate(el => (el as any).click());
    await editor.page.waitForTimeout(150);
  };
  const act = async (name: string) => {
    await editor.page.locator(`[data-studio-act="${name}"]`).first().evaluate(el => (el as any).click());
    await editor.page.waitForTimeout(150);
  };
  const all = (entry: string) => (JSON.parse(row(entry).content_json as string) as Obj).components as Obj[];

  it("three saves in a row, each with one more setting", { timeout: TIMEOUT }, () => warned("part-text", async () => {
    await editor.open("part-text", 1280);
    await press(T + "alignment", "Right");
    await save();
    await type(T + "line-height", "170");
    await save();
    await press(T + "size", "Small");
    await save();
    expect(look(editor.part("part-text"))).toEqual({ "text.align": "right", "text.line_height": "1.7x" });
    expect(editor.part("part-text").props.dyn.text_look).toMatchObject({ size: "small" });
  }));

  it("a part inside Columns", { timeout: TIMEOUT }, () => warned("part-columns", async () => {
    await editor.open("part-columns", 1280);
    const inside = () => editor.part("part-columns").children.find((c: Obj) => /_body$/.test(c.question_id)) as Obj;
    await outline(inside().question_id);
    await press(T + "alignment", "Right");
    await save();
    await type(T + "line-height", "170");
    await save();
    expect(look(inside())).toMatchObject({ "text.align": "right", "text.line_height": "1.7x" });
  }));

  it.each(["move-up", "duplicate"])("%s between two saves: every copy keeps the setting", { timeout: TIMEOUT }, how => warned("part-text", async () => {
    await editor.open("part-text", 1280);
    await press(T + "alignment", "Right");
    await save();
    await act(how);
    await save();
    await type(T + "line-height", "170");
    await save();
    const texts = all("part-text").filter(part => part.type === "TextBlock");
    expect(texts.length).toBe(how === "duplicate" ? 2 : 1);
    for (const part of texts) expect(look(part)).toMatchObject({ "text.align": "right" });
    expect(texts.filter(part => look(part)["text.line_height"] === "1.7x").length).toBe(1);
    if (how === "move-up") expect(all("part-text")[0]!.type).toBe("TextBlock");
  }));

  it("two parts changed in one save, one of them with a look", { timeout: TIMEOUT }, () => warned("part-card", async () => {
    await editor.open("part-card", 1280);
    const child = (end: string) => editor.part("part-card").children.find((c: Obj) => c.question_id.endsWith(end)) as Obj;
    await outline(child("_body").question_id);
    await press(T + "alignment", "Right");
    await outline(child("_heading").question_id);
    await editor.page.locator('[data-insp-control$="/content/text"]:visible [data-insp-input], [data-insp-control$="/content/text"] [data-insp-input]').first().evaluate((el: any) => {
      el.value = "Another heading"; for (const n of ["input", "change"]) el.dispatchEvent(new (globalThis as any).Event(n, { bubbles: true }));
    });
    await save();
    const heading = child("_heading"), body = child("_body");
    expect(look(body)).toMatchObject({ "text.align": "right" });
    await outline(editor.part("part-card").question_id);
    await press("part-card/style/shadow", "Large");
    await save();
    expect(child("_heading")).toEqual(heading);
    expect(child("_body")).toEqual(body);
  }));

  it("the warning stays to be read, the part stays picked and the page stays where it was", { timeout: TIMEOUT }, () => warned("part-text", async () => {
    await editor.open("part-text", 1280);
    await press(T + "alignment", "Right");
    const where = () => editor.page.evaluate(() => {
      const d = (globalThis as any).document;
      return { picked: d.querySelector('[data-outline-qid][aria-selected="true"], [data-outline-qid].is-selected, [data-outline-qid] [aria-current="true"]')?.closest("[data-outline-qid]")?.getAttribute("data-outline-qid") ?? null,
        entry: d.querySelector('[data-insp-entry]:not([hidden])')?.getAttribute("data-insp-entry"), tab: d.querySelector('[data-insp-entry]:not([hidden]) [data-insp-tab-btn][aria-selected="true"]')?.textContent,
        y: (globalThis as any).scrollY };
    });
    await editor.page.locator('[data-insp-entry="part-text"] [data-insp-tab-btn="Style"]').first().evaluate(el => (el as any).click());
    const before = await where();
    await save();
    await editor.page.waitForTimeout(500);
    expect(await where()).toEqual(before);
    expect(await editor.page.getByText("more than one Continue button").first().isVisible()).toBe(true);
    console.log("WHERE", JSON.stringify(before));
  }));

  it.each([390, 1280])("a phone and a computer value of one setting, at %i", { timeout: TIMEOUT }, width => warned("part-text", async () => {
    const whole = editor.part("part-text"), part = structuredClone(whole);
    delete part.props.dyn.text_look.align;
    part.look = { body_text: { "text.align": "left", "text.align@desktop": "center", "text.line_height": "1.5x", "text.line_height@desktop": "1.2x" } };
    editor.setPart("part-text", part);
    try {
      await editor.open("part-text", width);
      await press(T + "alignment", "Right");
      await save();
      expect(look(editor.part("part-text"))).toEqual({ "text.align": "right", "text.align@desktop": "center", "text.line_height": "1.5x", "text.line_height@desktop": "1.2x" });
      await type(T + "line-height", "170");
      await save();
      await type("part-text/content/text", "Third save.");
      await save();
      expect(look(editor.part("part-text"))).toEqual({ "text.align": "right", "text.align@desktop": "center", "text.line_height": "1.7x", "text.line_height@desktop": "1.2x" });
    } finally { editor.setPart("part-text", whole); }
  }));

  it("Different here saved from its own panel, then the main Save", { timeout: TIMEOUT }, () => warned("part-text", async () => {
    const { page } = editor;
    await editor.open("part-text", 1280);
    await page.locator('[data-insp-entry="part-text"] [data-insp-tab-btn="Style"]').first().evaluate(el => (el as any).click());
    const panel = page.locator('[data-studio-module="different-here"]');
    await panel.locator('[data-look-tab-toggle="text"]').click();
    const field = panel.locator('[data-look-key="text.colour"] input').first();
    await field.fill("#7A2E9B");
    await field.blur();
    await panel.locator("[data-look-save]").click();
    await panel.locator("[data-look-status]").filter({ hasText: /^Saved\./ }).waitFor();
    const once = editor.part("part-text");
    expect(look(once)).toMatchObject({ "text.colour": "#7A2E9B" });
    await press(T + "alignment", "Right");
    const sent = page.waitForResponse(res => res.request().method() === "PATCH");
    await page.locator("#lg-section-save").click();
    // The panel has saved the section itself, so the main Save is refused with a sentence and nothing is lost.
    expect((await sent).status()).toBe(412);
    await page.getByText("This section was saved after you opened it.").first().waitFor();
    expect(look(editor.part("part-text")), "the colour of the panel is never lost").toMatchObject({ "text.colour": "#7A2E9B" });
  }));

  it("the colour of a single bar of a chart", { timeout: TIMEOUT }, () => warned("part-bars-chart", async () => {
    const whole = editor.part("part-bars-chart"), part = structuredClone(whole), bars = { "box.bar_colour": { items: { 0: "#0abC12" } } };
    part.props.dyn.chart = { ...part.props.dyn.chart, bar_colour: "per_bar" };
    part.look = { chart_drawing: bars };
    editor.setPart("part-bars-chart", part);
    try {
      await editor.open("part-bars-chart", 1280);
      let before = JSON.stringify(editor.part("part-bars-chart"));
      for (const [id, option] of [["bar-thickness", "Thick"], ["value-position", "Above the bar"]] as const) {
        await press("part-bars-chart/style/" + id, option);
        await save();
        const now = editor.part("part-bars-chart");
        expect(look(now), id).toMatchObject(bars);
        expect(JSON.stringify(now), id + " is stored").not.toBe(before);
        before = JSON.stringify(now);
      }
    } finally { editor.setPart("part-bars-chart", whole); }
  }));
});
