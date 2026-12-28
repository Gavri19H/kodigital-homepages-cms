import { it } from "vitest";
import { isDeepStrictEqual } from "node:util";
import { editor, type Page, type Frame } from "./t41-stage";
import { world, type Obj } from "./dyn-t226-page";
import { settle } from "./dyn-t247-pieces";
import { carrier, setup, type View } from "./dyn-t309-table";
import { node, say, setting } from "./dyn-t333";
import { drawn, TimedRow } from "./dyn-t336-waits";
import { chooseElement, openParents, studioControl } from "./part-style";

// Per setting: inspector slug, visible name, desktop edit, phone edit, older value, replacement.
const fields = {
  card_width: ["exact-card-width", "Exact card width", 147, 427, 117, 167],
  card_height: ["exact-card-height", "Exact card height", 137, 191, 157, 223],
  min_height: ["minimum-answer-height", "Minimum answer height", 139, 197, 163, 229],
} as const;
type Key = keyof typeof fields;
type Part = "choice" | "multi-select" | "picture-answers" | "yes-no";
const label = (part: string, key: Key) =>
  key === "card_height" && part !== "yes-no" ? "Answer height" : fields[key][1];
type Trial = "numbers" | "after1" | "after2" | "auto" | "legacy";
type Case = { ids: string[]; part: Part; key: Key; trial: Trial };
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
    for (const key of ["card_height", "min_height"] as const) {
      cases.push({ ids: ["T362.1-after2 " + part], part, key, trial: "after2" });
      cases.push({ ids: ["T362.1-auto " + part], part, key, trial: "auto" });
    }
    cases.push({ ids: ["T362.1-leave-alone " + part], part, key: "card_height", trial: "legacy" });
  }
}

const find = process.env.FIND362 === "1";
const shown = { visible: true };
const n = JSON.stringify;
const pairedWidth = 247;
const pixels = new Set(Object.values(fields).flatMap(([, , ...values]) => values.map(String))).add(String(pairedWidth));
const large = "Large";
type Value = number | typeof large | undefined;
type Card = { id: string; w: number; h: number; cap: number; visible: boolean };
const path = (key: Key) => "props.dyn.choice_look." + key;
const lookHeight = "look.answer_card.size.height";
const stepPath = (part: string) => part === "choice" ? "design_overrides.size.height" : "look.answer_card.size.min_height";
function sample({part, key, trial}: Case, body: Obj) {
  const q = node(body);
  delete q.look;
  delete q.props.dyn;
  delete q.props.yesStyle;
  delete q.props.noStyle;
  delete q.props.choice_text;
  delete q.props.selected_marker;
  q.props.label = "Which one?";
  q.design_overrides = { columns: 1 };
  if (part === "picture-answers") q.props.dyn = { answer_media: { place: "left", size: "s" } };
  // Use short labels for the 96px Large check. Let one answer wrap in the minimum-only trial.
  if (key === "min_height" && trial === "numbers") q.choices[1].label =
    "I want to compare the different choices and read the full details of every option before I decide which one works best for me and my family. ".repeat(3).trim();
  if (trial === "legacy") {
    q.design_overrides.size = { height: "large" };
    (q.props.dyn ??= {}).choice_look = { card_height: 73 };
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
  // As in T336, a modern Save must not get a chance to migrate an older document first.
  putOlder(body: Obj) {
    this.w.s.db.prepare("UPDATE leadgen_sections SET content_json=? WHERE public_id=?")
      .run(n(body.content_json), this.f.id);
  }
  override async seed(body: Obj) {
    if (this.c.trial === "legacy") this.putOlder(body);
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
  get steps() {
    return this.original("answer-height").or(this.original("more-style/height").locator(".studio-segmented"))
      .or(this.style.locator(`[data-look-preset="part-${this.part}/style/answer-height"] [data-look-control="chips"]`));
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
  async pickHeight(word: "Custom" | "Large" | "Auto") {
    const chips = this.steps.filter(shown);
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
  store(step: string, value: Value) {
    const want: Obj = { ...this.neighbours }, got: Obj = {}, content = this.content();
    const q = node({ content_json: content });
    if (this.width) want[path("card_width")] = this.width;
    if (value === large) want[stepPath(this.part)] = this.part === "choice" ? "large" : 96;
    else if (value !== undefined) {
      if (this.key === "card_height" && (this.yes || this.lookPixels)) want[lookHeight] = value + "px";
      else want[path(this.key)] = value;
    }
    function walk(group: Obj, prefix = "") {
      for (const [k,v] of Object.entries(group)) {
        const at = prefix + k;
        // A paired Look preset can leave a cleared floor (save.ts, isTwoChoices).
        if (at === "look.answer_card.size.min_height" && v === 0 && Object.hasOwn(want, lookHeight)) continue;
        if (v && typeof v === "object") {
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
  async readCards(at: Page | Frame) {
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
        return { id: e.dataset.lgChoice as string, w: rect.width as number, h: rect.height as number, cap,
          visible: !!(rect.width && rect.height && e.checkVisibility({ checkVisibilityCSS: true, checkOpacity: true })) };
      });
      return { cards, viewport: w.innerWidth as number };
    }, this.f.q);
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
      if (w !== undefined && !(Math.abs(card.w - w) <= 1)) errors.push(card.id + " width");
      if (h !== undefined && !(min ? card.h >= h - 1 : Math.abs(card.h - h) <= 1)) errors.push(card.id + " height");
    }
    return { wants, errors };
  }
  override async measure(at: Page | Frame, where: string): Promise<View> {
    const canvas = where.startsWith("canvas");
    if (canvas) await drawn(this.p);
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
  async persist(step: string, value: Value) {
    await this.attempt(step, "panel", async () => {
      // A stale Large selection can make a second press a no-op.
      if ((step === "Large again" || step === "Auto") && await this.saveButton.isDisabled()) {
        this.log(step, "panel", "enabled Save", "disabled", step + " made no change");
        return;
      }
      await this.save(false);
      this.log(step, "panel", "one confirmed Save", "Saved.");
    });
    this.store(step + " saved", value);
    await this.draw(step + " saved", value);
    await this.attempt(step + " reload", "panel", async () => {
      await this.reload();
      await this.panel(step + " reload", value);
      if (this.width) await this.panel(step + " reload width", this.width, "card_width");
    });
    this.store(step + " reload", value);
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
    const before = this.content(), panel = await this.heights();
    await this.change("last number before Undo", value, 390);
    await this.pressHistory("undo");
    const restored = await this.heights();
    this.log("Undo", "panel", panel, restored, isDeepStrictEqual(panel, restored) ? "" : "height controls changed");
    if (await this.saveButton.isDisabled()) {
      this.log("Undo", "panel", "enabled Save", "disabled", "could not save after Undo");
      return;
    }
    await this.save(false);
    const saved = this.content(), same = isDeepStrictEqual(before, saved);
    this.log("Undo saved", "store", same ? "unchanged section" : before, same ? "unchanged section" : saved,
      same ? "" : "Undo changed the saved section");
  }
  async reset() {
    await this.reveal(this.key);
    const own = this.field(this.key).filter(shown);
    const field = this.key === "card_height" && !this.yes && !await own.count() ? this.stepRow.filter(shown) : own;
    const reset = field.getByRole("button", { name: /^Reset\b/i })
      .or(field.locator("[data-look-reset],[data-insp-reset]")).filter(shown);
    if (!await reset.count()) {
      this.log("Reset", "panel", "if present", "no reset beside this control");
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
  async exercise() {
    await this.start(false);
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
      // Save clears history. Exercise Undo first, then repeat the edit for Save and reload.
      await this.attempt("Undo last number", "panel", () => this.undoLastNumber(second));
      await edit("last number", second, 390);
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
  const w = await world([carrier(c.part)]);
  let row: Cards | undefined;
  try {
    const config = setting({ task: c.ids[0]!, name: label(c.part, c.key), slug: fields[c.key][0], parts: [c.part],
      prepare: (_, body) => sample(c, body) });
    row = new Cards(w, c.part, config, await setup(w, c.part), await editor(w.s, 1280));
    row.c = c;
    await row.attempt("case", "panel", () => row!.exercise());
    if (!find && row.wrong.length) throw Error(row.wrong.join("\n"));
  } finally {
    for (const visitor of row?.visitors.values() ?? []) await visitor.context().close();
    await w.close();
  }
}

export function cards362() {
  const only = process.env.ONLY362?.split(",").map(x => x.trim()).filter(Boolean);
  for (const c of cases) {
    const selected = !only?.length || c.ids.some(id => only.includes(id) || only.includes(id.split(" ")[0]!));
    if (find && !only?.length && c.trial !== "numbers" && c.part !== "yes-no") continue;
    const title = c.ids.join(" ") + " " + (c.trial === "numbers" ? c.part + " " : "") + label(c.part, c.key);
    it.skipIf(!selected)(title, () => run(c), 240_000);
  }
}
