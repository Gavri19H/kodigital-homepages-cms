// B5, REQUESTS row 3046 (S0): "Space above and below" in the editor against the page. A part with its own space also decides the
// edge of its neighbour; the page's script does that (l3/client/place.ts), the editor doesn't, so None still shows a gap there.
// Expected values, from: S0, row 3046: "who builds by hand must see what a visitor gets"; the control's own words, l3/options.ts
// "Space above and below (overrides the section gap)": None = 0, Medium = the theme's --lg-space-md. Read in each document
// itself, so the editor's test funnel and the page's test funnel may have different themes.
// B5_TABLE=1 prints editor (server drawing), page, preview and Play side by side; that is the table row 3046 asks for.
import { chromium, type Browser, type Frame, type Page } from "playwright";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import "../src/admin/leadgen/inspector/binder"; // before the helpers, or the theme editor misses its groups
import { LG_DYN_ENGINE_FILE, LG_DYN_ENGINE_JS } from "../src/public/leadgen/dynamic/client/dyn-engine.generated";
import { LG_DYN_PACKS } from "../src/public/leadgen/dynamic/packs.generated";
import { closePages, part, WIDTHS } from "./helpers/dyn-look-p05-draw";
import { startEditor, type Editor } from "./helpers/dyn-look-p05-editor";
import { drawFourPlaces, lookFixture } from "./helpers/dyn-look-places";

type Obj = Record<string, any>;
const ONE = "First words", TWO = "Second words";
const text = (serial: number, words: string): Obj => { const node = part("part-text", serial) as Obj; return { ...node, props: { ...node.props, text: words } }; };
const card = (serial: number, words: string): Obj => ({ ...part("part-card", serial) as Obj, children: [text(serial + 10, words)] });
const group = (serial: number, children: Obj[]): Obj => ({ ...part("part-group", serial) as Obj, children });
const row = (node: Obj): Obj => ({ ...node, layout: { ...node.layout, row: "row_b5" } });
const space = (node: Obj, step?: string): Obj => step ? { ...node, props: { ...node.props, dyn: { ...node.props?.dyn, spacing: { space_above_below: step } } } } : node;

/** The part that carries the setting first, or second; what stands beside it; where both stand. */
const shapes: [string, (step?: string) => Obj[]][] = [
  ["Text, then a Card", step => [space(text(1, ONE), step), card(2, TWO)]],
  ["Text, then a Text", step => [space(text(1, ONE), step), text(2, TWO)]],
  ["Text without it, then a Card with it", step => [text(1, ONE), space(card(2, TWO), step)]],
  ["Text, then a Group", step => [space(text(1, ONE), step), group(4, [card(2, TWO), text(3, "Last words")])]],
  ["Text, then a Card in a row", step => [space(text(1, ONE), step), row(card(2, TWO)), row(text(3, "Last words"))]],
  ["inside a Group: Text, then a Card", step => [group(4, [space(text(1, ONE), step), card(2, TWO)])]],
];
const steps: [string, string | undefined][] = [["None", "none"], ["Medium", "m"], ["not set", undefined]];

/** The gap between the two parts in px, and the theme's Medium in the same document. */
const readGap = ([one, two]: readonly [string, string]) => {
  const w = globalThis as any, d = w.document;
  const leaf = (words: string) => [...d.querySelectorAll("p,div,span")].filter((el: any) => el.textContent.trim() === words && el.getClientRects().length).at(-1) as any;
  const a = leaf(one), b = leaf(two);
  if (!a || !b) return null;
  const probe = d.createElement("div");
  probe.style.cssText = "position:absolute;visibility:hidden;height:var(--lg-space-md)";
  a.parentElement.appendChild(probe);
  const medium = probe.getBoundingClientRect().height;
  probe.remove();
  return { gap: Math.round((b.closest(".lg-card-panel") ?? b).getBoundingClientRect().top - a.getBoundingClientRect().bottom), medium: Math.round(medium) };
};
type Gap = NonNullable<ReturnType<typeof readGap>>;
const wanted = (step: string | undefined, seen: Gap) => step === "none" ? 0 : seen.medium;

describe("the real editor", () => {
  let editor: Editor;
  beforeAll(async () => { editor = await startEditor(); editor.page.setDefaultTimeout(60_000); }, 300_000);
  afterAll(async () => { await editor?.stop(); });

  /** Opens the section with these parts; the first one takes the place of the fixture's part, so `open` finds it. */
  async function show(parts: Obj[], width: number): Promise<Gap> {
    const entry = parts[0]!.type === "Stack" ? "part-group" : "part-text", id = editor.ids.sections[entry]!;
    const stored = JSON.parse((editor.db.prepare("SELECT content_json FROM leadgen_sections WHERE public_id = ?").get(id) as Obj).content_json);
    stored.components = [stored.components[0], { ...parts[0], question_id: stored.components[1].question_id }, ...parts.slice(1)];
    editor.db.prepare("UPDATE leadgen_sections SET content_json = ? WHERE public_id = ?").run(JSON.stringify(stored), id);
    await editor.open(entry, 1280);
    // By script, as the editor's helper does: the button can stand behind a menu.
    await editor.page.locator(`[data-canvas-viewport="${width === 390 ? "mobile" : "desktop"}"]`).first().evaluate(el => (el as unknown as { click(): void }).click());
    const frame = await (await editor.page.waitForSelector("#lg-studio-canvas-frame")).contentFrame() as Frame;
    await frame.waitForFunction(words => (globalThis as any).document.body?.textContent.includes(words), TWO);
    // Two equal readings, half a second apart: the editor draws again after the button.
    let last = "", seen: Gap | null = null;
    for (let i = 0; i < 20; i++) {
      seen = await frame.evaluate(readGap, [ONE, TWO] as const);
      if (seen && JSON.stringify(seen) === last) return seen;
      last = JSON.stringify(seen);
      await editor.page.waitForTimeout(500);
    }
    throw new Error("the editor doesn't show both parts, or doesn't come to rest: " + last);
  }

  for (const [name, make] of shapes) for (const width of WIDTHS) for (const [label, step] of steps) if (step) {
    it(`${name}, ${label}: the editor shows the gap the setting names, ${width}`, async () => {
      const seen = await show(make(step), width);
      console.log("B5 editor", name, label, width, JSON.stringify(seen));
      expect(seen.gap).toBe(wanted(step, seen));
    }, 240_000);
  }
  // The chosen part stands in the editor's own box. Taking that box away gives the drawing of the page.
  for (const [entry, expected, step] of [["part-amount", 12], ["part-amount", 12, "l"], ["part-address", undefined], ["part-number", undefined]] as [string, number | undefined, string?][]) {
    it(`${entry}${step ? " with Space above and below Large" : ""}, chosen: its label, its box and the part under it stand as on the page, 390`, async () => {
      const id = editor.ids.sections[entry]!;
      const stored = JSON.parse((editor.db.prepare("SELECT content_json FROM leadgen_sections WHERE public_id = ?").get(id) as Obj).content_json);
      const own = stored.components[1];
      stored.components = [stored.components[0], space({ ...own, layout: undefined, props: { ...own.props, label: ONE } }, step), { ...text(2, TWO), layout: undefined }];
      editor.db.prepare("UPDATE leadgen_sections SET content_json = ? WHERE public_id = ?").run(JSON.stringify(stored), id);
      await editor.open(entry, 1280);
      await editor.page.locator('[data-canvas-viewport="mobile"]').first().evaluate(el => (el as unknown as { click(): void }).click());
      const frame = await (await editor.page.waitForSelector("#lg-studio-canvas-frame")).contentFrame() as Frame;
      await frame.waitForFunction(() => (globalThis as any).innerWidth === 390);
      if (!await frame.locator("[data-selection-wrap]").count()) await frame.locator(`[data-question-id="${own.question_id}"]`).first().click({ force: true });
      await frame.waitForSelector("[data-selection-wrap]");
      const seen = await frame.evaluate(words => {
        const d = (globalThis as any).document, wrap = d.querySelector("[data-selection-wrap]"), el = wrap.firstElementChild, before = wrap.previousElementSibling;
        const next = [...d.querySelectorAll("p,div,span")].filter((e: any) => e.textContent.trim() === words).at(-1) as any;
        const read = () => ({ label: before ? el.getBoundingClientRect().top - before.getBoundingClientRect().bottom : null, next: next.getBoundingClientRect().top - el.getBoundingClientRect().bottom });
        const chosen = read();
        wrap.parentNode.insertBefore(el, wrap); wrap.remove();
        return { chosen, page: read() };
      }, TWO);
      console.log("chosen part", entry, JSON.stringify(seen));
      // With a space of its own the editor writes the margins on its box, so only the label's gap can be compared there.
      if (!step) expect(seen.chosen).toEqual(seen.page);
      if (expected) expect(seen.chosen.label).toBe(expected);
    }, 240_000);
  }
  it("nobody set a space: the editor writes no margin on any part", async () => {
    await show(shapes[0]![1](), 1280);
    const frame = await (await editor.page.waitForSelector("#lg-studio-canvas-frame")).contentFrame() as Frame;
    expect(await frame.evaluate(() => [...(globalThis as any).document.querySelectorAll('[style*="margin"]')].filter((el: any) => /margin-(top|bottom):[^;]*!important/.test(el.getAttribute("style"))).length)).toBe(0);
  }, 240_000);
});

const packs = new Map<string, string>([...Object.values(LG_DYN_PACKS).map(p => [p.file, p.js] as const), [LG_DYN_ENGINE_FILE, LG_DYN_ENGINE_JS]]);
const HOOK = "window.__LG_DYN__ && window.__LG_DYN__.register('b5', { boot(engine) { window.b5Engine = engine; } });";
/** The test funnel opens this screen for returning visitors only; that rule is taken off, as in helpers/dyn-look-p05-draw.ts. */
const visitorPage = (html: string) => html.replace(/(<script[^>]*id="lg-config"[^>]*>)([\s\S]*?)(<\/script>)/, (_all, open: string, json: string, close: string) => {
  const config = JSON.parse(json);
  for (const screen of config.dyn?.quote?.flow?.screens ?? []) if (screen.show_when) {
    const rule = JSON.stringify(screen.show_when);
    for (const part of config.sections.find((s: Obj) => s.section_public_id === screen.section)?.components ?? []) if (JSON.stringify(part.conditional) === rule) delete part.conditional;
    delete screen.show_when;
  }
  return open + JSON.stringify(config).replaceAll("<", "\\u003c") + close;
}).replace("</body>", '<script defer src="/b5-hook.js"></script></body>');


describe("the visitor page, as it is and stays", () => {
  let browser: Browser;
  beforeAll(async () => { browser = await chromium.launch(); });
  afterAll(async () => { await browser?.close(); await closePages(); });

  async function gapOf(html: string, visitor: boolean, width: number): Promise<Gap | null> {
    const page: Page = await browser.newPage({ viewport: { width, height: 900 } });
    try {
      await page.route("**/*", route => {
        const name = new URL(route.request().url()).pathname, file = name.split("/").pop()!;
        if (name === "/") return route.fulfill({ contentType: "text/html", body: visitor ? visitorPage(html) : html });
        const script = file === "b5-hook.js" ? HOOK : packs.get(file) ?? [...packs].find(([f]) => file.endsWith(".__HASH__.js") && f.startsWith(file.replace("__HASH__.js", "")))?.[1];
        if (script !== undefined) return route.fulfill({ contentType: "text/javascript", body: script });
        return /^(fetch|xhr|ping)$/.test(route.request().resourceType()) ? undefined : route.fulfill({ status: 404, body: "" });
      });
      await page.goto("https://b5.invalid/", { waitUntil: "load" });
      if (visitor) await page.evaluate(words => {
        const e = (globalThis as any).b5Engine, index = e.config.sections.findIndex((_: unknown, i: number) => e.sectionEl(i)?.textContent.includes(words));
        if (index < 0) throw new Error("the screen with the parts is not on the visitor page");
        e.goTo(index);
      }, TWO);
      await page.waitForTimeout(1_200);
      return await page.evaluate(readGap, [ONE, TWO] as const);
    } finally { await page.close(); }
  }
  for (const [name, make] of shapes) for (const width of WIDTHS) for (const [label, step] of steps) {
    it(`${name}, ${label}: page, ${width}`, async () => {
      const docs = await drawFourPlaces(lookFixture({ parts: make(step) }), width), page = await gapOf(docs.page, true, width);
      if (process.env.B5_TABLE) console.log("B5 table", JSON.stringify({ name, label, width, page: page?.gap, editor: (await gapOf(docs.canvas, false, width))?.gap,
        preview: (await gapOf(docs.preview, false, width))?.gap, play: (await gapOf(docs.play, false, width))?.gap, medium: page?.medium }));
      expect(page, "both parts are drawn").not.toBeNull();
      if (step) expect(page!.gap).toBe(wanted(step, page!));
    }, 240_000);
  }
});
