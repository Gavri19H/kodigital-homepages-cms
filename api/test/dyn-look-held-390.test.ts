// The same section opened from two quotes. Only the funnel supplying its looks changes.
import { afterAll, beforeAll, expect, it } from "vitest";
import "../src/admin/router";
import { picture } from "./helpers/cms-design";
import { makePart } from "./helpers/dyn-look-check7-inputs";
import { settle } from "./helpers/dyn-t239-pieces";
import { chooseElement } from "./helpers/part-style";
import { editSection } from "./helpers/t39-stage";
import { canvas, editor, go_on, openStage, text, type Frame, type Locator, type Obj, type Page, type Stage } from "./helpers/t41-stage";
import { hasSqlite } from "./helpers/x06-a2-sqlite";

const looks = {
  answer_card: { "size.width": "119px", "size.height": "74px", "size.min_height": 61 },
  answer_text: { "text.size": 16 },
  input: { "size.height": "55px", "text.size": 16, "text.weight": 400, "box.corners.all": 5, "box.fill.colour": "#F0F4F8" },
  button: { "box.fill.colour": "#654321" },
  field_label: { "text.size": 15, "text.weight": 400 },
  big_number: { "text.size": 38 },
  // Exercise the surviving controls with looks on the list, circle and picture too.
  answer_list: { "place.gap": 8 },
  answer_tick: { "size.width": "18px" },
  picture: { "size.max_width": 238 },
};

const edits = {
  "size.width": ["107", "width", "107px"],
  "size.height": ["123", "height", "123px"],
  // Taller than the preceding exact height so the minimum must actually move the edge.
  "size.min_height": ["157", "min-height", "157px / 157px"],
  "text.size": ["23", "font-size", "23px"],
  "text.weight": ["800", "font-weight", "800"],
  "box.fill.colour": ["#A53162", "background-color", "rgb(165, 49, 98)"],
  "box.corners.all": ["17", "border-top-left-radius", "17px"],
} as const;
type Twin = readonly [keyof typeof looks, keyof typeof edits];
type Part = { name: string; rows: Record<string, Twin | null>; keep?: string[] };
const cards = {
  "exact-card-width": ["answer_card", "size.width"],
  "exact-card-height": ["answer_card", "size.height"],
  "minimum-answer-height": null,
} as const;
const parts: Part[] = [
  { name: "Choice", rows: { ...cards, "minimum-answer-height": ["answer_card", "size.min_height"],
    "answer-text-size": ["answer_text", "text.size"] }, keep: ["answers-per-row", "circle-size"] },
  { name: "Picture answers", rows: cards, keep: ["answers-per-row"] },
  { name: "Multi-select", rows: cards, keep: ["answers-per-row"] },
  { name: "Yes/No", rows: { "exact-card-width": cards["exact-card-width"] } },
  { name: "Dropdown", rows: { "box-fill": ["input", "box.fill.colour"], "box-text-size": ["input", "text.size"],
    "box-text-weight": ["input", "text.weight"], corners: ["input", "box.corners.all"] } },
  { name: "Email", rows: { "exact-box-height": ["input", "size.height"], "label-size": ["field_label", "text.size"],
    "label-weight": ["field_label", "text.weight"] } },
  { name: "Free text", rows: { "box-fill": ["input", "box.fill.colour"], "box-corner-radius": ["input", "box.corners.all"] } },
  { name: "Highlight", rows: { "exact-number-size": ["big_number", "text.size"] } },
  { name: "Picture", rows: {}, keep: ["exact-width"] },
];

const samples = parts.map((part, index) => {
  const entry = "part-" + part.name.toLowerCase().replace(/[ /]/g, "-");
  const node: Obj = makePart(entry, index + 1);
  // Empty numeric shortcuts already disappear in Studio. Store originals so the
  // no-look control is meaningful and a stale shortcut could cover the twin.
  if ("minimum-answer-height" in part.rows) {
    node.props = { dyn: { choice_look: { ...node.props?.dyn?.choice_look, card_height: 82, min_height: 67 } } };
  }
  if (entry === "part-email") node.props = { label: "Email", dyn: { field_appearance: { box_height: 60 } } };
  if (entry === "part-highlight") node.props.dyn = { highlight_style: { number_size_px: 43 } };
  if (entry === "part-picture-answers") for (const choice of node.choices) choice.imageMediaId = "hero.webp";
  if (entry === "part-picture") node.props = { source: "media", logoMediaId: "hero.webp", alt: "Landscape" };
  return { ...part, entry, node, qid: String(node.question_id) };
});
type Sample = typeof samples[number];
const roundedFreeText: Obj = makePart("part-free-text", samples.length + 1);
roundedFreeText.props = { ...roundedFreeText.props, dyn: { field_appearance: { box_radius: 8 } } };
const radiusInput = '[data-insp-control="part-free-text/style/box-corner-radius"] input[type="number"]';

let stage: Stage, section: string, plain: string, held: string;
beforeAll(async () => {
  // Serve Studio's Inter files from /lg/runtime/lgfonts/ through the public router.
  stage = await openStage({ seedOffers: false, usVisitor: true, runtimeAssets: true, ordinaryBrowser: true });
  const first = await stage.section("Welcome", [text("welcome", "Welcome"), go_on("start")]);
  const button = { ...go_on("next"), look: { button: { "box.fill.colour": "#AB12CD" } } };
  section = await stage.section("Style samples", [...samples.map(s => s.node), roundedFreeText, button]);
  plain = (await stage.funnel("Without looks", first, [section])).id;
  const withLooks = await stage.funnel("With looks", first, [section]);
  held = withLooks.id;
  await stage.send("PUT", `/funnels/${withLooks.funnel}/theme`, { theme_json: { looks } });
}, 60_000);
afterAll(async () => { await stage?.close(); });

async function unfold(style: Locator) {
  await style.locator("select[data-here-role]:enabled").waitFor({ state: "attached", timeout: 5_000 });
  await style.locator("[data-look-key]").first().waitFor({ state: "attached" });
  await style.evaluate(async (tab: any) => {
    const doc = tab.ownerDocument, win = doc.defaultView;
    await doc.fonts.ready;
    const closed = 'details:not([open]) > summary,button[aria-expanded=false]:is([data-insp-fold],[data-fold],[data-design=fold],[data-look-tab-toggle])';
    for (let pass = 0; pass < 12; pass++) {
      const folds = [...tab.querySelectorAll(closed)].filter(e => e.checkVisibility() && e.offsetHeight);
      for (const fold of folds) if (fold.matches(closed)) fold.click();
      await new Promise<void>(done => win.requestAnimationFrame(() => win.requestAnimationFrame(() => done())));
      if (![...tab.querySelectorAll(closed)].some(e => e.checkVisibility() && e.offsetHeight)) return;
    }
    throw Error("Style fold stayed closed: " + tab.querySelector(closed)?.textContent);
  });
}

async function openStyle(page: Page, quote: string, sample: Pick<Sample, "name" | "entry" | "qid">, qid = sample.qid) {
  await page.goto(editSection(section, quote), { timeout: 10_000 });
  const panel = page.locator(`.studio-cell-inspector [data-insp-entry="${sample.entry}"]:visible`);
  // Both Free text parts use the same inspector. Layers can be behind its own tab at 390.
  const layer = `[data-outline-qid="${qid}"]`;
  const selected = async () => await panel.isVisible() && await page.locator(layer + "[data-outline-selected]").count() > 0;
  await expect.poll(async () => {
    if (!await selected()) await page.locator(layer + " [data-outline-row]").first().evaluate((e: any) => e.click());
    return selected();
  }, { timeout: 5_000, message: sample.name + " inspector" }).toBe(true);
  await panel.locator('[data-insp-tab-btn="Style"]').click();
  const style = panel.locator('[data-insp-tab="Style"]');
  await style.waitFor();
  await unfold(style);
  return style;
}

// Include controls moved under look rows. A closed disclosure, a hidden
// ancestor or a transparent box is different from being below the fold.
async function original(style: Locator, entry: string, id: string, show: boolean, where: string) {
  const row = style.locator(`[data-insp-control="${entry}/style/${id}"]`);
  const visible = await row.evaluateAll((rows: any[], wantField) => rows.some(r => {
    // When shown, require an actual control. When hidden, even a leftover caption is a fault.
    const fields = [...r.querySelectorAll("input,select,button:not([data-insp-help])")];
    if (!wantField) fields.push(r, ...r.querySelectorAll(".form-label"));
    return fields.some(e => {
      const rect = e.getBoundingClientRect();
      if (!e.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }) || !rect.width || !rect.height) return false;
      for (let box = e.parentElement; box; box = box.parentElement) {
        const css = box.ownerDocument.defaultView.getComputedStyle(box);
        if (css.display !== "contents" && !box.clientHeight && /hidden|clip/.test(css.overflowY)) return false;
      }
      return true;
    });
  }), show);
  expect.soft(visible, `${id.replaceAll("-", " ")} ${where}`).toBe(show);
}

// Scroll the inspector (on the narrow layout it flows down the page).
// Check the edges as well as the click point for clipping and overlays.
async function reach(field: Locator, name: string) {
  await field.waitFor({ state: "visible" });
  const obstruction = await field.evaluate(async (el: any) => {
    const doc = el.ownerDocument, win = doc.defaultView;
    el.scrollIntoView({ block: "center", inline: "nearest", behavior: "instant" });
    await new Promise<void>(done => win.requestAnimationFrame(() => win.requestAnimationFrame(() => done())));
    const r = el.getBoundingClientRect(), panel = el.closest(".studio-cell-inspector").getBoundingClientRect();
    if (!el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }) || r.width < 4 || r.height < 4) return "invisible";
    if (r.left < panel.left || r.right > panel.right || r.top < panel.top || r.bottom > panel.bottom) return "outside the inspector";
    for (const x of [r.left + 3, r.x + r.width / 2, r.right - 3]) {
      for (const y of [r.top + 3, r.y + r.height / 2, r.bottom - 3]) {
        const hit = doc.elementFromPoint(x, y);
        if (!el.contains(hit)) return hit?.outerHTML.slice(0, 160) ?? "outside the viewport";
      }
    }
    return null;
  });
  expect.soft(obstruction, name + " can be reached without anything over it").toBeNull();
}

function drawn(frame: Frame, qid: string, [role, key]: Twin) {
  const root = `[data-question-id="${qid}"]`;
  const selector = role === "field_label" ? `.lg-field-boxed:has(${root}) > .lg-label`
    : role === "big_number" ? `[data-lg-dyn-id="${qid}"] figure.lg-dyn-highlight > strong`
    : role === "input" ? `${root}.lg-input` : `${root} > [data-lg-choice]`;
  return frame.evaluate(({ selector, property }) => {
    const win = globalThis as any, el = win.document.querySelector(selector);
    if (!el?.checkVisibility() || !el.offsetHeight || !el.offsetWidth) return null;
    const css = win.getComputedStyle(el), box = el.getBoundingClientRect();
    if (property === "width" || property === "height") return Math.round(box[property]) + "px";
    if (property === "min-height") return css.minHeight + " / " + Math.round(box.height) + "px";
    return css.getPropertyValue(property);
  }, { selector, property: edits[key][1] });
}

async function exercise(style: Locator, frame: Frame | undefined, sample: Sample, id: string, twin: Twin, name: string) {
  const [role, key] = twin, [value, , expected] = edits[key];
  await chooseElement(style, role);
  await unfold(style);
  // Switching to Answer text or Field label releases the previous role's shortcuts.
  await original(style, sample.entry, id, false, "while editing " + role);
  const row = style.locator(`[data-look-key="${key}"]`);
  const controls = row.locator("[data-look-input]");
  const read = () => frame ? drawn(frame, sample.qid, twin) : null;
  const before = await read();
  expect.soft(before, name + " has a canvas target").not.toBeNull();
  expect.soft(before, name + " must change the drawing").not.toBe(expected);
  const unit = controls.locator('select[aria-label="Unit"]');
  if (await unit.count()) {
    await reach(unit, name + " unit");
    await unit.selectOption({ label: "px" });
  }
  const field = controls.locator(key === "box.fill.colour" ? '[data-look-control="colour"] input[type="text"]' : 'input[type="number"]');
  await reach(field, name);
  await field.click();
  await field.fill(value);
  await field.blur();
  if (frame) await expect.poll(read, { timeout: 5_000, message: name + " on the canvas" }).toBe(expected);
}

// Keep going after a missing control, an intercepted click or a drawing timeout.
async function check<T>(name: string, work: () => Promise<T>): Promise<T | undefined> {
  try { return await work(); }
  catch (error) { expect.soft(error, name).toBeUndefined(); }
}

for (const width of [390, 1280]) {
  it.skipIf(!hasSqlite)(`${width}px Button fill corrects a saved code and returns to Theme`, async () => {
    const page = await editor(stage, width);
    try {
      const style = await openStyle(page, held, { name: "Button", entry: "part-button", qid: "next" });
      await chooseElement(style, "button");
      await unfold(style);
      const row = style.locator('[data-look-key="box.fill.colour"]');
      const box = row.locator('[data-look-control="colour"]');
      const code = box.locator('input[type="text"]');
      const list = box.locator("select");
      const label = () => list.locator("option:checked").textContent();
      await reach(code, "Button fill");
      expect(await code.inputValue()).toBe("#AB12CD");
      expect(await code.isEditable()).toBe(true);
      await code.fill("#31abef");
      await code.blur();
      await expect.poll(label).toBe("Off theme · #31ABEF");
      expect(await code.inputValue()).toBe("#31ABEF");
      await reach(list, "Theme colour");
      await list.selectOption({ label: "Theme" });
      await expect.poll(label).toBe("Theme");
      await reach(code, "Inherited Button fill");
      expect(await code.inputValue()).toBe("");
      expect(await code.isEditable()).toBe(false);
      expect(await box.locator('input[type="color"]').count()).toBe(0);
      expect(await row.locator("[data-here-dot], [data-look-reset]:visible").count()).toBe(0);
      expect(await box.locator("[data-look-spot]").evaluate((el: any) => el.style.backgroundColor)).toBe("rgb(101, 67, 33)");
      await list.selectOption({ label: "Accent" });
      await expect.poll(label).toBe("Accent");
      expect(await code.getAttribute("placeholder")).toBe("Accent");
      expect(await code.isEditable()).toBe(false);
    } finally { await page.context().close(); }
  }, 60_000);
}

for (const width of [390, 1280]) for (const sample of samples) {
  it.skipIf(!hasSqlite)(`${width}px ${sample.name}`, async () => {
    const page = await editor(stage, width);
    page.setDefaultTimeout(3_000);
    const ids = Object.keys(sample.rows), keep = sample.keep ?? [];
    const names = [...ids, ...keep].join(", ").replaceAll("-", " ");
    try {
      if (ids.length) await check(names + " without looks", async () => {
        const style = await openStyle(page, plain, sample);
        for (const id of ids) {
          const emptyRadius = sample.entry === "part-free-text" && id === "box-corner-radius";
          await original(style, sample.entry, id, !emptyRadius, "without funnel looks");
          if (emptyRadius) {
            // An empty shortcut gives its place to the look panel's own number field.
            expect.soft(await style.locator(radiusInput).inputValue()).toBe("");
            const corners = style.locator('[data-look-key="box.corners.all"]');
            expect.soft(await corners.locator(":scope > [data-part-caption]:visible").innerText()).toBe("All corners");
            await corners.locator(':scope > [data-look-input] input[type="number"]').waitFor({ state: "visible" });
          }
        }
      });
      if (sample.entry === "part-free-text") await check("stored box corner radius without looks", async () => {
        const style = await openStyle(page, plain, sample, roundedFreeText.question_id);
        await original(style, sample.entry, "box-corner-radius", true, "with 8 stored and without funnel looks");
        expect.soft(await style.locator(radiusInput + ":visible").inputValue()).toBe("8");
      });
      await check(names + " with looks", async () => {
        const style = await openStyle(page, held, sample);
        const frame = await check(names + " canvas", () =>
          canvas(page, width, `[data-question-id="${sample.qid}"],[data-lg-dyn-id="${sample.qid}"]`));
        for (const id of ids) await original(style, sample.entry, id, false, "with funnel looks");
        for (const id of keep) await original(style, sample.entry, id, true, "with funnel looks");
        await check(names + " Style picture", async () => {
          await style.evaluate((el: any) => el.closest("[data-insp-entry]").scrollIntoView({ block: "start" }));
          await settle(page);
          await picture(page, "held-style-" + sample.entry);
        });
        for (const [id, twin] of Object.entries(sample.rows)) {
          if (!twin) continue;
          const name = `${id.replaceAll("-", " ")} → ${twin.join(" ")}`;
          await check(name, () => exercise(style, frame, sample, id, twin, name));
        }
      });
    } finally { await page.context().close(); }
  }, 180_000); // Choice takes 44 s alone; the full test runs two files on one machine.
}

for (const width of [390, 1280]) {
  it.skipIf(!hasSqlite)(`${width}px Choice keeps one Card height while editing and clearing stored pixels`, async () => {
    const page = await editor(stage, width);
    try {
      const sample = samples.find(s => s.entry === "part-choice")!;
      const qid = partialChoice.question_id;
      const style = await openStyle(page, plain, sample, qid);
      await chooseElement(style, "answer_card");
      await unfold(style);
      const frame = await canvas(page, width, `[data-question-id="${qid}"]`);
      const height = () => drawn(frame, qid, ["answer_card", "size.height"]);
      const caption = style.getByText("Card height", { exact: true }).filter({ visible: true });
      const original = style.locator('[data-insp-control="part-choice/style/exact-card-height"] input[type="number"]');
      const replacement = style.locator('[data-look-key="size.height"] > [data-look-input]');
      const editors = original.or(replacement).filter({ visible: true });
      await expect.poll(() => caption.count()).toBe(1);
      expect(await editors.count()).toBe(1);
      await reach(original, "Card height");
      expect(await original.inputValue()).toBe("101");
      expect(await style.getByRole("spinbutton", { name: /card height/i }).count()).toBe(1);
      await expect.poll(height).toBe("101px");
      await original.fill("181");
      await original.blur();
      await expect.poll(height).toBe("181px");
      expect(await caption.count()).toBe(1);
      expect(await editors.count()).toBe(1);
      await original.fill("");
      await original.blur();
      await expect.poll(async () => (await height()) ?? "181px").not.toBe("181px");
      await chooseElement(style, "answer_text");
      await chooseElement(style, "answer_card");
      await unfold(style);
      await replacement.waitFor({ state: "visible" });
      expect(await caption.count()).toBe(1);
      expect(await editors.count()).toBe(1);
      expect(await original.inputValue()).toBe("");
    } finally { await page.context().close(); }
  }, 60_000);
}
