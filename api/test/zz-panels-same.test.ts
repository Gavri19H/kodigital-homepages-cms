// From api/, on the same worker and with the same PANEL_DIR for both invocations:
// PART_SET=0 PANEL_RUN=before npx vitest run test/zz-panels-same.test.ts --maxWorkers=1
// Repeat with PANEL_RUN=after once the workflow has overlaid layout and Studio sources. Sets 0..3 are disjoint.
// "before" also runs an independent replay from a new database and checks three real DOM faults.
// Files are gzipped JSON, keyed by state, with one text line per drawn element in document order.
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { clearTimeout, setTimeout } from "node:timers";
import { gunzipSync, gzipSync } from "node:zlib";
import type { Locator, Page, Request, Response } from "playwright";
import { expect, it, vi } from "vitest";
import type { Editor } from "./helpers/dyn-look-p05-editor";

const set = process.env.PART_SET;
const mode = process.env.PANEL_RUN ?? "before";
const PRESS_MS = 20_000;
const dir = join(process.env.PANEL_DIR ?? join(tmpdir(), "panels-same"), "set-" + set);
const hash = (text: string) => createHash("sha256").update(text).digest("hex");
const missed = "PRESS NOT TAKEN";
type State = { lines: string[]; looks: Record<string, string> };
type States = Record<string, State | typeof missed>;
const log = (line: string) => process.stdout.write(line + "\n");
const omissions = "Omitted DOM id/for and ID references. Aliased generated quote, funnel, variant, theme, section, offer and page IDs by fixture name. No unstable rows ignored.";

// Store each distinct computed style once. Lines and their state hashes only
// carry its digest. Resolve the two dictionaries just for a differing pair.
function encode(read: ReturnType<typeof readPanel>, alias = (s: string) => s): State {
  const looks: Record<string, string> = {};
  const ids = read.styles.map(raw => {
    const style = alias(raw), id = hash(style).slice(0, 16);
    if (looks[id] && looks[id] !== style) throw Error("computed style hash collision");
    looks[id] = style;
    return id;
  });
  const lines = read.lines.map(line => {
    const row = JSON.parse(alias(line));
    row.look = ids[row.look];
    return JSON.stringify(row);
  });
  return { looks, lines };
}

function describe(line: string | undefined, other: string | undefined, a?: State, b?: State) {
  if (!line || !other || !a || !b) return line ?? "<absent>";
  const row = JSON.parse(line), peer = JSON.parse(other);
  if (row.look === peer.look) return line;
  const style = JSON.parse(a.looks[row.look]!), compared = JSON.parse(b.looks[peer.look]!);
  row.look = Object.fromEntries(Object.entries(style).filter(([k, v]) => v !== compared[k]));
  return JSON.stringify(row);
}

function comparison(name: string) {
  let same = 0, total = 0;
  const examples: string[] = [], more: string[] = [];
  return {
    part(part: string, left: States, right: States) {
      for (const state of new Set([...Object.keys(left), ...Object.keys(right)])) {
        total++;
        const before = left[state], after = right[state];
        // Reasons are diagnostic only. A missing state is distinct from a miss.
        if (before === missed && after === missed) { same++; continue; }
        const l = before === missed ? undefined : before, r = after === missed ? undefined : after;
        const a = l?.lines ?? (before === missed ? [missed] : []);
        const b = r?.lines ?? (after === missed ? [missed] : []);
        let different = false;
        for (let i = 0; i < Math.max(a.length, b.length); i++) {
          if (a[i] === b[i]) continue;
          const out = different ? more : examples;
          if (out.length < 40) out.push(`${part} ${state} element ${i + 1}\n- ${describe(a[i], b[i], l, r)}\n+ ${describe(b[i], a[i], r, l)}`);
          different = true;
          if (!l || !r || more.length === 40) break;
        }
        if (!different) same++;
      }
    },
    report() {
      // Show at least one line per changed state before spending the rest on shifted neighbours.
      const lines = examples.concat(more).slice(0, 40);
      log([`${name} SAME ${same} of ${total}`, ...lines].join("\n"));
      return { same, total, lines };
    },
  };
}

// Runs in Chromium. Include off-screen settings reachable by scrolling. Text belongs to
// its immediate element, so one word change doesn't swamp the report with ancestors.
type Fault = "bar to list" | "row +4px" | "short word";
function readPanel(root: any, fault: Fault | null) {
  const doc = root.ownerDocument, w = doc.defaultView;
  const visible = (e: any) => e.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true });
  const all = (sel: string) => [...root.querySelectorAll(sel)].filter(visible);
  const words = (s: string) => s.replace(/\s+/g, " ").trim();
  const attr = (e: any, key: string) => e.getAttribute(key);
  function read() {
    const lines: string[] = [], styles = new Map<string, number>();
    // Unequal sides can serialize as an empty shorthand (especially border).
    const properties = ["color", "background-color", "background-image", "background-position",
      "background-size", "background-repeat", "background-origin", "background-clip", "background-attachment",
      "border-radius", "border-image", "font-size", "font-weight", "text-transform", "letter-spacing",
      "opacity", "display", "position", ...["top", "right", "bottom", "left"].flatMap(side =>
        [`border-${side}-width`, `border-${side}-style`, `border-${side}-color`, `padding-${side}`, `margin-${side}`])];
    for (const e of [root, ...root.querySelectorAll("*")]) {
      if (e.matches("option,optgroup,script,style,template")) continue;
      const drawn = visible(e);
      if (!drawn && (![...e.childNodes].some(n => n.nodeType === 3 && n.data.trim()) || w.getComputedStyle(e).display !== "contents")) continue;
      const rect = e.getBoundingClientRect();
      const texts: string[] = [];
      for (const node of e.childNodes) {
        if (node.nodeType !== 3 || !node.data.trim() || e.matches("textarea,select")) continue;
        const range = doc.createRange();
        range.selectNodeContents(node);
        if ([...range.getClientRects()].some(r => r.width && r.height)) texts.push(words(node.data));
      }
      if ((!drawn || !(rect.width || rect.height)) && !texts.length) continue;
      const list = e.matches("select") ? [...e.selectedOptions].map(o => o.label) : undefined;
      const bar = e.matches('[data-choice-bar],[data-insp-form=joined],[role=radiogroup],[data-look-control=chips],.studio-segmented')
        ? [...e.children].filter(b => visible(b) && b.matches("button,label,[role=radio]")).map(b =>
          [words(b.innerText), b.matches('[aria-pressed=true],[aria-checked=true],:has(input:checked)')]) : undefined;
      const owner = e.closest("[data-look-key],[data-insp-control],[data-part-fold]");
      const computed = w.getComputedStyle(e);
      const style: Record<string, string> = {};
      for (const property of properties) style[property] = computed.getPropertyValue(property);
      const signature = JSON.stringify(style);
      if (!styles.has(signature)) styles.set(signature, styles.size);
      lines.push(JSON.stringify({
        look: styles.get(signature),
        at: owner?.dataset.lookKey ?? owner?.dataset.inspControl ?? owner?.dataset.partFold,
        tag: e.localName, classes: [...e.classList], role: attr(e, "role"), "aria-pressed": attr(e, "aria-pressed"),
        selected: attr(e, "aria-selected"), expanded: attr(e, "aria-expanded"), checked: e.checked ?? attr(e, "aria-checked"),
        hidden: e.hasAttribute("hidden"), disabled: e.matches(":disabled"), open: e.hasAttribute("open"),
        title: attr(e, "title"), label: attr(e, "aria-label"), text: texts.join(" "), value: typeof e.value === "string" ? e.value : undefined,
        placeholder: attr(e, "placeholder"), type: attr(e, "type"), bar, list,
        box: [rect.x, rect.y, rect.width, rect.height].map(Math.round),
      }));
    }
    if (!lines.length) throw Error("empty panel");
    return { lines, styles: [...styles.keys()] };
  }
  if (!fault) return read();

  // Read synchronously before the product observer can repair the plant.
  if (fault === "bar to list") {
    const bar = all('[data-insp-form=joined],[data-choice-bar]').find(b => b.querySelectorAll(":scope > button").length >= 2);
    if (!bar) throw Error("missing bar for plant");
    const list = doc.createElement("select");
    for (const b of bar.querySelectorAll(":scope > button"))
      list.add(new w.Option(b.innerText, b.innerText, false, attr(b, "aria-pressed") === "true"));
    bar.replaceWith(list);
    try { return read(); } finally { list.replaceWith(bar); }
  }
  if (fault === "row +4px") {
    const row = all("[data-look-key],[data-insp-control]").find(e => e.offsetHeight > 8);
    if (!row) throw Error("missing row for plant");
    const style = row.style.cssText, height = row.getBoundingClientRect().height;
    row.style.setProperty("box-sizing", "border-box", "important");
    for (const prop of ["min-height", "height", "max-height"]) row.style.setProperty(prop, height + 4 + "px", "important");
    try {
      if (Math.round(row.getBoundingClientRect().height - height) !== 4) throw Error("plant did not grow 4px");
      return read();
    } finally { row.style.cssText = style; }
  }
  const node = all("button,summary,[data-part-caption]").flatMap(e => [...e.childNodes])
    .find(n => n.nodeType === 3 && /[a-z]{4}/i.test(n.data));
  if (!node) throw Error("missing word for plant");
  const was = node.data;
  node.data = was.replace(/([a-z]{3,})[a-z]\b/i, "$1");
  try { return read(); } finally { node.data = was; }
}

// No network-idle sleep on every tab. Wait out actual requests (including lazy
// widgets and plan replies), fonts, finite transitions and three quiet paints.
// A request crossing the sample invalidates it, even if already completed.
function watch(page: Page) {
  let changes = 0, lastChange = 0;
  const pending = new Set<Request>();
  page.on("request", r => {
    if (["fetch", "xhr", "script", "image"].includes(r.resourceType())) { pending.add(r); changes++; lastChange = Date.now(); }
  });
  function done(r: Request) { if (pending.delete(r)) { changes++; lastChange = Date.now(); } }
  page.on("requestfailed", done);
  page.on("requestfinished", done);
  const rest = async (panel: Locator) => {
    const end = Date.now() + 30_000;
    do {
      const since = changes;
      await panel.evaluate(async (root: any) => {
        const doc = root.ownerDocument, w = doc.defaultView;
        for (let p = root; p; p = p.parentElement) { p.scrollTop = 0; p.scrollLeft = 0; }
        doc.scrollingElement.scrollTop = 0;
        await doc.fonts.ready;
        let quiet = 0;
        const observer = new w.MutationObserver(() => { quiet = 0; });
        observer.observe(root, { subtree: true, childList: true, characterData: true, attributes: true });
        const end = Date.now() + 25_000;
        try {
          while (quiet < 3) {
            await new Promise(w.requestAnimationFrame.bind(w));
            if (Date.now() > end || !root.isConnected) throw Error("panel did not settle: " + root.dataset.inspEntry);
            const moving = root.getAnimations({ subtree: true }).some((a: any) =>
              (a.pending || a.playState === "running") && Number.isFinite(a.effect?.getComputedTiming().endTime));
            if (moving || doc.fonts.status !== "loaded" || root.querySelector("select[data-here-role]:disabled") ||
                [...root.querySelectorAll("[data-look-status]")].some(e => /^Loading/.test(e.textContent))) quiet = 0;
            else quiet++;
          }
        } finally { observer.disconnect(); }
      });
      if (!pending.size && since === changes) return;
    } while (Date.now() < end);
    throw Error("requests did not settle: " + [...pending].map(r => new URL(r.url()).pathname).join(", "));
  };
  return { rest, network: () => pending.size || Date.now() - lastChange < 1000 ? -1 : changes };
}
type Watch = ReturnType<typeof watch>;
type Rest = Watch["rest"];

async function expand(panel: Locator, rest: Rest) {
  // Includes nested and lazily mounted disclosures. Leave the ones which
  // arrived open untouched when restoring the initial state for the next role.
  for (let i = 0; i < 12; i++) {
    const count = await panel.evaluate((el: any) => {
      const opened = el.proofOpened ??= [];
      const selector = 'details:not([open]) > summary,button[aria-expanded=false]:is([data-look-kind-toggle],[data-insp-fold],[data-fold],[data-design=fold])';
      const buttons = [...el.querySelectorAll(selector)].filter(b => b.checkVisibility());
      for (const button of buttons) {
        opened.push(button);
        button.click();
      }
      return buttons.length;
    });
    if (!count) return;
    await rest(panel);
  }
  throw Error("folds still opening");
}
async function restore(panel: Locator) {
  await panel.evaluate((el: any) => {
    for (const b of (el.proofOpened ?? []).reverse()) {
      if (!b.isConnected) continue;
      if (b.matches("summary")) b.parentElement.open = false;
      else if (b.matches('[aria-expanded=true]')) b.click();
    }
    el.proofOpened = [];
  });
}

async function tab(panel: Locator, name: string, rest: Rest) {
  await panel.evaluate((el: any, name) => {
    const button = [...el.querySelectorAll("[data-insp-tab-btn]")].find(b => b.dataset.inspTabBtn === name);
    if (button && !button.hidden && button.getAttribute("aria-selected") !== "true") button.click();
  }, name);
  await rest(panel);
  const shown = await panel.locator("[data-insp-tab]:not([hidden])").evaluateAll((els: any[]) => els.map(e => e.dataset.inspTab));
  if (!shown.includes(name)) throw Error(`tab ${name} did not open (${shown})`);
}

async function choose(panel: Locator, role: string, rest: Rest) {
  if (!role) return;
  const picker = panel.locator("select[data-here-role]");
  if (await picker.inputValue() !== role) {
    await tab(panel, "Style", rest);
    await picker.evaluate((e: any, next) => {
      const i = [...e.options].findIndex(o => o.value === next);
      const bar = e.nextElementSibling;
      if (bar?.matches("[data-choice-bar]") && bar.checkVisibility()) bar.children[i].click();
      else {
        if (!e.checkVisibility()) throw Error("unreachable role " + next);
        e.value = next;
        e.dispatchEvent(new (globalThis as any).Event("change", { bubbles: true }));
      }
    }, role);
    await rest(panel);
  }
  expect(await picker.inputValue()).toBe(role);
}

type Kind = "choice" | "number" | "colour";
type Press = { key?: string; kind: Kind; row: string; field: string; from: string; to: string };
type Target = Press & { tab: string; role: string };
// Find reversible controls on the *drawn* panel. Prefer the role's look rows.
// Remember the owner rather than a node handle: a plan reply replaces the controls.
function candidates(panel: any) {
  const found: Press[] = [];
  const shown = (e: any) => e && !e.matches(":disabled,[aria-disabled=true]") && !e.readOnly &&
    e.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }) && e.offsetWidth && e.offsetHeight;
  const rows = [...panel.querySelectorAll("[data-look-key]"), ...panel.querySelectorAll("[data-insp-control]")];
  for (const el of rows) {
    // Part defaults can repeat the same key across dozens of theme elements.
    // Use its own single-valued settings for presses, not those nested editors.
    if (el.closest("[data-look-kind],[data-insp-several],[data-studio-switches],[data-one-control],[data-part-shortcut],tr,[data-insp-row]")) continue;
    // A change of editor, picture type, unit or preset family can remove the
    // very control needed to reverse it. Prefer standalone scalar settings.
    if (el.matches('[data-insp-control$="/picture-or-icon"],[data-insp-control$="/default-look"]')) continue;

    if (!el.checkVisibility() && ![...el.querySelectorAll("input,button,select")].some(shown)) continue;
    const key = el.hasAttribute("data-look-key") ? "data-look-key" : "data-insp-control";
    const row = `[${key}=${JSON.stringify(el.getAttribute(key))}]`;
    if (panel.querySelectorAll(row).length !== 1) continue;
    const add = (kind: Kind, field: string, from: string, to: string) => {
      if (!found.some(p => p.kind === kind) && from !== to) found.push({
        kind, row, field, from, to, key: field.includes("data-look-") ? el.dataset.lookKey : undefined,
      });
    };
    const chips = [...el.querySelectorAll("button:is([data-look-chip],[data-insp-option]):not([data-insp-action])")].filter(shown);
    const picked = chips.find(b => b.ariaPressed === "true");
    const other = chips.find(b => b.parentElement === picked?.parentElement && b.ariaPressed === "false" && !/^(Theme|None|Auto)$/i.test(b.innerText));
    if (picked && other && !el.matches("[data-look-preset]:not([data-single-choice])") &&
        chips.every(b => b.parentElement === picked.parentElement) &&
        chips.filter(b => b.ariaPressed === "true").length === 1) {
      const attr = picked.hasAttribute("data-look-chip") ? "data-look-chip" : "data-insp-option";
      if (other.hasAttribute(attr)) add("choice", attr, picked.getAttribute(attr), other.getAttribute(attr));
    }
    for (const field of ["[data-look-input] input[type=number]", "input[type=number][data-insp-input]"]) {
      const els = el.querySelectorAll(field), n = els[0];
      if (els.length !== 1 || !shown(n) || n.closest("[data-look-control=switch],[data-look-control=object]") ||
          (!n.value && n.required)) continue;
      const probe = n.cloneNode();
      for (const direction of [1, -1]) {
        probe.value = n.value || n.min || "1";
        if (probe.step === "any") probe.step = "1";
        probe.stepUp(direction);
        if (probe.validity.valid && probe.value && probe.value !== n.value) add("number", field, n.value, probe.value);
      }
    }
    for (const field of ["[data-look-control=colour] select", "[data-studio-colour] select", "select[data-insp-input]", "select[data-insp-list]", "select[data-look-control]"]) {
      const els = el.querySelectorAll(field), list = els[0];
      if (els.length !== 1 || list.matches(":disabled") || list.multiple || list.selectedIndex < 0 ||
          list.selectedOptions[0].matches(":disabled,[hidden]") || list.closest("[data-look-control=switch],[data-look-control=object]")) continue;
      const bar = list.nextElementSibling?.matches("[data-choice-bar]") ? list.nextElementSibling : null;
      if (bar ? !shown(bar.children[list.selectedIndex]) : !shown(list)) continue;
      const colour = list.closest("[data-look-control=colour],[data-studio-colour],[data-insp-type=color]");
      const to = [...list.options].find(o => !o.selected && !o.matches(":disabled,[hidden]") && o.value &&
        (!bar || shown(bar.children[o.index])) &&
        (colour ? /^(accent|brand_primary|brand_secondary)$/.test(o.value) : !/^(Theme|None|Auto)$/.test(o.label)));
      if (to && (colour || key === "data-look-key" || el.matches('[data-insp-type="enum"],[data-insp-type="chips"]')))
        add(colour ? "colour" : "choice", field, list.value, to.value);
    }
    if (found.length === 3) break;
  }
  return found;
}

// Re-resolve by row and option on every paint. A plan can replace both the
// field and its bar, and the native select behind a bar can lie about what shows.
async function checkPress(root: any, args: { p: Target; back: boolean; fire: boolean; ms: number }) {
  const { p, back } = args, value = back ? p.from : p.to, previous = back ? p.to : p.from;
  const doc = root.ownerDocument, w = doc.defaultView;
  const shown = (e: any) => e && !e.matches(":disabled,[aria-disabled=true]") && !e.readOnly &&
    e.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }) && e.offsetWidth && e.offsetHeight;
  function check(fire: boolean): string {
    const row = root.querySelector(p.row);
    if (!row || !root.querySelector(`[data-insp-tab=${JSON.stringify(p.tab)}]:not([hidden])`)) return "row or tab missing";
    if (p.role && root.querySelector("select[data-here-role]")?.value !== p.role) return "role changed";
    if (p.field.startsWith("data-")) {
      const chip = (v: string) => [...row.querySelectorAll("button[" + p.field + "]")]
        .filter(e => shown(e) && e.getAttribute(p.field) === v);
      const from = chip(previous), to = chip(value);
      if (from.length !== 1 || to.length !== 1) return "choice missing, ambiguous, hidden or disabled";
      if ((fire ? from : to)[0].getAttribute("aria-pressed") !== "true" ||
          (fire ? to : from)[0].getAttribute("aria-pressed") !== "false") return "wrong pressed choice";
      if (fire) to[0].click();
    } else {
      const fields = row.querySelectorAll(p.field), field = fields[0];
      if (fields.length !== 1 || field.matches(":disabled") || field.readOnly) return "missing, ambiguous or disabled field";
      const next = field.nextElementSibling;
      const bar = field.matches("select") && next?.matches("[data-choice-bar]") ? next : null;
      const expected = fire ? previous : value;
      if (field.value !== expected) return "shows " + JSON.stringify(field.value);
      if (field.matches("select")) {
        const option = [...field.options].find(o => o.value === value && !o.hidden && !o.matches(":disabled"));
        if (!option) return "option unavailable";
        if (bar) {
          const button = bar.children[option.index], selected = bar.children[field.selectedIndex];
          if (!shown(button) || !shown(selected) || selected.getAttribute("aria-pressed") !== "true" ||
              selected.textContent.trim() !== field.selectedOptions[0].label.trim()) return "bar does not show the selected value";
          if (fire) button.click();
          return "";
        }
      }
      if (!shown(field)) return "field hidden";
      if (fire) {
        field.value = value;
        for (const name of ["input", "change"]) field.dispatchEvent(new w.Event(name, { bubbles: true }));
      }
    }
    return "";
  }
  if (args.fire) {
    const active = doc.activeElement;
    if (active && root.contains(active) && active.matches("input,textarea,select,[contenteditable]")) active.blur();
    const why = check(true);
    if (why) throw Error("before press: " + why);
  }
  const now = (): number => w.performance.now();
  let since: number | undefined, reason = "panel still changing", box = "";
  const observer = new w.MutationObserver(() => { since = undefined; });
  observer.observe(root, { subtree: true, childList: true, characterData: true, attributes: true });
  try {
    const end = now() + args.ms;
    while (now() < end) {
      await new Promise(w.requestAnimationFrame.bind(w));
      if (!root.isConnected) return "panel replaced";
      const issue = check(false) || root.querySelector("[data-look-status][role=alert]")?.textContent ||
        (root.querySelector("select[data-here-role]:disabled") ||
          [...root.querySelectorAll("[data-look-status]")].some(e => /^Loading/.test(e.textContent)) ? "still loading" : "");
      const moving = doc.fonts.status !== "loaded" || root.getAnimations({ subtree: true }).some((a: any) =>
        (a.pending || a.playState === "running") && Number.isFinite(a.effect?.getComputedTiming().endTime));
      const size = JSON.stringify(root.getBoundingClientRect());
      if (size !== box) { box = size; since = undefined; }
      reason = issue || "panel still changing";
      if (issue || moving) since = undefined;
      else {
        since ??= now();
        if (now() - since >= 1000) return "";
      }
    }
    return reason;
  } finally { observer.disconnect(); }
}

// Bound even a suspended renderer. A pending reply, or one that crossed the
// quiet second, invalidates the sample. Only the first iteration dispatches.
async function press(panel: Locator, p: Target, back: boolean, watcher: Watch) {
  const end = Date.now() + PRESS_MS, page = panel.page();
  let why = "panel did not respond", alarm: NodeJS.Timeout;
  const timeout = new Promise<never>((_, reject) => {
    alarm = setTimeout(() => reject(Error(why + " after 20s")), PRESS_MS);
  });
  const key = p.key;
  let answered = !key;
  const answer = (response: Response) => {
    if (!key || !response.url().endsWith("/looks/plan")) return;
    const request = response.request();
    if (request.method() === "POST" && Object.hasOwn(request.postDataJSON()?.changes ?? {}, key))
      answered = response.ok();
  };
  page.on("response", answer);
  try {
    for (let fire = true; Date.now() < end; fire = false) {
      const ms = Math.min(2500, end - Date.now());
      const reason = await Promise.race([timeout, panel.evaluate(checkPress, { p, back, fire, ms }, { timeout: Math.max(1, end - Date.now()) })]);
      if (reason) { why = reason; continue; }
      if (!answered) { why = "no completed plan for " + key; continue; }
      const since = watcher.network();
      if (since < 0) { why = "waiting for reply"; continue; }
      const read = await Promise.race([timeout, panel.evaluate(readPanel, null)]);
      if (watcher.network() === since) return read;
      why = "request crossed snapshot";
    }
    throw Error(why + " after 20s");
  } finally {
    page.off("response", answer);
    clearTimeout(alarm!);
  }
}

async function sweep(page: Page, part: string, width: number, rest: Rest, states: States, expectedRoles: string[],
    targets: Map<Kind, Target> | undefined, alias: (s: string) => string) {
  const panel = page.locator(`[data-insp-entry="${part}"]:not([hidden])`).first();
  await panel.waitFor({ state: "visible" });
  await rest(panel);
  const roles: string[] = await panel.evaluate((el: any) => {
    const picker = el.querySelector("select[data-here-role]");
    if (!picker || picker.closest("label[hidden],[data-studio-module][hidden]")) return [];
    return [picker.value, ...[...picker.options].filter(o => !o.selected && !o.disabled && !o.hidden).map(o => o.value)];
  });
  expect([...roles].sort(), part + " Different here").toEqual(expectedRoles);

  const save = async (role: string, tab: string, step: string) => {
    const key = `${width} ${tab} role=${role || "-"} ${step}`;
    if (states[key]) throw Error("duplicate state " + key);
    states[key] = encode(await panel.evaluate(readPanel, null), alias);
  };
  for (const role of roles.length ? roles : [""]) {
    await choose(panel, role, rest);
    const tabs: string[] = await panel.evaluate((el: any) => {
      const buttons = [...el.querySelectorAll("[data-insp-tab-btn]")];
      if (!buttons.length) return [...el.querySelectorAll("[data-insp-tab]:not([hidden])")].map(b => b.dataset.inspTab);
      return buttons.filter(b => !b.hidden && b.checkVisibility()).map(b => b.dataset.inspTabBtn);
    });
    if (!tabs.length) throw Error("no tabs for " + part);
    for (const name of tabs) {
      await tab(panel, name, rest);
      await save(role, name, "initial");
      await expand(panel, rest);
      await save(role, name, "expanded");
      // Probe the same expanded group that a fresh visit will open.
      if (targets && (targets.size < 3 || name === "Style")) {
        for (const p of await panel.evaluate(candidates)) {
          const prev = targets.get(p.kind);
          if (!prev || p.key && !prev.key || name === "Style" && prev.tab !== "Style" && !!p.key === !!prev.key)
            targets.set(p.kind, { ...p, role, tab: name });
        }
      }
      // Part defaults also has independent element disclosures with inner tab strips.
      const groups = await panel.evaluate((root: any) => Math.max(0, ...[...root.querySelectorAll("[data-look-tabs]")]
        .filter(t => t.checkVisibility()).map(t => t.querySelectorAll("[data-look-tab-toggle]").length)));
      for (let i = 1; i < groups; i++) {
        await panel.evaluate((root: any, i) => {
          for (const strip of root.querySelectorAll("[data-look-tabs]"))
            if (strip.checkVisibility()) strip.querySelectorAll("[data-look-tab-toggle]")[i]?.click();
        }, i);
        await rest(panel);
        await save(role, name, "expanded group " + i);
      }
      await restore(panel);
    }
  }
}

// Keep the P05 screens for views, payment parts and special placements intact.
// Other sample nodes share a section in batches of four, like T115. Only the
// in-memory editor store changes. No edit in this test is saved.
function batches(editor: Editor, parts: string[]) {
  const single = new Set(["part-button", "part-headline", "part-subheadline", "part-answers-table", "part-answer-toast",
    "part-popup", "part-exit-offer", "part-create-account", "part-defaults", "part-plan-cards", "part-addon-offer",
    "part-checkout", "part-in-page-progress", "part-timer", "part-sticky"]);
  const groups: string[][] = parts.filter(p => single.has(p)).map(p => [p]);
  const rest = parts.filter(p => !single.has(p));
  while (rest.length) {
    const batch = rest.splice(0, 4), first = batch[0]!;
    try {
      const id = editor.ids.sections[first]!;
      const stored = editor.db.prepare("SELECT content_json FROM leadgen_sections WHERE public_id=?").get(id) as { content_json: string };
      const content = JSON.parse(stored.content_json);
      content.components.splice(2, 0, ...batch.slice(1).map(p => editor.part(p)));
      editor.db.prepare("UPDATE leadgen_sections SET content_json=? WHERE public_id=?").run(JSON.stringify(content), id);
      groups.push(batch);
    } catch (error) {
      log(`Opening ${batch.join(", ")} individually | ${reason(error)}`);
      groups.push(...batch.map(part => [part]));
    }
  }
  return groups;
}

function aliasIds(editor: Editor) {
  const { sections, offers, ...top } = editor.ids;
  const ids = new Map(Object.entries(top).map(([name, id]) => [id, "@" + name]));
  for (const [kind, entries] of Object.entries({ sections, offers }))
    for (const [name, id] of Object.entries(entries)) ids.set(id, `@${kind}/${name}`);
  const pages = editor.db.prepare("SELECT public_id, position, name FROM leadgen_funnel_pages").all() as
    { public_id: string; position: number; name: string }[];
  for (const page of pages) ids.set(page.public_id, `@page/${page.position}/${page.name}`);
  const pattern = new RegExp([...ids.keys()].map(id => id.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|"), "g");
  return (line: string) => line.replace(pattern, id => ids.get(id)!);
}

async function plants(editor: Editor, rest: Rest) {
  await editor.open("part-email", 1280);
  const panel = editor.page.locator('[data-insp-entry="part-email"]:not([hidden])').first();
  await tab(panel, "Style", rest);
  await expand(panel, rest);
  for (const fault of ["bar to list", "row +4px", "short word"] as const) {
    await rest(panel);
    const key = "1280 Style expanded", diff = comparison("PLANT " + fault);
    const clean = encode(await panel.evaluate(readPanel, null));
    const broken = encode(await panel.evaluate(readPanel, fault));
    diff.part("part-email", { [key]: clean }, { [key]: broken });
    const result = diff.report();
    expect(result.same, fault).toBe(0);
    expect(result.lines.some(line => {
      const [, first, second] = line.split("\n");
      if (!first || !second || first.endsWith("<absent>") || second.endsWith("<absent>")) return false;
      const a = JSON.parse(first.slice(2)), b = JSON.parse(second.slice(2));
      if (fault === "bar to list") return a.bar?.length && b.list && b.tag === "select";
      if (fault === "row +4px") return b.box[3] - a.box[3] === 4;
      return a.text.length === b.text.length + 1;
    }), "report should show " + fault).toBe(true);
  }
}

type Run = "before" | "replay" | "after";
type Phase = "unpressed" | "presses";
type Plan = Record<string, Target[]>;
const widths = [390, 1280];
const path = (run: Run, phase: Phase, part: string, width: number) =>
  join(dir, run, phase, part + "-" + width + ".json.gz");
const load = (run: Run, phase: Phase, part: string, width: number): States =>
  JSON.parse(gunzipSync(readFileSync(path(run, phase, part, width))).toString("utf8"));
const reason = (error: unknown) => String(error).split("\n").slice(0, 2).join(" ").slice(0, 350);

async function open(editor: Editor, part: string, width: number) {
  if (part !== "part-defaults") return editor.open(part, width);
  const { page, ids } = editor;
  await page.setViewportSize({ width, height: 1000 });
  await page.goto(`https://studio.test/admin/leadgen/quotes/${ids.quote}/edit?funnel=${ids.funnel}`);
  await page.locator('[data-insp-screen="part-defaults"]').first().evaluate((e: any) => e.click());
}

async function exercise(editor: Editor, part: string, width: number, targets: Target[], watcher: Watch,
    states: States, alias: (s: string) => string) {
  const panel = editor.page.locator(`[data-insp-entry="${part}"]:not([hidden])`).first();
  let reload = false, reopened = false;
  for (const p of targets) {
    const control = `${width} ${p.tab} role=${p.role || "-"} expanded ${p.kind} ${p.row} ${p.field}`;
    let state = control + " changed";
    try {
      // Discard a failed edit (including any late response) before the next control.
      if (reload) {
        await open(editor, part, width);
        reopened = true;
        reload = false;
      }
      await watcher.rest(panel);
      await choose(panel, p.role, watcher.rest);
      await tab(panel, p.tab, watcher.rest);
      await expand(panel, watcher.rest);
      for (const back of [false, true]) {
        state = control + (back ? " back" : " changed");
        states[state] = encode(await press(panel, p, back, watcher), alias);
      }
      await restore(panel);
    } catch (error) {
      if (states[state]) throw error; // a broken restore is a harness error
      states[state] = missed;
      const expected = state.endsWith(" back") ? p.from : p.to;
      log(`${missed} | ${part} | ${state} | expected ${JSON.stringify(expected)}, ${reason(error)}`);
      reload = true;
    }
  }
  return reload || reopened;
}

// Each pass starts from a fresh database. Finish writing and comparing all
// untouched panels before any edit. Replay and after use before's exact presses.
async function capture(run: Run, phase: Phase, parts: string[], plan: Plan, failures: string[]) {
  const { startEditor } = await import("./helpers/dyn-look-p05-editor");
  const { declareElements } = await import("../src/public/leadgen/look/roles");
  const { lookEntryOf } = await import("../src/public/leadgen/dynamic/r6-m02/looks");
  const { PART_ENTRIES } = await import("../src/public/leadgen/look/save");
  const editor = await startEditor();
  const fail = (detail: string) => {
    const message = `${run} ${phase} ${detail}`;
    failures.push(message);
    log("PANEL ERROR | " + message);
  };
  try {
    const { page } = editor, watcher = watch(page), alias = aliasIds(editor);
    page.on("dialog", d => d.accept().catch(() => {}));
    mkdirSync(join(dir, run, phase), { recursive: true });
    const diff = run === "before" ? null : comparison(`before / ${run} ${phase}`);
    for (const batch of batches(editor, parts)) {
      for (const width of widths) {
        let loaded = false;
        for (const part of batch) {
          const states: States = {}, id = part + " " + width;
          const targets = phase === "unpressed" && run === "before" ? new Map<Kind, Target>() : undefined;
          try {
            if (phase === "presses" && !plan[id]?.length) {
              writeFileSync(path(run, phase, part, width), gzipSync("{}"));
              continue;
            }
            if (!loaded) {
              await open(editor, part, width);
              loaded = part === batch[0];
            } else {
              const qid = editor.part(part).question_id;
              await page.locator(`[data-outline-qid="${qid}"] [data-outline-row]`).first().evaluate((e: any) => e.click());
            }
            if (phase === "unpressed") {
              // A secondary view (e.g. Answer toast) does not own the role picker.
              const roles = lookEntryOf(PART_ENTRIES, editor.part(part)) === part
                ? [...new Set(declareElements(part).map(e => e.role))].sort() : [];
              await sweep(page, part, width, watcher.rest, states, roles, targets, alias);
            } else if (await exercise(editor, part, width, plan[id]!, watcher, states, alias)) loaded = false;
          } catch (error) {
            fail(id + " " + reason(error));
            loaded = false;
          }
          if (targets) {
            plan[id] = [...targets.values()];
            for (const kind of ["choice", "number", "colour"] as const)
              if (!targets.has(kind)) log(`${id} no reversible ${kind} found`);
          }
          writeFileSync(path(run, phase, part, width), gzipSync(JSON.stringify(states), { level: 2 }));
          for (const [key, value] of Object.entries(states))
            if (value !== missed) log(`${run} ${part} ${key} ${hash(value.lines.join("\n"))}`);
          diff?.part(part, load("before", phase, part, width), states);
        }
      }
    }
    if (diff) {
      const result = diff.report();
      if (!result.total || result.same !== result.total) fail(`SAME ${result.same} of ${result.total}`);
    }
    if (run === "replay" && phase === "unpressed") {
      try { await plants(editor, watcher.rest); }
      catch (error) { fail("plants " + reason(error)); }
    }
    for (const error of editor.errors) fail(error);
  } finally { await editor.stop(); }
}

it.skipIf(set === undefined && !process.env.PANEL_RUN)("P05 settings panels settle to the same states", async () => {
  if (!set || !/^[0-3]$/.test(set) || (mode !== "before" && mode !== "after"))
    throw Error("Use PART_SET=0..3 and PANEL_RUN=before or after");
  // setup-dyn-lanes normally only enables dynamic widgets in dyn-*.test.ts.
  vi.stubGlobal("__LG_DYN_LANES_OFF__", false);
  const start = Date.now();
  try {
    const { fixture } = await import("./helpers/dyn-look-p05-editor");
    const all = fixture().screens.map(s => s.entry).filter(p => p.startsWith("part-"));
    expect(all.length).toBe(61);
    expect(new Set(all).size).toBe(61);
    const parts = all.filter((_, i) => i % 4 === Number(set));
    log(`PART_SET ${set} ${parts.join(" ")}\n${omissions}`);
    const marker = join(dir, "verified.json");
    const failures: string[] = [];
    const phases = ["unpressed", "presses"] as const;
    const manifest = () => phases.flatMap(phase => parts.flatMap(part => widths.map(width => {
      const file = path("before", phase, part, width);
      return [phase, part, width, createHash("sha256").update(readFileSync(file)).digest("hex")];
    })));
    if (mode === "before") {
      mkdirSync(dir, { recursive: true });
      writeFileSync(marker, "null");
      const plan: Plan = {};
      for (const phase of phases) {
        await capture("before", phase, parts, plan, failures);
        await capture("replay", phase, parts, plan, failures);
      }
      for (const width of widths) for (const kind of ["choice", "number", "colour"])
        if (!parts.some(p => plan[p + " " + width]?.some(t => t.kind === kind)))
          failures.push(`no ${kind} target at ${width}`);
      if (!failures.length) writeFileSync(marker, JSON.stringify({ files: manifest(), plan }));
    } else {
      const verified = JSON.parse(readFileSync(marker, "utf8"));
      expect(verified?.plan, "run before and replay first").toBeTruthy();
      expect(verified.files).toEqual(manifest());
      for (const phase of phases) await capture("after", phase, parts, verified.plan, failures);
    }
    log(`PART_SET ${set} ${mode} ${Math.round((Date.now() - start) / 1000)}s`);
    expect(failures).toEqual([]);
  } finally { vi.unstubAllGlobals(); }
}, 20 * 60_000);
