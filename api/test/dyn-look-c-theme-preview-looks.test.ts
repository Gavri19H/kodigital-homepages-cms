// R7-225: a saved theme's looks show in both theme previews (the Themes page and the Themes tab of a funnel) as a page with this theme draws
// them, also for a theme no funnel uses yet. Expected values: the visitor's page of a funnel with the same theme and parts.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { FUNNEL, SEC } from "./helpers/dyn-look-s6-apply";
import { startBoth, text, type Both, type Obj } from "./helpers/dyn-look-editor-page";
import { LEADGEN_FONT_FACE_CSS } from "../src/public/leadgen/designs/fonts.generated";
import { call } from "./helpers/x06-a2-sqlite";

const LOOKS = (size: number, corners: number): Obj => ({ headline: { "text.size": size, "text.colour": "#7C2D12" }, button: { "box.fill.colour": "#123456", "box.corners.all": corners }, answer_card: { "box.corners.all": corners, "box.fill.colour": "accent" } });
const THEME: Obj = { name: "Preview looks", roles: { brand_primary: "#1D4ED8", accent: "#0EA5E9", page_bg: "#FFFFFF", card: "#FFFFFF", text: "#111827", success: "#15803D", error: "#B91C1C" },
  typography: { headline_font: "Poppins", body_font: "Poppins", base_px: 16 }, controls: { field_height: "medium", button_size: "m", corners: "rounded" }, looks: LOOKS(41, 3) };
const TITLE = "The title of this screen";
const PARTS: Obj[] = [{ type: "QuestionHeadline", question_id: "q_title", bind: "section_headline" }, text("q_words", "Some words"),
  // The parts of the sample the Themes page shows for a theme no funnel uses.
  { type: "TwoButtonYesNo", question_id: "q_insured", internal_field: "insured", answer_type: "boolean", props: { label: "Are you currently insured?", yesLabel: "Yes", noLabel: "No" } },
  { type: "ContinueButton", question_id: "q_next", props: { label: "Continue" } }];
/** Title, words, answer and button as drawn: size, colours, corners, letter. */
const read = (title: string | null) => {
  const w = globalThis as any, d = w.document, n = Math.round, all = [...d.querySelectorAll("body *")].filter((e: any) => e.getClientRects().length && e.innerText) as any[];
  const own = (words: string) => all.filter(e => e.innerText.trim() === words).pop();
  const look = (e: any, box: any) => { const css = w.getComputedStyle(e), b = w.getComputedStyle(box);
    return { size: css.fontSize, colour: css.color, font: css.fontFamily.split(",")[0], weight: css.fontWeight, height: n(box.getBoundingClientRect().height), fill: b.backgroundColor, corners: b.borderTopLeftRadius, line: b.borderTopWidth + " " + b.borderTopColor }; };
  const answer = own("Yes"), button = own("Continue"), head = title && own(title);
  if (!answer || !button || (title && !head)) return null;
  return { ...(head && { title: look(head, head) }), answer: look(answer, answer.closest("button")), button: look(button, button.closest("button")) };
};

const files = (family: string) => [...LEADGEN_FONT_FACE_CSS[family]!.matchAll(/url\("([^"]+)"\)/g)].map(m => m[1]!);

describe("the looks of a saved theme in the theme previews", () => {
  const asked: string[] = []; // font files the editor's page and its previews asked for
  let both: Both, used = "", unused = "";
  beforeAll(async () => {
    both = await startBoth();
    both.editor.on("request", req => { if (/\.woff2/.test(req.url())) asked.push(new URL(req.url()).pathname); });
    const saved = await call(both.db, "PATCH", "/api/admin/leadgen/sections/" + SEC.a, { headline_text: TITLE, status: "active", section_name: "Aaa first", content_json: { components: PARTS } });
    expect(saved.status, JSON.stringify(saved.json)).toBe(200);
    used = await both.theme(THEME);
    unused = await both.theme({ ...THEME, name: "Not used yet" });
    both.db.prepare("UPDATE leadgen_funnels SET theme_json = json_set(theme_json, '$.theme_id', ?) WHERE public_id = ?").run(used, FUNNEL);
  }, 120_000);
  afterAll(async () => { await both?.stop(); });

  beforeEach(() => { asked.length = 0; });
  const themesPage = async (theme: string, title: string | null) => {
    await both.editor.setViewportSize({ width: 1600, height: 1000 });
    await both.editor.goto(`https://editor.invalid/admin/leadgen/themes?theme=${theme}`);
    return drawn(".tm-canvas-frame", title);
  };
  const drawn = async (selector: string, title: string | null) => {
    const el = await both.editor.waitForSelector(selector, { state: "attached" });
    // The Themes page shows the page scaled down, which rounds a 2 px line. Read it at its own size, as wide as the visitor's screen.
    // By a rule of the page: the Themes page writes the zoom into the element again whenever the room for it changes.
    await both.editor.addStyleTag({ content: ".tm-canvas-frame{zoom:1!important}" });
    await el.evaluate((node: any) => { for (let up = node; up; up = up.parentElement) if ((globalThis as any).getComputedStyle(up).zoom !== "1") up.style.setProperty("zoom", "1", "important"); for (const [name, value] of [["width", "1280px"], ["max-width", "none"], ["min-width", "1280px"]]) node.style.setProperty(name, value, "important"); });
    await both.editor.addStyleTag({ content: selector + "{zoom:1!important;width:1280px!important;min-width:1280px!important;max-width:none!important}" });
    let seen: ReturnType<typeof read> = null;
    await expect.poll(async () => (seen = await (await el.contentFrame())!.evaluate(read, title).catch(() => null)), { timeout: 15_000 }).toBeTruthy();
    // The name of a font says nothing about its file: the preview has to ask for it, get it and use it.
    const used = await (await el.contentFrame())!.evaluate(async () => { const { fonts } = (globalThis as any).document; await fonts.ready;
      return { loaded: [...fonts].filter((f: any) => f.status === "loaded").map((f: any) => f.family.replace(/["']/g, "")), failed: [...fonts].filter((f: any) => f.status === "error").length }; });
    console.log("C theme preview fonts", selector, JSON.stringify({ asked, used }));
    expect(new Set(used.loaded), "the theme's font has arrived in the preview").toEqual(new Set(["Poppins"]));
    expect(used.failed, "a font file that never came").toBe(0);
    expect(asked.filter(file => files("Poppins").includes(file)).length, "its file was asked for").toBeGreaterThan(0);
    return seen!;
  };

  it("the Themes page, a theme a funnel uses: as on the page, and again after a look has changed", async () => {
    for (const [size, corners] of [[41, 3], [29, 17]] as const) {
      await both.theme({ looks: LOOKS(size, corners) }, used);
      const page = (await both.measure("page", 1280, read, TITLE))!, preview = await themesPage(used, TITLE);
      console.log("C theme preview, used", JSON.stringify({ page, preview }));
      expect([page.title!.size, page.title!.colour, page.button.fill, page.button.corners], "the page draws the looks, or this case says nothing").toEqual([size + "px", "rgb(124, 45, 18)", "rgb(18, 52, 86)", corners + "px"]);
      expect.soft(preview).toEqual(page);
    }
  }, 180_000);
  it("the Themes page, a theme no funnel uses: the sample is drawn as such a page draws it", async () => {
    await both.theme({ looks: LOOKS(41, 3) }, used);
    const page = await both.measure("page", 1280, read, null), preview = await themesPage(unused, null);
    console.log("C theme preview, unused", JSON.stringify({ page, preview }));
    expect(preview).toEqual(page);
  }, 120_000);
  it("the Themes tab of the funnel: the same section as on the page, with its title", async () => {
    await both.theme({ looks: LOOKS(41, 3) }, used);
    const page = await both.measure("page", 1280, read, TITLE);
    await both.editor.setViewportSize({ width: 1600, height: 1000 });
    await both.editor.goto("https://editor.invalid/admin/leadgen/quotes/61/edit");
    await both.editor.locator('.lg-qtab[data-tab="themes"]').first().evaluate((el: any) => el.click());
    await both.editor.locator(`[data-lg-theme-card][data-section-public-id="${SEC.a}"]`).first().evaluate((el: any) => el.click());
    const preview = await drawn("#lg-theme-canvas-frame", TITLE);
    console.log("C theme preview, tab", JSON.stringify({ page, preview }));
    expect(preview).toEqual(page);
  }, 120_000);
  it("fonts: the first and the second visit ask only for the theme's own font", async () => {
    const own = await both.theme({ ...THEME, name: "Another font", typography: { headline_font: "Newsreader", body_font: "Newsreader", base_px: 16 }, looks: LOOKS(41, 3) });
    const db = both.db, use = (id: string) => db.prepare("UPDATE leadgen_funnels SET theme_json = json_set(theme_json, '$.theme_id', ?) WHERE public_id = ?").run(id, FUNNEL);
    const asked: string[] = [], hear = (req: { url(): string }) => { if (/\.woff2/.test(req.url())) asked.push(new URL(req.url()).pathname); };
    use(own);
    both.page.on("request", hear);
    try {
      for (const visit of ["first", "second"]) {
        asked.length = 0;
        const page = (await both.measure("page", 1280, read, TITLE))!;
        await both.page.evaluate(() => (globalThis as any).document.fonts.ready.then(() => null));
        console.log("C theme fonts", visit, JSON.stringify(asked));
        expect(page.title!.font).toBe("Newsreader");
        expect(asked.length, `${visit} visit loads the font, or this case says nothing`).toBeGreaterThan(0);
        expect(asked.filter(file => !files("Newsreader").includes(file)), `${visit} visit: a font the theme doesn't use`).toEqual([]);
      }
    } finally { both.page.off("request", hear); use(used); }
  }, 120_000);
});
