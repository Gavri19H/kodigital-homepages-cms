// Run from api/. PANEL_RUN=check verifies the inventory and partition without starting Chromium.
// Independent width workers share a machine. Only BEFORE writes the replay plan.
import { list, parse } from "postcss";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { clearTimeout, setTimeout } from "node:timers";
import { gunzipSync, gzipSync } from "node:zlib";
import type { Locator, Page, Request, Response } from "playwright";
import { expect, it, vi } from "vitest";
import type { Editor } from "./helpers/dyn-look-p05-editor";

const set = process.env.PART_SET;
const mode = process.env.PANEL_RUN;
const PRESS_MS = 20_000;
const base = process.env.PANEL_DIR ?? join(tmpdir(), "panels-same");
const size = Number(process.env.PANEL_WIDTH);
const dir = join(base, "set-" + set, String(size));
const fixed = Date.UTC(2026, 11, 15, 12);
const hash = (text: string) => createHash("sha256").update(text).digest("hex");
const missed = "PRESS NOT TAKEN";
type State = { lines: string[]; looks: Record<string, string> };
type States = Record<string, State | typeof missed>;
const log = (line: string) => process.stdout.write(line + "\n");
const omissions = "Omitted DOM id/for and ID references. Generated record IDs use stable fixture names.";

// Store each distinct computed style once. Lines and their state hashes only
// carry its digest. Resolve the two dictionaries just for a differing pair.
function encode(read: Awaited<ReturnType<typeof readPanel>>, alias = (s: string) => s): State {
  const looks: Record<string, string> = {};
  const ids = read.styles.map(raw => {
    const pairs: [number, string][] = JSON.parse(raw);
    const style = alias(JSON.stringify(Object.fromEntries(pairs.map(([i, v]) => [read.names[i]!, v]))));
    const id = hash(style);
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
        if (before === missed && after === missed) {
          log(`${missed} IN BOTH | ${part} ${state}`);
          same++;
          continue;
        }
        const l = before === missed ? undefined : before, r = after === missed ? undefined : after;
        const a = l?.lines ?? (before === missed ? [missed] : []);
        const b = r?.lines ?? (after === missed ? [missed] : []);
        let different = false;
        if (before === undefined || after === undefined) {
          log(`${part} ${state} missing in ${before === undefined ? "BEFORE" : "AFTER"}`);
          continue;
        }
        if (before === missed || after === missed)
          log(`${missed} ONLY IN ${before === missed ? "BEFORE" : "AFTER"} | ${part} ${state}`);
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

// Source coordinates from T456 zz-has-abc.md, in emission order. The digest below
// binds these to the exact arms of zz-has-back.md (including duplicate copies).
const sources = `ui-section-studio.ts 4493
dynamic/l6/inspector.ts 59
inspector/layout.ts 158,159,160,161,161,162,163,166,167,169,170,172,172,173,174
look-panel/style.ts 10,18,19,21,22,35,36
studio/messages.ts 102
studio/outline.ts 121,131,142,144,144,146
studio/add-part.ts 376
studio/preview.ts 105,106,107
studio/play.ts 545,546
looks-copy/studio.ts 978
builder-design.ts 47,47,47,55,56,57,59,60,61,62,63,63,64,65,66,67,68,69,70,71,73,75,76,77,78,79,80,81,82,83,84,85,86,87,88,89,90,91,92,93,95,96,97,98,99,100,103,110,119,120,121,156,215,221,223,229,271,285,286,308,318,319,324,328,330,336,371,372,384,385,386,403,444,447,535,539,547,551,552,555,563,565,567,585,634,643,648,649,653,690,691,700,701,705,706,740,768,769,842,843,858,870,885,886,887,896,949,955,957,958,959,960,961,962,979,982,987,992,1007,1038,1041,1042,1043,1044,1045,1046,1047,1048,1098,1106,1124,1125,1128,1130,1132,1155,1165,1167,1168,1169,1171,1173,1196,1208,1215,1230,1242,1323,1327,1338,1348,1350,1353,1354,1356,1454,1455,1487,1488,1617,1625,1673,1674,1679,1680,1715,1721,1728,1738,1745,1788,1789,1794,1797,1801,1803,1805,1806,1807,1808,1809,1850,1852,1895,1918,1926,1935,1940,1941,1962,1984,1985,2005,2023,2027,2035,2060,2061,2074,2075,2095,2115,2138,2139,2140,2184,2193,2219,2221,2240,2246,2248,2249,2254,2273,2278,2279,2293,2297,2316,2322,2327,2328,2351,2377,2378,2379,2380,2381,2382,2387,2388,2389,2393,2419,2419,2452,2453,2454,2462,2464,2464
studio/section-view.ts 74,89,91,96,99,105,138,139,155,156,157,157,166,175,176,177,183,185,185,201,202,204,205,205,211,212,218,226,233,239,243,245,246,251,254,259,268,269,271,283,284,285,286,287,290,291,297,309,319,321,321,322,323,324,325,326,335,337,338,339,340,343,344,354,355,356,357,358,370,372,376,377,378,379,381,391,394,395,396,398,398,399,406,407,410,415,417,418,419,420,426,429,430,437,438,443,448,452,464,466,467,470,471,472,473,498,499,501,502,503,504,505,505,506,507,508,509,514,520,521,525,526,527,528,532,534,538,551,553,554,559,561,563,570,574,575,577,581,583,594,596,600,603,604,605,609,621,622,622,623,625,630,632
studio/frame-element.ts 22
sections-list-shared.ts 36
dynamic/l1/studio-vars.ts 532,533,532,533,1319`.split("\n").flatMap(row => {
  const [file, numbers] = row.split(" ");
  return numbers!.split(",").map(line => file + ":" + line);
});

type Rule = { id: number; selector: string; media: string[]; container?: number; exclude?: string };
const rules: Rule[] = [];
const coverage = sources.map(source => ({ source, yes: "", no: "" }));

function inventory(html: string) {
  const raw: string[] = [];
  function add(selector: string, parents: string[], media: string[], container?: number, exclude?: string) {
    raw.push(selector.replace(/\s+/g, " "));
    for (const parent of parents) {
      if (!selector.includes("&")) selector = "& " + selector;
      selector = selector.replaceAll("&", ":is(" + parent + ")");
    }
    selector = selector.replace(":scope#lg-quote-editor", "#lg-quote-editor")
      .replace(/::backdrop$/, ":modal").replace(/::(after|details-content)$/, "");
    rules.push({ id: raw.length, selector, media, container, exclude });
  }
  for (const block of html.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, "").matchAll(/<style\b[^>]*>([\s\S]*?)<\/style>/gi)) {
    parse(block[1]!).walkRules(rule => {
      for (const arm of list.comma(rule.selector)) {
        if (!arm.includes(":has(")) continue;
        const parents: string[] = [], media: string[] = [];
        let container, exclude;
        for (let p = rule.parent; p && p.type !== "root"; p = p.parent) {
          if (p.type === "rule") parents.push(p.selector);
          if (p.type === "atrule") {
            if (p.name === "media") media.push(p.params);
            else if (p.name === "container") container = Number(/^\(width < (\d+)px\)$/.exec(p.params)![1]);
            else if (p.name === "scope") exclude = p.params.split(" to (")[1]!.slice(0, -1);
            else throw Error("unknown guard " + p.name);
          }
        }
        add(arm, parents, media, container, exclude);
      }
    });
  }
  const preview = new Set<string>();
  for (const m of html.matchAll(/(?:style\.textContent\s*=|\+)\s*'([^'\n]*:has\([^'\n]*\{[^'\n]*\})'/g)) {
    const arm = m[1]!.split("{")[0]!;
    if (arm.startsWith(".lg-choice-cell:has(")) add(arm, [], []);
    if (arm.includes(":has(~ [data-l1-preview-for])")) preview.add(arm);
  }
  for (const arm of preview) add(arm, [], []);
  expect(sources).toHaveLength(440);
  expect(rules).toHaveLength(440);
  expect(hash(raw.join("\n")), "BEFORE must emit the audited selectors in order")
    .toBe("e86da58be4ae484c763f3b08cff9402c1101acd6b9d8346a3b1929b340c4f1de");
}

// Probe whole selectors in the BEFORE document, even for rules that hide
// their target. A witness is one actual state, never a synthetic DOM clone.
function matches(root: any, pending: Rule[]) {
  const doc = root.ownerDocument, w = doc.defaultView;
  const hosts = new Map<string, boolean>();
  return pending.map(({ selector, media, container, exclude }) => {
    // Only mandatory leading ancestors, never an alternative inside :is().
    const host = /^(?:\[data-builder\] )?(#lg-[\w-]+|\[data-builder-studio\]|\[data-builder\])/.exec(selector)?.[1];
    if (host) {
      if (!hosts.has(host)) hosts.set(host, !!doc.querySelector(host));
      if (!hosts.get(host)) return false;
    }
    if (!media.every(query => w.matchMedia(query).matches)) return false;
    if (!exclude && !container) return !!doc.querySelector(selector);
    return [...doc.querySelectorAll(selector)].some(el => {
      if (exclude && el.closest(exclude)) return false;
      if (!container) return true;
      for (let box = el.parentElement; box; box = box.parentElement) {
        const style = w.getComputedStyle(box);
        if (/^(inline-)?size/.test(style.containerType))
          return box.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight) < container;
      }
      return false;
    });
  });
}

async function witness(root: Locator, label: string) {
  if (mode !== "before") return;
  const pending = rules.filter(({ id }) => !coverage[id - 1]!.yes || !coverage[id - 1]!.no);
  if (!pending.length) return;
  const truth = await root.evaluate(matches, pending);
  pending.forEach(({ id }, i) => { coverage[id - 1]![truth[i] ? "yes" : "no"] ||= label; });
}

// Runs in Chromium. Include off-screen settings reachable by scrolling. Text belongs to
// its immediate element, so one word change doesn't swamp the report with ancestors.
type Fault = "never" | "always" | "late";
async function readPanel(root: any, request: { fault?: Fault; closeKind?: boolean } | null) {
  const fault = request?.fault;
  const doc = root.ownerDocument, w = doc.defaultView;
  const visible = (e: any) => e.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true });
  const words = (s: string) => s.replace(/\s+/g, " ").trim();
  const attr = (e: any, key: string) => e.getAttribute(key);
  function read() {
    const lines: string[] = [], styles = new Map<string, number>();
    // Keep repeated property names out of the browser protocol.
    const names = new Map<string, number>();
    // Unequal sides can serialize as an empty shorthand (especially border).
    // Longhands of the audited declarations, including the components of
    // shorthands that CSSOM cannot serialize after a partial override.
    const properties = [
      ..."--a-bg --a-faint --a-font --a-ink --a-line --a-muted --a-navy --a-tint --arrow-height --c-border --c-muted --c-primary --c-surface --c-text".split(" "),
      ..."align-items appearance box-shadow box-sizing clip-path color-scheme container-type content content-visibility cursor".split(" "),
      ..."flex-grow flex-shrink flex-basis flex-direction flex-wrap font-family font-style font-stretch font-variant line-height".split(" "),
      ..."grid-column-start grid-column-end grid-row-start grid-row-end grid-template-columns grid-template-rows row-gap column-gap justify-content".split(" "),
      ..."height width max-height max-width min-height min-width order outline-color outline-style outline-width outline-offset overflow-wrap overflow-x overflow-y".split(" "),
      ..."pointer-events table-layout text-align text-overflow vertical-align visibility white-space z-index transform".split(" "),
      ...["top-left", "top-right", "bottom-left", "bottom-right"].map(c => "border-" + c + "-radius"),
      "color", "background-color", "background-image", "background-position",
      "background-size", "background-repeat", "background-origin", "background-clip", "background-attachment",
      "border-radius", "border-image", "font-size", "font-weight", "text-transform", "letter-spacing",
      "opacity", "display", "position", ...["top", "right", "bottom", "left"].flatMap(side =>
        [`scroll-padding-${side}`, `border-${side}-width`, `border-${side}-style`, `border-${side}-color`, `padding-${side}`, `margin-${side}`])];
    const scope = root.closest(".studio-cell-inspector") ?? root;
    // Prune display:none subtrees (including every inactive inspector entry).
    // A visibility:hidden ancestor can still have visible children.
    const tree = doc.createTreeWalker(scope, w.NodeFilter.SHOW_ELEMENT, {
      acceptNode: (el: any) => el.hasAttribute("hidden") && w.getComputedStyle(el).display === "none"
        ? w.NodeFilter.FILTER_REJECT : w.NodeFilter.FILTER_ACCEPT,
    });
    for (let e = scope; e; e = tree.nextNode()) {
      if (e.matches("option,optgroup,script,style,template")) continue;
      const drawn = visible(e);
      if (!drawn && (![...e.childNodes].some(n => n.nodeType === 3 && n.data.trim()) || w.getComputedStyle(e).display !== "contents")) continue;
      const rect = e.getBoundingClientRect();
      const texts: string[] = [];
      for (const node of e.childNodes) {
        if (node.nodeType !== 3 || !node.data.trim() || e.matches("textarea,select")) continue;
        const range = doc.createRange();
        range.selectNodeContents(node);
        if ([...range.getClientRects()].some(r => r.width && r.height)) texts.push(node.data);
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
      for (const pseudo of ["::before", "::after", ...(e.matches("dialog:modal") ? ["::backdrop"] : []),
          ...(e.matches("details") ? ["::details-content"] : [])]) {
        const extra = w.getComputedStyle(e, pseudo);
        if (pseudo !== "::before" && pseudo !== "::after" || !["none", "normal"].includes(extra.content))
          for (const property of properties) style[pseudo + property] = extra.getPropertyValue(property);
      }
      const signature = JSON.stringify(Object.entries(style).map(([name, value]) => {
        if (!names.has(name)) names.set(name, names.size);
        return [names.get(name), value];
      }));
      if (!styles.has(signature)) styles.set(signature, styles.size);
      lines.push(JSON.stringify({
        look: styles.get(signature),
        at: owner?.dataset.lookKey ?? owner?.dataset.inspControl ?? owner?.dataset.partFold,
        tag: e.localName, classes: [...e.classList], role: attr(e, "role"), "aria-pressed": attr(e, "aria-pressed"),
        selected: attr(e, "aria-selected"), expanded: attr(e, "aria-expanded"), checked: e.checked ?? attr(e, "aria-checked"),
        hidden: e.hasAttribute("hidden"), disabled: e.matches(":disabled"), open: e.hasAttribute("open"),
        title: attr(e, "title"), label: attr(e, "aria-label"), text: texts, value: typeof e.value === "string" ? e.value : undefined,
        options: e.matches("select") ? [...e.options].map(o => [o.label, o.value, o.disabled, o.hidden]) : undefined,
        placeholder: attr(e, "placeholder"), type: attr(e, "type"), bar, list,
        box: [rect.x, rect.y, rect.width, rect.height],
      }));
    }
    if (!lines.length && !fault) throw Error("empty panel");
    return { lines, styles: [...styles.keys()], names: [...names.keys()] };
  }
  if (request?.closeKind) {
    root.proofPrevious = [...root.querySelectorAll('[data-look-kind]:has(> [aria-expanded=true])')];
    root.querySelector('[data-look-kind-toggle][aria-expanded=true]').click();
    await new Promise(w.requestAnimationFrame.bind(w));
  }
  if (!fault) return read();

  // Distort a single CSS arm, in place, at its original cascade position.
  // Restore before the next layout observer or input. Late uses the matches
  // saved before the fold changed and lasts for the first draw only.
  const needle = fault === "never" ? /select:has\(\+\s*\[data-choice-bar\]\)/
    : fault === "always" ? /:has\(\[data-frame-panel\]:not\(\[hidden\]\)\)/
    : /:has\(>\s*\[aria-expanded="true"\]\)/;
  function find(owner: any): any {
    for (const rule of owner.cssRules) {
      const s = rule.selectorText;
      if (s && needle.test(s) && s.includes(fault === "late" ? "[data-look-kind]" : "[data-builder-studio]")) return rule;
      const nested = rule.cssRules && find(rule);
      if (nested) return nested;
    }
  }
  const rule = [...doc.styleSheets].filter(sheet => !sheet.href || new w.URL(sheet.href).origin === w.location.origin)
    .map(find).find(Boolean);
  if (!rule) throw Error("plant target absent " + fault);
  const original = rule.selectorText;
  try {
    if (fault === "late") {
      for (const kind of root.proofPrevious) kind.setAttribute("data-proof-open", "");
    }
    rule.selectorText = original.replace(needle, fault === "never" ? "select:not(*)"
      : fault === "always" ? "" : "[data-proof-open]");
    if (rule.selectorText === original) throw Error("plant rejected " + fault);
    return read();
  } finally {
    rule.selectorText = original;
    if (fault === "late") for (const kind of root.proofPrevious) kind.removeAttribute("data-proof-open");
  }
}

// No network-idle sleep on every tab. Wait out actual requests (including lazy
// widgets and plan replies), fonts, finite transitions and three quiet paints.
// A request crossing the sample invalidates it, even if already completed.
function watch(page: Page) {
  let changes = 0, lastChange = 0;
  const pending = new Set<Request>();
  page.on("request", r => {
    if (["document", "fetch", "xhr", "script", "image", "font"].includes(r.resourceType())) { pending.add(r); changes++; lastChange = performance.now(); }
  });
  function done(r: Request) { if (pending.delete(r)) { changes++; lastChange = performance.now(); } }
  page.on("requestfailed", done);
  page.on("requestfinished", done);
  const rest = async (panel: Locator) => {
    const end = performance.now() + 30_000;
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
        const end = w.performance.now() + 25_000;
        try {
          while (quiet < 3) {
            await new Promise(w.requestAnimationFrame.bind(w));
            if (w.performance.now() > end || !root.isConnected) throw Error("panel did not settle: " + root.dataset.inspEntry);
            const animations = root.getAnimations({ subtree: true });
            for (const a of animations) if (a.playState === "running" && a.effect?.getComputedTiming().endTime === Infinity) {
              a.pause();
              a.currentTime = 0;
            }
            const moving = animations.some((a: any) =>
              (a.pending || a.playState === "running") && Number.isFinite(a.effect?.getComputedTiming().endTime));
            if (moving || doc.fonts.status !== "loaded" || root.querySelector("select[data-here-role]:disabled") && root.matches("[data-insp-entry]") ||
                [...root.querySelectorAll("[data-look-status]")].some(e => /^Loading/.test(e.textContent))) quiet = 0;
            else quiet++;
          }
        } finally { observer.disconnect(); }
      });
      if (!pending.size && since === changes) return;
    } while (performance.now() < end);
    throw Error("requests did not settle: " + [...pending].map(r => new URL(r.url()).pathname).join(", "));
  };
  return { rest, network: () => pending.size || performance.now() - lastChange < 1000 ? -1 : changes };
}
type Watch = ReturnType<typeof watch>;
type Rest = Watch["rest"];

async function expand(panel: Locator, rest: Rest, level?: (i: number) => Promise<void>) {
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
    if (level) await level(i);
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
    if (why) return "before press: " + why;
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
        (root.querySelector("select[data-here-role]:disabled") && root.matches("[data-insp-entry]") ||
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
class PressMiss extends Error {}
async function press(panel: Locator, p: Target, back: boolean, watcher: Watch) {
  const end = performance.now() + PRESS_MS, page = panel.page();
  let why = "panel did not respond", alarm: NodeJS.Timeout;
  const timeout = new Promise<never>((_, reject) => {
    alarm = setTimeout(() => reject(new PressMiss(why + " after 20s")), PRESS_MS);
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
    for (let fire = true; performance.now() < end; fire = false) {
      const ms = Math.min(2500, end - performance.now());
      const reason = await Promise.race([timeout, panel.evaluate(checkPress, { p, back, fire, ms }, { timeout: Math.max(1, end - performance.now()) })]);
      if (reason.startsWith("before press:")) throw new PressMiss(reason);
      if (reason) { why = reason; continue; }
      if (!answered) { why = "no completed plan for " + key; continue; }
      const since = watcher.network();
      if (since < 0) { why = "waiting for reply"; continue; }
      const read = await Promise.race([timeout, panel.evaluate(readPanel, null)]);
      if (watcher.network() === since) return read;
      why = "request crossed snapshot";
    }
    throw new PressMiss(why + " after 20s");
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
    await witness(panel, part + " " + key);
    const fault = mode === "after" && width === 1280 && part === "part-email" && tab === "Style" &&
      role === "input" && step === "expanded" ? plant("never") : undefined;
    states[key] = encode(await panel.evaluate(readPanel, { fault }), alias);
  };
  const lists = new Set<string>();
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
      await panel.evaluate((el: any) => {
        el.proofInitiallyOpen = [...el.querySelectorAll('details[open] > summary,button[aria-expanded=true]:is([data-look-kind-toggle],[data-insp-fold],[data-fold],[data-design=fold])')];
      });
      await expand(panel, rest, async i => {
        if (await panel.locator("details:not([open]) > summary:visible").count())
          await save(role, name, "fold depth " + (i + 1));
      });
      await save(role, name, "expanded");
      // Probe the same expanded group that a fresh visit will open.
      if (targets && (targets.size < 3 || name === "Style")) {
        for (const p of await panel.evaluate(candidates)) {
          const prev = targets.get(p.kind);
          if (!prev || p.key && !prev.key || name === "Style" && prev.tab !== "Style" && !!p.key === !!prev.key)
            targets.set(p.kind, { ...p, role, tab: name });
        }
      }
      const switches = async (group: number) => {
        const count = await panel.evaluate((el: any) => {
          const buttons = [...el.querySelectorAll('button:is([data-look-desktop],[data-timing-desktop]):enabled')]
            .filter(b => b.checkVisibility());
          el.proofDesktop = buttons.map(b => [b, b.ariaPressed]);
          for (const [b, original] of el.proofDesktop) if (b.isConnected && b.ariaPressed === original) b.click();
          return buttons.length;
        });
        if (!count) return;
        await rest(panel);
        await save(role, name, "computer " + group + " (" + count + ")");
        await panel.evaluate((el: any) => {
          for (const [b, original] of el.proofDesktop) if (b.isConnected && b.ariaPressed !== original) b.click();
          el.proofDesktop = [];
        });
        await rest(panel);
        await save(role, name, "computer back " + group);
      };
      await switches(0);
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
        await switches(i);
      }
      if (!lists.has("radio")) {
        const radio = panel.locator("input[type=radio]:visible:enabled").first();
        if (await radio.count()) {
          await page.keyboard.press("Tab");
          await radio.focus();
          await rest(panel);
          await save(role, name, "radio keyboard focus");
          await radio.evaluate((el: any) => el.blur());
          lists.add("radio");
        }
      }
      // A native popup has no DOM subtree. Read the control while the picker
      // is up, including its ordered options. Also exercise the custom lists.
      if (!lists.has(name)) {
        const list = panel.locator("select:visible:enabled:not([multiple]):not([size])").first();
        if (await list.count()) {
          const open = await list.evaluate((el: any) => {
            el.focus({ preventScroll: true });
            el.showPicker();
            return el.matches(":open");
          });
          try { await save(role, name, open ? "picker open" : "picker requested"); }
          finally {
            if (open) await page.keyboard.press("Escape");
            await list.evaluate((el: any) => el.blur());
          }
          lists.add(name);
        }
      }
      for (const selector of ["[data-insp-own] > button[aria-expanded=false]", "[data-choice-style-toggle]", "[data-m01-apply]"]) {
        const opener = panel.locator(selector + ":enabled:visible").first();
        if (lists.has(selector) || !(await opener.count())) continue;
        lists.add(selector);
        const button = await opener.elementHandle();
        await button!.evaluate((el: any) => el.click());
        await rest(panel);
        await save(role, name, "menu open " + selector);
        await button!.evaluate((el: any) => el.click());
        await rest(panel);
        await save(role, name, "menu closed " + selector);
      }
      if (part === "part-defaults" && await panel.locator('[data-look-kind-toggle][aria-expanded=true]:visible').count()) {
        const key = width + " " + name + " fold closed first draw";
        const fault = mode === "after" && width === 1280 ? plant("late") : undefined;
        states[key] = encode(await panel.evaluate(readPanel, { closeKind: true, fault }), alias);
      }
      // Close inside-out so even initially open folds and nested summaries
      // are seen closed while their parent remains visible.
      for (let depth = 0; depth < 12; depth++) {
        const n = await panel.evaluate((el: any) => {
          const all = [...el.querySelectorAll('details[open] > summary,button[aria-expanded=true]:is([data-look-kind-toggle],[data-insp-fold],[data-fold],[data-design=fold])')].filter(b => b.checkVisibility());
          const leaves = all.filter(b => !all.some(child => child !== b && b.parentElement.contains(child) && child.parentElement !== b.parentElement));
          for (const b of leaves) b.click();
          return leaves.length;
        });
        if (!n) break;
        await rest(panel);
        await save(role, name, "folds closed " + depth);
        if (depth === 11) throw Error("folds still closing");
      }
      await restore(panel);
      await panel.evaluate((el: any) => {
        for (const b of el.proofInitiallyOpen) {
          if (!b.isConnected) continue;
          if (b.matches("summary")) b.parentElement.open = true;
          else if (b.ariaExpanded === "false") b.click();
        }
      });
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

type Run = "before" | "after";
type Phase = "unpressed" | "presses" | "pages";
type Plan = Record<string, Target[]>;
const allWidths = [390, 1280];
const widths = [size];
const path = (run: Run, phase: Phase, part: string, width: number) =>
  join(dir, run, phase, part + "-" + width + ".json.gz");
const load = (run: Run, phase: Phase, part: string, width: number): States =>
  JSON.parse(gunzipSync(readFileSync(path(run, phase, part, width))).toString("utf8"));
const reason = (error: unknown) => String(error).split("\n").slice(0, 5).join(" ").slice(0, 650);

async function navigate(page: Page, url: string) {
  await page.goto("about:blank");
  const response = await page.goto(url);
  if (!response) throw Error(url + " returned no document response");
  if (!response.ok()) throw Error(url + " HTTP " + response.status());
}

async function open(editor: Editor, part: string, width: number) {
  const { page, ids } = editor;
  await page.setViewportSize({ width, height: 1000 });
  if (part !== "part-defaults") {
    await navigate(page, `https://studio.test/admin/leadgen/sections/${ids.sections[part]}/edit?quote_id=${ids.quote}`);
    const row = page.locator(`[data-outline-qid="${editor.part(part).question_id}"] [data-outline-row]`).first();
    const view = page.locator(`[data-outline-view="${part}"]`).first();
    // As in Editor.open, the first click can precede listener registration.
    await expect.poll(async () => {
      await row.evaluate((e: any) => e.click());
      if (await view.count()) await view.evaluate((e: any) => e.click());
      return page.locator("[data-insp-entry]:visible").first().getAttribute("data-insp-entry");
    }, { timeout: PRESS_MS, interval: 100 }).toBe(part);
    return;
  }
  await navigate(page, `https://studio.test/admin/leadgen/quotes/${ids.quote}/edit?funnel=${ids.funnel}`);
  await page.locator('[data-insp-screen="part-defaults"]').first().evaluate((e: any) => e.click());
}

// Clearing headline colour restores button_primary_text from the old band
// preset. The shell keeps Reset visible for any held value, including that
// one. Verify the null edit, then sample the actual settled UI.
async function resetLook(page: Page, reset: Locator, key: string) {
  const [reply] = await Promise.all([
    page.waitForResponse(res => res.url().endsWith("/looks/plan") && res.request().method() === "POST" &&
      res.request().postDataJSON()?.changes?.[key] === null, { timeout: PRESS_MS }),
    reset.evaluate((button: any) => button.click()),
  ]);
  if (!reply.ok()) throw Error(`Reset ${key} HTTP ${reply.status()}`);
  const result = await reply.json();
  if (result.refused?.length) throw Error(`Reset ${key} refused: ${JSON.stringify(result.refused)}`);
}

async function exercise(editor: Editor, part: string, width: number, targets: Target[], watcher: Watch,
    states: States, alias: (s: string) => string) {
  const panel = editor.page.locator(`[data-insp-entry="${part}"]:not([hidden])`).first();
  let reload = false, reopened = false;
  // Finish on a reversible look row when possible. Save the ordinary
  // change/back pair first, then exercise its own Reset on a fresh change.
  const resetTarget = targets.find(p => p.key && p.kind === "colour") ?? targets.find(p => p.key);
  for (const p of targets.filter(t => t !== resetTarget).concat(resetTarget ?? [])) {
    const control = `${width} ${p.tab} role=${p.role || "-"} expanded ${p.kind} ${p.row} ${p.field}`;
    let state = control + " changed", attempting = false;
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
        attempting = true;
        const reading = await press(panel, p, back, watcher);
        attempting = false;
        states[state] = encode(reading, alias);
        await witness(panel, part + " " + state);
      }
      if (p === resetTarget) {
        state = control + " Reset";
        const reset = panel.locator(p.row + " > [data-look-reset]:visible:enabled");
        await press(panel, p, false, watcher);
        if (await reset.count()) {
          await resetLook(panel.page(), reset, p.key!);
          await watcher.rest(panel);
          const key = control + " Reset";
          states[key] = encode(await panel.evaluate(readPanel, null), alias);
          await witness(panel, part + " " + key);
        } else throw Error("Reset unavailable after accepted edit");
        // Half-written colours are kept on the part with a row-level
        // refusal. Use a real editor field after Reset, including its handlers.
        const hex = panel.locator(p.row + ' [data-look-control=colour] input[type=text]:visible:enabled').first();
        if (p.kind === "colour" && await hex.count()) {
          await hex.evaluate((field: any) => {
            field.value = "#12345";
            for (const type of ["input", "change"]) field.dispatchEvent(new (globalThis as any).Event(type, { bubbles: true }));
            field.blur();
          });
          await watcher.rest(panel);
          const alert = panel.locator("[data-look-status][role=alert]:not(:empty):visible").first();
          const key = control + (await alert.count() ? " refused" : " incomplete colour");
          states[key] = encode(await panel.evaluate(readPanel, null), alias);
          await witness(panel, part + " " + key);
        }
        // A Reset can remove an old override. Discard that draft entirely.
        return true;
      }
      await restore(panel);
    } catch (error) {
      if (!attempting || !(error instanceof PressMiss)) throw Error(state + " " + reason(error));
      states[state] = missed;
      const expected = state.endsWith(" back") ? p.from : p.to;
      log(`${missed} | ${part} | ${state} | expected ${JSON.stringify(expected)}, ${reason(error)}`);
      // Even two equally refused presses may show different messages.
      await watcher.rest(panel);
      states[state + " not taken"] = encode(await panel.evaluate(readPanel, null), alias);
      await witness(panel, part + " " + state + " not taken");
      reload = true;
    }
  }
  return reload || reopened;
}

// Each pass starts from a fresh database. Finish writing and comparing all
// untouched panels before any edit. After uses before's exact presses.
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
    await setup(editor);
    mkdirSync(join(dir, run, phase), { recursive: true });
    const diff = run === "before" ? null : comparison(`before / ${run} ${phase}`);
    for (const batch of batches(editor, parts)) {
      for (const width of widths) {
        let loaded = false;
        for (const part of batch) {
          const states: States = {}, id = part + " " + width;
          const targets = phase === "unpressed" && run === "before" ? new Map<Kind, Target>() : undefined;
          try {
            if (phase === "presses" && !plan[id]) throw Error("missing press plan");
            if (phase === "presses" && !plan[id]!.length) {
              record(run, phase, part, width, states);
              diff?.part(part, load("before", phase, part, width), states);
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
              await switchBack(editor, part, width, watcher.rest, states, alias);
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
          if (!Object.keys(states).length) fail(id + " empty");
          record(run, phase, part, width, states);
          diff?.part(part, load("before", phase, part, width), states);
        }
      }
    }
    if (diff) {
      const result = diff.report();
      if ((!result.total && phase === "unpressed") || result.same !== result.total) fail(`SAME ${result.same} of ${result.total}`);
    }
    for (const error of editor.errors) fail(error);
  } finally { await editor.stop(); }
}

const faults = [
  { kind: "never", owner: "part-email" }, { kind: "always", owner: "section" }, { kind: "late", owner: "part-defaults" },
] as const;
const planted = new Set<Fault>();
function plant(kind: Fault) {
  const id = faults.findIndex(f => f.kind === kind) + 1;
  if (!(process.env.PLANT ?? "0").split(",").includes(String(id))) return;
  planted.add(kind);
  log("PLANT " + id + " " + kind);
  return kind;
}

const cases = [
  "section", "new-section", "developer", "board", "funnel", "variables", "themes",
  "sections", "quotes", "offers", "auction", "new-quote", "new-offer", "new-auction",
  "offer-editor", "auction-editor", "products", "product-editor", "new-product",
] as const;
type Case = typeof cases[number];
type Fixture = Pick<Editor, "call" | "db" | "ids">;

// Give the legacy offer and traffic split editors actual records, in addition
// to the P05 product offers. All mutations are local to this fixture.
async function routes({ call, db, ids }: Fixture): Promise<Record<Case, string>> {
  const create = async (path: string, body: object) => {
    const response = await call("POST", path, body);
    if (response.status >= 300) throw Error(path + " " + response.text);
    const { public_id } = JSON.parse(response.text);
    if (!public_id) throw Error("no public ID for " + path);
    return public_id as string;
  };
  const { fixture } = await import("./helpers/dyn-look-p05-editor");
  const template = await call("POST", "/frame-template-records", {
    name: "Plain frame", frame_json: { version: 1, template: "header-footer" },
  });
  if (template.status >= 300) throw Error(template.text);
  const theme = await call("POST", "/themes", { ...fixture().theme, name: "Second theme" });
  if (theme.status >= 300) throw Error(theme.text);
  const offer = await create("/offers", { offer_name: "Lake", provider: "Lake", activity: "Sample", vertical: "Sample",
    conversion_tracking_method: "s2s_postback", offer_type: "cpl", placements: ["main"], calls_provider_api: true,
    bid_source: "static", static_bid_value: 5, static_bid_currency: "USD", cap_enabled: false });
  const quote = db.prepare("SELECT id FROM leadgen_quotes WHERE public_id=?").get(ids.quote) as { id: number };
  const auction = await create("/auctions", { auction_name: "Lake split", quote_id: quote.id, status: "active" });
  const edit = "quotes/" + ids.quote + "/edit?funnel=" + ids.funnel;
  const section = ids.sections["part-email"];
  const products = "dyn/l8/offers";
  return {
    section: "sections/" + section + "/edit?quote_id=" + ids.quote,
    "new-section": "sections/new", developer: "developer?section=" + section,
    board: edit + "#tab=builder", funnel: edit, variables: edit + "#tab=dyn-variables",
    themes: "themes?theme=" + ids.theme, sections: "sections", quotes: "quotes",
    offers: "offers", auction: "auction", "new-quote": "quotes/new",
    "new-offer": "offers/new", "new-auction": "auction/new",
    "offer-editor": "offers/" + offer + "/edit", "auction-editor": "auction/" + auction + "/edit",
    products, "product-editor": products + "/" + Object.values(ids.offers)[0], "new-product": products + "/new",
  };
}

// Render server HTML without startEditor (also used by PANEL_RUN=check).
async function audit(check: boolean) {
  const { default: admin } = await import("../src/admin/router");
  const { createDb, env } = await import("./helpers/x06-a2-sqlite");
  const { makeKvStub } = await import("./helpers/leadgen-analytics-harness");
  const { fixture } = await import("./helpers/dyn-look-p05-editor");
  const { loadFixture } = await import("./helpers/dyn-look-p05-fixture-load");
  const { markOlderEngine } = await import("./helpers/dyn-look-engine-marker");
  const db = createDb(), bindings = { ...env(db), CACHE: makeKvStub().kv };
  Object.assign(bindings.MEDIA, { get: async () => null });
  try {
    const call: Editor["call"] = async (method, path, body) => {
      const res = await admin.request("/api/admin/leadgen" + path,
        { method, headers: { "content-type": "application/json" }, body: JSON.stringify(body) }, bindings);
      return { status: res.status, text: await res.text() };
    };
    const ids = await loadFixture(call, fixture(), id => markOlderEngine(db, id));
    const paths = await routes({ ids, call, db });
    expect(db.prepare("SELECT public_id, created_at FROM leadgen_frame_templates WHERE id=1").get())
      .toMatchObject({ public_id: "lgft_1" + "1".padStart(25, "0"), created_at: fixed / 1000 });
    for (const key of cases) {
      if (!check && key !== "section") continue;
      const res = await admin.request("/admin/leadgen/" + paths[key], {}, bindings);
      expect(res.status, paths[key]).toBe(200);
      const html = await res.text();
      if (key === "section") inventory(html);
      expect(html, key).toContain("<body");
    }
    log("Checked " + rules.length + " audited selector arms");
  } finally { db.close(); }
}

async function setup(editor: Editor) {
  const { page } = editor;
  await page.clock.setFixedTime(fixed);
  // The editor creates client-side row IDs as well as server ULIDs.
  await page.addInitScript(() => {
    const w = globalThis as any;
    let seed = 97, serial = 0;
    w.Math.random = () => ((seed = Math.imul(1664525, seed) + 1013904223 >>> 0) / 4294967296);
    w.crypto.randomUUID = () => "00000000-0000-4000-8000-" + String(++serial).padStart(12, "0");
    w.crypto.getRandomValues = (array: any) => {
      const bytes = new Uint8Array(array.buffer, array.byteOffset, array.byteLength);
      for (let i = 0; i < bytes.length; i++) bytes[i] = Math.floor(w.Math.random() * 256);
      return array;
    };
  });
  await page.route("**/api/admin/leadgen/vehicles/live*", route => route.fulfill({ json: {
    snapshot: "sample", make_count: 2, default_featured: [1], makes: [
      { make_id: 1, name: "Aster", slug: "aster", logo_url: null },
      { make_id: 2, name: "Bracken", slug: "bracken", logo_url: null },
    ],
  } }));
  page.on("dialog", d => d.accept().catch(() => {}));
  await page.emulateMedia({ reducedMotion: "reduce" });
}

// A separate full-document sweep includes the library, toolbar and body-level
// portals. Capture same-origin embedded editors independently of the host.
async function visit(editor: Editor, name: Case, url: string, width: number, rest: Rest, states: States) {
  const { page } = editor, body = page.locator("body"), alias = aliasIds(editor);
  const first = (selector: string) => page.locator(selector).first();
  const tap = async (selector: string) => first(selector).evaluate((e: any) => e.click());
  const save = async (step: string, root = body, fault?: Fault) => {
    const key = width + " " + step;
    if (states[key]) throw Error("duplicate " + key);
    await rest(root);
    await witness(root, name + " " + key);
    states[key] = encode(await root.evaluate(readPanel, { fault }), alias);
  };
  const press = async (step: string, selector: string, result?: string) => {
    await tap(selector);
    if (result) await first(result).waitFor({ state: "attached", timeout: 12_000 });
    await save(step);
  };
  // Some menus only exist on one width or for certain fixture records.
  const available = async (step: string, selector: string) => {
    const control = page.locator(selector).filter({ visible: true }).first();
    if (!await control.count() || !await control.isEnabled()) {
      log("UNAVAILABLE | " + name + " " + width + " " + step);
      return false;
    }
    await control.evaluate((e: any) => e.click());
    await save(step);
    return true;
  };
  const escape = async () => { await page.keyboard.press("Escape"); await rest(body); };
  const tabs = async (prefix: string, parent = "[data-insp-entry]:not([hidden])") => {
    const items = await page.locator(parent + " [data-insp-tab-btn]:visible").evaluateAll((buttons: any[]) =>
      [...new Set<string>(buttons.map(b => b.dataset.inspTabBtn))]);
    for (const tab of items) {
      const key = prefix + " / " + tab;
      const selector = parent + " [data-insp-tab-btn=" + JSON.stringify(tab) + "]:visible";
      if (!await first(selector).count()) throw Error("missing tab " + key);
      await press(key, selector);
      if (await first(parent + " details:not([open]) > summary:visible").count()) {
        await page.locator(parent + " details:not([open]) > summary:visible").evaluateAll((nodes: any[]) => {
          for (const n of nodes) if (!n.closest(".builder-menu,.lg-pick")) n.click();
        });
        await save(key + " expanded");
      }
      if (await first(".lg-pick:not([open]) > summary:visible").count()) {
        await press(key + " colour choices", ".lg-pick:not([open]) > summary:visible");
        await escape();
      }
      if (await first("input[name=auction_mode]:visible:enabled:not(:checked)").count()) {
        await press(key + " auction mode", "input[name=auction_mode]:visible:enabled:not(:checked)");
        await first("input[name=auction_mode]:checked:visible").focus();
        await save(key + " radio focus");
      }
    }
  };
  await page.setViewportSize({ width, height: 1000 });
  await navigate(page, "https://studio.test/admin/leadgen/" + url);
  await save("initial");

  if (name === "section") {
    const entry = '[data-insp-entry="part-email"]:not([hidden])';
    const email = '[data-outline-qid="' + editor.part("part-email").question_id + '"] [data-outline-row]';
    await tap(email);
    await first(entry).waitFor({ state: "visible" });
    await save("part-email Content", body, mode === "after" && width === 1280 ? plant("always") : undefined);
    await page.keyboard.press("Tab");
    await first(email).focus();
    await save("outline keyboard focus");
    await press("developer open", "[data-insp-developer] > summary", "[data-insp-developer][open]");
    await press("developer closed", "[data-insp-developer] > summary");
    await press("developer hidden", entry + " [data-insp-tab-btn=Style]");
    await page.evaluate(() => (globalThis as any).__LG_INSPECTOR__.studio.select(null));
    expect(await page.evaluate(() => !!(globalThis as any).__LG_INSPECTOR__.studio.selected())).toBe(false);
    await save("nothing selected");
    if (!await first("[data-part-palette][open]").count()) await tap("[data-part-palette] > summary");
    await save("palette open");
    await first("[data-part-search]").focus();
    await save("palette focus");
    await press("palette closed", "[data-part-palette] > summary");
    await press("validation", "[data-studio-validation-chip]");
    await press("validation expanded", "[data-studio-drawer-expand]");
    await press("validation hidden", "[data-close-work]");
    if (await available("settings menu", ".studio-topbar .builder-context > summary")) await escape();
    await press("section settings", "[data-insp-screen=section-settings]");
    await tabs("section", "[data-insp-entry=section-settings]");
    for (const screen of ["screen-settings", "fn-routing", "existing-funnels", "scr-answer-offer-map", "scr-lead-offers-split"]) {
      await press(screen, "[data-insp-screen=" + screen + "]");
    }
    for (const link of ["quote", "offersList", "offer", "productOffer"]) {
      await press(link + " panel", "[data-offer-page-link=" + link + "]", "[data-funnel-panel]:not([hidden]) iframe:not([hidden])");
      const frame = page.frameLocator("[data-funnel-panel] iframe:not([hidden])");
      await save(link + " embedded", frame.locator("html[data-studio-embed] body"));
      await press(link + " panel hidden", "[data-panel-close]");
    }
    await press("canvas", email);
    const frame = first(".studio-preview-surface iframe");
    const region = '[data-frame-region="header"],[data-frame-region="logo"],[data-frame-region="footer"],[data-frame-region="progress"]';
    const canvas = frame.contentFrame().locator(region).first();
    const editCanvas = first("#lg-studio-canvas-frame").contentFrame().locator(region).first();
    if (await editCanvas.count()) await editCanvas.evaluate((e: any) => e.click());
    if (!await first("[data-frame-panel]:not([hidden])").count())
      await canvas.evaluate((e: any) => e.click());
    await first("[data-frame-panel]:not([hidden])").waitFor({ state: "attached" });
    await save("frame Style");
    await press("frame Content", "[data-frame-tab=Content]");
    await press("frame hidden", email, "[data-frame-panel][hidden]");
    await press("part-email style", entry + " [data-insp-tab-btn=Style]");
    const panel = first(entry);
    await choose(panel, "input", rest);
    await expand(panel, rest);
    const row = panel.locator('[data-look-key="box.border.colour"]');
    const change = (value: string) => row.locator('input[type=text]').first().evaluate((el: any, text) => {
      el.value = text;
      for (const event of ["input", "change"]) el.dispatchEvent(new (globalThis as any).Event(event, { bubbles: true }));
      el.blur();
    }, value);
    const answer = (value: string | null) => page.waitForResponse(res => res.url().endsWith("/looks/plan") &&
      res.request().postDataJSON()?.changes?.["box.border.colour"] === value);
    const [changed] = await Promise.all([answer("#204060"), change("#204060")]);
    expect(changed.ok()).toBe(true);
    await row.locator(":scope > [data-look-reset]:visible").waitFor();
    await save("part-email border colour changed");
    await resetLook(page, row.locator(":scope > [data-look-reset]"), "box.border.colour");
    await save("part-email Reset");
    await expand(panel, rest);
    // hereTabs keeps partial hex values and asks the real plan route to validate them.
    const [refused] = await Promise.all([answer("#12345"), change("#12345")]);
    expect((await refused.json()).refused?.[0]?.key).toBe("box.border.colour");
    await panel.locator("[data-look-status][role=alert]:not(:empty)").first().waitFor({ state: "visible" });
    await save("part-email refused colour");
  } else if (name === "new-section") {
    await available("add part", "[data-part-palette] > summary");
    await available("empty part list", "[data-rail-tab=add]");
    editor.setPart("part-text", { ...editor.part("part-text"), props: { role: "body", text: "" } });
    await open(editor, "part-text", width);
    await save("empty text part");
    await press("variable picker", '[data-insp-entry=part-text] button[data-dyn-var-target]:enabled', "#lg-dyn-var-picker[open]");
    const search = first("#lg-dyn-var-picker input[type=search]");
    const option = first("#lg-dyn-var-picker [data-dyn-var-list] button");
    if (await option.count()) {
      await option.hover();
      await save("variable hover");
      await page.mouse.move(1, 1);
    }
    await page.keyboard.press("Tab");
    await save("variable keyboard focus");
    await search.fill("no-such-variable-97");
    await save("empty variable list");
    await search.fill("");
    await rest(body);
    if (await option.count()) {
      await option.evaluate((e: any) => e.click());
      await save("variable inserted");
    } else await escape();
    await press("text Style", "[data-insp-entry=part-text] [data-insp-tab-btn=Style]");
  } else if (name === "developer") {
    await press("tools toggled", ".developer-tools > summary");
    await press("tools restored", ".developer-tools > summary");
  } else if (name === "board") {
    await press("Pages", '[data-insp-entry=fn-board] [data-insp-tab-btn=Pages]');
    await press("library open", "[data-toggle-library]", "#lg-screen-library:not([hidden])");
    await press("library closed", "[data-toggle-library]", "#lg-screen-library[hidden]");
    for (const kind of ["chip", "page", "funnel"]) {
      if (kind === "funnel") await press("Funnel", "[data-insp-entry=fn-board] [data-insp-tab-btn=Funnel]");
      await press(kind + " menu", "[data-" + kind + "-kebab]", "[data-board-menu]:not(.lg-hidden)");
      if (kind === "funnel") {
        await press("guard", '[data-board-menu=funnel] [data-menu-action=delete]', "[data-board-guard]:not(.lg-hidden)");
        await press("guard closed", "[data-board-guard-close]");
      } else await escape();
    }
    await tabs("board", "[data-insp-entry=fn-board]");
  } else if (name === "variables") {
    await press("variables", ".lg-qtab[data-tab=dyn-variables]");
    await press("Calculation", '[data-insp-tab-btn="Calculation"]:visible');
    await press("new calculation", "[data-l1-new-calc]:visible", "[data-l1-calc-editor]:not([hidden])");
    await available("conditional", "[data-l1-kind=ifelse]");
    await available("calculation closed", "[data-l1-calc-editor] [data-l1-cancel]");
    await press("Timer", '[data-insp-tab-btn="Timer"]:visible');
    await press("new timer", "[data-l1-new-timer]:visible", "[data-l1-timer-editor]:not([hidden])");
  } else if (name === "funnel") {
    for (const tab of ["themes", "dyn-popups", "ab", "activation", "analytics", "dyn-connectors", "dyn-flow", "templates"]) {
      await press(tab, ".lg-qtab[data-tab=" + tab + "]");
      if (tab === "themes") {
        const picker = first(".lg-qpanel.active .lg-pick:not([open]) > summary:visible");
        if (await picker.count()) {
          await picker.evaluate((button: any) => button.click());
          await save("theme menu");
          await escape();
        }
        const choice = first("#lg-theme-preset-select");
        const next = await choice.evaluate((el: any, current) =>
          [...el.options].find(o => o.value && o.value !== current)?.value, editor.ids.theme);
        if (next) {
          await choice.selectOption(next, { force: true });
          await press("own values", "#lg-theme-preset-apply");
          if (await first("dialog[data-lg-own-values][open]").count()) await escape();
        }
      }
      if (tab === "templates") {
        if (await available("template picker", "[data-tpl-pick] > summary")) {
          if (await available("template menu", "[data-tpl-more]")) await escape();
          await escape();
        }
        // 209–219: page ranges, heading, back, logo and footer sources.
        for (const part of ["back", "header", "brand_logos", "free_text", "footer"]) {
          if (!await available("layout " + part, "[data-tplbox-pick=" + part + "]")) continue;
          const scope = first("[data-tplbox-panel=" + part + "]:visible");
          if (!await scope.count()) continue;
          await scope.evaluate((panel: any) => {
            for (const fold of panel.querySelectorAll("details:not(.lg-pick)")) fold.open = true;
          });
          await save("layout " + part + " expanded");
          const choices = [
            ["[data-pt-mode]", "range"], ["[data-pt-mode]", "list"], ["[data-ft-block-type]", "heading"],
            ['[data-frame-key="back.style"]', "hidden"], ['[data-frame-key="header.logo_source"]', "manual"],
            ["[data-footer-block-type]", "link_row"], ["[data-footer-block-linksource]", "manual"],
            ["[data-footer-block-linksource]", "picked"], ["[data-footer-block-type]", "logo"],
            ["[data-footer-block-logosource]", "manual"], ["[data-footer-block-type]", "socials"],
            ["[data-footer-social-source]", "manual"],
          ] as const;
          for (const [field, value] of choices) {
            const select = scope.locator("select" + field + ":enabled:has(option[value=" + value + "])").first();
            if (!await select.count()) continue;
            const old = await select.inputValue();
            if (old === value) continue;
            await select.selectOption(value, { force: true });
            await save("layout " + part + " " + field + "=" + value);
          }
        }
      }
      if (tab === "dyn-connectors") {
        await press("event plan", "[data-insp-screen=scr-event-plan]");
        if (await available("event menu", ".event-plan .builder-menu > summary")) await escape();
        if (await available("copy dialog", "[data-l11-open-copy]")) await escape();
      }
      if (tab === "dyn-flow") {
        await available("link tab", '[data-insp-tab-btn="Links to a screen"]');
        await available("link", "[data-l12-add]");
        await available("show rule", "[data-l12-show-add]");
      }
      await tabs(tab, ".lg-qpanel.active [data-insp-entry]:not([hidden])");
    }
  } else if (name === "themes") {
    for (const screen of ["theme-colours", "theme-fonts", "theme-header", "theme-progress", "theme-frame"]) {
      await press(screen, "[data-insp-screen=" + screen + "],[data-insp-lead=" + screen + "]");
      await tabs(screen, "[data-insp-entry=" + screen + "]");
    }
  } else if (["quotes", "sections", "offers", "auction"].includes(name)) {
    await press("dates", ".lg-dw-toggle");
    await press("dates closed", "[data-lg-dw-cancel]");
    await available("row menu", "[data-kebab-toggle]");
    if (name === "sections") {
      await press("placement", "[data-section-place]");
      await available("same section", 'input[name=placement-mode][value=same]');
      await press("placement closed", "#lg-section-place-cancel");
    } else await escape();
    await available("mobile menu", ".mobile-menu-btn");
  } else {
    if (name === "new-offer") {
      await press("auction mode", "#lg-offer-modal [name=auction_mode]");
      await page.keyboard.press("Tab");
      await first("#lg-offer-modal [name=auction_mode]:checked").focus();
      await save("auction mode focused");
      await page.emulateMedia({ forcedColors: "active" });
      try { await save("auction mode forced colours"); }
      finally { await page.emulateMedia({ forcedColors: "none" }); }
      await press("closed", "#lg-offer-modal-cancel");
    }
    await tabs(name);
    await available("more", ".builder-more:not([open]) > summary");
    await available("IDs", "[data-l8-action=open-id-lists]");
  }
}

// Run 238, wall seconds per BEFORE state (including loads and presses):
// set 4 1571/692, 6 1192/611, 8 979/504, 11 1481/724. Use 201's
// per-part counts scaled by the observed expansion (~2.2x) for unlogged
// parts. Keep the two largest role sweeps and defaults alone. Each runner
// overlaps the two widths, with separate databases and browser processes.
const shards = [
  "email subheadline @developer",
  "@section headline @products",
  "defaults",
  "choice",
  "picture-answers",
  "car @new-product",
  "multi-select @product-editor",
  "yes-no @variables",
  "slider popup",
  "text @new-section answers-table",
  "checkout get-app @sections",
  "contact timer @quotes",
  "plan-cards table @offers",
  "number loading-steps @auction",
  "@funnel divider create-account story",
  "button bars-chart @new-quote",
  "date reviews @new-offer",
  "address scale @new-auction",
  "iconlist legal @offer-editor",
  "dropdown cycle @auction-editor",
  "zip picture",
  "tick-box group @board",
  "addon-offer foldout @themes",
  "name rating scratch",
  "amount sticky answer-toast",
  "ring-loader beforeafter columns",
  "phone trust in-page-progress",
  "free-text plan-stages slides",
  "question-group highlight grid",
  "card line-chart exit-offer",
].map(line => {
  const items = line.split(" ");
  return { parts: items.filter(k => !k.startsWith("@")).map(k => "part-" + k),
    pages: items.filter(k => k.startsWith("@")).map(k => k.slice(1) as Case) };
});

function owners(i: number) {
  const { parts, pages } = shards[i]!;
  return [...parts, ...pages];
}

async function verifySplit() {
  const all = (JSON.parse(readFileSync(new URL("fixtures/dyn-look-p05-allparts.json", import.meta.url), "utf8")) as
    { screens: { entry: string }[] }).screens.map(s => s.entry).filter(p => p.startsWith("part-"));
  const parts = shards.flatMap(s => s.parts), pages = shards.flatMap(s => s.pages);
  expect(shards).toHaveLength(30);
  faults.forEach(({ owner }, i) => expect(owners(i)).toContain(owner));
  expect(new Set(parts).size).toBe(61);
  expect(new Set(pages).size).toBe(cases.length);
  expect(parts.sort()).toEqual(all.sort());
  expect(pages.sort()).toEqual([...cases].sort());
  log(shards.length + " sets, " + parts.length + " panels + " + pages.length + " page cases, " +
    (parts.length + pages.length) * allWidths.length + " visits per source before transitions");
}

async function documents(run: Run, pages: Case[], failures: string[]) {
  if (!pages.length) return;
  const { startEditor } = await import("./helpers/dyn-look-p05-editor");
  const editor = await startEditor(), diff = comparison("before / after pages");
  try {
    const paths = await routes(editor);
    await setup(editor);
    const { rest } = watch(editor.page);
    for (const name of pages) for (const width of widths) {
      const states: States = {};
      try {
        await visit(editor, name, paths[name], width, rest, states);
        log(run + " " + name + " " + width + " " + Object.keys(states).join(" | "));
      } catch (error) {
        failures.push(name + " " + width + " after " + Object.keys(states).at(-1) + " " + reason(error));
        log("PAGE ERROR | " + failures.at(-1));
      }
      if (!states[width + " initial"]) failures.push(name + " " + width + " missing initial");
      record(run, "pages", name, width, states);
      if (run === "after") diff.part(name, load("before", "pages", name, width), states);
    }
    if (run === "after") {
      const result = diff.report();
      if (!result.total || result.same !== result.total) failures.push("pages SAME " + result.same + " of " + result.total);
    }
    failures.push(...editor.errors);
  } finally { await editor.stop(); }
}

type Digests = Record<string, string>;
const statesSeen: Digests = {};
function record(run: Run, phase: Phase, part: string, width: number, states: States) {
  for (const [key, value] of Object.entries(states)) {
    const name = part + " " + phase + " " + key;
    if (statesSeen[name]) throw Error("duplicate " + name);
    statesSeen[name] = value === missed ? missed : hash(value.lines.join("\n"));
  }
  log(`${run} ${part} ${phase} ${width} ${Object.keys(states).length} states at ${Math.round(performance.now() / 1000)}s`);
  if (run === "before") writeFileSync(path(run, phase, part, width), gzipSync(JSON.stringify(states), { level: 2 }));
}

type Report = { states: Digests; coverage: typeof coverage; failures: string[]; plan: Plan; environment: string };
const reportPath = (run: string, job: string, width: number) => join(base, "reports", `${run}-${job}-${width}.json`);
function summary() {
  const before = mode === "summary-before";
  const ids = process.env.PLANT ?? "0";
  const selected = shards.map((_, i) => i).filter(i => ids === "0" || ids.split(",").includes(String(i + 1)));
  // Even a planted run reports rule coverage from the entire BEFORE run.
  const allCoverage = shards.flatMap((_, i) => allWidths.map(width => reportPath("before", String(i), width)));
  for (const file of allCoverage) {
    if (!existsSync(file)) continue;
    const rows: typeof coverage = JSON.parse(readFileSync(file, "utf8")).coverage;
    if (rows.length !== sources.length) throw Error("Invalid coverage " + file);
    rows.forEach(({ source, yes, no }, j) => {
      if (source !== sources[j]) throw Error("Invalid rule " + j + " in " + file);
      coverage[j]!.yes ||= yes;
      coverage[j]!.no ||= no;
    });
  }
  const incomplete = new Set<string>(), panels = new Set<string>(), pages = new Set<string>();
  let compared = 0, expected = 0, differences = 0, failed = false;
  const fail = (msg: string) => { log(msg); failed = true; };
  for (const file of allCoverage) if (!existsSync(file)) fail("Missing coverage " + file);
  for (const i of selected) for (const width of allWidths) {
    const names = owners(i);
    for (const name of names) (name.startsWith("part-") ? panels : pages).add(name);
    const read = (run: string, job: string): Report | undefined => {
      const file = reportPath(run, job, width);
      if (existsSync(file)) {
        const report: Report = JSON.parse(readFileSync(file, "utf8"));
        for (const issue of report.failures) fail(job + " " + width + " " + issue);
        return report;
      }
      fail("MISSING " + file + " | " + names.join(" "));
    };
    const left = read("before", String(i));
    const repeat = before && [1, 14].includes(i);
    const right = before ? (repeat ? read("before", "repeat-" + i) : left) : read("after", String(i));
    if (left && right && (left.environment !== right.environment || JSON.stringify(left.plan) !== JSON.stringify(right.plan)))
      fail("Environment or plan changed | " + names.join(" ") + " " + width);
    for (const name of names) {
      const prefix = name + " ";
      const keys = Object.keys(left?.states ?? {}).filter(k => k.startsWith(prefix));
      if (!keys.length) {
        incomplete.add(name);
        fail("NO BASELINE | " + name + " " + width);
      }
      expected += keys.length;
      for (const key of keys) {
        if (!right?.states[key]) {
          incomplete.add(name);
          fail("NOT COMPARED | " + key);
          differences++;
        } else {
          compared++;
          if (left!.states[key] !== right.states[key]) {
            differences++;
            fail((repeat ? "REPEAT DIFFERENCE | " : "DIFFERENCE | ") + key);
          }
        }
      }
      for (const key of Object.keys(right?.states ?? {})) if (key.startsWith(prefix) && !left?.states[key]) {
        differences++;
        fail("EXTRA | " + key);
      }
    }
    if (repeat) log("Checked independent BEFORE repeat " + i + " " + width + " | " + names.join(" "));
  }
  const count = (names: Set<string>) => [...names].filter(n => !incomplete.has(n)).length + "/" + names.size;
  let neverTrue = 0, neverFalse = 0;
  coverage.forEach(({ source, yes, no }, i) => {
    if (!yes) { neverTrue++; log("NEVER TRUE | " + source + " | " + (i + 1)); }
    if (!no) { neverFalse++; log("NEVER FALSE | " + source + " | " + (i + 1)); }
  });
  log(`${before ? "CAPTURED" : "COMPARED"} panels ${count(panels)}, pages ${count(pages)}, states ${compared}/${expected}, differences ${differences}, rules never true ${neverTrue}, never false ${neverFalse} of ${sources.length}`);
  expect(expected).toBeGreaterThan(0);
  expect(failed).toBe(false);
}

// Fixture timestamps also come from SQLite column defaults, independently
// of the router's Date. Keep the database's other date functions intact.
async function stableFixture() {
  vi.setSystemTime(fixed);
  const db = await import("./helpers/x06-a2-sqlite");
  const create = db.createDb;
  vi.spyOn(db, "createDb").mockImplementation((...args) => {
    const instance = create(...args);
    (instance as any).function("unixepoch", () => fixed / 1000);
    // Migration 0049 seeds six randomblob IDs before mintPublicId runs.
    // They appear verbatim in lg-tpl-thumb classes on the funnel page.
    const result = instance.prepare(`UPDATE leadgen_frame_templates
      SET public_id = printf('lgft_1%025d', id), created_at = unixepoch(), updated_at = unixepoch()
      WHERE id BETWEEN 1 AND 6`).run();
    expect(Number(result.changes)).toBe(6);
    return instance;
  });
  const ids = await import("../src/leadgen/ids");
  let serial = 0;
  const next = () => String(++serial).padStart(26, "0");
  vi.spyOn(ids, "mintPublicId").mockImplementation(kind => ids.PUBLIC_ID_PREFIXES[kind] + next());
  vi.spyOn(ids, "ulid").mockImplementation(next);
  return () => { serial = 0; };
}

it.skipIf(!mode && set === undefined)("P05 settings and builder pages match the baseline", async () => {
  vi.stubGlobal("__LG_DYN_LANES_OFF__", false);
  try {
    await verifySplit();
    if (mode === "summary-before" || mode === "summary-after") return summary();
    const resetIds = await stableFixture();
    if (mode === "check") return await audit(true);
    if (!set || !/^(?:[0-9]|[12][0-9])$/.test(set) || !allWidths.includes(size) || (mode !== "before" && mode !== "after"))
      throw Error("Use PART_SET=0..29, PANEL_WIDTH=390 or 1280 and PANEL_RUN=before or after");
    const start = performance.now(), { parts, pages } = shards[Number(set)]!;
    log("PART_SET " + set + " " + size + " " + [...parts, ...pages].join(" ") + "\n" + omissions);
    const marker = join(dir, "verified.json"), failures: string[] = [];
    const phases = ["unpressed", "presses"] as const;
    mkdirSync(join(base, "reports"), { recursive: true });
    mkdirSync(dir, { recursive: true });
    const manifest = () => [...phases, "pages" as const].flatMap(phase =>
      (phase === "pages" ? pages : parts).map(part => {
        const file = path("before", phase, part, size);
        return [phase, part, size, createHash("sha256").update(readFileSync(file)).digest("hex")];
      }));
    const environment = process.env.PANEL_ENV ?? "";
    let plan: Plan = {};
    try {
      if (mode === "before") {
        writeFileSync(marker, "null");
        mkdirSync(join(dir, mode, "pages"), { recursive: true });
        await audit(false);
      } else {
        const verified = JSON.parse(readFileSync(marker, "utf8"));
        expect(verified?.files, "complete BEFORE required").toEqual(manifest());
        expect(verified.environment, "browser or fonts changed").toBe(environment);
        expect(verified.planHash).toBe(hash(JSON.stringify(verified.plan)));
        plan = verified.plan;
      }
      for (const phase of phases) {
        resetIds();
        await capture(mode, phase, parts, plan, failures);
      }
      resetIds();
      await documents(mode, pages, failures);
      if (mode === "before" && !failures.length)
        writeFileSync(marker, JSON.stringify({ files: manifest(), plan, planHash: hash(JSON.stringify(plan)), environment }));
      if (mode === "after" && size === 1280 && process.env.PLANT !== "0" && process.env.PLANT) {
        const fault = faults[Number(set)]!;
        if (!planted.has(fault.kind)) failures.push("PLANT never reached " + fault.owner);
        if (!failures.length) failures.push("PLANT escaped detection " + fault.kind);
      }
    } catch (error) {
      failures.push(owners(Number(set)).join(" ") + " " + size + " " + reason(error));
      throw error;
    } finally {
      const report: Report = { states: statesSeen, failures, coverage, plan, environment };
      writeFileSync(reportPath(mode, process.env.JOB_ID ?? set, size), JSON.stringify(report));
      log("PART_SET " + set + " " + size + " " + mode + " " + Math.round((performance.now() - start) / 1000) + "s");
    }
    expect(failures).toEqual([]);
  } finally { vi.useRealTimers(); vi.restoreAllMocks(); vi.unstubAllGlobals(); }
}, 10 * 60_000);

async function switchBack(editor: Editor, part: string, width: number, rest: Rest, states: States, alias: (s: string) => string) {
  const { page } = editor;
  const click = async (selector: string) => page.locator(selector).first().evaluate((b: any) => b.click());
  const save = async (step: string) => {
    const panel = page.locator("[data-insp-entry]:visible").first();
    await rest(panel);
    const selected = await panel.getAttribute("data-insp-entry");
    const key = width + " " + step + " " + selected;
    if (!selected || (step === "away") === (selected === part)) throw Error("failed switch " + key);
    states[key] = encode(await panel.evaluate(readPanel, null), alias);
    await witness(panel, part + " " + key);
  };
  if (part === "part-defaults") {
    await click("[data-insp-screen=theme-colours]");
    await save("away");
    await click("[data-insp-screen=part-defaults]");
  } else {
    const qid = editor.part(part).question_id;
    const row = '[data-outline-qid="' + qid + '"] [data-outline-row]';
    const other = '[data-outline-qid]:not([data-outline-qid="' + qid + '"]) [data-outline-row=part]';
    await click(other);
    await save("away");
    await click(row);
    const view = '[data-outline-view="' + part + '"]';
    if (await page.locator(view).count()) await click(view);
  }
  await page.locator('[data-insp-entry="' + part + '"]:visible').first().waitFor();
  await save("back");
}
