import { chooseElement, studioControl } from "./helpers/part-style";
// T02.1, R7-193: "The editor never writes a value you did not change". Written from the batch page alone.
// Set T02_OUT to a folder to get the pictures.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Frame, Page } from "playwright";
import offers from "./fixtures/prod-config-fixture/leadgen_dyn_product_offers.json";
import { EDITOR, VISITOR, WIDTHS, openKit, type Obj } from "./helpers/t02-nothing-lost";

// The invented plans of the committed fixture; its id is read, never written here.
const OFFER = String(offers[0]!.public_id);
type Kit = Awaited<ReturnType<typeof openKit>>;
let kit: Kit;
beforeAll(async () => { kit = await openKit(); }, 60_000);
afterAll(async () => { await kit?.close(); });
const picture = async (page: Page, name: string) => { if (process.env.T02_OUT) await page.screenshot({ path: `${process.env.T02_OUT}/${name}.png` }); };

/** Every leaf that differs between two stored records, as "path: before -> after". */
function differences(a: unknown, b: unknown, path = ""): string[] {
  const obj = (v: unknown): v is Obj => v !== null && typeof v === "object";
  if (obj(a) && b === undefined) b = {};
  if (obj(b) && a === undefined) a = {};
  if (!obj(a) || !obj(b)) return JSON.stringify(a) === JSON.stringify(b) ? [] : [`${path}: ${JSON.stringify(a)} -> ${JSON.stringify(b)}`];
  return [...new Set([...Object.keys(a), ...Object.keys(b)])].flatMap(k => differences(a[k], b[k], path ? `${path}.${k}` : k));
}

// ---------------------------------------------------------------------------------------------------------- T02.1

const title = { type: "QuestionHeadline", question_id: "title", bind: "section_headline" };
const PARTS: Record<string, Obj> = {
  words: { type: "TextBlock", question_id: "words", props: { text: "Own words", dyn: { text_look: { size_px: 27, weight: "bold", line_height_pct: 150 }, spacing: { space_above_below: "xs" } } } },
  picture: { type: "ImageBlock", question_id: "picture", props: { source: "media", logoMediaId: "hero.webp", alt: "Sample", dyn: { picture: { desktop_height_px: 120 } } },
    design_overrides: { corners: "rounded", border_color: "accent" } },
  plans: { type: "Checkout", question_id: "plans", props: { mode: "buy", show: { plans: true, summary: false, payment: false, guarantee: false }, plans_look: "cards",
    source: { offer: OFFER }, most_popular: "12_week",
    plan_cards_look: { badge_look: "square_tag", badge_colour: "success", badge_text_colour: "brand_primary", size: "regular" } } },
  next: { type: "ContinueButton", question_id: "next", props: { label: "Continue", dyn: { button_look: { label_weight: 600, max_width_px: 480 }, spacing: { space_above_below: "xs" } } }, design_overrides: { corners: "pill" } },
};
const screen = () => structuredClone([title, ...Object.values(PARTS)]);
const partsOf = (section: string) => kit.stored(section).filter(p => p.question_id !== "title");

/** What the four parts look like in one document: every element's own drawing, the title left out. */
async function drawn(frame: Frame | Page): Promise<string[]> {
  await frame.locator("[data-l9-plan], [data-l9-preview], [role=radiogroup]").first().waitFor({ timeout: 8_000 }).catch(() => {});
  return frame.evaluate(() => {
    const w = globalThis as any, out: string[] = [];
    const root = w.document.querySelector("[data-lg-section]") ?? w.document.body;
    for (const el of root.querySelectorAll("*")) {
      const s = w.getComputedStyle(el), box = el.getBoundingClientRect();
      if (!box.width || !box.height || /^(SCRIPT|STYLE)$/.test(el.tagName) || /^Your plan/.test(el.textContent.trim())) continue;
      const words = el.children.length ? "" : el.textContent.trim();
      out.push([el.tagName, words, s.color, s.backgroundColor, s.borderTopWidth, s.borderTopColor, s.borderTopLeftRadius, s.fontSize, s.fontWeight, s.lineHeight,
        s.paddingTop, s.paddingLeft, s.marginTop, s.marginBottom, Math.round(box.width), Math.round(box.height)].join("|"));
    }
    return out;
  });
}
/** The same, part by part: a part is found by its own words, picture or plans. */
async function byPart(frame: Frame | Page): Promise<Record<string, string[]>> {
  const all = await drawn(frame), own: Record<string, RegExp> = { words: /\|Own words\|/, picture: /^IMG\|/, plans: /SAVE \d+%|-Week\|/, next: /\|Continue\|/ };
  return Object.fromEntries(Object.entries(own).map(([part, words]) => [part, all.filter(l => words.test(l))]));
}
async function onPage(q: Obj, width: number, name?: string) {
  kit.live(q as { id: string });
  const page = await kit.open(width);
  expect((await page.goto(VISITOR + "/lg"))?.status()).toBe(200);
  await page.locator("[data-l9-plan]").first().waitFor();
  await page.waitForTimeout(500);
  const all = await drawn(page), parts = await byPart(page);
  const badge = await page.locator("[data-l9-badge]").first().evaluate((el: any) => { const s = (globalThis as any).getComputedStyle(el); return [s.backgroundColor, s.color].join(" "); });
  if (name) await picture(page, name);
  await page.context().close();
  return { all, badge, byPart: parts };
}
async function openEditor(q: Obj, width = 1280) {
  const page = await kit.open(width);
  await page.goto(`${EDITOR}/admin/leadgen/sections/${q.sections[0]}/edit?quote_id=${q.id}`);
  await page.locator("[data-outline-path]").first().waitFor({ state: "attached" });
  await page.waitForTimeout(2_000);
  return page;
}
const canvas = (page: Page) => drawn(page.frame({ name: "lg-studio-canvas-frame" })!);
async function preview(page: Page, name?: string) {
  await page.locator("[data-preview-show]").click();
  await page.waitForTimeout(3_000);
  // P07 M2 previews live inside the overlay. The studio also draws plans outside it.
  const out: string[][] = [];
  for (const title of ["Phone page", "Desktop page"]) {
    const surface = page.locator(`[data-preview-overlay] iframe[title="${title}"]`);
    await surface.contentFrame().locator("[data-l9-plan]").first().waitFor({ state: "attached" });
    const frame = await (await surface.elementHandle())!.contentFrame();
    out.push(await drawn(frame!));
  }
  if (name) await picture(page, name);
  await page.keyboard.press("Escape");
  await page.waitForTimeout(400);
  return out;
}
/** Save as a person does: the button, and "Save for all" when the editor asks. */
async function save(page: Page) {
  await page.evaluate(() => { (globalThis as any).beforeSave = true; });
  await page.locator("#lg-section-save").click();
  const all = page.getByRole("button", { name: "Save for all", exact: true });
  await all.waitFor({ state: "visible", timeout: 2_500 }).then(() => all.click()).catch(() => {});
  // The editor loads itself again after a save: only the new page counts.
  await expect.poll(() => page.evaluate(() => !(globalThis as any).beforeSave && (globalThis as any).document.readyState === "complete").catch(() => false),
    { timeout: 15_000, message: "the editor has opened the saved section again" }).toBe(true);
  await expect.poll(() => page.locator("#lg-section-save").isDisabled(), { timeout: 10_000, message: "the editor says there is nothing left to save" }).toBe(true);
  await page.waitForTimeout(500);
}
async function panel(page: Page, layer: string, control: string) {
  await page.locator("[data-outline-row=part]", { hasText: layer }).click();
  await page.waitForTimeout(600);
  await page.locator('[data-insp-tab-btn="Style"]:visible').click();
  await page.waitForTimeout(400);
  // T115 relocates mapped controls to the selected element's Style rows.
  const style = page.locator(`[data-insp-entry="${control.split("/")[0]}"] [data-insp-tab="Style"]`);
  const [role, key] = fields[control]!;
  if (role) await chooseElement(style, role);
  const row = style.locator(`[data-look-key="${key}"]`);
  return studioControl(row).reveal();
}
const fields: Record<string, [string, string]> = {
  "part-plan-cards/style/badge-colour": ["chip", "box.fill.colour"],
  "part-button/style/label-weight": ["button_text", "text.weight"],
  "part-text/style/exact-size": ["", "text.size"], // T304 uses the Text's own kind
  "part-picture/style/corners": ["picture", "box.corners.all"],
};
type Row = ReturnType<Page["locator"]>;
const option = (name: string) => (row: Row) => studioControl(row.locator('[data-look-control="chips"]')).pick(name);
// The part, its row in the panel, what a person does there, and the stored places which belong to that one value.
const CHANGES = [
  { part: "plans", value: "badge colour", layer: "Checkout", control: "part-plan-cards/style/badge-colour", own: /^(props\.plan_cards_look\.badge_colour|look\.\w+\.box\.fill\.\w+):/,
    act: async (row: Row) => { await row.locator('[data-look-control="colour"] select:visible').selectOption("error"); } },
  { part: "next", value: "label weight", layer: "Button", control: "part-button/style/label-weight", own: /^(props\.dyn\.button_look\.label_weight|look\.\w+\.text\.weight):/, act: option("Regular") },
  { part: "words", value: "exact size", layer: "Own words", control: "part-text/style/exact-size", own: /^(props\.dyn\.text_look\.size_px|look\.\w+\.text\.size):/,
    act: async (row: Row) => { const n = row.locator('[data-look-input] input[type="number"]:visible'); await n.fill("33"); await n.press("Tab"); } },
  { part: "picture", value: "corners", layer: "Picture", control: "part-picture/style/corners", own: /^(design_overrides\.corners|look\.\w+\.box\.corners\.all):/, act: option("Round") },
];

describe("T02.1 a save without a change keeps every value", () => {
  // "request": stored through the save request; "earlier version": the row as an earlier version left it, no save in between.
  describe.each(["request", "earlier version"] as const)("stored by the %s", how => {
    async function fresh(name: string) {
      const first = how === "request" ? screen() : [structuredClone(title), { type: "ContinueButton", question_id: "next", props: { label: "Continue" } }];
      const q = await kit.quote(`T02 ${how} ${name}`, [{ headline: "Your plan", parts: first }]);
      if (how === "earlier version") kit.database.prepare("UPDATE leadgen_sections SET content_json = ? WHERE public_id = ?").run(JSON.stringify({ components: screen() }), q.sections[0]!);
      return q;
    }

    it("the same request twice: every value stored and drawn the same", async () => {
      const q = await fresh("twice"), id = q.sections[0]!;
      const before = kit.stored(id), look = await onPage(q, 390);
      if (how === "earlier version") expect(before).toEqual(screen());
      for (const time of ["first", "second"]) {
        await kit.send("PATCH", `/sections/${id}`, { content_json: { components: structuredClone(before) } });
        expect.soft(differences(before, kit.stored(id)), `${time} time, stored`).toEqual([]);
        expect.soft((await onPage(q, 390)).all, `${time} time, drawn`).toEqual(look.all);
      }
      expect.soft(look.badge, "the plan badge wears its own two colours").toBe("rgb(14, 124, 58) rgb(27, 58, 92)");
    }, 90_000);

    it("saved from the editor with the title changed, a word typed and typed back: the parts' values stored and drawn the same on page, preview and canvas", async () => {
      const q = await fresh("title"), id = q.sections[0]!;
      const before = partsOf(id), pages = [await onPage(q, 390), await onPage(q, 1280)];
      const page = await openEditor(q);
      expect(await page.locator("#lg-section-save").isDisabled(), "opened, nothing to save").toBe(true);
      const old = { canvas: await canvas(page), preview: await preview(page) };
      expect(old.preview.length, "the preview draws the phone and the computer").toBe(2);
      expect(old.canvas.length).toBeGreaterThan(5);
      await page.locator("[data-outline-row=section]").click();
      const field = page.locator("#lg-section-headline");
      await field.click(); await page.keyboard.press("End"); await page.keyboard.type("!");
      await save(page);
      expect(JSON.stringify(kit.database.prepare("SELECT headline_text h FROM leadgen_sections WHERE public_id = ?").get(id))).toContain("Your plan!");
      expect.soft(differences(before, partsOf(id)), "stored, only the title sent").toEqual([]);
      // Now the parts themselves go through the save, twice, and end as they were.
      for (const label of ["Continued", "Continue"]) {
        await page.locator("[data-outline-row=part]", { hasText: "Button" }).click();
        await page.locator('[data-insp-tab-btn="Content"]:visible').click();
        const words = page.locator('[data-insp-control="part-button/content/label"]:visible').locator("input, textarea, [contenteditable=true]").first();
        await words.fill(label); await words.press("Tab");
        await page.waitForTimeout(400);
        await save(page);
        expect.soft(partsOf(id).at(-1)!.props.label).toBe(label);
      }
      expect.soft(differences(before, partsOf(id)), "stored, the parts sent").toEqual([]);
      await page.close();
      const again = await openEditor(q);
      expect.soft(await canvas(again), "canvas").toEqual(old.canvas);
      expect.soft(await preview(again), "preview").toEqual(old.preview);
      await again.close();
      for (const [i, w] of WIDTHS.entries()) expect.soft((await onPage(q, w)).all, `page ${w}`).toEqual(pages[i]!.all);
    }, 150_000);

    async function changed(change: (typeof CHANGES)[number], width = 1280) {
      const q = await fresh(change.part), id = q.sections[0]!, before = partsOf(id);
      const badge = change.part === "plans" ? (await onPage(q, 390)).badge : "";
      const page = await openEditor(q, width);
      await change.act(await panel(page, change.layer, change.control));
      await page.waitForTimeout(600);
      await save(page);
      const at = before.findIndex(p => p.question_id === change.part);
      return { q, badge, page, id, before, at, now: partsOf(id) };
    }
    it.each(CHANGES)("$value of $part changed: only that one differs in what is stored", async change => {
      const { q, badge, page, before, at, now } = await changed(change);
      const moved = differences(before[at], now[at]);
      expect.soft(moved.length, "the change is stored").toBeGreaterThan(0);
      expect.soft(moved.filter(d => !change.own.test(d)), "other values of the part").toEqual([]);
      expect.soft(before.flatMap((p, i) => i === at ? [] : differences(p, now[i])), "values of the other parts").toEqual([]);
      if (badge) { // the badge's text colour was not touched: it is still drawn, on the new colour
        const [fill, words] = (await onPage(q, 390)).badge.split(/(?<=\)) /), [oldFill, oldWords] = badge.split(/(?<=\)) /);
        expect.soft(fill, "the badge has its new colour").not.toBe(oldFill);
        expect.soft(words, "the badge's text colour is still drawn").toBe(oldWords);
      }
      await page.context().close();
    }, 60_000);

    it.each(CHANGES)("$value of $part changed in the editor at 390, saved and reloaded: the rest is stored and drawn the same", async change => {
      const q = await fresh(change.part), id = q.sections[0]!, before = partsOf(id), at = before.findIndex(p => p.question_id === change.part);
      const look = (await onPage(q, 390)).byPart;
      const page = await openEditor(q, 390), old = await byPart(page.frame({ name: "lg-studio-canvas-frame" })!);
      await change.act(await panel(page, change.layer, change.control));
      await page.waitForTimeout(600);
      await save(page);
      await page.goto(`${EDITOR}/admin/leadgen/sections/${id}/edit?quote_id=${q.id}`); // opened again
      await page.locator("[data-outline-path]").first().waitFor({ state: "attached" });
      await page.waitForTimeout(2_000);
      const now = partsOf(id), moved = differences(before[at], now[at]);
      expect.soft(moved.length, "the change is stored").toBeGreaterThan(0);
      expect.soft(moved.filter(d => !change.own.test(d)), "other values of the part").toEqual([]);
      expect.soft(before.flatMap((p, i) => i === at ? [] : differences(p, now[i])), "values of the other parts").toEqual([]);
      const canvasNow = await byPart(page.frame({ name: "lg-studio-canvas-frame" })!), lookNow = (await onPage(q, 390)).byPart;
      expect.soft(lookNow[change.part], "the change is drawn on the page").not.toEqual(look[change.part]);
      for (const p of Object.keys(PARTS).filter(p => p !== change.part)) {
        expect.soft(look[p]!.length, `${p} is drawn at all`).toBeGreaterThan(0);
        expect.soft(lookNow[p], `page 390, ${p}`).toEqual(look[p]);
        expect.soft(canvasNow[p], `canvas, ${p}`).toEqual(old[p]);
      }
      if (change.part === "plans") { await (await panel(page, change.layer, change.control)).scrollIntoViewIfNeeded(); await picture(page, `T02.1-editor-390-${how.replace(" ", "-")}`); }
      await page.context().close();
    }, 90_000);
  });
});
