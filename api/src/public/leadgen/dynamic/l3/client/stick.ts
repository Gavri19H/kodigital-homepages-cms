import { ownColourHex } from "../../../designs/colour";
import type { LgComponentConfig } from "../../../runtime/state";
import type { LgDynHooks } from "../../client/hooks";

type Edge = "top" | "bottom";
type StickComponent = LgComponentConfig & {
  props?: { background?: string };
  dyn?: { stick?: { to?: Edge | "bottom_after_first"; leave_room?: false; arrives?: "slides"; hide?: "scrolls_end" } };
};
type ScreenLook = {
  section: string;
  background?: "role" | "image";
  background_role?: string;
  background_url?: string;
  keep_on_top?: "none" | "progress" | "timer_bar";
};
type ScreenFlow = { stick_pack?: string; screens?: ScreenLook[] };
let flow: { screens: ScreenLook[]; current(): number } | undefined;
let frameVisit: { index: number; leave(): void } | undefined;
const visits = new Map<number, () => void>();
const inactive = '[hidden],[inert],[aria-hidden="true"],[data-lg-reveal="wait"],[data-lg-dyn-over],[data-lg-limit-empty],[data-lg-motion="pending"]';

export function needsFixedFallback(overflowValues: string[]): boolean {
  return overflowValues.some(value => value.trim().split(/\s+/).some(axis => axis !== "visible"));
}

function installStyle(temporary = false): HTMLStyleElement | undefined {
  if (document.getElementById("lg-l3-stick")) return;
  const style = document.createElement("style");
  if (!temporary) style.setAttribute("id", "lg-l3-stick");
  // The slot and footer are sibling layers at 1. Where more content follows
  // the section or its slot, the page also needs clearance after that content.
  style.textContent = `
[data-lg-stick-wait]{display:none!important}
[data-lg-stick-active]{z-index:20!important}
.lg-frame-slot:has([data-lg-stick-fixed=bottom]){z-index:2}
#lg-funnel-root:has([data-lg-stick-room]):has(.lg-frame-slot ~ :not([hidden]),[data-lg-stick-room] ~ :not([hidden]))::after{content:"";display:block;height:var(--lg-stick-room);flex:none;order:4}
[data-lg-stick-active=top]{position:sticky!important;top:0!important}
:is(.lg-el,.lg-continue-slot):has(>[data-lg-stick-active=top]:not([data-lg-stick-fixed])){position:sticky;top:0;z-index:20}
[data-lg-stick-fixed]{position:fixed!important;box-sizing:border-box!important;margin:0!important;left:var(--lg-stick-left)!important;width:var(--lg-stick-width)!important;min-width:0!important;max-width:none!important}
[data-lg-stick-fixed=bottom]{bottom:calc(var(--lg-stick-offset,0px) + var(--lg-space-sm,0.5rem) + env(safe-area-inset-bottom,0px))!important;padding-bottom:var(--lg-stick-pad)!important}
[data-lg-stick-fixed=top]{top:var(--lg-stick-offset,0px)!important;padding-top:calc(var(--lg-stick-pad) + env(safe-area-inset-top,0px))!important}
[data-lg-stick-surface]{background-color:var(--lg-dyn-role-page_background, #fff)!important}
[data-lg-stick-placement]{transform:none!important;position:relative;left:var(--lg-stick-x);top:var(--lg-stick-y)}`;
  (document.head ?? document.documentElement).appendChild(style);
  return style;
}

// L6a-28 K6a-32 / K6a-33: added to the sheet only when a part stores Slides in
// or Hide when scrolled to the end (other funnels keep today's sheet).
const arriveCss = `
@keyframes lg-stick-in-bottom{from{transform:translateY(100%)}}
@keyframes lg-stick-in-top{from{transform:translateY(-100%)}}
[data-lg-stick-arriving=bottom]{animation:lg-stick-in-bottom var(--lg-dyn-motion-ms,300ms) var(--lg-dyn-motion-ease,ease-out)}
[data-lg-stick-arriving=top]{animation:lg-stick-in-top var(--lg-dyn-motion-ms,300ms) var(--lg-dyn-motion-ease,ease-out)}
@media (prefers-reduced-motion:reduce){[data-lg-stick-arriving]{animation:none}}`;
const hideCss = `
[data-lg-stick-hidden]{visibility:hidden!important;pointer-events:none!important}`;

function addCss(css: string): void {
  const style = document.getElementById("lg-l3-stick");
  if (style && !style.textContent?.includes(css)) style.textContent += css;
}

// CR-S5-6: only override an existing arrival or hide. Keep the default sheet
// intact when unset, and keep per-pin values in the look's own CSS variables.
const motionAttr = "data-lg-stick-motion";
function stickMotion(el: HTMLElement, phase: "in" | "out", edge: Edge) {
  const css = getComputedStyle(el);
  const prefix = `--lg-look-motion-${phase}-`;
  const read = (key: string) => css.getPropertyValue?.(prefix + key).trim();
  const type = read("type"), distance = read("distance"), duration = read("duration_ms"), delay = read("delay_ms");
  if (!type && !distance && !duration && !delay && !read("curve")) return;
  const enter = phase === "in";
  // A pending part becomes eligible here when l5 has already waited for its entrance.
  const scheduled = enter && !!delay && el.getAttribute("data-lg-motion") === "in";
  const ms = parseFloat(duration || css.getPropertyValue("--lg-dyn-motion-ms") || "300ms")
    + (scheduled ? 0 : parseFloat(delay || "0ms"));
  const reduced = window.matchMedia?.("(prefers-reduced-motion: reduce)");
  // A missing look keeps the legacy arrival. An explicit instant arrival skips it.
  if (type === "none" || !ms || reduced?.matches) return null;

  const slide = type === "slide" || (!type && (enter || !!distance));
  let effect = "fade", frame = "opacity:0";
  if (type === "scale" || type === "pop" || type === "grow") {
    effect = type === "grow" ? "grow" : "scale";
    frame += type === "grow" ? ";transform:scale(.5)" : ";transform:scale(.92)";
  } else if (slide || type === "fade_up" || type === "fade_down") {
    const top = slide ? edge === "top" : type === (enter ? "fade_down" : "fade_up");
    const offset = `var(${prefix}distance,${slide ? "100%" : "16px"})`;
    effect = (slide ? "slide-" : "fade-") + (top ? "top" : "bottom");
    frame = (slide ? "" : "opacity:0;") + `transform:translateY(${top ? `calc(-1 * ${offset})` : offset})`;
  }
  const name = `lg-stick-${phase}-${effect}${scheduled ? "-scheduled" : ""}`;
  const target = enter ? "[data-lg-stick-arriving]" : "[data-lg-stick-hide]";
  const timing = `var(${prefix}duration_ms,var(--lg-dyn-motion-ms,300ms)) var(${prefix}curve,var(--lg-dyn-motion-ease,ease-out))`;
  const wait = scheduled ? "0ms" : `var(${prefix}delay_ms,0ms)`;
  addCss(`
@keyframes ${name}{${enter ? "from" : "to"}{${frame}}}
@media (prefers-reduced-motion:no-preference){
${target}[${motionAttr}=${name}]{animation:${name} ${timing} ${wait} both${enter ? "" : ";pointer-events:none!important"}}
}`);
  return { name, ms, reduced };
}

function clearArrival(el: HTMLElement) {
  el.removeEventListener("animationend", onArrivalEnd);
  el.removeEventListener("animationcancel", onArrivalEnd);
  el.removeAttribute("data-lg-stick-arriving");
  el.removeAttribute(motionAttr);
}

function onArrivalEnd(this: HTMLElement, event: AnimationEvent) {
  if (event.target === this && event.animationName === this.getAttribute(motionAttr)) clearArrival(this);
}

function applyScreenFrame(screen: ScreenLook, root: HTMLElement): () => void {
  const frame = root.closest("#lg-funnel-root");
  const rules: string[] = [];
  let background: string | undefined;
  if (screen.background === "role" && screen.background_role) {
    background = ownColourHex(screen.background_role) ?? `var(--lg-dyn-role-${CSS.escape(screen.background_role)})`;
  } else if (screen.background === "image" && screen.background_url) {
    background = `url("${CSS.escape(screen.background_url)}") center/cover no-repeat`;
  }
  if (background) {
    const region = '[data-frame-region="background"]';
    if (frame?.querySelector(region)) {
      const layer = "#lg-funnel-root " + region;
      rules.push(`${layer}{background:${background}}`, `${layer} .lg-frame-bg-img{display:none}`);
    } else {
      // renderLegacyShell uses the root itself for the page background.
      rules.push(`#lg-funnel-root{background:${background};background-attachment:fixed}`);
    }
  }

  const sticky = "lg-frame-progress--sticky";
  const progress = frame?.querySelector('[data-frame-region="progress"]');
  const stickyProgress = progress?.classList.contains(sticky) ? progress : null;
  const unpinned = screen.keep_on_top === "none" || screen.keep_on_top === "timer_bar" ? stickyProgress : null;
  unpinned?.classList.remove(sticky);
  if (screen.keep_on_top === "progress" && progress && !stickyProgress) {
    progress.classList.add(sticky);
    // frameProgressStickyRules (default-funnel/styles.ts:651) only ships with funnel-level sticky.
    rules.push('#lg-funnel-root [data-frame-region="progress"]{position:sticky;top:0;z-index:30;background:var(--lg-dyn-role-page_background)}');
  }
  const style = frame && rules.length ? document.createElement("style") : null;
  if (style) {
    style.textContent = rules.join("");
    document.head.appendChild(style);
  }
  return () => {
    if (style) document.head.removeChild(style);
    if (screen.keep_on_top === "progress" && !stickyProgress) progress?.classList.remove(sticky);
    unpinned?.classList.add(sticky);
  };
}

function hasTransparentBackground(css: CSSStyleDeclaration): boolean {
  if (css.backgroundImage !== "none") return false;
  const color = css.backgroundColor;
  return color === "transparent" || /^rgba\([^)]*,\s*0(?:\.0+)?\)$/.test(color) || /\/\s*0(?:\.0+)?%?\)$/.test(color);
}

function clipped(el: HTMLElement, root: HTMLElement): boolean {
  for (let parent = el.parentElement; parent; parent = parent.parentElement) {
    const css = getComputedStyle(parent);
    if (needsFixedFallback([css.overflow, css.overflowX, css.overflowY])) return true;
    if (parent === root) break;
  }
  return false;
}

function roomAtTop(section: DOMRect, part: DOMRect): boolean {
  return part.height > 0 && section.top <= 0 && section.bottom >= part.height;
}

// Placement nudges use translate(x,y). Relative offsets preserve the slot's
// position and its contents without trapping a fixed descendant.
function releasePlacementTransforms(el: HTMLElement, root: HTMLElement, placements: Set<HTMLElement>): void {
  for (let parent = el.parentElement; parent && parent !== root; parent = parent.parentElement) {
    if (!parent.classList.contains("lg-el") || placements.has(parent)) continue;
    const transform = getComputedStyle(parent).transform;
    if (!transform || transform === "none") continue;
    const matrix = new DOMMatrixReadOnly(transform);
    if (!matrix.is2D || matrix.a !== 1 || matrix.b !== 0 || matrix.c !== 0 || matrix.d !== 1) continue;
    parent.style.setProperty("--lg-stick-x", matrix.e + "px");
    parent.style.setProperty("--lg-stick-y", matrix.f + "px");
    parent.setAttribute("data-lg-stick-placement", "");
    placements.add(parent);
  }
}

// Order 211: "stuck right now" for bars whose look asks for it (looks-css/stuck-now.ts writes the variable).
const wantsStuck = (el: HTMLElement) => !!getComputedStyle(el).getPropertyValue?.("--lg-look-stuck").trim();
// A native sticky bar is held once the page has moved and the bar stands at the top.
const heldAtTop = (el: HTMLElement) => window.scrollY > 0 && el.getBoundingClientRect().top <= 0.5;

// The frame's progress row is one element for all screens. A screen may take its sticky class away and give it back.
let stuckRow: HTMLElement | undefined;
function checkRow(): void {
  stuckRow?.toggleAttribute("data-lg-stick-now", stuckRow.classList.contains("lg-frame-progress--sticky") && heldAtTop(stuckRow));
}
function watchRow(root: HTMLElement): void {
  const row = stuckRow ? null : root.closest("#lg-funnel-root")?.querySelector<HTMLElement>(".lg-frame-progress--sticky");
  if (row && wantsStuck(row)) {
    stuckRow = row;
    window.addEventListener("scroll", checkRow, { passive: true });
    window.addEventListener("resize", checkRow);
  }
  checkRow();
}

function visit(root: HTMLElement, parts: HTMLElement[], timer?: HTMLElement | null): () => void {
  const timerStyle = timer ? installStyle(true) : undefined;
  const waitingTimer = timer?.hasAttribute("data-lg-stick-wait") ? timer : null;
  waitingTimer?.removeAttribute("data-lg-stick-wait");
  const page = root.closest<HTMLElement>("#lg-funnel-root");
  const edges = ["top", "bottom"] as const;
  const fixed: Record<Edge, HTMLElement[]> = { top: [], bottom: [] };
  // A nested sticky part can reach its parent's end before the section ends.
  // Keep its native clamp point so scrolling back restores it to that parent.
  const nested = new Map<HTMLElement, number | undefined>();
  const placements = new Set<HTMLElement>();
  const original = { top: root.style.paddingTop, bottom: root.style.paddingBottom };
  const priority = { top: root.style.getPropertyPriority("padding-top"), bottom: root.style.getPropertyPriority("padding-bottom") };
  const base = { top: 0, bottom: 0 };
  // L6a-28: the room this visit added at each edge, parts that slid in, parts that hide at the end.
  const added = { top: 0, bottom: 0 };
  const arrived = new Set<HTMLElement>();
  const hiding = parts.filter(el => el.hasAttribute("data-lg-stick-hide"));
  const leaving = new Map<HTMLElement, () => void>();
  let active = true;
  const stuck = parts.filter(wantsStuck);
  const delayed = parts.filter(el => el !== timer && el.dataset.lgStick === "bottom_after_first");
  const first = delayed.length ? root.querySelector("[data-component-type],[data-lg-dyn]") : null;
  // "The first part" is the first one the visitor can see. A part hidden by
  // its show rule (or left empty) has no box and can never scroll away.
  function firstGone(): boolean {
    for (const part of Array.from(root.querySelectorAll<HTMLElement>("[data-component-type],[data-lg-dyn]"))) {
      if (part.closest('[data-lg-stick="bottom_after_first"]')) continue;
      const bounds = part.getBoundingClientRect();
      if (bounds.height > 0) return bounds.bottom <= 0;
    }
    return false;
  }
  let pastFirst = false;

  function reservePageEnd(room: number) {
    const value = room ? String(room) : null;
    if (!page || root.getAttribute("data-lg-stick-room") === value) return;
    if (value === null) root.removeAttribute("data-lg-stick-room");
    else root.setAttribute("data-lg-stick-room", value);
    // A page can show several sections. Leaving one must keep enough room
    // for any bottom stack still on screen.
    const rooms = Array.from(page.querySelectorAll<HTMLElement>("[data-lg-stick-room]"), el => Number(el.dataset.lgStickRoom));
    if (rooms.length) page.style.setProperty("--lg-stick-room", Math.max(...rooms) + "px");
    else page.style.removeProperty("--lg-stick-room");
  }

  function reset() {
    for (const edge of edges) root.style.setProperty("padding-" + edge, original[edge], priority[edge]);
    for (const parent of placements) {
      parent.removeAttribute("data-lg-stick-placement");
      parent.style.removeProperty("--lg-stick-x");
      parent.style.removeProperty("--lg-stick-y");
    }
    placements.clear();
    for (const el of parts) {
      el.removeAttribute("data-lg-stick-active");
      el.removeAttribute("data-lg-stick-fixed");
      el.removeAttribute("data-lg-stick-surface");
      el.style.removeProperty("--lg-stick-pad");
      el.style.removeProperty("--lg-stick-left");
      el.style.removeProperty("--lg-stick-width");
      el.style.removeProperty("--lg-stick-offset");
    }
    for (const el of stuck) el.removeAttribute("data-lg-stick-now");
  }

  function checkStuck() {
    if (!active || root.hidden) return;
    for (const el of stuck) {
      const footer = el.closest("[data-lg-pin-footer]");
      el.toggleAttribute("data-lg-stick-now", el.hasAttribute("data-lg-stick-fixed") ||
        (!!footer && footer.getBoundingClientRect().bottom >= window.innerHeight - (parseFloat(getComputedStyle(footer).bottom) || 0) - 1) ||
        (el.hasAttribute("data-lg-stick-active") && heldAtTop(el)));
    }
  }

  function layout() {
    if (!active || root.hidden) return;
    const rect = root.getBoundingClientRect();
    root.style.setProperty("--lg-stick-left", rect.left + "px");
    root.style.setProperty("--lg-stick-width", rect.width + "px");
    for (const edge of edges) {
      let height = 0;
      // L6a-28: an overlaying part (Leave room off) or one hidden at the end reserves no room.
      let room = 0;
      let fadeHeight = 0;
      for (const el of fixed[edge]) {
        el.style.setProperty("--lg-stick-offset", height + "px");
        // A scale effect or a loop changes the painted rectangle, never the room in the stack.
        const size = /-(scale|grow)/.test(el.getAttribute(motionAttr) ?? "") || el.getAttribute("data-lg-motion") === "in" || el.hasAttribute("data-lg-loop") ? el.offsetHeight : el.getBoundingClientRect().height;
        height += size;
        if (el.hasAttribute("data-lg-pin-fade") && !el.hasAttribute("data-lg-stick-hidden") && size) {
          fadeHeight = size + (parseFloat(getComputedStyle(el).bottom) || 0);
        }
        if (!el.hasAttribute("data-lg-stick-overlay") && !el.hasAttribute("data-lg-stick-hidden") &&
            !(edge === "top" && el.hasAttribute("data-lg-stick-arrive") && el.querySelector("[data-lg-timer]"))) room += size;
      }
      if (edge === "bottom") {
        if (fadeHeight) root.style.setProperty("--lg-fade-height", fadeHeight + "px");
        else root.style.removeProperty("--lg-fade-height");
        // The outermost part's resolved inset includes the safe area once
        // for the whole stack, independently of the part's own padding.
        if (room) room += parseFloat(getComputedStyle(fixed.bottom[0]!).bottom) || 0;
        reservePageEnd(room);
      }
      added[edge] = room;
      root.style.setProperty("padding-" + edge, room ? base[edge] + room + "px" : original[edge], priority[edge]);
    }
  }

  function atEnd() {
    return root.getBoundingClientRect().bottom - added.bottom <= window.innerHeight + 1;
  }

  // Keep the pin's room until its exit finishes. Scrolling back or leaving
  // the screen cancels the exit without ever applying the hidden state.
  function startExit(el: HTMLElement): boolean {
    const motion = stickMotion(el, "out", el.getAttribute("data-lg-stick-active") === "top" ? "top" : "bottom");
    if (motion || el.hasAttribute(motionAttr)) clearArrival(el);
    if (!motion) return false;
    el.setAttribute(motionAttr, motion.name);
    const finish = () => {
      cancel();
      if (!active || root.hidden || !el.hasAttribute("data-lg-stick-active") || !atEnd()) return;
      el.setAttribute("data-lg-stick-hidden", "");
      layout();
    };
    const timeout = setTimeout(finish, motion.ms);
    const cancel = () => {
      clearTimeout(timeout);
      motion.reduced?.removeEventListener?.("change", finish);
      leaving.delete(el);
      el.removeAttribute(motionAttr);
    };
    motion.reduced?.addEventListener?.("change", finish);
    leaving.set(el, cancel);
    return true;
  }

  // L6a-28 K6a-33: hidden while the bottom of the screen's content is in view.
  function checkEnd() {
    if (!active || root.hidden) return;
    const endVisible = atEnd();
    let changed = false;
    for (const el of hiding) {
      const hide = endVisible && el.hasAttribute("data-lg-stick-active");
      const cancel = leaving.get(el);
      if (cancel) {
        if (!hide) cancel();
        continue;
      }
      if (el.hasAttribute("data-lg-stick-hidden") === hide) continue;
      if (hide && startExit(el)) continue;
      el.toggleAttribute("data-lg-stick-hidden", hide);
      changed = true;
    }
    if (changed) layout();
  }

  function checkNested() {
    if (!active || root.hidden) return;
    if (delayed.length && firstGone() !== pastFirst) {
      configure();
      return;
    }
    const section = root.getBoundingClientRect();
    for (const [el, clampAt] of nested) {
      const rect = el.getBoundingClientRect();
      const room = roomAtTop(section, rect);
      if (clampAt === undefined ? room && rect.top < 0 : !room || window.scrollY <= clampAt) {
        configure();
        return;
      }
    }
  }

  function configure() {
    if (!active) return;
    // Read the theme without our additions. This also picks up media queries
    // when a desktop visit changes to phone width (or back).
    reset();
    fixed.top.length = fixed.bottom.length = 0;
    nested.clear();
    if (root.hidden) {
      for (const cancel of leaving.values()) cancel();
      reservePageEnd(0);
      window.removeEventListener("scroll", checkNested);
      if (hiding.length) window.removeEventListener("scroll", checkEnd);
      return;
    }
    pastFirst = firstGone();
    for (const el of delayed) el.toggleAttribute("data-lg-stick-wait", !pastFirst);
    const sectionStyle = getComputedStyle(root);
    base.top = parseFloat(sectionStyle.paddingTop);
    base.bottom = parseFloat(sectionStyle.paddingBottom);
    const section = root.getBoundingClientRect();
    for (const el of parts) {
      if (el.hasAttribute("data-lg-stick-wait") || el.closest(inactive)) continue;
      const edge: Edge = el === timer || el.dataset.lgStick === "top" ? "top" : "bottom";
      const css = getComputedStyle(el);
      // L6a-29 K6a-19: a stored See-through background stays see-through when stuck.
      if (hasTransparentBackground(css) && !el.hasAttribute("data-lg-stick-see-through")) el.setAttribute("data-lg-stick-surface", "");
      el.setAttribute("data-lg-stick-active", edge);
      if (edge === "bottom" && el.getAttribute("data-lg-pin") === "bottom" && el.classList.contains("lg-continue") &&
          !el.hasAttribute("data-lg-stick-overlay") && el.closest(".lg-question-card,.lg-continue-slot")?.matches?.(".lg-question-card,.lg-continue-slot")) {
        // Keep the footer in the card's flow. Its measured width and bottom
        // inset also define the fade, including when the viewport changes.
        let footer = el.parentElement!;
        if (!footer.hasAttribute("data-lg-pin-footer")) {
          if (!footer.matches(".lg-continue-slot,.lg-el")) {
            footer = document.createElement("div");
            el.before(footer);
            footer.appendChild(el);
          }
          footer.setAttribute("data-lg-pin-footer", "");
        }
        for (const key of ["--lg-pin-inset", "--lg-pin-bottom", "--lg-pin-max"]) {
          footer.style.setProperty(key, css.getPropertyValue(key));
        }
        continue;
      }
      const slidingTimer = edge === "top" && el.hasAttribute("data-lg-stick-arrive") && !!el.querySelector("[data-lg-timer]");
      if (edge === "top" && !slidingTimer && !clipped(el, root)) {
        const parent = el.parentElement;
        if (parent === root || (parent?.classList.contains("lg-question-card") && parent.parentElement === root)) continue;
        const rect = el.getBoundingClientRect();
        const clampAt = roomAtTop(section, rect) && rect.top < 0 ? window.scrollY + rect.top : undefined;
        nested.set(el, clampAt);
        if (clampAt === undefined) continue;
      }
      if (el.querySelector("[data-lg-timer]")) {
        const normal = el.getBoundingClientRect();
        el.style.setProperty("--lg-stick-left", normal.left + "px");
        el.style.setProperty("--lg-stick-width", normal.width + "px");
      }
      const padding = edge === "top" ? css.paddingTop : css.paddingBottom;
      el.style.setProperty("--lg-stick-pad", padding);
      el.setAttribute("data-lg-stick-fixed", edge);
      fixed[edge].push(el);
      releasePlacementTransforms(el, root, placements);
    }
    // The last authored bottom part is nearest the viewport edge.
    fixed.bottom.reverse();
    // L6a-28 K6a-32: Slides in, once per screen visit, when the part is first fixed to its edge.
    for (const edge of edges) {
      for (const el of fixed[edge]) {
        if (arrived.has(el) || leaving.has(el) || !el.hasAttribute("data-lg-stick-arrive")) continue;
        arrived.add(el);
        const motion = stickMotion(el, "in", edge);
        if (motion === undefined) {
          // Without its animation (arriveCss) the arrival would never end, and the part's loop never start.
          if (window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches) continue;
          // Legacy Slides in ends on the first animationend, including a child's, but not that of its own Shine (a pseudo-element).
          el.setAttribute("data-lg-stick-arriving", edge);
          el.addEventListener("animationend", function end(event) {
            if (event.target === el && event.pseudoElement) return;
            el.removeEventListener("animationend", end);
            el.removeAttribute("data-lg-stick-arriving");
          });
          continue;
        }
        if (!motion) continue;
        el.setAttribute(motionAttr, motion.name);
        el.setAttribute("data-lg-stick-arriving", edge);
        el.addEventListener("animationend", onArrivalEnd);
        el.addEventListener("animationcancel", onArrivalEnd);
      }
    }
    layout();
    checkStuck();
    if (nested.size || first) window.addEventListener("scroll", checkNested, { passive: true });
    else window.removeEventListener("scroll", checkNested);
    if (hiding.length) {
      window.addEventListener("scroll", checkEnd, { passive: true });
      checkEnd();
    }
  }

  const observer = new ResizeObserver(() => { if (first) checkNested(); layout(); });
  if (first) observer.observe(first);
  for (const el of parts) observer.observe(el, { box: "border-box" });
  observer.observe(root);
  // Inactive slides and waiting reveals can keep their full size. Their
  // eligibility changes independently of any ResizeObserver notification.
  const visibility = new MutationObserver(() => {
    if (parts.some(el => el.hasAttribute("data-lg-stick-active") !== (!el.hasAttribute("data-lg-stick-wait") && el.closest(inactive) === null))) configure();
  });
  const attributeFilter = ["hidden", "inert", "aria-hidden", "data-lg-reveal", "data-lg-dyn-over", "data-lg-limit-empty", "data-lg-motion"];
  visibility.observe(root, { attributes: true, subtree: true, attributeFilter });
  for (let parent = root.parentElement; parent; parent = parent.parentElement) {
    visibility.observe(parent, { attributes: true, attributeFilter });
  }
  window.addEventListener("resize", configure);
  if (stuck.length) window.addEventListener("scroll", checkStuck, { passive: true });
  if (!root.hidden) configure();
  // A screen may still be hidden at enter. On the first visible section,
  // later packs can also wrap a part in a clipped fold during the same boot.
  const frame = requestAnimationFrame(configure);
  return () => {
    active = false;
    cancelAnimationFrame(frame);
    observer.disconnect();
    visibility.disconnect();
    window.removeEventListener("resize", configure);
    window.removeEventListener("scroll", checkNested);
    if (hiding.length) window.removeEventListener("scroll", checkEnd);
    if (stuck.length) window.removeEventListener("scroll", checkStuck);
    for (const el of parts) {
      leaving.get(el)?.();
      if (el.hasAttribute(motionAttr)) clearArrival(el);
      else el.removeAttribute("data-lg-stick-arriving");
      el.removeAttribute("data-lg-stick-hidden");
    }
    reset();
    reservePageEnd(0);
    for (const el of delayed) el.setAttribute("data-lg-stick-wait", "");
    waitingTimer?.setAttribute("data-lg-stick-wait", "");
    timerStyle?.remove();
    root.style.removeProperty("--lg-stick-left");
    root.style.removeProperty("--lg-stick-width");
    root.style.removeProperty("--lg-fade-height");
  };
}

export const stickHooks: Partial<LgDynHooks> = {
  boot(engine) {
    const config = engine.config as typeof engine.config & { dyn?: { quote?: { flow?: ScreenFlow } } };
    const settings = config.dyn?.quote?.flow;
    flow = settings?.stick_pack && settings.screens ? { screens: settings.screens, current: engine.current } : undefined;
  },
  decorateComponent(comp: StickComponent, el) {
    const edge = comp.dyn?.stick?.to;
    if (edge !== "top" && edge !== "bottom" && edge !== "bottom_after_first") return;
    installStyle();
    el.dataset.lgStick = edge;
    if (comp.props?.background === "transparent") el.setAttribute("data-lg-stick-see-through", "");
    // L6a-28 K6a-31 / K6a-32 / K6a-33, only when stored.
    const stick = comp.dyn!.stick!;
    if (stick.leave_room === false) el.setAttribute("data-lg-stick-overlay", "");
    if (stick.arrives === "slides") {
      el.setAttribute("data-lg-stick-arrive", "");
      addCss(arriveCss);
    }
    if (stick.hide === "scrolls_end") {
      el.setAttribute("data-lg-stick-hide", "");
      addCss(hideCss);
    }
    if (edge === "bottom_after_first") el.setAttribute("data-lg-stick-wait", "");
  },
  screenEnter(index, section, root) {
    visits.get(index)?.();
    let timer: HTMLElement | null = null;
    if (flow?.current() === index) {
      // Several sections can share a page. Only its anchor owns the frame, and Back
      // can enter that anchor before the previous section receives screenLeave.
      frameVisit?.leave();
      frameVisit = undefined;
      const screen = flow.screens.find(row => row.section === section.section_public_id);
      if (screen?.background || screen?.keep_on_top) {
        frameVisit = { index, leave: applyScreenFrame(screen, root) };
        if (screen.keep_on_top === "timer_bar") timer = root.querySelector('[data-lg-dyn="Timer"],[data-component-type="Timer"]');
      }
    }
    watchRow(root);
    const parts = Array.from(root.querySelectorAll<HTMLElement>("[data-lg-stick]"));
    if (timer && !parts.includes(timer)) parts.unshift(timer);
    if (parts.length) visits.set(index, visit(root, parts, timer));
    else visits.delete(index);
  },
  screenLeave(index) {
    if (frameVisit?.index === index) {
      frameVisit.leave();
      frameVisit = undefined;
    }
    visits.get(index)?.();
    visits.delete(index);
  },
};
