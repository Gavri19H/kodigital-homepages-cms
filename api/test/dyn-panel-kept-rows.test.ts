// PART_SET is zero based. Without a partition run the whole suite.
// PART_SETS=61 PART_SET=0 npx vitest run test/dyn-panel-kept-rows.test.ts --maxWorkers=1
import { existsSync } from "node:fs";
import { chromium, type Page, type Request as BrowserRequest } from "playwright";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { CATALOGUE } from "../src/admin/leadgen/inspector/catalogue.generated";
import { declareElements } from "../src/public/leadgen/look/roles";
import { PART_ENTRIES } from "../src/public/leadgen/look/save";
import { fixture, type Editor, type Obj } from "./helpers/dyn-look-p05-editor";
import { hasSqlite } from "./helpers/x06-a2-sqlite";
import { chooseElement, openParents, studioControl } from "./helpers/part-style";
import { api, device, draft, history, open, panel, picker, reference, rest, row, selectPart, send, settle, start, tab, title } from "./dyn-panel-kept-rows-support";

const parts = CATALOGUE.filter(c => c.kind === "part").map(c => c.id).sort();
const sets = Number(process.env.PART_SETS ?? 1), index = Number(process.env.PART_SET ?? 0);
if (!Number.isInteger(sets) || sets < 1 || sets > 61 || !Number.isInteger(index) || index < 0 || index >= sets)
  throw Error("Require 0 <= PART_SET < PART_SETS <= 61");
const groups = Array.from({ length: sets }, (_, n) => parts.filter((_, i) => i % sets === n));
const selected = groups[index]!;
const widths = [390, 1280];
const completed: string[] = [];
const available = hasSqlite && existsSync(chromium.executablePath());

it("all partitions together cover every section part at both widths", () => {
  const screens = fixture().screens.map(s => s.entry).filter(k => k.startsWith("part-") && k !== "part-defaults");
  expect(parts).toHaveLength(61);
  expect(groups.flat().sort()).toEqual([...screens, "part-older"].sort());
  expect(new Set(groups.flat()).size).toBe(61);
  expect(parts.filter(id => !Object.values(PART_ENTRIES).includes(id))).toEqual([
    "part-answer-toast", "part-answers-table", "part-create-account", "part-exit-offer", "part-older", "part-popup",
  ]);
  console.info(`PART_SET=${index} PART_SETS=${sets} assigned ${selected.length}/61 [${selected.join(", ")}] x ${widths.join(", ")}. Union ${groups.flat().length} panels / 122 panel-width pairs.`);
});

const kinds = ["number", "colour", "choice", "switch", "list", "colour role", "unit switch"] as const;
type Kind = typeof kinds[number];
const active = (p: Page) => panel(p).locator("[data-insp-tab]:visible");
const candidates = "input,button,select,label:has(>input[type=radio])";

// Inspect the controls as presented, including short lists converted into
// button bars and long bars converted into native lists. Prefer a direct
// look writer over an original control, and a scalar over a compound value.
async function controls(p: Page) {
  return active(p).locator(candidates).evaluateAll((nodes: any[]) => {
    const found: { i: number; kind: Kind; attr: string; id: string; score: number; value?: string; option?: number }[] = [];
    function choiceKind(select: any, fallback: Kind): Kind {
      if (select?.matches("[data-look-control=toggle]")) return "switch";
      if (select?.matches("[data-look-control=switch] > select")) return "unit switch";
      if (select?.closest("[data-look-control=colour],[data-studio-colour]")) return "colour role";
      return fallback;
    }
    nodes.forEach((el, i) => {
      const owner = el.closest("[data-look-key],[data-look-preset]") || el.closest("[data-insp-control]");
      if (!owner || !el.getClientRects().length || !el.offsetWidth || !el.offsetHeight || el.matches(":disabled,[aria-disabled=true]") ||
          el.closest("[hidden],[inert],[data-insp-empty],[data-look-control=object],[data-colour-menu],[data-insp-unavailable]")) return;
      const attr = ["data-look-key", "data-look-preset", "data-insp-control"].find(key => owner.hasAttribute(key))!;
      const id = owner.getAttribute(attr);
      const score = (attr === "data-look-key" ? 20 : attr === "data-look-preset" ? 10 : 0) +
        (/^(text.size|text.colour|text.italic|text.align|box.fill.colour|box.border.width|box.border.style|box.corners.all|place.above)$/.test(id) ? 5 : 0);
      const base = { i, attr, id, score };
      if (el.matches("input[type=number]:not([readonly])")) {
        const min = el.min ? Number(el.min) : 0, max = el.max ? Number(el.max) : 1000;
        const step = Number(el.step) || 1;
        const value = [27, 7, 2, 1, 0.5, min + step, min].find(n => n >= min && n <= max && String(n) !== el.value &&
          Math.abs((n - min) / step - Math.round((n - min) / step)) < 1e-6);
        if (value !== undefined) found.push({ ...base, kind: "number", value: String(value) });
      } else if (el.matches("input[data-insp-hex]:not([readonly]),[data-look-control=colour] input[type=text]")) {
        found.push({ ...base, kind: "colour", value: el.value === "#3456AB" ? "#A65236" : "#3456AB" });
      } else if (el.matches("input[type=checkbox],[role=switch]")) {
        found.push({ ...base, kind: "switch" });
      } else if (el.matches("select:not([multiple])")) {
        const option = Array.from<any>(el.options).findIndex(o => !o.selected && !o.disabled && !o.hidden && o.value &&
          !/^(off-theme|a:.*|Theme|Role|Custom.*|Not set)$/i.test(o.value));
        if (option >= 0) found.push({ ...base, kind: choiceKind(el, "list"), option });
      } else if (el.matches("button[data-look-chip],button[data-insp-option],[data-insp-form]>button[aria-pressed],[data-choice-bar]>button,label:has(>input[type=radio]:enabled:not(:checked))") &&
          !el.matches('[aria-pressed=true],[aria-checked=true]') && !/^(Theme|Role|Custom.*|Not set|Default|Auto|None)$/i.test(el.innerText.trim())) {
        const source = el.closest("[data-choice-bar]")?.previousElementSibling;
        if (source?.options) {
          const opt = source.options[Array.from(el.parentElement.children).indexOf(el)];
          if (!opt?.value || opt.value.startsWith("a:")) return;
        }
        found.push({ ...base, kind: choiceKind(source, "choice") });
      }
    });
    return found.sort((a, b) => b.score - a.score);
  });
}

async function unfold(p: Page) {
  // Open nested settings outside-in. Do not open menus or destructive actions.
  const closed = active(p).locator("details:is([data-part-fold],[data-insp-group]):not([open]):not([data-insp-empty],[data-studio-blank]) > summary:visible");
  for (let n = 0; await closed.count(); n++) {
    if (n >= 40) throw Error("Settings groups did not open");
    await closed.first().click();
  }
  await settle(p);
}

async function exercise(e: Editor, entry: string, width: number) {
  const p = e.page, prefix = entry + " " + width, checked: string[] = [];
  e.errors.length = 0;
  await open(e, entry, width);
  async function compare(label: string) {
    await settle(p);
    const result = await reference(e, entry);
    const where = `${prefix} ${label} ${result.nav.entry} ${result.nav.tab} ${result.nav.role ?? ""} element ${result.at}`;
    expect.soft(result.actual, where).toEqual(result.expected);
    checked.push(label);
  }
  async function press(label: string, action: () => Promise<unknown>) {
    await action();
    await compare(label);
  }
  const homeTab = (await active(p).getAttribute("data-insp-tab"))!;
  await unfold(p);
  await compare("open");
  const seen = new Set<Kind>();
  let testedHistory = false, testedTwin = false;
  async function writers() {
    const available = new Set((await controls(p)).map(c => c.kind));
    for (const kind of kinds) {
      if (seen.has(kind)) continue;
      const c = (await controls(p)).find(item => item.kind === kind);
      if (!c) continue;
      const field = active(p).locator(candidates).nth(c.i);
      const owner = active(p).locator(`[${c.attr}="${c.id}"]`).first();
      const state = async () => ({
        section: await draft(p),
        shared: await p.evaluate<Obj[]>("window.__LG_INSPECTOR__.collectOwners().filter(c => c.owner !== 'section')"),
        preview: await p.evaluate("[localStorage.getItem('lg-inspector-show-saved-values'),localStorage.getItem('lg-inspector-answer-offer-overlay')]"),
      });
      const before = await state();
      const previousTab = (await active(p).getAttribute("data-insp-tab"))!;
      const label = kind + " " + c.id;
      await press("Different here " + label, async () => {
        if (c.value !== undefined) { await field.click(); await field.fill(c.value); await field.blur(); }
        else if (c.option !== undefined) await field.selectOption({ index: c.option });
        else await field.click();
      });
      const changed = await state();
      expect.soft(changed, prefix + " " + label + " must change the draft").not.toEqual(before);
      seen.add(kind);
      const reset = owner.locator("[data-look-reset]:visible").first();
      const canReset = await reset.isVisible();
      if (c.attr === "data-look-key" && !/^(motion.in.start|motion.in.delay_ms)$/.test(c.id)) {
        expect.soft(canReset, prefix + " Reset for " + label).toBe(true);
        expect.soft(await owner.locator("[data-here-dot]:visible").count(), prefix + " mark for " + label).toBeGreaterThan(0);
      }
      if (canReset) {
        await press("Same everywhere / Reset " + label, () => reset.click());
        expect.soft(await state(), prefix + " Reset " + label).not.toEqual(changed);
      }
      // Undo the most recent press, including Reset, without saving the live editor.
      // Preview-only switches and shared records have no section history.
      if ((!testedHistory || !canReset) && JSON.stringify(before.section) !== JSON.stringify(changed.section)) {
        const target = await draft(p);
        await press("Undo " + label, () => history(p, "undo"));
        expect.soft(await draft(p), prefix + " Undo " + label).toEqual(canReset ? changed.section : before.section);
        await press("Redo " + label, () => history(p, "redo"));
        expect.soft(await draft(p), prefix + " Redo " + label).toEqual(target);
        testedHistory = true;
        if (!canReset) await press("restore " + label, () => history(p, "undo"));
        if (await panel(p).getAttribute("data-insp-entry") !== entry)
          await press("return to " + entry, () => selectPart(p, entry, e.part(entry).question_id));
        if (await active(p).getAttribute("data-insp-tab") !== previousTab)
          await press("return to " + previousTab, () => tab(p, previousTab));
        await unfold(p);
      }
    }
    for (const kind of available) expect.soft(seen.has(kind), prefix + " missing " + kind).toBe(true);
    if (!testedTwin) {
      const withCode = active(p).locator("[data-look-key]:has([data-look-input] input[data-insp-hex]:visible:enabled):not(:has([data-look-control=object])) [data-look-desktop]:visible:enabled").first();
      const twin = await withCode.count() ? withCode : active(p).locator("[data-look-key] [data-look-desktop]:visible:enabled").first();
      if (await twin.count()) {
        const key = await twin.evaluate((b: any) => String(b.closest("[data-look-key]").dataset.lookKey));
        const control = row(p, key).locator("[data-look-desktop]");
        await press("desktop value " + key, () => control.click());
        expect.soft(await row(p, key).getAttribute("data-look-editing"), prefix + " desktop").toContain("@desktop");
        const code = row(p, key).locator("[data-look-input] input[data-insp-hex]:visible:enabled").first();
        if (await code.count()) {
          await press("Different here on desktop " + key, () => studioControl(code).fill("#AB5643"));
          expect.soft(await code.inputValue()).toBe("#AB5643");
          await press("Same everywhere / desktop Reset " + key, () => row(p, key).locator("[data-look-reset]").click());
        }
        await press("phone value " + key, () => control.click());
        expect.soft(await row(p, key).getAttribute("data-look-editing"), prefix + " phone").not.toContain("@desktop");
        testedTwin = true;
      }
    }
  }
  if (entry === "part-older") {
    const text = active(p).locator("[data-p06-older=text]");
    await press("older text", () => studioControl(text).fill("New message"));
    await press("Undo text", () => history(p, "undo"));
    expect(await text.inputValue()).toBe("Try again");
    await press("Redo text", () => history(p, "redo"));
    expect(await text.inputValue()).toBe("New message");
    testedHistory = true;
  }
  const roles = await picker(p).locator("option").evaluateAll((options: any[]) => options.map(o => String(o.value)));
  const expectedRoles = Object.values(PART_ENTRIES).includes(entry)
    ? [...new Set(declareElements(entry).map(el => el.role))] : [];
  expect(roles, prefix + " offered roles").toEqual(expectedRoles);
  await writers();
  if (roles.length > 1) {
    const initial = await picker(p).inputValue();
    for (const role of [roles.find(r => r !== initial)!, initial]) {
      await press("role " + role, () => chooseElement(panel(p), role));
      await writers();
    }
  }
  for (const name of ["desktop", "mobile"]) await press("canvas " + name, () => device(p, name));
  if (await panel(p).locator('[data-insp-tab-btn="Animation"]:visible').count()) {
    await press("Animation", () => tab(p, "Animation"));
    await unfold(p);
    await writers();
    await press(homeTab, () => tab(p, homeTab));
  }
  if (!testedHistory && await panel(p).locator('[data-insp-tab-btn="Show when"]:visible').count()) {
    // Some views have only preview or shared settings in Style. The part's
    // visibility switch, where present, still exercises section history.
    await press("Show when", () => tab(p, "Show when"));
    const toggle = active(p).locator("input[data-part-hidden]:visible,[data-part-hidden] input:visible").first();
    if (await toggle.count()) {
      await press("visibility", () => toggle.click());
      await press("Undo visibility", () => history(p, "undo"));
      await press("Redo visibility", () => history(p, "redo"));
      testedHistory = true;
    }
  }
  expect(seen.size > 0 || testedHistory, prefix + " at least one actual edit").toBe(true);
  if (roles.length) {
    expect(testedTwin, prefix + " desktop row").toBe(true);
    expect(testedHistory, prefix + " Undo/Redo").toBe(true);
  }
  const first = (await draft(p)).content.components[0];
  await press("another part", () => selectPart(p, entry === title ? "part-subheadline" : title, first.question_id));
  await press("back", () => selectPart(p, entry, e.part(entry).question_id));
  await press(homeTab + " again", () => tab(p, homeTab));
  expect(e.errors).toEqual([]);
  completed.push(prefix);
  console.info(prefix, checked.length, "comparisons", [...seen], checked);
}

describe.skipIf(!available)("kept panel compared with a fresh saved copy", () => {
  let e: Editor;
  beforeAll(async () => { e = await start(); }, 120_000);
  afterAll(async () => {
    await e?.stop();
    console.info(`PART_SET=${index}: completed ${completed.length}/${selected.length * 2} panel-width pairs`, completed);
    expect(completed.sort()).toEqual(selected.flatMap(entry => widths.map(w => entry + " " + w)).sort());
  });
  for (const entry of selected) for (const width of widths)
    it(entry + " at " + width, () => exercise(e, entry, width), 410_000);
});

// Independent editors prevent a deliberate refusal, an unfinished edit or a
// changed funnel from leaking into the next test. Spread these across sets too.
let ordinal = 0;
function scenario(name: string, run: (e: Editor, p: Page) => Promise<void>) {
  if (ordinal++ % sets !== index) return;
  it.skipIf(!available)(name, async () => {
    const e = await start();
    try {
      const part = e.part(title);
      delete part.props.dyn.title_appearance;
      delete part.props.dyn.text_look;
      delete part.design_overrides;
      part.look = { headline: { "text.size": 23, "text.colour": "#123456" } };
      e.setPart(title, part);
      await run(e, e.page);
      expect(e.errors).toEqual([]);
    } finally { await e.stop(); }
  }, 150_000);
}

const size = (p: Page) => row(p, "text.size").locator('input[type=number]').first();
const hex = (p: Page) => row(p, "text.colour").locator('[data-look-input] input[type=text]').first();
const preset = (p: Page) => studioControl(panel(p).locator('[data-look-preset="part-headline/style/size"] [data-look-control=chips]').first());
const stored = (e: Editor) => e.part(title).look?.headline ?? {};
const plan = /\/looks\/plan$/;
const preview = /\/sections\/preview$/;

// Compute the actual response before the intervening press. Holding only
// the request would let an old read see the newer state.
async function hold(e: Editor, path: RegExp, match: (body: Obj) => boolean) {
  const p = e.page;
  let release!: () => void, held: BrowserRequest | undefined, answered = false;
  const gate = new Promise<void>(done => { release = done; });
  await p.route(path, async route => {
    const req = route.request();
    if (held || !match(req.postDataJSON())) return route.fallback();
    held = req;
    const u = new URL(req.url());
    const result = await e.call(req.method(), u.pathname.slice(api.length) + u.search, req.postDataJSON());
    answered = true;
    await gate;
    await route.fulfill({ status: result.status, contentType: "application/json", body: result.text });
  });
  return {
    wait: () => expect.poll(() => answered, { message: "server answered " + path }).toBe(true),
    async deliver() {
      const sent = p.waitForResponse(r => r.request() === held);
      release();
      const response = await sent;
      expect(response.status()).toBe(200);
      await response.finished();
      await rest(p);
    },
    release,
  };
}

for (const kind of ["number", "colour", "text"]) scenario("half typed " + kind + " survives a press, plan and preview, then shows the stored value", async (e, p) => {
  await open(e, title, 1280);
  await unfold(p);
  const edit = await hold(e, plan, b => !!b.changes && b.role === "headline");
  const paint = await hold(e, preview, b => b.section_public_id === e.ids.sections[title] && b.viewport === "desktop");
  try {
    await studioControl(row(p, "text.italic").locator("select").first()).select("true");
    await p.evaluate("document.activeElement.blur()");
    await edit.wait();
    // Request a canvas even if the editor coalesced the pending edit.
    await device(p, "desktop");
    await paint.wait();
    if (kind === "text") await tab(p, "Content");
    const field = kind === "text" ? panel(p).locator('[data-insp-control="part-headline/content/headline"] :is(input,textarea):visible').first()
      : kind === "colour" ? hex(p) : size(p);
    await openParents(field);
    const typed = kind === "number" ? "1e" : kind === "colour" ? "#A" : "Half a ti";
    await field.click({ clickCount: 3 });
    await p.keyboard.press("ControlOrMeta+a");
    await p.keyboard.type(typed);
    await p.keyboard.press("Shift+ArrowLeft");
    const read = () => field.evaluate((f: any) => ({
      active: f.ownerDocument.activeElement === f, value: f.value, bad: f.validity.badInput,
      from: f.selectionStart, to: f.selectionEnd, direction: f.selectionDirection,
    }));
    const initial = await read();
    expect(initial.active).toBe(true);
    if (kind === "number") expect(initial.bad).toBe(true);
    else expect(initial).toMatchObject({ value: typed, from: typed.length - 1, to: typed.length });
    // Chromium normally blurs on mouse-down. Suppress only that default
    // action for this one gesture, so a trusted click reaches a different
    // control while the original field still owns the selection.
    const sibling = kind === "number" ? "text.colour" : "text.size";
    const elsewhere = kind === "text" ? p.locator("[data-canvas-switch=mobile]").first()
      : row(p, sibling).locator("[data-look-reset]");
    await elsewhere.waitFor();
    await elsewhere.evaluate((b: any) => b.addEventListener("mousedown", (event: any) => event.preventDefault(), { once: true }));
    await elsewhere.click();
    if (kind === "text") expect(await elsewhere.getAttribute("aria-pressed")).toBe("true");
    else expect(await p.evaluate(key => (globalThis as any).__LG_INSPECTOR__.studio.waiting()
      .some((h: Obj) => h.edits[key] === null), sibling), "sibling Reset reached the draft").toBe(true);
    expect(await read(), "after the other press").toEqual(initial);
    await edit.deliver();
    expect(await read(), "after the plan").toEqual(initial);
    await paint.deliver();
    expect(await read(), "after the preview").toEqual(initial);
    if (kind === "number") {
      // Chromium hides selectionStart and value on an incomplete number.
      // Replacing just the selected e proves both the caret and the range.
      await p.keyboard.type("2");
      expect(await field.inputValue()).toBe("12");
      await p.keyboard.press("ControlOrMeta+a");
      await p.keyboard.type(typed);
    }
    await field.blur();
    if (kind === "colour") {
      // R1 here-panel.ts halfColours explicitly re-inserts a refused #A.
      // This requirement instead calls for the last stored code on leaving.
      await expect.poll(() => p.evaluate(`(() => {
        const root = document.querySelector('[data-insp-entry="part-headline"]');
        return !!root.querySelector('[data-look-status][role=alert]') || !window.__LG_INSPECTOR__.studio.waiting().length;
      })()`)).toBe(true);
      await rest(p);
      expect(stored(e)["text.colour"]).toBe("#123456");
      expect(await field.inputValue()).toBe(stored(e)["text.colour"]);
    } else {
      await settle(p);
      const expected = kind === "text" ? typed : "23";
      expect(await field.inputValue()).toBe(expected);
      await e.save();
      const saved = await send(e, "GET", "/sections/" + e.ids.sections[title]);
      expect(kind === "text" ? saved.headline_text : String(stored(e)["text.size"])).toBe(expected);
      await open(e, title, 1280, kind === "text" ? "Content" : "Style");
      expect(await field.inputValue()).toBe(expected);
    }
  } finally { edit.release(); paint.release(); }
});

scenario("a refused plan names its row, leaves storage alone and accepts the correction", async (e, p) => {
  await open(e, title, 1280);
  const field = hex(p);
  const refused = p.waitForResponse(r => plan.test(r.url()) && r.request().postDataJSON().changes?.["text.colour"] === "#A");
  await studioControl(field).fill("#A");
  const reply = await refused;
  expect(reply.status()).toBe(400);
  expect((await reply.json()).refused[0].key).toBe("text.colour");
  const note = row(p, "text.colour").locator('[data-look-status][role=alert]');
  await note.waitFor();
  expect(await note.innerText()).toContain("Six digits");
  expect(stored(e)["text.colour"]).toBe("#123456");
  await studioControl(field).fill("#4567AB");
  await settle(p);
  expect(await note.count()).toBe(0);
  const diff = await reference(e, title);
  expect(diff.actual).toEqual(diff.expected);
  await e.save();
  expect(stored(e)["text.colour"]).toBe("#4567AB");
});

scenario("a late plan for the previous part cannot repaint a newer one", async (e, p) => {
  await open(e, title, 1280);
  const first = (await draft(p)).content.components[0].question_id;
  const old = await hold(e, plan, b => b.part?.questionId === first && b.role === "sub_line" && !b.changes);
  try {
    await selectPart(p, "part-subheadline", first);
    await old.wait();
    const newer = p.waitForResponse(r => plan.test(r.url()) && r.request().postDataJSON().role === "headline" && !r.request().postDataJSON().changes);
    await selectPart(p, title, e.part(title).question_id);
    expect((await newer).status()).toBe(200);
    await tab(p, "Style");
    await size(p).waitFor({ state: "attached" });
    await studioControl(size(p)).fill("35");
    await settle(p);
    expect(await size(p).inputValue()).toBe("35");
    await old.deliver();
    expect(await picker(p).inputValue()).toBe("headline");
    expect(await size(p).inputValue()).toBe("35");
    const diff = await reference(e, title);
    expect(diff.actual).toEqual(diff.expected);
  } finally { old.release(); }
});

scenario("connections arrive after the email panel has been edited", async (e, p) => {
  const path = /\/dyn\/l11\/quotes\/[^/]+\/connectors$/;
  let release!: () => void, pending = false;
  const gate = new Promise<void>(resolve => { release = resolve; });
  await p.route(path, async route => {
    pending = true;
    await gate;
    await route.fallback(); // keep the route's real ETag
  });
  try {
    await open(e, "part-email", 1280, "Content");
    await unfold(p);
    await expect.poll(() => pending).toBe(true);
    await tab(p, "Style");
    await unfold(p);
    const field = panel(p).locator('[data-look-key] [data-look-input] input[data-insp-hex]:visible').first();
    await studioControl(field).fill("#5982AF");
    await settle(p);
    expect(await field.inputValue()).toBe("#5982AF");
    const reply = p.waitForResponse(path);
    release();
    expect((await reply).ok()).toBe(true);
    await settle(p);
    expect(await field.inputValue()).toBe("#5982AF");
    await tab(p, "Content");
    await unfold(p);
    expect(await active(p).innerText()).toContain("No sign-up connected.");
    await active(p).getByRole("link", { name: "Funnel connections" }).first().waitFor();
    for (const name of ["Content", "Style"]) {
      await tab(p, name);
      await settle(p);
      const diff = await reference(e, "part-email");
      expect.soft(diff.actual, name).toEqual(diff.expected);
    }
  } finally { release(); }
});

const nextAccent = "#9135ce";
function accentTitle(e: Editor) {
  const part = e.part(title);
  part.look.headline["text.colour"] = "accent";
  e.setPart(title, part);
}
async function alternate(e: Editor) {
  const theme = fixture().theme as Obj;
  return (await send(e, "POST", "/themes", { ...theme, name: "Other colours", roles: { ...theme.roles, accent: nextAccent } })).item.id as string;
}
async function swatch(p: Page, expected: string) {
  const control = row(p, "text.colour");
  await openParents(control);
  expect(await control.locator("[data-look-control=colour] select").inputValue()).toBe("accent");
  await expect.poll(() => p.frameLocator("#lg-studio-canvas-frame").locator("html").evaluate((el: any) =>
    el.ownerDocument.defaultView.getComputedStyle(el).getPropertyValue("--lg-dyn-role-accent").trim().toLowerCase()),
    { message: "canvas received the changed role" }).toBe(expected);
  await rest(p);
  expect(await control.locator("input[type=color]").inputValue(), "panel swatch follows the canvas").toBe(expected);
}
const originalAccent = (fixture().theme.roles as Obj).accent.toLowerCase();

scenario("switching preview theme repaints the same named colour", async (e, p) => {
  accentTitle(e);
  const other = await alternate(e);
  await open(e, title, 1280);
  await swatch(p, originalAccent);
  // The Studio preview module keeps this native picker inside its hidden tools.
  const theme = p.locator("#lg-preview-theme");
  for (const [id, colour] of [[other, nextAccent], ["", originalAccent]] as const) {
    const response = p.waitForResponse(r => preview.test(r.url()) && (r.request().postDataJSON().theme_id ?? "") === id);
    await theme.selectOption({ value: id }, { force: true });
    expect((await response).ok()).toBe(true);
    await swatch(p, colour);
  }
});

scenario("switching the funnel changes the colour under the same part", async (e, p) => {
  accentTitle(e);
  const other = await alternate(e);
  const second = await send(e, "POST", "/quotes/" + e.ids.quote + "/funnels", { funnel_name: "Other funnel" });
  await send(e, "PUT", "/funnels/" + second.public_id + "/theme", { theme_json: { theme_id: other } });
  const variants = second.variants;
  await send(e, "PUT", "/variants/" + variants[0].public_id, {
    pages: [{ name: title, slots: [{ kind: "fixed", section_id: e.ids.sections[title] }] }],
  });
  await open(e, title, 1280);
  const pick = p.locator("[data-preview-in]");
  await openParents(pick);
  const original = await pick.inputValue();
  expect([e.ids.funnel, second.public_id]).toContain(original);
  const next = original === second.public_id ? e.ids.funnel : second.public_id;
  await swatch(p, original === second.public_id ? nextAccent : originalAccent);
  await pick.selectOption(next);
  await p.keyboard.press("Escape");
  await p.frameLocator("#lg-studio-canvas-frame").locator(`[data-funnel-id="${next}"]`).waitFor({ state: "attached" });
  await swatch(p, next === second.public_id ? nextAccent : originalAccent);
  // "Which funnel?" changes the inspector owner via a real navigation too.
  const owner = p.locator("[data-insp-funnel-pick] select").first();
  const to = await owner.inputValue() === second.public_id ? e.ids.funnel : second.public_id;
  await studioControl(owner).select(to);
  await p.waitForURL(u => u.searchParams.get("funnel") === to);
  await rest(p);
  await selectPart(p, title, e.part(title).question_id);
  await tab(p, "Style");
  await settle(p);
  expect(await p.evaluate("window.__LG_INSPECTOR__.funnelContext().then(f=>f.public_id)")).toBe(to);
  const diff = await reference(e, title, [e.ids.theme, other]);
  expect(diff.actual).toEqual(diff.expected);
});

scenario("another tab edits colour roles, Refresh repaints the open row", async (e, p) => {
  accentTitle(e);
  await open(e, title, 1280);
  await swatch(p, originalAccent);
  const other = await p.context().browser()!.newPage();
  const path = "/themes/" + e.ids.theme;
  try {
    await other.route("**/*", async route => {
      const req = route.request();
      if (new URL(req.url()).pathname !== api + path) return route.abort();
      const result = await e.call(req.method(), path, req.postData() ? req.postDataJSON() : undefined);
      await route.fulfill({ status: result.status, contentType: "application/json", body: result.text });
    });
    await other.goto(new URL(api + path, p.url()).href);
    const result = await other.evaluate(async colour => {
      const w = globalThis as any;
      const { item } = await (await w.fetch(w.location.href)).json();
      const changed = await w.fetch(w.location.href, { method: "PATCH", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ roles: { ...item.roles, accent: colour } }) });
      return changed.status;
    }, nextAccent);
    expect(result).toBe(200);
    expect((await send(e, "GET", path)).item.roles.accent.toLowerCase()).toBe(nextAccent);
  } finally { await other.close(); }
  await p.bringToFront();
  const refresh = p.locator("[data-preview-refresh]");
  await openParents(refresh);
  const reply = p.waitForResponse(preview);
  await refresh.click();
  expect((await reply).ok()).toBe(true);
  await swatch(p, nextAccent);
  const diff = await reference(e, title);
  expect(diff.actual).toEqual(diff.expected);
});

scenario("same empty value, desktop then phone must address different keys", async (e, p) => {
  const part = e.part(title);
  delete part.look.headline["text.size"];
  e.setPart(title, part);
  e.db.prepare("UPDATE leadgen_funnels SET theme_json = json_set(theme_json, '$.looks.headline', json(?)) WHERE public_id = ?")
    .run(JSON.stringify({ "text.size": 26, "text.size@desktop": 37 }), e.ids.funnel);
  await open(e, title, 1280);
  const desktop = row(p, "text.size").locator("[data-look-desktop]");
  await openParents(desktop);
  expect(await size(p).inputValue()).toBe("");
  expect(await size(p).getAttribute("placeholder")).toBe("26");
  for (const inherited of ["37", "26"]) {
    await desktop.click();
    await settle(p);
    expect(await size(p).inputValue()).toBe("");
    expect(await size(p).getAttribute("placeholder"), "inherited size with no local override").toBe(inherited);
  }
  const r = row(p, "text.italic");
  const twin = r.locator("[data-look-desktop]");
  await openParents(twin);
  expect(await r.locator("select").inputValue()).toBe("");
  await twin.click();
  await settle(p);
  expect(await r.getAttribute("data-look-editing")).toBe("text.italic@desktop");
  await studioControl(r.locator("select")).select("true");
  await settle(p);
  await twin.click();
  await settle(p);
  expect(await r.locator("select").inputValue()).toBe("");
  expect(await r.locator("[data-look-reset]:visible").count()).toBe(0);
  await e.save();
  expect(stored(e)["text.italic@desktop"]).toBe(true);
  expect(stored(e)["text.italic"]).toBeUndefined();
});

for (const before of ["Reset", "Undo", "another row still awaiting its plan"]) {
  scenario("newest state after " + before + " then the existing size button", async (e, p) => {
    await open(e, title, 1280);
    const colour = row(p, "text.colour");
    await openParents(colour);
    await preset(p).reveal();
    expect(await size(p).inputValue()).toBe("23");
    const held = before.startsWith("another") ? await hold(e, plan, b => b.changes?.["text.colour"] === "#4567AB") : null;
    try {
      if (before === "Reset") await colour.locator("[data-look-reset]").click();
      else {
        await studioControl(hex(p)).fill("#4567AB");
        if (held) await held.wait();
        else { await settle(p); await history(p, "undo"); }
      }
      if (!held) await settle(p);
      await preset(p).pick("Extra large");
      if (held) await held.deliver();
      await settle(p);
      expect(await size(p).inputValue()).toBe("40");
      const expected = before === "Reset" ? undefined : held ? "#4567AB" : "#123456";
      expect.soft((await draft(p)).content.components[1].look?.headline?.["text.colour"]).toBe(expected);
      await e.save();
      expect(stored(e)["text.size"]).toBe(40);
      expect(stored(e)["text.colour"]).toBe(expected);
      await open(e, title, 1280);
      expect(await size(p).inputValue()).toBe("40");
      expect(await hex(p).inputValue()).toBe(expected ?? "");
    } finally { held?.release(); }
  });
}
