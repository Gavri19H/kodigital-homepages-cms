// T213. The part's More is identified by its contents, even when an answer
// inside it has another More. Keep all trials independent, including design.
import { expect, it } from "vitest";
import { editSection } from "./t39-stage";
import { pick } from "./t41-stage";
import { breakIt, judge, noteBreak, twice, type Region } from "./cms-design";
import { choices, frame, isOpen, layout, nameTags, openAt, PANEL, place, press, save, shoot, stored, there, toTop, typeOver, typeSavedValue, visible, wholePanel,
  type Locator, type Page, type Place, type Stage, type Tab } from "./dyn-t181-page";

export const limit = 90_000;
type Mode = "LINKED" | "ALONE" | "HELD";
type Screen = "panel-more" | "panel-other" | "panel-variable";
export const check = (what: string, actual: unknown, wanted: unknown) =>
  expect.soft(JSON.stringify(actual), what + " saw " + JSON.stringify(actual)).toBe(JSON.stringify(wanted));

export const panel = (p: Page) => visible(p, PANEL).first();
export const more = (p: Page) => panel(p).locator("details").filter({
  has: p.locator(":scope > summary").filter({ hasText: /^\s*More\s*$/ }), hasText: /Pre-picked answer|Other answers/
}).first();
export const switchBox = (p: Page, name = "Other answers") => visible(more(p), `input[type=checkbox][aria-label="${name}"]`).first();
export const otherFields = (p: Page) => visible(more(p), '[data-insp-control*="/other-"] :is(input[type=text], input:not([type]), textarea)');
export const question = (p: Page) => visible(panel(p), 'input[aria-label="Question label"]');
export const pre = (p: Page) => visible(more(p), 'select[aria-label="Pre-picked answer"]');
export const focusMore = (p: Page) => toTop(p, switchBox(p, "Keep exceptions last"));
export const addValue = (p: Page) => visible(more(p), "button,a").filter({ hasText: /^\s*\+\s*Add value\s*$/ });
export async function unfold(p: Page) {
  const head = more(p).locator(":scope > summary");
  if (!await isOpen(await there("Choice More", head))) await press(p, head);
  await there("Pre-picked answer", more(p).getByText("Pre-picked answer", { exact: true }).filter({ visible: true }));
  await frame(p);
}
export async function toggle(p: Page) {
  const box = await there("Other answers", switchBox(p)), before = await box.isChecked();
  await press(p, box);
  await frame(p);
  check("Other answers after press", await switchBox(p).isChecked(), !before);
}
export async function selectChoice(p: Page) {
  if (!await panel(p).isVisible()) await pick(p, "q_one");
  await there("answer in panel", visible(panel(p), "[data-choice-field=label]"));
  await there("answer in phone", choices(p));
  await frame(p);
}
export async function trial(s: Stage, width: number, mode: Mode, act: (p: Tab, at: Place) => Promise<void>, longAnswer?: string) {
  const at = await place(s, {}, { screens: false });
  let p: Tab;
  if (mode === "LINKED") p = await openAt(s, at, width);
  else {
    // Populate the long list before the editor builds the pre-pick options.
    if (longAnswer) {
      at.answers[3]!.label = longAnswer;
      for (let n = 1; n <= 6; n++) at.answers.push({ label: "Extra " + n,
        value: "extra_" + n, id: "id_extra_" + n, to: null });
    }
    const [choice, next] = stored(s, at);
    const parts = [
      { type: choice!.type, question_id: "q_one", question_key: "one", internal_field: "one", answer_type: "enum", required: true,
        props: { label: "Which one suits you", auto_advance: false, ...(mode === "HELD" && {
          label: "Suits you {{v:s1}}", dyn: { vars: { spans: { s1: { var: "ready:today" } } } }
        }) }, choices: at.answers.map(({ label, value, id }) => ({ label, value, analytics_id: id })) },
      { type: next!.type, question_id: "b", props: { label: "Continue" } }
    ];
    at.section = await s.section("Separate " + at.id, parts, { vertical: "life" });
    p = await s.open(width, width === 390 ? 844 : 900);
  }
  try {
    if (mode !== "LINKED") { await p.goto(editSection(at.section)); await selectChoice(p); }
    await act(p, at);
  } catch (error) {
    if (!p.isClosed()) await shoot(p, "unexpected-" + mode);
    throw error;
  } finally { delete s.hook.beforeReply; await p.context().close(); }
}

export async function inspect(p: Page, name: string) {
  await frame(p);
  const error = await shoot(p, name);
  if (error) check("Look " + name, error, null);
}

const tabs = ["Content", "Style", "Animation", "Show when"];
const bar = ".studio-tabs [role=tab]";
async function home(p: Page) {
  await panel(p).evaluate((e: any) => {
    for (let up = e; up; up = up.parentElement) up.scrollTop = 0;
    e.ownerDocument.defaultView.scrollTo(0, 0);
  });
  await frame(p);
}
async function openScreen(p: Page, screen: Screen) {
  await unfold(p);
  if (screen === "panel-other") await toggle(p);
  await home(p);
}
async function duplicates(p: Page) {
  // The same setting may have two different captions. Each answer has
  // its own Label, distinct from the label of the Other button.
  const names = await more(p).evaluate((root: any) => {
    const keys: string[] = [];
    for (const el of root.querySelectorAll("input,textarea,select")) {
      if (!el.checkVisibility() || el.closest("fieldset,[data-choice-row]")) continue;
      const label = el.getAttribute("aria-label") || el.closest("label")?.innerText.trim() || el.name;
      if (el.hasAttribute("data-other-field")) continue;
      if (label && /Other|Pre-picked|Keep exceptions last/i.test(label)) {
        keys.push(/^(?:Other answers|Enable.*Other)/i.test(label) ? "Other answers" :
          /other.*label/i.test(label) ? "Other label" : label);
      }
    }
    return keys;
  });
  return twice(names).map(f => f.says);
}
async function basic(p: Page, rule: string): Promise<string[]> {
  switch (rule) {
    case "Layout": return layout(p);
    case "Canvas": return (await nameTags(p)).filter(t => t.covers.length).map(t => t.name + " covers " + JSON.stringify(t.covers));
    case "One place": return duplicates(p);
    case "Minimal": {
      const h = await panel(p).evaluate((e: any) => {
        const b = e.getBoundingClientRect();
        const scroll = [];
        for (let x = e; x; x = x.parentElement) if (x.scrollTop) scroll.push([x.tagName, x.scrollTop]);
        return { height: Math.max(b.height, e.scrollHeight), bottom: b.bottom, scroll,
          common: /Question label/.test(e.innerText) && /Answers/.test(e.innerText) };
      });
      const size = p.viewportSize()!;
      const folded = !await isOpen(more(p).locator(":scope > summary"));
      return h.height > size.height + 1 || size.width === 1280 && h.bottom > size.height + 1 || !h.common || !folded
        ? [size.height + "px window, initial Choice " + JSON.stringify({ ...h, folded })] : [];
    }
    default: return [];
  }
}

async function plant(p: Page, rule: string, report: string) {
  const original = await basic(p, rule);
  const target = rule === "Layout" ? visible(p, "#lg-section-save").first() :
    rule === "Canvas" ? choices(p).first() : rule === "Minimal" ? panel(p) : switchBox(p);
  const handle = await target.elementHandle();
  if (!handle) throw new Error("No target for " + report);
  const restore = await handle.evaluateHandle((e: any, key: string) => {
    const d = e.ownerDocument, x = d.createElement("div");
    if (key === "Layout") {
      const old = e.style.cssText;
      e.style.setProperty("display", "none", "important");
      return () => { e.style.cssText = old; };
    }
    if (key === "One place") {
      const l = e.closest("[data-insp-control]");
      x.append(l.cloneNode(true));
      l.after(x);
    } else if (key === "Canvas") {
      const b = e.getBoundingClientRect();
      x.setAttribute("data-t181-tag", "");
      x.textContent = "Choice";
      x.style.cssText = "position:fixed!important;z-index:999999!important;left:" + b.left + "px!important;top:" + b.top + "px!important;background:white!important";
      d.body.append(x);
    } else {
      x.style.cssText = "display:block!important;height:1100px!important;min-height:1100px!important";
      e.prepend(x);
    }
    return () => x.remove();
  }, rule);
  try {
    await frame(p);
    const found = (await basic(p, rule)).filter(x => !original.includes(x));
    if (found.length) noteBreak(rule, report, found.join(", "));
    else check(rule + " missed " + report, found.length > 0, true);
  } finally { await restore.evaluate((fn: any) => fn()); await frame(p); }
  return original;
}
const mutations = [
  ["Words", "five word label", '<label>Choose one of these colours<input></label>'],
  ["Look", "red button on green", '<button style="background:#00ff00!important;color:red!important;font-size:30px!important">Wrong</button>'],
  ["Controls", "slider", '<input type="range">'],
  ["Phone and computer", "box beyond right edge", '<input style="position:fixed!important;left:98vw!important;top:100px!important;width:300px!important">'],
] as const;

async function measured(p: Page, screen: string, region: Region, breaks = false) {
  // S0, 14:54Z: the overlay is the painted value of the input. Only the
  // specified finding is exempt, not other overlaps or other long labels.
  const findings = (await judge(p, region)).filter(f => !(screen.startsWith("panel-variable") && (
    f.rule === "Words" && f.says === "label of 6 words: If there is no answer, show" ||
    f.rule === "Phone and computer" && f.says === "covered by Suits you: Question label")));
  for (const f of findings) check("Design " + f.rule + " " + screen + " " + p.viewportSize()!.width, f.says, "");
  if (!breaks) return;
  for (const [rule, what, html] of mutations) {
    const put = `{const x=document.createElement('div'); x.id="t213-fault";x.innerHTML=${JSON.stringify(html)}; document.querySelector('${PANEL}').prepend(x)}`;
    check("Design " + rule + " missed " + what, await breakIt(p, region, rule, screen + " " + what, put, 'document.getElementById("t213-fault").remove()'), true);
  }
  const title = visible(p, bar).filter({ hasText: /^Content$/ });
  const node = await title.elementHandle();
  if (!node) throw new Error("No Content tab");
  const before = await node.evaluate((e: any) => { const text = e.innerHTML; e.textContent = "Wrong"; return text; });
  const bad = await judge(p, region);
  await node.evaluate((e: any, text: string) => { e.innerHTML = text; }, before);
  const hit = bad.find(f => f.rule === "Side panel" && !findings.some(x => x.says === f.says));
  if (hit) noteBreak(hit.rule, screen + " renamed Content", hit.says);
  else check("Side panel missed renamed Content", bad, "wrong tab");
}
// The three views are states of one section record, with one top Save.
// A new Choice here always has its four answers. Its empty state is no
// pre-pick, no variables and Other off. Empty Other lists are out of scope.
async function state(p: Page, screen: Screen, name: string) {
  await focusMore(p);
  await inspect(p, screen + "-" + name);
  await home(p);
  await measured(p, screen + " " + name, { root: await wholePanel(p, PANEL), tabs, tabsAt: bar, panelSpacing: true, content: "[data-choice-field=label],legend" });
}
const dirty = (p: Page) => visible(p, "[data-studio-dirty-indicator]");
const saveButton = (p: Page) => visible(p, "#lg-section-save");
async function edit(p: Page, screen: Screen, value: string) {
  const box = screen === "panel-other" ? otherFields(p).first() : visible(more(p), 'input[aria-label="Answer hint"]');
  await typeOver(p, box, value);
  await p.keyboard.press("Tab");
  await dirty(p).first().waitFor();
  await frame(p);
  check("typed " + screen, await box.inputValue(), value);
}
async function result(p: Page, screen: Screen, expected: RegExp, name: string) {
  const line = visible(p, '[role=alert],[data-insp-save-status]').filter({ hasText: expected });
  const end = Date.now() + 6000;
  while (Date.now() < end && !await line.count()) await p.waitForTimeout(80);
  check(name + " line " + JSON.stringify(await visible(p, ".studio-topbar,[role=alert],[data-insp-save-status]").allInnerTexts()), await line.count() > 0, true);
  await frame(p);
  if (p.viewportSize()!.width === 390) {
    await home(p);
    await inspect(p, screen + "-" + name + "-bar");
  }
  await selectChoice(p);
  await unfold(p);
  await state(p, screen, name);
}
function states(stage: () => Stage, width: number, screen: Screen, mode: Mode) {
  const test = (name: string, act: (p: Tab, at: Place) => Promise<void>) =>
    it("Design " + name + " " + screen + " " + width, () => trial(stage(), width, mode, async (p, at) => {
      await openScreen(p, screen);
      await act(p, at);
    }), limit);
  test("typed and saved", async p => {
    await edit(p, screen, "Another answer");
    await state(p, screen, "typed");
    await press(p, saveButton(p));
    await result(p, screen, /^Saved\.$/, "saved");
    await edit(p, screen, "Changed again");
    check("Saved. after change", await visible(p, "[data-insp-save-status]").allInnerTexts(), []);
  });
  test("conflict", async (p, at) => {
    await edit(p, screen, "My answer");
    const other = await stage().open(width, width === 390 ? 844 : 900);
    try {
      await other.goto(editSection(at.section));
      await selectChoice(other);
      await openScreen(other, screen);
      await edit(other, screen, "Another window");
      const done = await save(stage(), other, at);
      check("other window write", done.replies, ["200"]);
      check("other window confirmation", await visible(other, "[data-insp-save-status]").allInnerTexts(), ["Saved."]);
    } finally { await other.context().close(); }
    await press(p, saveButton(p));
    await result(p, screen, /changed|another window/i, "conflict");
    check("conflicting write kept", JSON.stringify(stored(stage(), at)[0]!.props).includes("Another window"), true);
    check("conflicting draft unsaved", await dirty(p).count() > 0, true);
  });
  test("server refusal", async (p, at) => {
    const noise = "private error ".repeat(15);
    await p.route("**/sections/" + at.section + "*", route => route.request().method() === "PATCH"
      ? route.fulfill({ status: 422, json: { code: "unknown", error: noise, message: noise } }) : route.fallback());
    await edit(p, screen, "Try again");
    await press(p, saveButton(p));
    await result(p, screen, /not saved|try again|check/i, "refused");
    check("server words", (await p.locator("body").innerText()).includes("private error"), false);
    check("still unsaved", await dirty(p).count() > 0, true);
  });
  test("unconfirmed", async (p, at) => {
    const s = stage();
    let release!: () => void;
    const hold = new Promise<void>(resolve => { release = resolve; });
    let status = 0;
    await p.route("**/sections/" + at.section + "*", async route => {
      const r = route.request();
      if (r.method() !== "PATCH") return route.fallback();
      const url = new URL(r.url());
      const reply = await s.ask(url.pathname + url.search, { method: "PATCH", headers: r.headers(), body: r.postData() });
      status = reply.status;
      await hold;
      // openStage intercepts Chromium directly. No HTTP socket is used.
      await route.abort("connectionreset");
    });
    await edit(p, screen, "First change");
    await press(p, saveButton(p));
    try {
      const end = Date.now() + 6000;
      while (!status && Date.now() < end) await p.waitForTimeout(50);
      check("held after handler", status, 200);
      check("stored while held", JSON.stringify(stored(s, at)[0]!.props).includes("First change"), true);
      await edit(p, screen, "Second change");
      await state(p, screen, "sending");
    } finally { release(); }
    await result(p, screen, /not confirmed/i, "lost");
    check("unconfirmed dot", await dirty(p).count() > 0, true);
  });
  test("local refusal", async p => {
    await typeSavedValue(p, "Blue one", "val_red");
    // Rejection keeps the old value. The warning itself signals completion.
    const warning = panel(p).getByText(/already has.*saved value|val_red/i).filter({ visible: true }).first();
    const end = Date.now() + 3000;
    while (!await warning.count() && Date.now() < end) await p.waitForTimeout(60);
    await frame(p);
    if (await warning.count()) {
      await toTop(p, warning);
      await inspect(p, screen + "-local");
    }
    check("duplicate saved value marked", await warning.count(), 1);
    await state(p, screen, "duplicate");
  });
  const name = "Grey ".repeat(20).trimEnd();
  it("Design long answer and list " + screen + " " + width, () => trial(stage(), width, mode, async p => {
    await openScreen(p, screen);
    const long = visible(panel(p), "[data-choice-field=label]").nth(3);
    check("long answer", await long.inputValue(), name);
    await toTop(p, long);
    await inspect(p, screen + "-many");
    await state(p, screen, "long");
    await focusMore(p);
    const list = pre(p);
    const options = await list.evaluate((e: any) => [...e.options].map(x => String(x.label)));
    check("answer in Pre-picked answer " + JSON.stringify(options), options.includes(name), true);
    await press(p, list);
    await frame(p);
    await inspect(p, screen + "-list");
    await p.keyboard.press("Escape");
  }, name), limit);
}
export function design(stage: () => Stage, width: number, screen: Screen) {
  const mode = screen === "panel-variable" ? "HELD" : "ALONE";
  states(stage, width, screen, mode);
  const title = (rule: string) => "Design " + rule + " " + screen + " " + width;
  it(title("Minimal"), () => trial(stage(), width, mode, async p => {
    await home(p);
    if (width === 390) await toTop(p, panel(p));
    await inspect(p, screen + "-initial");
    await home(p);
    check(title("Minimal"), await plant(p, "Minimal", screen + " 1100px spacer"), []);
  }), limit);
  it(["Layout", "Canvas", "One place"].map(title).join(" / "), () => trial(stage(), width, mode, async p => {
    await openScreen(p, screen);
    check(title("Layout"), await plant(p, "Layout", screen + " hid Save"), []);
    check(title("Canvas"), await plant(p, "Canvas", screen + " Choice name on answer"), []);
    check(title("One place"), await plant(p, "One place", screen + " second Other switch"), []);
  }), limit);
  it(["Side panel", ...mutations.map(m => m[0])].map(title).join(" / "), () => trial(stage(), width, mode, async p => {
    await openScreen(p, screen);
    const root = await wholePanel(p, PANEL);
    const region = { root, tabs, tabsAt: bar, panelSpacing: true, content: "[data-choice-field=label],legend" };
    await focusMore(p);
    await inspect(p, screen);
    await home(p);
    await measured(p, screen, region, true);
    for (const name of tabs.slice(1)) {
      await press(p, visible(p, bar).filter({ hasText: new RegExp("^" + name + "$") }));
      await frame(p);
      const tab = visible(p, "[data-insp-entry]").first();
      const area = await wholePanel(p, "[data-insp-entry]");
      check(name + " settings", await visible(tab, "input, textarea, select, button, summary").count() > 0, true);
      await toTop(p, tab);
      await shoot(p, screen + "-" + name.toLowerCase().replace(" ", "-"));
      await measured(p, screen + " " + name, { root: area, tabs, tabsAt: bar });
    }
  }), limit);
}
