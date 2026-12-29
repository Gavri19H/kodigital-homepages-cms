import { funnelColourCss, ownColourHex, ownColourInk, type FunnelColour } from "../../../designs/colour";
import type { LgComponentConfig } from "../../../runtime/state";
import type { LgDynHooks, LgDynRuntime } from "../../client/hooks";
import { EVENT_SLIDES_FINISHED } from "../../shared/actions";
import { finishDelayMs, nextIndex, pausesWhileTouched, slideDelayMs, swipeDirection } from "./slides-core";

declare const window: Window & { __LG_DYN__: LgDynRuntime };

// The server projects only validated slide options into the browser config.
interface SlideOptions {
  mode: string;
  nav?: "tabs" | "dots" | "arrows" | "swipe" | "dashes";
  tab_track_colour?: FunnelColour;
  tab_border?: "none";
  fade_rise_px?: number;
  peek?: boolean;
  autoplay_s?: number;
  labels?: string[];
  continue_through?: boolean;
  last_label?: string;
  times?: number[];
  transition?: "fade" | "up" | "across";
  transition_s?: number;
  scroll_s?: number;
  start_s?: number;
  space_between_slides?: "small" | "medium" | "large";
  dot_tab_colour?: string;
  pause_while_touched?: true;
}
type SlideComponent = LgComponentConfig & { dyn_id?: string; dyn?: { show_as?: SlideOptions } };

interface Deck {
  enter(): void;
  leave(): void;
  holdContinue(): boolean;
}
const decks = new WeakMap<HTMLElement, Deck>();
const entered = new Map<number, Deck[]>();

function installStyle(id = "lg-l3-slides", css = slideCss): void {
  if (document.getElementById(id)) return;
  const style = document.createElement("style");
  style.id = id;
  style.textContent = css;
  document.head.appendChild(style);
}

// R3 N-6: continuous scroll rules load only with a scrolling container.
const marqueeCss = `[data-lg-show-as=marquee]:not([hidden]){display:block;overflow:hidden;min-width:0;container-type:inline-size}
[data-lg-marquee]{display:flex;width:max-content;animation:lg-l3-marquee linear infinite}
[data-lg-marquee]>*{flex:0 0 85cqi;max-width:none!important;min-width:0;box-sizing:border-box;margin:0;margin-inline-end:var(--lg-space-sm,.75rem)}
@keyframes lg-l3-marquee{to{transform:translateX(-50%)}}
@media (prefers-reduced-motion:reduce){[data-lg-marquee]{animation:none}[data-lg-show-as=marquee]:not([hidden]){overflow-x:auto}}`;

const slideCss = `
[data-lg-show-as="slides"]:not([hidden]){display:block;min-width:0}
[data-lg-slide-track]{display:grid;grid-template-columns:minmax(0,1fr);min-width:0;touch-action:pan-y pinch-zoom}
[data-lg-slide-track="stack"]>[data-lg-slide]{grid-area:1/1;min-width:0}
[data-lg-slide-track="stack"]>[aria-hidden="true"]{visibility:hidden;opacity:0}
[data-lg-slide-track="stack"]:not([data-lg-motion-reduced]):not([data-lg-slide-change])>[data-lg-slide-active]{animation:lg-dyn-enter var(--lg-dyn-motion-ms) var(--lg-dyn-motion-ease) both}
[data-lg-slide-change]>[data-lg-slide]{--lg-slide-d:var(--lg-slide-change-ms,var(--lg-dyn-motion-ms,.3s));transition:opacity var(--lg-slide-d) var(--lg-dyn-motion-ease,ease-out),transform var(--lg-slide-d) var(--lg-dyn-motion-ease,ease-out),visibility 0s var(--lg-slide-d)}
[data-lg-slide-change]>[data-lg-slide-active]{transition-delay:0s}
[data-lg-slide-change="fade"]>[data-lg-slide-active]{transition-delay:var(--lg-slide-d),0s,0s}
[data-lg-slide-rise]:not([data-lg-motion-reduced]):not([data-lg-slide-still])>[data-lg-slide-active]{transition-delay:0s;animation:lg-slide-rise var(--lg-slide-d) var(--lg-dyn-motion-ease,ease-out)}
@keyframes lg-slide-rise{from{transform:translateY(var(--lg-slide-rise))}to{transform:none}}
[data-lg-slide-waiting]{visibility:hidden}
[data-lg-slide-change="up"]>[data-lg-slide]{transform:translateY(-2rem) scale(.95)}
[data-lg-slide-change="up"]>[data-lg-slide-next]{transform:translateY(2rem) scale(.95)}
[data-lg-slide-change="up"]>[data-lg-slide-active]{transform:none}
[data-lg-motion-reduced]>[data-lg-slide],[data-lg-slide-still]>[data-lg-slide]{transition:none}
[data-lg-slide-track=peek]{display:flex;gap:2%;overflow-x:auto;scroll-snap-type:x mandatory;overscroll-behavior-x:contain;scrollbar-width:none}
[data-lg-slide-track=peek]::-webkit-scrollbar{display:none}
[data-lg-slide-track=peek]>[data-lg-slide]{flex:0 0 85%;min-width:0;max-width:none!important;box-sizing:border-box;scroll-snap-align:start;margin-inline:0}
[data-lg-slide-track=peek]::after{content:"";flex:0 0 13%}
[data-lg-slide-nav]{display:flex;align-items:center;justify-content:center;gap:.25em;margin-block-start:.5em}
[data-lg-slide-nav] button{border:0;background:none;color:inherit;font:inherit;cursor:pointer}
[data-lg-slide-nav="tabs"]{border-radius:var(--lg-radius-full,999px);background:var(--lg-dyn-ink-wash,var(--lg-dyn-role-card_background,var(--lg-card)));border:1px solid var(--lg-dyn-ink-on-wash,var(--lg-dyn-role-border,var(--lg-border)));padding:.2em;margin:0 0 .5em}
[data-lg-slide-nav=tabs] button{flex:1 1 0;min-width:0;overflow-wrap:anywhere;border-radius:inherit;padding:.4em .25em;color:var(--lg-dyn-ink-on-wash,inherit)}
[data-lg-slide-nav=tabs] [aria-selected=true]{background:var(--lg-dyn-role-brand_primary, #1b3a5c);color:var(--lg-dyn-ink-on-brand_primary,var(--lg-dyn-role-button_primary_text, #fff))}
[data-lg-slide-dot]{padding:.5em .15em}
[data-lg-slide-dot]::after{content:"";display:block;width:.5em;height:.5em;border-radius:var(--lg-radius-full,999px);background:var(--lg-dyn-ink-on-page_background,var(--lg-dyn-role-border, #d8dde6))}
[data-lg-slide-dot][aria-current=true]::after{width:1.25em;background:var(--lg-dyn-ink-on-page_background,var(--lg-dyn-role-brand_primary, #1b3a5c))}
[data-lg-slide-nav=dashes] [data-lg-slide-dot]::after{width:1.5em;height:.375em;background:var(--lg-dyn-role-border,#d8dde6)}
[data-lg-slide-nav=dashes] [data-lg-slide-filled]::after{background:var(--lg-slide-colour,var(--lg-dyn-role-brand_primary,#1b3a5c))}
[data-lg-slide-nav=arrows] button{padding:.3em .75em;color:var(--lg-dyn-ink-on-page_background,var(--lg-dyn-role-brand_primary, #1b3a5c))}
[data-lg-slide-nav=arrows] button:disabled{opacity:.45;cursor:default}`;

// L6a-27: rules for Space between slides, Dot and tab colour and Slide across,
// installed only when a deck uses one of them (other decks keep today's sheet).
const lookCss = `[data-lg-slide-track=peek][data-lg-slide-gap]{gap:var(--lg-slide-gap)}
[data-lg-slide-colour]>[data-lg-slide-nav=tabs] [aria-selected=true]{background:var(--lg-slide-colour);color:var(--lg-slide-colour-ink)}
[data-lg-slide-colour]>[data-lg-slide-nav] [data-lg-slide-dot][aria-current=true]::after{background:var(--lg-slide-colour)}
[data-lg-slide-colour]>[data-lg-slide-nav=arrows] button{color:var(--lg-slide-colour)}
[data-lg-slide-change="across"]{overflow:hidden}
[data-lg-slide-change="across"]>[aria-hidden="true"]{opacity:1}
[data-lg-slide-change="across"]>[data-lg-slide]{transform:translateX(calc(-100% - var(--lg-slide-gap,0px)))}
[data-lg-slide-change="across"]>[data-lg-slide-next]{transform:translateX(calc(100% + var(--lg-slide-gap,0px)))}
[data-lg-slide-change="across"][data-lg-slide-rtl]>[data-lg-slide]{transform:translateX(calc(100% + var(--lg-slide-gap,0px)))}
[data-lg-slide-change="across"][data-lg-slide-rtl]>[data-lg-slide-next]{transform:translateX(calc(-100% - var(--lg-slide-gap,0px)))}
[data-lg-slide-change="across"]>[data-lg-slide-active]{transform:none}`;
const spaces = { small: "sm", medium: "md", large: "lg" };

function createDeck(el: HTMLElement, options: SlideOptions, part: string): Deck {
  const items = Array.from(el.children);
  const count = items.length;
  const track = document.createElement("div");
  const peek = options.peek === true;
  const nav = options.nav ?? "dots";
  // Only Reviews can opt into the initial wait with peek. Other peeking decks keep native scrolling.
  const phased = peek && !!options.start_s;
  track.dataset.lgSlideTrack = peek ? "peek" : "stack";
  if (options.transition && !peek) {
    track.dataset.lgSlideChange = options.transition;
    if (options.transition_s) track.setAttribute("style", "--lg-slide-change-ms:" + options.transition_s * 1000 + "ms");
    if (options.transition === "fade" && options.fade_rise_px !== undefined) {
      track.setAttribute("data-lg-slide-rise", "");
      track.style.setProperty("--lg-slide-rise", options.fade_rise_px + "px");
    }
  }
  el.dataset.lgShowAs = "slides";
  el.appendChild(track);
  for (const item of items) {
    item.setAttribute("data-lg-slide", "");
    track.appendChild(item);
  }

  let index = 0;
  let destination = 0;
  let visiting = false;
  let visible = false;
  let observer: MutationObserver | undefined;
  let finished = false;
  let timer: number | undefined;
  let scrollTimer: number | undefined;
  let visitorScroll = false;
  let pointer: PointerEvent | undefined;
  let swiped = false;
  // R5: no slide shows until the picked wait has passed on this visit.
  let waiting = false;
  // L6a-27 K6a-24: held while a pointer is down on the deck or keyboard focus is inside it.
  let held = false;
  const restoreLabels: (() => void)[] = [];
  const buttons: HTMLButtonElement[] = [];
  const rtl = window.getComputedStyle(track).direction === "rtl";
  const { space_between_slides: space, dot_tab_colour: colour } = options;
  if (space || colour || options.transition === "across") {
    installStyle("lg-l3-slides-look", lookCss);
    if (space) {
      track.setAttribute("data-lg-slide-gap", "");
      track.style.setProperty("--lg-slide-gap", `var(--lg-space-${spaces[space]})`);
    }
    if (colour) {
      el.setAttribute("data-lg-slide-colour", "");
      el.style.setProperty("--lg-slide-colour", ownColourHex(colour) ?? `var(--lg-dyn-role-${colour})`);
      el.style.setProperty("--lg-slide-colour-ink", ownColourInk(colour) ?? `var(--lg-dyn-ink-on-${colour},var(--lg-dyn-role-button_primary_text, #fff))`);
    }
    if (rtl && options.transition === "across") track.setAttribute("data-lg-slide-rtl", "");
  }
  function reducedMotion(): boolean {
    return window.matchMedia("(prefers-reduced-motion: reduce)").matches &&
      window.getComputedStyle(el).getPropertyValue("--lg-dyn-motion-reduce").trim() !== "0";
  }

  function visibleNow(): boolean {
    return visiting && !el.closest("[hidden], [inert]");
  }

  function updateLabel(): void {
    const text = options.last_label;
    if (!text) return;
    if (index !== count - 1 || !visibleNow()) {
      restoreLabels.splice(0).forEach(restore => restore());
    } else if (!restoreLabels.length) {
      el.closest("[data-lg-section]")?.querySelectorAll("[data-lg-continue]").forEach(button => {
        const original = button.querySelector<HTMLElement>(".lg-btn-label");
        const replacement = document.createElement("span");
        replacement.className = "lg-btn-label";
        replacement.textContent = text;
        // The manual auto-advance fallback has bare label nodes. Keep them
        // alive so text variables can refresh even while the last label shows.
        const nodes = original ? [] : Array.from(button.childNodes);
        nodes.forEach(node => button.removeChild(node));
        if (original) original.hidden = true;
        button.appendChild(replacement);
        restoreLabels.push(() => {
          button.removeChild(replacement);
          if (original) original.hidden = false;
          nodes.forEach(node => button.appendChild(node));
        });
      });
    }
  }

  // R8 MINOR-2: at screen open the slides take their places at once; only a
  // change between slides moves (fade / leave upward).
  function paint(still = false): void {
    updateLabel();
    if (still) track.setAttribute("data-lg-slide-still", "");
    track.toggleAttribute("data-lg-motion-reduced", reducedMotion());
    if (phased) track.toggleAttribute("data-lg-slide-waiting", waiting);
    items.forEach((item, i) => {
      const active = !waiting && i === index;
      item.toggleAttribute("data-lg-slide-active", active);
      item.toggleAttribute("data-lg-slide-next", waiting || i > index);
      item.setAttribute("aria-hidden", String(!active));
      item.toggleAttribute("inert", !active);
    });
    buttons.forEach((button, i) => {
      if (nav === "arrows") button.disabled = i === 0 ? index === 0 : index === count - 1;
      else if (nav === "tabs") {
        button.setAttribute("aria-selected", String(i === index));
        button.tabIndex = i === index ? 0 : -1;
      } else if (nav === "dashes") {
        button.setAttribute("aria-current", String(!waiting && i === index));
        button.toggleAttribute("data-lg-slide-filled", !waiting && i <= index);
      } else button.setAttribute("aria-current", String(i === index));
    });
    if (!still) return;
    // Apply the places before the change rules come back.
    void window.getComputedStyle(track).opacity;
    track.removeAttribute("data-lg-slide-still");
  }

  function finish(): void {
    if (finished || !visibleNow()) return;
    finished = true;
    el.dispatchEvent(new CustomEvent(EVENT_SLIDES_FINISHED, { bubbles: true, detail: { part } }));
  }

  function schedule(): void {
    window.clearTimeout(timer);
    if (held || !visibleNow() || !count) return;
    if (waiting) {
      timer = window.setTimeout(() => show(index, false), finishDelayMs(options.start_s));
      return;
    }
    const delay = slideDelayMs(index, options.autoplay_s, options.times);
    if (index === count - 1) {
      if (!finished) {
        if (delay) timer = window.setTimeout(finish, delay);
        else finish();
      }
    } else if (delay) timer = window.setTimeout(() => move(index + 1, false), delay);
  }

  // Move the whole visible row, including the sliver of the next card. The interval runs
  // from the start of the change, independently of the duration of the animation.
  function animatePeek(offset = 0): void {
    if (!options.transition || reducedMotion()) return;
    const across = options.transition === "across";
    const transform = across ? `translateX(${offset}px)` : options.transition === "up" ? "translateY(2rem)" : "none";
    for (const item of items) {
      item.animate?.([{ transform, opacity: across && offset ? 1 : 0 }, { transform: "none", opacity: 1 }],
        { duration: (options.transition_s ?? 0.3) * 1000, easing: "ease-out" });
    }
  }

  function show(next: number, visitor: boolean): void {
    destination = next;
    if (index !== next || waiting) {
      const moved = index !== next;
      if (phased && waiting) animatePeek();
      waiting = false;
      index = next;
      paint();
      if (visitor && moved) window.__LG_DYN__.emit("slide_changed", { part, index });
    }
    schedule();
  }

  function distance(item: Element, edge: number): number {
    const bounds = item.getBoundingClientRect();
    return (rtl ? bounds.right : bounds.left) - edge;
  }

  function viewportEdge(): number {
    const bounds = track.getBoundingClientRect();
    return rtl ? bounds.right : bounds.left;
  }

  function clearTimers(): void {
    window.clearTimeout(timer);
    window.clearTimeout(scrollTimer);
    scrollTimer = undefined;
  }

  function syncVisibility(): void {
    const showing = visibleNow();
    if (showing === visible) return;
    visible = showing;
    updateLabel();
    clearTimers();
    pointer = undefined;
    visitorScroll = false;
    destination = index;
    if (showing) {
      const item = items[index];
      if (peek && item) {
        track.scrollTo({ left: track.scrollLeft + distance(item, viewportEdge()), behavior: "instant" });
      }
      schedule();
    }
  }

  // Smooth scrolls can pass several intermediate cards. Commit once, at the
  // actual snap position, including when a visitor interrupts a pending move.
  function settled(): void {
    if (!visibleNow() || scrollTimer === undefined) return;
    window.clearTimeout(scrollTimer);
    scrollTimer = undefined;
    const edge = viewportEdge();
    let nearest = 0;
    let shortest = Infinity;
    items.forEach((item, i) => {
      const offset = Math.abs(distance(item, edge));
      if (offset < shortest) { nearest = i; shortest = offset; }
    });
    const visitor = visitorScroll;
    visitorScroll = false;
    show(nearest, visitor);
  }

  function scrolling(): void {
    if (!visible || !visibleNow()) return;
    // A programmatic snap may post a scroll event after the new interval has begun.
    const current = items[index];
    if (phased && !visitorScroll && destination === index && current && Math.abs(distance(current, viewportEdge())) < 1) return;
    window.clearTimeout(timer);
    window.clearTimeout(scrollTimer);
    // Also handles browsers without scrollend.
    scrollTimer = window.setTimeout(settled, 120);
  }

  function move(next: number, visitor = true): void {
    const item = items[next];
    if (!visibleNow() || !item || (next === destination && !waiting)) return;
    if (!visible) syncVisibility();
    destination = next;
    if (peek) {
      const offset = distance(item, viewportEdge());
      if (phased && options.transition && !waiting) {
        clearTimers();
        visitorScroll = false;
        track.scrollTo({ left: track.scrollLeft + offset, behavior: "instant" });
        animatePeek(offset);
        show(next, visitor);
        return;
      }
      const smooth = Math.abs(offset) >= 1 && !reducedMotion();
      visitorScroll = visitor;
      scrolling();
      track.scrollTo({ left: track.scrollLeft + offset, behavior: smooth ? "smooth" : "instant" });
      if (!smooth) settled();
      return;
    }
    show(next, visitor);
  }

  function step(delta: number): void {
    move(nextIndex(destination, delta, count));
  }

  if (count && nav !== "swipe") {
    const bar = document.createElement("div");
    bar.dataset.lgSlideNav = nav;
    if (nav === "tabs") {
      if (options.tab_track_colour) bar.style.background = funnelColourCss(options.tab_track_colour);
      if (options.tab_border === "none") bar.style.border = "0";
      bar.setAttribute("role", "tablist");
      bar.setAttribute("aria-label", "Slides");
      el.insertBefore(bar, track);
    } else el.appendChild(bar);
    const length = nav === "arrows" ? 2 : count;
    for (let i = 0; i < length; i++) {
      const button = document.createElement("button");
      button.type = "button";
      if (nav === "arrows") {
        button.textContent = i === 0 ? "\u2039" : "\u203a";
        button.setAttribute("aria-label", i === 0 ? "Previous slide" : "Next slide");
        button.addEventListener("click", () => step(i === 0 ? -1 : 1));
      } else {
        if (nav === "tabs") {
          button.setAttribute("role", "tab");
          button.textContent = options.labels?.[i] || String(i + 1);
        } else {
          button.setAttribute("data-lg-slide-dot", "");
          button.setAttribute("aria-label", "Slide " + (i + 1));
        }
        button.addEventListener("click", () => move(i));
      }
      buttons.push(button);
      bar.appendChild(button);
    }
  }

  if (nav === "swipe") el.tabIndex = 0;
  el.addEventListener("keydown", event => {
    const target = event.target as Element;
    if (target !== el && target !== track && !(nav === "tabs" && buttons.includes(target as HTMLButtonElement))) return;
    let next: number;
    if (event.key === "Home") next = 0;
    else if (event.key === "End") next = count - 1;
    else if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
      next = nextIndex(destination, (event.key === "ArrowLeft") !== rtl ? -1 : 1, count);
    } else return;
    event.preventDefault();
    move(next);
    if (nav === "tabs") buttons[next]?.focus();
  });

  el.addEventListener("pointerdown", event => {
    const target = event.target as Element;
    swiped = false;
    if (event.button !== 0 || event.isPrimary === false || target.closest('[data-lg-show-as="slides"]') !== el ||
      target.closest('[data-lg-slide-nav], input, [role="slider"]')) return;
    if (peek && event.pointerType === "mouse" && !target.closest("textarea, [contenteditable]")) event.preventDefault();
    pointer = event;
    if (event.isTrusted) target.setPointerCapture(event.pointerId);
  });
  el.addEventListener("pointerup", event => {
    if (!pointer || pointer.pointerId !== event.pointerId) return;
    const direction = swipeDirection(event.clientX - pointer.clientX, event.clientY - pointer.clientY);
    pointer = undefined;
    if (direction) {
      swiped = true;
      step(rtl ? -direction : direction);
    }
  });
  el.addEventListener("pointercancel", () => { pointer = undefined; });
  if (pausesWhileTouched(options)) {
    let touching = false;
    let focused = false;
    const sync = () => {
      const was = held;
      held = touching || focused;
      if (held) window.clearTimeout(timer);
      // On release the current slide's time starts again.
      else if (was) schedule();
    };
    el.addEventListener("pointerdown", () => { touching = true; sync(); });
    for (const type of ["pointerup", "pointercancel"]) el.addEventListener(type, () => { touching = false; sync(); });
    el.addEventListener("focusin", event => {
      // Keyboard focus only: a tapped dot keeps auto-play going after release.
      const target = event.target as Element;
      let keyboard = true;
      try { keyboard = typeof target.matches !== "function" || target.matches(":focus-visible"); } catch { /* older browsers */ }
      if (keyboard) { focused = true; sync(); }
    });
    el.addEventListener("focusout", event => {
      if (!el.contains((event as FocusEvent).relatedTarget as Node | null)) { focused = false; sync(); }
    });
  }
  track.addEventListener("dragstart", event => {
    if (pointer && (event.target as Element).closest("img, a")) event.preventDefault();
  });
  el.addEventListener("click", event => {
    if (swiped && event.detail) {
      event.preventDefault();
      event.stopPropagation();
      swiped = false;
    }
  }, true);

  if (peek) {
    track.addEventListener("wheel", event => {
      if (event.deltaX || event.shiftKey) visitorScroll = true;
    }, { passive: true });
    track.addEventListener("keydown", event => {
      if (!event.defaultPrevented) visitorScroll = true;
    });
    track.addEventListener("scroll", scrolling, { passive: true });
    track.addEventListener("scrollend", () => {
      // An interrupted smooth scroll can report its end just after the next
      // command starts. Let the scroll fallback settle an interrupted target.
      const target = items[destination];
      if (target && (destination === index || Math.abs(distance(target, viewportEdge())) < 1)) settled();
    });
  }
  paint(true);

  return {
    enter() {
      visiting = true;
      visible = false;
      finished = false;
      index = destination = 0;
      waiting = (options.start_s ?? 0) > 0;
      paint(true);
      // A conditional or an inactive outer slide can hide a deck within an
      // entered section. Only changes on its own ancestor chain affect it.
      observer = new MutationObserver(syncVisibility);
      for (let ancestor: Element | null = el; ancestor; ancestor = ancestor.parentElement) {
        observer.observe(ancestor, { attributes: true, attributeFilter: ["hidden", "inert"] });
      }
      // screenEnter runs before the engine unhides the section. Its other
      // listeners must also be attached before a one-card deck can finish.
      timer = window.setTimeout(syncVisibility, 0);
    },
    leave() {
      visiting = false;
      updateLabel();
      visible = false;
      observer?.disconnect();
      pointer = undefined;
      visitorScroll = false;
      clearTimers();
      if (peek) track.scrollTo({ left: 0, behavior: "instant" });
    },
    holdContinue() {
      if (!options.continue_through || !count || !visibleNow() ||
        (index === count - 1 && destination === index)) return false;
      step(1);
      return true;
    },
  };
}

// R3 N-6: continuous scroll. The items run right to left in a loop; a hidden,
// inert copy of them follows so the loop never shows a gap.
function marquee(el: HTMLElement, seconds: number): void {
  const track = document.createElement("div");
  track.setAttribute("data-lg-marquee", "");
  track.style.animationDuration = seconds + "s";
  const items = Array.from(el.children);
  for (const item of items) track.appendChild(item);
  for (const item of items) {
    const copy = item.cloneNode(true) as HTMLElement;
    copy.setAttribute("aria-hidden", "true");
    copy.setAttribute("inert", "");
    for (const named of [copy, ...Array.from(copy.querySelectorAll("[id]"))]) named.removeAttribute("id");
    track.appendChild(copy);
  }
  el.setAttribute("data-lg-show-as", "marquee");
  el.appendChild(track);
}

export const slidesHooks: Partial<LgDynHooks> = {
  decorateComponent(comp: SlideComponent, el) {
    const options = comp.dyn?.show_as;
    if (options?.mode !== "slides" || decks.has(el) || el.hasAttribute("data-lg-show-as")) return;
    if (options.scroll_s) {
      installStyle("lg-l3-marquee", marqueeCss);
      marquee(el, options.scroll_s);
      return;
    }
    installStyle();
    decks.set(el, createDeck(el, options, comp.dyn_id || comp.question_id));
  },
  screenEnter(index, _section, el) {
    if (entered.has(index)) return;
    const visible: Deck[] = [];
    el.querySelectorAll<HTMLElement>('[data-lg-show-as="slides"]').forEach(root => {
      const deck = decks.get(root);
      if (deck) visible.push(deck);
    });
    entered.set(index, visible);
    visible.forEach(deck => deck.enter());
  },
  screenLeave(index) {
    entered.get(index)?.forEach(deck => deck.leave());
    entered.delete(index);
  },
  beforeNext(index) {
    // The engine passes the page anchor even when several sections share
    // that screen. They enter and leave together.
    if (!entered.has(index)) return;
    for (const visible of entered.values()) {
      if (visible.some(deck => deck.holdContinue())) return false;
    }
  },
};
