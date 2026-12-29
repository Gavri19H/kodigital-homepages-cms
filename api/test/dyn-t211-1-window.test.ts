// T211.1. Each case opens its own screen. All rules for one opening run together.
import { exactWait } from "./helpers/page-ready";
import { firstStep } from "./helpers/t127-progress-step";
import { openPlace } from "./helpers/quote-tabs";
import { describe } from "vitest";
import type { Tab as Page } from "./helpers/t39-stage";
import { breakIt, judge, labels, twice, type Region } from "./helpers/cms-design";
import { button, cellOf, frame, keep, shoot, type World, mark as markCell, openStart, showGrid, there, visible } from "./helpers/dyn-t142-page";
import {
  FAILED, NONE, SERVER_WORDS, WAIT, WIDTHS, added, answers, boxLook, boxText, close, differs, focusLook, lineLook, mark,
  onlyTheListScrolls, openPlan, openWindow, pictured, planted, pressPlus, read, rowsWhole, search, seen, styled, walk,
  where, windowLook, type Checks, type Gate, type Win
} from "./dyn-t225-page";
import { DEVICE, EVENT, addField, checkChip, chips, field, open, pick, plus, prepare, press, reload, reopen, save, searched, sendCalcs, trial, variable } from "./dyn-t211-page";

const WINDOW = "[data-t225-window]", CELL = "[data-t142-cell]", BOX = "[data-t225-box]";
const tabs: Region = { root: ".lg-qtabs", tabs: ["Screens", "Look", "Logic", "Data", "Launch"], tabsAt: ".lg-qgroups > [role=tab]" };
const rules = ["Funnel editor", "One place", "Words", "Look", "Controls", "Minimal", "Phone and computer"] as const;
const title = "Insert a value";
function look(w: Win) {
  const faults = windowLook(w).filter(f => !/^(no screen's name|the screen beside)/.test(f));
  if (w.preview) {
    if (!w.preview.labels.length) faults.push("Preview lacks a label " + JSON.stringify(w.preview.words));
    for (const label of w.preview.labels) faults.push(...differs(label.look, { size: 10.5, weight: "600" }).map(f => "Preview " + label.t + " " + f));
    faults.push(...differs(w.preview.list, { size: 11.5, weight: "400", corners: 7 }).map(f => "Preview choice " + f));
  }
  return faults;
}
async function header(p: Page) {
  const names = await visible(p, ".lg-editor-head :is(button, a, [role=button], summary)").evaluateAll(es =>
    es.map((e: any) => [e.innerText, e.getAttribute("aria-label"), e.title].filter(Boolean).join(" ")));
  const faults = (await judge(p, tabs)).filter(f => f.rule === "Funnel editor").map(f => f.says);
  for (const name of [/Back|‹/i, /Preview|▶/i, /Publish/i, /\bSave\b/i]) if (!names.some(n => name.test(n))) faults.push("Top bar lacks " + name + " in " + JSON.stringify(names));
  return faults;
}
async function unique(p: Page, root: string) {
  const sets = [await labels(p, root)];
  if (root === WINDOW) {
    const w = await read(p);
    sets.push(w.rows.map(r => r.name === "Months left" ? r.whole : r.name), w.groups.map(g => g.t), w.others.map(o => o.t));
  }
  return sets.flatMap(names => twice(names).map(f => f.says));
}
async function common(p: Page, root: string, key: string) {
  const out: string[] = [], r = (await p.locator(root).boundingBox())!, size = p.viewportSize()!;
  if (r.y < -1 || r.y + r.height > size.height + 1) out.push("Top and bottom " + JSON.stringify([r.y, r.y + r.height, size]));
  if (root === WINDOW) {
    const w = await read(p);
    if (!w.box) out.push("No Search values");
    if (key === "data-values" || key === "steps-values" || key === "data-values-preview") {
      if (w.rows[0]?.name !== "Nickname" || !/answers/i.test(w.rows[0]?.group ?? "")) out.push("First answer " + JSON.stringify(w.rows.slice(0, 1).map(x => [x.group, x.name])));
    } else if (key === "data-values-search") {
      const found = w.rows.map(x => x.name).sort();
      if (JSON.stringify(found) !== JSON.stringify(["Event total answered", EVENT])) out.push("Event total shows " + JSON.stringify(found));
    } else {
      const expected = key === "values-none" ? NONE : key === "data-values-wait" ? WAIT : FAILED;
      out.push(...lineLook(w, expected, expected === FAILED));
    }
    const clipped = await p.evaluate(`(() => {
      const out = [], win = document.querySelector('[data-t225-window]'), box = win.querySelector('[data-t225-box]');
      for (const e of win.querySelectorAll('[data-t225-box], [data-t225-row="0"], [role=alert]' + (${JSON.stringify(key)} === 'data-values-search' ? ',[data-t225-row="1"]' : ''))) {
        const r = e.getBoundingClientRect();
        if (box && box !== e && r.top < box.getBoundingClientRect().bottom - 1) out.push(e.innerText + ' above Search');
        for (let x = e.parentElement; x; x = x.parentElement) {
          const b = x.getBoundingClientRect();
          if ((x === win || getComputedStyle(x).overflowY !== 'visible') && (r.top < b.top - 1 || r.bottom > b.bottom + 1)) out.push(e.innerText + ' clipped at ' + b.bottom);
          if (x === win) break;
        }
      } return out;
    })()`) as string[];
    out.push(...clipped);
  } else if (key === "data-plan-field") {
    const text = await cellOf(p).innerText();
    for (const name of ["Event name", "Send as", "Field", "Source", "Variable", EVENT]) if (!text.includes(name)) out.push("Missing " + name + " in " + JSON.stringify(text));
  }
  return out;
}
async function toTop(p: Page, root: string) {
  await p.locator(root).evaluate((e: any) => {
    const w = globalThis as any;
    w.scrollTo(0, 0);
    for (let x = e; x; x = x.parentElement) x.scrollTop = 0;
    for (const x of e.querySelectorAll("*")) if (x.scrollTop) x.scrollTop = 0;
  });
  await frame(p);
}
async function design(p: Page, c: Checks, key: string, cell = false) {
  const width = p.viewportSize()!.width, root = cell ? CELL : WINDOW;
  if (cell) await markCell(p); else await mark(p);
  await toTop(p, root);
  await pictured(p, c, key);
  const region: Region = { root, fits: true, content: cell ? "[data-t142-name]" : "[data-t225-own]" };
  const base = await judge(p, region), win = cell ? null : await read(p);
  const anchor = cell ? CELL + " input[name=event]" : BOX;
  for (const rule of rules) {
    const name = "Design " + rule + " " + key + " " + width;
    await c.step(name, async () => {
      const check = (faults: string[]) => c.all(faults.map(f => name + ": " + f));
      if (rule === "Funnel editor") {
        check(await header(p));
        const put = `document.querySelector(".lg-qgroups > [role=tab]").insertAdjacentHTML("afterend", '<div data-t211-extra role=tab>Extra</div>')`;
        c.ok(name + " missed a sixth tab", await breakIt(p, tabs, rule, name + " sixth tab", put, 'document.querySelector("[data-t211-extra]").remove()'));
        return;
      }
      if (rule === "One place") {
        const again = () => unique(p, root);
        check(await again());
        await planted(p, c, rule, name + " doubled setting", ...added(anchor, "<div><label>Twin</label><label>Twin</label></div>"), again);
        return;
      }
      if (rule === "Minimal") {
        const again = () => common(p, root, key);
        check(await again());
        // The shared height check includes every row in the scrolling list.
        // Measure the dialog itself above, and the full local form for Save cell.
        if (cell) check(base.filter(f => f.rule === rule).map(f => f.says));
        await planted(p, c, rule, name + " window below screen", ...styled(root, { position: "fixed", top: "1500px", bottom: "auto", transform: "none" }), again);
        return;
      }
      const select = (items: typeof base) => items.filter(f => f.rule === rule || rule === "Words" && f.rule === "Clear")
        .map(f => f.says).filter(f => !(f.includes("cut") && win?.rows.some(r => r.cut && r.dots && r.title && f.includes(r.name))));
      check(select(base));
      const [what, html] = {
        Words: ["long label", '<label class="form-label" style="display:block!important">A label with five words</label>'],
        Look: ["wrong font", '<div style="font-family:serif!important">Other font</div>'],
        Controls: ["slider", '<input type="range" style="display:block!important">'],
        "Phone and computer": ["clipped words", '<div style="width:32px!important;overflow:hidden!important;white-space:nowrap!important">Words that are cut off</div>']
      }[rule];
      await planted(p, c, rule, name + " " + what, ...added(anchor, html!), async () => select(await judge(p, region)));
    });
  }
}

async function listOnly(p: Page, c: Checks) {
  const w = await seen(p, x => x.rows.some(r => r.name === "Nickname"), "answers after release");
  c.is("beside the list", w.others.map(o => o.t), []);
  c.ok("full list", w.rows.length > 20 && w.rows.some(r => r.name === DEVICE || r.name === "Device (mobile or desktop)"), w.rows.map(r => r.whole));
  return w.rows.map(r => r.whole);
}
async function failed(p: Page, c: Checks) {
  const w = await seen(p, x => x.found && !x.others.some(o => /loading/i.test(o.t)), "end of loading");
  c.all(lineLook(w, FAILED, true));
  const text = await p.locator("body").innerText();
  c.ok("server or browser words", !text.includes(SERVER_WORDS) && !/D1_ERROR|Unexpected|Failed to fetch|<html/.test(text), w.others.map(o => o.t));
  if (w.others.some(o => o.t === FAILED)) {
    const lines = await visible(p, '[role=alert]').filter({ hasText: FAILED }).evaluateAll(es => es.map((e: any) => {
      const range = e.ownerDocument.createRange();
      range.selectNodeContents(e);
      return new Set([...range.getClientRects()].filter(r => r.width > 1).map(r => Math.round(r.top))).size;
    }));
    c.is("one refusal line", lines, [1]);
  }
}

async function unanswered(p: Page, c: Checks, gate: Gate, pressButton: () => Promise<unknown>) {
  await pressButton();
  const started = Date.now();
  await seen(p, x => x.found && gate.asked() > 0, "the unanswered list request");
  c.is("first list request", gate.asked(), 1);
  await exactWait(p, Math.max(0, started + 10_000 - Date.now()));
  let state = await read(p);
  c.all(lineLook(state, WAIT));
  while (!state.others.some(o => o.t === FAILED) && Date.now() < started + 20_000) {
    await exactWait(p, Math.min(100, Math.max(0, started + 20_000 - Date.now())));
    state = await read(p);
  }
  const elapsed = Date.now() - started;
  c.ok("refusal within 20 seconds of opening", elapsed <= 20_000 && state.others.some(o => o.t === FAILED),
    { elapsed, lines: state.others.map(o => o.t), rows: state.rows.map(r => r.whole) });
  const faults = lineLook(state, FAILED, true);
  c.all(faults);
  if (faults.length) return false;
  await failed(p, c);
  await mark(p);
  return true;
}

for (const width of WIDTHS) describe(width + "px", () => {
  // dyn-t211-page also drives the separate names suite. Keep this route local.
  async function stepVariable(w: World) {
    await sendCalcs(w);
    await reload(w.p);
    const p = w.p;
    async function used(key: string) {
      const issue = await shoot(p, key);
      if (issue) keep("USED-" + key + "-" + width + ".md", issue);
    }
    await openPlace(p, "themes");
    await there("Themes", visible(p, '.lg-qpanel[data-panel="themes"]'));
    await frame(p);
    await used("themes");
    await visible(p, '.lg-qrow .lg-qtab[data-tab="templates"]').click();
    const root = visible(p, '.lg-qpanel[data-panel="templates"]');
    await (await there("Progress", visible(root, '[data-tplbox-pick="progress"]'))).click();
    await visible(root, "select[data-progress-list]").filter({
      has: p.locator("option", { hasText: /^Named steps$/ }),
    }).selectOption({label:"Named steps"});
    const { step } = await firstStep(p);
    const add = await there("+ Variable under Name", plus(step));
    await add.scrollIntoViewIfNeeded();
    await frame(p);
    await used("steps-progress");
    return add;
  }
  for (const place of ["PLAN", "STEPS"] as const) trial(width, "T211.1 row 1 " + place + " window, scroll, search", async (w, c) => {
    const { p } = w, list = await open(place === "STEPS" ? await stepVariable(w) : await prepare(w, place, c));
    await mark(p);
    c.all([...look(list), ...rowsWhole(list), ...boxLook(list, false), ...focusLook(list, "box")]);
    c.is("spoken title", await p.getByRole("dialog", { name: title, exact: true }).count(), 1);
    c.ok("Search values", await search(p).getAttribute("placeholder") === "Search values" || await p.getByRole("textbox", { name: "Search values" }).count() === 1, await search(p).evaluate((e: any) => e.outerHTML));
    await design(p, c, place === "PLAN" ? "data-values" : "steps-values");
    await search(p).focus();
    await planted(p, c, "Look", place + " " + width + " search with glow", ...styled(BOX, { "box-shadow": "0 0 4px 4px red" }),
      async () => focusLook(await read(p), "box"));
    if (list.rows.length) await planted(p, c, "Look", place + " " + width + " square value", ...styled('[data-t225-row="0"]', { "border-radius": "0px" }),
      async () => look(await read(p)));
    await search(p).blur();
    c.all(boxLook(await read(p), true));
    c.all(await onlyTheListScrolls(p, !!list.preview));
    if (place === "PLAN") {
      await searched(p, "event total");
      await design(p, c, "data-values-search");
    }
    const none = await searched(p, "zzz");
    c.all(lineLook(none, NONE));
    if (place === "PLAN") await design(p, c, "values-none");
  }, place === "PLAN");

  for (const how of ["held", "refused", "unreadable", "lost"] as const) trial(width, "T211.1 row 2 " + how, async (w, c) => {
    const { p } = w, add = await prepare(w, "PLAN"), before = await field(p);
    const g = await answers(w.stage, p, how);
    try {
      await press(add);
      const first = await seen(p, x => x.found && g.asked() > 0, "the list request");
      if (how === "held") {
        const start = Date.now();
        c.all(lineLook(first, WAIT));
        await design(p, c, "data-values-wait");
        await exactWait(p, Math.max(0, 3000 - (Date.now() - start)));
        c.all(lineLook(await read(p), WAIT));
        await g.free();
      } else {
        await failed(p, c);
        if (how === "lost") c.ok("answer cut mid-body", await g.cut() > 0);
        if (how === "refused") {
          await design(p, c, "data-values-failed");
          if ((await read(p)).others.some(o => o.t === FAILED && o.role === "alert"))
            await planted(p, c, "Look", "data-values-failed " + width + " refusal on red", ...styled(WINDOW + " [role=alert]", { "background-color": "red" }),
              async () => lineLook(await read(p), FAILED, true));
        }
        await close(p);
        c.is("after failure", await field(p), before);
        await g.free();
        await press(variable(p));
      }
      await listOnly(p, c);
      await close(p);
      c.is("field unchanged", await field(p), before);
    } finally { g.shut(); }
  });

  trial(width, "T211.1 row 2 unanswered list times out and can be reopened", async (w, c) => {
    const { p } = w, add = await prepare(w, "PLAN"), before = await field(p);
    const gate = await answers(w.stage, p, "held");
    try {
      if (!await unanswered(p, c, gate, () => press(add))) return;
      const status = await visible(p, WINDOW + " [role=alert]").elementHandle();
      if (!status) throw new Error("Timeout alert disappeared before the Loading… check");
      try {
        await status.evaluate((e: any, text) => { e.textContent = text; }, WAIT);
        await frame(p);
        const broken = await read(p);
        c.ok("timeout check rejects Loading… in the alert", broken.others.some(o => o.t === WAIT) &&
          lineLook(broken, FAILED, true).length > 0, broken.others.map(o => o.t));
      } finally {
        await status.evaluate((e: any, text) => { e.textContent = text; }, FAILED);
      }
      await close(p);
      c.is("field unchanged after timeout", await field(p), before);

      await gate.free();
      await press(variable(p));
      const rows = await listOnly(p, c);
      c.is("list asked for again", gate.asked(), 2);
      c.is("one row per value", rows, [...new Set(rows)]);
      await close(p);
      c.is("field unchanged after reopening", await field(p), before);
    } finally { gate.shut(); }
  }, false, 60_000);

  trial(width, "T211.1 row 2 section editor, unanswered list", async ({ stage }, c) => {
    const p = await openPlan(stage, await walk(stage), width);
    try {
      const before = await boxText(p);
      c.is("Text before opening", before, "Own words");
      const gate = await answers(stage, p, "held");
      try {
        const ready = await unanswered(p, c, gate, () => pressPlus(p));
        if (ready) await toTop(p, WINDOW);
        await pictured(p, c, "section-values-failed");
        if (!ready) return;
        c.all(where(await read(p)));
        c.all(await common(p, WINDOW, "section-values-failed"));
        const issues = await judge(p, { root: WINDOW, fits: true });
        c.all(issues.filter(f => f.rule === "Phone and computer" || f.rule === "Minimal").map(f => f.says));
        const cover = await visible(p, WINDOW + " [role=alert]").evaluate((e: any) => {
          const d = e.ownerDocument, text = d.createRange();
          text.selectNodeContents(e);
          const r = text.getBoundingClientRect();
          for (const y of [r.top + 1, (r.top + r.bottom) / 2, r.bottom - 1]) {
            for (let x = r.left + 1; x < r.right; x++) {
              const hit = d.elementFromPoint(x, y);
              if (!e.contains(hit)) return { x, y, coveredBy: hit?.outerHTML.slice(0, 100) ?? "outside screen" };
            }
          }
          return null;
        });
        c.is("timeout alert fully visible", cover, null);
        await close(p);
        c.is("Text unchanged after timeout", await boxText(p), before);
        await gate.free();
        const list = await openWindow(p);
        c.is("list asked for again", gate.asked(), 2);
        c.is("beside the reopened list", list.others.map(o => o.t), []);
        await close(p);
        c.is("Text unchanged after reopening", await boxText(p), before);
      } finally { gate.shut(); }
    } finally { await p.close(); }
  }, false, 90_000);

  trial(width, "T211.1 row 2 saved Device type survives both closes", async (w, c) => {
    const { p } = w;
    await pick(p, DEVICE, await open(await prepare(w, "PLAN")));
    await save(w, c, "ready:device_type");
    await reopen(p);
    await checkChip(p, c, "before refusal", DEVICE);
    const g = await answers(w.stage, p, "refused");
    await press(variable(p));
    await failed(p, c);
    c.ok("asked after Start opened", g.asked() > 0);
    await close(p);
    await checkChip(p, c, "after refusal", DEVICE);
    await g.free();
    await press(variable(p));
    await listOnly(p, c);
    const over = await read(p);
    c.ok("Preview over stored Device type", !!over.preview, over.others.map(o => o.t));
    await design(p, c, "data-values-preview");
    if (over.preview) {
      c.all(look(over));
      c.all(await onlyTheListScrolls(p, true));
    }
    await close(p);
    await checkChip(p, c, "after recovery", DEVICE);
  });

  // Save cell only edits the local draft and closes the event. Server answers, conflicts
  // and typing during a PUT belong to the separate table Save (used, covered by T142).
  trial(width, "T211.1 row 1 Design opened event and local draft", async (w, c) => {
    const { p } = w;
    await sendCalcs(w); await reload(p); await showGrid(p); await openStart(p);
    await design(p, c, "data-plan-empty", true);
    const add = await addField(p);
    await design(p, c, "data-plan-typed", true);
    await pick(p, EVENT, await open(add));
    await design(p, c, "data-plan-field", true);
    await checkChip(p, c, "Event total time", EVENT);
    const weight = async () => (await chips(p)).filter(m => m.weight !== "600").map(m => m.text + " at " + m.weight);
    c.all(await weight());
    const badge = visible(cellOf(p), '[aria-label="Inserted variables"] span').first();
    if (await badge.count()) {
      await badge.evaluate((e: any) => e.setAttribute("data-t211-badge", ""));
      await planted(p, c, "Look", "data-plan-field " + width + " light variable mark", ...styled("[data-t211-badge]", { "font-weight": "300" }), weight);
    }
    await visible(cellOf(p), "input[name=event]").fill("");
    await button(cellOf(p), /^\s*Save cell\s*$/).click();
    await there("blank event name refusal", visible(cellOf(p), "[role=alert]").filter({ hasText: /event name/i }));
    await design(p, c, "data-plan-refused", true);
  });
});
