// "Answer text size" (Small, Medium, Large) of Picture answers, Multi-select and Car as buttons, over a funnel whose look
// scales the answers' text. Each press has to be stored and drawn, by the canvas and by the visitor's page, at the size
// the choice stands for: what the page draws for it without a scale, measured here. A choice whose size is drawn already
// (Small over 0.9) has nothing to change, so there a Save that stays off is right. Hiding a row that can't work is right
// too; a box for an exact size has to be there and to work either way. Ordinary answers: dyn-r10-size-under-scale.
// RED on release 10 and before it, in all three kinds: "Medium", "Large, then Medium" and "stored Large, then Medium". The
// panel takes the default Medium for "nothing stored" (inspector/binder.ts, absentOption), so the funnel's scale stays.
// On a slow machine one part per run, under 280 s: -t "multi-select one press over 0.9", "... over 1.2", "multi-select more".
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { next, startBoth, text, WIDTHS, type Both, type Obj } from "./helpers/dyn-look-editor-page";
import { FUNNEL, SEC } from "./helpers/dyn-look-s6-apply";
import { call } from "./helpers/x06-a2-sqlite";

const LIMIT = 120_000, Q = "q_size", TYPED = 21, SIZES = { Small: "s", Medium: "m", Large: "l" } as const;
type Name = keyof typeof SIZES;
const EDITOR = `https://editor.invalid/admin/leadgen/sections/${SEC.a}/edit?quote_id=lgq_${"61".padStart(26, "0")}`;
const KINDS = [["picture-answers", "Alpha one"], ["multi-select", "Alpha one"], ["car", "Make A"]] as const;
/** What is done to the part, one after the other; the last one has to stand. A size at the end: the part was saved with it. */
const CASES: [group: string, scale: number, does: (Name | "exact")[], stored?: Name][] = [
  ...[0.9, 1.2].flatMap(scale => (["Small", "Medium", "Large"] as const).map(name => ["one press", scale, [name]] as [string, number, Name[]])),
  ["more", 0.9, ["Large", "Medium"]], ["more", 1.2, ["Medium"], "Large"], ["more", 0.9, ["exact"]], ["more", 1.2, ["exact"]],
];
const screens: Obj[] = JSON.parse(readFileSync(new URL("./fixtures/dyn-look-p05-allparts.json", import.meta.url), "utf8")).screens;

/** The part without any style of its own, but for the size. */
function part(kind: string, words: string, size?: Name): Obj {
  const node: Obj = structuredClone(screens.find(s => s.entry === "part-" + kind)!.section.content_json.components[1]), car = kind === "car";
  delete node.design_overrides; delete node.layout;
  Object.assign(node, { question_id: Q, internal_field: Q + "_field" }, car && { type: "ButtonAnswerGroup", choices: [] });
  node.props = { ...(car && { choice_source: "vehicle", vehicle_asks: "make", vehicle_featured_makes: [1, 2] }), ...(size && { choice_text: { size: SIZES[size] } }) };
  if (!car) node.choices[0].label = words;
  return node;
}
/** The text size these words are drawn in, and how wide the document is; null = not drawn. */
const sizeOf = (words: string) => {
  const w = globalThis as any, walk = w.document.createTreeWalker(w.document.body, 4);
  for (let n; (n = walk.nextNode());) if (n.data.trim() === words && n.parentElement.checkVisibility() && n.parentElement.getClientRects().length)
    return { px: Math.round(parseFloat(w.getComputedStyle(n.parentElement).fontSize) * 100) / 100, wide: w.innerWidth as number };
  return null;
};
type Drawn = Record<number, number | undefined>;
const said = (canvas: Drawn, visitor: Drawn, stored: boolean) => `canvas ${WIDTHS.map(w => canvas[w])}, visitor ${WIDTHS.map(w => visitor[w])} px at ${WIDTHS}; ${stored ? "stored" : "NOT stored"}`;

describe.each(KINDS)("%s", (kind, words) => {
  let both: Both;
  const plain: Record<string, Drawn> = {};
  const screen = (size?: Name) => both.show([text("q_t", "Words"), part(kind, words, size), next()]);
  const visitor = async () => { const px: Drawn = {}; for (const w of WIDTHS) px[w] = (await both.measure("page", w, sizeOf, words)).px; return px; };

  beforeAll(async () => {
    both = await startBoth({ cars: kind === "car" });
    both.editor.setDefaultTimeout(45_000);  // on a busy machine a loading editor answers late; the case's own limit stands
    for (const size of [undefined, "Small", "Medium", "Large"] as const) { await screen(size); plain[size ?? "untouched"] = await visitor(); }
    for (const w of WIDTHS) {
      expect(plain.Small![w], `Small beside Medium at ${w}`).toBeLessThan(plain.Medium![w]!);
      expect(plain.Large![w], `Large beside Medium at ${w}`).toBeGreaterThan(plain.Medium![w]!);
    }
  }, LIMIT);
  afterAll(async () => { await both?.stop(); });

  const panel = () => both.editor.locator(".studio-cell-inspector");
  const box = () => panel().locator(':is([data-insp-control$="/exact-answer-text-size"],[data-look-key="text.size"]) input[type="number"]').filter({ visible: true });
  /** The rows on show that offer Small, Medium and Large for a text size, as buttons or as a list. */
  const rows = () => {
    let found = panel().locator("[data-insp-control],[data-look-preset],[data-look-key]").filter({ visible: true, hasText: /text size/i });
    for (const name of Object.keys(SIZES)) found = found.filter({ has: both.editor.locator("button,[role=radio],label,option").filter({ hasText: new RegExp(`^\\s*${name}\\s*$`) }) });
    return found;
  };
  /** What the open editor's canvas draws: `want` once it has held for a second (a page that loads draws first without
   *  the funnel's scale), else what it still draws some seconds after it began. */
  async function canvas(want: Drawn) {
    const drawn: Drawn = {};
    for (const width of WIDTHS) {
      await both.editor.locator(`[data-canvas-viewport="${width < 1000 ? "mobile" : "desktop"}"]`).first().evaluate((el: any) => el.getAttribute("aria-pressed") === "true" || el.click());
      let held = 0;
      for (let end = Date.now() + 25_000; Date.now() < end; await both.editor.waitForTimeout(200)) {
        const el = await both.editor.$("#lg-studio-canvas-frame").catch(() => null), seen = await (await el?.contentFrame().catch(() => null))?.evaluate(sizeOf, words).catch(() => null);
        if (seen?.wide !== width) continue;
        if (drawn[width] === undefined) end = Date.now() + 6000;
        held = (drawn[width] = seen.px) === want[width] ? held || Date.now() : 0;
        if (held && Date.now() - held >= 1000) break;
      }
    }
    return drawn;
  }
  const stored = async () => {
    const find = (x: any): any => {
      if (typeof x === "string") { try { return x.includes(Q) && x.startsWith("{") ? find(JSON.parse(x)) : undefined; } catch { return undefined; } }
      if (!x || typeof x !== "object") return undefined;
      if (x.question_id === Q) return x;
      for (const v of Object.values(x)) { const found = find(v); if (found) return found; }
    }, own = find((await call(both.db, "GET", "/api/admin/leadgen/sections/" + SEC.a)).json);
    expect(own, "the part in the stored screen").toBeTruthy();
    return JSON.stringify([own.props?.choice_text, own.look, own.props?.dyn]);
  };

  /** The part in the open editor, its Style tab, and every fold that speaks of a text size. What was drawn before. */
  async function open(scale: number, size?: Name): Promise<Drawn> {
    const theme = await call(both.db, "PUT", `/api/admin/leadgen/funnels/${FUNNEL}/theme`, { looks: { answer_text: { "text.scale": scale } } });
    expect(theme.status, JSON.stringify(theme.json).slice(0, 300)).toBe(200);
    await screen(size);
    const drawn = await visitor(), p = both.editor;
    if (!size) for (const w of WIDTHS) expect(drawn[w], `the funnel's scale of ${scale} on the visitor's page at ${w}`).toBeCloseTo(plain.untouched![w]! * scale, 1);
    await p.goto(EDITOR, { waitUntil: "commit" });
    await p.locator("#lg-studio-canvas-frame").waitFor();
    await p.locator(`[data-outline-qid="${Q}"] [data-outline-row]`).first().evaluate((el: any) => el.click());
    await panel().locator('[data-insp-tab-btn="Style"]').filter({ visible: true }).first().evaluate((el: any) => el.click());
    expect(await canvas(drawn), "the canvas, opened, beside the visitor's page").toEqual(drawn);
    await unfold();
    return drawn;
  }
  async function unfold() {
    const folds = panel().locator("details:not([open])").filter({ hasText: /text size/i }).locator("> summary").filter({ visible: true });
    await folds.or(box()).first().waitFor();
    for (let i = 0; i < 12 && await folds.count(); i++) await folds.first().click();
    await expect.poll(() => box().count(), { timeout: 5000, message: "no box for an exact answer text size is on show" }).toBeGreaterThan(0);
  }
  async function act(what: Name | "exact", row: number) {
    if (what === "exact") {
      // Answers as cards open with the card picked; the box of the answers' text stands with that element.
      const element = panel().locator("select[data-here-role],[data-here-role] select").filter({ has: both.editor.locator('option[value="answer_text"]') });
      if (await element.count() && await element.first().inputValue() !== "answer_text") {
        await element.first().selectOption("answer_text");
        await both.editor.waitForTimeout(1500);
        await unfold();
      }
      await box().first().click({ clickCount: 3 });
      await both.editor.keyboard.type(String(TYPED));
      return both.editor.keyboard.press("Tab");
    }
    const at = rows().nth(row), list = at.locator("select").filter({ visible: true });
    if (await list.count()) await list.first().selectOption({ label: what });
    else await at.locator("button,[role=radio],label").filter({ visible: true, hasText: new RegExp(`^\\s*${what}\\s*$`) }).first().click();
  }
  /** Saves, if there is something to save. */
  async function save() {
    const p = both.editor, button = p.locator("#lg-section-save");
    for (let i = 0; i < 15 && await button.isDisabled(); i++) await p.waitForTimeout(200);
    if (await button.isDisabled()) return false;
    // The editor loads itself again after a save; the next case must not open it in the middle of that.
    const again = p.waitForEvent("domcontentloaded", { timeout: 15_000 }).catch(() => null);
    const sent = p.waitForResponse(r => r.request().method() === "PATCH" && r.url().includes("/sections/" + SEC.a), { timeout: 15_000 });
    await button.click();
    const all = p.locator("[data-insp-save-all]");
    await Promise.race([sent, all.waitFor().then(() => all.click())]);
    expect((await sent).status(), "the save").toBe(200);
    await again;
    return true;
  }

  // Opening the editor is most of the time; it has a limit of its own, so a press has all of its own.
  describe.each(CASES)("%s over %s", (_group, scale, does, size) => {
    let was: Drawn;
    beforeEach(async () => { was = await open(scale, size); }, LIMIT);
    it(`${size ? `stored ${size}, then ` : ""}${does.join(", then ")}`, async () => {
      const last = does.at(-1)!, count = last === "exact" ? 1 : await rows().count();
      const want = last === "exact" ? Object.fromEntries(WIDTHS.map(w => [w, TYPED])) : plain[last]!;
      for (let row = 0; row < count; row++) {
        if (row) was = await open(scale, size);
        const before = await stored();
        for (const what of does) await act(what, row);
        const onCanvas = await canvas(want), saved = await save(), kept = await stored() !== before, seen = await visitor();
        const right = WIDTHS.every(w => was[w] === want[w]);
        expect(said(onCanvas, seen, right || saved && kept)).toBe(said(want, want, true));
      }
    }, LIMIT);
  });
});
