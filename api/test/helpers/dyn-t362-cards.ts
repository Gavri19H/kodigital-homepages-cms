import { it } from "vitest";
import { isDeepStrictEqual } from "node:util";
import { editor, type Page, type Frame } from "./t41-stage";
import { world, type Obj } from "./dyn-t226-page";
import { settle } from "./dyn-t247-pieces";
import { carrier, setup, type View } from "./dyn-t309-table";
import { cars, node, prepare, say, setting } from "./dyn-t333";
import { drawn, TimedRow } from "./dyn-t336-waits";
import { chooseElement, openParents, studioControl } from "./part-style";

// Per setting: inspector slug, visible name, desktop edit, phone edit, older value, replacement.
const fields = {
  card_width: ["exact-card-width", "Exact card width", 147, 427, 117, 167],
  card_height: ["exact-card-height", "Exact card height", 137, 191, 157, 223],
  min_height: ["minimum-answer-height", "Minimum answer height", 139, 197, 163, 229],
} as const;
type Key = keyof typeof fields;
// The original panel had no Reset for these settings, so the next step clears the box instead.
const optionalReset = new Set<Key>(["card_width", "min_height"]);
type Part = "choice" | "multi-select" | "picture-answers" | "yes-no";
const label = (part: string, key: Key) =>
  key === "card_height" && part !== "yes-no" ? "Answer height" : fields[key][1];
type Trial = "numbers" | "after1" | "after2" | "auto" | "legacy" | "dash" | "original" | "headline" | "together" | "untouched"
  | "alone" | "no-minimum" | "theme";
type Case = { ids: string[]; part: Part; key: Key; trial: Trial; source?: "design" | "Looks" };
const cases: Case[] = [];
for (const [part, heights, widths, minimums] of [
  ["choice", [1,2], [3,4], [5,6]],
  ["multi-select", [9], [10], [11]],
  ["picture-answers", [14], [15], [18]],
  ["yes-no", [], [21], []],
] as const) {
  for (const [key, nums] of [["card_height", heights], ["card_width", widths], ["min_height", minimums]] as const)
    if (nums.length) cases.push({ ids: nums.map(n => "T362.1-" + n), part, key, trial: "numbers" });
  cases.push({ ids: ["T362.1-after1 " + part], part, key: "card_height", trial: "after1" });
  if (part !== "yes-no") {
    if (part !== "choice") cases.push({ ids: ["T362.1-more-alone " + part], part, key: "card_height", trial: "alone" });
    for (const key of ["card_height", "min_height"] as const) {
      cases.push({ ids: ["T362.1-after2 " + part], part, key, trial: "after2" });
      cases.push({ ids: ["T362.1-auto " + part], part, key, trial: "auto" });
      cases.push({ ids: ["T362.1-more-together " + part], part, key, trial: "together" });
      if (part !== "choice") cases.push({ ids: ["T362.1-more-dash " + part], part, key, trial: "dash" });
    }
    for (const source of ["design", "Looks"] as const) {
      if (part === "choice" && source === "Looks") continue;
      for (const trial of ["original", "headline"] as const)
        cases.push({ ids: [`T362.1-more-${trial} ${part} ${source}`], part, key: "card_height", trial, source });
    }
    cases.push({ ids: ["T362.1-leave-alone " + part], part, key: "card_height", trial: "legacy" });
  }
}
cases.push({ ids: ["T362.1-more-minimum yes-no"], part: "yes-no", key: "min_height", trial: "no-minimum" });
cases.push({ ids: ["T362.1-more-untouched Car, Yes / No, Choice and Picture cards"], part: "choice", key: "card_height", trial: "untouched" });
cases.push({ ids: ["T362.1-more-theme choice Exact card height"], part: "choice", key: "card_height", trial: "theme" });

const find = process.env.FIND362 === "1";
const shown = { visible: true };
const n = JSON.stringify;
const pairedWidth = 247;
const pixels = new Set(Object.values(fields).flatMap(([, , ...values]) => values.map(String))).add(String(pairedWidth));
const large = "Large";
type Value = number | typeof large | undefined;
type Box = { w: number; h: number; visible: boolean };
type Card = Box & { id: string; cap: number; pictures: Box[]; paddingBlock: string };
const path = (key: Key) => "props.dyn.choice_look." + key;
const lookHeight = "look.answer_card.size.height";
const designStep = "design_overrides.size.height", lookStep = "look.answer_card.size.min_height";
function sample({part, key, trial, source}: Case, body: Obj) {
  const q = node(body);
  delete q.look;
  if (trial === "theme") {
    delete q.layout;
    delete q.design_overrides;
    q.props = { label: "Pick", dyn: { choice_look: { card_height: 40 } } };
    q.choices[0].label = "A";
    q.choices[1].label = "B";
    body.content_json.components = [q];
    return;
  }
  delete q.props.dyn;
  delete q.props.yesStyle;
  delete q.props.noStyle;
  delete q.props.choice_text;
  delete q.props.selected_marker;
  q.props.label = "Which one?";
  q.design_overrides = { columns: 1 };
  if (part === "picture-answers") q.props.dyn = { answer_media: { place: "left", size: "s" } };
  // Use short labels for the 96px Large check. Let one answer wrap in the minimum-only trial.
  if (part !== "yes-no" && key === "min_height" && trial === "numbers") q.choices[1].label =
    "I want to compare the different choices and read the full details of every option before I decide which one works best for me and my family. ".repeat(3).trim();
  if (trial === "dash" || source === "Looks") q.look = { answer_card: { "size.min_height": 96 } };
  if (trial === "legacy" || source === "design") q.design_overrides.size = { height: "large" };
  if (trial === "legacy" || source) {
    (q.props.dyn ??= {}).choice_look = { card_height: source === "Looks" ? 137 : 73,
      ...(trial === "headline" && { min_height: 163 }) };
  }
  if (trial === "untouched") {
    const [, , car, binary, pictures] = body.content_json.components;
    for (const part of [car, binary, pictures]) {
      delete part.look;
      part.props.dyn = {};
      part.design_overrides = { columns: 1 };
    }
    prepare("car", { content_json: { components: [null, car] } });
    car.props.dyn.choice_look = { card_width: 161, card_height: 109 };
    binary.props.dyn.choice_look = { card_width: 157, card_height: 113 };
    q.props.dyn = { choice_look: { card_width: 167, min_height: 139 } };
    q.choices[0].style = { size: { custom_px: 80 } };
    pictures.props.dyn = { choice_look: { card_width: 181, card_height: 155 },
      answer_media: { tile_width: 107, tile_height: 71 } };
  }
}

class Cards extends TimedRow {
  c!: Case;
  wrong: string[] = [];
  before = new Map<string, Card[]>();
  phase = "open";
  wanted: Value;
  lookPixels = false;
  width?: number;
  neighbours: Obj = {};
  get key() { return this.c.key; }
  get yes() { return this.part === "yes-no"; }
  get untouched() { return this.c.trial === "untouched" || this.c.trial === "theme"; }
  // As in T336, a modern Save must not get a chance to migrate an older document first.
  putOlder(body: Obj) {
    this.w.s.db.prepare("UPDATE leadgen_sections SET content_json=? WHERE public_id=?")
      .run(n(body.content_json), this.f.id);
  }
  override async seed(body: Obj) {
    if (this.c.trial === "theme") {
      await this.w.s.send("PUT", `/funnels/${this.f.funnel}/theme`, {
        theme_json: { button_defaults: { layout: "list", padding_px: 24 } },
      });
    }
    if (this.c.source || this.untouched || ["legacy", "dash"].includes(this.c.trial)) this.putOlder(body);
    else await super.seed(body);
  }
  log(step: string, where: string, want: unknown, got: unknown, why = "") {
    if (this.c.trial === "after2" || this.c.trial === "auto") step = label(this.part, this.key) + " " + step;
    const line = ["T362", this.c.ids.join(" "), step, where, n(want), n(got), why ? "WRONG: " + why : "ok"]
      .join(" | ").replace(/[\r\n]+/g, " ");
    say(line);
    if (why) this.wrong.push(line);
  }
  async attempt(step: string, where: string, fn: () => Promise<unknown>) {
    try { await fn(); }
    catch (e) { this.log(step, where, "completed", String(e).slice(0, 650), "could not complete step"); }
  }
  get style() { return this.entryBox.locator('[data-insp-tab="Style"]'); }
  original(slug: string) { return this.style.locator(`[data-insp-control="part-${this.part}/style/${slug}"]`); }
  get originalSteps() {
    return this.original("answer-height").or(this.original("more-style/height").locator(".studio-segmented"));
  }
  get steps() {
    return this.originalSteps.or(this.style.locator(`[data-look-preset="part-${this.part}/style/answer-height"] [data-look-control="chips"]`));
  }
  get stepRow() {
    return this.original("answer-height").or(this.original("more-style/height"))
      .or(this.style.locator(`[data-look-preset="part-${this.part}/style/answer-height"]`));
  }
  field(key: Key) {
    const input = this.original(fields[key][0]);
    return key === "card_height" ? input.or(this.style.locator('[data-look-editing~="size.height"]')) : input;
  }
  box(key: Key) {
    if (key !== "card_height") return this.field(key).locator("input[type=number]").filter(shown);
    // The preset row can also contain the original minimum-height shortcut.
    return this.field(key).or(this.stepRow)
      .locator('input[type=number]:not([data-insp-control$="/minimum-answer-height"] input)').filter(shown);
  }
  async pickHeight(word: "Custom" | "Large" | "Auto", controls = this.steps) {
    const chips = controls.filter(shown);
    // The responsive list mirrors these buttons. The Unit and spacing lists are independent.
    const list = chips.locator("select[data-insp-list]:visible").filter({ has: this.p.locator('option[value="Large"]') });
    if (await list.count()) await list.selectOption({ label: word });
    else await chips.getByRole("button", { name: word === "Custom" ? /^Custom\b/ : word, exact: true }).click();
    await drawn(this.p);
  }
  override async open() {
    const { p, entryBox } = this;
    await p.locator("[data-outline-current-section]").first().waitFor({ state: "attached" });
    await drawn(p);
    if (!await entryBox.isVisible()) {
      const view = p.locator(`[data-outline-view="part-${this.part}"]`).first();
      const row = p.locator(`[data-outline-qid="${this.f.q}"] [data-outline-row]`).first();
      await view.or(row).first().waitFor({ state: "attached" });
      await (await view.count() ? view : row).evaluate((e: any) => e.click());
      await entryBox.waitFor({ state: "visible" });
    }
    const tab = entryBox.locator('[data-insp-tab-btn="Style"]').first();
    if (await tab.getAttribute("aria-selected") !== "true") await tab.click();
    await drawn(p);
    await chooseElement(this.style, "answer_card");
    await drawn(p);
  }
  async reveal(key: Key) {
    if (!await this.style.isVisible() || await this.style.locator('select[data-here-role]:enabled').first()
      .evaluateAll((es: any[]) => es[0]?.value !== "answer_card")) await this.open();
    if (key !== "card_width" && !this.yes) await openParents(this.steps);
    await openParents(this.field(key));
    await settle(this.p);
    // Size contains the original Minimum answer height. The answer_card plan
    // hides empty shortcuts, so change Different here to release the original.
    if (key === "min_height" && !await this.box(key).count() &&
        await this.style.locator('select[data-here-role] option[value="answer_text"]').count()) {
      await chooseElement(this.style, "answer_text");
      await drawn(this.p);
      await openParents(this.field(key));
      await settle(this.p);
    }
  }
  async exposeHeight() {
    if (!this.yes && !await this.box("card_height").count()) await this.pickHeight("Custom");
    // Custom can just enable the drag handle. The unit switch draws the px input.
    if (!await this.box("card_height").count()) {
      const input = this.field("card_height").locator("[data-look-input]").filter(shown);
      if (await input.locator('select[aria-label="Unit"]').count()) await studioControl(input).pick("px");
      await settle(this.p);
    }
  }
  async boxValues(key: Key) {
    await this.reveal(key);
    return this.box(key).evaluateAll((es: any[]) => es.map(e => e.value as string));
  }
  async readPanel(key: Key) {
    const boxes = await this.boxValues(key);
    const hasSteps = !this.yes && key !== "card_width";
    const fieldsShown = hasSteps ? this.field(key).or(this.stepRow) : this.field(key);
    const labels = await fieldsShown.locator(".form-label,[data-part-caption]").filter(shown).allInnerTexts();
    if (key === "min_height") await this.reveal("card_height");
    const chips = this.steps.filter(shown);
    const count = hasSteps ? await chips.count() : 0;
    const choices = count === 1 ? await chips.locator(
      'button[aria-pressed=true]:visible, select[data-insp-list]:visible option:checked'
    ).evaluateAll((es: any[]) => es.map(e => String(e.textContent).trim())) : [];
    const options = find && hasSteps ? await chips.locator("button:visible,select:visible option")
      .allTextContents() : undefined;
    return { boxes, labels, hasSteps, count, choices, options };
  }
  async panel(step: string, value: Value, key = this.key) {
    const { boxes, labels, hasSteps, count, choices, options } = await this.readPanel(key);
    // Auto (the legacy widget) and Own (the responsive list) can accompany
    // a typed Look value. Neither is a named size.
    const named = choices.filter(x => ["Small","Medium","Large"].includes(x));
    const expected = typeof value === "number" ? String(value) : "";
    const errors = [];
    // Unset and preset heights need no px box. A visible stale number still fails.
    const optional = key === "card_height" && typeof value !== "number";
    if (key === "min_height" && !boxes.length) errors.push("Minimum answer height not in the panel");
    else if ((!optional || boxes.length) && (boxes.length !== 1 || boxes[0] !== expected))
      errors.push("expected one box with this value");
    if (hasSteps && (count !== 1 || (value === large ? !isDeepStrictEqual(choices, [large]) : named.length > 0)))
      errors.push("wrong Answer height selection");
    this.log(step + " " + this.size, "panel", { label: label(this.part, key), box: expected, step: value === large ? large : undefined },
      { labels, boxes, ...(hasSteps && { answerHeightRows: count, choices, options }) }, errors.join(", "));
  }
  async change(step: string, value: Value, size: number, key = this.key) {
    if (this.size !== size) {
      await this.p.setViewportSize({ width: size, height: size === 390 ? 844 : 900 });
      await settle(this.p);
    }
    await this.reveal(value === large ? "card_height" : key);
    if (value === large) await this.pickHeight(large);
    else {
      if (key === "card_height" && value !== undefined) await this.exposeHeight();
      if (key === "min_height" && !await this.box(key).count()) throw Error("Minimum answer height not in the panel");
      if (await this.box(key).count() !== 1) throw Error("cannot type into " + label(this.part, key));
      // Pin the expected path to the editor used, before reading the saved record.
      if (key === "card_height") this.lookPixels = await this.box(key).evaluate((e: any) => !!e.closest("[data-look-input]"));
      await studioControl(this.box(key)).fill(String(value ?? ""));
      await drawn(this.p);
    }
    await this.panel(step, value, key);
  }
  content(): Obj {
    const record = this.w.s.db.prepare("SELECT content_json FROM leadgen_sections WHERE public_id=?").get(this.f.id) as Obj;
    return JSON.parse(record.content_json);
  }
  stored() { return node({ content_json: this.content() }); }
  store(step: string, value: Value, expectedSection?: Obj) {
    const want: Obj = { ...this.neighbours }, got: Obj = {}, content = this.content();
    if (expectedSection) {
      const same = isDeepStrictEqual(expectedSection, content);
      this.log(step, "whole section", same ? "as expected" : expectedSection, same ? "as expected" : content,
        same ? "" : "unexpected section changes");
    }
    const q = node({ content_json: content });
    if (this.width) want[path("card_width")] = this.width;
    if (value === large) {
      // Repeating a mapped step keeps the Looks minimum (studio.ts:690-692).
      const design = this.part === "choice" || (this.c.trial === "original" && this.c.source === "design");
      want[design ? designStep : lookStep] = design ? "large" : 96;
    } else if (value !== undefined) {
      if (this.key === "card_height" && (this.yes || this.lookPixels)) want[lookHeight] = value + "px";
      else want[path(this.key)] = value;
    }
    function walk(group: Obj, prefix = "") {
      for (const [k,v] of Object.entries(group)) {
        const at = prefix + k;
        // A paired Look preset can leave a cleared floor (save.ts, isTwoChoices).
        if (at === lookStep && v === 0 && Object.hasOwn(want, lookHeight)) continue;
        // Keep the literal Looks key distinct from a nested size.min_height.
        if (at === lookStep && (group !== q.look?.answer_card || k !== "size.min_height")) {
          got["misplaced " + at] = v;
        } else if (want[lookStep] === 96 && /(^|\.)(card_height|min_height|height|size\.custom_px)(@desktop)?$/.test(at)) {
          got[at] = v; // Also catch object-valued heights, including a custom size.
        } else if (v && typeof v === "object") {
          if (!Object.keys(v).length && /^(props\.dyn|design_overrides|look)(\.|$)/.test(at)) got[at] = {};
          walk(v, at + ".");
        } else if (Object.hasOwn(want, at) || /(^|\.)(card_height|card_width|min_height|size\.height)(@desktop)?$/.test(at)
          || pixels.has(String(v).replace(/px$/, "")) || v === "large" || v === 96) got[at] = v;
      }
    }
    walk(q);
    // Also catch a second copy outside the edited question.
    delete content.components[1];
    walk(content, "section.");
    this.log(step, "store", want, got, isDeepStrictEqual(want, got) ? "" : "wrong paths, values, neighbours or empty groups");
  }
  async readCards(at: Page | Frame, question = this.f.q) {
    return at.evaluate(async (q: string) => {
      const w = globalThis as any, d = w.document;
      w.scrollTo(0,0);
      const selector = `:is([data-question-id="${q}"],[data-lg-dyn-id="${q}"]) button[data-lg-choice]`;
      for (let el = d.querySelector(selector); el; el = el.parentElement) el.scrollTop = 0;
      await d.fonts.ready;
      for (const a of d.getAnimations()) if (Number.isFinite(a.effect?.getComputedTiming().endTime)) a.finish();
      await new Promise(done => w.requestAnimationFrame(() => w.requestAnimationFrame(done)));
      const cards = Array.from(d.querySelectorAll(selector), (e: any): Card => {
        const rect = e.getBoundingClientRect(), grid = e.parentElement, css = w.getComputedStyle(grid);
        // The answer grid hugs its cards. Its own width would silently accept an undersized card.
        // The enclosing query container, less padding and column gaps, sets the cap.
        let row = grid.parentElement;
        while (row.parentElement && w.getComputedStyle(row).containerType === "normal") row = row.parentElement;
        const style = w.getComputedStyle(row);
        const available = row.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
        const columns = css.gridTemplateColumns.split(" ").length;
        const cap = (available - (columns - 1) * (parseFloat(css.columnGap) || 0)) / columns;
        const pictures = Array.from(e.querySelectorAll(".lg-card-img, [data-l2-media=picture] img"), (img: any): Box => {
          const box = img.getBoundingClientRect();
          return { w: box.width, h: box.height, visible: !!(box.width && box.height &&
            img.checkVisibility({ checkVisibilityCSS: true, checkOpacity: true })) };
        });
        return { id: e.dataset.lgChoice as string, w: rect.width as number, h: rect.height as number, cap, pictures,
          paddingBlock: w.getComputedStyle(e).paddingBlock,
          visible: !!(rect.width && rect.height && e.checkVisibility({ checkVisibilityCSS: true, checkOpacity: true })) };
      });
      return { cards, viewport: w.innerWidth as number };
    }, question);
  }
  checkCards(where: string, cards: Card[], viewport: number) {
    const value = this.wanted, before = this.before.get(where);
    const errors: string[] = [], wants: Obj[] = [];
    if (viewport !== Number(where.split(" ")[1])) errors.push("viewport " + viewport);
    const ids = this.yes ? ["true", "false"] : ["option_1", "option_2"];
    if (cards.length !== ids.length || ids.some(id => !cards.some(c => c.id === id))) errors.push("expected both answers");
    for (const card of cards) {
      const old = before?.find(c => c.id === card.id);
      const width = this.key === "card_width" && typeof value === "number" ? value : this.width;
      const height = this.key === "card_width" ? undefined : value === large ? 96 : value;
      // The short control answer fits below every chosen floor. Only the long answer may need more room.
      const min = this.key === "min_height" && this.c.trial === "numbers" && card.id === "option_2" && typeof value === "number";
      const w = width ? Math.min(width, card.cap) : value === undefined ? old?.w : undefined;
      const h = height ?? (value === undefined ? old?.h : undefined);
      wants.push({ id: card.id, w, h: min ? ">=" + h : h });
      if (!card.visible) errors.push(card.id + " invisible");
      if (before && !old) errors.push(card.id + " missing from baseline");
      if (this.c.trial === "headline" && this.part === "picture-answers") {
        if (card.pictures.length !== 1 || !card.pictures[0]?.visible) errors.push(card.id + " missing picture");
        if (old && !isDeepStrictEqual(old.pictures, card.pictures)) errors.push(card.id + " picture changed");
      }
      if (w !== undefined && !(Math.abs(card.w - w) <= 1)) errors.push(card.id + " width");
      if (h !== undefined && !(min ? card.h >= h - 1 : Math.abs(card.h - h) <= 1)) errors.push(card.id + " height");
    }
    return { wants, errors };
  }
  override async measure(at: Page | Frame, where: string): Promise<View> {
    const canvas = where.startsWith("canvas");
    if (canvas) await drawn(this.p);
    if (this.untouched) return this.compareSection(at, where);
    const end = Date.now() + 10_000;
    for (;;) {
      const result = await this.readCards(at).catch((err: unknown) => {
        if (!canvas || Date.now() >= end || !/execution context was destroyed|cannot find context/i.test(String(err))) throw err;
      });
      if (result) {
        const { cards, viewport } = result;
        const { wants, errors } = this.checkCards(where, cards, viewport);
        if (!canvas || !errors.length || Date.now() >= end) {
          if (this.phase === "before") this.before.set(where, cards);
          this.log(this.phase, where, this.phase === "before" ? "two cards" : wants, cards, errors.join(", "));
          return {} as View;
        }
      }
      await this.p.waitForTimeout(Math.max(1, Math.min(80, end - Date.now())));
    }
  }
  async compareSection(at: Page | Frame, where: string): Promise<View> {
    const width = Number(where.split(" ")[1]);
    const themed = this.c.trial === "theme";
    const parts = [
      ["Choice", ["option_1", "option_2"]], ["Car", ["448", "474"]],
      ["Yes / No", ["true", "false"]], ["Picture cards", ["option_1", "option_2"]],
    ] as const;
    for (const [index, [name, ids]] of (themed ? parts.slice(0, 1) : parts).entries()) {
      const q = this.body.content_json.components[themed ? 0 : index + 1];
      const { cards, viewport } = await this.readCards(at, q.question_id);
      const key = name + " " + width, errors: string[] = [];
      if (viewport !== width) errors.push("viewport " + viewport);
      const live = this.before.get(key);
      if (where.startsWith("visitor")) this.before.set(key, cards);
      else if (!live) errors.push("missing visitor measurements");
      if (cards.length !== ids.length) errors.push("wrong card count");
      for (const id of ids) {
        const card = cards.find(c => c.id === id), reference = live?.find(c => c.id === id);
        if (!card?.visible) errors.push(id + " missing or invisible");
        if (themed) {
          if (card?.h !== 40 || card.paddingBlock !== "0px") errors.push(id + " expected 40px height and 0px padding-block");
          if (live && (!reference || card?.h !== reference.h || card?.paddingBlock !== reference.paddingBlock))
            errors.push(id + " height or padding-block differs from visitor");
          continue;
        }
        if (name === "Picture cards" && (card?.pictures.length !== 1 || !card.pictures[0]?.visible))
          errors.push(id + " missing picture");
        if (live && (!reference || !card || Math.abs(card.w - reference.w) > 1 ||
            Math.abs(card.h - reference.h) > 1 || !isDeepStrictEqual(card.pictures, reference.pictures)))
          errors.push(id + " differs from visitor");
      }
      this.log("untouched " + name, where, live ?? ids, cards, errors.join(", "));
    }
    return {} as View;
  }
  async draw(step: string, value: Value, live = true) {
    this.phase = step;
    this.wanted = value;
    const widths = step === "undo" || step === "redo" ? [this.size] : this.size === 390 ? [1280,390] : [390,1280];
    await Promise.all([
      ...(live ? widths.map(w => this.attempt(step, "visitor " + w, () => this.visit(w))) : []),
      (async () => {
        await drawn(this.p);
        for (const w of widths) await this.attempt(step, "canvas " + w, () => this.canvas(w));
      })(),
    ]);
  }
  async persist(step: string, value: Value, expectedSection?: Obj) {
    await this.attempt(step, "panel", async () => {
      // A stale Large selection can make a second press a no-op.
      if ((step === "Large again" || step === "Auto") && await this.saveButton.isDisabled()) {
        this.log(step, "panel", "enabled Save", "disabled", step + " made no change");
        return;
      }
      await this.save(false);
      this.log(step, "panel", "one confirmed Save", "Saved.");
    });
    this.store(step + " saved", value, expectedSection);
    await this.draw(step + " saved", value);
    await this.attempt(step + " reload", "panel", async () => {
      await this.reload();
      await this.panel(step + " reload", value);
      if (this.width) await this.panel(step + " reload width", this.width, "card_width");
    });
    this.store(step + " reload", value, expectedSection);
    await this.draw(step + " reload", value);
  }
  async pressHistory(action: "undo" | "redo") {
    const menu = this.p.locator("[data-studio-topbar] details.builder-context");
    const toggle = menu.locator('summary[title="More actions"]');
    if (await menu.getAttribute("open") === null) await toggle.click();
    const button = menu.locator(`[data-studio-act="${action}"]`);
    try {
      await button.waitFor({ state: "visible" });
      if (await button.isDisabled()) this.log(action, "panel", "enabled", "disabled", action + " unavailable");
      else await button.click();
    } finally {
      if (await menu.getAttribute("open") !== null) await toggle.click();
    }
    await drawn(this.p);
  }
  async history(action: "undo" | "redo", value: number) {
    await this.pressHistory(action);
    await this.panel(action, value);
    await this.draw(action, value, false);
  }
  async heights() {
    const minimum = await this.boxValues("min_height");
    const { boxes, count, choices } = await this.readPanel("card_height");
    return { minimum, exact: boxes, rows: count, choices };
  }
  async undoLastNumber(value: number) {
    // Large again can leave the previous number in place. Undo must restore
    // the actual panel and saved section, even when that earlier check failed.
    const before = this.content(), panel = await this.heights(), writes = this.replies.asked.length;
    const undo = async () => {
      await this.change("last number before Undo", value, 390);
      await this.pressHistory("undo");
      const restored = await this.heights();
      this.log("Undo", "panel", panel, restored, isDeepStrictEqual(panel, restored) ? "" : "height controls changed");
      await this.checkSave("Undo", false);
    };
    await undo();
    await this.reload();
    const reloaded = await this.heights();
    this.log("Undo reload", "panel", panel, reloaded, isDeepStrictEqual(panel, reloaded) ? "" : "height controls changed");
    const saved = this.content(), same = isDeepStrictEqual(before, saved);
    this.log("Undo reload", "store", same ? "unchanged section" : before, same ? "unchanged section" : saved,
      same ? "" : "Undo changed the saved section");
    // Reload discarded the history. Recreate the unsaved edit and Undo for Redo.
    await undo();
    await this.history("redo", value);
    await this.checkSave("Redo", true);
    await this.persist("Redo", value);
    const count = this.replies.asked.length - writes;
    this.log("Undo and Redo", "store", 1, count, count === 1 ? "" : "expected just the Redo Save");
  }
  async checkSave(step: string, enabled: boolean) {
    const actual = await this.saveButton.isEnabled();
    this.log(step, "Save enabled", enabled, actual, enabled === actual ? "" : "wrong Save state");
  }
  async reset() {
    await this.reveal(this.key);
    const own = this.field(this.key).filter(shown);
    const field = this.key === "card_height" && !this.yes && !await own.count() ? this.stepRow.filter(shown) : own;
    const reset = field.getByRole("button", { name: /^Reset\b/i })
      .or(field.locator("[data-look-reset],[data-insp-reset]")).filter(shown);
    if (!await reset.count()) {
      if (optionalReset.has(this.key)) this.log("Reset", "panel", "Reset or clear", "no Reset here, emptied instead");
      else this.log("Reset", "panel", "Reset", "no reset beside this control", "missing Reset");
      return false;
    }
    const prior = this.stored();
    await reset.click();
    await drawn(this.p);
    await this.panel("Reset", undefined);
    await this.persist("Reset", undefined);
    if ((this.yes || this.lookPixels) && this.key === "card_height") {
      for (const k of ["size.height","size.min_height","size.box_sizing","box.pad.top","box.pad.bottom"])
        delete prior.look?.answer_card?.[k];
      if (!Object.keys(prior.look?.answer_card ?? {}).length) delete prior.look?.answer_card;
      if (!Object.keys(prior.look ?? {}).length) delete prior.look;
    } else {
      const dyn = prior.props?.dyn;
      delete dyn?.choice_look?.[this.key];
      if (!Object.keys(dyn?.choice_look ?? {}).length) delete dyn?.choice_look;
      if (!Object.keys(dyn ?? {}).length) delete prior.props?.dyn;
    }
    const same = isDeepStrictEqual(prior, this.stored());
    this.log("Reset neighbours", "store", "all unchanged", same, same ? "" : "other settings changed");
    return true;
  }
  async older() {
    this.lookPixels = false;
    const [, , , , old, replacement] = fields[this.key];
    const body = structuredClone(this.body), q = node(body), dyn = q.props.dyn ??= {};
    const group = dyn.choice_look = { [this.key]: old } as Obj;
    if (this.part === "choice" || this.part === "picture-answers") {
      for (const answer of q.choices) answer.subtitle = "More detail";
      group.phone_cols = 1;
      group.label = "hidden";
      if (this.part === "choice") group.subtitles = true;
      else {
        group.look = "picture_right";
        dyn.answer_style = { subtitles: false };
        this.neighbours["props.dyn.answer_style.subtitles"] = false;
      }
      for (const [k,v] of Object.entries(group)) if (k !== this.key) this.neighbours["props.dyn.choice_look." + k] = v;
    }
    if (this.yes && this.key === "card_height") {
      dyn.choice_look = { card_width: this.width };
      q.look = { answer_card: { "size.height": old + "px" } };
    }
    this.putOlder(body);
    await this.reload();
    await this.panel("older", old);
    this.store("older", old);
    await this.draw("older", old);
    await this.change("replace older", replacement, 1280);
    await this.persist("replace older", replacement);
  }
  async originalHeight() {
    await chooseElement(this.style, "answer_text");
    await drawn(this.p);
    await openParents(this.originalSteps);
    await openParents(this.original(fields[this.key][0]));
    await settle(this.p);
  }
  async originalSelection(step: string) {
    const selected = await studioControl(this.originalSteps.filter(shown)).selected();
    this.log(step, "panel", [large], selected, isDeepStrictEqual(selected, [large]) ? "" : "wrong original selection");
  }
  async alone() {
    const before = this.content();
    this.store("before", undefined);
    await this.draw("before", undefined);
    const withStep = structuredClone(before);
    const q = node({ content_json: withStep });
    q.look ??= {};
    q.look.answer_card ??= {};
    q.look.answer_card["size.min_height"] = 96;
    await this.change(large, large, 1280);
    await this.persist(large, large, withStep);
    await this.reveal("card_height");
    await this.pickHeight("Auto");
    await this.panel("Auto", undefined);
    await this.persist("Auto", undefined, before);
  }
  async noMinimum() {
    const style = this.style;
    await style.waitFor({ state: "visible" });
    const closed = style.locator('details:not([open]) > summary, button[aria-expanded=false]:is([data-insp-fold],[data-fold],[data-design=fold])')
      .filter(shown);
    for (let i = 0; await closed.count(); i++) {
      if (i >= 100) throw Error("Style folds did not stay open");
      await closed.first().click();
      await settle(this.p);
    }
    const folds = await style.locator("details[open] > summary").filter(shown).allInnerTexts();
    const name = fields.min_height[1];
    const matches = await style.getByText(name).or(style.getByLabel(name)).or(this.field("min_height")).count();
    this.log("Yes / No has no " + name, "Style", { matches: 0 }, { folds, matches },
      !folds.length ? "no open Style folds" : matches ? name + " is present" : "");
  }
  async dash() {
    await this.panel("stored Large", large);
    this.store("stored Large", large);
    await this.originalHeight();
    const box = this.original(fields[this.key][0]).locator("input[type=number]").filter(shown);
    if (await box.count() !== 1 || await box.inputValue() !== "") throw Error("expected an empty " + fields[this.key][1]);
    await box.press("-");
    const invalid = await box.evaluate((e: any) => e.validity.badInput as boolean);
    this.log("dash", "panel", true, invalid, invalid ? "" : "did not enter an incomplete number");
    await box.blur();
    await drawn(this.p);
    await this.panel("after dash", large);
    await this.draw("after dash", large, false);
    if (await this.saveButton.isEnabled()) await this.save(false);
    this.store("after dash", large);
    await this.reload();
    await this.panel("dash reload", large);
    this.store("dash reload", large);
    await this.draw("dash reload", large);
  }
  storedHeights() {
    const q = this.stored(), look = q.props.dyn?.choice_look;
    return [q.design_overrides?.size?.height, q.look?.answer_card?.["size.min_height"], look?.card_height, look?.min_height];
  }
  async headline() {
    const before = this.storedHeights();
    await this.draw("before", undefined);
    const p = this.p, title = "Changed headline";
    await p.locator('[data-outline-path="components[0]"] [data-outline-row="part"]').first().click();
    const tab = p.locator('[data-insp-entry="part-headline"]:visible [data-insp-tab-btn="Content"]').first();
    if (await tab.getAttribute("aria-selected") !== "true") await tab.click();
    const field = p.locator('[data-insp-control="part-headline/content/headline"] textarea:visible').first();
    await field.fill(title);
    await field.blur();
    await drawn(p);
    await this.save(false);
    const saved = this.w.s.db.prepare("SELECT headline_text FROM leadgen_sections WHERE public_id=?").get(this.f.id) as Obj;
    this.log("headline saved", "store", title, saved.headline_text, saved.headline_text === title ? "" : "headline unchanged");
    const after = this.storedHeights();
    this.log("headline saved", "store", before, after, isDeepStrictEqual(before, after) ? "" : "heights changed");
    await this.draw("headline saved", undefined);
    await this.reload();
    await this.draw("headline reload", undefined);
  }
  async exercise() {
    await this.start(false);
    if (this.untouched) {
      const before = this.content();
      const seeded = isDeepStrictEqual(before, JSON.parse(n(this.body.content_json)));
      this.log("untouched", "store", this.c.trial === "theme" ? "one Choice at 40px" : "four parts with stored sizes",
        seeded, seeded ? "" : "wrong starting section");
      await drawn(this.p);
      await Promise.all([390, 1280].map(w => this.visit(w)));
      await this.draw("untouched", undefined, false);
      const unchanged = isDeepStrictEqual(before, this.content());
      this.log("untouched", "store", true, unchanged, unchanged ? "" : "section changed");
      return;
    }
    if (this.c.trial === "legacy") {
      const q = this.stored();
      const got = [q.design_overrides?.size?.height, q.props.dyn?.choice_look?.card_height];
      this.log("untouched", "store", ["large",73], got, isDeepStrictEqual(got, ["large",73]) ? "" : "missing older pair");
      await this.draw("untouched", 73);
      // Multi-select and Picture cards can also have Large in the newer Looks store.
      if (this.part !== "choice") {
        const body = structuredClone(this.body), part = node(body);
        delete part.design_overrides.size;
        part.look = { answer_card: { "size.min_height": 96 } };
        part.props.dyn.choice_look.card_height = 137;
        this.putOlder(body);
        await this.p.reload({ waitUntil: "domcontentloaded" });
        const saved = this.stored();
        const pair = [saved.look?.answer_card?.["size.min_height"], saved.props.dyn?.choice_look?.card_height];
        this.log("untouched Looks", "store", [96,137], pair, isDeepStrictEqual(pair,[96,137]) ? "" : "missing Looks pair");
        await this.draw("untouched Looks", 137);
      }
      return;
    }
    await this.attempt("open", "panel", () => this.open());
    if (this.c.trial === "no-minimum") return this.noMinimum();
    if (this.c.trial === "alone") return this.alone();
    if (this.c.source) {
      const minimum = this.c.trial === "headline" ? 163 : undefined;
      const expected = this.c.source === "Looks" ? [undefined, 96, 137, minimum] : ["large", undefined, 73, minimum];
      const got = this.storedHeights();
      this.log("older record", "store", expected, got, isDeepStrictEqual(expected, got) ? "" : "wrong starting heights");
    }
    if (this.c.trial === "headline") return this.headline();
    if (this.c.trial === "dash") return this.dash();
    if (this.c.trial === "original") {
      await this.originalHeight();
      await this.pickHeight(large, this.originalSteps);
      await this.attempt("original Large", "panel", () => this.originalSelection("original Large"));
      await this.panel("Large again", large);
      await this.persist("Large again", large);
      if (this.c.source === "Looks") {
        await this.originalHeight();
        await this.originalSelection("original Large reload");
      }
      return;
    }
    if (this.c.trial === "together") {
      const value = fields[this.key][2], writes = this.replies.asked.length;
      await this.change("Large", large, 1280);
      await this.change("number", value, 1280);
      const count = this.replies.asked.length - writes;
      this.log("before Save", "writes", 0, count, count ? "saved between presses" : "");
      await this.persist("number", value);
      return;
    }
    await this.attempt("before", "panel", () => this.panel("before", undefined));
    if (!find) this.store("before", undefined);
    await this.draw("before", undefined);
    if (find) {
      await this.p.setViewportSize({width: 390, height: 844});
      await settle(this.p);
      await this.panel("before", undefined);
      return;
    }
    const [, , first, second] = fields[this.key];
    if (this.c.trial === "after2" || this.c.trial === "auto") {
      const edit = (step: string, value: Value, size: number) => this.attempt(step, "panel", async () => {
        await this.change(step, value, size);
        await this.persist(step, value);
      });
      await edit("Large", large, 1280);
      if (this.c.trial === "auto") {
        await edit("number", second, 390);
        await this.attempt("Auto", "panel", async () => {
          await this.reveal("card_height");
          await this.pickHeight("Auto");
          await this.panel("Auto", undefined);
          await this.draw("Auto", undefined, false);
          await this.persist("Auto", undefined);
        });
        return;
      }
      await edit("number", first, 1280);
      await edit("Large again", large, 390);
      await this.attempt("Undo last number", "panel", () => this.undoLastNumber(second));
      return;
    }
    if (this.c.trial === "after1") {
      // Both settings must survive one collection of the draft.
      this.width = pairedWidth;
      await this.change("width first", this.width, 1280, "card_width");
    }
    await this.attempt("first", "panel", async () => {
      await this.change("first", first, 1280);
      if (this.width) await this.panel("both typed", this.width, "card_width");
      await this.draw("first typed", first, false);
      await this.persist("first", first);
    });
    await this.attempt("second", "panel", async () => {
      await this.change("second", second, 390);
      await this.draw("second typed", second, false);
      await this.attempt("undo", "panel", () => this.history("undo", first));
      await this.attempt("redo", "panel", () => this.history("redo", second));
      await this.persist("second", second);
    });
    let reset = false;
    await this.attempt("Reset", "panel", async () => { reset = await this.reset(); });
    await this.attempt("clear", "panel", async () => {
      if (reset) {
        await this.change("before clear", first, 1280);
        await this.persist("before clear", first);
      }
      await this.change("empty", undefined, 1280);
      await this.persist("empty", undefined);
    });
    if (this.c.trial === "numbers" || this.yes) await this.attempt("older", "panel", () => this.older());
  }
}

async function run(c: Case) {
  const more = c.trial === "untouched" ? ["car", "yes-no", "picture-answers"].map(carrier) : [];
  const w = await world([carrier(c.part)], false, more);
  let row: Cards | undefined;
  try {
    if (more.length) cars(w);
    const config = setting({ task: c.ids[0]!, name: label(c.part, c.key), slug: fields[c.key][0], parts: [c.part],
      prepare: (_, body) => sample(c, body) });
    row = new Cards(w, c.part, config, await setup(w, c.part), await editor(w.s, 1280));
    row.c = c;
    await row.attempt("case", "panel", () => row!.exercise());
    if ((!find || c.trial === "no-minimum") && row.wrong.length) throw Error(row.wrong.join("\n"));
  } finally {
    for (const visitor of row?.visitors.values() ?? []) await visitor.context().close();
    await w.close();
  }
}

export function cards362() {
  const only = process.env.ONLY362?.split(",").map(x => x.trim()).filter(Boolean);
  for (const c of cases) {
    const selected = !only?.length || c.ids.some(id => only.includes(id) || only.includes(id.split(" ")[0]!) ||
      (only.includes("T362.1-more") && id.startsWith("T362.1-more-")));
    if (find && !only?.length && c.trial !== "numbers" && c.part !== "yes-no") continue;
    const title = c.trial === "theme" ? c.ids[0]!
      : c.trial === "no-minimum" ? c.ids[0] + " has no " + fields.min_height[1]
      : c.ids.join(" ") + " " + (c.trial === "numbers" ? c.part + " " : "") + label(c.part, c.key);
    it.skipIf(!selected)(title, () => run(c), 420_000);
  }
}
