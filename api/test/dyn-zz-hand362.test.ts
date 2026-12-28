import "../src/admin/leadgen/inspector/binder";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { it } from "vitest";
import { editor, type Locator, type Page } from "./helpers/t41-stage";
import { phone, world, type Obj } from "./helpers/dyn-t226-page";
import { carrier, setup } from "./helpers/dyn-t309-table";
import { node, say, setting } from "./helpers/dyn-t333";
import { visitPage } from "./helpers/dyn-t336-waits";
import { SizeRow } from "./helpers/dyn-t362-save";

const parts = { height: "choice", width: "multi-select", yesno: "yes-no", tiles: "picture-answers", lost: "choice" };
type Way = keyof typeof parts;
const visible = { visible: true };
const clean = (s: unknown) => String(s).replace(/\s+/g, " ").replaceAll("|", "/").trim();
const cw = "exact-card-width", ch = "exact-card-height", min = "minimum-answer-height";
const tw = "exact-tile-width", th = "exact-tile-height", sw = "side-picture-width", sh = "side-picture-height";

function sample(way: Way, body: Obj) {
  const q = node(body), p = q.props;
  delete q.look;
  delete p.dyn;
  delete p.yesStyle;
  delete p.noStyle;
  delete p.choice_text;
  delete p.selected_marker;
  p.label = "Which one?";
  q.design_overrides = { columns: 1 };
  if (way === "tiles") {
    p.image_fit = "contain";
    p.dyn = { choice_look: { card_width: 217 }, answer_style: { look: "label_under" } };
  }
  if (way === "lost") {
    const items = Object.fromEntries(q.choices.map((a: Obj) =>
      [a.value, { kind: "picture", media: "still-picture.png", alt: a.label }]));
    p.dyn = { answer_style: { fit: "contain" }, answer_media: { place: "right", size: "m", items } };
  }
}

// Layout pixels inside the iframe, before the editor scales it to fit the desk.
async function dimensions(box: Locator) {
  const element = await box.elementHandle({ timeout: 800 });
  if (!element) return "detached";
  try {
    const pixels = await Promise.all(["offsetWidth", "offsetHeight"].map(async key => {
      const value = await element.getProperty(key);
      try { return await value.jsonValue(); } finally { await value.dispose(); }
    }));
    return pixels.join("x");
  } finally { await element.dispose(); }
}

async function measure(cards: Locator) {
  return Promise.all((await cards.all()).map(async card => {
    const images = card.locator(":scope > img.lg-card-img, :scope > [data-l2-media=picture] img");
    return { id: await card.getAttribute("data-lg-choice"), card: await dimensions(card),
      pictures: await Promise.all((await images.all()).map(dimensions)) };
  }));
}

async function walk(r: SizeRow, way: Way, folder: string, log: (action: string, seen: unknown) => void) {
  const { p, f, size } = r;
  const device = size === 390 ? "mobile" : "desktop";
  const selector = `:is([data-question-id="${f.q}"],[data-lg-dyn-id="${f.q}"]) button[data-lg-choice]`;
  const canvas = p.frameLocator(phone).locator(selector);
  const style = r.entryBox.locator('[data-insp-tab="Style"]');
  const steps = r.field("answer-height").or(r.field("more-style/height"))
    .or(style.locator(`[data-look-preset="part-${r.part}/style/answer-height"] [data-look-control=chips]`));
  const field = (slug: string) => slug !== ch ? r.field(slug) : way === "yesno"
    ? r.field(ch).or(style.locator('[data-look-editing~="size.height"]'))
    : r.field(ch).or(r.field("answer-height"));
  const input = (slug: string) => field(slug).locator("input[type=number]").filter(visible);
  const head = p.locator("[data-studio-topbar], #lg-section-error, [data-insp-save-status], [role=alert], [role=dialog], .form-success").filter(visible);
  let index = 0;

  async function panel() {
    const values: Obj = {};
    for (const slug of [cw, ch, min, tw, th, sw, sh]) {
      const boxes = await input(slug).all();
      if (boxes.length) values[slug] = await Promise.all(boxes.map(b => b.inputValue({ timeout: 500 })));
    }
    values.height = await steps.filter(visible).locator('button[aria-pressed=true]:visible, label:has(input:checked):visible, select:visible option:checked').allTextContents();
    values.place = await style.locator('label:visible:has([data-l2=media-place]:checked)').allInnerTexts();
    values.look = await r.field("look").locator('button[aria-pressed=true]:visible').allInnerTexts();
    return values;
  }

  function stored() {
    const q = r.stored().components.find((c: Obj) => c.question_id === f.q);
    const dyn = q.props.dyn;
    return { choice_look: dyn?.choice_look ?? null, size: q.design_overrides?.size ?? null,
      answer_card: q.look?.answer_card ?? null, answer_media: dyn?.answer_media ?? null, answer_style: dyn?.answer_style ?? null };
  }

  async function press(action: string, act: () => Promise<unknown>, visitor = false) {
    const file = `${way}-${size}-${String(++index).padStart(2, "0")}-${action.replace(/[^a-z0-9]+/gi, "-")}.png`;
    const seen: Obj = { file };
    async function read(key: string, fn: () => unknown) {
      try { seen[key] = await fn(); } catch (e) { seen[key] = "ERROR " + clean(e).slice(0, 550); }
    }
    let page: Page | undefined;
    await read("action", async () => {
      await act();
      if (visitor) {
        page = await visitPage(r.w.s, f.slug, size);
        page.setDefaultTimeout(2500);
        await page.locator(selector).first().waitFor({ state: "attached" });
      }
    });
    await read("paint", async () => {
      await p.waitForTimeout(280);
      await p.locator("[data-preview-open]:disabled").first().waitFor({ state: "detached", timeout: 2500 });
      await p.waitForTimeout(120);
    });
    await read("head", async () => (await head.allInnerTexts()).map(clean).filter(Boolean));
    await read("panel", panel);
    await read("device", () => p.locator(phone).getAttribute("data-canvas-frame-viewport", { timeout: 800 }));
    await read("canvas", () => measure(canvas));
    if (page) await read("visitor", () => measure(page!.locator(selector)));
    if (action.startsWith("Save") || action === "reload") {
      await read("stored", stored);
      seen.replies = r.replies.asked.map(a => [a.way, a.status]);
    }
    await read("photo", async () => {
      await (page ?? p).screenshot({ path: join(folder, file), fullPage: !!page || size === 390, timeout: 4000 });
    });
    if (page) await read("close", () => page!.context().close());
    log(action, seen);
    return !seen.action;
  }

  const click = (name: string, target: Locator) => press(name, () => target.click());
  async function attempt(name: string, work: () => Promise<void>) {
    try { await work(); }
    catch (error) { await press(name, async () => { throw error; }); }
  }
  async function reveal(target: Locator) {
    const titles = target.locator("xpath=ancestor::details[not(@open)]/summary").filter(visible);
    for (let i = 0; i < 6 && await titles.count(); i++) {
      const title = titles.first();
      if (!await click("open " + clean(await title.innerText()).slice(0, 48), title)) break;
    }
  }

  async function open() {
    await p.locator("[data-outline-current-section]").first().waitFor({ state: "attached", timeout: 8000 });
    const button = p.locator(`[data-canvas-switch="${device}"]`).first();
    if (await button.getAttribute("aria-pressed") !== "true") await click(device, button);
    if (!await r.entryBox.isVisible()) {
      const row = p.locator(`[data-outline-qid="${f.q}"] [data-outline-row="part"]`);
      const view = p.locator(`[data-outline-view="part-${r.part}"]`);
      const target = view.or(row).filter(visible).first();
      await row.or(view).first().waitFor({ state: "attached" });
      const layers = p.locator('[data-rail-tab="layers"]:visible').first();
      if ((size === 390 || !await target.isVisible()) && await layers.isVisible()) await click("Layers", layers);
      await click(r.part, target);
    }
    const tab = r.entryBox.locator('[data-insp-tab-btn="Style"]').first();
    if (await tab.getAttribute("aria-selected") !== "true") await click("Style", tab);
    const role = style.locator("select[data-here-role]:enabled").first();
    if (await role.count() && await role.inputValue() !== "answer_card") {
      const option = role.locator('option[value="answer_card"]');
      const name = clean(await option.textContent());
      const bar = role.locator("xpath=following-sibling::*[1][@data-choice-bar]");
      if (await bar.isVisible()) await click(name, bar.getByRole("button", { name, exact: true }));
      else await press(name, () => role.pressSequentially(name));
    }
  }

  async function inspect(slug: string) {
    if (!await style.isVisible()) await open();
    if (way !== "yesno" && (slug === ch || slug === min)) await reveal(steps);
    await reveal(field(slug));
    if (slug === ch && way === "yesno" && !await input(ch).count()) {
      const unit = field(ch).locator('select[aria-label="Unit"]:visible').first();
      if (await unit.count()) await press("px", () => unit.pressSequentially("px"));
    }
  }

  async function type(slug: string, number?: number) {
    await attempt("find " + slug, () => inspect(slug));
    await press(slug + " " + (number ?? "empty"), async () => {
      await input(slug).click();
      await p.keyboard.press("ControlOrMeta+a");
      if (number === undefined) await p.keyboard.press("Backspace");
      else await p.keyboard.type(String(number), { delay: 45 });
      await p.keyboard.press("Tab");
    });
  }

  async function large() {
    await attempt("find Answer height", () => inspect(ch));
    await press("Large", async () => {
      const group = steps.filter(visible);
      const select = group.locator("select:visible");
      if (await select.count()) await select.pressSequentially("Large");
      else await group.getByRole("button", { name: "Large", exact: true })
        .or(group.locator("label").filter({ hasText: /^\s*Large\s*$/ })).filter(visible).first().click();
    });
  }

  async function save(label = "Save") {
    const confirm = p.locator("[data-insp-save-all]:visible").first();
    const status = p.locator("#lg-section-error:visible, [data-insp-save-status]:visible");
    const before = (await status.allInnerTexts()).join(" ");
    async function send(target: Locator, first: boolean) {
      await target.click();
      for (const end = Date.now() + 6000; Date.now() < end;) {
        await p.waitForTimeout(90);
        if (first && await confirm.isVisible()) return;
        const now = (await status.allInnerTexts()).join(" ");
        if (now && now !== before && !/saving|checking/i.test(now)) return;
      }
    }
    await press(label, () => send(r.saveButton, true));
    if (await confirm.isVisible()) await press("Save for all", () => send(confirm, false));
  }

  async function reload(...slugs: string[]) {
    await press("reload", async () => {
      await p.reload({ waitUntil: "domcontentloaded" });
      await p.locator("[data-outline-current-section]").first().waitFor({ state: "attached", timeout: 8000 });
    });
    await attempt("open Style", open);
    for (const slug of slugs) await attempt("find " + slug, () => inspect(slug));
    await press("panel after reload", () => input(slugs[slugs.length - 1]!).first().scrollIntoViewIfNeeded());
  }
  const visit = () => press("visitor", async () => {}, true);
  async function roundTrip(...slugs: string[]) {
    await save();
    await reload(...slugs);
    await visit();
  }

  await attempt("open Style", open);
  if (way === "height") {
    for (const slug of [ch, min]) {
      await large();
      await type(slug, slug === ch ? 137 : 163);
      await roundTrip(slug);
      await large();
      await save();
    }
  } else if (way === "width" || way === "yesno") {
    await type(cw, way === "width" ? 247 : 143);
    await type(ch, 127);
    await roundTrip(cw, ch);
    if (way === "width") {
      await type(cw);
      await type(ch);
      await save();
    }
  } else if (way === "tiles") {
    await type(tw, 617);
    await type(th, 119);
    await roundTrip(tw, th);
    const right = r.field("look").locator('[data-insp-option="Picture on the right"]');
    await attempt("open Look", () => reveal(right));
    await click("Picture on the right", right);
    await type(sw, 87);
    await type(sh, 103);
    await roundTrip(sw, sh);
  } else {
    const left = style.locator('label:has([data-l2=media-place][value=left])');
    await attempt("open Place", () => reveal(left));
    await click("Place Left", left);
    await type(sw, 91);
    r.replies.way = "lost";
    await save("Save lost");
    await save("Save again");
    await reload(sw);
  }
}

for (const way of Object.keys(parts) as Way[]) for (const width of [390, 1280]) {
  it(`${way} ${width}`, async () => {
    const log = (action: string, seen: unknown) =>
      say(["H362", way, width, clean(action), clean(JSON.stringify(seen))].join(" | "));
    try {
      const folder = process.env.HAND!;
      mkdirSync(folder, { recursive: true });
      const part = parts[way], w = await world([carrier(part)]);
      try {
        if (way === "lost") w.s.library("one");
        const f = await setup(w, part), p = await editor(w.s, width);
        await p.setViewportSize({ width, height: width === 390 ? 844 : 900 });
        const config = setting({ task: "H362", parts: [part], prepare: (_, body) => sample(way, body) });
        const r = new SizeRow(w, part, config, f, p);
        await r.start(false);
        p.setDefaultTimeout(3000);
        await walk(r, way, folder, log);
      } finally { await w.close(); }
    } catch (e) { log("error", clean(e)); }
  }, 150_000);
}
