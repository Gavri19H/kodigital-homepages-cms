// T123. The cases use the saved copies. Browser and storage adapters are below the cases.
import type { Route, Request as BrowserRequest } from "playwright";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { breakIt, judge, noteBreak, picture, twice, type Finding, type Region } from "./helpers/cms-design";
import { API, EDITOR, openStage, button, seen, words, next, type Locator, type Obj, type Page, type Stage, type Tab } from "./helpers/t39-stage";
import { openPart } from "./helpers/t41-stage";

const tabs = ["Screens", "Look", "Logic", "Data", "Launch"];
const filters = ["All", "Answers", "Calculations", "Timers", "Ready-made"];
const refusal = "Not saved. Try again.", unsure = "Save not confirmed. Try again.";
const conflict = "Changed in another window. Copy your change, reload, then save again.";
const tooLong = "Example too long. Use 200 letters at most.", unloaded = "Not loaded. Reload the page.";
const secret = "Z".repeat(200), limit = "N".repeat(200);
const common = {
  "logic-values": ["Name", "Kind", "Example"],
  "values-answers": ["Sample value"],
  "values-insert": ["Search values", "Earlier answers"],
  "values-ready": ["Example"],
  "values-calc": ["Calculation name", "Kind", "Example", "Value"],
  "values-arithmetic": ["Operation", "Value", "Step"],
  "values-if": ["If", "Then", "Else"],
  "values-words": ["From", "Words"],
  "values-points": ["Questions to add", "Water"],
  "values-timer": ["Timer name", "Starts when", "Minutes", "Seconds"],
  "timer-uses": ["Destination screen", "Uses"],
};
type Screen = keyof typeof common;
const frames = async (p: Page) => { await p.evaluate("new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(()=>done())))"); };
function check(what: string, ok: boolean, got: unknown) {
  expect.soft(ok, what + " saw " + JSON.stringify(got)).toBe(true);
}
const actual = (what: string, got: unknown, want: unknown) => check(what + " expected " + JSON.stringify(want), JSON.stringify(got) === JSON.stringify(want), got);
const visible = (l: Locator) => l.filter({ visible: true });
const fields = "select,textarea,input:not([type=hidden])";
const root = "[data-t123-proof]", fit = "[data-t123-fit]";
const clearMarks = (p: Page) => p.evaluate("document.querySelectorAll('[data-t123-proof],[data-t123-fit]').forEach(e=>{e.removeAttribute('data-t123-proof');e.removeAttribute('data-t123-fit')})");

// Two fields named Value in different steps are different settings. Compare within each
// repeated group and across folds. Also compare bindings even if their labels differ.
async function settings(l: Locator) {
  const keys = await l.evaluate((r: any) => {
    const groups = "tr,[role=row],[data-step],.lg-list-row,[data-l1-operand],[data-l1-then],[data-l1-else],[data-condition],fieldset,li";
    const labels: string[] = [], bindings: string[] = [];
    const all = [...r.querySelectorAll("*")], group = (e: any) => all.indexOf(e.closest(groups));
    for (const e of all) {
      if (e.matches("label,legend,.form-label,[data-design=label]")) {
        const range = e.ownerDocument.createRange();
        const name = [...e.childNodes].filter(n => {
          if (n.nodeType !== 3 || !n.data.trim()) return false;
          range.selectNodeContents(n);
          return range.getBoundingClientRect().width && (e.checkVisibility() || e.parentElement.checkVisibility());
        }).map(n => n.data).join(" ").trim();
        if (name) labels.push(group(e) + " " + name);
      }
      if (!e.matches("input,select,textarea") || !e.checkVisibility()) continue;
      const key = e.name || e.id || e.getAttribute("data-field");
      if (key) bindings.push(e.name || e.id ? key : group(e) + " " + key);
    }
    return { labels, bindings };
  });
  return [...twice(keys.labels), ...twice(keys.bindings)];
}

// The generic measurements don't know about the insert window's typography,
// how many rows make a condition, or which of our choices come from the operator.
async function specific(l: Locator, screen: Screen, required: string[]) {
  return l.evaluate((r: any, { screen, required }) => {
    const win = r.ownerDocument.defaultView, css = (e: any) => win.getComputedStyle(e);
    const out: Finding[] = [], say = (rule: string, says: string) => out.push({ rule, says });
    const all = [r, ...r.querySelectorAll("*")].filter(e => e.checkVisibility() && e.tagName !== "OPTION");
    const boxes = all.filter(e => e.matches("select,textarea,input:not([type=checkbox],[type=radio],[type=hidden])"));
    const words = [r.innerText, ...boxes.map(e => [e.placeholder, e.getAttribute("aria-label"), e.selectedOptions?.[0]?.text].join(" "))].join(" ").toLowerCase();
    for (const label of required) if (!words.includes(label.toLowerCase())) say("Minimal", "missing " + label + " in " + words);
    const insert = screen === "values-insert";
    for (const e of all) {
      const s = css(e), t = [...e.childNodes].filter(n => n.nodeType === 3).map(n => n.data).join("").trim();
      if (insert && t && !e.matches("button,input,textarea,select,svg *,style,script") && /[a-z]/i.test(t) && s.fontSize !== "13px")
        say("Look", t + " in " + s.fontSize + " in Insert a value");
      if (!insert && t && e.matches(".form-label,[data-design=label],label") && !e.querySelector("[type=checkbox]") && s.textTransform !== "uppercase" &&
        (s.fontSize !== "10.5px" || s.fontWeight !== "600")) say("Look", t + " label " + s.fontSize + " / " + s.fontWeight);
      if (e.matches("select") && !(e.selectedOptions[0]?.text || "").trim()) say("Controls", "list opens blank " + e.outerHTML);
      if (e.matches("button,[role=button]") && /^(Remove|Reset|Delete|Duplicate)$/.test(t) && s.backgroundColor === "rgb(27, 58, 92)") say("Controls", "filled " + t);
      if (e.matches("input[type=checkbox],[role=switch]") && e.closest("label") && css(e.closest("label")).display !== "contents" &&
        e.closest("label").getBoundingClientRect().right - e.getBoundingClientRect().right > 16) say("Controls", "switch away from right edge " + e.closest("label").innerText);
    }
    for (const e of boxes) {
      const s = css(e), condition = e.closest("[data-design=condition],.cond"), numeric = e.type === "number" || e.clientWidth < 60;
      if (condition || numeric || screen === "values-if" && s.borderTopLeftRadius === "5px") continue;
      const shape = [s.fontSize, s.borderTopLeftRadius, s.borderTopColor, s.backgroundColor, s.paddingTop, s.paddingLeft];
      if (shape.join("/") !== [insert ? "12.5px" : "11.5px", insert ? "6px" : "7px", "rgb(225, 230, 238)", "rgb(255, 255, 255)", "6px", "8px"].join("/"))
        say("Look", "box " + (e.placeholder || e.tagName) + " " + shape.join("/"));
      if (insert && !/^["']?Inter\b/.test(s.fontFamily)) say("Look", "search font " + s.fontFamily);
      if (e.matches("select") && e.options.length >= 2 && e.options.length <= 5 && [...e.options].every(o => o.text.trim())) {
        const c = r.ownerDocument.createElement("canvas").getContext("2d"); c.font = "600 10.5px Inter";
        const need = [...e.options].reduce((n, o) => n + c.measureText(o.text).width + 17, 2);
        const names = [...e.options].map(o => o.text);
        if (need <= e.clientWidth && names.every(t => /^(yes|no|true|false|\+|−|-|×|÷|\*|\/|nothing else|go to a screen)$/i.test(t.trim())))
          say("Controls", "short fixed choices fit a bar " + JSON.stringify(names));
      }
    }
    if (screen === "values-points") {
      const switches = all.filter(e => e.matches("input[type=checkbox],[role=switch]"));
      if (!switches.length) say("Controls", "no question switches");
    }
    if (screen === "values-if") {
      const rows = all.filter(e => css(e).backgroundColor === "rgb(247, 249, 252)" && e.querySelector("select") &&
        ![...e.querySelectorAll("*")].some(x => css(x).backgroundColor === "rgb(247, 249, 252)" && x.querySelector("select")));
      if (!rows.length) say("Controls", "no light condition box");
      for (const row of rows) {
        const controls = boxes.filter(e => row.contains(e));
        const lines: number[] = [];
        for (const e of controls) {
          const rect = e.getBoundingClientRect(), y = rect.top + rect.height / 2;
          if (!lines.some(v => Math.abs(v - y) < 5)) lines.push(y);
          if (css(e).backgroundColor !== "rgb(255, 255, 255)" || css(e).borderTopLeftRadius !== "5px") say("Look", "condition field " + css(e).backgroundColor + " / " + css(e).borderTopLeftRadius);
        }
        if (lines.length !== (win.innerWidth === 390 ? 2 : 1)) say("Phone and computer", "condition lines " + JSON.stringify(lines));
      }
    }
    return out;
  }, { screen, required });
}

async function funnelCheck(p: Page) {
  const names = await visible(p.locator(tabSelector)).allTextContents();
  const top = visible(p.locator(".lg-editor-head")).first();
  const absent: string[] = [];
  for (const name of [/Back|Quotes|^‹/i, /Preview|▶/i, /^Publish$/i, /^Save$/i]) if (!await button(top, name).count()) absent.push(String(name));
  return names.map(t => t.trim()).join("/") === tabs.join("/") && !absent.length ? [] :
    [{ rule: "Funnel editor", says: "tabs " + JSON.stringify(names) + " missing actions " + JSON.stringify(absent) }];
}

async function design(p: Page, screen: Screen, area: Locator, state = "", required = state ? [] : common[screen], minimal = area) {
  const id = screen + state, width = p.viewportSize()!.width, insert = screen === "values-insert";
  const tag = (rule: string) => "Design " + rule + " " + id + " " + width;
  await area.waitFor();
  await clearMarks(p);
  await area.evaluate((e: any) => e.setAttribute("data-t123-proof", ""));
  if (!await minimal.count()) {
    check(tag("Minimal"), false, "common controls absent from " + await area.innerText());
    minimal = area;
  }
  await minimal.evaluate((e: any) => {
    if (e.matches("input,select,textarea")) e = e.parentElement;
    e.setAttribute("data-t123-fit", "");
    e.scrollIntoView({ block: "nearest" });
  });
  await frames(p);
  await picture(p, id);
  // The shared box/legend sizes describe the inspector. T123 specifies
  // 12.5/13 instead in the modal. Check those explicitly in specific().
  const region: Region = { root, content: insert ? "input,textarea" : contentSelector, ownList: personalLists };
  const small: Region = { ...region, root: fit, fits: true };
  const base = await judge(p, region);
  const findings = [...base, ...(await judge(p, small)).filter(f => f.rule === "Minimal"), ...await settings(area), ...await specific(area, screen, required)];
  if (!insert) findings.push(...await funnelCheck(p), ...await judge(p, { root: tabRoot, tabs, tabsAt: tabSelector }));
  if (screen === "logic-values" && !state) {
    findings.push(...await judge(p, { root: ".lg-editor-head", content: ".lg-editor-title" }));
    const testLayout = async () => {
      const controls = await Promise.all([...filters.map(t => area.getByText(t, { exact: true }).first()), search(p), button(area, /^\+\s*New\b/)].map(async l => await l.count() ? l.boundingBox() : null));
      const ok = controls.every((box, i) => box && (!i || controls[i - 1] && box.x >= controls[i - 1]!.x + controls[i - 1]!.width - 1 && Math.abs(box.y + box.height / 2 - controls[0]!.y - controls[0]!.height / 2) <= 3));
      return ok ? [] : [{ rule: "Layout", says: "filters, search and New " + JSON.stringify(controls) }];
    };
    findings.push(...await testLayout());
    const el = await search(p).elementHandle({ timeout: 500 }).catch(() => null);
    if (el) {
      const old = await el.evaluate((e: any) => {
        const css = e.style.cssText;
        for (const [k, v] of Object.entries({ transition: "none", position: "relative", top: "48px" })) e.style.setProperty(k, v, "important");
        return css;
      });
      await frames(p);
      const fault = await testLayout();
      await el.evaluate((e: any, old) => { e.style.cssText = old }, old);
      await frames(p);
      check(tag("Layout") + " missed second row", !!fault.length, fault);
      if (fault.length) noteBreak("Layout", id + " " + width + " moved search to second line", fault[0]!.says);
    }
  }
  for (const rule of new Set(["Words", "Look", "Controls", "Minimal", "Phone and computer", "One place", ...findings.map(f => f.rule), ...insert ? [] : ["Funnel editor"]])) {
    actual(tag(rule), findings.filter(f => f.rule === rule).map(f => f.says), []);
  }
  // Plant in the actual region being measured. The window and funnel table have
  // no section canvas or part tabs. Those are pictured separately on the used editor.
  const undo = "document.querySelectorAll('[data-t123-break]').forEach(e=>e.remove())";
  const plant = (html: string, style: string, at = root) => `(async()=>{
    const host=document.querySelector('${at}'), el=document.createElement('div');el.setAttribute('data-t123-break','');
    el.innerHTML=${JSON.stringify(html)};host.append(el);
    el.style.cssText='display:block!important;position:absolute!important;left:0!important;top:0!important;transition:none!important;'+${JSON.stringify(style)};
    await new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done)))
  })()`;
  for (const [rule, what, html, css] of [
    ["Words", "four word label", "<label>Four extra test words</label>", ""],
    ["Look", "magenta words", "Colour fault", "color:#ff00ff!important"],
    ["Controls", "browser range", "<input type=range style='display:block!important;width:80px!important;height:20px!important'>", ""],
    ["Phone and computer", "clipped words", "Cut across the middle", "overflow:hidden!important;width:9px!important;white-space:nowrap!important"],
    ["Minimal", "last setting below window", "Too low", "position:fixed!important;top:1357px!important"]
  ] as const) {
    const short = rule === "Minimal";
    try {
      check(tag(rule) + " missed " + what, await breakIt(p, short ? small : region, rule, id + " " + width + " " + what, plant(html, css, short ? fit : root), undo), base);
    } finally { await p.evaluate(undo) }
  }
  await p.evaluate(plant("<label>Duplicate proof<input name='proof'></label><label>Duplicate proof<input name='proof'></label>", ""));
  const red = (await settings(area)).find(f => f.says.includes("proof"));
  await p.evaluate(undo);
  check(tag("One place") + " missed duplicate", !!red, red);
  if (red) noteBreak("One place", id + " " + width + " duplicated setting", red.says);
  if (!insert) {
    const first = await visible(p.locator(tabSelector)).first().elementHandle({ timeout: 1000 }).catch(() => null);
    if (first) {
      const old = await first.evaluate((e: any) => { const old = e.style.cssText; e.style.setProperty("display", "none", "important"); return old });
      const missing = await funnelCheck(p);
      await first.evaluate((e: any, old) => { e.style.cssText = old }, old);
      check(tag("Funnel editor") + " missed hidden tab", !!missing.length, missing);
      if (missing.length) noteBreak("Funnel editor", id + " " + width + " hid first tab", missing[0]!.says);
    } else check(tag("Funnel editor"), false, "no tab to hide");
  }
  await clearMarks(p);
}

const widths = [390, 1280] as const;
type Draft = { id: string; edit: string; end?: string; funnel: string };
const modes = ["500", "no JSON", "cut", "empty", "silence"] as const;
const refusals = ["unknown", "unknown at field", "400 empty", "400 cut", "400 text"] as const;
type Fault = typeof modes[number] | typeof refusals[number];
let s: Stage;
let base: Draft, points: Draft, destination: Draft, pair: Draft, walk: Draft, fitWalk: Draft;
beforeAll(async () => {
  s = await openStage({ runtimeAssets: true, usVisitor: true, ordinaryBrowser: true });
  [walk, fitWalk] = await walkingCopies();
  base = await draft("Base"); points = await draft("Points"); destination = await draft("Destination"); pair = await draft("Pair");
}, 90000);
afterAll(async () => { await s?.close() }, 30000);

for (const width of widths) describe(width + "px", () => {
  const open = async () => {
    const p = await s.open(width, width === 390 ? 844 : 900);
    p.setDefaultTimeout(3500);
    return p;
  };
  const test = (name: string, run: (p: Tab) => Promise<void>, timeout = 30000) => it(name, async () => {
    const p = await open();
    try { await run(p) } finally { await p.context().close() }
  }, timeout);
  test("T123.1 row 1 walking inventory", async p => {
    const stored = [walk, fitWalk].map(values);
    actual("calculation counts", stored.map(v => v.calcs.length), [71, 3]);
    actual("timer seconds", stored.flatMap(v => v.timers.map((t: Obj) => t.seconds)), [600, 600]);
    actual("saved samples", stored.reduce((n, v) => n + Object.keys(v.samples).length, 0), 5);
    const calculations = stored.flatMap(v => v.calcs as Obj[]);
    actual("stored rounding, units, conditions and words", [
      calculations.filter(c => c.tree.op === "round").length, calculations.filter(c => c.unit_from).length,
      calculations.filter(c => c.tree.op === "if").length, calculations.filter(c => c.tree.op === "answer_words").length
    ], [17, 2, 28, 9]);
    for (const d of [walk, fitWalk]) await inspectInventory(p, d);
  });
  test("T123.1 row 1 one row with name, kind and example", async p => {
    await inspectInventory(p, base);
    await example(p, "Sum", "6"); await example(p, "Clock", "10:00");
    await design(p, "logic-values", panel(p), "", width === 390 ? [] : common["logic-values"], toolbar(p));
    await newMenu(p);
    await design(p, "logic-values", menu(p), "-menu");
    for (const choice of ["Calculation", "Timer"]) await menu(p).getByText(choice, { exact: true }).waitFor();
  });
  test("T123.1 row 1 empty calculations and search", async p => {
    await load(p, await draft("Empty"));
    await filter(p, "Calculations");
    actual("empty calculations", await rows(p).count(), 0);
    await design(p, "logic-values", panel(p), "-empty", [], toolbar(p));
    await filter(p, "All"); await search(p).fill("Missing entry");
    actual("no matches", await rows(p).count(), 0);
    await design(p, "logic-values", panel(p), "-searched", [], toolbar(p));
  });
  for (const copy of ["base", "walk", "fit"] as const) for (const group of filters.slice(1)) {
    test("T123.1 row 2 and T123.1 row 3 open each " + copy + " " + group, async p => {
      const d = { base, walk, fit: fitWalk }[copy], before = values(d);
      await load(p, d);
      await filter(p, group);
      const entries = list(d, group);
      actual("entries for " + group, await rows(p).count(), entries.length);
      const log = record(p);
      for (const entry of entries) {
        const name = String(entry.label);
        const line = visible(panel(p).locator("[data-l1-row=" + JSON.stringify(entry.id) + "]"));
        await checkName(line, name);
        await line.click();
        const body = await detail(p, name);
        await checkOpen(body, name, group, width, entry);
        await folds(p, body);
        actual(name + " one control per setting", await settings(body), []);
        await closeRow(p, line);
      }
      await unchanged(p, d, before, log);
    }, 60000);
  }
  test("T123.1 row 3 stored fields and local folds", async p => {
    for (const [d, name] of [[base, "Sum"], [base, "Clock"], [points, "Score"], [destination, "Clock"]] as const) {
      await load(p, d);
      const log = record(p), before = values(d), body = await expand(p, name);
      await folds(p, body);
      if (d === destination) await body.getByText(/Clock reminder/).first().waitFor();
      await verifyFields(body, name, d);
      actual("one place " + name, await settings(body), []);
      await unchanged(p, d, before, log);
    }
  });
  for (const action of ["reload", "twice", "back"] as const) test("T123.1 row " + ({ reload: 4, twice: 5, back: 7 }[action]) + " " + action, async p => {
    await load(p, base);
    const log = record(p), before = values(base);
    if (action === "twice") {
      const count = await rows(p).count();
      await row(p, "Clock").dblclick(); await frames(p);
      actual("rows after double press", await rows(p).count(), count);
      check("Clock details", await details(p).count() <= 1, await details(p).allInnerTexts());
    } else {
      await folds(p, await expand(p, "Clock"));
      if (action === "reload") {
        await p.reload({ waitUntil: "load" }); await ready(p);
        await example(p, "Sum", "6"); await example(p, "Clock", "10:00");
        const body = await expand(p, "Clock");
        actual("folds after reload", await body.locator("details[open]").count(), 0);
      } else {
        const url = p.url();
        await button(p, /Back|Quotes|^‹/i).click();
        await p.waitForURL(u => u.pathname !== new URL(url).pathname, { waitUntil: "load" });
      }
    }
    await unchanged(p, base, before, log);
  });
  for (const timers of [false, true]) test("T123.1 row 6 reverse " + (timers ? "timer uses" : "examples"), async p => {
    await load(p, pair);
    const log = record(p), before = values(pair);
    if (timers) await reverse(p, "Clock", "Bell", true); else await reverse(p, "Sum", "Other", false);
    await unchanged(p, pair, before, log);
  });

  for (const fault of [...refusals, ...modes]) test("T123.1 row 8 first load " + fault, async p => {
    const calls = await disturb(p, "GET", fault);
    await p.goto(bookmark(base), { waitUntil: "domcontentloaded" });
    await started(calls);
    await message(p, unloaded, calls[0]!.at);
    actual("one load", calls.length, 1);
    const active = await visible(panel(p).locator("button:enabled,input:enabled,textarea:enabled,select:enabled,[role=button]:not([aria-disabled=true])")).allInnerTexts();
    actual("nothing editable", active, []);
    if (fault === "500") await design(p, "logic-values", panel(p), "-unloaded");
  });
  const sample = async (p: Tab) => {
    const d = await draft("Save");
    await load(p, d);
    const f = await note(p);
    actual("fresh stored value", await f.inputValue(), storedNote(d));
    actual("clean before edit", await saveButton(p).isDisabled(), true);
    return { d, f };
  };
  test("T123.1 row 9 store 200 letters only on confirmation", async p => {
    const { d, f } = await sample(p);
    await f.fill(limit);
    await design(p, "values-answers", await detail(p, "Note"), "-unsaved");
    const hold = await pauseSave(p);
    await saveValues(p); await started(hold.calls);
    try {
      await hold.stored;
      actual("before confirmation", await occurrences(p, "Saved."), 0);
      actual("saved sample", storedNote(d), limit);
    } finally { hold.release() }
    await message(p, "Saved.");
    await statePicture(p, "-saved", "Saved.");
    await (await note(p)).fill("Next");
    actual("Saved gone on change", await occurrences(p, "Saved."), 0);
    await load(p, d);
    actual("reload", await (await note(p)).inputValue(), limit);
  });
  test("T123.1 row 10 201 letters and one field refusal", async p => {
    const { d, f } = await sample(p), before = values(d);
    const writes = record(p);
    await f.fill(limit + "X"); await saveValues(p); await message(p, tooLong);
    check("server refused 201", writes.writes.includes("PUT " + varsPath), writes);
    actual("all letters", await f.inputValue(), limit + "X");
    actual("refused", values(d), before);
    const body = await detail(p, "Note");
    check("at field", (await body.innerText()).includes(tooLong), await body.innerText());
    await design(p, "values-answers", body, "-too-long");
  });
  for (const fault of [...refusals, ...modes]) for (const stored of refusals.includes(fault as typeof refusals[number]) ? [false] : [false, true]) {
    const refused = !stored && refusals.includes(fault as typeof refusals[number]);
    test("T123.1 row " + (refused ? 11 : 12) + " " + fault + (stored ? " stored" : " unstored"), async p => {
      const { d, f } = await sample(p), before = values(d);
      await f.fill(limit);
      const calls = await disturb(p, "PUT", fault, stored);
      await saveValues(p); await started(calls);
      const line = refused ? refusal : unsure;
      await message(p, line, calls[0]!.at);
      actual("kept edit", await f.inputValue(), limit);
      if (stored) actual("stored before answer lost", storedNote(d), limit);
      else actual("not written", values(d), before);
      actual("no automatic retry", calls.length, 1);
      if (fault === "unknown" || fault === "cut" && stored) await statePicture(p, stored ? "-lost" : "-refused", line);
      await saveValues(p); await message(p, "Saved.");
      actual("one more request", calls.length, 2);
      actual("same request", calls[1]?.body, calls[0]?.body);
      actual("same revision", calls[1]?.revision, calls[0]?.revision);
      actual("real retry confirmed", calls[1]?.status, 200);
      actual("retry", storedNote(d), limit);
    }, 35000);
  }
  for (const first of ["East", "West", "Drink"]) test("T123.1 row 13 both loaded, first " + first, async p => {
    const { d, f } = await sample(p), other = await open();
    try {
      await load(other, d);
      const second = first === "West" ? "East" : "West", text = await note(other);
      await text.fill(second);
      if (first === "Drink") await (await drink(p)).selectOption({ label: "Tea" }); else await f.fill(first);
      await saveValues(p); await message(p, "Saved.");
      const won = values(d);
      if (first === "Drink") actual("first stored", storedDrink(d), "Tea"); else actual("first stored", storedNote(d), first);
      await saveValues(other); await message(other, conflict);
      actual("kept second", await text.inputValue(), second); actual("first still stored", values(d), won);
      if (first === "East") await statePicture(other, "-conflict", conflict);
    } finally { await other.context().close() }
  });
  test("T123.1 row 9 two presses and typing while waiting", async p => {
    const { d, f } = await sample(p); await f.fill("East");
    const hold = await pauseSave(p);
    try {
      await saveValues(p); await started(hold.calls); await hold.stored;
      if (await saveButton(p).isEnabled()) await saveValues(p);
      await f.fill("West"); await frames(p);
      actual("only one request", hold.calls.length, 1);
      await design(p, "values-answers", await detail(p, "Note"), "-sending");
    } finally { hold.release() }
    await hold.finished; await frames(p);
    actual("new text", await f.inputValue(), "West"); actual("saved first", storedNote(d), "East");
    actual("no false Saved", await occurrences(p, "Saved."), 0);
    await saveValues(p); await message(p, "Saved."); actual("saved second", storedNote(d), "West");
  });
  for (const stored of [true, false]) test("T123.1 row 12 take back after loss, correcting save refused then confirmed " + stored, async p => {
    const { d, f } = await sample(p), original = storedNote(d);
    await f.fill("East");
    const calls = await disturb(p, "PUT", "cut", stored, "unknown");
    await saveValues(p); await message(p, unsure);
    await f.fill(original); await saveValues(p); await message(p, refusal);
    actual("kept correction", await f.inputValue(), original);
    actual("refused correction", storedNote(d), stored ? "East" : original);
    await saveValues(p); await message(p, "Saved.");
    actual("corrected", storedNote(d), original); actual("requests", calls.length, 3);
  });

  test("T123.1 row 9 confirmation survives an unrelated cleaned value and a failed reread", async p => {
    const { d, f } = await sample(p);
    await f.fill("East");
    let saved = false;
    await p.route(variables, async route => {
      if (route.request().method() === "PUT") {
        const res = await real(route.request());
        if (!res.ok) return answer(route, res);
        const reply = await res.json() as Obj;
        saved = true;
        if (reply.settings?.samples) reply.settings.samples["answer:drink"] = "Water";
        return route.fulfill({ status: 200, headers: Object.fromEntries(res.headers), json: reply });
      }
      if (saved) return route.fulfill({ status: 500, body: secret });
      return route.fallback();
    });
    const before = await rows(p).count();
    await saveValues(p); await message(p, "Saved."); await frames(p);
    actual("stored", storedNote(d), "East");
    actual("unchanged list", await rows(p).count(), before);
    actual("no reply shown", await occurrences(p, secret), 0);
  });
  for (const kind of ["Calculation", "Timer"] as const) test("T123.1 row 12 " + kind + " creation, lost reply and retry", async p => {
    const d = await draft("Empty");
    await load(p, d);
    await newMenu(p); await menu(p).getByText(kind, { exact: true }).click();
    const body = details(p).first(), timer = kind === "Timer", screen = timer ? "values-timer" : "values-calc";
    const label = timer ? "Timer name" : "Calculation name", name = timer ? "Chime" : "Count";
    const title = body.getByLabel(label, { exact: true });
    await title.waitFor();
    await design(p, screen, body, "-new");
    await button(body, "Save " + kind.toLowerCase()).click();
    check("local refusal", !!(await visible(panel(p).locator("[role=alert],[role=status]")).allInnerTexts()).join("").trim() ||
      !!await visible(body.locator("[aria-invalid=true]")).count(), await panel(p).innerText());
    await design(p, screen, body, "-invalid");
    await title.fill(name);
    if (timer) {
      await body.getByLabel("Starts when", { exact: true }).selectOption({ label: "Details first shows" });
      await body.getByLabel("Minutes", { exact: true }).fill("10");
      await body.getByLabel("Seconds", { exact: true }).fill("0");
    } else {
      await body.getByLabel("Value", { exact: true }).first().selectOption({ label: "Type a number" });
      await body.getByLabel("Number", { exact: true }).first().fill("4");
    }
    await design(p, screen, body, "-typed");
    const writes = record(p);
    await button(body, "Save " + kind.toLowerCase()).click();
    actual("local Save only", writes.writes, []);
    const calls = await disturb(p, "PUT", "cut", true);
    await saveValues(p); await message(p, unsure);
    await statePicture(p, "-" + kind.toLowerCase() + "-lost", unsure);
    await saveValues(p); await message(p, "Saved.");
    actual("same creation", calls[1]?.body, calls[0]?.body);
    actual("one created", values(d)[timer ? "timers" : "calcs"].map((x: Obj) => x.label), [name]);
    await load(p, d); await row(p, name).waitFor();
  }, 35000);

  test("T123.2 row 1 long answer, focus and closed names", async p => {
    await load(p, walk); await filter(p, "Answers");
    await checkClosedNames(p, walk, "Answers");
    const body = await expand(p, "Terms agreement");
    await terms(p, body);
    await design(p, "values-answers", body, "-terms", common["values-answers"]);
    await load(p, points); await filter(p, "Calculations");
    await checkClosedNames(p, points, "Calculations");
    await design(p, "logic-values", panel(p), "-long", [], toolbar(p));
    await load(p, walk); await filter(p, "Calculations");
    await checkClosedNames(p, walk, "Calculations");
    await design(p, "logic-values", panel(p), "-many", [], toolbar(p));
  });
  for (const searchValues of [false, true]) test("T123.2 row " + (searchValues ? 4 : 2) + " Earlier answers" + (searchValues ? " after search" : ""), async p => {
    const answers: Obj[] = [];
    p.on("response", async response => {
      if (new URL(response.url()).pathname !== API + "/dyn/variables") return;
      const data = await response.json().catch(() => null);
      const items = data?.groups?.flatMap((g: Obj) => g.items ?? []) ?? [];
      answers.push(...items.filter((e: Obj) => ["answer:firstdate", "answer:seconddate"].includes(e.id)));
    });
    await openPart(p, base.end!, base.id, "t_words4");
    if (!searchValues) {
      await picture(p, "values-studio");
      await visible(p.locator("[data-insp-entry=part-text]")).first().scrollIntoViewIfNeeded();
      await picture(p, "values-text");
    }
    const window = await insert(p);
    const search = visible(window.locator("input[type=search],input[placeholder*='Search' i],input[aria-label*='Search' i]")).first();
    await search.waitFor();
    if (searchValues) await search.fill("Sample date");
    await frames(p);
    const text = (await window.innerText()).replace(/\s+/g, " ");
    for (const date of ["Sample date · 2", "Sample date · 3"]) actual("numbered " + date, text.split(date).length - 1, 1);
    actual("only two dates", text.split("Sample date").length - 1, 2);
    if (!searchValues) {
      check("heading", /Earlier answers/i.test(text) && /Insert a value/i.test(text), text);
      for (const name of ["Drink", "Note"]) check("unique " + name, text.includes(name) && !text.includes(name + " · "), text);
      const earlier = window.locator("fieldset,[role=group]").filter({ hasText: /Earlier answers/i }).first();
      const words = await earlier.count() ? normal(await earlier.innerText()) : "";
      check("both in Earlier answers", words.includes("Sample date · 2") && words.includes("Sample date · 3"), words || text);
      for (const [id, num] of [["answer:firstdate", 2], ["answer:seconddate", 3]] as const)
        check("number from server " + id, answers.some(e => e.id === id && Object.values(e).some(v => v === num || v === String(num) || String(v).endsWith(" · " + num))), answers);
    }
    const earlier = window.locator("fieldset,[role=group]").filter({ hasText: /Earlier answers/i }).first();
    await design(p, "values-insert", window, searchValues ? "-search" : "", common["values-insert"], await earlier.count() ? earlier : window);
    if (searchValues) { await search.fill("Nothing matches this"); await frames(p); await design(p, "values-insert", window, "-empty") }
  });
  for (const screen of Object.keys(common) as Screen[]) {
    if (screen === "values-insert" || screen === "logic-values") continue;
    test("T123.2 row 3 Design " + screen + " " + width, async p => {
      const [d, name] = subject(screen); await load(p, d);
      const body = await expand(p, name);
      if (screen === "timer-uses") {
        if (await body.locator("summary").filter({ hasText: /Uses/i }).count()) {
          await uses(body);
          await body.getByText(/Clock reminder/).first().waitFor();
        } else check("Uses fold", false, await body.innerText());
      }
      if (screen === "values-words") actual("long name open", await body.locator("input").first().inputValue(), longName);
      await design(p, screen, body);
      await folds(p, body);
      await design(p, screen, body, "-all", [], firstSetting(body));
    });
  }
});

// Saved data. The two walking quotes come from openStage's local snapshot.
// Leave their inventory intact, even when the supplied snapshot is older.
const endpoint = "/dyn/l1/variables", varsPath = API + endpoint;
const pathFor = (d: Draft) => endpoint + "?quote_id=" + d.id;
const bookmark = (d: Draft) => d.edit + "#tab=dyn-variables";
const metadata = new Map<string, Obj>();
const values = (d: Draft): Obj => JSON.parse(s.db.prepare("SELECT json FROM leadgen_dyn_quote_settings WHERE quote_id=? AND area='variables'").get(s.rowId("leadgen_quotes", d.id)).json);
const storedNote = (d: Draft) => values(d).samples["answer:note"];
const storedDrink = (d: Draft) => values(d).samples["answer:drink"] ?? "Water";
function unlink(d: Draft) {
  const id = s.rowId("leadgen_quotes", d.id);
  s.db.prepare("DELETE FROM leadgen_site_quotes WHERE quote_id=?").run(id);
  s.db.prepare("UPDATE leadgen_quotes SET status='draft' WHERE id=?").run(id);
}
async function walkingCopies(): Promise<[Draft, Draft]> {
  const copy = async (name: string) => {
    const { id, funnel } = s.db.prepare("SELECT q.public_id id,f.public_id funnel FROM leadgen_quotes q JOIN leadgen_funnels f ON f.quote_id=q.id WHERE q.quote_name=? ORDER BY f.id LIMIT 1").get(name + " (CMS build)");
    const d = { id, funnel, edit: EDITOR + "/admin/leadgen/quotes/" + id + "/edit?funnel=" + funnel };
    unlink(d);
    const { token } = await s.send("GET", "/dyn/looks-move/" + funnel + "/compare");
    await s.send("POST", "/dyn/looks-move/" + funnel, { token });
    metadata.set(id, await s.send("GET", pathFor(d)));
    return d;
  };
  return [await copy("Walk challenge"), await copy("Walk-fit style")];
}
let priceName: string;
const longName = "A very long calculation name for the narrowest closed row".padEnd(60, "x");
let serial = 0;
async function draft(kind: string): Promise<Draft> {
  const question = (type: string, key: string, label: string, choices?: string[]) => ({
    type, question_key: key, internal_field: key + "Report", question_id: "q_" + key,
    answer_type: choices ? "enum" : "string", props: { label },
    ...(choices ? { choices: choices.map(value => ({ label: value, value, analytics_id: value.toLowerCase() })) } : {})
  });
  const date = (key: string) => question("DateQuestion", key, "Sample date");
  const make = (i: number, name: string, ...items: Obj[]) => s.section(name, [words("Text " + i, i), ...items, next(i)]);
  const welcome = await make(1, "Welcome", question("FreeTextQuestion", "note", "Note"));
  const details = await make(2, "Details", question("ButtonAnswerGroup", "drink", "Drink", ["Water", "Tea"]), date("firstdate"));
  const dates = await make(3, "Dates", date("seconddate")), end = await make(4, "End");
  const d = { ...await s.funnel("Variables " + kind + " " + (++serial), welcome, [details, dates, end]), end };
  unlink(d);
  const calcs: Obj[] = [{ id: "c1", label: "Sum", tree: { op: "add", args: [{ num: 4 }, { num: 2 }] } }];
  const clock: Obj = { id: "t1", label: "Clock", start: details, seconds: 600 }, timers = [clock];
  if (kind === "Empty") { calcs.length = 0; timers.length = 0 }
  if (kind === "Destination") Object.assign(clock, { at_zero: "go_screen", at_zero_screen: welcome });
  if (kind === "Pair") {
    timers.push({ id: "t2", label: "Bell", start: dates, seconds: 180 });
    calcs.push({ id: "c2", label: "Other", tree: { op: "add", args: [{ num: 8 }, { num: 5 }] } });
  }
  if (kind === "Points") {
    const ref = "answer:drink";
    calcs.push({ id: "c2", label: "Score", tree: { op: "points_total", args: [{ var: ref }], lookup: { points: { [ref]: { Water: 2 } } } } });
    calcs.push({ id: "c3", label: longName, tree: { op: "answer_words", args: [{ var: ref }], lookup: { words: { Water: "Still", Tea: "Hot" }, when_empty: "None" } } });
  }
  await s.send("PUT", pathFor(d), { v: 1, calcs, timers, samples: { "answer:note": "North" } });
  if (kind === "Pair" || kind === "Destination") {
    const popup = await s.section("Clock reminder", [words("Reminder", 5), next(5)], { display_mode: "popup" });
    await s.send("POST", "/dyn/r6-p12/timer-popups?quote=" + d.id, { timer: "t1", popup });
    if (kind === "Destination") {
      // Give the detached pop-up a timed price list in this copy only.
      const price = s.db.prepare(`SELECT o.public_id offer,l.key list,l.name
        FROM leadgen_dyn_price_lists l JOIN leadgen_dyn_product_offers o ON o.id=l.product_offer_id
        WHERE l.name<>'' ORDER BY l.id LIMIT 1`).get();
      priceName = price.name;
      const checkout = { type: "Checkout", question_id: "b_offer", props: { mode: "buy", source: { offer: price.offer }, timed_list: { list: price.list, timer: "t1" } } };
      s.db.prepare("UPDATE leadgen_sections SET content_json=json_insert(content_json,'$.components[#]',json(?)) WHERE public_id=?")
        .run(JSON.stringify(checkout), popup);
    }
  }
  const data = await s.send("GET", pathFor(d));
  metadata.set(d.id, data);
  if (data.settings.samples["answer:note"] !== "North" || data.settings.calcs.length !== calcs.length ||
    data.settings.timers.length !== timers.length || (calcs.length && data.calculationExamples.c1 !== "6"))
    throw Error("draft after reading back " + JSON.stringify(data.settings));
  return d;
}

const tabRoot = ".lg-qtabs", tabSelector = ".lg-qgroups .lg-qgroup";
const contentSelector = "[data-l1-example],[data-l1-row] [title]:not(button,input,select),[data-l1-row] > span:first-child";
const personalLists = "select[data-own-entry],select[aria-label='Starts when'],select[aria-label='Destination screen'],select[aria-label='Value'],select[aria-label='From']";
const panel = (p: Page) => visible(p.locator("[data-l1-vars]")).first();
const rows = (p: Page) => visible(panel(p).locator("[data-l1-row]"));
const row = (p: Page, name: string) => rows(p).filter({ has: p.getByText(name, { exact: true }).or(p.getByTitle(name, { exact: true })) }).first();
const search = (p: Page) => visible(panel(p).locator("input[type=search],input[placeholder*='Search' i],input[aria-label*='Search' i]")).first();
const toolbar = (p: Page) => search(p).locator("xpath=ancestor::*[.//*[normalize-space(.)='All']][1]");
const menu = (p: Page) => visible(panel(p).locator(".builder-pop,[role=menu]")).first();
const newMenu = (p: Page) => button(panel(p), /^\+\s*New\b/).click();
const saveButton = (p: Page) => button(panel(p), "Save values");
const saveValues = (p: Page) => saveButton(p).click();
const firstSetting = (l: Locator) => visible(l.locator("label,legend,summary,input,select,span,p")).first();
const details = (p: Page) => visible(panel(p).locator("[data-l1-calc-editor],[data-l1-timer-editor]"));
async function ready(p: Page) {
  await rows(p).first().waitFor({ timeout: 8000 });
  await saveButton(p).waitFor();
  await frames(p);
}
async function load(p: Page, d: Draft) {
  await p.goto(bookmark(d), { waitUntil: "load" });
  await ready(p);
}
async function filter(p: Page, name: string) {
  const bar = panel(p);
  const pick = bar.getByText(name, { exact: true }).filter({ visible: true }).first();
  if (!await pick.count()) throw Error("Missing filter " + name + " in " + JSON.stringify(await bar.innerText()));
  if (!await search(p).count()) check("one filter bar", false, "no search beside " + name);
  await pick.click(); await frames(p);
}
function list(d: Draft, group: string): Obj[] {
  const o = metadata.get(d.id)!;
  switch (group) {
    case "Answers": return o.answers;
    case "Ready-made": return o.ready.filter((r: Obj) => r.group !== "This moment");
    case "Calculations": return values(d).calcs.map((c: Obj) => ({ ...c, id: "calc:" + c.id }));
    case "Timers": return values(d).timers.map((t: Obj) => ({ ...t, id: "timer:" + t.id }));
    default: return filters.slice(1).flatMap(g => list(d, g));
  }
}
async function inspectInventory(p: Tab, d: Draft) {
  await load(p, d);
  const r = rows(p), entries = list(d, "All");
  const lines = await r.evaluateAll((els: any[]) => els.map(e => {
    const rect = e.getBoundingClientRect();
    const example = e.querySelector("[data-l1-example]");
    return {
      ref: e.getAttribute("data-l1-row"), text: e.innerText, example: example?.innerText, height: rect.height,
      actions: [...e.querySelectorAll("button,input,select")].filter(x => x.checkVisibility()).map(x => x.innerText)
    };
  }));
  actual("one row per reference", lines.map(x => x.ref).sort(), entries.map(e => e.id).sort());
  const bad = lines.filter(l => {
    const e = entries.find(x => x.id === l.ref);
    return !e || !l.text.includes(e.label) || !l.example?.trim() || Math.abs(l.height - 32) > 1 ||
      !l.text.replace(e.label, "").replace(l.example, "").match(/[a-z]/i) || l.actions.some(t => /^(Edit|Duplicate|Delete)$/.test(t));
  });
  actual("32px name, kind and example", bad, []);
  const bar = panel(p), names = await visible(bar.locator("button,[role=tab],[role=radio],summary")).allInnerTexts();
  actual("one filter bar", names.map(t => t.trim()).filter(t => filters.includes(t)), filters);
  actual("search", await search(p).count(), 1);
  actual("no second bar", await visible(p.locator("[data-insp-entry=fn-values] [data-insp-tab-btn]")).count(), 0);
  actual("one Save values", await bar.getByRole("button", { name: "Save values", exact: true }).count(), 1);
  check("no This moment", !(await bar.innerText()).includes("This moment"), names);
  actual("one table", await visible(bar.locator("table,[role=table],ul.table")).count(), 1);
  const last = await r.last().boundingBox(), save = await saveButton(p).boundingBox(), frame = await bar.boundingBox();
  check("Save values below, right", !!save && !!last && !!frame && save.y >= last.y + last.height - 1 &&
    frame.x + frame.width - save.x - save.width <= 24, { save, last, frame });
}
async function example(p: Page, name: string, expected: string) {
  const output = row(p, name).locator("[data-l1-example]");
  actual(name + " example", (await output.innerText()).trim(), expected);
}
async function checkName(line: Locator, name: string) {
  const text = await line.innerText();
  check("row for " + name, text.includes(name) || await line.getByTitle(name, { exact: true }).count() > 0, text);
}
async function detail(p: Page, name: string) {
  const r = row(p, name);
  const editor = details(p);
  if (await editor.count()) return editor.first();
  // A sibling under the row, or the expanded part of a disclosure.
  if (await visible(r.locator(fields)).count() && !await r.locator("[aria-expanded=true]").count()) return r;
  const candidates = [
    r.locator(":scope > :is([role=region],details[open],div:has(input,textarea,select),[data-l1-detail])"),
    r.locator("xpath=following-sibling::*[1][not(@data-l1-row)]"),
    r.locator("xpath=parent::*[not(./*[@data-l1-row][2])]"),
  ];
  for (const c of candidates) if (await visible(c).count()) return visible(c).first();
  if (await visible(r.locator(fields)).count()) return r;
  throw Error("No details under " + name + " saw " + JSON.stringify(await r.innerText()));
}
async function expand(p: Page, name: string) {
  const line = row(p, name);
  const edit = button(line, "Edit");
  // On the older build still measure the old editor, even though the row press failed.
  if (await edit.count()) { check("row instead of Edit for " + name, false, await line.innerText()); await edit.click() }
  else if (!await visible(line.locator(fields)).count()) await line.click();
  await frames(p);
  return detail(p, name);
}
async function closeRow(p: Page, line: Locator) {
  await line.click();
  actual("closed editor", await details(p).count(), 0);
}
async function sampleField(p: Page, name: string) {
  const control = visible(panel(p).locator("[aria-label='Sample value for " + name + "']"));
  if (await control.count()) return control.first();
  const body = await expand(p, name);
  return visible(body.locator(fields)).first();
}
const note = (p: Page) => sampleField(p, "Note"), drink = (p: Page) => sampleField(p, "Drink");
async function uses(body: Locator) {
  const t = body.locator("summary").filter({ hasText: /Uses/i }).first();
  if (await t.locator("xpath=..").getAttribute("open") === null) await t.click();
}
async function folds(p: Page, body: Locator) {
  const closed = visible(body.locator("details:not([open]) > summary"));
  for (let i = 0; i < 30 && await closed.count(); i++)await closed.first().click();
  actual("closed folds", await closed.allInnerTexts(), []);
  await frames(p);
}
async function checkOpen(body: Locator, name: string, group: string, width: number, entry: Obj) {
  const text = await body.innerText(), box = await body.boundingBox();
  check(name + " fits", !!box && box.height <= (width === 390 ? 844 : 900), box);
  actual(name + " extras folded", await body.locator("details[open]").count(), 0);
  const readonly = ["Today", "This year"].includes(name) || entry.readOnly;
  const editable = visible(body.locator("input:enabled:not([readonly]),textarea:enabled:not([readonly]),select:enabled"));
  if (readonly) actual(name + " read-only", await editable.count(), 0);
  else check(name + " has settings", await editable.count() > 0, text);
  if (group === "Answers" || group === "Ready-made") {
    actual(name + " sample controls", await editable.count(), readonly ? 0 : 1);
    if (entry.choices?.length && !readonly) actual(name + " authors own list", await visible(body.locator("select")).count(), 1);
    if (entry.sample !== undefined && !readonly) actual(name + " saved sample", await editable.first().inputValue(), String(entry.sample));
  }
  if (group === "Calculations" || group === "Timers") {
    for (const action of ["Duplicate", "Delete", group === "Calculations" ? "Save calculation" : "Save timer"])
      actual(name + " " + action, await button(body, action).count(), 1);
    actual(name + " name", await editable.first().inputValue(), name);
    if (group === "Timers") {
      actual(name + " starts", await body.locator("select[aria-label='Starts when']").inputValue(), entry.start);
      actual(name + " minutes", await body.getByLabel("Minutes", { exact: true }).inputValue(), String(Math.floor(entry.seconds / 60)));
      actual(name + " seconds", await body.getByLabel("Seconds", { exact: true }).inputValue(), String(entry.seconds % 60));
    }
  }
}
async function verifyFields(body: Locator, name: string, d: Draft) {
  const info = await body.evaluate((r: any) => [r.innerText, ...[...r.querySelectorAll("select,input,textarea,[aria-pressed=true]")].filter(e => e.checkVisibility()).map(e => e.selectedOptions?.[0]?.text ?? (e.tagName === "BUTTON" ? e.innerText : e.value))]);
  const text = info.join("\n");
  const want = name === "Sum" ? ["Arithmetic", "Type a number", "4", "2", "+", "Don't round"] : name === "Score" ? ["Drink", "Water", "2", "Total of points"] : ["Details", "10", "0", ...(d === destination ? ["Go to a screen", "Welcome", "Clock reminder", priceName] : ["Nothing else"])];
  for (const word of want) check(name + " stored " + word, word.length === 1 ? info.includes(word) : text.includes(word), info);
  if (name === "Score") {
    actual("Drink on", await body.locator("[data-p15-points-question='answer:drink']").isChecked(), true);
    actual("Water points", await body.locator("[data-p15-point=Water]").inputValue(), "2");
  }
}
function subject(screen: Screen): [Draft, string] {
  switch (screen) {
    case "values-answers": return [base, "Drink"];
    case "values-ready": return [base, "Country"];
    case "values-if": return [walk, "Target date used"];
    case "values-words": return [points, longName];
    case "values-points": return [points, "Score"];
    case "values-timer": return [base, "Clock"];
    case "timer-uses": return [destination, "Clock"];
    case "values-calc": return [walk, "Weight to lose"];
    default: return [base, "Sum"];
  }
}
async function insert(p: Page) {
  const content = visible(p.locator("[data-insp-entry=part-text]")).first();
  await content.waitFor();
  const tab = button(content, "Content");
  if (await tab.count()) await tab.click();
  await button(content, "Insert value").click();
  const popup = p.locator("#lg-dyn-var-picker[open]");
  await popup.getByText(/Sample date/).first().waitFor();
  return popup;
}

// Intercept only this tab's own operation. For lost confirmations run the real handler
// to completion before withholding its answer. Keep headers (including the revision).
type Call = { at: number; body: string | null; revision?: string; status?: number };
const variables = (url: URL) => url.pathname === varsPath && !url.searchParams.has("answer_refs");
const real = (r: BrowserRequest) => { const u = new URL(r.url()); return s.ask(u.pathname + u.search, { method: r.method(), headers: r.headers(), body: r.postData() }) };
const answer = async (route: Route, res: Response) => route.fulfill({ status: res.status, headers: Object.fromEntries(res.headers), body: Buffer.from(await res.arrayBuffer()) }).catch(() => { });
const capture = (r: BrowserRequest): Call => ({ at: Date.now(), body: r.postData(), revision: r.headers()["x-l1-revision"] });
function gate() {
  let release!: () => void;
  const promise = new Promise<void>(resolve => { release = resolve });
  return { promise, release };
}
async function started(calls: unknown[], count = 1) {
  await expect.poll(() => calls.length, { timeout: 4500, interval: 40, message: "expected request " + count }).toBeGreaterThanOrEqual(count);
}
async function disturb(p: Page, method: "GET" | "PUT", fault: Fault, stored = false, next?: Fault) {
  const calls: Call[] = [], held = new Set<Route>();
  p.once("close", () => held.clear());
  await p.route(variables, async route => {
    const r = route.request();
    if (r.method() !== method) return route.fallback();
    const trouble = calls.length === 0 ? fault : calls.length === 1 ? next : undefined;
    const call = capture(r); calls.push(call);
    if (!trouble) {
      const res = await real(r); call.status = res.status; return answer(route, res);
    }
    if (stored && calls.length === 1) call.status = (await real(r)).status;
    if (trouble === "silence") { held.add(route); return }
    const status = trouble === "500" ? 500 : trouble.startsWith("unknown") || trouble.startsWith("400") ? 400 : 200;
    const issue = { code: "unfamiliar", path: "samples.answer:note", message: secret };
    const body = trouble.endsWith("cut") ? '{"settings":' : trouble.endsWith("empty") ? "" :
      trouble === "unknown at field" ? JSON.stringify({ issues: [issue] }) :
        trouble === "unknown" || trouble === "500" ? JSON.stringify({ error: secret, code: "unfamiliar" }) : secret;
    return route.fulfill({ status, contentType: "application/json", body }).catch(() => { });
  });
  return calls;
}
async function pauseSave(p: Page) {
  const calls: Call[] = [], release = gate(), stored = gate(), finished = gate();
  await p.route(variables, async route => {
    if (route.request().method() !== "PUT") return route.fallback();
    const call = capture(route.request()); calls.push(call);
    const res = await real(route.request()); call.status = res.status;
    if (calls.length === 1) {
      stored.release(); await release.promise;
    }
    await answer(route, res); finished.release();
  });
  return { calls, release: release.release, stored: stored.promise, finished: finished.promise };
}
function record(p: Tab) {
  const requests: string[] = [], writes: string[] = [];
  const draft = p.evaluate("JSON.stringify(window.__L1_VARS__?.settings)");
  p.on("request", r => {
    const path = new URL(r.url()).pathname;
    if (path.startsWith(API)) {
      requests.push(r.method() + " " + path);
      if (r.method() !== "GET" && !/\/(example|preview|plan|check-save|double-count-check|compare)$/.test(path)) writes.push(requests.at(-1)!);
    }
  });
  p.asked.length = 0;
  return { requests, writes, draft };
}
async function unchanged(p: Tab, d: Draft, before: Obj, log: ReturnType<typeof record>) {
  await frames(p);
  actual("no leave warning", p.asked, []);
  actual("no writes " + JSON.stringify(log.requests), log.writes, []);
  actual("stored after looking", values(d), before);
  if (await panel(p).count()) {
    const beforeDraft = await log.draft;
    if (beforeDraft) actual("draft unchanged", await p.evaluate("JSON.stringify(window.__L1_VARS__?.settings)"), beforeDraft);
    check("clean after looking", await saveButton(p).isDisabled(), await panel(p).innerText());
    actual("no dirty dot", await visible(p.locator(".studio-unsaved")).count(), 0);
  }
}
async function reverse(p: Tab, one: string, two: string, timer: boolean) {
  const pending: { request: BrowserRequest; release: () => void; done: Promise<void> }[] = [];
  const matches = (url: URL) => timer ? /\/(timer-prices|l7\/settings)$/.test(url.pathname) : url.pathname === varsPath + "/example";
  const routeHandler = async (route: Route) => {
    const request = route.request(), wait = gate(), done = gate();
    const res = await real(request);
    pending.push({ request, release: wait.release, done: done.promise });
    await wait.promise;
    await answer(route, res); done.release();
  };
  await p.route(matches, routeHandler);
  const step = async (name: string, n: number) => {
    await row(p, name).click();
    if (timer) {
      const body = await detail(p, name);
      await uses(body);
    }
    await started(pending, n * (timer ? 2 : 1));
  };
  const count = timer ? 2 : 1;
  const give = async (start: number) => {
    const batch = pending.slice(start, start + count);
    batch.forEach(q => q.release()); await Promise.all(batch.map(q => q.done)); await frames(p);
  };
  try {
    await step(one, 1); await step(two, 2);
    const requests = pending.map(x => timer ? x.request.url() : x.request.postDataJSON().tree);
    if (timer) {
      check("Clock then Bell", requests.slice(0, 2).some(x => x.includes("timer=t1")) && requests.slice(2).some(x => x.includes("timer=t2")), requests);
    } else actual("Sum then Other", requests, values(pair).calcs.map((x: Obj) => x.tree));
    await give(count);
    const body = await detail(p, two);
    await body.getByText(timer ? /no (pop|use)|not used|none|nothing/i : /\b13\b/).first().waitFor();
    const current = await seen(body);
    check("current details", current.includes(two) && (timer ? /no (pop|use)|not used|none|nothing/i.test(current) : /\b13\b/.test(current)), current);
    await give(0);
    const after = await seen(body);
    actual("late " + one + " answer", after, current);
    check("only " + two, after.includes(two) && !after.includes("Clock reminder") && !after.includes(one), after);
    actual("one editor", await details(p).count(), 1);
    if (!timer) await example(p, "Other", "13");
  } finally { pending.forEach(x => x.release()); await p.unroute(matches, routeHandler) }
}
const normal = (s: string) => s.replace(/\s+/g, " ").trim();
const occurrences = async (p: Page, line: string) => normal(await p.locator("body").innerText()).split(line).length - 1;
async function message(p: Page, line: string, at?: number) {
  const timeout = at ? Math.max(100, at + 15500 - Date.now()) : 3500;
  const result = await p.waitForFunction(({ line, secret }) => {
    const doc = (globalThis as any).document;
    const text = doc.body.innerText.replace(/\s+/g, " ");
    return text.includes(line) || text.includes(secret.slice(0, 16)) ||
      /Could not (save|load) variables|Someone else saved this funnel|A sample must be text/.test(text) ||
      [...doc.querySelectorAll("[data-l1-status]")].some(e => e.innerText.trim() === "Saved");
  }, { line, secret }, { timeout, polling: 25 }).then(() => true, () => false);
  const elapsed = at ? Date.now() - at : 0;
  const text = normal(await p.locator("body").innerText());
  const messages = [refusal, unsure, conflict, tooLong, unloaded, "Saved."].flatMap(t => Array<string>(text.split(t).length - 1).fill(t));
  check("expected only " + line, result && messages.length === 1 && messages[0] === line && !/ZZZZZZ|SyntaxError|TypeError|Failed to fetch|AbortError|Unexpected (token|end)|JSON.parse/.test(text), { messages, text });
  if (at) check("15 second limit (plus polling and round trip)", elapsed <= 15250, elapsed);
  const atLine = visible(p.getByText(line, { exact: true })).first();
  if (await atLine.count()) {
    const lines = await atLine.evaluate((e: any) => {
      const range = e.ownerDocument.createRange();
      range.selectNodeContents(e);
      return [...new Set([...range.getClientRects()].map(b => Math.round(b.top)))];
    });
    check("message fits", lines.length <= (p.viewportSize()!.width === 390 && line !== "Saved." ? 2 : 1), { line, lines });
  }
  if (!text.includes(line)) throw Error("expected " + line + " saw " + JSON.stringify(text));
}
async function statePicture(p: Page, state: string, line: string) {
  const message = visible(p.getByText(line, { exact: true })).first();
  await message.scrollIntoViewIfNeeded();
  await design(p, "values-answers", panel(p), state, [], message);
}

async function checkClosedNames(p: Page, d: Draft, group: string) {
  const entries = list(d, group);
  const faults = await rows(p).evaluateAll((els: any[], entries) => {
    const bad: string[] = [];
    for (const el of els) {
      const full = entries.find(e => e.id === el.getAttribute("data-l1-row"))?.label;
      const name = [...el.querySelectorAll("*")].find(x => x.checkVisibility() &&
        (x.innerText?.trim() === full || x.title === full));
      if (!name) bad.push("missing " + full + " in " + el.innerText);
      else if (name.scrollWidth > name.clientWidth + 1 || name.innerText.trim() !== full) {
        const s = el.ownerDocument.defaultView.getComputedStyle(name);
        if ((s.textOverflow !== "ellipsis" && !name.innerText.trim().endsWith("…")) || name.title !== full)
          bad.push(JSON.stringify([full, name.innerText, name.title, s.textOverflow]));
      }
    } return bad;
  }, entries.map(({ label, id }) => ({ label, id })));
  actual("closed names", faults, []);
}
async function terms(p: Page, body: Locator) {
  const select = visible(body.locator("select")).first();
  const full = "I understand and agree to the Terms & conditions and Privacy Policy";
  if (!await select.count()) {
    check("Terms agreement uses a list", false, await body.innerText()); return;
  }
  const choice = await select.evaluate((e: any) => {
    const doc = e.ownerDocument, style = doc.defaultView.getComputedStyle(e), canvas = doc.createElement("canvas").getContext("2d");
    canvas.font = style.fontWeight + " " + style.fontSize + " " + style.fontFamily;
    const text = e.selectedOptions[0]?.text || "";
    return { text, width: canvas.measureText(text).width, room: e.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight) };
  });
  actual("selected Terms answer", choice.text, full);
  const echo = visible(body.getByText(full, { exact: true })).first();
  check("whole answer", choice.width <= choice.room + 1 || !!await echo.count() && await echo.evaluate((e: any) => e.scrollWidth <= e.clientWidth + 1 && e.scrollHeight <= e.clientHeight + 1), choice);
  await select.focus(); await p.keyboard.press("Tab"); await p.keyboard.press("Shift+Tab"); await frames(p);
  const ring = await select.evaluate((e: any) => {
    const doc = e.ownerDocument, w = doc.defaultView, s = w.getComputedStyle(e), rect = e.getBoundingClientRect();
    const edge = parseFloat(s.outlineWidth) + parseFloat(s.outlineOffset);
    const bad: string[] = [];
    if (!e.matches(":focus-visible") || s.outlineStyle === "none" && s.boxShadow === "none") bad.push("no visible ring");
    for (let a = e.parentElement; a; a = a.parentElement) {
      const r = a.getBoundingClientRect(), style = w.getComputedStyle(a);
      if (style.overflowX !== "visible" && (rect.left - edge < r.left - 1 || rect.right + edge > r.right + 1) ||
        style.overflowY !== "visible" && (rect.top - edge < r.top - 1 || rect.bottom + edge > r.bottom + 1)) bad.push("clipped by " + a.tagName);
    }
    if (rect.left < edge - 1 || rect.right + edge > w.innerWidth + 1 || rect.top < edge - 1 || rect.bottom + edge > w.innerHeight + 1) bad.push("outside viewport");
    const walker = doc.createTreeWalker(doc.body, 4), range = doc.createRange();
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      if (!n.data.trim() || n.parentElement.closest("option,select,textarea,script,style") || !n.parentElement.checkVisibility()) continue;
      range.selectNodeContents(n);
      for (const r of range.getClientRects()) if (Math.min(rect.right + edge, r.right) - Math.max(rect.left - edge, r.left) >= 1 &&
        Math.min(rect.bottom + edge, r.bottom) - Math.max(rect.top - edge, r.top) >= 1) bad.push("over " + n.data);
    }
    return bad;
  });
  actual("focus", ring, []);
}
