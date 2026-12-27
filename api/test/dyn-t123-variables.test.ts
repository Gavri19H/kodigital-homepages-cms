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
  "values-ready": ["Sample value"],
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
    const groups = ".lg-rb-row,tr,[role=row],[data-step],.lg-list-row,[data-l1-operand],[data-l1-then],[data-l1-else],[data-condition],fieldset,li";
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
      if (e.matches("button[data-t123-mobile]") && s.padding !== "5px 8px") say("Look", t + " mobile action padding " + s.padding);
      if (t === "Delete" && e.matches("button") && s.color !== "rgb(192, 57, 43)") say("Look", "Delete in " + s.color);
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
      const mobileSearch = win.innerWidth === 390 && !insert && e.getAttribute("aria-label") === "Search values";
      if (shape.join("/") !== [insert ? "12.5px" : "11.5px", insert ? "6px" : "7px", "rgb(225, 230, 238)", "rgb(255, 255, 255)", "6px", mobileSearch ? "4px" : "8px"].join("/"))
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
  const horizontal = ["values-calc", "values-arithmetic", "values-if", "values-words", "values-points", "values-timer", "timer-uses"].includes(screen);
  const small: Region = { ...region, root: fit, fits: !horizontal };
  await markCompact(p);
  const base = await measured(p, region, insert);
  const findings = [...base, ...(await judge(p, small)).filter(f => f.rule === "Minimal"), ...await settings(area), ...await specific(area, screen, required)];
  if (!insert) findings.push(...await funnelCheck(p), ...await judge(p, { root: tabRoot, tabs, tabsAt: tabSelector }));
  if (screen === "logic-values" && !state) {
    findings.push(...await judge(p, { root: ".lg-editor-head", content: ".lg-editor-title" }));
    const testLayout = async () => {
      const controls = await Promise.all([...filters.map(t => filterButton(p, t)), search(p), button(area, /^\+\s*New\b/)].map(async l => await l.count() ? l.boundingBox() : null));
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
  const remove = visible(area.locator("button,[role=button],a").filter({ hasText: /^Remove$/ }));
  if (await remove.count()) {
    await probe(p, "Look", id + " red Remove", remove.first(), async () => {
      const wrong = await remove.evaluateAll((list: any[]) => list.map(e => e.ownerDocument.defaultView.getComputedStyle(e).color).filter(c => c !== "rgb(192, 57, 43)"));
      return wrong.length ? "Remove colours " + JSON.stringify(wrong) : "";
    }, { color: "#ff00ff" });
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
    if (short && horizontal) {
      await probe(p, rule, id + " editor width", area, async () => {
        const box = await area.boundingBox();
        return box && box.x >= 0 && box.x + box.width <= width ? "" : "editor outside window " + JSON.stringify(box);
      }, { position: "relative", left: width + "px" });
      continue;
    }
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
    await filterProof(p);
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
    const split = copy === "walk" && group === "Calculations";
    for (const offset of split ? [0, 20, 40] : [0]) {
      test("T123.1 row 2 and T123.1 row 3 open each " + copy + " " + group + (split ? " " + (offset + 1) + "–" + (offset + 20) : ""), async p => {
        const d = { base, walk, fit: fitWalk }[copy], before = values(d);
        await load(p, d);
        await filter(p, group);
        const entries = list(d, group);
        actual("entries for " + group, await rows(p).count(), entries.length);
        const log = record(p);
        if (split) check("all calculations covered", entries.length <= 60, entries.length);
        for (const entry of split ? entries.slice(offset, offset + 20) : entries) {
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
  }
  test("T123.1 row 3 stored fields and local folds", async p => {
    for (const [d, name] of [[base, "Sum"], [base, "Clock"], [points, "Score"], [destination, "Clock"]] as const) {
      await load(p, d);
      const log = record(p), before = values(d), body = await expand(p, name);
      await folds(p, body);
      if (d === destination) await visible(body.getByText(/Clock reminder/)).first().waitFor();
      await verifyFields(body, name, d);
      actual("one place " + name, await settings(body), []);
      await closeRow(p, row(p, name));
      const reopened = await expand(p, name);
      await folds(p, reopened);
      if (d === destination) await visible(reopened.getByText(/Clock reminder/)).first().waitFor();
      await verifyFields(reopened, name, d);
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
  for (const fault of ["header", "storage", "absent"] as const)
    test("T123.1 row 8 P12 initial read " + fault, p => initialRead(p, fault));
  for (const part of ["revision", "settings"] as const)
    test("T123.1 row 9 P11 stored response missing " + part, p => incompleteConfirmation(p, part));
  test("T123.1 row 12 P13 refused replay releases correction", p => refusedReplay(p));
  for (const firstWins of [true, false])
    test("T123.1 row 12 P14 overlap after both reads, first wins " + firstWins, p => overlap(p, firstWins));
  for (const used of ["A", "B"]) for (const reverse of [false, true])
    test("T123.1 row 3 P15 restore " + used + " from " + (reverse ? "BA" : "AB"), p => restoreOrder(p, used, reverse));
  test("T123.1 row 3 P15 restore at end without a surviving follower", p => restoreOrder(p, "A", false, true));
  test("T123.1 row 3 P17 missing pop-up", p => missingPopup(p));
  for (const replayOK of [true, false]) {
    test("T123.1 row 12 P20 clean after refused " + (replayOK ? "correction" : "replay"), p => cleanAfterRefusal(p, replayOK));
  }
  for (const damage of ["unreadable", "invalid"] as const) {
    test("T123.1 row 8 P21 load " + damage + " settings", p => damagedInventory(p, damage, false));
    test("T123.1 row 13 P21 save over " + damage + " settings", p => damagedInventory(p, damage, true));
  }
  for (const points of [false, true]) {
    test("T123.1 row 3 P22 missing " + (points ? "points" : "words") + " for custom answer", p => incompleteMapping(p, points));
  }
  for (const list of ["rules", "prices"] as const) for (const wrongType of [false, true]) {
    test("T123.1 row 6 P23 Uses " + list + (wrongType ? " not an array" : " missing"), p => incompleteUses(p, list, wrongType));
  }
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
    const leaks: string[] = [];
    p.on("request", req => { if ((req.postData() || "").includes(limit + "X") || req.url().includes(limit + "X")) leaks.push(req.method() + " " + new URL(req.url()).pathname) });
    const writes = record(p);
    await f.fill(limit + "X"); await saveValues(p); await message(p, tooLong);
    actual("201 refused locally", writes.requests.filter(x => x.endsWith(varsPath)), []);
    actual("no writes", writes.writes, []);
    actual("all letters", await f.inputValue(), limit + "X");
    actual("refused", values(d), before);
    const body = await detail(p, "Note");
    check("at field", (await body.innerText()).includes(tooLong), await body.innerText());
    await design(p, "values-answers", body, "-too-long");
    await fieldRefusal(p, f, tooLong, "values-answers");
    // Include the calculation preview debounce after the input event.
    await p.waitForTimeout(350);
    actual("no invalid sample in any request", leaks, []);
    actual("no Variables request, previews included", writes.requests.filter(t => t.includes(varsPath)), []);
    await example(p, "Sum", "6");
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
    const calls = await disturb(p, "PUT", "cut", stored, "unknown", 3);
    await saveValues(p); await message(p, unsure);
    actual("read after loss", storedNote(d), stored ? "East" : original);
    await f.fill(original);
    await design(p, "values-answers", await detail(p, "Note"), stored ? "-correction-stored" : "-correction-unstored");
    await guardCorrection(p);
    await saveValues(p); await message(p, refusal);
    replayProof(calls, original);
    actual("intermediate East stored", storedNote(d), "East");
    actual("kept correction", await f.inputValue(), original);
    actual("refused correction", storedNote(d), "East");
    await saveValues(p); await message(p, "Saved.");
    actual("corrected", storedNote(d), original); actual("requests", calls.length, 4);
  });

  for (const late of [true, false]) test("T123.1 row 12 stalled PUT completes " + (late ? "after" : "before") + " correction", p => stalled(p, late), 35000);
  for (const other of ["West", "East"]) for (const before of [true, false]) test("T123.1 row 13 " + other + " writer " + (before ? "before" : "after") + " replay", p => interleaved(p, open, other, before));
  for (const stored of [true, false]) test("T123.1 row 12 private sample survives correction " + stored, p => privateSample(p, stored));
  for (const name of ["Clock", "Sum"]) for (const late of [false, true]) test("T123.1 row 3 replacement while deleting " + name + " delayed " + late, p => replacement(p, name, late));
  for (const kind of ["Timer", "Calculation"]) for (const bySearch of [false, true]) test("T123.1 row 3 touched " + kind + " stays through " + (bySearch ? "search" : "filter"), p => pinned(p, kind, bySearch));
  for (const first of [true, false]) test("T123.1 row 3 unfinished step " + (first ? "before" : "after") + " number", p => partial(p, first));
  for (const first of [true, false]) test("T123.2 row 3 One of typed answers number first " + first, p => typedAnswers(p, first));
  test("T123.2 row 3 timer start and missing screens", timerWords);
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
        const names = await visible(group.locator("button,[role=option]")).evaluateAll((els: any[]) => els.map(e => [e.firstChild?.textContent.trim(), e.querySelector(".var-screen")?.innerText.trim()]));
        return names.filter(([label, screen]) => label === name && screen === "Dates").length === 1 ? "" : "expected " + name + " on Dates saw " + JSON.stringify(names);
      }, { display: "none" });
    }
  });
  test("T123.2 row 3 P10 one of listed and retained answers", async p => {
    const d = await draft("Condition");
    await load(p, d);
    const before = values(d), log = record(p);
    const body = await expand(p, "Refreshment");
    await design(p, "values-if", body, "-one-of", common["values-if"]);
    await folds(p, body);
    await design(p, "values-if", body, "-one-of-all", [], firstSetting(body));
    await collapseExtras(p, body);
    await oneOf(p, body);
    await folds(p, body);
    await oneOf(p, body);
    await unchanged(p, d, before, log);
  });
  test("T123.1 row 9 confirmation survives an unrelated cleaned value and a failed reread", async p => {
    const { d, f } = await sample(p);
    await f.fill("East");
    let saved = false, extra = false;
    await p.route(variables, async route => {
      if (route.request().method() === "PUT") {
        const res = await real(route.request());
        if (!res.ok) return answer(route, res);
        const reply = await res.json() as Obj;
        saved = true;
        if (reply.settings?.samples) {
          extra = !Object.hasOwn(reply.settings.samples, "answer:drink");
          reply.settings.samples["answer:drink"] = "Water";
        }
        return route.fulfill({ status: 200, headers: Object.fromEntries(res.headers), json: reply });
      }
      if (saved) return route.fulfill({ status: 500, body: secret });
      return route.fallback();
    });
    const before = await rows(p).count();
    await saveValues(p); await message(p, "Saved."); await frames(p);
    actual("stored", storedNote(d), "East");
    actual("added unrelated sample to confirmation", extra, true);
    await lineProof(p, "P11 cleaned response", "Saved.");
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
        if (await visible(body.locator("summary").filter({ hasText: /^Uses$/i })).count()) {
          await uses(body);
          await visible(body.getByText(/Clock reminder/)).first().waitFor();
        } else check("Uses fold", false, await body.innerText());
      }
      if (screen === "values-words") actual("long name open", await body.locator("input").first().inputValue(), longName);
      await design(p, screen, body);
      await tableProof(p, screen, panel(p));
      if (screen === "values-points" || screen === "values-words") await tableProof(p, screen, body, true);
      if (screen === "values-words") await storedCalculation(body, values(d).calcs.find((c: Obj) => c.label === name));
      await openProof(p, screen, body);
      await rowDesign(p, screen, name, body);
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
  if (kind === "Missing") Object.assign(clock, { start: "lgs_removed_start", at_zero: "go_screen", at_zero_screen: "lgs_removed_destination" });
  if (kind === "Replace Clock" || kind === "Replace Sum") {
    const ref = kind === "Replace Clock" ? "timer:t1" : "calc:c2";
    calcs.push({ id: "c2", label: "Dependent", tree: { var: kind === "Replace Clock" ? ref : "calc:c1" } });
    if (kind === "Replace Sum") {
      calcs[0]!.id = "c2"; calcs[1]!.id = "c1"; calcs[1]!.tree.var = ref;
    }
  }
  if (kind.startsWith("Restore ")) {
    const ref = kind === "Restore A" ? "calc:c1" : "calc:c2";
    calcs[0]!.label = "A";
    calcs.push({ id: "c2", label: "B", tree: { num: 9 } }, { id: "c3", label: "C", tree: { var: ref } });
  }
  if (kind.startsWith("Typed")) calcs.push({ id: "c2", label: "Typed choices", tree: { op: "if", cond: { groups: [{ field: "drinkReport", op: "in", values: kind === "Typed number" ? [1, "1"] : ["1", 1] }] }, args: [{ num: 1 }, { num: 0 }] } });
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
  if (kind === "Private") {
    // Simulate an answer made private after a sample had already been saved.
    s.db.prepare("UPDATE leadgen_dyn_quote_settings SET json=json_set(json,'$.samples.\"answer:drink\"','Tea') WHERE quote_id=? AND area='variables'").run(s.rowId("leadgen_quotes", d.id));
    s.db.prepare("UPDATE leadgen_sections SET content_json=json_set(content_json,'$.components[1].props.dyn.secret',json('true')) WHERE public_id=?").run(details);
  }
  const data = await s.send("GET", pathFor(d));
  metadata.set(d.id, data);
  if (data.settings.samples["answer:note"] !== "North" || data.settings.calcs.length !== calcs.length ||
    data.settings.timers.length !== timers.length || (calcs.length && data.calculationExamples[kind === "Replace Sum" ? "c2" : "c1"] !== "6"))
    throw Error("draft after reading back " + JSON.stringify(data.settings));
  return d;
}

const tabRoot = ".lg-qtabs", tabSelector = ".lg-qgroups .lg-qgroup";
const contentSelector = "[data-l1-example],[data-l1-row] [title]:not(button,input,select),[data-l1-row] > span:first-child";
const personalLists = "select[data-own-entry],select[aria-label='Starts when'],select[aria-label='Destination screen'],select[aria-label='Value'],select[aria-label='From']";
const panel = (p: Page) => visible(p.locator("[data-l1-vars]")).first();
const rows = (p: Page) => visible(panel(p).locator("[data-l1-row]"));
const row = (p: Page, name: string) => rows(p).filter({ has: p.locator("[aria-expanded][title=" + JSON.stringify(name) + "]") }).first();
// Hit the disclosure, never the centre of a row containing an open form.
const head = (line: Locator) => visible(line.locator(':scope > :has([data-l1-example]),:scope > [aria-expanded],:scope > button,:scope > [role=button],:scope > summary')).first();
const filterButton = (p: Page, name: string) => visible(toolbar(p).locator("[data-choice-bar] button")).filter({ hasText: new RegExp("^\\s*" + name + "\\s*$") }).first();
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
  const target = bookmark(d);
  if (p.url().split("#")[0] === target.split("#")[0]) {
    if (p.url() !== target) await p.goto(target, { waitUntil: "load" });
    await p.reload({ waitUntil: "load" });
  } else await p.goto(target, { waitUntil: "load" });
  await ready(p);
}
async function filter(p: Page, name: string) {
  const bar = panel(p);
  const pick = filterButton(p, name);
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
  await stickyProof(p, bar, r);
  const last = await r.last().boundingBox(), save = await saveButton(p).boundingBox(), frame = await bar.boundingBox();
  check("Save values below, right", !!save && !!last && !!frame && save.y >= last.y + last.height - 1 &&
    frame.x + frame.width - save.x - save.width <= 25.5, { save, last, frame });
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
    const conditions = await visible(body.locator(".lg-rb-row")).evaluateAll((els: any[]) => els.map(e => ({
      field: e.querySelector("select.lg-rb-field,select[aria-label='Field']")?.value,
      op: e.querySelector("select.lg-rb-op,select[aria-label='Condition']")?.value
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
  const t = visible(body.locator("summary").filter({ hasText: /^Uses$/i })).first();
  if (await t.locator("xpath=..").getAttribute("open") === null) await t.click();
}
async function collapseExtras(p: Page, body: Locator) {
  const all = visible(body.locator("details[open] > summary"));
  for (let i = 0; i < 30 && await all.count(); i++)await all.last().click();
  await frames(p);
}
async function folds(p: Page, body: Locator) {
  const closed = visible(body.locator("details:not([open]) > summary"));
  for (let i = 0; i < 30 && await closed.count(); i++)await closed.first().click();
  actual("closed folds", await closed.allInnerTexts(), []);
  await frames(p);
}
async function checkOpen(body: Locator, name: string, group: string, width: number, entry: Obj) {
  const text = await body.innerText(), box = await body.boundingBox();
  check(name + " fits", !!box && box.x >= 0 && box.x + box.width <= width &&
    (group === "Calculations" || group === "Timers" || box.height <= (width === 390 ? 844 : 900)), box);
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
type Call = { at: number; body: string | null; revision?: string; received?: string | null; removed?: string; status?: number };
const variables = (url: URL) => url.pathname === varsPath && !url.searchParams.has("answer_refs");
const real = (r: BrowserRequest) => { const u = new URL(r.url()); return s.ask(u.pathname + u.search, { method: r.method(), headers: r.headers(), body: r.postData() }) };
const answer = async (route: Route, res: Response) => route.fulfill({ status: res.status, headers: Object.fromEntries(res.headers), body: Buffer.from(await res.arrayBuffer()) }).catch(() => { });
const capture = (r: BrowserRequest): Call => {
  const headers = r.headers();
  actual("no unconfirmed override", headers["x-l1-unconfirmed"], undefined);
  return { at: Date.now(), body: r.postData(), revision: headers["x-l1-revision"], removed: headers["x-l1-removed-variables"] };
};
function gate() {
  let release!: () => void;
  const promise = new Promise<void>(resolve => { release = resolve });
  return { promise, release };
}
async function started(calls: unknown[], count = 1) {
  await expect.poll(() => calls.length, { timeout: 4500, interval: 40, message: "expected request " + count }).toBeGreaterThanOrEqual(count);
}
async function disturb(p: Page, method: "GET" | "PUT", fault: Fault, stored = false, next?: Fault, nextAt = 2) {
  const calls: Call[] = [], held = new Set<Route>();
  p.once("close", () => held.clear());
  await p.route(variables, async route => {
    const r = route.request();
    if (r.method() !== method) return route.fallback();
    const trouble = calls.length === 0 ? fault : calls.length === nextAt - 1 ? next : undefined;
    const call = capture(r); calls.push(call);
    if (!trouble) {
      const res = await real(r); call.status = res.status; call.received = res.headers.get("x-l1-revision"); return answer(route, res);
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
    await expect.poll(() => visible(p.locator(".studio-unsaved")).count(), { timeout: 1000, interval: 40, message: "no dirty dot" }).toBe(0);
  }
}
async function reverse(p: Tab, one: string, two: string, timer: boolean) {
  const pending: { request: BrowserRequest; release: () => void; done: Promise<void> }[] = [];
  const matches = (url: URL) => timer ? /\/(timer-prices|l7\/settings)$/.test(url.pathname) : url.pathname === varsPath + "/example";
  const routeHandler = async (route: Route) => {
    const request = route.request(), wait = gate(), done = gate();
    const second = pending.length === (timer ? 2 : 1);
    pending.push({ request, release: wait.release, done: done.promise });
    if (second) {
      const state = await panel(p).evaluate((e: any) => [...e.querySelectorAll("[data-l1-row]")].filter(r => [...r.querySelectorAll("[data-l1-calc-editor],[data-l1-timer-editor]")].some(x => x.checkVisibility())).map(r => r.getAttribute("data-l1-row")));
      actual("first closed before second request", state, [timer ? "timer:t2" : "calc:c2"]);
    }
    const res = await real(request);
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
    actual("first head closed on switch", await head(row(p, one)).getAttribute("aria-expanded"), "false");
    const requests = pending.map(x => timer ? x.request.url() : x.request.postDataJSON().tree);
    if (timer) {
      check("Clock then Bell", requests.slice(0, 2).some(x => x.includes("timer=t1")) && requests.slice(2).some(x => x.includes("timer=t2")), requests);
    } else actual("Sum then Other", requests, values(pair).calcs.map((x: Obj) => x.tree));
    await give(count);
    const body = await detail(p, two);
    if (timer) {
      await uses(body);
      await visible(body.locator("details[open]").getByText(/^Not used\.?$/i)).first().waitFor();
    } else await body.locator("[data-l1-calc-example]").filter({ hasText: /^13$/ }).waitFor();
    const current = await seen(body);
    check("current details", current.includes(two) && (timer ? /no (pop|use)|not used|none|nothing/i.test(current) : /\b13\b/.test(current)), current);
    if (!timer) await probe(p, "Words", "values-arithmetic resolved example", panel(p).locator("[data-l1-calc-example]"), async () => {
      const text = normal(await panel(p).locator("[data-l1-calc-example]").innerText());
      return text === "13" ? "" : "expected bare 13, saw " + text;
    }, { text: "Example with this visitor: 13" });
    await give(0);
    if (timer) await uses(body);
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
    if (line !== "Saved.") await refusalStyle(p, atLine, line);
    const lines = await atLine.evaluate((e: any) => {
      const range = e.ownerDocument.createRange();
      range.selectNodeContents(e);
      return [...new Set([...range.getClientRects()].map(b => Math.round(b.top)))];
    });
    check("message fits", lines.length <= (p.viewportSize()!.width === 390 && line !== "Saved." ? 2 : 1), { line, lines });
  }
  if (!text.includes(line)) throw Error("expected " + line + " saw " + JSON.stringify(text));
}
async function refusalStyle(p: Page, target: Locator, name: string) {
  const read = () => target.evaluate((el: any) => {
    const css = el.ownerDocument.defaultView.getComputedStyle(el);
    const got = [css.color, css.fontSize, css.fontWeight].join("/");
    return got === "rgb(192, 57, 43)/11.5px/600" ? "" : "refusal " + got;
  });
  await probe(p, "Look", name + " refusal type", target, read, { "font-weight": "100" });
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
  if (await echo.count()) await echo.evaluate((e: any) => e.setAttribute("data-t123-echo", ""));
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
      if (!n.data.trim() || n.parentElement.closest("option,select,textarea,script,style,[data-t123-echo]") || !n.parentElement.checkVisibility()) continue;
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
      else if (k === "disabled") e.disabled = v !== "no";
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
  await visible(p.locator(".studio-unsaved")).first().waitFor({ timeout: 1000 });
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
  await visible(panel(p).getByText(line, { exact: true })).first().waitFor();
  actual("once at restored row", await occurrences(p, line), 1);
  actual("original position", await refs(), order);
  actual("nothing stored on refusal", values(d), before);
  const entry = row(p, name);
  const reason = visible(entry.getByText(line, { exact: true })).first();
  await reason.waitFor();
  await refusalStyle(p, reason, name + " restored");
  const fold = visible(entry.locator("details").filter({ has: p.locator("summary:visible").filter({ hasText: /^Uses$/ }) })).first();
  actual("places folded", await fold.getAttribute("open"), null);
  const marked = await entry.evaluate((e: any) => [e, ...e.querySelectorAll("*")].some(x =>
    x.getAttribute("aria-invalid") === "true" || /error|refus|invalid|issue|danger|warning|in-use|blocked/i.test(x.className + " " + x.getAttributeNames().join(" ")) ||
    [x.ownerDocument.defaultView.getComputedStyle(x).color, x.ownerDocument.defaultView.getComputedStyle(x).borderColor].includes("rgb(192, 57, 43)")));
  check("restored row marked", marked, await entry.innerText());
  await entry.evaluate((e: any) => e.scrollIntoView({ block: "center" }));
  await design(p, name === "Clock" ? "values-timer" : "values-calc", entry, "-used", [], entry);
  await probe(p, "Look", name + " red refusal", reason, async () => reason.evaluate((e: any) => {
    const color = e.ownerDocument.defaultView.getComputedStyle(e).color;
    return color === "rgb(192, 57, 43)" ? "" : "refusal colour " + color;
  }), { color: "magenta" });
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
  await fieldRefusal(p, field, "Enter a name.", kind);
  await field.fill("Draft"); await submit();
  actual("missing value stays", await field.inputValue(), "Draft");
  const missing = visible(form.locator("[role=status],[aria-invalid=true],[role=alert],[data-error],.form-error,.error,[class*=error],[class*=issue],[class*=refus],[class*=problem]"));
  const value = form.getByLabel(kind === "Timer" ? "Starts when" : "Value", { exact: true }).first();
  const box = await value.boundingBox();
  const errors = await missing.evaluateAll((els: any[]) => els.map(e => ({ text: e.innerText, rect: e.getBoundingClientRect().toJSON() })));
  check("missing value at its field", !!box && errors.some(e => e.rect.y <= box.y + box.height + 16 && e.rect.bottom >= box.y - 16) && !((await form.innerText()).includes("Enter a name.")), { box, errors, text: await form.innerText() });
  await design(p, kind === "Timer" ? "values-timer" : "values-calc", form, "-missing-value");
  await fieldRefusal(p, value, null, kind + " value");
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
    actual("one of " + name, picks.filter(e => e.name === name).map(e => e.on), [on]);
  const box = switches.first().locator("xpath=ancestor::*[.//select and .//button[normalize-space(.)='Remove']][1]");
  const remove = visible(box.locator("button").filter({ hasText: /^Remove$/ })).first();
  actual("Remove in condition", await remove.count(), 1);
  actual("one of field", await box.locator("select.lg-rb-field,select[aria-label='Field']").inputValue(), "drinkReport");
  actual("one of comparison", await box.locator("select.lg-rb-op,select[aria-label='Condition']").inputValue(), "in");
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
  const chosen = await visible(p.locator("[data-t123-echo]")).allInnerTexts();
  const json = await visible(p.locator(".lg-rb-advanced pre")).allTextContents();
  const exception = insert ? "#lg-dyn-var-picker *:not([data-t123-break],[data-t123-break] *)" :
    "[data-t123-compact], [data-t123-arrow], [data-t123-mobile], .lg-rb-advanced pre, [data-t123-echo]";
  const custom = await judge(p, { ...region, content: [region.content, exception].filter(Boolean).join(",") });
  return found.filter(f => {
    // A selected value can be painted over a select. It is not part of
    // the label, even when both live inside the same label element.
    if (f.rule === "Words" && chosen.some(text =>
      /^label of \d+ words: /.test(f.says) && f.says.split("words: ")[1] === "Sample value " + normal(text) ||
      /^a (hint on \d+ lines|paragraph of \d+ words): /.test(f.says) && f.says.endsWith(": " + normal(text).slice(0, 60)))) return false;
    if (f.rule === "Look" && /^(font |ground in )/.test(f.says) && !custom.some(g => g.rule === f.rule && g.says === f.says)) {
      if (json.some(raw => f.says.endsWith(": " + normal(raw).slice(0, 40)))) return false;
    }
    // A refusal has a two-line allowance on the phone. message() measures
    // the exact text and number of painted lines independently.
    if (p.viewportSize()!.width === 390 && f.rule === "Words" && f.says === "a hint on 2 lines: " + conflict.slice(0, 60)) return false;
    const metric = insert ? /^(corner 6px |(box|button|label|link|row|words|number|head) in (12\.5|13) px instead)/ :
      /^(corner 5px |button inside 5px x (6|8)px |box inside 6px x 4px instead of 6 x 8: Search values$|words in #6b7688: [▸▾])/;
    return f.rule !== "Look" || !metric.test(f.says) || custom.some(g => g.rule === f.rule && g.says === f.says);
  });
}

async function markCompact(p: Page) {
  await p.evaluate(`(()=>{
    document.querySelectorAll('[data-t123-mobile]').forEach(e=>e.removeAttribute('data-t123-mobile'));
    document.querySelectorAll('[data-t123-compact],[data-t123-arrow]').forEach(e=>{e.removeAttribute('data-t123-compact');e.removeAttribute('data-t123-arrow')});
    for(const e of document.querySelectorAll('[data-l1-vars] *')){
      if(!e.checkVisibility())continue;
      if(/^[▸▾]$/.test(e.textContent.trim()) && e.closest('[data-l1-row]'))e.setAttribute('data-t123-arrow','');
      if(!e.matches('button,select,input,textarea'))continue;
      if(innerWidth===390&& (e.matches('input[aria-label="Search values"]')||
         (e.matches('button')&&/^(Cancel|Delete|Duplicate|Save timer|Save calculation)$/.test(e.innerText.trim())))){
        e.setAttribute('data-t123-mobile','');continue;
      }
      const numberRow=e.closest('.lg-list-row,tr')||e.parentElement;
      const condition=e.closest('[data-l1-if-cond],.lg-rb-row,[data-design=condition]');
      const compact=condition||e.type==='number'||(e.innerText.trim()==='Remove'&&numberRow.querySelector('[data-l1-operand]'))||[...numberRow.querySelectorAll('input[type=number]')].some(n=>{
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
      if ((nested ? parseFloat(s.borderTopWidth) > 0 : s.borderTopWidth !== "1px") || !["rgb(27, 58, 92)", "rgb(42, 93, 147)"].includes(s.color)) bad.push("Add link " + s.border + " " + s.color);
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
          const mobileKind = win.innerWidth === 390 && !nested && i === 1;
          if (s.fontWeight !== weight || s.fontSize !== (mobileKind ? "10.5px" : "11.5px") || s.color !== (mobileKind ? "rgb(107, 116, 134)" : "rgb(26, 31, 54)"))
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
    const summary = visible(body.locator("summary").filter({ hasText: /^Uses$/i })).first();
    await summary.focus(); await p.keyboard.press("Tab"); await p.keyboard.press("Shift+Tab");
    await probe(p, "Look", screen + " Uses focus", summary, async () => summary.evaluate((e: any) => {
      const s = e.ownerDocument.defaultView.getComputedStyle(e);
      return e.matches(":focus-visible") && ((s.outlineStyle !== "none" && parseFloat(s.outlineOffset) <= 0 && parseFloat(s.borderRadius) > 0) || s.boxShadow !== "none") ? "" : "Uses ring " + [s.outline, s.outlineOffset, s.borderRadius, s.boxShadow].join("/");
    }), { "outline": "none", "box-shadow": "none" });
  }
}

// The replay must establish the new base before a correction is sent.
function replayProof(calls: Call[], correction: string) {
  const [first, replay, next] = calls;
  check("three requests including the replay", !!next && !!first?.revision && !!replay?.received, calls);
  actual("same bytes and guard", [replay?.body, replay?.revision, replay?.removed, replay?.status], [first?.body, first?.revision, first?.removed, 200]);
  actual("server revision on correction", next?.revision, replay?.received);
  actual("latest correction sent", JSON.parse(next?.body || "{}").samples?.["answer:note"], correction);
}
async function checkCorrection(p: Tab, d: Draft, calls: Call[], state: string) {
  replayProof(calls, "North");
  actual("first press and replay plus correction", calls.length, 3);
  actual("stored correction", storedNote(d), "North");
  await load(p, d);
  const field = await note(p);
  await probe(p, "Controls", state + " correction after reload", field, async () => {
    if (!await field.isVisible()) return "stored correction not visible";
    const text = await field.inputValue();
    return text === "North" ? "" : "missing stored North, saw " + text;
  }, { visibility: "hidden" });
}
async function stalled(p: Tab, late: boolean) {
  const d = await draft("Stall");
  await load(p, d);
  const block = gate(), calls: Call[] = [], reached: string[] = [];
  let original: Promise<Response> | undefined;
  s.hook.gate = async ({ sql, binds }) => {
    if (!reached.length && /(insert into|update)\s+leadgen_dyn_quote_settings/i.test(sql) && binds.some(b => String(b).includes("East"))) {
      reached.push(sql); await block.promise;
    }
  };
  try {
    await p.route(variables, async route => {
      const req = route.request();
      if (req.method() !== "PUT") return route.fallback();
      const call = capture(req); calls.push(call);
      if (calls.length === 1) {
        original = real(req);
        const res = await original;
        call.status = res.status;
        // The socket is lost even when the guarded write succeeds.
        return route.abort("failed").catch(() => { });
      }
      const res = await real(req); call.status = res.status; call.received = res.headers.get("x-l1-revision");
      await answer(route, res);
    });
    const f = await note(p); await f.fill("East");
    await saveValues(p); await started(reached);
    actual("first write paused", storedNote(d), "North");
    if (!late) block.release();
    await message(p, unsure, calls[0]!.at);
    actual("storage on timeout", storedNote(d), late ? "North" : "East");
    await f.fill("North");
    await saveValues(p); await message(p, "Saved.");
    actual("confirmed North", storedNote(d), "North");
    block.release();
    const first = await original!;
    actual("guard on old write", first.status, late ? 409 : 200);
    await checkCorrection(p, d, calls, "stalled " + late);
  } finally {
    block.release(); s.hook.gate = null; await original;
  }
}
async function privateSample(p: Tab, stored: boolean) {
  const d = await draft("Private");
  actual("withheld sample", metadata.get(d.id)!.settings.samples["answer:drink"], undefined);
  actual("withheld sample in storage", storedDrink(d), "Tea");
  await load(p, d);
  const f = await note(p); await f.fill("East");
  const calls = await disturb(p, "PUT", "cut", stored);
  await saveValues(p); await message(p, unsure);
  actual("private first write", storedNote(d), stored ? "East" : "North");
  await f.fill("North"); await saveValues(p); await message(p, "Saved.");
  for (const call of calls) actual("private value stays off wire", JSON.parse(call.body!).samples["answer:drink"], undefined);
  actual("private sample survives", storedDrink(d), "Tea");
  await checkCorrection(p, d, calls, "private " + stored);
}
async function interleaved(p: Tab, open: () => Promise<Tab>, other: string, before: boolean) {
  const d = await draft("Writer"), q = await open();
  const calls: Call[] = [], hold = gate(), replayed: string[] = [];
  try {
    await load(p, d);
    if (before) await load(q, d);
    await p.route(variables, async route => {
      const req = route.request();
      if (req.method() !== "PUT") return route.fallback();
      const call = capture(req); calls.push(call);
      if (calls.length === 1) return route.abort("failed");
      const res = await real(req);
      call.status = res.status; call.received = res.headers.get("x-l1-revision");
      if (calls.length === 2 && !before) { replayed.push("East"); await hold.promise }
      await answer(route, res);
    });
    const f = await note(p);
    await f.fill("East"); await saveValues(p); await message(p, unsure);
    actual("East never arrived", storedNote(d), "North");
    await f.fill("North");
    if (!before) {
      await saveValues(p); await started(replayed);
      actual("replay stored first", storedNote(d), "East");
      await load(q, d);
    }
    if (!before && other === "East") await (await drink(q)).selectOption({ label: "Tea" });
    else await (await note(q)).fill(other);
    await saveValues(q); await message(q, "Saved.");
    const winner = values(d);
    actual("other writer", storedNote(d), other);
    if (!before && other === "East") actual("other setting stored", storedDrink(d), "Tea");
    if (before) await saveValues(p); else hold.release();
    if (before && other === "East") {
      await message(p, "Saved.");
      actual("same stored edit acknowledged", calls[1]?.status, 200);
      await checkCorrection(p, d, calls, "identical second writer");
      return;
    }
    await message(p, conflict);
    actual("replayed first", [calls[1]?.body, calls[1]?.revision], [calls[0]?.body, calls[0]?.revision]);
    if (!before) replayProof(calls, "North");
    actual("conflict stops writes", calls.at(-1)?.status, 409);
    actual("other window preserved", values(d), winner);
    actual("my correction remains", await f.inputValue(), "North");
    const line = panel(p).getByText(conflict, { exact: true }).first();
    await probe(p, "Words", "other writer " + other + " before replay " + before, line,
      async () => await occurrences(p, conflict) === 1 ? "" : "missing other-window warning", { display: "none" });
  } finally { hold.release(); await q.context().close() }
}

async function newEntry(p: Page, kind: string) {
  await newMenu(p); await menu(p).getByText(kind, { exact: true }).click();
  const form = details(p).first(); await form.getByLabel(kind + " name", { exact: true }).waitFor();
  return form;
}
async function numberValue(form: Locator, value: string) {
  const first = visible(form.locator("[data-l1-operand]")).first();
  await first.locator("select[aria-label='Value']").selectOption({ label: "Type a number" });
  await visible(first.locator("input[aria-label='Number']")).first().fill(value);
}
async function replacement(p: Tab, name: string, late: boolean) {
  const timer = name === "Clock", kind = timer ? "Timer" : "Calculation", key = timer ? "timers" : "calcs";
  const d = await draft("Replace " + name);
  await load(p, d);
  const before = values(d), original = before[key].find((x: Obj) => x.label === name);

  const body = await expand(p, name);
  await button(body, "Delete").click();
  const confirm = visible(p.locator("dialog,[role=dialog],[role=alertdialog]"));
  if (await confirm.count()) await button(confirm, /^Delete/).click();
  actual("removed original", await row(p, name).count(), 0);
  const form = await newEntry(p, kind);
  await form.getByLabel(kind + " name", { exact: true }).fill("Replacement");
  if (timer) {
    await form.getByLabel("Starts when", { exact: true }).selectOption({ label: "Details first shows" });
    await form.getByLabel("Minutes", { exact: true }).fill("3");
  } else await numberValue(form, "7");
  await button(form, "Save " + kind.toLowerCase()).click();
  await row(p, "Replacement").waitFor();
  const release = gate(), calls: Call[] = [];
  await p.route(variables, async route => {
    const req = route.request();
    if (req.method() !== "PUT") return route.fallback();
    const c = capture(req); calls.push(c);
    const response = await real(req); c.status = response.status;
    if (calls.length === 1) await release.promise;
    await answer(route, response);
  });
  const hide = async () => {
    await filter(p, "Answers"); await search(p).fill("Note");
    await (await note(p)).fill("East");
  };
  try {
    await saveValues(p); await started(calls);
    const sent = JSON.parse(calls[0]!.body!)[key];
    check("deleted number reserved", sent.some((x: Obj) => x.label === "Replacement" && x.id !== original.id) && !sent.some((x: Obj) => x.id === original.id), sent);
    if (late) await hide();
  } finally { release.release() }
  const reason = "“" + name + "” is still used. Remove it there first.";
  await visible(panel(p).getByText(reason, { exact: true })).first().waitFor();
  actual("used refusal", calls[0]?.status, 409);
  actual("no changes stored", values(d), before);
  if (!late) await hide();
  actual("search retained", await search(p).inputValue(), "Note");
  actual("filter retained", await filterButton(p, "Answers").getAttribute("aria-pressed"), "true");
  actual("hidden row stays hidden", await row(p, name).count(), 0);
  actual("one refusal while hidden", await occurrences(p, reason), 1);
  const warning = visible(panel(p).locator(".values-warning")).filter({ hasText: reason });
  actual("one visible warning", await warning.count(), 1);
  check("reason in warning", normal(await warning.first().innerText()).includes(reason), await warning.allInnerTexts());
  actual("selected Note still open", await visible(row(p, "Note").locator(fields)).first().inputValue(), "East");
  await search(p).fill(""); await filter(p, "All");
  const entry = row(p, name);
  const restored = visible(entry.locator(".values-warning")).filter({ hasText: reason });
  await restored.first().waitFor();
  actual("reason on restored row", await restored.count(), 1);
  // A restored entry precedes its surviving follower. Clock has none, so it
  // follows the new timer. Sum still has its original dependent calculation.
  const expectedIds = timer ? ["t2", "t1"] : ["c2", "c1", "c3"];
  const prefix = timer ? "timer:" : "calc:";
  const ids = await rows(p).evaluateAll(els => els.map(e => e.getAttribute("data-l1-row")));
  actual("restored row order", ids.filter(id => id?.startsWith(prefix)), expectedIds.map(id => prefix + id));
  await refusalStyle(p, visible(entry.getByText(reason, { exact: true })).first(), name + " replaced " + late);
  actual("only one reason", await occurrences(p, reason), 1);
  await entry.evaluate((e: any) => e.scrollIntoView({ block: "center" }));
  await design(p, timer ? "values-timer" : "values-calc", entry, "-restored-" + (late ? "late" : "early"), [], entry);
  if (!await visible(entry.locator("[data-l1-calc-editor],[data-l1-timer-editor]")).count()) await head(entry).click();
  const places = visible(entry.locator("details").filter({ has: p.locator("summary:visible").filter({ hasText: /^Uses$/ }) }));
  await probe(p, "One place", name + " one Uses after replacement " + late, places.first(), async () => {
    const n = await visible(places).count(); return n === 1 ? "" : "Uses folds " + n;
  }, { display: "none" });
  await uses(entry); await visible(places.getByText(/Dependent/)).first().waitFor();
  await head(entry).click();
  actual("closed after refusal", await details(p).count(), 0);
  await saveValues(p); await message(p, "Saved.");
  const stored = values(d);
  actual("stored order after restoration", stored[key].map((x: Obj) => x.id), expectedIds);
  actual("restored in place", stored[key][expectedIds.indexOf(original.id)], original);
  actual("retained replacement", stored[key].filter((x: Obj) => x.label === "Replacement"), JSON.parse(calls[0]!.body!)[key].filter((x: Obj) => x.label === "Replacement"));
  actual("other work saved", storedNote(d), "East");
  actual("removal cleared", calls[1]?.removed ?? "", "");
}
async function pinned(p: Tab, kind: string, bySearch: boolean) {
  const timer = kind === "Timer", name = timer ? "Clock" : "Sum", other = timer ? "Sum" : "Clock";
  const d = await draft("Pinned"); await load(p, d);
  const before = values(d), log = record(p);
  const body = await expand(p, name);
  const field = body.getByLabel(kind + " name", { exact: true });
  await field.fill("");
  if (bySearch) await search(p).fill(other);
  else await filter(p, timer ? "Calculations" : "Timers");
  const selected = visible(panel(p).locator(timer ? "[data-l1-timer-editor]" : "[data-l1-calc-editor]"));
  await selected.waitFor();
  await head(row(p, other)).click();
  await selected.getByText("Enter a name.", { exact: true }).waitFor();
  await design(p, timer ? "values-timer" : "values-calc", selected, bySearch ? "-pinned-search" : "-pinned-filter");
  await probe(p, "Controls", kind + " pinned " + bySearch, selected, async () => {
    const count = await selected.count();
    return count === 1 && await button(selected, "Cancel").isVisible() && await occurrences(p, "Enter a name.") === 1 ? "" : "hidden invalid row " + count;
  }, { display: "none" });
  await button(selected, "Cancel").click();
  actual("closed no longer pinned", await row(p, name).count(), 0);
  await head(row(p, other)).click(); await details(p).first().waitFor();
  await unchanged(p, d, before, log);
}
async function partial(p: Tab, stepFirst: boolean) {
  const d = await draft("Partial"); await load(p, d);
  const before = values(d), log = record(p);
  const form = await newEntry(p, "Calculation");
  const step = () => button(form, /^\+\s*Step$/).click();
  if (stepFirst) await step();
  await numberValue(form, "4");
  if (!stepFirst) await step();
  await head(row(p, "Clock")).click();
  const operand = visible(panel(p).locator('[data-l1-calc-editor] [aria-label="Number"]')).first();
  await operand.waitFor();
  await design(p, "values-arithmetic", form, stepFirst ? "-step-first" : "-number-first");
  await probe(p, "Controls", "incomplete expression kept " + stepFirst, operand, async () => {
    const nums = await visible(form.locator('[aria-label="Number"]')).evaluateAll((els: any[]) => els.map(e => e.value));
    const steps = await visible(form.locator('[data-l1-operand]')).count();
    return nums[0] === "4" && steps === 2 ? "" : "unfinished arithmetic lost " + JSON.stringify({ nums, steps });
  }, { display: "none" });
  actual("no timer opened", await visible(panel(p).locator("[data-l1-timer-editor]")).count(), 0);
  await button(form, "Cancel").click();
  await unchanged(p, d, before, log);
}
async function typedAnswers(p: Tab, numberFirst: boolean) {
  const d = await draft(numberFirst ? "Typed number" : "Typed text"); await load(p, d);
  const form = await expand(p, "Typed choices");
  const switches = visible(form.locator(".lg-rb-row input[type=checkbox],.lg-rb-row [role=switch]"));
  const on = () => switches.evaluateAll((els: any[]) => els.filter(e => e.checked || e.getAttribute("aria-checked") === "true").map(e => (e.closest("label") || e.parentElement).innerText));
  await design(p, "values-if", form, numberFirst ? "-number-first" : "-text-first");
  const choices = () => switches.evaluateAll((els: any[]) => els.map(e => ({
    name: (e.closest("label") || e.parentElement).innerText.trim(),
    on: e.checked ?? (e.getAttribute("aria-checked") === "true")
  })));
  const names = ["1 (number)", "1 (text)", "Tea", "Water"].sort();
  const typed = (kind: string) => visible(form.locator(".lg-rb-row label"))
    .filter({ hasText: "1 (" + kind + ")" }).locator("input[type=checkbox],[role=switch]").first();
  const checkNames = async () => {
    const list = (await choices()).map(c => c.name).sort();
    return JSON.stringify(names) === JSON.stringify(list) ? "" : "expected " + JSON.stringify(names) + " saw " + JSON.stringify(list);
  };
  const active = visible(form.locator(".lg-rb-row input:checked,.lg-rb-row [role=switch][aria-checked=true]"));
  await probe(p, "One place", "distinct 1 switches " + numberFirst, active.first(), async () => {
    const picked = await on();
    const named = (await choices()).filter(x => x.name.includes("1"));
    return named.length === 2 && picked.length === 2 && picked.every(x => x.includes("1")) ? "" : "typed choices " + JSON.stringify({ named, picked });
  }, { display: "none" });
  const id = "P16 visible kinds " + numberFirst + " " + p.viewportSize()!.width;
  actual("Design Words " + id, await checkNames(), "");
  // Corrupt only the caption, leaving both switches and their bindings intact.
  const caption = await typed("number").evaluateHandle((e: any) => {
    const walker = e.ownerDocument.createTreeWalker(e.closest("label"), 4);
    for (let n = walker.nextNode(); n; n = walker.nextNode()) if (n.data.includes("number")) return n;
    throw Error("Number caption not painted");
  });
  const original = await caption.evaluate((t: any) => t.data);
  try {
    await caption.evaluate((t: any) => { t.data = t.data.replace("number", "text") });
    await frames(p);
    const red = await checkNames();
    check("missed identical captions " + id, !!red, red);
    if (red) noteBreak("Words", id + " duplicate text caption", red);
  } finally { await caption.evaluate((t: any, old) => { t.data = old }, original) }
  const output = async () => JSON.parse(await form.locator("[data-l1-if-out]").inputValue()).groups[0].values;
  const order = numberFirst ? ["number", "text"] : ["text", "number"];
  for (const kind of order) {
    const choice = typed(kind);
    await choice.click();
    await frames(p);
    actual("one independent selection", (await on()).length, 1);
    actual("other kind remains", await output(), kind === "number" ? ["1"] : [1]);
    await probe(p, "Controls", "P16 off row remains " + kind + " " + numberFirst, choice, async () => {
      const rows = await choices();
      return rows.some(r => r.name === "1 (" + kind + ")" && !r.on) ? "" : "cannot switch back " + JSON.stringify(rows);
    }, { display: "none" });
    await choice.click();
    actual("both captions restored", await checkNames(), "");
    const both = await output();
    actual("restoring a switch preserves both types", both.map((v: unknown) => typeof v).sort(), ["number", "string"]);
    check("both exact values", both.includes(1) && both.includes("1"), both);
  }
  await typed(order[0]!).click();
  const expected = numberFirst ? ["1"] : [1];
  actual("kept kind", await output(), expected);
  await button(form, "Save calculation").click(); await saveValues(p); await message(p, "Saved.");
  const read = () => values(d).calcs.find((c: Obj) => c.label === "Typed choices").tree.cond.groups[0].values;
  actual("stored exact selected type", read(), expected);
  await load(p, d); await expand(p, "Typed choices");
  actual("one retained after reload", (await on()).map(normal), ["1"]);
  actual("kept its type", read(), expected);
}
async function timerWords(p: Tab) {
  const d = await draft("Missing"); await load(p, d);
  const form = await expand(p, "Clock");
  await design(p, "timer-uses", form, "-missing");
  check("no internal references", !(await panel(p).innerText()).includes("lgs_removed_"), await panel(p).innerText());
  for (const text of ["Starts when", "Destination screen"]) {
    const list = form.getByLabel(text, { exact: true });
    const selected = list.locator("option:checked");
    await probe(p, "Words", "missing " + text, selected, async () => {
      const label = await selected.textContent(); return label === "Screen missing" ? "" : "retained " + text + " says " + label;
    }, { text: "lgs_removed (kept)" });
  }
  const price = form.locator('select[aria-label="Starts when"] option[value="@price_list"]');
  await probe(p, "Words", "price list start", price, async () => {
    const text = await price.textContent(); return text === "Price list opens" ? "" : "price list choice " + text;
  }, { text: "A button applies a price list (starts again on every tap)" });
}

async function stickyProof(p: Page, bar: Locator, list: Locator) {
  const save = saveButton(p);
  const read = () => save.evaluate((e: any) => {
    const w = e.ownerDocument.defaultView, b = e.getBoundingClientRect();
    const faults: string[] = [];
    if (b.bottom > w.innerHeight + 1 || b.top < 0 || b.left < 0 || b.right > w.innerWidth + 1 ||
      !e.contains(e.ownerDocument.elementFromPoint(b.x + b.width / 2, b.y + b.height / 2))) faults.push("Save not reachable " + JSON.stringify(b));
    let holder = e.parentElement;
    while (holder && w.getComputedStyle(holder).position !== "sticky") holder = holder.parentElement;
    const bottom = e.closest("[data-l1-vars]").getBoundingClientRect().bottom;
    if (bottom > w.innerHeight + 1) {
      if (!holder) faults.push("no sticky footer");
      else {
        const css = w.getComputedStyle(holder), rect = holder.getBoundingClientRect();
        if (css.backgroundColor !== "rgb(255, 255, 255)" || parseFloat(css.borderTopWidth) < 1 || Math.abs(rect.bottom - w.innerHeight) > 25.5)
          faults.push("sticky footer " + [css.backgroundColor, css.borderTopWidth, rect.bottom, w.innerHeight].join("/"));
      }
    }
    return faults.join(" | ");
  });
  await probe(p, "Layout", "logic-values sticky Save", save, read, { position: "relative", top: "1500px" });
  await list.last().evaluate((e: any) => e.scrollIntoView({ block: "center" }));
  await frames(p);
  actual("Save still visible at end", await read(), "");
  actual("inside Variables", await bar.locator("[data-l1-save]").count(), 1);
}
async function filterProof(p: Page) {
  const filterBar = toolbar(p);
  const read = () => filterBar.evaluate((e: any, expected) => {
    const bars = [...e.querySelectorAll("[data-choice-bar]")].filter(b => b.checkVisibility());
    const found = bars.map(b => ({ names: [...b.querySelectorAll("button")].filter(x => x.checkVisibility()).map(x => x.innerText.trim()), selected: b.querySelector("[aria-pressed=true]")?.innerText.trim() }));
    return found.length === 1 && JSON.stringify(found[0]?.names) === JSON.stringify(expected) && found[0]?.selected === "All" ? "" : "expected shared measured filter " + JSON.stringify(found);
  }, filters);
  await probe(p, "Controls", "logic-values shared filter", filterButton(p, "Answers"), read, { display: "none" });
}
async function fieldRefusal(p: Page, input: Locator, expected: string | null, name: string) {
  const read = () => input.evaluate((e: any, expected) => {
    const doc = e.ownerDocument;
    const messages = (e.getAttribute("aria-describedby") || "").split(/\s+/).map((id: string) => doc.getElementById(id))
      .filter((m: any) => m?.checkVisibility() && m.innerText.trim() && (!expected || m.innerText.trim() === expected));
    const box = e.getBoundingClientRect();
    const found = messages.map((m: any) => ({ text: m.innerText, color: doc.defaultView.getComputedStyle(m).color, inside: !!m.closest("label"), gap: m.getBoundingClientRect().top - box.bottom }));
    return found.length === 1 && found[0].color === "rgb(192, 57, 43)" && !found[0].inside && found[0].gap >= -0.99 && found[0].gap <= 16.99 ?
      "" : "field needs a separate red refusal below, saw " + JSON.stringify(found);
  }, expected);
  const id = await input.getAttribute("aria-describedby");
  if (id) {
    const line = visible(p.locator(id.split(/\s+/).filter(Boolean).map(x => "[id=" + JSON.stringify(x) + "]").join(","))).filter({ hasText: expected ?? /\S/ }).first();
    await refusalStyle(p, line, name);
  }
  actual("Design Words " + name + " " + p.viewportSize()!.width, await read(), "");
  const handle = await input.elementHandle();
  if (!id || !handle) throw Error("Missing aria-describedby on " + name);
  try {
    await handle.evaluate((e: any) => e.removeAttribute("aria-describedby"));
    const red = await read(); check("missed unbound refusal " + name, !!red, red);
    if (red) noteBreak("Words", name + " " + p.viewportSize()!.width + " unbound refusal", red);
  } finally { await handle.evaluate((e: any, id) => e.setAttribute("aria-describedby", id), id) }
}
async function rowDesign(p: Page, screen: Screen, name: string, body: Locator) {
  const first = visible(body.locator(fields)).first();
  const read = () => body.evaluate((e: any, name) => {
    const win = e.ownerDocument.defaultView, rect = (x: any) => x.getBoundingClientRect(), css = (x: any) => win.getComputedStyle(x);
    const nodes = [...e.querySelectorAll("*")].filter(x => x.checkVisibility() && rect(x).height > 0 && !x.closest("option,select,textarea,script,style"));
    const bad: string[] = [];
    const names = nodes.filter(x => [...x.childNodes].some(n => n.nodeType === 3 && n.data.trim() === name));
    if (names.length) bad.push("name repeated inside details " + name);
    const first = [...e.querySelectorAll("input,select,textarea")].find(x => x.checkVisibility() && rect(x).width > 0);
    if (!first) return "no first box";
    for (const x of nodes) {
      const words = x.innerText?.trim();
      if ((x.matches("summary") && /^(More|Uses|Advanced)$/.test(words)) || x.matches("button,a") && /^\+\s*Add answer$/i.test(words)) {
        let edge = rect(first).left;
        if (x.matches("button,a")) {
          let card = x.parentElement;
          while (card && card !== e && !(parseFloat(css(card).borderTopWidth) > 0 && card.querySelector("table"))) card = card.parentElement;
          if (!card || card === e) bad.push("Add answer outside its card");
          else edge = rect(card).left + 13;
        }
        if (Math.abs(rect(x).left - edge) >= 1) bad.push(words + " at " + rect(x).left + " instead of " + edge);
      }
      if (!x.matches("button,a,label,legend,summary,span,.form-label")) continue;
      if (!/^(\+\s*(or|Add condition)|From|Field|Condition|Value type|Answer)$/i.test(words)) continue;
      const b = rect(x);
      const above = nodes.filter(o => o !== x && !x.contains(o) && !o.contains(x) && rect(o).bottom <= b.top + .5 &&
        o.matches("button,select,input,textarea,summary,[data-choice-bar],.lg-rb-row,.studio-segmented,legend,.form-label,fieldset,table"));
      const gap = b.top - Math.max(...above.map(o => rect(o).bottom));
      if (Number.isFinite(gap) && gap >= 17) bad.push(words + " after " + gap + "px");
    }
    for (const x of nodes.filter(n => n.matches(".lg-rb-row label,.lg-rb-row .form-label"))) {
      const box = x.querySelector("input,select") || x.nextElementSibling;
      if (!box?.checkVisibility() || !box.matches("input,select") || box.type === "checkbox") continue;
      const text = [...x.childNodes].find(n => n.nodeType === 3 && n.data.trim());
      if (!text) continue;
      const range = e.ownerDocument.createRange(); range.selectNodeContents(text);
      const ink = range.getBoundingClientRect();
      const line = parseFloat(css(x).lineHeight) || ink.height;
      const under = rect(box).top - ink.bottom - (line - ink.height) / 2;
      if (Math.abs(under - 3) >= 1) bad.push(text.data + " gap " + under);
    }
    return bad.join(" | ");
  }, name);
  const baseline = await read(); actual("Design Layout " + screen + " " + p.viewportSize()!.width, baseline, "");
  const fold = visible(body.locator("summary").filter({ hasText: /^(More|Uses|Advanced)$/ })).first();
  if (await fold.count()) await probe(p, "Layout", screen + " fold alignment", fold, read, { position: "relative", left: "37px" });
  if (screen === "values-words" || screen === "values-points") {
    await probe(p, "Layout", screen + " add alignment", button(body, /^\+\s*Add answer$/), read, { position: "relative", left: "50px" });
  }
  const planted = await first.evaluateHandle((e: any, name) => {
    const duplicate = e.ownerDocument.createElement("b"); duplicate.textContent = name;
    duplicate.style.cssText = "display:block!important;position:relative!important;transition:none!important"; e.before(duplicate); return duplicate;
  }, name);
  try {
    await frames(p); const red = await read();
    check("missed duplicate heading " + name, red.includes("name repeated") && !baseline.includes("name repeated"), red);
    if (red.includes("name repeated")) noteBreak("One place", screen + " " + p.viewportSize()!.width + " second name", red);
  } finally { await planted.evaluate((e: any) => e.remove()) }
}

// A fixed handle lets us hide the message even if its text is the locator.
async function lineProof(p: Page, name: string, line: string) {
  const target = visible(panel(p).getByText(line, { exact: true })).first();
  await probe(p, "Words", name, target, async () => {
    const count = await occurrences(p, line);
    return count === 1 ? "" : "expected one " + line + " saw " + count;
  }, { display: "none" });
}
function withoutRevision(res: Response) {
  const headers = new Headers(res.headers);
  headers.delete("x-l1-revision");
  return Object.fromEntries(headers);
}
async function initialRead(p: Tab, fault: "header" | "storage" | "absent") {
  const d = await draft("Initial " + fault);
  const id = s.rowId("leadgen_quotes", d.id);
  const stored = values(d);
  let failed = false;
  if (fault === "absent") {
    s.db.prepare("DELETE FROM leadgen_dyn_quote_settings WHERE quote_id=? AND area='variables'").run(id);
  } else if (fault === "header") {
    await p.route(variables, async route => {
      if (route.request().method() !== "GET") return route.fallback();
      const res = await real(route.request());
      actual("load had revision", res.headers.has("x-l1-revision"), true);
      return route.fulfill({ status: res.status, headers: withoutRevision(res), body: Buffer.from(await res.arrayBuffer()) });
    });
  } else {
    s.hook.gate = async ({ method, path, sql, binds }) => {
      if (!failed && method === "GET" && path.split("?")[0] === varsPath &&
        /\bselect\s+json\s*,\s*updated_at\s+from\s+leadgen_dyn_quote_settings\b/i.test(sql) && Number(binds[0]) === id) {
        failed = true;
        throw Error(secret);
      }
    };
  }
  try {
    const requests: string[] = [];
    p.on("request", req => { if (variables(new URL(req.url()))) requests.push(req.method()) });
    const loaded = p.waitForResponse(res => variables(new URL(res.url())) && res.request().method() === "GET");
    await p.goto(bookmark(d), { waitUntil: "load" });
    const response = await loaded;
    actual("load status " + fault, response.status(), fault === "storage" ? 500 : 200);
    if (fault === "absent") {
      await ready(p);
      check("default revision", !!response.headers()["x-l1-revision"], response.status());
      actual("no load error", await occurrences(p, unloaded), 0);
      actual("no calculations", await row(p, "Sum").count(), 0);
      const field = await note(p);
      await probe(p, "Controls", "P12 editable default", field, async () =>
        await field.isEditable() ? "" : "default sample disabled", { disabled: "yes" });
      await field.fill("East"); await saveValues(p); await message(p, "Saved.");
      actual("first save without row", storedNote(d), "East");
      return;
    }
    if (fault === "storage") actual("first read interrupted", failed, true);
    else actual("header stripped", response.headers()["x-l1-revision"], undefined);
    await message(p, unloaded);
    await design(p, "logic-values", panel(p), "-missing-" + fault);
    await lineProof(p, "P12 failed " + fault, unloaded);
    const active = visible(panel(p).locator("button:enabled,input:enabled,textarea:enabled,select:enabled,[role=button]:not([aria-disabled=true])"));
    actual("failed load disabled", await active.count(), 0);
    actual("only first load", requests, ["GET"]);
    actual("failure cannot erase settings", values(d), stored);
  } finally { s.hook.gate = null }
}

async function incompleteConfirmation(p: Tab, part: "revision" | "settings") {
  const d = await draft("Headerless");
  await load(p, d);
  const calls: Call[] = [];
  await p.route(variables, async route => {
    const req = route.request();
    if (req.method() !== "PUT") return route.fallback();
    const call = capture(req); calls.push(call);
    const res = await real(req);
    call.status = res.status;
    call.received = res.headers.get("x-l1-revision");
    if (calls.length === 1) {
      if (part === "revision") return route.fulfill({ status: res.status, headers: withoutRevision(res), body: Buffer.from(await res.arrayBuffer()) });
      return route.fulfill({ status: res.status, headers: Object.fromEntries(res.headers), json: { saved: true } });
    }
    await answer(route, res);
  });
  const field = await note(p); await field.fill("East");
  await saveValues(p); await message(p, unsure);
  await lineProof(p, "P11 no " + part, unsure);
  actual("stored before loss of " + part, storedNote(d), "East");
  actual("edit preserved", await field.inputValue(), "East");
  await saveValues(p); await message(p, "Saved.");
  actual("identical retry and stored revision", calls.map(x => [x.body, x.revision, x.status, x.received]),
    Array(2).fill([calls[0]?.body, calls[0]?.revision, 200, calls[0]?.received]));
  check("both revisions provided", !!calls[0]?.revision && !!calls[0].received, calls);
}

async function refusedReplay(p: Tab) {
  const d = await draft("Replay refusal"); await load(p, d);
  const calls = await disturb(p, "PUT", "cut", false, "unknown", 2);
  const field = await note(p);
  await field.fill("East"); await saveValues(p); await message(p, unsure);
  await field.fill("West"); await saveValues(p); await message(p, refusal);
  await lineProof(p, "P13 replay refused", refusal);
  actual("only replay refused", calls.length, 2);
  actual("replay bytes", [calls[1]?.body, calls[1]?.revision], [calls[0]?.body, calls[0]?.revision]);
  actual("correction still visible", await field.inputValue(), "West");
  actual("refusal did not store", storedNote(d), "North");
  await saveValues(p); await message(p, "Saved.");
  actual("next press sends correction", calls.map(c => JSON.parse(c.body!).samples["answer:note"]), ["East", "East", "West"]);
  actual("same loaded revision", calls[2]?.revision, calls[0]?.revision);
  actual("stored correction", storedNote(d), "West");
  await load(p, d); actual("reloaded correction", await (await note(p)).inputValue(), "West");
}

// Lose the socket but leave the original request running. Both reads must
// have finished before either guarded write is allowed through.
async function overlap(p: Tab, firstWins: boolean) {
  const d = await draft("Overlap"); await load(p, d);
  const blocks = [gate(), gate()], reached: number[] = [], calls: Call[] = [];
  const deliver = gate();
  const completed: number[] = [];
  let original: Promise<Response> | undefined;
  s.hook.gate = async ({ sql, binds }) => {
    if (/(insert into|update)\s+leadgen_dyn_quote_settings/i.test(sql) && binds.some(v => String(v).includes("East"))) {
      const index = reached.length; reached.push(index);
      await blocks[index]?.promise;
    }
  };
  try {
    await p.route(variables, async route => {
      const req = route.request();
      if (req.method() !== "PUT") return route.fallback();
      const index = calls.length, call = capture(req); calls.push(call);
      const request = real(req).then(res => {
        call.status = res.status; call.received = res.headers.get("x-l1-revision");
        completed.push(index); return res;
      });
      if (!index) { original = request; return route.abort("failed") }
      const res = await request;
      if (index === 1) await deliver.promise;
      await answer(route, res);
    });
    const field = await note(p);
    await field.fill("East"); await saveValues(p);
    await started(reached); await message(p, unsure);
    await field.fill("North"); await saveValues(p);
    await started(reached, 2);
    actual("both reads precede either write", storedNote(d), "North");
    blocks[firstWins ? 0 : 1]!.release();
    await started(completed);
    actual("first guarded write", completed, [firstWins ? 0 : 1]);
    actual("winner stored", storedNote(d), "East");
    blocks[firstWins ? 1 : 0]!.release();
    await started(completed, 2);
    actual("both confirmed", calls.map(c => c.status), [200, 200]);
    check("one server revision for East", !!calls[0]?.received && calls[0].received === calls[1]?.received, calls);
    actual("nothing sent before acknowledgement", calls.length, 2);
    deliver.release(); await message(p, "Saved.");
    await lineProof(p, "P14 identical writes first wins " + firstWins, "Saved.");
    await checkCorrection(p, d, calls, "overlap " + firstWins);
  } finally {
    blocks.forEach(b => b.release()); deliver.release(); s.hook.gate = null; await original;
  }
}

async function restoreOrder(p: Tab, used: string, reverse: boolean, atEnd = false) {
  const d = await draft("Restore " + used);
  if (atEnd) {
    const { v, calcs, timers, samples } = values(d);
    await s.send("PUT", pathFor(d), { v, calcs: [calcs[2], calcs[0], calcs[1]], timers, samples });
    actual("C precedes both deleted rows", values(d).calcs.map((c: Obj) => c.label), ["C", "A", "B"]);
  }
  await load(p, d); await filter(p, "Calculations");
  const original = values(d);
  const remaining = original.calcs.filter((x: Obj) => x.label === used || x.label === "C");
  for (const name of reverse ? ["B", "A"] : ["A", "B"]) {
    const form = await expand(p, name);
    await button(form, "Delete").click();
    const confirm = visible(p.locator("dialog,[role=dialog],[role=alertdialog]"));
    if (await confirm.count()) await button(confirm, /^Delete/).click();
    await row(p, name).waitFor({ state: "hidden" });
  }
  actual("only C left", await rows(p).count(), 1);
  const response = p.waitForResponse(r => variables(new URL(r.url())) && r.request().method() === "PUT");
  await saveValues(p);
  const res = await response;
  actual("dependent calculation refused", res.status(), 409);
  const reason = "“" + used + "” is still used. Remove it there first.";
  const entry = row(p, used);
  const warning = visible(entry.getByText(reason, { exact: true })).first();
  await warning.waitFor();
  actual("refusal once", await occurrences(p, reason), 1);
  actual("nothing stored", values(d), original);
  const expected = remaining.map((x: Obj) => "calc:" + x.id);
  const order = () => rows(p).evaluateAll(list => list.sort((a, b) => a.getBoundingClientRect().top - b.getBoundingClientRect().top)
    .map(e => e.getAttribute("data-l1-row")));
  const id = used + (atEnd ? "-last" : reverse ? "-ba" : "-ab");
  await entry.evaluate((e: any) => e.scrollIntoView({ block: "center" }));
  await design(p, "values-calc", entry, "-order-" + id);
  await refusalStyle(p, warning, "P15 " + id);
  await probe(p, "Layout", "P15 surviving order " + id, entry, async () => {
    const got = await order();
    return JSON.stringify(got) === JSON.stringify(expected) ? "" : "expected " + JSON.stringify(expected) + " saw " + JSON.stringify(got);
  }, { position: "relative", top: atEnd ? "-250px" : "250px" });
  await saveValues(p); await message(p, "Saved.");
  actual("stored surviving order", values(d).calcs, remaining);
  await load(p, d); await filter(p, "Calculations");
  actual("order after reload", await order(), expected);
}

async function missingPopup(p: Tab) {
  const d = await draft("Pair");
  await load(p, d);
  const before = values(d), log = record(p);
  let missing = "";
  await p.route(url => url.pathname.endsWith("/l7/settings"), async route => {
    const res = await real(route.request());
    const reply = await res.json() as Obj;
    const trigger = reply.rules.find((r: Obj) => r.trigger?.kind === "timer_end" && r.trigger.timer === "timer:t1");
    missing = trigger?.popup || "";
    reply.popups = reply.popups.filter((x: Obj) => x.section_public_id !== missing);
    await route.fulfill({ status: res.status, headers: Object.fromEntries(res.headers), json: reply });
  });
  const form = await expand(p, "Clock"); await uses(form);
  const fold = visible(form.locator("details[open]")).filter({ has: p.locator("summary:visible").filter({ hasText: /^Uses$/ }) });
  const fallback = visible(fold.getByText(/Pop-up missing/)).first();
  await fallback.waitFor();
  check("removed known popup", !!missing, missing);
  await design(p, "timer-uses", form, "-missing-popup", common["timer-uses"].filter(t => t !== "Destination screen"));
  await probe(p, "Words", "P17 unresolved pop-up", fallback, async () => {
    const text = await fold.innerText();
    return !text.includes(missing) && text.split("Pop-up missing").length === 2 ? "" : "missing pop-up label " + text;
  }, { text: missing });
  await unchanged(p, d, before, log);
}

async function cleanAfterRefusal(p: Tab, replayOK: boolean) {
  const which = replayOK ? "correction" : "replay";
  const d = await draft("Confirmed after " + which);
  await load(p, d);
  const input = await note(p);
  const calls = await disturb(p, "PUT", "cut", replayOK, "unknown", replayOK ? 3 : 2);
  await input.fill("East");
  await saveValues(p); await message(p, unsure);
  const confirmed = replayOK ? "East" : "North";
  const edit = replayOK ? "North" : "West";
  actual("storage after lost reply", storedNote(d), confirmed);
  await input.fill(edit);
  await saveValues(p); await message(p, refusal);
  actual("refused " + which + " request count", calls.length, replayOK ? 3 : 2);
  actual("retry unchanged", [calls[1]?.revision, calls[1]?.body], [calls[0]?.revision, calls[0]?.body]);
  if (replayOK) replayProof(calls, edit);
  actual("retained edit", await input.inputValue(), edit);
  actual("last confirmed sample", storedNote(d), confirmed);
  actual("different sample still saveable", await saveButton(p).isEnabled(), true);
  await visible(p.locator(".studio-unsaved")).first().waitFor({ timeout: 1000 });

  await input.fill(confirmed);
  await expect.poll(() => visible(p.locator(".studio-unsaved")).count(), {
    timeout: 1000, interval: 40, message: "P20 returning to " + confirmed + " must clear the dot"
  }).toBe(0);
  await probe(p, "Controls", "P20 clean after refused " + which, saveButton(p), async () => {
    const state = { disabled: await saveButton(p).isDisabled(), dots: await visible(p.locator(".studio-unsaved")).count(),
      unsaved: await occurrences(p, "Unsaved changes") };
    return state.disabled && !state.dots && !state.unsaved ? "" : "confirmed sample still dirty " + JSON.stringify(state);
  }, { disabled: "no" });
  await design(p, "values-answers", await detail(p, "Note"), "-clean-" + which);
  p.asked.length = 0;
  const url = new URL(p.url());
  await p.locator(".lg-editor-head .lg-top-back").click();
  await p.waitForURL(u => u.pathname !== url.pathname, { waitUntil: "load" });
  actual("confirmed value needs no leave warning", p.asked, []);
  actual("no implicit correction", calls.length, replayOK ? 3 : 2);
  actual("unchanged on Back", storedNote(d), confirmed);
}

async function damagedInventory(p: Tab, damage: "unreadable" | "invalid", saving: boolean) {
  const d = await draft("Damaged " + damage);
  const id = s.rowId("leadgen_quotes", d.id);
  const read = () => s.db.prepare("SELECT json, updated_at FROM leadgen_dyn_quote_settings WHERE quote_id=? AND area='variables'").get(id);
  const original = read();
  const raw = damage === "unreadable" ? original.json.slice(0, -1) : JSON.stringify({ ...JSON.parse(original.json), v: 0 });
  const replace = (json: string) => s.db.prepare("UPDATE leadgen_dyn_quote_settings SET json=? WHERE quote_id=? AND area='variables'").run(json, id);
  const writes: string[] = [];
  const inject = () => {
    replace(raw);
    s.hook.gate = async ({ sql }) => {
      if (/\b(?:insert\s+into|replace\s+into|update|delete\s+from)\s+leadgen_dyn_quote_settings\b/i.test(sql)) writes.push(sql);
    };
  };
  try {
    if (saving) {
      await load(p, d);
      const input = await note(p);
      await input.fill("East");
      inject();
      const reply = p.waitForResponse(r => variables(new URL(r.url())) && r.request().method() === "PUT");
      await saveValues(p);
      const response = await reply;
      actual("damaged inventory refuses save", response.status(), 409);
      await message(p, conflict);
      await lineProof(p, "P21 " + damage + " save conflict", conflict);
      await statePicture(p, "-damaged-" + damage, conflict);
      actual("edit stays on screen", await input.inputValue(), "East");
      // A stale revision alone could explain that 409. Also exercise the
      // storage guard with the same valid draft and no revision comparison.
      const retry = await s.ask(API + pathFor(d), { method: "PUT", headers: { "content-type": "application/json" },
        body: response.request().postData() });
      actual("unreadable previous inventory blocks unguarded replacement", retry.status, 409);
    } else {
      // Damage only this private draft when Variables itself asks for it.
      await p.route(variables, async route => {
        if (route.request().method() === "GET") inject();
        await route.fallback();
      }, { times: 1 });
      const reply = p.waitForResponse(r => variables(new URL(r.url())) && r.request().method() === "GET");
      await p.goto(bookmark(d), { waitUntil: "load" });
      actual("damaged inventory fails load", (await reply).status(), 500);
      await message(p, unloaded);
      await lineProof(p, "P21 " + damage + " load", unloaded);
      await design(p, "logic-values", panel(p), "-damaged-" + damage);
      const active = visible(panel(p).locator("button:enabled,input:enabled,textarea:enabled,select:enabled,[role=button]:not([aria-disabled=true])"));
      actual("no editable defaults", await active.count(), 0);
    }
    actual("no database write on " + damage, writes, []);
    actual("preserved damaged record", read(), { ...original, json: raw });
  } finally {
    s.hook.gate = null;
    replace(original.json);
  }
}

async function incompleteMapping(p: Tab, points: boolean) {
  const d = await draft("Points");
  const before = values(d);
  const name = points ? "Score" : longName;
  const screen = points ? "values-points" : "values-words";
  const line = points ? "Enter the points." : "Enter the words.";
  const value = points ? "3" : "Cold";
  await load(p, d);
  const log = record(p);
  const form = await expand(p, name);
  await button(form, /^\+\s*Add answer$/).click();
  const answer = visible(form.locator('table input[aria-label="Answer"]')).last();
  const tr = answer.locator("xpath=ancestor::tr[1]");
  const box = visible(tr.locator(points ? "[data-p15-point]" : "[data-p15-word]")).first();
  await answer.fill("Juice");
  actual("new mapping starts empty", await box.inputValue(), "");
  await head(row(p, "Clock")).click();
  const warning = visible(tr.getByText(line, { exact: true })).first();
  await warning.waitFor();
  actual("one local refusal", await occurrences(p, line), 1);
  actual("custom answer retained", await answer.inputValue(), "Juice");
  actual("mapping is still empty", await box.inputValue(), "");
  actual("only this calculation remains open", await details(p).count(), 1);
  actual("no staging write", log.writes, []);
  actual("stored mapping unchanged", values(d), before);
  await probe(p, "Controls", "P22 " + screen + " focus", box, async () => {
    const focused = await box.isVisible() && await box.evaluate((e: any) => e.ownerDocument.activeElement === e);
    return focused ? "" : "missing value box should have focus";
  }, { display: "none" });
  await fieldRefusal(p, box, line, "P22 " + screen);
  await warning.scrollIntoViewIfNeeded();
  await design(p, screen, form, "-missing-mapping", [], tr);
  await box.fill(value);
  await button(form, "Save calculation").click();
  actual("refusal cleared after completing mapping", await occurrences(p, line), 0);
  actual("local Save only", log.writes, []);
  await saveValues(p); await message(p, "Saved.");
  const lookup = values(d).calcs.find((c: Obj) => c.label === name).tree.lookup;
  const prior = before.calcs.find((c: Obj) => c.label === name).tree.lookup;
  const map = (data: Obj) => points ? data.points["answer:drink"] : data.words;
  actual("new and original mappings stored", map(lookup), { ...map(prior), Juice: points ? 3 : "Cold" });
  await load(p, d);
  await expand(p, name);
  actual("custom key after reload", await answer.inputValue(), "Juice");
  actual("custom mapping after reload", await box.inputValue(), value);
}

async function incompleteUses(p: Tab, list: "rules" | "prices", wrongType: boolean) {
  await load(p, pair);
  const before = values(pair), log = record(p);
  const id = list + (wrongType ? "-wrong-type" : "-missing");
  const path = list === "rules" ? "/l7/settings" : "/timer-prices";
  const changed: string[] = [];
  const errors = p.said.length;
  await p.route(url => url.pathname.endsWith(path), async route => {
    const req = route.request();
    const response = await real(req);
    const data = await response.json() as Obj;
    actual("uses source " + list, [response.status, Array.isArray(data[list])], [200, true]);
    if (wrongType) data[list] = { message: secret };
    else delete data[list];
    changed.push(req.url());
    await route.fulfill({ status: 200, headers: Object.fromEntries(response.headers), json: data });
  });
  const form = await expand(p, "Bell");
  await uses(form);
  await started(changed);
  const fold = visible(form.locator("details[open]")).filter({ has: p.locator("summary:visible").filter({ hasText: /^Uses$/ }) });
  // The decision requires a failed read but does not specify its wording.
  const failure = /\b(?:could not|couldn['’]t|cannot|can['’]t|unable|unavailable|failed|failure|not loaded|not available|try again|reload|error)\b/i;
  const result = visible(fold.getByText(failure)).first();
  await expect.poll(async () => {
    const text = normal(await fold.innerText());
    return failure.test(text) ? "failure" : JSON.stringify({ text, errors: p.said.slice(errors) });
  }, { timeout: 3500, message: "P23 " + id + " must show a failed Uses read" }).toBe("failure");
  await probe(p, "Words", "P23 " + id, result, async () => {
    const text = normal(await fold.innerText());
    return failure.test(text) && !/not used|ZZZZZZ|TypeError|SyntaxError|undefined|\[object Object\]/i.test(text)
      ? "" : "Uses must report a failed read, saw " + JSON.stringify(text);
  }, { text: "Not used" });
  actual("no unhandled error", p.said.slice(errors), []);
  actual("no response text", await occurrences(p, secret), 0);
  await design(p, "timer-uses", form, "-" + id, ["Uses"], fold);
  await unchanged(p, pair, before, log);
}
