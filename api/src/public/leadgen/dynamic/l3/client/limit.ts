import { funnelColourCss } from "../../../designs/colour";
import type { LimitOptions } from "../content-types";
import type { LgComponentConfig } from "../../../runtime/state";
import type { LgDynEngineApi, LgDynHooks, LgDynRuntime, LgDynSection } from "../../client/hooks";
import type { ScopedVars } from "../../l1/client/fill";
import { isChoiceType } from "../../l2/shared/answer-label";
import { DYN_READY_GLOBAL, EVENT_DYN_VARS, EVENT_PART_ENTER } from "../../shared/actions";
import { RANK_COUNT_REF, RANK_POSITION_REF } from "./rank-refs";
import { rankBarCss, rankBarWidth } from "../rank-bar";

declare const window: Window & { __LG_DYN__?: LgDynRuntime; [DYN_READY_GLOBAL]?: Record<string, unknown> };

type LimitComponent = LgComponentConfig & { dyn?: { limit?: LimitOptions } };

export function overIndexes(passing: boolean[], max?: number): number[] {
  const over: number[] = [];
  if (max === undefined) return over;
  let count = 0;
  for (const [index, pass] of passing.entries()) {
    if (pass && ++count > max) over.push(index);
  }
  return over;
}

function gapMilliseconds(gap_s?: number): number {
  return (gap_s ?? 0.4) * 1000;
}

export function revealTimes(count: number, gap_s?: number): number[] {
  const gap = gapMilliseconds(gap_s);
  return Array.from({ length: count }, (_, index) => index * gap);
}

const OVER = "data-lg-dyn-over";
const REVEAL = "data-lg-reveal";
const MOTION = "data-lg-limit-motion";
const EMPTY = "data-lg-limit-empty";
const FIELD = "data-lg-limit-field";
const TITLE_OWNER = "data-lg-limit-title-owner";
const FILL = "data-lg-limit-fill";
const RANK = "data-lg-rank";
const RANK_COUNT = "data-lg-rank-count";
// R8 MAJOR-4: an item linked to an option of the tap-order answer that the
// visitor has not tapped.
const UNTAPPED = "data-lg-untapped";
// "Colour by position" marks each coloured item. Its highlighted words and
// picked values (numbers such as a percent) take the position colour.
const RANK_COLOUR = "data-lg-rank-colour";
// A filler keeps its show-when hidden attribute. Its measured display shows it.
const FILL_DISPLAYS = ["block", "flex", "grid", "inline", "inline-block", "inline-flex", "inline-grid", "contents", "list-item"];
// Position 1 takes the theme's warning colour, the last of five its success colour.
const RANK_COLOURS = ["bad", "mid", "highlight", "line", "good"];
const COMPONENT = "[data-component-type],[data-lg-dyn]";
const rowOwners = new WeakMap<Element, WeakMap<Element, Element>>();
const rankedOrder = new WeakMap<Element, Element[]>();
// W3 (B2 screen 24): a ranked list on the shown screen also publishes its
// count to that screen, so a text above the list or a calculation read by a
// show-when rule has "Items shown in ranked list" too. List -> its screen.
const shownLists = new Map<Element, Element>();

// Deferred packs register while the original placements are still intact.
// When a fold moves a title, resolve its former slot in that particular row.
export function rememberRowSlots(root: Document): void {
  root.querySelectorAll(".lg-el-row").forEach(row => {
    const owners = new WeakMap<Element, Element>();
    for (const slot of Array.from(row.children)) {
      if (slot.classList.contains("lg-el")) {
        slot.querySelectorAll("[data-component-type]").forEach(part => owners.set(part, slot));
      }
    }
    rowOwners.set(row, owners);
  });
}

// Generated field captions and a fold's relocated title follow their owner.
// Exact body and toggle paths keep an inner fold's motion in its own row.
function itemCaptions(fieldState: string, ownerState = fieldState): string {
  const field = `[${FIELD}]${fieldState}`;
  const owner = `[${TITLE_OWNER}]${ownerState}`;
  return `.lg-label:has(+${field}),${field}+.lg-field-help,${field}+.lg-vehicle-sample+.lg-field-help,` +
    `.lg-el-row:has(>[data-lg-fold-body]>div>${owner})>[data-lg-fold-toggle]>[data-component-type]`;
}

function installStyle(): void {
  if (document.getElementById("lg-l3-limit")) return;
  const style = document.createElement("style");
  style.setAttribute("id", "lg-l3-limit");
  style.textContent = `
${itemCaptions(`:is([${OVER}],[${FIELD}="hidden"])`, `:is([${OVER}],[${TITLE_OWNER}="hidden"])`)},[${EMPTY}],[${UNTAPPED}],[${OVER}]{display:none !important}
${FILL_DISPLAYS.map(display => `[${FILL}="${display}"][hidden]{display:${display} !important}`).join("\n")}
${itemCaptions(`[${REVEAL}="wait"]`)},[${REVEAL}="wait"]{visibility:hidden}
${itemCaptions(`[${MOTION}][${REVEAL}="shown"]`)},[${MOTION}][${REVEAL}="shown"]{animation:lg-dyn-enter var(--lg-dyn-motion-ms) var(--lg-dyn-motion-ease) both}
[${RANK_COLOUR}] .lg-text-hl,[${RANK_COLOUR}] [data-lg-var]{color:var(--lg-rank-colour) !important}`;
  document.head.appendChild(style);
}

type Part = { component: Element; slot: Element; ownsFoldTitle?: boolean };
type Item = { target: Element; parts: Part[] };

// The renderer marks the component itself. A .lg-el holds one placement and
// a .lg-field-boxed keeps a field with its label, helper, icon and error.
// The outer box owns the layout slot while its component owns show-when.
function collectParts(node: Element, parts: Part[]): void {
  if (node.hasAttribute("data-component-type") || node.hasAttribute("data-lg-dyn")) {
    parts.push({ component: node, slot: node });
  } else if (node.classList.contains("lg-el") || node.classList.contains("lg-field-boxed")) {
    // A placed collapsible card keeps its component in the body and moves
    // the title into a separate toggle at the front of the placement.
    const body = Array.from(node.children).find(child => child.hasAttribute("data-lg-fold-body"));
    const component = (body ?? node).querySelector(COMPONENT);
    if (component) parts.push({ component, slot: node });
  } else {
    const children = Array.from(node.children);
    const foldBody = node.classList.contains("lg-el-row") && children.find(child => child.hasAttribute("data-lg-fold-body"));
    if (foldBody) {
      // A fold moves one title into its toggle. The clipped body still holds
      // every original row slot in order. An empty leaf slot identifies a
      // title that was itself a row member.
      const toggle = children.find(child => child.hasAttribute("data-lg-fold-toggle"));
      let title = toggle?.querySelector(COMPONENT);
      const owner = title && rowOwners.get(node)?.get(title);
      for (const slot of Array.from(foldBody.children[0]?.children ?? [])) {
        const before = parts.length;
        collectParts(slot, parts);
        const member = parts[before];
        if (member && slot === owner) {
          member.ownsFoldTitle = true;
        } else if (!member && title && (!owner || slot === owner) && slot.hasAttribute("data-el-leaf")) {
          slot.setAttribute(EMPTY, "");
          parts.push({ component: title, slot: title });
          title = null;
        }
      }
    } else {
      for (const child of children) collectParts(child, parts);
    }
  }
}

function listItems(el: HTMLElement): Item[] {
  const children = Array.from(el.children);
  if (el.getAttribute("data-lg-show-as") === "slides") {
    const track = children.find(child => child.hasAttribute("data-lg-slide-track"));
    const items: Item[] = [];
    for (const target of Array.from(track?.children ?? [])) {
      if (!target.hasAttribute("data-lg-slide")) continue;
      const parts: Part[] = [];
      collectParts(target, parts);
      if (parts.length) items.push({ target, parts });
    }
    return items;
  }
  const parts: Part[] = [];
  for (const child of children) collectParts(child, parts);
  return parts.map(part => ({ target: part.slot, parts: [part] }));
}

function displayed(el: Element): boolean {
  if (el.hasAttribute("hidden")) return false;
  // A centred screen collapses the waiting items. Measure their underlying
  // visibility without advancing the reveal queue or disturbing show-when.
  const waiting = el.getAttribute(REVEAL) === "wait" && el.closest?.('[data-lg-vertical="center"]');
  if (waiting) el.removeAttribute(REVEAL);
  const visible = getComputedStyle(el).display !== "none";
  if (waiting) el.setAttribute(REVEAL, "wait");
  return visible;
}

// A filler keeps the hidden attribute its show-when owns. Measure the display
// the part would have so the override keeps its layout.
function showFiller(node: Element): void {
  const hidden = node.getAttribute("hidden");
  if (hidden === null) return;
  node.removeAttribute("hidden");
  const display = getComputedStyle(node).display;
  node.setAttribute("hidden", hidden);
  node.setAttribute(FILL, FILL_DISPLAYS.includes(display) ? display : "block");
}

const paletteDefaults: Record<string, string> = { bad: "error", mid: "accent", highlight: "accent", line: "primary", good: "success" };

function rankColour(position: number): string {
  const token = RANK_COLOURS[(position - 1) % RANK_COLOURS.length]!;
  const name = getComputedStyle(document.documentElement).getPropertyValue(`--lg-dyn-visuals-${token}`).trim()
    || paletteDefaults[token]!;
  if (name === "text") return "currentColor";
  return name.startsWith("#") ? name : `var(--lg-${name})`;
}

// Fillers follow the last shown match. A list is reordered only when its
// items are the only children of one parent, so no caption is separated.
function arrange(order: Element[]): void {
  const parent = order[0]?.parentNode as Element | null | undefined;
  if (!parent) return;
  const children = Array.from(parent.children);
  // Scratch covers, hints and other decorations share a host with the
  // ranked slots. Keep each decoration in its own position. Never move a
  // slot across containers (for instance between separate fold bodies).
  if (order.some(slot => slot.parentNode !== parent)) return;
  const slots = new Set(order);
  let next = 0;
  const arranged = children.map(child => slots.has(child) ? order[next++]! : child);
  if (children.every((child, index) => child === arranged[index])) return;
  for (const target of arranged) parent.appendChild(target);
}

// The item variables are read per element: the text being filled (l1/client/fill.ts)
// takes the position of the ranked item it sits in and the count of its list.
// Outside every ranked list the count is the one of the ranked list on the
// same shown screen (the first in page order), else empty.
function screenCount(at: Element | undefined): Element | undefined {
  for (const [list, screen] of shownLists) {
    if (!at || screen.contains(at)) return list;
  }
}

function installRankValues(): void {
  const store = window[DYN_READY_GLOBAL] ??= {};
  for (const [ref, attr] of [[RANK_POSITION_REF, RANK], [RANK_COUNT_REF, RANK_COUNT]]) {
    if (Object.getOwnPropertyDescriptor(store, ref!)?.get) continue;
    Object.defineProperty(store, ref!, {
      configurable: true,
      get() {
        // Only a shown item of a ranked list has a position; its list holds the count.
        const at = (window.__LG_DYN__?.vars as ScopedVars | undefined)?.at || undefined;
        const item = at ? at.closest(`[${RANK}]`) : undefined;
        const list = attr === RANK_COUNT && !at?.closest(`[${RANK_COUNT}]`) ? screenCount(at) : item?.closest(`[${attr}]`);
        const value = list?.getAttribute(attr!);
        return value == null ? undefined : Number(value);
      },
    });
  }
}

// R5 N-2 (b): the show-when answers that link a part to the picked question.
let engine: LgDynEngineApi | undefined;
let showWhen: Map<string, unknown> | undefined;

function linkedValues(rule: unknown, fields: unknown[], out: string[]): void {
  const leaf = rule as { conditions?: unknown[]; when?: unknown; op?: unknown; value?: unknown; values?: unknown[] } | null;
  if (!leaf || typeof leaf !== "object") return;
  if (Array.isArray(leaf.conditions)) leaf.conditions.forEach(child => linkedValues(child, fields, out));
  else if (fields.includes(leaf.when) && leaf.op === "eq") out.push(String(leaf.value));
  else if (fields.includes(leaf.when) && leaf.op === "in" && Array.isArray(leaf.values)) out.push(...leaf.values.map(String));
}

// The part IDs an item answers to: its own and those of its wrappers in the list.
function itemIds(item: Item, list: Element): string[] {
  const ids: string[] = [];
  for (let at = item.parts[0]!.component; at !== list && at.getAttribute; at = at.parentNode as Element) {
    const id = at.getAttribute("data-question-id");
    if (id !== null) ids.push(id);
  }
  return ids;
}

// The option an item is linked to by "Show this item when this option is tapped".
function rowOption(item: Item, list: Element, rows?: Record<string, string>): string | undefined {
  if (!rows) return undefined;
  for (const id of itemIds(item, list)) {
    const option = rows[id];
    if (typeof option === "string") return option;
  }
}

function tappedValues(ref?: string): string[] | undefined {
  const taps = ref ? window.__LG_DYN__?.vars(ref) : undefined;
  return Array.isArray(taps) ? taps.map(String) : undefined;
}

// Items whose show-when names the picked answer take those items' slots in
// the order the visitor tapped the answers (untapped ones after, as built).
// Every other item keeps its place (live screen 24: age row, stress rows in
// tap order, then the rest).
function tapOrdered(items: Item[], ref: string, list: Element, rows?: Record<string, string>): Item[] {
  const tapped = tappedValues(ref);
  if (!engine || !tapped) return items;
  const sections = engine.config.sections as LgDynSection[];
  const parts = sections.flatMap(section => [...section.components, ...(section.lgGrids ?? [])])
    .flatMap(part => [part, ...(part.children ?? [])]);
  showWhen ??= new Map(parts.filter(part => part.conditional).map(part => [part.question_id, part.conditional]));
  const fields: unknown[] = [ref, ...parts.filter(part => part.question_key === ref.slice(7)).map(part => part.internal_field)];
  const linked: { item: Item; slot: number; tap: number }[] = [];
  items.forEach((item, slot) => {
    const values: string[] = [];
    const option = rowOption(item, list, rows);
    if (option !== undefined) values.push(option);
    for (const node of [item.target, ...Array.from(item.target.querySelectorAll("[data-lg-node],[data-lg-question]"))]) {
      const id = node.getAttribute("data-lg-node") ?? node.getAttribute("data-lg-question");
      if (id !== null) linkedValues(showWhen!.get(id), fields, values);
    }
    const order = values.map(value => tapped.indexOf(value)).filter(index => index >= 0);
    if (values.length) linked.push({ item, slot, tap: order.length ? Math.min(...order) : Infinity });
  });
  const slots = linked.map(entry => entry.slot);
  const result = [...items];
  linked.sort((a, b) => a.tap - b.tap || a.slot - b.slot).forEach((entry, index) => { result[slots[index]!] = entry.item; });
  return result;
}

function eligibleItems(el: HTMLElement, options: LimitOptions, authored: Map<Element, number>): Element[] {
  let items = listItems(el).map((item, index) => ({ item, key: authored.get(item.target) ?? authored.size + index }))
    .sort((a, b) => a.key - b.key).map(entry => entry.item);
  if (options.tap_order) items = tapOrdered(items, options.tap_order, el, options.tap_rows);
  const tapped = tappedValues(options.tap_order) ?? [];
  // Clear our own masks together before measuring engine and theme display.
  for (const { target, parts } of items) {
    target.removeAttribute(OVER);
    target.removeAttribute(EMPTY);
    target.removeAttribute(FILL);
    target.removeAttribute(RANK);
    target.removeAttribute(UNTAPPED);
    for (const { component, slot } of parts) {
      component.removeAttribute(FILL);
      slot.removeAttribute(FILL);
      if (slot !== target && slot !== component) slot.removeAttribute(EMPTY);
    }
  }
  const empty = items.map(() => [] as Element[]);
  const untapped = new Set<number>();
  const passing = items.map((item, index) => {
    const { target, parts } = item;
    const option = rowOption(item, el, options.tap_rows);
    if (option !== undefined && !tapped.includes(option)) untapped.add(index);
    const visible = displayed(target) && !untapped.has(index);
    let hasContent = false;
    for (const { component, slot } of parts) {
      const shown = component === target ? visible : displayed(component);
      if (!shown && slot !== component) empty[index]!.push(slot);
      if (shown && (slot === component || slot === target || displayed(slot))) hasContent = true;
    }
    // A slide can contain a whole placement row. Its members share one
    // reveal and cap slot. The slide collapses when its last member hides.
    if (!hasContent && target !== parts[0]!.component) empty[index]!.push(target);
    return visible && hasContent;
  });
  const over = new Set(overIndexes(passing, options.max));
  for (const index of over) passing[index] = false;
  const fill = new Set<number>();
  let count = passing.filter(Boolean).length;
  for (const index of items.keys()) {
    if (options.min === undefined || count >= options.min) break;
    if (!passing[index]) {
      fill.add(index);
      count++;
    }
  }
  for (const [index, { target, parts }] of items.entries()) {
    const visibility = passing[index] || over.has(index) || fill.has(index) ? "" : "hidden";
    const field = target.hasAttribute("data-lg-question") || target.classList.contains("lg-field-boxed");
    if (field && !target.hasAttribute("data-lg-slide")) {
      target.setAttribute(FIELD, visibility);
    } else if (parts[0]!.ownsFoldTitle) {
      target.setAttribute(TITLE_OWNER, visibility);
    }
    if (fill.has(index)) {
      for (const node of new Set([target, ...parts.flatMap(({ component, slot }) => [slot, component])])) showFiller(node);
    } else {
      for (const slot of empty[index]!) slot.setAttribute(EMPTY, "");
    }
    if (over.has(index)) target.setAttribute(OVER, "");
    if (untapped.has(index) && !fill.has(index)) target.setAttribute(UNTAPPED, "");
  }
  let last = -1;
  passing.forEach((pass, index) => { if (pass) last = index; });
  const order = [
    ...items.filter((_, index) => !fill.has(index) && index <= last),
    ...items.filter((_, index) => fill.has(index)),
    ...items.filter((_, index) => !fill.has(index) && index > last),
  ];
  if ((options.min !== undefined || options.tap_order) && el.getAttribute("data-lg-show-as") !== "slides") {
    arrange(order.map(item => item.target));
  }
  const shown = order.filter(item => passing[items.indexOf(item)] || fill.has(items.indexOf(item))).map(item => item.target);
  if (options.ranked) {
    el.setAttribute(RANK_COUNT, String(shown.length));
    for (const { target } of items) {
      const position = shown.indexOf(target) + 1;
      const style = (target as HTMLElement).style;
      if (position) target.setAttribute(RANK, String(position));
      if (!options.colour_by_position) continue;
      if (position) {
        const local = options.rank_colours?.["p" + position];
        const chartColour = rankColour(position);
        style.setProperty("--lg-rank-colour", local ? funnelColourCss(local) : chartColour);
        style.setProperty("--lg-dyn-visual-line", chartColour);
        target.setAttribute(RANK_COLOUR, "");
      } else {
        style.removeProperty("--lg-rank-colour");
        style.removeProperty("--lg-dyn-visual-line");
        target.removeAttribute(RANK_COLOUR);
      }
    }
    // Texts inside the items refill with the new positions, only when they
    // changed. A re-order by taps changes positions alone (R8 MAJOR-3).
    const before = rankedOrder.get(el);
    if (!before || before.length !== shown.length || shown.some((target, index) => target !== before[index])) {
      rankedOrder.set(el, shown);
      window.dispatchEvent?.(new CustomEvent(EVENT_DYN_VARS, { detail: { ids: [RANK_POSITION_REF, RANK_COUNT_REF] } }));
    }
  }
  return shown;
}

function createList(el: HTMLElement, options: LimitOptions) {
  let sectionIndex: number | undefined;
  let frame: number | undefined;
  let timer: number | undefined;
  let entered = false;
  let motionStarted: boolean | undefined;
  const waiting = new Set<Element>();
  const staged = new Set<Element>();
  const authored = new Map(listItems(el).map((item, index) => [item.target, index]));
  // Caps, fillers and ranks apply before the screen is entered so nothing flashes.
  const early = options.max !== undefined || options.min !== undefined || options.ranked === true;
  const bars = options.ranked && options.bar_behind_label;
  let barRows: Element[] = [];
  function paintBars(): void {
    for (const row of barRows) {
      const width = rankBarWidth(row.textContent ?? "");
      const style = (row as HTMLElement).style;
      if (width && row.hasAttribute(RANK)) {
        style.setProperty("--lg-rank-bar", width);
        row.setAttribute("data-lg-rank-bar", "");
      } else {
        row.removeAttribute("data-lg-rank-bar");
        style.removeProperty("--lg-rank-bar");
      }
    }
  }
  if (bars) {
    el.setAttribute("data-lg-rank-bars", "");
    if (!document.getElementById("lg-l3-rank-bars")) {
      const sheet = document.createElement("style");
      sheet.setAttribute("id", "lg-l3-rank-bars");
      sheet.textContent = rankBarCss;
      document.head.appendChild(sheet);
    }
    // The value pack may replace a formatted span after the visibility pass.
    // Watching text only avoids feeding our own style changes back into layout.
    new MutationObserver(paintBars).observe(el, { subtree: true, childList: true, characterData: true });
  }

  function cancelTimer(): void {
    if (timer !== undefined) clearTimeout(timer);
    timer = undefined;
  }

  function refresh(): void {
    if (!early && !entered) return;
    const eligible = new Set(eligibleItems(el, options, authored));
    if (bars) {
      barRows = [...new Set([...barRows, ...eligible])];
      paintBars();
      barRows = [...eligible];
    }
    // A filler's display is measured by lifting its hidden attribute for one read.
    observer.takeRecords?.();
    if (!entered || options.reveal !== "one_by_one") return;

    // L5 may mark this part pending later in the same screenEnter dispatch.
    if (motionStarted === undefined) motionStarted = el.getAttribute("data-lg-motion") !== "pending";
    if (!motionStarted) return;

    for (const item of waiting) {
      if (!eligible.has(item)) waiting.delete(item);
    }
    for (const item of eligible) {
      const state = item.getAttribute(REVEAL);
      if (state === "shown") continue;
      if (state === null) {
        item.setAttribute(REVEAL, "wait");
        staged.add(item);
      }
      waiting.add(item);
    }

    // New matches join behind any pending items. One timer spaces actual
    // reveals even if the browser throttles timers while the tab is hidden.
    const next = waiting.values().next();
    if (next.done) {
      cancelTimer();
      return;
    }
    if (timer !== undefined) return;
    const reduced = typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches
      && getComputedStyle(el).getPropertyValue("--lg-dyn-motion-reduce").trim() !== "0";
    if (!reduced) next.value.setAttribute(MOTION, "");
    next.value.setAttribute(REVEAL, "shown");
    waiting.delete(next.value);
    if (waiting.size) {
      const stagger = getComputedStyle(el).getPropertyValue("--lg-look-motion-in-stagger_ms").trim();
      timer = setTimeout(() => {
        timer = undefined;
        refresh();
      }, /^\d+ms$/.test(stagger) ? parseFloat(stagger) : gapMilliseconds(options.gap_s));
    }
  }

  function defer(): void {
    if (frame !== undefined || (sectionIndex === undefined && !early)) return;
    frame = requestAnimationFrame(() => {
      frame = undefined;
      entered = sectionIndex !== undefined;
      refresh();
    });
  }

  function partEntered(event: Event): void {
    if (event.target !== el) return;
    motionStarted = true;
    if (entered) refresh();
  }

  const observer = new MutationObserver(refresh);
  observer.observe(el, { attributes: true, attributeFilter: ["hidden"], subtree: true });
  return {
    defer,
    ranked: options.ranked === true,
    enter(index: number) {
      if (sectionIndex === undefined && options.reveal) el.addEventListener(EVENT_PART_ENTER, partEntered);
      sectionIndex = index;
      defer();
    },
    leave(index: number): boolean {
      if (index !== sectionIndex) return false;
      sectionIndex = undefined;
      entered = false;
      motionStarted = undefined;
      if (frame !== undefined) cancelAnimationFrame(frame);
      frame = undefined;
      cancelTimer();
      waiting.clear();
      el.removeEventListener(EVENT_PART_ENTER, partEntered);
      for (const item of staged) {
        item.removeAttribute(REVEAL);
        item.removeAttribute(MOTION);
      }
      staged.clear();
      return true;
    },
  };
}

const lists = new Map<HTMLElement, ReturnType<typeof createList>>();

function screenCountChanged(): void {
  window.dispatchEvent?.(new CustomEvent(EVENT_DYN_VARS, { detail: { ids: [RANK_COUNT_REF] } }));
}

export const limitHooks: Partial<LgDynHooks> = {
  boot(api) {
    engine = api;
    showWhen = undefined;
  },
  decorateComponent(comp: LimitComponent, el) {
    const options = comp.dyn?.limit;
    if (!options || isChoiceType(comp.type) || lists.has(el)) return;
    if (options.max === undefined && options.min === undefined && !options.ranked && options.reveal !== "one_by_one") return;
    installStyle();
    if (options.ranked) installRankValues();
    lists.set(el, createList(el, options));
  },
  screenEnter(index, _section, root) {
    let ranked = false;
    for (const [el, list] of lists) {
      if (!root.contains(el)) continue;
      list.enter(index);
      if (list.ranked) {
        shownLists.set(el, root);
        ranked = true;
      }
    }
    if (ranked) screenCountChanged();
  },
  answer() {
    for (const list of lists.values()) list.defer();
  },
  screenLeave(index) {
    let ranked = false;
    for (const [el, list] of lists) {
      if (list.leave(index) && shownLists.delete(el)) ranked = true;
    }
    if (ranked) screenCountChanged();
  },
};
