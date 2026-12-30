// From api/, on the same worker and with the same PANEL_DIR for both invocations:
// PART_SET=0 PANEL_RUN=before npx vitest run test/zz-panels-same.test.ts --maxWorkers=1
// Repeat with PANEL_RUN=after once the workflow has overlaid the inspector. Sets 0..3 are disjoint.
// "before" also runs an independent replay from a new database and checks three real DOM faults.
// Files are gzipped JSON, keyed by state, with one text line per drawn element in document order.
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { gunzipSync, gzipSync } from "node:zlib";
import type { Locator, Page, Request } from "playwright";
import { expect, it, vi } from "vitest";
import type { Editor } from "./helpers/dyn-look-p05-editor";
import { ready } from "./helpers/page-ready";

const set = process.env.PART_SET;
const mode = process.env.PANEL_RUN ?? "before";
const BUDGET = 20 * 60_000;
const dir = join(process.env.PANEL_DIR ?? join(tmpdir(), "panels-same"), "set-" + set);
const hash = (text: string) => createHash("sha256").update(text).digest("hex");
type States = Record<string, string[]>;
const omissions = "Omitted DOM id/for and ID references. Aliased generated quote, funnel, variant, theme, section, offer and page IDs by fixture name. No unstable rows ignored.";

function comparison(name: string) {
  let same = 0, total = 0;
  const examples: string[] = [], more: string[] = [];
  return {
    part(part: string, left: States, right: States) {
      for (const state of new Set([...Object.keys(left), ...Object.keys(right)])) {
        total++;
        const a = left[state] ?? [], b = right[state] ?? [];
        let different = false;
        for (let i = 0; i < Math.max(a.length, b.length); i++) {
          if (a[i] === b[i]) continue;
          const out = different ? more : examples;
          if (out.length < 40) out.push(`${part} ${state} element ${i + 1}\n- ${a[i] ?? "<absent>"}\n+ ${b[i] ?? "<absent>"}`);
          different = true;
          if (more.length === 40) break;
        }
        if (!different) same++;
      }
    },
    report() {
      // Show at least one line per changed state before spending the rest on shifted neighbours.
      const lines = examples.concat(more).slice(0, 40);
      console.log([`${name} SAME ${same} of ${total}`, ...lines].join("\n"));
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
    const lines: string[] = [];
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
      lines.push(JSON.stringify({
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
    return lines;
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
function watch(page: Page, deadline: number) {
  let changes = 0;
  const pending = new Set<Request>();
  page.on("request", r => {
    if (["fetch", "xhr", "script", "image"].includes(r.resourceType())) { pending.add(r); changes++; }
  });
  function done(r: Request) { if (pending.delete(r)) changes++; }
  page.on("requestfailed", done);
  page.on("requestfinished", done);
  return async (panel: Locator) => {
    if (Date.now() >= deadline) throw Error("PART_SET " + set + " exhausted its 20 minute budget");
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
}
type Rest = ReturnType<typeof watch>;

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
type Press = { kind: Kind; row: string; field: string; from: string; to: string };
type Target = Press & { tab: string; role: string };
// Find reversible controls on the *drawn* panel. Prefer the role's look rows.
// Remember the owner rather than a node handle: a plan reply replaces the controls.
function candidates(panel: any) {
  const found: Press[] = [];
  const shown = (e: any) => !e.matches(":disabled") && e.checkVisibility() && !e.readOnly;
  const rows = [...panel.querySelectorAll("[data-look-key]"), ...panel.querySelectorAll("[data-insp-control]")];
  for (const el of rows) {
    // Part defaults can repeat the same key across dozens of theme elements.
    // Use its own single-valued settings for presses, not those nested editors.
    if (el.closest("[data-look-kind],[data-insp-several],[data-studio-switches]")) continue;
    if (!el.checkVisibility() && !el.querySelector("input,button,select")?.checkVisibility()) continue;
    const key = el.hasAttribute("data-look-key") ? "data-look-key" : "data-insp-control";
    const row = `[${key}="${el.getAttribute(key)}"]`;
    if (panel.querySelectorAll(row).length !== 1) continue;
    const add = (kind: Kind, field: string, from: string, to: string) => {
      if (!found.some(p => p.kind === kind) && from !== to) found.push({ kind, row, field, from, to });
    };
    const chips = [...el.querySelectorAll("button:is([data-look-chip],[data-insp-option]):not([data-insp-action])")].filter(shown);
    const picked = chips.find(b => b.ariaPressed === "true");
    const other = chips.find(b => b.parentElement === picked?.parentElement && b.ariaPressed === "false" && !/^(Theme|None|Auto)$/i.test(b.innerText));
    if (picked && other) {
      const attr = picked.hasAttribute("data-look-chip") ? "data-look-chip" : "data-insp-option";
      if (other.hasAttribute(attr)) add("choice", attr, picked.getAttribute(attr), other.getAttribute(attr));
    }
    for (const field of ["[data-look-input] input[type=number]", "input[type=number][data-insp-input]"]) {
      const els = el.querySelectorAll(field), n = els[0];
      if (els.length !== 1 || !shown(n)) continue;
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
      if (els.length !== 1 || list.disabled || list.multiple || list.selectedIndex < 0 || list.selectedOptions[0].disabled) continue;
      const bar = list.nextElementSibling;
      if (!shown(list) && !(bar?.matches("[data-choice-bar]") && shown(bar))) continue;
      const colour = list.closest("[data-look-control=colour],[data-studio-colour],[data-insp-type=color]");
      const to = [...list.options].find(o => !o.selected && !o.disabled && !o.hidden && o.value &&
        (colour ? /^(accent|brand_primary|brand_secondary)$/.test(o.value) : !/^(Theme|None|Auto)$/.test(o.label)));
      if (to && (colour || key === "data-look-key" || el.matches('[data-insp-type="enum"],[data-insp-type="chips"]')))
        add(colour ? "colour" : "choice", field, list.value, to.value);
    }
    if (found.length === 3) break;
  }
  return found;
}

async function press(panel: Locator, p: Press, back: boolean) {
  const row = panel.locator(p.row);
  const value = back ? p.from : p.to;
  if (p.field.startsWith("data-")) {
    const target = row.locator(`[${p.field}=${JSON.stringify(value)}]:visible`).first();
    await target.evaluate((el: any) => el.click());
  } else {
    await row.locator(p.field).evaluate((el: any, value) => {
      const bar = el.nextElementSibling;
      if (el.matches("select") && bar?.matches("[data-choice-bar]") && bar.checkVisibility()) {
        const i = [...el.options].findIndex(o => o.value === value);
        bar.children[i].click();
        return;
      }
      if (!el.checkVisibility() || el.disabled) throw Error("field disappeared");
      el.value = value;
      for (const name of ["input", "change"]) el.dispatchEvent(new (globalThis as any).Event(name, { bubbles: true }));
    }, value);
  }
}

async function sweep(page: Page, part: string, width: number, rest: Rest, states: States, expectedRoles: string[]) {
  const panel = page.locator(`[data-insp-entry="${part}"]:not([hidden])`).first();
  await panel.waitFor({ state: "visible" });
  await rest(panel);
  const roles: string[] = await panel.evaluate((el: any) => {
    const picker = el.querySelector("select[data-here-role]");
    if (!picker || picker.closest("label[hidden],[data-studio-module][hidden]")) return [];
    return [picker.value, ...[...picker.options].filter(o => !o.selected && !o.disabled && !o.hidden).map(o => o.value)];
  });
  expect([...roles].sort(), part + " Different here").toEqual(expectedRoles);
  const targets = new Map<Kind, Target>();
  const save = async (role: string, tab: string, step: string) => {
    const key = `${width} ${tab} role=${role || "-"} ${step}`;
    if (states[key]) throw Error("duplicate state " + key);
    states[key] = await panel.evaluate(readPanel, null);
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
      if (targets.size < 3 || name === "Style") {
        for (const p of await panel.evaluate(candidates)) {
          const prev = targets.get(p.kind);
          if (!prev || name === "Style" && prev.tab !== "Style")
            targets.set(p.kind, { ...p, role, tab: name });
        }
      }
      await restore(panel);
    }
  }
  for (const kind of ["choice", "number", "colour"] as const) {
    const p = targets.get(kind);
    if (!p) {
      console.log(`${part} ${width} no reversible ${kind} found`);
      continue;
    }
    await choose(panel, p.role, rest);
    await tab(panel, p.tab, rest);
    await expand(panel, rest);
    const description = `${kind} ${p.row}`;
    for (const back of [false, true]) {
      await press(panel, p, back);
      // The editor debounces canvas rendering for 300ms. A later frame load
      // runs tidy again. Wait for outstanding timers as well as panel paints.
      expect(await ready(page, { most: 30_000 }), description + " did not settle").toBe(true);
      await rest(panel);
      const expected = back ? p.from : p.to;
      const row = panel.locator(p.row);
      if (p.field.startsWith("data-"))
        expect(await row.locator(`[${p.field}=${JSON.stringify(expected)}]`).first().getAttribute("aria-pressed"), description).toBe("true");
      else expect(await row.locator(p.field).inputValue(), description).toBe(expected);
      await save(p.role, p.tab, description + (back ? " back" : " changed"));
    }
    await restore(panel);
  }
  return [...targets.keys()];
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
    const id = editor.ids.sections[first]!;
    const stored = editor.db.prepare("SELECT content_json FROM leadgen_sections WHERE public_id=?").get(id) as { content_json: string };
    const content = JSON.parse(stored.content_json);
    content.components.splice(2, 0, ...batch.slice(1).map(p => editor.part(p)));
    editor.db.prepare("UPDATE leadgen_sections SET content_json=? WHERE public_id=?").run(JSON.stringify(content), id);
    groups.push(batch);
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
    const clean = await panel.evaluate(readPanel, null);
    const broken = await panel.evaluate(readPanel, fault);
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
const path = (run: Run, part: string) => join(dir, run, part + ".json.gz");
const load = (run: Run, part: string): States => JSON.parse(gunzipSync(readFileSync(path(run, part))).toString("utf8"));

async function capture(run: Run, parts: string[], deadline: number) {
  const { startEditor } = await import("./helpers/dyn-look-p05-editor");
  const { declareElements } = await import("../src/public/leadgen/look/roles");
  const { lookEntryOf } = await import("../src/public/leadgen/dynamic/r6-m02/looks");
  const { PART_ENTRIES } = await import("../src/public/leadgen/look/save");
  const editor = await startEditor();
  try {
    const { page, ids } = editor, rest = watch(page, deadline), alias = aliasIds(editor);
    page.on("dialog", d => d.accept().catch(() => {}));
    mkdirSync(join(dir, run), { recursive: true });
    const coverage = new Set<string>();
    for (const batch of batches(editor, parts)) {
      const states = new Map(batch.map(p => [p, {} as States]));
      const first = batch[0]!;
      for (const width of [390, 1280]) {
        if (first === "part-defaults") {
          await page.setViewportSize({ width, height: 1000 });
          await page.goto(`https://studio.test/admin/leadgen/quotes/${ids.quote}/edit?funnel=${ids.funnel}`);
          await page.locator('[data-insp-screen="part-defaults"]').first().evaluate((e: any) => e.click());
        } else await editor.open(first, width);
        for (const part of batch) {
          try {
            if (part !== first) {
              const qid = editor.part(part).question_id;
              await page.locator(`[data-outline-qid="${qid}"] [data-outline-row]`).first().evaluate((e: any) => e.click());
            }
            // A secondary view (e.g. Answer toast) does not own the selected
            // question's role picker. Demand every declared role on its owner.
            const roles = lookEntryOf(PART_ENTRIES, editor.part(part)) === part
              ? [...new Set(declareElements(part).map(e => e.role))].sort() : [];
            for (const kind of await sweep(page, part, width, rest, states.get(part)!, roles)) coverage.add(width + kind);
          } catch (error) { throw Error(`${run} ${part} ${width}: ${error}`, { cause: error }); }
        }
      }
      for (const [part, record] of states) {
        const hashes: string[] = [];
        for (const [state, lines] of Object.entries(record)) {
          record[state] = lines.map(alias);
          hashes.push(`${run} ${part} ${state} ${hash(record[state]!.join("\n"))}`);
        }
        writeFileSync(path(run, part), gzipSync(JSON.stringify(record), { level: 2 }));
        console.log(hashes.join("\n"));
      }
    }
    expect(coverage.size, "choice, number and colour at both widths").toBe(6);
    if (run !== "before") {
      const diff = comparison("before / " + run);
      for (const part of parts) diff.part(part, load("before", part), load(run, part));
      const result = diff.report();
      expect(result.total).toBeGreaterThan(0);
      expect(result.same).toBe(result.total);
    }
    if (run === "replay") await plants(editor, rest);
    expect(editor.errors).toEqual([]);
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
    console.log(`PART_SET ${set} ${parts.join(" ")}\n${omissions}`);
    const marker = join(dir, "verified.json");
    const manifest = () => parts.map(p => [p, hash(JSON.stringify(load("before", p)))]);
    // Share the time budget across invocations, excluding the workflow's
    // overlay step. GitHub normally triples Vitest's per-test timeout.
    if (mode === "before") {
      mkdirSync(dir, { recursive: true });
      writeFileSync(marker, "null");
      await capture("before", parts, start + BUDGET);
      await capture("replay", parts, start + BUDGET);
      writeFileSync(marker, JSON.stringify({ files: manifest(), elapsed: Date.now() - start }));
    } else {
      const verified = JSON.parse(readFileSync(marker, "utf8"));
      expect(verified?.files, "run before and replay first").toEqual(manifest());
      await capture("after", parts, start + BUDGET - verified.elapsed);
    }
    console.log(`PART_SET ${set} ${mode} ${Math.round((Date.now() - start) / 1000)}s`);
  } finally { vi.unstubAllGlobals(); }
}, BUDGET);
