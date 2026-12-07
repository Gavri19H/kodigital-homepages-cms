import type { LgComponentConfig } from "../../../runtime/state";
import type { LgDynHooks } from "../../client/hooks";
import { EVENT_PART_ENTER } from "../../shared/actions";

type LimitOptions = { max?: number; reveal?: "one_by_one"; gap_s?: number };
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
const COMPONENT = "[data-component-type],[data-lg-dyn]";
const rowOwners = new WeakMap<Element, WeakMap<Element, Element>>();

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
${itemCaptions(`:is([${OVER}],[${FIELD}="hidden"])`, `:is([${OVER}],[${TITLE_OWNER}="hidden"])`)},[${EMPTY}],[${OVER}]{display:none !important}
${itemCaptions(`[${REVEAL}="wait"]`)},[${REVEAL}="wait"]{visibility:hidden}
${itemCaptions(`[${MOTION}][${REVEAL}="shown"]`)},[${MOTION}][${REVEAL}="shown"]{animation:lg-dyn-enter var(--lg-dyn-motion-ms) var(--lg-dyn-motion-ease) both}`;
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
  return !el.hasAttribute("hidden") && getComputedStyle(el).display !== "none";
}

function eligibleItems(el: HTMLElement, max?: number): Element[] {
  const items = listItems(el);
  // Clear our own masks together before measuring engine and theme display.
  for (const { target, parts } of items) {
    target.removeAttribute(OVER);
    target.removeAttribute(EMPTY);
    for (const { component, slot } of parts) {
      if (slot !== target && slot !== component) slot.removeAttribute(EMPTY);
    }
  }
  const empty = new Set<Element>();
  const passing = items.map(({ target, parts }) => {
    const visible = displayed(target);
    let hasContent = false;
    for (const { component, slot } of parts) {
      const shown = component === target ? visible : displayed(component);
      if (!shown && slot !== component) empty.add(slot);
      if (shown && (slot === component || slot === target || displayed(slot))) hasContent = true;
    }
    // A slide can contain a whole placement row. Its members share one
    // reveal and cap slot. The slide collapses when its last member hides.
    if (!hasContent && target !== parts[0]!.component) empty.add(target);
    return visible && hasContent;
  });
  for (const [index, { target, parts }] of items.entries()) {
    const visibility = passing[index] ? "" : "hidden";
    const field = target.hasAttribute("data-lg-question") || target.classList.contains("lg-field-boxed");
    if (field && !target.hasAttribute("data-lg-slide")) {
      target.setAttribute(FIELD, visibility);
    } else if (parts[0]!.ownsFoldTitle) {
      target.setAttribute(TITLE_OWNER, visibility);
    }
  }
  for (const slot of empty) slot.setAttribute(EMPTY, "");
  for (const index of overIndexes(passing, max)) {
    items[index]!.target.setAttribute(OVER, "");
    passing[index] = false;
  }
  return items.filter((_, index) => passing[index]).map(item => item.target);
}

function createList(el: HTMLElement, options: LimitOptions) {
  let sectionIndex: number | undefined;
  let frame: number | undefined;
  let timer: number | undefined;
  let entered = false;
  let motionStarted: boolean | undefined;
  const waiting = new Set<Element>();
  const staged = new Set<Element>();

  function cancelTimer(): void {
    if (timer !== undefined) clearTimeout(timer);
    timer = undefined;
  }

  function refresh(): void {
    if (options.max === undefined && !entered) return;
    const eligible = new Set(eligibleItems(el, options.max));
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
      timer = setTimeout(() => {
        timer = undefined;
        refresh();
      }, gapMilliseconds(options.gap_s));
    }
  }

  function defer(): void {
    if (frame !== undefined || (sectionIndex === undefined && options.max === undefined)) return;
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

  new MutationObserver(refresh).observe(el, { attributes: true, attributeFilter: ["hidden"], subtree: true });
  return {
    defer,
    enter(index: number) {
      if (sectionIndex === undefined && options.reveal) el.addEventListener(EVENT_PART_ENTER, partEntered);
      sectionIndex = index;
      defer();
    },
    leave(index: number) {
      if (index !== sectionIndex) return;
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
    },
  };
}

const lists = new Map<HTMLElement, ReturnType<typeof createList>>();

export const limitHooks: Partial<LgDynHooks> = {
  decorateComponent(comp: LimitComponent, el) {
    const options = comp.dyn?.limit;
    if (!options || lists.has(el) || (options.max === undefined && options.reveal !== "one_by_one")) return;
    installStyle();
    lists.set(el, createList(el, options));
  },
  screenEnter(index, _section, root) {
    for (const [el, list] of lists) {
      if (root.contains(el)) list.enter(index);
    }
  },
  answer() {
    for (const list of lists.values()) list.defer();
  },
  screenLeave(index) {
    for (const list of lists.values()) list.leave(index);
  },
};
