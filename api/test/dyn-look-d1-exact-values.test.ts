// R7-175: reset, a preset swap and a typed value keep exactly what the person set, after save and reload.
// The eight findings, pressed in the real editor in Chromium over the real routes and database.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { startEditor, type Editor, type Obj } from "./helpers/dyn-look-p05-editor";
import { hasSqlite } from "./helpers/x06-a2-sqlite";

const TIMEOUT = 120_000;
describe.skipIf(!hasSqlite)("R7-175 what was set is what is kept", () => {
  let editor: Editor;
  beforeAll(async () => { editor = await startEditor(); editor.page.on("dialog", d => { d.accept().catch(() => {}); }); }, TIMEOUT);
  afterAll(async () => { await editor?.stop(); });

  const row = (id: string) => editor.page.locator(`[data-insp-control="${id}"]`).first();
  const chip = (id: string, name: string) => row(id).locator(`[data-insp-option="${name}"]`).first().click({ timeout: 4000 });
  const pressed = (id: string) => row(id).locator('[data-insp-option][aria-pressed="true"]').evaluateAll(all => all.map(el => (el as any).getAttribute("data-insp-option")));
  const show = async (entry: string, tab = "Style") => { await editor.open(entry, 1280); await editor.tab(tab); };
  /** What the canvas draws for the part, or for an element inside it. */
  const drawn = (entry: string, property: string, inside = "") => expect.poll(async () => {
    const qid = editor.part(entry).question_id;
    for (const frame of editor.page.frames()) {
      const el = frame.locator(`[data-question-id="${qid}"]${inside}`).first();
      if (await el.count().catch(() => 0)) return el.evaluate((node, name) => (globalThis as any).getComputedStyle(node)[name], property);
    }
    return "not drawn";
  }, { timeout: 8000 });
  const keeping = async (entry: string, change: ((part: Obj) => void) | null, run: () => Promise<void>) => {
    const kept = editor.part(entry);
    if (change) { const part = structuredClone(kept); change(part); editor.setPart(entry, part); }
    try { await run(); } finally { editor.setPart(entry, kept); }
  };

  it("#2 a card border colour keeps its opacity", { timeout: TIMEOUT }, () => keeping("part-card", null, async () => {
    const id = "part-card/style/border-colour", code = row(id).getByLabel("Border colour hex code");
    await show("part-card");
    await row(id).locator("summary").click();
    await code.pressSequentially("#11223380");
    await code.press("Tab");
    await editor.save();
    // The save keeps a part's look under its new keys (look/write-through.ts); the reopened editor reads it back below.
    expect(editor.part("part-card").look.info_card).toMatchObject({ "box.border.colour": "#11223380" });
    expect(editor.part("part-card").props.dyn.card_detail).toMatchObject({ edge: "right", border_px: 3 });
    await show("part-card");
    expect(await code.inputValue()).toBe("#11223380");
    await drawn("part-card", "borderRightColor").toBe("rgba(17, 34, 51, 0.5)") /* 80 of FF, as Chromium writes it */;
    // Refused with its reason at the field; the colour before stays.
    await row(id).locator("summary").click();
    await code.fill("#1122");
    await code.press("Tab");
    expect(await row(id).locator("output").innerText()).toMatch(/hex digits/);
  }));

  it("#4 Reset, then an edge: only the edge is stored", { timeout: TIMEOUT }, () => keeping("part-picture", null, async () => {
    await show("part-picture");
    await row("part-picture/style/look-for-the-whole-funnel").locator("button", { hasText: "Reset to theme" }).click();
    await chip("part-picture/style/width", "Edge to edge");
    await editor.save();
    expect(editor.part("part-picture").props.dyn.picture).toEqual({ edge_to_edge: true });
    await show("part-picture");
    expect(await pressed("part-picture/style/width")).toEqual(["Edge to edge"]);
  }));

  it("#6 a fit and a speed change nothing else", { timeout: TIMEOUT }, async () => {
    await keeping("part-picture", null, async () => {
      const before = editor.part("part-picture");
      await show("part-picture");
      await chip("part-picture/style/fit", "Fill the box");
      await editor.save();
      expect(editor.part("part-picture")).toEqual({ ...before, props: { ...before.props, image_fit: "cover" } });
    });
    await keeping("part-loading-steps", null, async () => {
      const before = editor.part("part-loading-steps");
      await show("part-loading-steps", "Animation");
      await chip("part-loading-steps/animation/speed", "Stops and starts like real loading");
      await chip("part-loading-steps/animation/how-it-appears", "Pop");
      await editor.save();
      const { fill, dyn } = editor.part("part-loading-steps").props;
      expect(fill).toEqual({ ...before.props.fill, curve: fill.curve });
      expect(fill.curve).not.toBe(before.props.fill.curve);
      expect(dyn).toEqual({ ...before.props.dyn, motion: { ...before.props.dyn.motion, enter: "pop" } });
    });
  });

  it("#7 a Story text size of one's own is kept, shown and drawn", { timeout: TIMEOUT }, () => keeping("part-story", null, async () => {
    const id = "part-story/style/text-size", own = row(id).getByLabel("Custom text size in pixels");
    await show("part-story");
    await own.fill("41", { timeout: 4000 });
    await editor.save();
    expect(editor.part("part-story").props.dyn.story_settings).toEqual({ text_size: 41, last_slide: "stop" });
    await show("part-story");
    expect([await own.inputValue(), await pressed(id)]).toEqual(["41", []]);
    await drawn("part-story", "fontSize", " [data-lg-story-text]").toBe("41px");
    await own.fill("999");
    expect(await row(id).getByRole("alert").innerText()).toBe("Enter 8 to 144 pixels. The size before stays until then.");
    await chip(id, "Extra large");
    expect(await own.inputValue()).toBe("");
    await editor.save();
    expect(editor.part("part-story").props.dyn.story_settings.text_size).toBe("extra_large");
  }));

  it("#8 a text's box colour can be None", { timeout: TIMEOUT }, () => keeping("part-text", null, async () => {
    const list = row("part-text/style/box-colour").locator("select");
    await show("part-text");
    await list.selectOption({ label: "None" }, { timeout: 4000 });
    await editor.save();
    expect(editor.part("part-text").props.dyn.text_look).toMatchObject({ background: "soft_box_theme_colour", box_colour: "none", box_shape: "pill" });
    await show("part-text");
    expect(await list.inputValue()).toBe("none");
    await drawn("part-text", "backgroundColor").toBe("rgba(0, 0, 0, 0)");
  }));

  it("#8 a card's corners can be None", { timeout: TIMEOUT }, () => keeping("part-card", part => { delete part.props.round_corners; }, async () => {
    const id = "part-card/style/corners";
    await show("part-card");
    await chip(id, "None");
    await editor.save();
    expect(editor.part("part-card").look.info_card).toMatchObject({ "box.corners.all": 0 });
    await show("part-card");
    expect(await pressed(id)).toEqual(["None"]);
    await drawn("part-card", "borderTopLeftRadius").toBe("0px");
  }));

  it("#9 Full, then Edge to edge: no column width or inset stays beside it", { timeout: TIMEOUT }, () => keeping("part-picture", null, async () => {
    const width = "part-picture/style/width";
    await show("part-picture");
    await chip(width, "Full");
    await chip(width, "Edge to edge");
    await editor.save();
    expect(editor.part("part-picture").props.dyn.picture).toEqual({ extend_to_frame: true, desktop_height_px: 120, shadow: "soft", edge_to_edge: true });
    await show("part-picture");
    expect(await pressed(width)).toEqual(["Edge to edge"]);
    // A column width picked after it stays.
    await chip("part-picture/style/column-width", "Inside padding");
    await editor.save();
    expect(editor.part("part-picture").props.dyn.picture.column_width).toBe("content");
  }));

  it("#10 a pop-up width beyond the old range saves; a refused one says why at its field", { timeout: TIMEOUT }, async () => {
    const id = "theme-popups/pop-up-frame/width-on-desktop", box = row(id).locator("input").first();
    const stored = async () => JSON.parse((await editor.call("GET", `/themes/${editor.ids.theme}`)).text).item.dyn.popups;
    const before = await stored();
    const type = async (value: string) => {
      await editor.page.goto(`https://studio.test/admin/leadgen/themes?theme=${editor.ids.theme}`);
      await editor.page.locator('[data-insp-screen="theme-popups"]').first().evaluate(el => (el as any).click());
      await box.fill(value);
      await box.press("Tab");
      const answer = editor.page.waitForResponse(res => res.request().method() === "PATCH");
      await editor.page.locator("[data-insp-host-save]:visible").first().click();
      return (await answer).status();
    };
    expect(await type("900")).toBe(200);
    expect(await stored()).toEqual({ ...before, width_desktop: 900 });
    expect(await type("240")).toBe(200);
    expect(await type("5000")).toBe(400);
    await expect.poll(() => row(id).innerText()).toContain("Enter a whole number between 200 and 1600 pixels for the desktop width.");
    expect((await stored()).width_desktop).toBe(240);
  });

  it("#16 Reset acts on its own field and leaves the one set before it", { timeout: TIMEOUT }, () => keeping("part-headline", null, async () => {
    await show("part-headline");
    const panel = editor.page.locator('[data-studio-module="different-here"]').first();
    const [first, last] = ["box.fill.colour", "box.border.colour"].map(key => panel.locator(`[data-look-key="${key}"]`));
    if (!await first!.isVisible()) await panel.locator('[data-look-tab-toggle="box"]').click();
    await first!.locator("select").first().selectOption("accent");
    await last!.locator("select").first().selectOption("success");
    await last!.locator("[data-look-reset]").click();
    expect([await first!.locator("select").first().inputValue(), await last!.locator("select").first().inputValue()]).toEqual(["accent", ""]);
  }));
});
