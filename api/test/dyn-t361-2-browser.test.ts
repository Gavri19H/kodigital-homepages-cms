import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { choices, control, focus, screen, stage, type Choice } from "./helpers/dyn-t361";
import { canvas, pick, stores, tab, title, visitor, type Frame, type Obj, type Stage, type Tab } from "./helpers/t41-stage";
import { frames, openEditor, quiet, reload, style, type Ed } from "./helpers/dyn-t308-page";
import { answers, line, pressAndHear } from "./helpers/dyn-t308-pieces";
import { mine } from "./helpers/dyn-t347-page";
import { ELSEWHERE, REFUSED, UNSURE } from "./helpers/dyn-t337-save";
import { saveSection, waitForSectionSaved } from "./helpers/dyn-look-section-save";
import { openParents, studioControl } from "./helpers/part-style";

type Screen = Awaited<ReturnType<typeof screen>>;
const field = (p: Ed, c: Choice) => p.locator(
  `[data-look-preset="${control(c)}"] [data-look-control="chips"],[data-insp-control="${control(c)}"]`).filter({ visible: true }).first();
const status = (p: Ed) => p.locator("[data-m01-status]:visible");
const draw = (c: Choice) => c.part === "Title" ? "h1.lg-headline" : ".lg-continue";
const has = (part: Obj, c: Choice) => c.part === "Title" ? part.look?.headline?.["text.size"] === c.px
  : part.props?.dyn?.button_look?.look === c.value;
async function drawn(page: Tab | Frame, c: Choice) {
  return page.locator(draw(c)).filter({ visible: true }).first().evaluate((e: any, title) => {
    const css = e.ownerDocument.defaultView.getComputedStyle(e);
    return title ? css.fontSize : [css.backgroundColor, css.borderTopStyle, css.borderTopWidth, css.color, css.textDecorationLine];
  }, c.part === "Title");
}
async function compare(s: Stage, p: Ed, one: Screen, c: Choice, width: number) {
  await style(p, one.q);
  // Read the displayed label. The hidden sample inside “Text link” also contains the word “link”.
  const selected = field(p, c).locator("select:visible option:checked, button[aria-pressed=true]:not([data-look-desktop]):visible");
  await expect.poll(() => selected.allInnerTexts()).toEqual([c.label]);
  const frame = await canvas(p, width, draw(c));
  await quiet(p);
  const value = await drawn(frame, c);
  if (c.part === "Title") expect(value).toBe(c.px + "px");
  const live = await visitor(s, one.slug, width);
  try { expect(await drawn(live, c)).toEqual(value); }
  finally { await live.context().close(); }
  return value;
}
async function advanced(p: Ed, one: Screen) {
  await pick(p, one.q);
  await tab(p, "Content");
  const slot = p.locator(`[data-insp-control="${one.entry}/content/advanced/saved-looks"]`);
  await openParents(slot);
  return slot;
}
async function apply(p: Ed, one: Screen, name: string) {
  const slot = await advanced(p, one), before = stores(p);
  await slot.locator("[data-m01-apply]").click();
  const menu = slot.locator("[data-m01-looks]");
  await menu.locator(`option[value="${name}"]`).waitFor({ state: "attached" });
  await menu.selectOption("");
  await quiet(p);
  expect(stores(p)).toEqual(before);
  await menu.selectOption(name);
  await expect.poll(() => status(p).innerText()).toContain("1 setting changed");
  await quiet(p);
}
async function history(p: Ed, redo = false) {
  await p.keyboard.press((process.platform === "darwin" ? "Meta+" : "Control+") + (redo ? "Shift+" : "") + "z");
  await quiet(p);
}

const faults = ["refused", "lost reply", "another window", "twice", "leave dirty", "copy and A/B"];
for (const width of [390, 1280]) describe("T361 at " + width, () => {
  let s: Stage;
  beforeAll(async () => { s = await stage(); }, 60000);
  afterAll(async () => { await s?.close(); });
  it.each(choices)("T361.1-1 and T361.1-2 $part $label to another screen", async c => {
    const slug = c.value.replace("_", "-"), name = c.label;
    const source = await screen(s, c, "from-" + slug), target = await screen(s, c, "to-" + slug);
    const a = await openEditor(s, source, width);
    let expected;
    try {
      await style(a, source.q);
      await studioControl(field(a, c)).pick(c.label);
      await quiet(a);
      const slot = await advanced(a, source);
      await slot.locator("[data-m01-save]").click();
      await slot.locator("[data-m01-name]").fill(name);
      await slot.locator("[data-m01-save-confirm]").click();
      await expect.poll(() => status(a).innerText()).toContain("(1 setting)");
      await saveSection(a);
      await reload(a);
      expected = await compare(s, a, source, c, width);
    } finally { await a.context().close(); }
    const p = await openEditor(s, target, width);
    try {
      const before = s.stored(target.id);
      const original = await drawn(await canvas(p, width, draw(c)), c);
      await apply(p, target, name);
      expect(await drawn(await canvas(p, width, draw(c)), c)).toEqual(expected);
      await history(p);
      expect(await drawn(await canvas(p, width, draw(c)), c)).toEqual(original);
      await history(p, true);
      expect(await drawn(await canvas(p, width, draw(c)), c)).toEqual(expected);
      await saveSection(p);
      await reload(p);
      expect(await compare(s, p, target, c, width)).toEqual(expected);
      const changed = s.stored(target.id);
      expect(changed.filter(n => has(n, c))).toHaveLength(1);
      expect(changed.map(n => n.props?.label)).toEqual(before.map(n => n.props?.label));
      expect((await s.send("GET", "/sections/" + target.id)).headline_text).toBe("Title " + target.slug);
      const reset = p.locator(`[data-look-preset="${control(c)}"],[data-insp-control="${control(c)}"]`)
        .locator("[data-look-reset]:visible").first();
      await reset.click();
      await quiet(p);
      await saveSection(p);
      await reload(p);
      expect(await drawn(await canvas(p, width, draw(c)), c)).toEqual(original);
      expect(s.stored(target.id).some(n => has(n, c))).toBe(false);
    } finally { await p.context().close(); }
  }, 120000);

  for (const c of focus) faults.forEach((fault, i) => {
    it(`T361-save-panel-${i + 1} ${c.part} ${fault}`, async () => {
      const one = await screen(s, c, "save-" + i + "-" + c.value), name = "Try " + c.label + i;
      if (i === 5 && c.part === "Title") {
        // Studio only duplicates standalone Titles. The bound section headline is unique.
        const parts = s.stored(one.id);
        parts[0] = title(one.q, "Copy this title");
        await s.send("PATCH", "/sections/" + one.id, { content_json: { components: parts } });
      }
      await s.send("POST", "/component-presets", { component_type: c.part === "Title" ? "QuestionHeadline" : "ContinueButton",
        name, look: c.part === "Title" ? { size: c.value } : { look: c.value } });
      let wire!: Awaited<ReturnType<typeof answers>>;
      const p = await openEditor(s, one, width, async page => { wire = await answers(s, page, mine(one)); });
      const save = p.locator("#lg-section-save"), count = () => s.stored(one.id).filter(n => has(n, c)).length;
      try {
        await apply(p, one, name);
        const draft = await drawn(await canvas(p, width, draw(c)), c);
        if (i < 3) {
          if (i === 2) {
            const other = await openEditor(s, one, width);
            try {
              await pick(other, "next");
              await tab(other, "Content");
              await studioControl(other.locator('[data-insp-control="part-button/content/label"] [data-insp-input]').first()).fill("Elsewhere");
              await saveSection(other);
            } finally { await other.context().close(); }
          } else wire.way = i === 0 ? "refused" : "lost";
          const note = line(p, [REFUSED, UNSURE, ELSEWHERE][i]!).first();
          expect(await pressAndHear(p, save, mine(one), note)).toBe("");
          expect(count()).toBe(i === 1 ? 1 : 0);
          expect(await drawn(await canvas(p, width, draw(c)), c)).toEqual(draft);
          if (i === 2) {
            expect(s.stored(one.id).some(n => n.props?.label === "Elsewhere")).toBe(true);
            return;
          }
          if (i === 1) {
            const saved = waitForSectionSaved(p);
            await save.click();
            const all = p.locator("[data-insp-save-all]");
            if (await Promise.race([saved.then(() => false), all.waitFor().then(() => true, () => false)])) await all.click();
            await saved;
            expect(wire.asked).toHaveLength(1);
          } else await saveSection(p);
        } else if (i === 3) {
          wire.way = "late";
          const saving = saveSection(p);
          try {
            await expect.poll(() => wire.asked.length).toBe(1);
            await save.evaluate((e: any) => e.click());
            await frames(p); // The held PATCH keeps the page busy until release.
          } finally { wire.release(); await saving; }
          await quiet(p);
          expect(wire.asked).toHaveLength(1);
        } else if (i === 4) {
          let warned = false;
          p.removeAllListeners("dialog");
          p.once("dialog", async d => { warned = d.type() === "beforeunload"; await d.dismiss(); });
          await p.goto("about:blank").catch(e => { if (!warned) throw e; });
          expect(warned).toBe(true);
          expect(count()).toBe(0);
          expect(await drawn(await canvas(p, width, draw(c)), c)).toEqual(draft);
          return;
        } else {
          const row = p.locator(`[data-outline-qid="${one.q}"]`).first();
          const menu = row.locator('summary[aria-label="Part actions"]');
          // An outside scroll closes Part actions. Finish scrolling from the phone first.
          await menu.scrollIntoViewIfNeeded();
          await frames(p);
          await menu.click();
          await row.locator('[data-outline-act="duplicate"]').click();
          await quiet(p);
          await saveSection(p);
          expect(count()).toBe(2);
          const b = await s.send("POST", "/variants/" + one.variant + "/fork", { arm: { start: true, share_bp: 5000 } });
          const sections = s.db.prepare(`SELECT s.content_json FROM leadgen_funnel_variants v
            JOIN leadgen_funnel_variant_sections vs ON vs.variant_id=v.id JOIN leadgen_sections s ON s.id=vs.section_id
            WHERE v.public_id=?`).all(b.public_id) as { content_json: string }[];
          expect(b.public_id).not.toBe(one.variant);
          expect(sections.some(x => JSON.parse(x.content_json).components.filter((n: Obj) => has(n, c)).length === 2)).toBe(true);
          return;
        }
        expect(count()).toBe(1);
        await reload(p);
        expect(await compare(s, p, one, c, width)).toEqual(draft);
      } finally { await p.context().close(); }
    }, 90000);
  });
});
