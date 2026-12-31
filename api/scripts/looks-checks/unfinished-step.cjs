#!/usr/bin/env node
// Check 5: for every row of the editor's catalogue with a second step (a menu, a window, a picker, a button that opens a
// box): open it, leave it by Escape, by a click beside, by another row, or leave it open; each way has a Save of its own.
// The value stays what it was, an unfinished step never counts as saved, and Escape closes what has to close. How to run: README.md. The walker
// (rows, editor, output) and the share (result file, going on, limits of time, a dead browser) are shown-saved-page.cjs.
const { isDeepStrictEqual: same } = require("node:util");
const fs = require("node:fs"), path = require("node:path");
const W = require("./shown-saved-page.cjs");
const WAYS = ["Escape", "click beside", "another row", "left open"], HALF = "#12";
// How much slower GitHub's machines are stands in github-limits.ts. The longer limit holds everywhere: a wait ends as soon as its thing is there.
const SLOWER = Number(/SLOWER = (\d+)/.exec(fs.readFileSync(path.join(__dirname, "../../test/github-limits.ts"), "utf8"))[1]), LIMIT = 5000 * SLOWER;
// A Mac draws an open list itself, out of a test's reach; elsewhere Chromium draws it, and closing it keeps the choice the arrow stands on.
const HERE = { mac: process.platform === "darwin", most: 355e3 }; // most: when a row counts as hanging, just under the walker's 6 minutes
const JUMPS = "at the press the page scrolls it out of the window";
const COVERS = "not tried, the window covers Save";
const one = v => String(v).replace(/\s+/g, " ").trim(), why = e => one(e?.message ?? e).slice(0, 220);

/** Runs in the page once per load: what is open, and where a person can click. */
function eyes() {
  if (window.unfinishedStep) return;
  const LAYER = "dialog[open], [role=dialog], [role=menu], [role=listbox], [popover], [data-colour-menu]", PRESS = "a, button, input, select, textarea, label, summary, iframe, [role=button], [tabindex], [draggable=true], [data-outline-row]";
  const see = e => e.checkVisibility({ checkVisibilityCSS: true, checkOpacity: true }) && e.getBoundingClientRect().width > 1;
  const layers = () => [...document.querySelectorAll(LAYER)].filter(see);
  const mark = () => document.querySelector("[data-step-checked]"), row = () => document.querySelector("[data-step-row]");
  let before = [];
  const fresh = () => layers().filter(l => !before.includes(l));
  const hit = (x, y) => document.elementFromPoint(x, y);
  const opened = () => { const e = mark(); return !!e && (e.matches(":open") || e.getAttribute("aria-expanded") === "true" || fresh().length > 0); };
  window.unfinishedStep = {
    /** Known by kind, name and place among its likes: an opened step can add fields to the row. */
    steps(e) {
      const seen = {};
      return [...e.querySelectorAll("select, input[type=color], input[type=file], button")]
        .filter(x => see(x) && !x.disabled && x.getAttribute("aria-pressed") !== "true" && !x.matches("[data-look-desktop]") && !/^reset\b/i.test(x.getAttribute("aria-label") || x.textContent.trim()) && !x.closest("dialog, [role=dialog]"))
        .map(x => {
          const name = (x.getAttribute("aria-label") || x.textContent).replace(/\s+/g, " ").trim().slice(0, 40) || x.type;
          const kind = x.matches("select") ? "menu" : x.matches("[type=color]") ? "picker" : x.matches("[type=file]") ? "file" : x.matches("[aria-haspopup]") ? "window" : x.matches("[aria-expanded]") ? "palette" : x.matches("[aria-pressed]") ? "press" : "button";
          const key = kind + " " + name; seen[key] = (seen[key] ?? -1) + 1; return { x, kind, name, nth: seen[key] };
        });
    },
    /** A window over the page that is still open. */
    window: () => fresh().some(l => l.matches("dialog, [role=dialog]")),
    /** What Escape has to close: windows, menus, lists. A palette is a fold in the row. */
    stays: () => fresh().some(l => !l.matches("[data-colour-menu]")),
    /** The boxes a person can type in, in this row, and how many of them hold something. */
    boxes(e) { const all = [...e.querySelectorAll("input:not([type]), input[type=text], input[type=number], textarea")].filter(see); return { all: all.length, full: all.filter(b => b.value).length }; },
    /** The marked step stands outside the window. */
    away() { const r = mark()?.getBoundingClientRect(); return !!r && (r.bottom <= 0 || r.top >= innerHeight || r.right <= 0 || r.left >= innerWidth); },
    opened, remember() { before = layers(); },
    /** A box inside the open step where a person can type something half. */
    half() {
      const body = mark()?.getAttribute("aria-expanded") === "true" ? [mark().parentElement] : [];
      const box = [...fresh(), ...body].flatMap(l => [...l.querySelectorAll("input:not([type]), input[type=text], input[type=search], textarea")]).find(b => see(b) && !b.readOnly && !b.disabled);
      box?.focus(); box?.select?.(); return !!box;
    },
    /** A point on nothing: in the panel first, then anywhere. A window's own ground counts, its content doesn't. */
    beside() {
      const side = document.querySelector(".studio-cell-inspector")?.getBoundingClientRect(), all = { left: 0, top: 0, right: innerWidth, bottom: innerHeight };
      const inside = (x, y) => fresh().some(l => { const c = l.matches("dialog") || !l.firstElementChild || l.children.length > 1 ? l : l.firstElementChild, r = c.getBoundingClientRect(); return x >= r.left - 2 && x <= r.right + 2 && y >= r.top - 2 && y <= r.bottom + 2; });
      for (const r of [side, all]) if (r) for (let y = Math.max(r.top, 0) + 5; y < Math.min(r.bottom, innerHeight); y += 9) for (let x = Math.max(r.left, 0) + 4; x < Math.min(r.right, innerWidth); x += 11) {
        const e = hit(x, y); if (e && !inside(x, y) && !row()?.contains(e) && !e.closest(PRESS)) return { x, y };
      }
      return null;
    },
    /** The nearest box of another row; a click there only puts the cursor in it. */
    other() {
      const mine = row(), from = mine.getBoundingClientRect().top;
      const boxes = [...document.querySelectorAll(".studio-cell-inspector :is([data-insp-control], [data-look-key], [data-look-preset])")].filter(r => !r.contains(mine) && !mine.contains(r))
        .flatMap(r => [...r.querySelectorAll("input:not([type]), input[type=text], input[type=number], textarea")]).filter(b => see(b) && !b.disabled && !fresh().some(l => l.contains(b)))
        .sort((a, b) => Math.abs(a.getBoundingClientRect().top - from) - Math.abs(b.getBoundingClientRect().top - from));
      for (const b of boxes) {
        b.scrollIntoView({ block: "nearest" }); const r = b.getBoundingClientRect(), x = r.left + r.width / 2, y = r.top + r.height / 2, e = hit(x, y);
        // Under a window that covers the page the click lands on the window's ground, as a person's would.
        if (e && (e === b || (!fresh().some(l => l !== e && l.contains(e)) && !row().contains(e) && fresh().some(l => l === e)))) return { x, y };
      }
      // No box in sight: the words above another row.
      for (const l of [...document.querySelectorAll(".studio-cell-inspector :is([data-insp-control], [data-look-key]) :is(.form-label, legend)")].filter(l => see(l) && !mine.contains(l) && !l.closest("label")?.control?.matches("[type=checkbox], [type=radio]"))) {
        const r = l.getBoundingClientRect(), x = r.left + 6, y = r.top + r.height / 2; if (hit(x, y) === l) return { x, y };
      }
      return null;
    },
  };
}

/** The row's second steps as they stand on the page: menus, pickers, windows, folds with a button, and buttons that don't say.
 *  Reset is no second step: check 4 presses it. */
const stepsOf = async h => { await h.walk.p.evaluate(eyes); return h.box.evaluate(e => window.unfinishedStep.steps(e).map(({ kind, name, nth }) => ({ kind, name, nth }))); };

/** Gives an empty row a value first, else a wipe couldn't be seen. Tells whether it did. */
async function fill(h, steps) {
  if (Object.keys(W.storedOf(h)).length) return false;
  const p = h.walk.p, list = h.box.locator("select:visible:enabled").first(), box = h.box.locator("input:is([type=text], [type=number], :not([type])):visible:enabled:not([readonly]), textarea:visible:enabled:not([readonly])").first();
  if (await list.count()) {
    const value = await list.evaluate(s => [...s.options].find(o => o.value && !o.disabled && !o.selected && !/custom|kept|off.theme/i.test(o.value + o.text))?.value);
    if (value !== undefined) await list.selectOption(value);
    // A unit alone is no value yet: its number comes with it.
    if (await list.getAttribute("aria-label") === "Unit" && await box.count() && !await box.inputValue()) { await box.fill("12"); await box.press("Tab"); }
  } else if (await box.count()) {
    await box.fill(await box.evaluate(b => b.type === "number" ? String(Math.max(Number(b.min) || 0, 12)) : "Kept words")); await box.press("Tab");
  } else {
    // A button that opens a box is a step, no value.
    const opens = steps.filter(s => s.kind === "press").map(s => s.name), chips = h.box.locator("button[aria-pressed=false]:not([data-look-desktop]):visible:enabled");
    for (const chip of await chips.all()) if (!opens.includes(one(await chip.getAttribute("aria-label") || await chip.innerText()).slice(0, 40))) { await chip.click(); return true; }
    // Every button opens a box: the last one gets a number, so the ones before it can be tried from a kept value.
    if (opens.length) {
      await h.box.locator("button[aria-pressed=false]:not([data-look-desktop]):visible:enabled").filter({ hasText: opens.at(-1) }).last().click();
      await box.fill(await box.evaluate(b => String(Math.min(Number(b.max) || 12, Math.max(Number(b.min) || 0, 12))))); await box.press("Tab");
    }
  }
  return true;
}
const content = h => h.walk.kit.shared.stored(h.walk.s, h.place.id);
/** The first place where two stored sections differ. */
function differs(a, b, at = "") {
  if (same(a, b)) return "";
  if (!a || !b || typeof a !== "object" || typeof b !== "object") return `${at || "section"}: ${JSON.stringify(a) ?? "nothing"} became ${JSON.stringify(b) ?? "nothing"}`;
  for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) { const d = differs(a[k], b[k], at ? `${at}.${k}` : k); if (d) return d; }
  return at;
}
/** Marks the step on the page of now, and gives its locator. */
async function find(h, step) {
  const p = h.walk.p; await p.evaluate(eyes);
  if (!await h.box.isVisible().catch(() => false)) await W.showRow(h);
  const there = await h.box.evaluate((e, want) => {
    document.querySelectorAll("[data-step-row], [data-step-checked]").forEach(x => { x.removeAttribute("data-step-row"); x.removeAttribute("data-step-checked"); });
    const it = window.unfinishedStep.steps(e).find(s => s.kind === want.kind && s.name === want.name && s.nth === want.nth);
    e.setAttribute("data-step-row", ""); it?.x.setAttribute("data-step-checked", ""); return !!it;
  }, step);
  if (!there) throw Error("the step is no longer in the row");
  return p.locator("[data-step-checked]");
}
const isOpen = p => p.evaluate(() => window.unfinishedStep?.opened() ?? false);
/** Waits for something that may never come. Counts the page's own frames, so a slow machine gets more time by itself. */
async function within(p, frames, ask) {
  for (let i = 0; ; i += 3) {
    if (await ask()) return true;
    if (i >= frames) return false;
    await p.evaluate(() => new Promise(go => { let n = 3; const next = () => n-- ? requestAnimationFrame(next) : go(); next(); }));
  }
}
const boxes = h => h.box.evaluate(e => window.unfinishedStep?.boxes(e) ?? { all: 0, full: 0 });
async function open(h, step) {
  const p = h.walk.p, it = await find(h, step); await it.scrollIntoViewIfNeeded(); await p.evaluate(() => window.unfinishedStep.remember());
  if (await isOpen(p)) return true;
  if (step.kind === "file") { const asked = p.waitForEvent("filechooser", { timeout: LIMIT }); await it.click(); await asked; return true; }
  const had = await boxes(h); await it.click();
  if (step.kind === "press") return within(p, 12, async () => { const now = await boxes(h); return now.all > had.all || now.full < had.full; }); // a box comes, or the number goes out of it
  if (step.kind === "button") return within(p, 45, () => isOpen(p));
  const wait = ask => p.waitForFunction(ask, null, { timeout: LIMIT }).then(() => true, e => { if (/Timeout/.test(e.message)) return false; throw e; });
  if (step.kind !== "menu") return wait(() => window.unfinishedStep?.opened());
  // The editor's canvas may scroll the page when a list gets the cursor or opens. Where Chromium draws the list itself (all but the Mac) it closes
  // one that goes out of the window. Then the list is pressed in a window as high as the page, where nothing goes out; a line tells the jump.
  step.moved = false;
  if (!await wait(() => window.unfinishedStep?.opened() || window.unfinishedStep?.away())) return false;
  await within(p, 12, () => false); // the jump comes a frame or two after the press, and the list closes after it
  step.moved = await p.evaluate(() => window.unfinishedStep.away());
  if (await isOpen(p) || !step.moved) return isOpen(p);
  await p.setViewportSize({ width: p.viewportSize().width, height: await p.evaluate(() => Math.min(6000, Math.max(innerHeight, document.body.scrollHeight, document.documentElement.scrollHeight))) });
  await within(p, 12, () => false); await it.scrollIntoViewIfNeeded(); await it.click();
  if (!await wait(() => window.unfinishedStep?.opened())) return false;
  await within(p, 12, () => false); return isOpen(p);
}
/** Does something half in the open step, then leaves it. Gives { none } when this way doesn't exist here, { deaf } when Escape
 *  doesn't close what has to close, { note } for what stays open and may, { aside } for what is only told. */
async function leave(h, step, way) {
  const p = h.walk.p;
  // Off the Mac an arrow in an open list is a finished choice, not half of one: there the list is only opened.
  if (step.kind === "menu") { if (HERE.mac) await p.keyboard.press("ArrowDown"); }
  // A button that opened a box: the half step is the box still empty. A number in it would be a value, not half of one.
  else if (!["picker", "file", "press"].includes(step.kind) && await p.evaluate(() => window.unfinishedStep.half())) await p.keyboard.type(HALF);
  if (way === "Escape") {
    await p.keyboard.press("Escape");
    if (["menu", "picker"].includes(step.kind)) {
      const shut = () => within(p, 30, () => p.evaluate(() => !document.querySelector("[data-step-checked]:open")));
      if (await shut()) return {};
      if (!HERE.mac) return { deaf: true };
      // The Mac draws a list's menu itself and a test's keyboard doesn't reach it. Taking the cursor off closes it, picking nothing.
      await p.locator("[data-step-checked]").evaluate(e => e.blur()); const own = step.kind === "menu" ? "list" : "picker";
      return await shut() ? { aside: `the ${own}'s Escape was not tried: on a Mac a test's keyboard doesn't reach it, so the cursor was taken off it` } : { none: `the browser's own ${own} doesn't close on Escape` };
    }
    if (step.kind === "file") return {};
    if (!await within(p, 45, () => p.evaluate(() => !window.unfinishedStep?.stays()))) return { deaf: true };
    if (step.kind === "palette" && await isOpen(p)) return { note: "the palette stays open after Escape; Save is pressed with it open" };
  }
  else if (way !== "left open") {
    const spot = await p.evaluate(w => window.unfinishedStep[w === "another row" ? "other" : "beside"](), way);
    if (!spot) return { none: way === "another row" ? "no other row with a box can be reached while it is open" : "no free place beside it" };
    await p.mouse.click(spot.x, spot.y);
    if (step.kind !== "file" && !await within(p, 6, () => p.evaluate(() => !window.unfinishedStep?.window()))) return { none: "the window stays open, so this doesn't leave it" };
  }
  return {};
}
/** Another change, made before the step: only then is there something to save, and Save really sends the section. */
let names = 0;
const change = h => h.walk.p.locator("#lg-section-name").fill(`Checked, change ${++names}`);
/** Save as a person does it: "" when it went, "covered" under a window, else the words of the refusal,
 *  the server's or the editor's own: then Save never sent anything. */
async function save(h) {
  const p = h.walk.p, button = p.locator("#lg-section-save");
  await button.scrollIntoViewIfNeeded();
  const over = await button.evaluate(b => {
    const r = b.getBoundingClientRect(), e = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    return !e ? "it is out of sight" : b.contains(e) || e.contains(b) ? "" : e.closest("dialog, [role=dialog]") ? "window" : e.outerHTML.slice(0, 80);
  });
  if (over === "window") return "covered";
  if (over) throw Error("Save can't be pressed: " + over);
  let sent = false; const hears = r => { sent ||= r.method() === "PATCH"; }; p.on("request", hears);
  try { await h.walk.kit.shared.saveSection(p); return ""; }
  catch (e) {
    const no = /saw 4\d\d .*/.exec(one(e?.message ?? e)); if (no) return no[0].slice(0, 200);
    if (sent || !await alive(h.walk)) throw e;
    return `the editor blocks Save and sends nothing; it says "${await says(p)}"`;
  } finally { p.off("request", hears); }
}
const says = async p => one((await p.locator("[data-insp-save-status]:visible, #lg-section-error:visible, .studio-cell-inspector [role=alert]:visible").allInnerTexts()).join(" "));
/** Does the page still answer? */
async function alive(walk) {
  let clock; const late = new Promise(no => { clock = setTimeout(no, LIMIT, false); });
  try { return await Promise.race([walk.p.evaluate(() => true).catch(() => false), late]); } finally { clearTimeout(clock); }
}

/** One row at one width. A row that can't be brought to its end throws: the sweep writes it down as lost. */
async function checkRow(walk, row, report) {
  const { p, kit, width } = walk, h = await W.openRow(walk, row);
  if (h.why) { if (/Timeout \d+ms/.test(h.why)) throw Error(h.why); return report.not(row, width, h.why); }
  let base = content(h), first, fresh = true, bad = false, done = 0, broken = "", last = "";
  const shut = [], went = new Map(); // the steps that never opened; and the ways that were right, by step
  const named = (step, way) => `${step.kind} "${step.name}", ${way}`;
  /** The kept value again, on a page that knows nothing of the step before. */
  const again = async () => { if (!same(content(h), base)) await walk.s.send("PATCH", `/sections/${h.place.id}`, { content_json: JSON.stringify(base) }); await W.reopen(h); fresh = true; last = ""; };
  // A pressed-or-not button is a second step when the press opens a box; the others pick their value at once.
  const steps = []; let pressed = false;
  for (const step of await stepsOf(h)) {
    // Presses that open nothing share a page: nothing is saved here. After one that opens a box the page is new.
    if (step.kind === "press") {
      const opens = await open(h, step).catch(async e => { if (!await alive(walk)) throw e; await again(); return open(h, step); });
      pressed = !opens; if (!opens) continue; await again();
    }
    steps.push(step);
  }
  if (pressed) await again();
  if (!steps.length) return report.not(row, width, "has no second step");
  try {
    if (await fill(h, steps)) { await change(h); await kit.shared.saveSection(p); base = content(h); await again(); }
    first = await W.shown(h);
  } catch (e) { if (!await alive(walk)) throw e; throw Error("no value could be saved before the step: " + why(e)); }
  const empty = !Object.keys(W.storedOf(h)).length;
  if (empty) report.not(row, width, "the row holds nothing, so only a value that comes in can be seen, not one that goes", "value");
  // The pressed button of the kept value opens nothing more.
  const now = (await stepsOf(h)).map(s => `${s.kind} ${s.name} ${s.nth}`), kept = steps.filter(s => s.kind === "press" && !now.includes(`${s.kind} ${s.name} ${s.nth}`));
  for (const step of kept) report.not(row, width, "it holds the kept value, so a press on it opens nothing", `${step.kind} "${step.name}"`);
  /** One step left in one way, then its own Save and its own comparison. Gives the fault, or what else came of it. */
  async function leftBy(step, way) {
    const size = p.viewportSize();
    try { return await leftIn(step, way); }
    finally { if (!same(p.viewportSize(), size)) await p.setViewportSize(size).catch(() => {}); } // open() may have made the window higher
  }
  async function leftIn(step, way) {
    await change(h); if (!await open(h, step)) return { shut: true };
    if (step.moved) report.not(row, width, JUMPS, named(step, way));
    const left = await leave(h, step, way);
    if (left.none) return left;
    if (left.deaf) return { fault: "Escape doesn't close it", said: await says(p), now: await W.shown(h) };
    const no = await save(h), wiped = differs(base, content(h));
    if (no === "covered" && !wiped) return { ...left, covered: true };
    if (!await h.box.isVisible().catch(() => false)) await W.showRow(h);
    const now = await W.shown(h), half = !now.refused && W.says(now) !== W.says(first);
    // The same Save goes through without the step, so a refusal is the step's doing.
    const fault = no && no !== "covered" ? `the unfinished step makes Save fail: ${no}` : wiped ? `Save changed the value: ${wiped}`.slice(0, 260) : half ? "the row shows the unfinished step as saved" : "";
    return { ...left, fault, now, said: await says(p), judged: true };
  }
  for (const step of steps.filter(s => !kept.includes(s))) for (const way of WAYS) {
    try {
      let got = await leftBy(step, way), after = "";
      if (got.fault && !fresh) {
        // The page was shared with the way before: alone, on a new page, it shows whose fault it is.
        const before = last, stored = W.storedOf(h); await again(); const own = await leftBy(step, way);
        if (own.fault) got = own; else after = ` (only after "${before}" on the same page; it stored ${JSON.stringify(stored)})`;
      }
      if (got.shut) {
        if (step.kind === "button") report.not(row, width, "a press opens nothing, so it is no second step", `${step.kind} "${step.name}"`);
        else { shut.push(`${step.kind} "${step.name}"`); report.not(row, width, "it doesn't open", named(step, way)); }
        await again(); break;
      }
      for (const words of [got.none, got.note, got.aside]) if (words) report.not(row, width, words, named(step, way));
      if (got.covered) report.not(row, width, COVERS, named(step, way));
      if (got.judged) { done++; if (!got.fault) went.set(step, [...went.get(step) ?? [], way]); if (!got.fault) report.saw(named(step, way), { shown: W.says(got.now), stored: W.storedOf(h) }); }
      if (got.fault) { bad = true; report.wrong(row, width, named(step, way), { shown: `${W.says(got.now)} (was ${W.says(first)})`, stored: W.storedOf(h), page: `not asked; the editor says "${got.said}"`, why: got.fault + after }); }
      // The page goes on to the next way only when this one left nothing behind.
      if (got.judged && !got.fault && !got.note && step.kind !== "press" && way !== "left open" && !await isOpen(p)) { fresh = false; last = named(step, way); } else await again();
    } catch (e) {
      if (!await alive(walk)) throw e;
      broken ||= `${named(step, way)}: ${why(e)}`; report.not(row, width, "the step can't be finished: " + why(e), named(step, way)); await again();
    }
  }
  // A row is right only when it held a value and every one of its steps opened and ran to the end.
  if (bad) report.row(true);
  else if (broken) throw Error("not all of its steps could be finished: " + broken);
  else if (shut.length) {
    // Never right: a step nobody saw open. The line tells what was judged and what wasn't.
    const fine = [...went].map(([s, ways]) => `${s.kind} "${s.name}" (${ways.join(", ")})`).join("; ") || "none";
    report.not(row, width, `a step doesn't open: ${shut.join("; ")}; right: ${fine}`);
  }
  else if (!done) report.not(row, width, steps.every(s => s.kind === "button") ? "has no second step" : "none of its steps could be checked");
  else if (empty) report.not(row, width, "stayed empty"); else report.row(false);
}

const found = new Map(), covered = new Set(); // by row and width: the faults of a row that then died, and the rows with a window over Save
/** What the sweep runs for a row: check 5's own limits, and a page that no longer answers counts as a dead browser.
 *  A row that is lost takes the faults found before with it, from both of its tries, into its LOST line. */
async function check(walk, row, say) {
  walk.p.setDefaultTimeout(LIMIT);
  const key = `${row.id}@${walk.width}`, was = walk.asked ??= walk.dead; let end = "", clock;
  const faults = () => {
    const all = found.get(key) ?? new Set(); found.set(key, all);
    for (const f of say.finds) if (!f.note) all.add(` // WRONG before that: ${f.step}: ${f.why}, shown ${f.shown}, stored ${JSON.stringify(f.stored)}`);
    return [...all].join("");
  };
  walk.dead = () => { const dead = end || was(); return dead && dead + faults(); };
  const gone = async () => { if (walk.dead() || await alive(walk)) return false; end = "no answer from the page"; return true; };
  // The row's end comes a moment before the sweep's own, which would drop what was found.
  const late = new Promise(go => { clock = setTimeout(go, HERE.most, true); });
  try {
    if (await Promise.race([checkRow(walk, row, say), late])) { end = `no end after ${(HERE.most / 60e3).toFixed(1)} minutes`; return; }
    if (await gone() || walk.dead()) return;
    if (say.finds.some(f => f.note === COVERS)) covered.add(key);
  } catch (e) {
    if (await gone() || walk.dead()) throw e;
    if (!say.finds.some(f => !f.note)) { if (found.get(key)?.size) end = why(e); throw e; }
    // A fault found before the row came to a halt stays a fault.
    say.not(row, walk.width, "the row came to a halt: " + why(e), "rest"); say.row(true);
  } finally { clearTimeout(clock); }
}

/** The rows whose window covers Save: out of the result files, where also an earlier start or another share left them. */
function coveredRows(args) {
  const files = args.out ? [args.out] : args.join ? fs.readdirSync(args.join, { recursive: true }).filter(f => f.endsWith(".tsv")).map(f => path.join(args.join, f)) : [];
  if (!files.length) return covered.size;
  const rows = new Map(); // the last line of a row counts
  for (const f of files) for (const line of fs.readFileSync(f, "utf8").split("\n")) { const c = line.split("\t"); if (c.length === 9) rows.set(`${c[1]}@${c[2]}`, c[8].includes(COVERS)); }
  return [...rows.values()].filter(Boolean).length;
}
/** The walker's sweep; its COUNT line also gets the number of rows whose window covers Save. */
async function run(args) {
  const log = console.log; covered.clear(); found.clear();
  if (!args.count) console.log = (l, ...more) => log(typeof l === "string" && l.startsWith("COUNT |") ? l.replace(/^.*/, c => `${c} | left open not tried ${coveredRows(args)}`) : l, ...more);
  try { return await W.sweep(args, { name: "check 5", check }); } finally { console.log = log; }
}
module.exports = { check, checkRow, run, stepsOf, fill, find, LIMIT, HERE };
if (require.main === module) Promise.resolve().then(() => run(W.readArgs())).then(code => process.exit(code), e => { console.error("STOPPED | " + why(e)); process.exit(2); });
