// B5 fields (S0, REQUESTS lines 1545 and 1580): saved values that draw on the visitor page and had no setting in the editor.
//   1. Text and Legal: an alignment saved in the old place (layout.align) shows in "Alignment"; a pick removes the old one.
//   2. "Question label" on Choice, Picture answers, Multi-select, Yes / No and Tick box: typed, saved, loaded, drawn, cleared.
//   3. Bars: the changing messages, the seconds of the fill and the pause while a pop-up is open.
// Red on the base: every case but the one of an Alignment in the new place.
import { Script } from "node:vm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import "../src/admin/leadgen/inspector/binder"; // before the helpers, or the theme editor misses its groups
import { inspectorClientScript, renderInspectorV2 } from "../src/admin/leadgen/inspector/engine";
import { MAP_ROWS } from "../src/public/leadgen/look/map/index";
import { ROOT, closePages, counts, measure, onPage, part as plain, scriptOf, visitorPage } from "./helpers/dyn-look-p05-draw";
import { startEditor, type Editor, type Obj } from "./helpers/dyn-look-p05-editor";
import { drawFourPlaces, lookFixture } from "./helpers/dyn-look-places";
import { miniDocument } from "./helpers/mini-dom";
import { hasSqlite } from "./helpers/x06-a2-sqlite";

describe("1. Alignment reads the old saved place and empties it", () => {
  const ID = "part-text/style/alignment";
  const text = (more: Obj = {}, look?: Obj): Obj => ({ type: "TextBlock", question_id: "q_one", props: { role: "body", text: "Made-up words", ...(look && { dyn: { text_look: look } }) }, ...more });
  function open(record: Obj) {
    const document = miniDocument(renderInspectorV2({ live: false, quoteId: null, sectionPublicId: null }, { entries: ["part-text"] })), window = { addEventListener() {} } as Obj;
    new Script(inspectorClientScript()).runInNewContext({ window, document, selectedNode: () => record });
    window.__LG_INSPECTOR__.populate("part-text", record);
    const chips = () => document.querySelector(`[data-insp-control="${ID}"]`)!.querySelectorAll("[data-insp-option]");
    return { marked: () => chips().filter(el => el.getAttribute("aria-pressed") === "true").map(el => el.getAttribute("data-insp-option")),
      pick: (label: string) => chips().find(el => el.getAttribute("data-insp-option") === label)!.click(),
      collect: () => window.__LG_INSPECTOR__.collect(record) as { record: Obj; changed: boolean } };
  }

  it.each([["start", "Left"], ["center", "Centre"], ["end", "Right"]])("layout.align %s shows %s, and opening the part changes nothing", (align, label) => {
    const part = text({ layout: { align, width: "full" } }), ui = open(part);
    expect(ui.marked()).toEqual([label]);
    expect(ui.collect()).toEqual({ record: part, changed: false });
  });
  it("the new place wins, and nothing stored is Inherit, as before", () => {
    expect(open(text({ layout: { align: "center" } }, { align: "right" })).marked()).toEqual(["Right"]);
    expect(open(text()).marked()).toEqual(["Inherit"]);
  });
  it.each([["Right", { align: "right" }], ["Centre", { align: "center" }], ["Inherit", undefined]] as [string, Obj | undefined][])(
    "picking %s removes the old place and keeps the part's width", (label, look) => {
      const ui = open(text({ layout: { align: "center", width: "full" } }));
      ui.pick(label);
      const { record } = ui.collect();
      expect(record.layout).toEqual({ width: "full" });
      expect(record.props.dyn?.text_look).toEqual(look);
    });
  it("the old place stays out of the look map: as a look value it could change how a live page draws", () => {
    expect(MAP_ROWS.find(row => row.control === ID)!.binding.valueMap.filter(item => item.path)).toEqual([]);
  });
});

describe.skipIf(!hasSqlite)("in the editor and on the visitor page", () => {
  let editor: Editor;
  beforeAll(async () => { editor = await startEditor(); }, 120_000);
  afterAll(async () => { await editor?.stop(); await closePages(); });
  const row = (id: string) => editor.page.locator(`[data-insp-control="${id}"]`).first();
  const field = (id: string) => row(id).locator("input").first();
  /** Opens the part on a tab. On Content the closed group "After" is opened too: rows the prototype doesn't draw stand in it. */
  const show = async (entry: string, width: number, tab: string) => {
    await editor.open(entry, width);
    await editor.tab(tab);
    if (tab === "Content") await editor.page.locator(`[data-insp-group="${entry}/content/after"]`).first().evaluate(el => { ((el.closest("details") ?? el) as unknown as { open: boolean }).open = true; });
  };
  const drawn = async (part: Obj) => Object.fromEntries(Object.entries(await measure([ROOT(part.question_id)], lookFixture({ parts: [part] })))
    .filter(([where]) => where.startsWith("page ")).map(([where, [drawing]]) => [where, drawing!]));
  /** Goes to the part's screen on the visitor page; gives back after how many milliseconds its fill was finished. With `popup`
   *  the page says after 300 ms that a pop-up opened and after 3,000 ms that it closed (the two moments the pop-up code sends). */
  const filled = async (part: Obj, width: number, popup = false): Promise<number> => {
    const root = ROOT(part.question_id), html = visitorPage((await drawFourPlaces(lookFixture({ parts: [part] }), width)).page, [root]);
    const page = await editor.page.context().browser()!.newPage({ viewport: { width, height: 900 } });
    try {
      await page.route("**/*", route => {
        const { pathname } = new URL(route.request().url()), script = scriptOf(pathname.split("/").pop()!);
        return pathname === "/" ? route.fulfill({ contentType: "text/html", body: html })
          : script === undefined ? route.fulfill({ status: 404, body: "" }) : route.fulfill({ contentType: "text/javascript", body: script });
      });
      await page.goto("https://p05.invalid/", { waitUntil: "load" });
      // Nobody answers "start of a visit" here: after its tries the page goes back to its first screen, once. Leave for good only after that.
      await page.evaluate(() => (globalThis as any).p05Engine.goTo(1));
      await page.waitForFunction(() => !(globalThis as any).p05Engine.sectionEl(0).hidden, undefined, { timeout: 20_000 });
      return await page.evaluate(([where, waits]) => new Promise<number>((done, fail) => {
        const w = globalThis as any, e = w.p05Engine, own = w.document.querySelector(where);
        const index = e.config.sections.findIndex((_: unknown, i: number) => e.sectionEl(i)?.contains(own));
        if (!own || index < 0 || !e.sectionEl(index).hidden) return fail(new Error("the part must stand on a screen that is not shown yet"));
        const start = w.performance.now(), say = (name: string) => w.dispatchEvent(new w.CustomEvent(name, { detail: { popup: "made-up" } }));
        w.document.addEventListener("lg:visual-finished", () => done(w.performance.now() - start), { once: true });
        w.setTimeout(() => fail(new Error("the fill never finished")), 15_000);
        e.goTo(index);
        if (waits) { w.setTimeout(() => say("popup_shown"), 300); w.setTimeout(() => say("popup_closed"), 3_000); }
      }), [root, popup] as const);
    } finally { await page.close(); }
  };
  /** Puts a plain part of the entry on its screen; gives back the way to restore the old one. */
  const start = (entry: string) => {
    const old = editor.part(entry), part: Record<string, any> = { ...plain(entry, 1), question_id: old.question_id, ...(old.internal_field !== undefined && { internal_field: old.internal_field }) };
    delete part.props?.label;
    editor.setPart(entry, part);
    return () => editor.setPart(entry, old);
  };

  describe.each([390, 1280] as const)("at %i", width => {
    it.each(["part-choice", "part-picture-answers", "part-multi-select", "part-yes-no", "part-tick-box"])("2. Question label on %s", async entry => {
      const ID = `${entry}/content/question-label`, old = editor.part(entry), back = start(entry);
      // The label stands beside the answers, inside the question's card. Counted as a visitor sees it, on the page and in Play.
      const labels = () => Promise.all((["page", "play"] as const).map(place => onPage([ROOT(old.question_id)], lookFixture({ parts: [editor.part(entry)] }), width, page =>
        page.locator(ROOT(old.question_id)).first().locator("xpath=ancestor::*[contains(@class,'lg-question-card')][1]").locator(".lg-label:visible", { hasText: "Which one is yours?" }).count(), place)));
      try {
        await show(entry, width, "Content");
        expect(await row(ID).count(), "the setting is on the Content tab").toBe(1);
        expect(await field(ID).inputValue()).toBe("");
        const before = editor.part(entry);
        expect(await labels(), "no label on the page yet").toEqual([0, 0]);
        await field(ID).fill("Which one is yours?");
        await editor.save();
        expect(editor.part(entry)).toEqual({ ...before, props: { ...before.props, label: "Which one is yours?" } });
        expect(await labels(), "the label is on the page").toEqual([1, 1]);
        await show(entry, width, "Content");
        expect(await field(ID).inputValue(), "after loading again").toBe("Which one is yours?");
        await field(ID).fill("");
        await editor.save();
        expect(editor.part(entry), "emptied: as before").toEqual(before);
      } finally { back(); }
    }, 180_000);

    it("3. Bars: messages, seconds and pause", async () => {
      const entry = "part-bars-chart", MESSAGES = `${entry}/content/changing-messages-under-it-up-to-8`, back = start(entry);
      const TAKES = `${entry}/animation/all-bars-take`, PAUSE = `${entry}/action/pause-while-any-pop-up-is-open`;
      const pause = () => row(PAUSE).locator('input[type="checkbox"]').first();
      try {
        const before = editor.part(entry), plainDrawing = await drawn(before);
        await show(entry, width, "Content");
        await row(MESSAGES).getByRole("button", { name: "+ Add message" }).click();
        await row(MESSAGES).locator("li input").last().fill("Looking at your answers");
        await editor.tab("Animation");
        await field(TAKES).fill("2.5");
        expect(await pause().isChecked(), "the pause stands on Animation, as for the Ring").toBe(false);
        await pause().evaluate(el => (el as unknown as { click(): void }).click()); // drawn as a switch over the box
        await editor.save();
        const after = editor.part(entry);
        expect(after.props.fill).toEqual({ ...before.props.fill, messages: ["Looking at your answers"], seconds: 2.5, pause_for_popup: true });
        expect({ ...after.props, fill: null }, "nothing else moved").toEqual({ ...before.props, fill: null });
        for (const [where, drawing] of Object.entries(await drawn(after))) expect(counts(plainDrawing[where]!, drawing), `the message on ${where}`).not.toEqual([]);
        // The seconds: 1 as long as nothing is set, 2.5 now. The pause: the pop-up closes at 3 s, so a fill that waits ends after that.
        expect(await filled(before, width), "nothing set: one second").toBeLessThan(2_300);
        expect(await filled(after, width), "2.5 seconds").toBeGreaterThan(2_400);
        expect(await filled(before, width, true), "nothing set: no pause").toBeLessThan(2_900);
        expect(await filled({ ...after, props: { ...after.props, fill: { ...after.props.fill, seconds: 1 } } }, width, true), "it waits for the pop-up").toBeGreaterThan(3_000);
        await show(entry, width, "Content");
        expect(await row(MESSAGES).locator("li input").first().inputValue()).toBe("Looking at your answers");
        await editor.tab("Animation");
        expect(await field(TAKES).inputValue()).toBe("2.5");
        expect(await pause().isChecked()).toBe(true);
      } finally { back(); }
    }, 180_000);
  });
});
