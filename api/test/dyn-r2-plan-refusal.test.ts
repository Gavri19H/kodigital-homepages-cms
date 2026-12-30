// Release 2, the find "T40.3 row 6": a refused Save settings of the Event plan says, in sight beside Save, one line for every
// wrong field. Written from the find alone, before any product code of it was read. Every case ends with a planted fault.
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { add, done, fill, plan, post, save, split, startT40, type Obj, type Page, type Quote } from "./helpers/dyn-t40-kit";
import { gone } from "./helpers/dyn-t499-pieces";
import { leave, sight, spoil, until, WIDTHS, type Box } from "./helpers/dyn-r2-sight";
import { planChoice } from "./helpers/event-plan-choice";
import { hasSqlite } from "./helpers/x06-a2-sqlite";

const T = 90_000, SAVE = "[data-l11-save]", CELL = "[data-l11-cell][open]", BESIDE = 40;
/** Names the moment, the connection, the event, the field and the prefix, in this order. */
const names = (field: string) => new RegExp(`Purchase[^]{1,8}?Blue[^]{1,12}?"purchase"[^]{1,12}?"${field.replace(".", "\\.")}"[^]{1,16}?ep\\. prefix`);
const ANY = /"ep\.\w+"[^]{1,16}?ep\. prefix/;

describe.skipIf(!hasSqlite)("release 2: a refused event plan", () => {
  let t: Awaited<ReturnType<typeof startT40>>, q: Quote, page: Page, connectors: Obj[], id: string;
  beforeAll(async () => {
    t = await startT40(); q = await t.funnel(); t.put(q, [post], []); await t.live(q); const s = await split(t, q);
    await t.send("PATCH", "/variants/" + q.variant, { auction_id: s.id }).catch(() => t.send("PUT", "/variants/" + q.variant, { auction_id: s.id }));
    page = await t.operator(); await t.connectors(page, q); await add(page, "ga4_server"); await fill(page, "name", "Blue"); await fill(page, "url", "https://post.example/g/collect"); await done(page); await save(page);
    connectors = (await t.stored(q)).connectors; id = connectors.find(c => c.name === "Blue")?.id;
    if (!id) throw new Error("SET-UP: Blue is not stored");
    await page.context().close();
  }, 120_000);
  afterAll(async () => { await t?.close(); }, 30_000);
  beforeEach(() => { t.put(q, connectors, []); });
  afterEach(async () => { await page?.context().close().catch(() => {}); });

  const boxes = () => page.locator(`${CELL} [name=field_name]`);
  const openCell = async () => { await page.locator("[data-l11-cell-key]:visible").filter({ hasText: /^\s*purchase\s*$/ }).click(); await boxes().first().waitFor(); };
  const pressSave = async () => { const b = page.locator(`${SAVE}:visible`); await expect.poll(() => b.isEnabled(), { message: "Save settings can be pressed", timeout: 5000 }).toBe(true); await b.click(); };
  const keepCell = async () => { await page.locator("[data-l11-apply-cell]:visible").click(); await expect.poll(() => page.locator(CELL).count(), { message: "Save cell closes the cell", timeout: 5000 }).toBe(0); };
  /** Blue with its usual events and the wrong fields in purchase; Save cell, Save settings. Returns what was stored before. */
  async function refused(width: number, wrong: string[]) {
    page = await t.operator(width); await page.setViewportSize({ width, height: width === 390 ? 844 : 900 }); page.setDefaultTimeout(10_000);
    const before = JSON.stringify(await t.stored(q));
    await t.connectors(page, q); await plan(page); await page.locator('summary[aria-label="Blue options"]').click();
    await page.locator('input[aria-label^="Add the usual events"]:visible, button:visible:has-text("Add the usual events")').first().click();
    await openCell();
    for (const field of wrong) {
      const had = await boxes().count(); await page.locator("[data-l11-add-field]:visible").click();
      await expect.poll(() => boxes().count(), { message: "a new field" }).toBe(had + 1);
      await boxes().last().fill(field); await planChoice(page.locator("[data-l11-cell-field]").last(), "source_kind", "Fixed value");
      await page.locator(CELL).getByLabel("Fixed value", { exact: true }).last().fill("x");
    }
    await keepCell(); await pressSave(); return before;
  }
  /** "" when exactly one line per wrong field stands in sight, all of them beside Save; nothing is scrolled for it. */
  async function lines(wrong: string[]): Promise<string> {
    const all = await sight(page, ANY, { near: SAVE }), bad: string[] = [];
    if (all.seen.length !== wrong.length) bad.push(`${all.seen.length} lines in sight, wanted ${wrong.length}`);
    const rows: Box[] = [];
    for (const field of wrong) { const own = await sight(page, names(field)); if (own.seen.length !== 1) bad.push(`${field}: ${own.seen.length} lines name Purchase, Blue, "purchase", the field and the prefix`); rows.push(...own.seen.map(x => x.box)); }
    const gap = (a: Box, b: Box) => Math.max(0, a.left - b.right, b.left - a.right, a.top - b.bottom, b.top - a.bottom);
    if (!all.near) bad.push("Save is not drawn");
    else { // line by line outward from Save
      const reached = [all.near]; let left = rows;
      for (let more = true; more;) { const now = left.filter(r => reached.some(x => gap(x, r) <= BESIDE)); more = now.length > 0; reached.push(...now); left = left.filter(r => !now.includes(r)); }
      if (left.length) bad.push(`more than ${BESIDE} px from Save: ${JSON.stringify(left)}`);
    }
    return bad.length ? JSON.stringify({ bad, all }) : "";
  }
  /** "" when exactly the wrong fields' boxes are marked: aria-invalid, and drawn otherwise than an unmarked box. */
  const marks = (wrong: string[]) => boxes().evaluateAll((es: any[], wrong) => {
    const w = globalThis as any, look = (e: any) => { const c = w.getComputedStyle(e); return [c.borderTopColor, c.borderTopWidth, c.boxShadow, c.outline, c.backgroundColor].join(" "); };
    const all = es.map(e => ({ name: e.value, marked: e.getAttribute("aria-invalid") === "true", look: look(e) })), plain = all.find(x => !x.marked);
    const right = JSON.stringify(all.filter(x => x.marked).map(x => x.name)) === JSON.stringify(wrong) && !!plain && all.every(x => !x.marked || x.look !== plain.look);
    return right ? "" : "wanted marked " + JSON.stringify(wrong) + ", saw " + JSON.stringify(all);
  }, wrong);

  describe.each(WIDTHS)("%s", (_, width) => {
    it("T40.3 row 6: two wrong fields: two lines in sight beside Save, nothing stored", async () => {
      const wrong = ["ep.one", "ep.two"], before = await refused(width, wrong), saw = await until(() => lines(wrong));
      console.log("R2 | refused at", width, JSON.stringify((await sight(page, ANY)).seen));
      expect(saw).toBe(""); expect(JSON.stringify(await t.stored(q)), "nothing stored").toBe(before);
      await spoil(page, names("ep.two"), "hidden");
      expect(await lines(wrong), "planted: the line of ep.two taken away").not.toBe("");
    }, T);

    it("T40.3 row 6: one wrong field: one line, nothing stored", async () => {
      const wrong = ["ep.one"], before = await refused(width, wrong);
      expect(await until(() => lines(wrong))).toBe(""); expect(JSON.stringify(await t.stored(q)), "nothing stored").toBe(before);
      await leave(page, 'Purchase › Blue, event "purchase", field "ep.one": Remove the ep. prefix from the field name.');
      expect(await lines(wrong), "planted: the same line a second time").not.toBe("");
    }, T);

    it("T40.3 row 6: both boxes are marked, no other", async () => {
      const wrong = ["ep.one", "ep.two"]; await refused(width, wrong);
      // The refusal has come when the cell opens again or a line names the prefix; a cell left closed is opened by hand.
      expect(await until(async () => await page.locator(CELL).count() || (await sight(page, /ep\. prefix/)).seen.length ? "" : "no answer to Save settings in sight")).toBe("");
      if (!await page.locator(CELL).count()) await openCell();
      expect(await until(() => marks(wrong))).toBe("");
      await boxes().last().evaluate((e: any) => e.removeAttribute("aria-invalid"));
      expect(await marks(wrong), "planted: the mark of ep.two taken off").not.toBe("");
    }, T);

    it("T40.3 row 6: put right, Save works and the lines go", async () => {
      const wrong = ["ep.one", "ep.two"]; await refused(width, wrong);
      expect(await until(() => lines(wrong)), "refused first").toBe("");
      if (!await page.locator(CELL).count()) await openCell();
      const had = await boxes().count(); await boxes().nth(had - 2).fill("one"); await boxes().nth(had - 1).fill("two"); await keepCell(); await pressSave();
      const kept = async () => t.cells(await t.stored(q), id).filter(c => c.event === "purchase").flatMap(c => c.fields.map((f: Obj) => f.name as string)).filter(x => /one|two/.test(x));
      await expect.poll(kept, { message: "both fields stored", timeout: 10_000 }).toEqual(["one", "two"]);
      const said = page.getByText(/ep\. prefix/).filter({ visible: true });
      expect(await gone(said, 5000)).toBe("");
      await leave(page, 'field "ep.one": Remove the ep. prefix from the field name.');
      expect(await gone(said, 200), "planted: a line left standing").not.toBe("");
    }, T);
  });
});
