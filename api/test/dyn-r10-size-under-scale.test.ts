// The answers' text size over a funnel that scales it (0.9: 15 px is drawn 13.5 px). Every size row on show has to do what
// its choices say: each press is stored and drawn, by the canvas and by the visitor's page, at the size that choice stands
// for. A row that can't has no place in the panel. Hiding it and making it work are both right; the box for an exact size
// has to be there and to work either way. What a choice stands for is what the page draws for it
// without a scale. Small stands for 13.5 px too, so over 0.9 a dead Small looks like a working one: it is pressed over 1.2.
import type { Locator } from "playwright";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { FUNNEL, SEC } from "./helpers/dyn-look-s6-apply";
import { next, startBoth, text, WIDTHS, type Both, type Obj } from "./helpers/dyn-look-editor-page";
import { call } from "./helpers/x06-a2-sqlite";

const TIMEOUT = 120_000, Q = "q_size", WORDS = "Alpha one", TYPED = 21;
const EDITOR = `https://editor.invalid/admin/leadgen/sections/${SEC.a}/edit?quote_id=lgq_${"61".padStart(26, "0")}`;
/** The choice, how it is stored, the funnel's scale it is pressed over, the size it stands for. */
const CHOICES = [["Medium", "m", 0.9, 15], ["Large", "l", 0.9, 16.5], ["Small", "s", 1.2, 13.5]] as const;
type Name = (typeof CHOICES)[number][0];

const answers = (id: string, words: string, props: Obj = {}): Obj => ({ type: "ButtonAnswerGroup", question_id: id, internal_field: id + "_field", required: false, answer_type: "enum", props,
  choices: [{ label: words, value: "option_1", analytics_id: "option_1" }, { label: "Another", value: "option_2", analytics_id: "option_2" }] });
/** The text size these words are drawn in, and how wide the document is; null = not drawn. */
const sizeOf = (words: string) => {
  const w = globalThis as any, walk = w.document.createTreeWalker(w.document.body, 4);
  for (let n; (n = walk.nextNode());) if (n.data.trim() === words && n.parentElement.checkVisibility())
    return { px: Math.round(parseFloat(w.getComputedStyle(n.parentElement).fontSize) * 100) / 100, wide: w.innerWidth as number };
  return null;
};

describe("answer text size over a funnel's scale", () => {
  let both: Both;

  beforeAll(async () => {
    both = await startBoth();
    both.editor.setDefaultTimeout(45_000);  // on a busy machine a loading editor answers late; the case's own limit stands
    await both.show([...CHOICES.map(([name, size]) => answers("q_" + size, name + " words", { choice_text: { size } })), next()]);
    for (const width of WIDTHS) for (const [name, , , px] of CHOICES) {
      expect((await both.measure("page", width, sizeOf, name + " words")).px, `${name} without a scale at ${width}`).toBe(px);
    }
  }, 120_000);
  afterAll(async () => { await both?.stop(); });

  const panel = () => both.editor.locator(".studio-cell-inspector");
  const visitor = async (want: number) => {
    const wrong: string[] = [];
    for (const width of WIDTHS) { const { px } = await both.measure("page", width, sizeOf, WORDS); if (px !== want) wrong.push(`the visitor's page draws ${px} px at ${width}`); }
    return wrong;
  };
  /** What the open editor's canvas draws: `want` once it has held for a second (a page that loads draws first without
   *  the funnel's scale), else what it still draws some seconds after it began. */
  async function canvas(want: number) {
    const wrong: string[] = [];
    for (const width of WIDTHS) {
      const view = both.editor.locator(`[data-canvas-viewport="${width < 1000 ? "mobile" : "desktop"}"]`).first();
      await view.evaluate((el: any) => el.getAttribute("aria-pressed") === "true" || el.click());
      let px: number | undefined, held = 0;
      // Keep the original deadlines even when GitHub extends poll timeouts. Judge the last reading below.
      let end = Date.now() + 25_000;
      await expect.poll(async () => {
        if (Date.now() >= end) return true;
        const el = await both.editor.$("#lg-studio-canvas-frame").catch(() => null), seen = await (await el?.contentFrame().catch(() => null))?.evaluate(sizeOf, WORDS).catch(() => null);
        if (seen?.wide !== width) return false;
        if (px === undefined) end = Date.now() + 6000;
        held = (px = seen.px) === want ? held || Date.now() : 0;
        return held !== 0 && Date.now() - held >= 1000;
      }, { interval: 200, timeout: 25_000 + 6000 }).toBe(true);
      if (px !== want) wrong.push(`the canvas draws ${px} px at ${width}`);
    }
    return wrong;
  }
  const stored = async () => {
    const part = (await call(both.db, "GET", "/api/admin/leadgen/sections/" + SEC.a)).json as Obj, find = (x: any): any => {
      if (typeof x === "string") { try { return x.includes(Q) && x.startsWith("{") ? find(JSON.parse(x)) : undefined; } catch { return undefined; } }
      if (!x || typeof x !== "object") return undefined;
      if (x.question_id === Q) return x;
      for (const v of Object.values(x)) { const found = find(v); if (found) return found; }
    }, own = find(part);
    expect(own, "the part in the stored screen").toBeTruthy();
    return JSON.stringify([own.props?.choice_text, own.look, own.props?.dyn]);
  };

  /** An untouched part, its Style tab open, and every fold open that speaks of a text size. */
  async function open(scale = 0.9) {
    const scaled = Math.round(15 * scale * 100) / 100, theme = await call(both.db, "PUT", `/api/admin/leadgen/funnels/${FUNNEL}/theme`, { looks: { answer_text: { "text.scale": scale } } });
    expect(theme.status, JSON.stringify(theme.json).slice(0, 300)).toBe(200);
    await both.show([text("q_t", "Words"), answers(Q, WORDS), next()]);
    expect(await visitor(scaled), `the funnel's scale of ${scale} does not reach the visitor's page`).toEqual([]);
    await both.editor.goto(EDITOR, { waitUntil: "commit" });
    await both.editor.locator("#lg-studio-canvas-frame").waitFor();
    await both.editor.locator(`[data-outline-qid="${Q}"] [data-outline-row]`).first().evaluate((el: any) => el.click());
    await panel().locator('[data-insp-tab-btn="Style"]').filter({ visible: true }).first().evaluate((el: any) => el.click());
    expect(await canvas(scaled), `the funnel's scale of ${scale} does not reach the canvas`).toEqual([]);
    const folds = panel().locator("details:not([open])").filter({ hasText: /text size/i }).locator("> summary").filter({ visible: true });
    await folds.or(box()).first().waitFor();
    for (let i = 0; i < 12 && await folds.count(); i++) await folds.first().click();
    await expect.poll(() => box().count(), { timeout: 5000, message: "no box for an exact answer text size is on show: with the row hidden no way to set the size is left" }).toBeGreaterThan(0);
  }
  const box = () => panel().locator(':is([data-insp-control$="/exact-answer-text-size"],[data-look-key="text.size"]) input[type="number"]').filter({ visible: true });
  /** The rows on show that offer Small, Medium and Large for a text size, as buttons or as a list. */
  const rows = () => {
    let found = panel().locator("[data-insp-control],[data-look-preset],[data-look-key]").filter({ visible: true, hasText: /text size/i });
    for (const [name] of CHOICES) found = found.filter({ has: both.editor.locator("button,[role=radio],label,option").filter({ hasText: new RegExp(`^\\s*${name}\\s*$`) }) });
    return found;
  };
  async function pick(row: Locator, name: Name) {
    const list = row.locator("select").filter({ visible: true });
    if (await list.count()) await list.first().selectOption({ label: name });
    else await row.locator("button,[role=radio],label").filter({ visible: true, hasText: new RegExp(`^\\s*${name}\\s*$`) }).first().click();
  }

  /** After a change: the canvas, Save, what is stored, the visitor's page. What is wrong, in words. */
  async function check(what: string, want: number, before: string) {
    const p = both.editor, faults = await canvas(want), save = p.locator("#lg-section-save");
    const end = Date.now() + 15 * 200;
    await expect.poll(async () => Date.now() >= end || !(await save.isDisabled()), { interval: 200, timeout: 3000 + 2000 }).toBe(true);
    if (await save.isDisabled()) faults.push("Save stays off, nothing is stored");
    else {
      // The editor loads itself again after a save; the next case must not open it in the middle of that.
      const again = p.waitForEvent("domcontentloaded", { timeout: 15_000 }).catch(() => null);
      const sent = p.waitForResponse(r => r.request().method() === "PATCH" && r.url().includes("/sections/" + SEC.a), { timeout: 15_000 });
      await save.click();
      const all = p.locator("[data-insp-save-all]");
      await Promise.race([sent, all.waitFor().then(() => all.click())]);
      expect((await sent).status(), `${what}: the save`).toBe(200);
      if (await stored() === before) faults.push("nothing of it is stored");
      await again;
    }
    faults.push(...await visitor(want));
    expect(faults, `${what} should give ${want} px, but ${faults.join("; ")}`).toEqual([]);
  }

  // Opening the editor is most of the time; it has a limit of its own, so a press has all of its own.
  for (const [name, , scale, px] of CHOICES) describe(`over a scale of ${scale}`, () => {
    beforeEach(() => open(scale), TIMEOUT);
    it(`${name}, if it is on show, is stored and drawn`, async () => {
      const count = await rows().count();
      for (let i = 0; i < count; i++) {
        if (i) await open(scale);
        const before = await stored();
        await pick(rows().nth(i), name);
        await check(`"Answer text size", ${name} pressed,`, px, before);
      }
    }, TIMEOUT);
  });
  describe("over a scale of 0.9", () => {
    beforeEach(() => open(), TIMEOUT);
    it("an exact size can be typed", async () => {
      const before = await stored();
      await box().first().fill(String(TYPED));
      await both.editor.keyboard.press("Tab");
      await check(`The box for an exact answer text size, ${TYPED} typed,`, TYPED, before);
    }, TIMEOUT);
  });
});
