// T123. The cases use the saved copies. Browser and storage adapters are below the cases.
import { readFileSync } from "node:fs";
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
      if (insert && t && !e.matches("input,textarea,select,svg *,style,script") && /[a-z]/i.test(t) && s.fontSize !== "13px")
        say("Look", t + " in " + s.fontSize + " in Insert a value");
      if (!insert && t && e.matches(".form-label,[data-design=label],label") && !e.querySelector("[type=checkbox]") && s.textTransform !== "uppercase" &&
        (s.fontSize !== "10.5px" || s.fontWeight !== "600")) say("Look", t + " label " + s.fontSize + " / " + s.fontWeight);
      if (e.matches("button[data-t123-compact]") && parseFloat(s.borderTopWidth) > 0 && !["5px 6px", "5px 12px"].includes(s.padding) && !e.hasAttribute("aria-pressed")) say("Look", "compact button padding " + s.padding);
      if (e.matches("select") && !(e.selectedOptions[0]?.text || "").trim()) say("Controls", "list opens blank " + e.outerHTML);
      if (e.matches("button,[role=button]") && /^(Remove|Reset|Delete|Duplicate)$/.test(t) && s.backgroundColor === "rgb(27, 58, 92)") say("Controls", "filled " + t);
      if (e.matches("input[type=checkbox],[role=switch]") && e.closest("label") && css(e.closest("label")).display !== "contents" &&
        e.closest("label").getBoundingClientRect().right - e.getBoundingClientRect().right > 16) say("Controls", "switch away from right edge " + e.closest("label").innerText);
    }
    for (const e of boxes) {
      const s = css(e), condition = e.closest("[data-design=condition],.cond,.lg-rb-row"), numeric = e.type === "number";
      if (condition || numeric || e.hasAttribute("data-t123-compact") && s.borderTopLeftRadius === "5px") {
        if (!["5px", "7px"].includes(s.borderTopLeftRadius) || s.backgroundColor !== "rgb(255, 255, 255)" || s.borderTopColor !== "rgb(225, 230, 238)")
          say("Look", "compact box " + [s.borderTopLeftRadius, s.backgroundColor, s.borderTopColor].join("/"));
        continue;
      }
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
        const choices = row.querySelector("input[type=checkbox],[role=switch]");
        const lines: number[] = [];
        for (const e of controls) {
          const rect = e.getBoundingClientRect(), y = rect.top + rect.height / 2;
          if (!lines.some(v => Math.abs(v - y) < 5)) lines.push(y);
          if (css(e).backgroundColor !== "rgb(255, 255, 255)" || css(e).borderTopLeftRadius !== "5px") say("Look", "condition field " + css(e).backgroundColor + " / " + css(e).borderTopLeftRadius);
        }
        if (lines.length !== (win.innerWidth === 390 && !choices ? 2 : 1)) say("Phone and computer", "condition lines " + JSON.stringify(lines));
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
  const region: Region = { root, content: insert ? undefined : contentSelector, ownList: personalLists };
  const small: Region = { ...region, root: fit, fits: true };
  await markCompact(p);
  const base = await measured(p, region, insert);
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
    const files: Obj[] = JSON.parse(readFileSync(new URL("./fixtures/prod-config-fixture/leadgen_dyn_quote_settings.json", import.meta.url), "utf8"));
    for (const d of [walk, fitWalk]) {
      const id = s.rowId("leadgen_quotes", d.id);
      const original = JSON.parse(files.find(x => x.quote_id === id && x.area === "variables")!.json);
      const saved = values(d);
      actual("local walking inventory " + id, saved, original);
      actual("loaded calculations " + id, metadata.get(d.id)!.settings.calcs, original.calcs);
      actual("loaded timers " + id, metadata.get(d.id)!.settings.timers, original.timers);
      actual("saved samples " + id, metadata.get(d.id)!.settings.samples, original.samples);
      await inspectInventory(p, d);
    }
  });
  test("T123.1 row 1 one row with name, kind and example", async p => {
    await inspectInventory(p, base);
    await example(p, "Sum", "6"); await example(p, "Clock", "10:00");
    await design(p, "logic-values", panel(p), "", width === 390 ? [] : common["logic-values"], toolbar(p));
    await tableProof(p, "logic-values", panel(p));
    const bar = toolbar(p);
    await probe(p, "Layout", "logic-values space above filters", bar, async () => {
      const nav = await visible(p.locator(".lg-qrow")).last().boundingBox();
      const first = await bar.boundingBox();
      const gap = nav && first ? first.y - nav.y - nav.height : NaN;
      return Math.abs(gap - 10) < 1 ? "" : "expected 10px above filter bar, saw " + gap;
    }, { position: "relative", top: "26px" });
    await newMenu(p);
    await design(p, "logic-values", menu(p), "-menu");
    await probe(p, "Phone and computer", "logic-values menu position", menu(p), async () => {
      const newBox = await button(panel(p), /^\+\s*New\b/).boundingBox(), m = await menu(p).boundingBox();
      const filters = await toolbar(p).boundingBox();
      return m && newBox && filters && m.y >= newBox.y + newBox.height - 1 && m.y >= filters.y + filters.height - 1 &&
        m.y - newBox.y - newBox.height <= 16 && m.x >= 0 && m.x + m.width <= width + 1 && m.x < newBox.x + newBox.width && m.x + m.width > newBox.x ?
        "" : "menu must open below New " + JSON.stringify({ m, newBox, filters });
    }, { position: "fixed", top: "0px", left: "0px" });
    for (const choice of ["Calculation", "Timer"]) await menu(p).getByText(choice, { exact: true }).waitFor();
  });
  test("T123.1 row 1 empty calculations and search", async p => {
    await load(p, await draft("Empty"));
    await filter(p, "Calculations");
    actual("empty calculations", await rows(p).count(), 0);
    await design(p, "logic-values", panel(p), "-empty", [], toolbar(p));
    await filter(p, "All"); await search(p).fill("Missing entry");
    actual("no matches", await rows(p).count(), 0);
    const empty = panel(p).getByText("Nothing found.", { exact: true }).first();
    await empty.waitFor();
    await design(p, "logic-values", panel(p), "-searched", [], toolbar(p));
    await probe(p, "Words", "logic-values empty search", empty, async () => await occurrences(p, "Nothing found.") === 1 ? "" : "Nothing found. must appear once", { display: "none" });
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
        await head(line).click();
        const body = await detail(p, name, line);
        await checkOpen(body, name, group, width, entry);
        await folds(p, body);
        if (entry.tree) await storedCalculation(body, entry);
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
      await head(row(p, "Clock")).dblclick(); await frames(p);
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
    actual("201 refused locally", writes.requests.filter(x => x.endsWith(varsPath)), []);
    actual("no writes", writes.writes, []);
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
    actual("read after loss", storedNote(d), stored ? "East" : original);
    await f.fill(original);
    await design(p, "values-answers", await detail(p, "Note"), stored ? "-correction-stored" : "-correction-unstored");
    await guardCorrection(p);
    await saveValues(p); await message(p, refusal);
    actual("sent correction", JSON.parse(calls[1]!.body!).samples["answer:note"], original);
    actual("kept correction", await f.inputValue(), original);
    actual("refused correction", storedNote(d), stored ? "East" : original);
    await saveValues(p); await message(p, "Saved.");
    actual("corrected", storedNote(d), original); actual("requests", calls.length, 3);
  });

  for (const name of ["Clock", "Sum"]) test("T123.1 row 3 P2 restore used " + name, p => inUse(p, name));
  for (const status of [400, 500]) for (const typed of [true, false])
    test("T123.1 row " + (status === 400 ? 11 : 12) + " P3 late " + status + " typing " + typed, p => lateSave(p, status, typed));
  for (const kind of ["Calculation", "Timer"] as const)
    test("T123.1 row 3 P4 blank " + kind, p => blankForm(p, kind));
  test("T123.2 row 2 P5 whole question labels", async p => {
    const d = await draft("Labels");
    await openPart(p, d.end!, d.id, "t_words4");
    const popup = await insert(p);
    const group = popup.locator("fieldset,[role=group]").filter({ hasText: /Earlier answers/i }).first();
    await design(p, "values-insert", popup, "-labels", common["values-insert"], group);
    for (const name of ["Favourite place", "Full identity"]) {
      const pick = visible(group.locator("button,[role=option]").filter({ hasText: name }));
      await probe(p, "Words", "values-insert " + name, pick, async () => {
        const names = (await visible(group.locator("button,[role=option]")).allInnerTexts()).map(normal);
        return names.filter(t => t === name).length === 1 ? "" : "expected " + name + " saw " + JSON.stringify(names);
      }, { display: "none" });
    }
  });
  test("T123.2 row 3 P10 one of listed and retained answers", async p => {
    const d = await draft("Condition");
    await load(p, d);
    const before = values(d), log = record(p);
    const body = await expand(p, "Refreshment");
    await design(p, "values-if", body, "-one-of", common["values-if"]);
    await oneOf(p, body);
    await folds(p, body);
    await design(p, "values-if", body, "-one-of-all", [], firstSetting(body));
    await oneOf(p, body);
    await unchanged(p, d, before, log);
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
    actual("local refusal at name", await visible(body.getByText("Enter a name.", { exact: true })).count(), 1);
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
      await tableProof(p, screen, panel(p));
      if (screen === "values-points" || screen === "values-words") await tableProof(p, screen, body, true);
      if (screen === "values-words") await storedCalculation(body, values(d).calcs.find((c: Obj) => c.label === name));
      await openProof(p, screen, body);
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
  const extra = kind === "Labels" ? [
    { type: "QuestionHeadline", question_id: "t_heading", props: { text: "Favourite place" } },
    { type: "FreeTextQuestion", question_id: "q_place", question_key: "place", internal_field: "town", answer_type: "string", props: {} },
    { type: "NameFieldsGroup", question_id: "q_full", question_key: "full", props: { label: "Full identity", fields: ["first", "last"] } },
  ] : [];
  const dates = await make(3, "Dates", date("seconddate"), ...extra), end = await make(4, "End");
  const d = { ...await s.funnel("Variables " + kind + " " + (++serial), welcome, [details, dates, end]), end };
  unlink(d);
  const calcs: Obj[] = [{ id: "c1", label: "Sum", tree: { op: "add", args: [{ num: 4 }, { num: 2 }] } }];
  const clock: Obj = { id: "t1", label: "Clock", start: details, seconds: 600 }, timers = [clock];
  if (kind === "Empty") { calcs.length = 0; timers.length = 0 }
  if (kind === "Destination") Object.assign(clock, { at_zero: "go_screen", at_zero_screen: welcome });
  if (kind === "In use") {
    for (const [id, label] of [["c2", "Combined"], ["c3", "Difference"]] as const)
      calcs.push({ id, label, tree: { op: id === "c2" ? "add" : "sub", args: [{ var: "calc:c1" }, { var: "timer:t1" }] } });
    timers.push({ id: "t2", label: "Bell", start: dates, seconds: 180 });
  }
  if (kind === "Condition") {
    calcs.push({ id: "c2", label: "Refreshment", tree: { op: "if", cond: { groups: [{ field: "drinkReport", op: "in", values: ["Water", "Former"] }] }, args: [{ num: 4 }, { num: 2 }] } });
  }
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
// Hit the disclosure, never the centre of a row containing an open form.
const head = (line: Locator) => visible(line.locator(':scope > :has([data-l1-example]),:scope > [aria-expanded],:scope > button,:scope > [role=button],:scope > summary')).first();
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
// The column headings may be visually hidden on a phone. Count their
// common header once, without counting price, condition or mapping tables.
async function headings(bar: Locator) {
  return bar.evaluate((r: any) => {
    const candidates = [...r.querySelectorAll("*")].filter(e =>
      !e.closest("[data-l1-row],[data-l1-calc-editor],[data-l1-timer-editor],option,style,script") &&
      /^namekindexample$/i.test(e.textContent.replace(/\s/g, "")));
    return candidates.filter(e => !candidates.some(child => child !== e && e.contains(child))).length;
  });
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
  actual("one outer Name / Kind / Example table", await headings(bar), 1);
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
async function detail(p: Page, name: string, line = row(p, name)) {
  const trigger = head(line);
  // Choose the direct child under the head. The editor does not own the
  // sibling actions, and a fixed value has no form field to locate it by.
  const blocks = visible(trigger.locator("xpath=following-sibling::*[not(@data-l1-row)]"));
  if (await blocks.count() === 1) return blocks.first();
  if (await blocks.count() > 1) {
    const one = blocks.filter({ has: p.locator("[data-l1-calc-editor],[data-l1-timer-editor]") });
    if (await one.count() === 1 && await button(one, "Duplicate").count()) return one;
    return line;
  }
  const id = await trigger.getAttribute("aria-controls");
  if (id) {
    const target = visible(p.locator("[id=" + JSON.stringify(id) + "]"));
    if (await target.count()) return await target.evaluate((e: any) => e.matches("[data-l1-calc-editor],[data-l1-timer-editor]")) ? target.locator("..") : target;
  }
  const below = visible(line.locator("xpath=following-sibling::*[1][not(@data-l1-row)]"));
  if (await below.count()) return below;
  throw Error("No open details for " + name + " " + JSON.stringify(await line.innerText()));
}
async function expand(p: Page, name: string) {
  const line = row(p, name);
  await head(line).click();
  await frames(p);
  return detail(p, name);
}
async function closeRow(p: Page, line: Locator) {
  await head(line).click();
  actual("closed editor", await details(p).count(), 0);
  const trigger = head(line);
  const expanded = await trigger.getAttribute("aria-expanded");
  if (expanded !== null) actual("closed disclosure", expanded, "false");
  actual("closed row", await visible(trigger.locator("xpath=following-sibling::*")).count(), 0);
}
async function storedCalculation(body: Locator, entry: Obj) {
  const tree = entry.tree, rounded = tree.op === "round";
  const source = rounded ? tree.args[0] : tree;
  const controls = await visible(body.locator("select,input,textarea,button[aria-pressed=true]")).evaluateAll((els: any[]) =>
    els.map(e => ({ name: e.getAttribute("aria-label"), value: e.tagName === "BUTTON" ? e.innerText : e.value, text: e.selectedOptions?.[0]?.text || e.innerText })));
  const key = entry.label + " stored ";
  if (rounded) check(key + "precision", controls.some(e => e.name === "Round to" && e.value === String(tree.digits ?? 0) ||
    e.text === String(tree.digits ?? 0) + " decimal" + (tree.digits === 1 ? "" : "s") || !tree.digits && e.text === "Whole"), controls);
  if (entry.unit_from) actual(key + "unit", controls.filter(e => e.value === entry.unit_from && /unit/i.test(e.name)).length, 1);
  if (source.op === "if") {
    const words = await body.innerText();
    check(key + "condition", /if/i.test(words) && /then/i.test(words) && /else/i.test(words), words);
    const rules = source.cond.groups.flatMap((g: Obj) => g.rules ?? g);
    const conditions = await visible(body.locator("[data-lg-rb-row],.lg-rb-row")).evaluateAll((els: any[]) => els.map(e => ({
      field: e.querySelector("[data-lg-rb-field]")?.value,
      op: e.querySelector("[data-lg-rb-op]")?.value
    })));
    actual(key + "conditions", conditions, rules.map((r: Obj) => ({ field: r.field, op: r.op })));
    for (const rule of rules) if (rule.field) check(key + "field " + rule.field, controls.some(e => e.value === rule.field), controls);
  }
  if (source.op === "answer_words") {
    for (const [answer, text] of Object.entries(source.lookup.words)) {
      actual(key + answer, await body.locator("[data-p15-word=" + JSON.stringify(answer) + "]").inputValue(), text);
    }
    actual(key + "answer source", await body.getByLabel("From", { exact: true }).inputValue(), source.args[0].var);
    actual(key + "fallback", await body.getByLabel("When empty", { exact: true }).inputValue(), source.lookup.when_empty);
  }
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
  if (readonly) {
    actual(name + " read-only", await visible(body.locator(fields + ",button,[role=switch],[contenteditable=true]")).count(), 0);
    const expanded = await body.locator("xpath=ancestor-or-self::*[@data-l1-row][1]").innerText();
    check("fixed name and value " + name, expanded.includes(name) && text.includes(String(entry.example)), { expanded, text });
  }
  else check(name + " has settings", await editable.count() > 0, text);
  if (group === "Answers" || group === "Ready-made") {
    actual(name + " sample controls", await editable.count(), readonly ? 0 : 1);
    if (entry.choices?.length && !readonly) actual(name + " authors own list", await visible(body.locator("select")).count(), 1);
    if (entry.sample !== undefined && !readonly) actual(name + " saved sample", await editable.first().inputValue(), String(entry.sample));
  }
  if (group === "Calculations" || group === "Timers") {
    for (const action of ["Duplicate", "Delete", group === "Calculations" ? "Save calculation" : "Save timer"])
      actual(name + " " + action, await body.getByRole("button", { name: action, exact: true }).count(), 1);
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
    await head(row(p, name)).click();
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
    await step(one, 1);
    if (!timer) actual("only placeholder while loading", normal(await panel(p).locator("[data-l1-calc-example]").innerText()), "…");
    await step(two, 2);
    const requests = pending.map(x => timer ? x.request.url() : x.request.postDataJSON().tree);
    if (timer) {
      check("Clock then Bell", requests.slice(0, 2).some(x => x.includes("timer=t1")) && requests.slice(2).some(x => x.includes("timer=t2")), requests);
    } else actual("Sum then Other", requests, values(pair).calcs.map((x: Obj) => x.tree));
    await give(count);
    const body = await detail(p, two);
    await body.getByText(timer ? /no (pop|use)|not used|none|nothing/i : /\b13\b/).first().waitFor();
    const current = await seen(body);
    check("current details", current.includes(two) && (timer ? /no (pop|use)|not used|none|nothing/i.test(current) : /\b13\b/.test(current)), current);
    if (!timer) await probe(p, "Words", "values-arithmetic resolved example", panel(p).locator("[data-l1-calc-example]"), async () => {
      const text = normal(await panel(p).locator("[data-l1-calc-example]").innerText());
      return text === "13" ? "" : "expected bare 13, saw " + text;
    }, { text: "Example with this visitor: 13" });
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
  const inspect = () => rows(p).evaluateAll((els: any[], entries) => {
    const bad: string[] = [];
    for (const el of els) {
      const full = entries.find(e => e.id === el.getAttribute("data-l1-row"))?.label;
      const name = [...el.querySelectorAll("*")].reverse().find(x => x.checkVisibility() &&
        (x.innerText?.trim() === full || x.innerText?.trim().endsWith("…") && x.title === full));
      if (!name) bad.push("missing " + full + " in " + el.innerText);
      else if (name.scrollWidth > name.clientWidth + 1 || name.innerText.trim() !== full) {
        const s = el.ownerDocument.defaultView.getComputedStyle(name);
        if ((s.textOverflow !== "ellipsis" && !name.innerText.trim().endsWith("…")) || name.title !== full)
          bad.push(JSON.stringify([full, name.innerText, name.title, s.textOverflow]));
      }
    } return bad;
  }, entries.map(({ label, id }) => ({ label, id })));
  actual("closed names", await inspect(), []);
  if (d === points) {
    const label = head(row(p, longName));
    const target = label.getByText(longName, { exact: true }).or(label.getByTitle(longName, { exact: true })).last();
    await probe(p, "Phone and computer", "logic-values closed name", target, async () => (await inspect()).join(" | "),
      { display: "block", "text-overflow": "clip", "white-space": "nowrap", "min-width": "0px", width: "25px", overflow: "hidden" });
  }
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
  const ring = () => select.evaluate((e: any) => {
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
  await probe(p, "Look", "values-answers Terms focus", select, async () => (await ring()).join(" | "), { outline: "none", "box-shadow": "none" });
}

// Exercise the very same predicate before, during and after a reversible DOM fault.
// Keep the handle: a change to a name can make the original locator stop matching.
async function probe(p: Page, rule: string, what: string, target: Locator, read: () => Promise<string>, change: Record<string, string>) {
  const baseline = await read();
  const id = what + " " + p.viewportSize()!.width;
  actual("Design " + rule + " " + id, baseline, "");
  const el = await target.elementHandle();
  if (!el) throw Error("Missing break target " + id);
  const old = await el.evaluate((e: any, change) => {
    const saved = { style: e.style.cssText, text: e.textContent, disabled: e.disabled };
    e.style.setProperty("transition", "none", "important");
    for (const [k, v] of Object.entries(change)) {
      if (k === "text") e.textContent = v;
      else if (k === "disabled") e.disabled = true;
      else e.style.setProperty(k, v, "important");
    }
    return saved;
  }, change);
  try {
    await frames(p);
    const red = await read();
    check("Design " + rule + " missed " + id, !!red && red !== baseline, { baseline, red });
    if (red && red !== baseline) noteBreak(rule, id + " " + JSON.stringify(change), red);
  } finally {
    await el.evaluate((e: any, { old, change }) => {
      if ("text" in change) e.textContent = old.text;
      if ("disabled" in change) e.disabled = old.disabled;
      e.style.cssText = old.style;
    }, { old, change });
    await frames(p);
  }
}

async function guardCorrection(p: Tab) {
  await visible(p.locator(".studio-unsaved")).first().waitFor();
  await probe(p, "Controls", "values-answers correction must be saveable", saveButton(p),
    async () => await saveButton(p).isEnabled() ? "" : "Save values disabled after taking back an unconfirmed save", { disabled: "yes" });
  p.removeAllListeners("dialog");
  let asked = false;
  p.on("dialog", d => { asked = true; void d.dismiss() });
  try {
    await p.locator(".lg-editor-head .lg-top-back").click({ noWaitAfter: true });
    await expect.poll(() => asked || p.getByRole("dialog").filter({ visible: true }).count().then(n => n > 0)).toBe(true);
    if (!asked) await button(p, /^(Stay|Cancel|Keep editing)$/i).click();
    await saveButton(p).waitFor();
  } finally {
    p.removeAllListeners("dialog");
    p.on("dialog", d => { p.asked.push(d.message()); void d.accept() });
  }
}

async function inUse(p: Tab, name: string) {
  const d = await draft("In use");
  await load(p, d);
  const before = values(d);
  await (await note(p)).fill("East");
  const refs = () => rows(p).evaluateAll(els => els.map(e => e.getAttribute("data-l1-row")));
  const order = await refs();
  const body = await expand(p, name);
  await button(body, "Delete").click();
  const confirm = visible(p.locator("dialog,[role=dialog],[role=alertdialog]"));
  if (await confirm.count()) await button(confirm, /^Delete/).click();
  actual("removed from draft", await row(p, name).count(), 0);
  const response = p.waitForResponse(r => variables(new URL(r.url())) && r.request().method() === "PUT");
  await saveValues(p);
  const res = await response;
  actual("in-use refusal", res.status(), 409);
  const issues = (await res.json() as Obj).issues;
  check("variable_in_use", issues?.some((x: Obj) => x.code === "variable_in_use"), issues);
  const line = "“" + name + "” is still used. Remove it there first.";
  await panel(p).getByText(line, { exact: true }).first().waitFor();
  actual("once at restored row", await occurrences(p, line), 1);
  actual("original position", await refs(), order);
  actual("nothing stored on refusal", values(d), before);
  const entry = row(p, name);
  const reason = entry.getByText(line, { exact: true }).first();
  await reason.waitFor();
  const fold = entry.locator("details").filter({ has: p.locator("summary").filter({ hasText: /^Uses$/ }) }).first();
  actual("places folded", await fold.getAttribute("open"), null);
  const marked = await entry.evaluate((e: any) => [e, ...e.querySelectorAll("*")].some(x =>
    x.getAttribute("aria-invalid") === "true" || /error|refus|invalid|issue|danger|warning|in-use|blocked/i.test(x.className + " " + x.getAttributeNames().join(" ")) ||
    [x.ownerDocument.defaultView.getComputedStyle(x).color, x.ownerDocument.defaultView.getComputedStyle(x).borderColor].includes("rgb(192, 57, 43)")));
  check("restored row marked", marked, await entry.innerText());
  await design(p, name === "Clock" ? "values-timer" : "values-calc", entry, "-used", [], reason);
  await probe(p, "Words", name + " named refusal", reason, async () => await occurrences(p, line) === 1 ? "" : "missing " + line, { display: "none" });
  await fold.locator("summary").click();
  const places = await fold.innerText();
  for (const dependency of ["Combined", "Difference"]) check("all uses " + dependency, places.includes(dependency), places);
  await design(p, name === "Clock" ? "values-timer" : "values-calc", entry, "-places", [], fold);
  actual("kept unrelated typing", await (await note(p)).inputValue(), "East");
  await saveValues(p); await message(p, "Saved.");
  actual("next save excludes deletion", values(d), { ...before, samples: { ...before.samples, "answer:note": "East" } });
}

async function lateSave(p: Tab, status: number, typed: boolean) {
  const d = await draft("Delayed");
  await load(p, d);
  const before = values(d), release = gate(), received: Call[] = [];
  await p.route(variables, async route => {
    if (route.request().method() !== "PUT" || received.length) return route.fallback();
    received.push(capture(route.request()));
    await release.promise;
    const reply = status === 400 ? { issues: [{ path: "timers.0.seconds", code: "unexpected", message: secret }] } : { error: secret };
    await route.fulfill({ status, json: reply }).catch(() => { });
  });
  const clock = await expand(p, "Clock");
  await clock.getByLabel("Minutes", { exact: true }).fill("12");
  try {
    await saveValues(p);
    await started(received);
    actual("timer submitted", JSON.parse(received[0]!.body!).timers[0].seconds, 720);
    await expand(p, "Sum");
    if (typed) await panel(p).getByLabel("Calculation name", { exact: true }).fill("New sum");
  } finally { release.release() }
  const line = status === 400 ? refusal : unsure;
  await message(p, line);
  const selected = visible(panel(p).locator("[data-l1-calc-editor]"));
  actual("timer not reopened", await visible(panel(p).locator("[data-l1-timer-editor]")).count(), 0);
  actual("current calculation", await selected.getByLabel("Calculation name", { exact: true }).inputValue(), typed ? "New sum" : "Sum");
  actual("late refusal didn't write", values(d), before);
  const state = "-late-" + status + (typed ? "-typed" : "-switched");
  await statePicture(p, state, line);
  const statusLine = panel(p).locator("[data-l1-status]");
  await probe(p, "Words", "values-answers" + state, statusLine, async () => await statusLine.isVisible() && normal(await statusLine.innerText()) === line ? "" : "list lacks " + line, { display: "none" });
}

async function blankForm(p: Tab, kind: "Calculation" | "Timer") {
  const d = await draft("Blank");
  await load(p, d);
  const before = values(d), log = record(p);
  const add = async () => { await newMenu(p); await menu(p).getByText(kind, { exact: true }).click() };
  await add();
  const form = details(p).first(), field = form.getByLabel(kind + " name", { exact: true });
  const submit = () => button(form, "Save " + kind.toLowerCase()).click();
  await submit();
  await field.waitFor();
  const error = form.getByText("Enter a name.", { exact: true }).first();
  await error.waitFor();
  actual("blank name once", await occurrences(p, "Enter a name."), 1);
  await design(p, kind === "Timer" ? "values-timer" : "values-calc", form, "-blank-name");
  await probe(p, "Words", kind + " missing name", error, async () => {
    const fieldBox = await field.boundingBox(), line = await error.boundingBox();
    return fieldBox && line && line.y <= fieldBox.y + fieldBox.height + 16 && line.y + line.height >= fieldBox.y - 16 ? "" : "missing or misplaced Enter a name. " + JSON.stringify([fieldBox, line]);
  }, { display: "none" });
  await field.fill("Draft"); await submit();
  actual("missing value stays", await field.inputValue(), "Draft");
  const missing = visible(form.locator("[aria-invalid=true],[role=alert],[data-error],.form-error,.error,[class*=error],[class*=issue],[class*=refus],[class*=problem]"));
  const value = form.getByLabel(kind === "Timer" ? "Starts when" : "Value", { exact: true }).first();
  const box = await value.boundingBox();
  const errors = await missing.evaluateAll((els: any[]) => els.map(e => ({ text: e.innerText, rect: e.getBoundingClientRect().toJSON() })));
  check("missing value at its field", !!box && errors.some(e => e.rect.y <= box.y + box.height + 16 && e.rect.bottom >= box.y - 16) && !((await form.innerText()).includes("Enter a name.")), { box, errors, text: await form.innerText() });
  await design(p, kind === "Timer" ? "values-timer" : "values-calc", form, "-missing-value");
  await button(form, "Cancel").click(); actual("cancel closes", await details(p).count(), 0);
  await add(); await head(row(p, "Note")).click();
  actual("switch closes untouched form", await details(p).count(), 0);
  actual("no word on leaving untouched", await occurrences(p, "Enter a name."), 0);
  await unchanged(p, d, before, log);
}

async function oneOf(p: Page, body: Locator) {
  const switches = visible(body.locator("input[type=checkbox],[role=switch]"));
  const read = async () => switches.evaluateAll((els: any[]) => els.map(e => ({
    name: (e.closest("label") ?? e.parentElement).innerText.trim(),
    on: e.checked ?? (e.getAttribute("aria-checked") === "true")
  })));
  const picks = await read();
  for (const [name, on] of [["Water", true], ["Tea", false], ["Former", true]] as const)
    actual("one of " + name, picks.filter(e => e.name.includes(name)).map(e => e.on), [on]);
  const box = switches.first().locator("xpath=ancestor::*[.//select and .//button[@data-lg-rb-remove or normalize-space(.)='Remove']][1]");
  const remove = visible(box.locator("button").filter({ hasText: /^Remove$/ })).first();
  actual("Remove in condition", await remove.count(), 1);
  actual("one of field", await box.locator("[data-lg-rb-field]").inputValue(), "drinkReport");
  actual("one of comparison", await box.locator("[data-lg-rb-op]").inputValue(), "in");
  const inputs = box.locator("input:not([type=checkbox],[type=hidden]),textarea,[contenteditable=true]").filter({ visible: true });
  const other = box.locator("details").filter({ hasText: /Other values/i });
  actual("no free entry fold", await other.count(), 0);
  const alternatives = await box.locator("select").evaluateAll((els: any[]) => els.filter(e => e.checkVisibility() && [...e.options].some(o => /^(Water|Tea|Former)$/.test(o.text))).length);
  actual("no second list", alternatives, 0);
  await probe(p, "Controls", "one of switch rows", switches.first(), async () => {
    const got = await read();
    return got.length === 3 ? "" : "expected three switch rows, saw " + JSON.stringify(got);
  }, { display: "none" });
  const free = async () => await inputs.count() ? "free entry duplicates listed choices" : "";
  actual("one of has no free box", await free(), "");
  const extra = await box.evaluateHandle((e: any) => {
    const input = e.ownerDocument.createElement("input");
    input.style.cssText = "display:block!important;width:72px!important;height:24px!important";
    input.value = "Water"; e.append(input); return input;
  });
  const red = await free(); await extra.evaluate((e: any) => e.remove());
  check("one of missed second route", !!red, red);
  if (red) noteBreak("One place", "one of " + p.viewportSize()!.width + " added free Water input", red);
  await probe(p, "Phone and computer", "one of Remove", remove, async () => {
    const [r, field, outer, first] = await Promise.all([remove.boundingBox(), visible(box.locator("select")).first().boundingBox(), box.boundingBox(), switches.first().boundingBox()]);
    const phone = p.viewportSize()!.width === 390;
    return r && field && outer && first && Math.min(r.y + r.height, field.y + field.height) - Math.max(r.y, field.y) >= 1 &&
      r.x + r.width <= outer.x + outer.width + 1 && (!phone || outer.x + outer.width - r.x - r.width <= 16 && first.y >= r.y + r.height - 1) ?
      "" : "Remove must be in the first line " + JSON.stringify({ r, field, outer, first });
  }, { position: "relative", top: "96px" });
}

// Only the picker and the compact controls have different metrics. Retain all
// non-size findings, including word counts, hit tests and Inter loading.
async function measured(p: Page, region: Region, insert: boolean) {
  const found = await judge(p, region);
  const exception = insert ? "#lg-dyn-var-picker *:not([data-t123-break],[data-t123-break] *)" :
    "[data-t123-compact], [data-t123-arrow]";
  const custom = await judge(p, { ...region, content: [region.content, exception].filter(Boolean).join(",") });
  return found.filter(f => {
    // A refusal has a two-line allowance on the phone. message() measures
    // the exact text and number of painted lines independently.
    if (p.viewportSize()!.width === 390 && f.rule === "Words" && f.says === "a hint on 2 lines: " + conflict.slice(0, 60)) return false;
    const metric = insert ? /^(corner 6px |(box|button|label|link|row|words|number|head) in (12\.5|13) px instead)/ :
      /^(corner 5px |button inside 5px x 6px |words in #6b7688: [▸▾])/;
    return f.rule !== "Look" || !metric.test(f.says) || custom.some(g => g.rule === f.rule && g.says === f.says);
  });
}

async function markCompact(p: Page) {
  await p.evaluate(`(()=>{
    document.querySelectorAll('[data-t123-compact],[data-t123-arrow]').forEach(e=>{e.removeAttribute('data-t123-compact');e.removeAttribute('data-t123-arrow')});
    for(const e of document.querySelectorAll('[data-l1-vars] *')){
      if(!e.checkVisibility())continue;
      if(/^[▸▾]$/.test(e.textContent.trim()) && e.closest('[data-l1-row]'))e.setAttribute('data-t123-arrow','');
      if(!e.matches('button,select,input,textarea'))continue;
      const numberRow=e.closest('[data-l1-operand],.lg-list-row,tr')||e.parentElement;
      const condition=e.closest('[data-l1-if-cond],.lg-rb-row,[data-design=condition]');
      const compact=condition||e.type==='number'||[...numberRow.querySelectorAll('input[type=number]')].some(n=>{
        const a=n.getBoundingClientRect(), b=e.getBoundingClientRect();
        return n.checkVisibility()&&Math.min(a.bottom,b.bottom)-Math.max(a.top,b.top)>0;
      });
      if(compact)e.setAttribute('data-t123-compact','');
    }
  })()`);
}

async function tableProof(p: Page, screen: Screen, scope: Locator, nested = false) {
  const label = screen + (nested ? " mapping" : " table");
  const read = async () => scope.evaluate((root: any, nested) => {
    const bad: string[] = [];
    const win = root.ownerDocument.defaultView, css = (e: any) => win.getComputedStyle(e), rect = (e: any) => e.getBoundingClientRect();
    const close = (a: number, b: number) => Math.abs(a - b) < 1;
    const visible = (e: any) => e.checkVisibility() && rect(e).width > 0 && rect(e).height > 0;
    const elements = [root, ...root.querySelectorAll("*")].filter(visible);
    const own = (e: any) => [...e.childNodes].filter(n => n.nodeType === 3).map(n => n.data).join("").trim();
    const table = nested ? elements.find(e => e.tagName === "TABLE") : root;
    if (!table) return "missing mapping table";
    const heads = nested ? [...table.querySelectorAll("th")].filter(visible) : elements.filter(e => /^(name|kind|example)$/i.test(own(e)) && !e.closest("[data-l1-row],[data-l1-calc-editor],option,select,[data-l1-timer-editor]"));
    const rows = [...table.querySelectorAll(nested ? "tr" : "[data-l1-row]")].filter(e => visible(e) && (!nested || e.querySelector("td")));
    if (!rows.length) return "no visible entries";
    const header = nested ? table : heads[0] ?? rows[0];
    let card = header;
    while (card && card !== root.parentElement && !(parseFloat(css(card).borderTopWidth) > 0 && card.contains(rows[0]) && card.contains(rows.at(-1)))) card = card.parentElement;
    if (!card || card === root.parentElement) {
      bad.push("no bordered card around all rows");
      card = root;
    }
    const cs = css(card);
    const frame = [cs.backgroundColor, cs.borderTopColor, cs.borderTopLeftRadius, cs.paddingTop, cs.paddingRight, cs.paddingBottom, cs.paddingLeft];
    if (frame.join("/") !== "rgb(255, 255, 255)/rgb(225, 230, 238)/9px/10px/12px/10px/12px") bad.push("card " + frame.join("/"));
    const save = elements.find(e => /^Save values$/.test(e.innerText?.trim()) && e.tagName === "BUTTON");
    const add = elements.find(e => e.matches("button,a,summary,[role=button]") && (nested ? /^\+\s*Add answer$/ : /^\+\s*New/).test(e.innerText.trim()));
    if (!add) bad.push("missing Add link");
    if (nested && add && (!card.contains(add) || rect(add).top < rect(rows.at(-1)).bottom - 1 || !close(rect(add).left, rect(card).left + 13))) bad.push("missing left link inside mapping card below table");
    if (add) {
      const s = css(add);
      if (parseFloat(s.borderTopWidth) > 0 || !["rgb(27, 58, 92)", "rgb(42, 93, 147)"].includes(s.color)) bad.push("Add link " + s.border + " " + s.color);
    }
    if (!nested) {
      const line = table.querySelector("[data-l1-status]");
      if (!save || !card.contains(save) || !line || !card.contains(line) || !close(rect(save).right, rect(card).right - 13)) bad.push("Save values and status belong inside card at right");
      if (line && visible(line) && line.innerText.trim() && save && Math.abs(rect(line).right - rect(save).right) > 16 &&
        !(rect(line).right <= rect(save).left && rect(save).left - rect(line).right <= 16)) bad.push("message not beside or aligned to Save");
    }
    if (nested || win.innerWidth > 390) {
      if (heads.length < (nested ? 2 : 3)) bad.push("missing column heads");
      for (const h of heads) {
        const s = css(h);
        if (s.fontSize !== "9.5px" || s.fontWeight !== "700" || s.color !== "rgb(138, 147, 163)" || s.textTransform !== "uppercase" ||
          !close(parseFloat(s.letterSpacing) * 10, 6.65)) bad.push("heading " + h.innerText + " " + [s.fontSize, s.fontWeight, s.color, s.letterSpacing, s.textTransform].join("/"));
        const group = css(h.parentElement);
        if (parseFloat(s.paddingTop) + parseFloat(group.paddingTop) !== 5 || parseFloat(s.paddingLeft) + parseFloat(group.paddingLeft) !== 6 ||
          parseFloat(s.borderBottomWidth) + parseFloat(group.borderBottomWidth) < 1) bad.push("heading padding or line " + h.innerText);
      }
    }
    const arrowX: number[] = [];
    for (const row of rows) {
      const trigger = nested ? row : row.querySelector(":scope > :has([data-l1-example]),:scope > [aria-expanded]") ?? row;
      const descendants = [...trigger.querySelectorAll("*")].filter(visible);
      const cells = nested ? [...row.querySelectorAll("td")].filter(visible) : descendants.filter(e => own(e) && !e.closest("svg") && !/^[▸▾]$/.test(own(e)));
      if (!nested) {
        const arrow = descendants.find(e => /^[▸▾]$/.test(own(e)));
        const open = [...row.children].some(e => e !== trigger && visible(e));
        if (trigger.hasAttribute("aria-expanded") && trigger.getAttribute("aria-expanded") !== String(open)) bad.push("wrong disclosure state " + trigger.innerText);
        if (!arrow || own(arrow) !== (open ? "▾" : "▸") || css(arrow).color !== "rgb(107, 118, 136)" || css(arrow).fontSize !== "10px") bad.push("wrong disclosure " + trigger.innerText);
        else arrowX.push(rect(arrow).right);
      }
      const line = [row, trigger, ...cells].some(e => css(e).borderBottomColor === "rgb(238, 241, 246)" && parseFloat(css(e).borderBottomWidth) > 0);
      if (!line) bad.push("no row separator " + trigger.innerText);
      for (const [i, cell] of cells.entries()) {
        const s = css(cell);
        if (!nested || own(cell)) {
          const weight = !nested && i === 0 ? "600" : "400";
          if (s.fontWeight !== weight || s.fontSize !== "11.5px" || s.color !== "rgb(26, 31, 54)" && !(win.innerWidth === 390 && !nested && i === 1 && s.color === "rgb(107, 116, 134)"))
            bad.push("cell " + own(cell) + " " + [s.fontSize, s.fontWeight, s.color].join("/"));
        }
        if (!nested && win.innerWidth > 390) {
          const lineStyle = css(trigger);
          for (const side of ["paddingLeft", "paddingRight", "paddingTop", "paddingBottom"]) {
            const pad = parseFloat(s[side]) + parseFloat(lineStyle[side]);
            if (pad !== 6) bad.push("cell " + own(cell) + " " + side + " " + pad);
          }
        }
        if (nested && [s.paddingLeft, s.paddingTop, s.paddingRight, s.paddingBottom].some(n => n !== "6px")) bad.push("mapping cell padding " + s.padding);
        if (heads[i] && (nested || win.innerWidth > 390)) {
          const x = (e: any) => rect(e).left + parseFloat(css(e).paddingLeft) + parseFloat(css(e).borderLeftWidth);
          if (!close(x(heads[i]), x(cell))) bad.push("column " + i + " head at " + x(heads[i]) + " cell at " + x(cell));
        }
      }
    }
    if (arrowX.length && Math.max(...arrowX) - Math.min(...arrowX) >= 1) bad.push("arrows at " + JSON.stringify(arrowX));
    return bad.join(" | ");
  }, nested);
  const target = nested ? visible(scope.locator("table td")).first() : rows(p).first().locator("[data-l1-example]").first();
  await probe(p, "Look", label, target, read, nested ? { "padding-left": "29px" } : { "font-weight": "900" });
}

async function openProof(p: Page, screen: Screen, body: Locator) {
  const read = async () => body.evaluate((root: any, screen) => {
    const css = (e: any) => e.ownerDocument.defaultView.getComputedStyle(e), rect = (e: any) => e.getBoundingClientRect();
    const bad: string[] = [], all = [...root.querySelectorAll("*")].filter(e => e.checkVisibility() && rect(e).height > 0 && !e.matches("option"));
    const fields = all.filter(e => e.matches("input,textarea,select") && !e.closest("[data-l1-if-cond]"));
    for (const e of fields) {
      if (rect(e).width > 641) bad.push("box " + e.getAttribute("aria-label") + " width " + rect(e).width);
      if (e.tagName === "TEXTAREA" && rect(e).height < 40) bad.push("textarea " + rect(e).height);
      if (e.type === "number" && rect(e).width < 100 && css(e).borderRadius === "5px" && css(e).fontWeight !== "700") bad.push("number not bold");
    }
    const names = [...root.querySelectorAll("*")].flatMap(e => [...e.childNodes].filter(n => n.nodeType === 3 &&
      /^(Kind|At zero|Sample value|Calculation name|Timer name|Starts when|Minutes|Seconds|Destination screen|From|Questions to add|Round to|Unit follows question|When empty)$/.test(n.data.trim()) &&
      !e.closest("option,button") && (e.checkVisibility() || e.parentElement.checkVisibility() && css(e).display === "contents")));
    const controls = [...fields, ...all.filter(e => e.matches("[data-choice-bar],.studio-segmented,[role=group]") && e.querySelector("button[aria-pressed]"))];
    const range = root.ownerDocument.createRange();
    for (const text of names) {
      const label = text.parentElement;
      range.selectNodeContents(text);
      const ink = range.getBoundingClientRect();
      if (!ink.height) continue;
      const line = parseFloat(css(label).lineHeight) || ink.height;
      const leading = (line - ink.height) / 2;
      const r = { top: ink.top - leading, bottom: ink.bottom + leading, left: ink.left, right: ink.right };
      const column = controls.filter(e => rect(e).left < r.right && rect(e).right > r.left);
      const lower = column.filter(e => rect(e).top >= r.bottom - 1).sort((a, b) => rect(a).top - rect(b).top)[0];
      const upper = column.filter(e => rect(e).bottom <= r.top + 1).sort((a, b) => rect(b).bottom - rect(a).bottom)[0];
      if (lower && rect(lower).top - r.bottom < 17 && Math.abs(rect(lower).top - r.bottom - 3) >= 1) bad.push(text.data + " below " + (rect(lower).top - r.bottom));
      if (upper && r.top - rect(upper).bottom < 25 && Math.abs(r.top - rect(upper).bottom - 9) >= 1) bad.push(text.data + " above " + (r.top - rect(upper).bottom));
    }
    if (screen === "values-ready" || screen === "values-answers") {
      if (!names.length || !fields.length) bad.push("missing Sample value");
      return bad.join(" | ");
    }
    const buttons = all.filter(e => e.matches("button,[role=button]"));
    const actions = ["Duplicate", "Delete", "Cancel", screen.includes("timer") ? "Save timer" : "Save calculation"].map(t => buttons.find(b => b.innerText.trim() === t));
    if (actions.some(x => !x) || actions.some((e, i) => i && (rect(e).left < rect(actions[i - 1]).right + 2 || Math.abs(rect(e).top - rect(actions[0]).top) >= 1))) bad.push("actions out of order or split " + JSON.stringify(actions.map(e => e && rect(e))));
    if (screen.includes("timer")) {
      const [m, s] = ["Minutes", "Seconds"].map(t => fields.find(e => e.getAttribute("aria-label") === t));
      if (!m || !s || Math.abs(rect(m).top - rect(s).top) >= 1 || Math.abs(rect(s).left - rect(m).right - 16) >= 1) bad.push("duration gap " + JSON.stringify([m && rect(m), s && rect(s)]));
      const choices = buttons.filter(b => b.hasAttribute("data-p15-outcome") || /^(Nothing else|Hide timer parts|Go to a screen)$/.test(b.innerText.trim()));
      if (choices.length !== 3 || new Set(choices.map(b => Math.round(rect(b).top))).size !== 1 || !choices.every(e => e.closest("[data-choice-bar],.studio-segmented,[data-insp-form=joined]"))) bad.push("At zero needs a bar of three " + choices.map(e => e.innerText).join(","));
    } else {
      const labels = all.filter(e => e.matches("button,[role=button],select,[data-l1-kind]")).flatMap(e => e.options ? [...e.options].map(o => o.text) : [e.innerText.trim()]);
      if (!labels.includes("Words per answer") || labels.includes("Words for each answer")) bad.push("Kind choices " + JSON.stringify(labels));
      const kindList = fields.find(e => e.options && [...e.options].some(o => o.text === "Words per answer"));
      if (kindList) {
        const pen = root.ownerDocument.createElement("canvas").getContext("2d"); pen.font = "600 10.5px Inter";
        const need = [...kindList.options].reduce((n, o) => n + Math.ceil(pen.measureText(o.label.trim()).width) + 13, 1);
        if (kindList.options.length <= 5 && need <= kindList.clientWidth) bad.push("Kind bar fits " + need + " in " + kindList.clientWidth);
      } else if (!buttons.some(e => e.innerText.trim() === "Words per answer" && e.closest("[data-choice-bar],.studio-segmented,[data-insp-form=joined]"))) bad.push("no shared Kind bar");
      if (/Example with this visitor/.test(root.innerText)) bad.push("extra preview label");
    }
    return bad.join(" | ");
  }, screen);
  if (screen === "values-ready" || screen === "values-answers") {
    await probe(p, "Layout", screen + " sample setting", visible(body.locator(fields)).first(), read, { "width": "780px", "max-width": "none", "min-width": "780px" });
    return;
  }
  const cancel = button(body, "Cancel");
  if (screen === "values-timer" || screen === "values-calc") {
    const choice = screen === "values-timer" ? button(body, "Nothing else") : visible(body.locator("button,select").filter({ hasText: "Words per answer" })).first();
    await probe(p, "Controls", screen + " choice bar", choice, read, { display: "none" });
  }
  await probe(p, "Layout", screen + " actions", cancel, read, { position: "relative", top: "44px" });
  if (screen.includes("timer")) {
    const summary = body.locator("summary").filter({ hasText: /Uses/i }).first();
    await summary.focus(); await p.keyboard.press("Tab"); await p.keyboard.press("Shift+Tab");
    await probe(p, "Look", screen + " Uses focus", summary, async () => summary.evaluate((e: any) => {
      const s = e.ownerDocument.defaultView.getComputedStyle(e);
      return e.matches(":focus-visible") && ((s.outlineStyle !== "none" && parseFloat(s.outlineOffset) <= 0 && parseFloat(s.borderRadius) > 0) || s.boxShadow !== "none") ? "" : "Uses ring " + [s.outline, s.outlineOffset, s.borderRadius, s.boxShadow].join("/");
    }), { "outline": "none", "box-shadow": "none" });
  }
}
