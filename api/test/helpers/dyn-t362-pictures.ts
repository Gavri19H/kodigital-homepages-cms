import { it } from "vitest";
import { editor, funnelRow, type Frame, type Page } from "./t41-stage";
import { world, type Obj } from "./dyn-t226-page";
import { dot, settle, toTop } from "./dyn-t247-pieces";
import { carrier, Row, setup, type View } from "./dyn-t309-table";
import { node, say, setting } from "./dyn-t333";
import { drawn, TimedRow } from "./dyn-t336-waits";
import { openParents, studioControl } from "./part-style";

type Layout = "Right" | "Left" | "Picture on the right" | "Native tile" | "Override tile";
type Axis = "width" | "height";
type Part = "choice" | "multi-select" | "picture-answers";
type Phase = "initial" | "typed" | "history" | "saved" | "reload";
const find = process.env.FIND362 === "1";
const only = process.env.ONLY362?.split(",").map(x => x.trim()).filter(Boolean);

function size(n: number, part: Part, axis: Axis, tile = false) {
  const label = (tile ? "Exact tile " : "Side picture ") + axis;
  const group = tile ? "answer_media" : "choice_look";
  const key = (tile ? "tile_" : "picture_") + axis;
  const slug = label.toLowerCase().replaceAll(" ", "-");
  return { id: "T362.1-" + n, part, axis, tile, label, group, key, slug, path: "props.dyn." + group + "." + key };
}
const table = [
  size(7, "choice", "height"), size(8, "choice", "width"),
  size(12, "multi-select", "height"), size(13, "multi-select", "width"),
  size(16, "picture-answers", "height", true), size(17, "picture-answers", "width", true),
  size(19, "picture-answers", "height"), size(20, "picture-answers", "width"),
];
type Case = typeof table[number];
const pictureRight = "Picture on the right";
const old = 83;
const tileCardWidth = 153;
const tooWide = 617;

// Each picture card keeps its own imageMediaId. An explicit answer_media item
// hides that image, so run the native path separately as well.
function sample(c: Case, layout: Layout, body: Obj, older: boolean) {
  const part = node(body), p = part.props, d: Obj = p.dyn = {};
  const pictures = c.part === "picture-answers";
  const native = pictures && (layout === "Native tile" || layout === pictureRight && !older);
  const look: Obj = {}, style: Obj = {};
  // Leave room for the picture and its label, including on the narrow row.
  part.design_overrides = { columns: 1 };
  delete p.selected_marker;
  if (pictures) p.image_fit = "contain";
  if (c.part === "choice") style.fit = "contain";
  if (layout === pictureRight) {
    // Only Choice saves this preset as an answer_card variant.
    if (c.part === "choice") {
      part.look ??= {};
      (part.look.answer_card ??= {})["place.variant"] = "picture_right";
    } else look.look = "picture_right";
  }
  if (c.tile) {
    style.look = "label_under";
    look.card_width = tileCardWidth;
  }
  if (!native) {
    // The look must work independently of Place Left/Right. A native picture
    // needs no answer_media at all. An injected one requires place and size.
    const place = c.tile || layout === pictureRight ? "top" : layout === "Left" ? "left" : "right";
    const media: Obj = d.answer_media = { place, size: "m", bleed: true };
    media.items = Object.fromEntries(part.choices.map((a: Obj) =>
      [a.value, { kind: "picture", media: "still-picture.png", alt: a.label }]));
  }
  if (older && layout === pictureRight && c.part !== "multi-select") {
    p.label = "Pick one";
    look.phone_cols = 1;
    look.label = "hidden";
    if (pictures) style.subtitles = false;
    else look.subtitles = true;
    for (const a of part.choices) a.subtitle = "More";
  }
  if (Object.keys(look).length) d.choice_look = look;
  if (Object.keys(style).length) d.answer_style = style;
  if (older) (d[c.group] ??= {})[c.key] = old;
}

const show = (x: unknown) => typeof x === "string" ? x : JSON.stringify(x);
class Report {
  wrong: string[] = [];
  constructor(readonly c: Case, readonly layout: Layout) {}
  log(step: string, where: string, want: unknown, saw: unknown, why = "") {
    const line = ["T362", this.c.id, this.layout + " " + step, where, want, saw,
      why ? "WRONG: " + why : "ok"].map(x => (show(x) ?? "undefined").replace(/[\r\n|]+/g, " ")).join(" | ");
    say(line);
    if (why) this.wrong.push(line);
  }
  async attempt(step: string, where: string, want: unknown, run: () => Promise<void>) {
    try { await run(); }
    catch (e) { this.log(step, where, want, String(e).slice(0, 600), "could not complete step"); }
  }
}

function differences(a: any, b: any, path = ""): string[] {
  if (a === b) return [];
  if (!a || !b || typeof a !== "object" || typeof b !== "object") return [path];
  return [...new Set([...Object.keys(a), ...Object.keys(b)])].flatMap(k =>
    differences(a[k], b[k], path ? path + "." + k : k));
}

async function photos(at: Page | Frame, q: string) {
  const root = at.locator(`[data-question-id="${q}"],[data-lg-dyn-id="${q}"]`);
  await toTop(root.first());
  const cards = root.locator("button[data-lg-choice]");
  await cards.evaluateAll(async (buttons: any[]) => {
    const doc = buttons[0]?.ownerDocument;
    if (!doc) return;
    await doc.fonts.ready;
    // Lazy images can be offscreen in the editor. Bound the wait and report
    // every unloaded image with its card below, even if another one loaded.
    const images = buttons.flatMap(b => Array.from(b.querySelectorAll("img")))
      .filter((img: any) => img.checkVisibility());
    const end = Date.now() + 2500;
    while (images.some((img: any) => !img.complete) && Date.now() < end)
      await new Promise(done => doc.defaultView.setTimeout(done, 40));
    for (const a of doc.getAnimations()) if (Number.isFinite(a.effect?.getComputedTiming().endTime)) a.finish();
  });
  await settle(root.page());
  return cards.evaluateAll((buttons: any[]) => buttons.map(b => {
    const win = b.ownerDocument.defaultView, rect = b.getBoundingClientRect(), css = win.getComputedStyle(b);
    const left = rect.left + parseFloat(css.borderLeftWidth), right = rect.right - parseFloat(css.borderRightWidth);
    const images = Array.from(b.querySelectorAll(":scope > img.lg-card-img,:scope > [data-l2-media=picture] > img"))
      .filter((img: any) => img.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }))
      .map((img: any) => {
        const r = img.getBoundingClientRect(), s = win.getComputedStyle(img);
        const outer = img.matches(".lg-card-img") ? img : img.parentElement;
        const box = outer.getBoundingClientRect();
        return { width: r.width as number, height: r.height as number, fit: s.objectFit as string,
          loaded: img.complete && img.naturalWidth > 0, box: { width: box.width as number, height: box.height as number },
          radius: [s.borderRadius, win.getComputedStyle(outer).borderRadius], native: outer === img,
          left: r.left - left, right: right - r.right, top: r.top - rect.top - parseFloat(css.borderTopWidth) };
      });
    return { id: b.dataset.lgChoice as string, card: rect.width as number, inside: right - left, images };
  }));
}
type Cards = Awaited<ReturnType<typeof photos>>;

class PictureRow extends TimedRow {
  report!: Report;
  get c() { return this.report.c; }
  override get controlId() { return carrier(this.part) + "/style/" + this.c.slug; }
  // IconRow substitutes a colour picker for Choice.
  override get control() { return this.entryBox.locator(`[data-insp-control="${this.controlId}"]`).filter({ visible: true }); }
  get box() { return this.control.locator('input[type="number"]').filter({ visible: true }); }
  override async open() {
    // Stop at Style so discovery can report missing fields, too.
    await Row.prototype.open.call(this);
    const fields = this.entryBox.locator(`[data-insp-control="${this.controlId}"]`);
    if (!await this.control.count() && await fields.count()) await openParents(fields.first());
    await settle(this.p);
  }
  async panel(step: string, value?: number) {
    await drawn(this.p);
    if (!await this.control.count()) await this.open();
    const labels = await this.control.locator(".form-label:visible").allInnerTexts();
    const boxes = await this.box.evaluateAll((es: any[]) => es.map(e => ({
      type: e.type, value: e.value, min: e.min, max: e.max, disabled: e.disabled,
    })));
    const count = await this.control.count();
    const why = count !== 1 || boxes.length !== 1 ? "expected one visible control and number box" :
      labels.length !== 1 || labels[0]!.trim() !== this.c.label ? "wrong visible label" :
      boxes[0]!.disabled ? "disabled" : boxes[0]!.value !== String(value ?? "") ? "wrong number" : "";
    this.report.log(step + " " + this.size, "panel", [this.c.label, value ?? ""], { count, labels, boxes }, why);
    return count === 1 && boxes.length === 1;
  }
  async width(width: number) {
    if (this.size !== width) {
      await this.p.setViewportSize({ width, height: width === 390 ? 844 : 900 });
      await settle(this.p);
    }
    if (!await this.control.count()) await this.open();
  }
  async type(step: string, width: number, value?: number) {
    await this.width(width);
    await studioControl(this.box).fill(String(value ?? ""));
    const error = await dot(this.p, true);
    this.report.log(step + " " + width, "panel", "unsaved", error || "orange dot", error);
    await this.panel(step, value);
    await this.draw(step, value, "typed");
  }
  async history(action: "undo" | "redo", value: number) {
    await this.width(1280);
    const menu = this.p.locator("[data-studio-topbar] details.builder-context");
    const toggle = menu.locator('summary[title="More actions"]');
    if (await menu.getAttribute("open") === null) await toggle.click();
    const button = menu.locator(`[data-studio-act="${action}"]`);
    await button.waitFor({ state: "visible" });
    const disabled = await button.isDisabled();
    if (!disabled) await button.click();
    if (await menu.getAttribute("open") !== null) await toggle.click();
    await settle(this.p);
    this.report.log(action, "panel", "enabled", disabled ? "disabled" : "pressed", disabled ? action + " disabled" : "");
    await this.panel(action, value);
    await this.draw(action, value, "history");
  }

  get themePath() { return "/themes/" + funnelRow(this.w.s, this.f.funnel).theme.theme_id; }
  stored(): Obj {
    const row = this.w.s.db.prepare("SELECT content_json FROM leadgen_sections WHERE public_id=?").get(this.f.id) as Obj;
    return JSON.parse(row.content_json);
  }
  initial!: Obj;
  async store(step: string, value?: number) {
    await this.report.attempt(step, "store", this.c.path, () => this.checkStore(step, value));
  }
  async checkStore(step: string, value?: number) {
    const { group, key, path } = this.c;
    const content = this.stored(), d = content.components[1].props?.dyn;
    const expected = structuredClone(this.initial);
    const dyn = expected.components[1].props.dyn;
    if (value === undefined) {
      if (dyn[group]) {
        delete dyn[group][key];
        if (!Object.keys(dyn[group]).length) delete dyn[group];
      }
    } else (dyn[group] ??= {})[key] = value;
    const changes = differences(expected, content);
    const found: Obj = {};
    function walk(o: Obj, prefix: string) {
      for (const [k, v] of Object.entries(o)) {
        const at = prefix + k;
        if (v && typeof v === "object") walk(v, at + ".");
        else if (k === key || value !== undefined && String(v) === String(value)) found[at] = v;
      }
    }
    walk(content, "");
    const problems: string[] = [];
    const seeded = node(this.body).props.dyn;
    if (this.part === "choice" && this.report.layout === pictureRight &&
      content.components[1].look?.answer_card?.["place.variant"] !== "picture_right")
      problems.push("look.answer_card.place.variant missing or changed");
    for (const name of ["choice_look", "answer_style", "answer_media"]) {
      for (const [k, v] of Object.entries(seeded[name] ?? {})) {
        if (k !== key && differences(v, d?.[name]?.[k]).length) problems.push(name + "." + k + " missing or changed");
      }
    }
    if (this.part === "picture-answers" && content.components[1].props.image_fit !== "contain")
      problems.push("Picture fit missing or changed");
    if (changes.length) problems.push("unexpected store changes");
    if (d?.[group] && !Object.keys(d[group]).length) problems.push("empty " + group);
    if (value === undefined ? Object.keys(found).length : Object.keys(found).length !== 1 || d?.[group]?.[key] !== value)
      problems.push("wrong count, path or value");
    if (this.part === "picture-answers") {
      const theme = (await this.w.s.send("GET", this.themePath)).item;
      if (theme?.dyn?.card_look?.picture !== "rounded") problems.push("Picture shape changed");
    }
    this.report.log(step, "store", { [path]: value ?? "absent" }, { found, changes }, problems.join(", "));
  }

  before = new Map<string, Cards>();
  typed = new Map<string, Cards>();
  phase: Phase = "initial";
  step = "before";
  value?: number;
  judge(cards: Cards, where: string, viewport: number) {
    const { tile, axis } = this.c, value = this.value;
    const before = this.before.get(where);
    const emptied = ["empty", "empty saved", "empty reload"].includes(this.step);
    // Undo and Redo revisit different numbers. Only a fresh edit sets a reference.
    const compare = this.phase === "history" || this.phase === "saved" || this.phase === "reload";
    const typed = compare && !emptied ? this.typed.get(value + " " + viewport) : undefined;
    const ids = this.body.content_json.components[1].choices.map((a: Obj) => String(a.value)) as string[];
    const problems: string[] = [], sizes: string[] = [];
    if (!where.endsWith(" " + viewport)) problems.push("actual viewport " + viewport);
    if (!before && this.phase !== "initial") problems.push("missing baseline");
    if (cards.length !== ids.length || !ids.length) sizes.push("wrong number of cards");
    const targets: number[] = [];
    for (const id of ids) {
      const matches = cards.filter(card => card.id === id), card = matches[0];
      if (matches.length !== 1 || !card || card.images.length !== 1) {
        sizes.push(id + " needs one card with one visible picture");
        continue;
      }
      const img = card.images[0]!, prior = before?.find(x => x.id === id)?.images[0];
      if (!img.loaded || !(img.width > 0 && img.height > 0 && card.card > 0)) problems.push(id + " not drawn");
      const media = node(this.body).props.dyn.answer_media;
      if (img.native !== !media?.items?.[id] || (prior && prior.native !== img.native))
        problems.push(id + " wrong picture source");
      if (tile && Math.abs(card.card - tileCardWidth) > 1) problems.push(id + " changed card width");
      if (tile && (img.width > card.card + 1 || img.left < -1 || img.right < -1)) problems.push(id + " outside card");
      if (value !== undefined) {
        const wanted = tile && axis === "width" ? Math.min(value, card.inside) : value;
        targets.push(wanted);
        if (Math.abs(img[axis] - wanted) > 1 || Math.abs(img.box[axis] - wanted) > 1)
          sizes.push(id + " wrong " + axis);
      } else if (prior && (Math.abs(prior.width - img.width) > 1 || Math.abs(prior.height - img.height) > 1 ||
        Math.abs(prior.box.width - img.box.width) > 1 || Math.abs(prior.box.height - img.box.height) > 1))
        sizes.push(id + " did not return to before");
      const reference = emptied ? prior : typed?.find(x => x.id === id)?.images[0];
      if (emptied && before && !prior) problems.push(id + " missing before picture");
      if (compare && value !== undefined && !reference) problems.push(id + " missing typed picture");
      if (reference) {
        const change = emptied ? " differs from before" : " changed since typing";
        if (reference.fit !== img.fit || String(reference.radius) !== String(img.radius))
          problems.push(id + " fit or shape" + change);
        const edge = tile ? "top" : this.report.layout === "Left" ? "left" : "right";
        if (Math.abs(reference[edge] - img[edge]) > 1)
          problems.push(id + " edge" + change);
      }
    }
    const want = value === undefined ? before ?? ids : { [axis]: targets, typed: value };
    return { want, ready: !sizes.length, why: [...sizes, ...problems].join(", ") };
  }
  override async measure(at: Page | Frame, where: string): Promise<View> {
    const canvas = where.startsWith("canvas");
    if (canvas) await drawn(this.p);
    const read = async () => {
      const cards = await photos(at, this.f.q);
      const viewport = await at.evaluate(() => (globalThis as any).innerWidth as number);
      return { cards, viewport, ...this.judge(cards, where, viewport) };
    };
    // The panel can already show the edit while the frame still has the previous size.
    const end = Date.now() + 10_000;
    let last: Awaited<ReturnType<typeof read>> | undefined;
    const poll = canvas && this.phase !== "initial";
    for (;;) {
      try {
        last = await read();
        if (!poll || last.ready) break;
      } catch (err) {
        if (!poll || !/execution context was destroyed|cannot find context/i.test(String(err))) throw err;
        if (!last && Date.now() >= end) throw err;
      }
      const remaining = end - Date.now();
      if (remaining > 0) await this.p.waitForTimeout(Math.min(80, remaining));
      if (Date.now() >= end && last) break;
    }
    if (this.phase === "initial") this.before.set(where, last.cards);
    if (this.phase === "typed") this.typed.set(this.value + " " + last.viewport, last.cards);
    this.report.log(this.step, where, last.want, last.cards, last.why);
    return {} as View;
  }

  async draw(step: string, value: number | undefined, phase: Phase) {
    this.phase = phase;
    this.step = step;
    this.value = value;
    await drawn(this.p);
    const widths = phase === "history" ? [this.size] : this.size === 390 ? [1280, 390] : [390, 1280];
    const read = (kind: "canvas" | "visitor", width: number) =>
      this.report.attempt(step, kind + " " + width, value ?? "before", async () => {
        if (kind === "visitor") await this.visit(width);
        else await this.canvas(width);
      });
    await Promise.all([
      ...(phase === "initial" || phase === "saved" ? [read("visitor", 390), read("visitor", 1280)] : []),
      (async () => { for (const width of widths) await read("canvas", width); })(),
    ]);
  }

  async persist(step: string, value?: number) {
    await this.report.attempt(step, "panel", "Save", async () => {
      await this.save(false);
      this.report.log(step, "panel", "one confirmed Save", "200 Saved.");
    });
    await this.draw(step + " saved", value, "saved");
    await this.reload();
    await this.panel(step + " reload", value);
    await this.store(step + " reload", value);
    await this.draw(step + " reload", value, "reload");
  }

  async reset() {
    await this.width(1280);
    const button = this.control.getByRole("button", { name: /^Reset\b/i })
      .or(this.control.locator("[data-look-reset],[data-insp-reset]")).filter({ visible: true });
    if (!await button.count()) {
      this.report.log("Reset", "panel", "if present", "none beside setting");
      return;
    }
    await button.click();
    const error = await dot(this.p, true);
    this.report.log("Reset", "panel", "unsaved", error || "orange dot", error);
    await this.panel("Reset");
    await this.persist("Reset");
  }

  async exercise(older: boolean) {
    await this.start(false);
    const step = older ? "stored before" : "before";
    this.initial = this.stored();
    await this.open();
    const present = await this.panel(step, older ? old : undefined);
    await this.draw(step, older ? old : undefined, "initial");
    if (find) {
      await this.width(390);
      await this.panel(step);
      return;
    }
    await this.store(step, older ? old : undefined);
    if (!present) return;
    const axis = this.c.axis;
    const sizes = [...this.before.values()].flatMap(cards => cards.flatMap(b => b.images.map(img => img[axis])));
    const choices = [67, 113, 49, 91, 127, 37, 101].filter(px => sizes.every(x => Math.abs(x - px) >= 8));
    const first = choices[0]!, second = choices[1]!;
    if (!first || !second) throw new Error("need two sizes distinct from " + show(sizes));
    if (older) {
      await this.type("replace", 1280, first);
      await this.persist("replace", first);
      return;
    }
    await this.type("first", 1280, first);
    await this.persist("first", first);
    await this.type("second", 390, second);
    await this.report.attempt("undo", "panel", first, () => this.history("undo", first));
    await this.report.attempt("redo", "panel", second, () => this.history("redo", second));
    await this.width(390);
    await this.persist("second", second);
    if (this.c.tile && axis === "width") {
      await this.type("too wide", 1280, tooWide);
      await this.persist("too wide", tooWide);
    }
    await this.report.attempt("Reset", "panel", "only this size removed", () => this.reset());
    // Clearing by hand must start from a persisted number even when Reset exists.
    if (this.stored().components[1].props.dyn?.[this.c.group]?.[this.c.key] === undefined) {
      await this.type("restore", 1280, first);
      await this.persist("restore", first);
    }
    await this.type("empty", 1280);
    await this.persist("empty");
  }
}

async function run(c: Case, layouts: Layout[]) {
  const reports = layouts.map(layout => new Report(c, layout));
  await reports[0]!.attempt("setup", "store", c.path, async () => {
    const w = await world([carrier(c.part)]);
    try {
      w.s.library("one");
      const f = await setup(w, c.part);
      if (c.part === "picture-answers") {
        const theme = funnelRow(w.s, f.funnel).theme.theme_id;
        await w.s.send("PATCH", "/themes/" + theme, { dyn: { card_look: { picture: "rounded" } } });
      }
      for (const report of reports) {
        const { layout } = report;
        // Old numbers alone (Left, native) and with the other writers of
        // their group (Picture on the right, Place on the override tile).
        const trials = find || layout === "Right" ? [false] : [false, true];
        for (const older of trials) {
          const config = setting({ task: c.id, slug: c.slug, parts: [c.part], keepToastPosition: true,
            prepare: (_, body) => sample(c, layout, body, older) });
          const row = new PictureRow(w, c.part, config, f, await editor(w.s, 1280));
          row.report = report;
          try {
            await report.attempt(older ? "stored before" : "exercise", "panel", c.label, () => row.exercise(older));
          } finally {
            for (const p of [row.p, ...row.visitors.values()]) await p.context().close();
          }
        }
      }
    } finally { await w.close(); }
  });
  const wrong = reports.flatMap(report => report.wrong);
  if (!find && wrong.length) throw new Error(wrong.join("\n"));
}

export function pictures362() {
  for (const c of table) {
    const groups: Layout[][] = find ? [[c.tile ? "Override tile" : "Right"]] :
      c.tile ? [["Native tile"], ["Override tile"]] : [["Right", "Left"], [pictureRight]];
    for (const layouts of groups)
      it.skipIf(!!only?.length && !only.includes(c.id))(
        [c.id, c.part, c.label, ...layouts].join(" "), () => run(c, layouts), 240_000);
  }
}
