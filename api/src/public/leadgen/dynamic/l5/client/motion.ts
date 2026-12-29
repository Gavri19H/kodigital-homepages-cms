import type { LgComponentConfig } from "../../../runtime/state";
import type { LgDynHooks, LgDynSection, LgDynSectionHost } from "../../client/hooks";
import { ANSWER_GAP } from "../../l2/shared/choice-look-css";
import { EVENT_PART_ENTER } from "../../shared/actions";
import { scheduleParts, type SchedulePart } from "./schedule";

type TurnOn = "pulse_once" | "glow";
type QuestionReveal = "slide_down" | "fade";
type Part = LgComponentConfig & {
  dyn_id?: string;
  dyn?: {
    motion?: {
      enter?: SchedulePart["enter"];
      start?: SchedulePart["start"];
      delay_s?: number;
      pulse_s?: number;
      loop?: "pulse" | "shine" | "float";
      turns?: "none" | TurnOn;
      hidden_question_appears?: "none" | QuestionReveal;
      line_draws?: "no" | "left" | "centre";
      picture_motion?: "none" | "slow_zoom";
    };
    count_up?: { seconds?: number };
    limit?: { reveal?: "one_by_one"; gap_s?: number; max?: number };
  };
};
type InitialPage = { anchor?: number; firstSection?: number; active: boolean };
type MotionSection = LgDynSection & { dyn?: { reveal?: { reveal: "one_by_one"; gap_s?: number } } };
type EntryLook = {
  enter?: Exclude<SchedulePart["enter"], "theme">;
  start?: SchedulePart["start"];
  direction?: string;
  distance?: string;
  durationMs?: number;
  delayMs?: number;
  staggerMs?: number;
  curve?: string;
  loop?: "none" | (typeof LOOPS)[number];
  loopMs?: number;
  untilTouch?: boolean;
  inTurn?: boolean;
  once?: boolean;
  onChange?: boolean;
  scaleFrom?: string;
  bounce?: number;
};
const LOOPS = ["pulse", "shine", "float", "zoom", "wiggle", "marquee", "glow"] as const;

// Part Fade changes only opacity. Follow theme inherits the theme's transform.
const enterFrom = {
  fade: "none", slide: "translateX(24px)", pop: "scale(.92)", grow: "scale(.5)", none: "none",
  fade_down: "translateY(-16px)",
  fade_up: "translateY(16px)", // Same starting transform as theme-motion.ts:22.
};
const stateAttribute = "data-lg-motion";
const screenAttribute = "data-lg-screen-in";
const loopAttribute = "data-lg-loop";
const loopTimeAttribute = "data-lg-loop-ms";
const turnAttribute = "data-lg-turn-on";
const turnBaseProperty = "--lg-dyn-turn-base";
const fromProperty = "--lg-dyn-motion-from";
const opacityProperty = "--lg-dyn-motion-from-opacity";
const durationProperty = "--lg-dyn-motion-ms";
const easeProperty = "--lg-dyn-motion-ease";
const threshold = 0.3;

let hosts = new WeakMap<Part, HTMLElement>();
const exiting = new WeakMap<HTMLElement, () => void>();
const visits = new Map<number, () => void>();
let currentPage: (() => number) | undefined;
let initialPage: InitialPage | undefined;

function sectionParts(section: LgDynSection): Part[] {
  return [...section.components, ...(section.lgGrids ?? [])];
}

// The registry only decorates parts with dyn. A theme look can also target a plain part.
function partHost(part: Part, root: HTMLElement): HTMLElement | null {
  const host = hosts.get(part);
  if (host) return host;
  const attr = part.dyn_id ? "data-lg-dyn-id" : "data-question-id";
  const el = root.querySelector<HTMLElement>(`[${attr}="${CSS.escape(part.dyn_id ?? part.question_id)}"]`);
  if (el) hosts.set(part, el);
  return el;
}

function entryLook(el: HTMLElement, part: Part): EntryLook | undefined {
  const style = getComputedStyle(el);
  const read = (name: string) => style.getPropertyValue("--lg-look-motion-in-" + name).trim();
  const milliseconds = (value: string) => /^\d+ms$/.test(value) ? parseFloat(value) : undefined;
  const type = read("type");
  const distance = read("distance");
  const durationMs = milliseconds(read("duration_ms"));
  const delayMs = milliseconds(read("delay_ms"));
  const staggerMs = milliseconds(read("stagger_ms"));
  const curve = read("curve");
  const trigger = read("start");
  const start = trigger === "show" || trigger === "delay" || trigger === "after_prev" || trigger === "scroll" ? trigger : undefined;
  const effect = style.getPropertyValue("--lg-look-motion-loop-effect").trim();
  const loop = effect === "none" ? effect : LOOPS.find(name => name === effect);
  const loopMs = milliseconds(style.getPropertyValue("--lg-look-motion-loop-duration_ms").trim());
  const repeat = style.getPropertyValue("--lg-look-motion-loop-repeat").trim();
  const untilTouch = repeat === "until_touch";
  const inTurn = style.getPropertyValue("--lg-look-motion-loop-in_turn").trim() === "true";
  // A v1 slide has a signed vertical distance. The older part Slide is horizontal.
  const enter = type === "slide" ? "fade_up" : type === "scale" ? "pop" :
    type === "fade" || type === "fade_up" || type === "fade_down" || type === "pop" || type === "grow" || type === "none" ? type : undefined;
  if (!enter && !start && trigger !== "change" && !distance && durationMs === undefined && delayMs === undefined &&
      staggerMs === undefined && !curve && (!loop || loop === "none") &&
      // "None", or a loop's time or end alone, is no movement: it goes with the loop the part has already.
      !((loop || loopMs !== undefined || untilTouch || inTurn) && (part.dyn?.motion?.loop ?? "none") !== "none")) return;
  return { enter, start, distance, direction: read("direction"), curve, durationMs, delayMs, staggerMs, loop, loopMs, untilTouch,
    once: repeat === "once", inTurn, onChange: trigger === "change", scaleFrom: read("scale_from"), bounce: Number(read("bounce")) };
}

// Feed the existing lg-dyn-enter keyframes for this visit only. A later visit can
// have a different computed look (including no look at all after a width change).
function translation(direction: string | undefined, distance: string | undefined, from: string, out: boolean) {
  const fallback = parseFloat(from.split("(")[1]!) || 0;
  const sign = out ? 1 : -1;
  const x = direction ? sign * (direction.includes("left") ? -1 : direction.includes("right") ? 1 : 0) : +from.startsWith("translateX");
  const y = direction ? sign * (direction.includes("up") ? -1 : direction.includes("down") ? 1 : 0) : Math.sign(fallback) * +from.startsWith("translateY");
  const size = (axis: number, unit: string) => distance === "own" ? axis * 100 + "%"
    : distance === "screen" ? axis * 100 + unit : axis * (distance ? parseFloat(distance) : Math.abs(fallback)) + "px";
  if (!direction && from.startsWith("translateY")) return "translateY(" + size(y, "vh") + ")";
  return "translate(" + size(x, "vw") + "," + size(y, "vh") + ")";
}

function applyEntryLook(el: HTMLElement, look: EntryLook, theme: CSSStyleDeclaration): () => void {
  const prior = new Map<string, string>();
  function set(key: string, value: string): void {
    prior.set(key, el.style.getPropertyValue(key));
    el.style.setProperty(key, value, "important");
  }
  const effect = look.enter;
  if (effect || look.distance || look.direction) {
    const from = effect ? enterFrom[effect] :
      (el.style.getPropertyValue(fromProperty) || theme.getPropertyValue(fromProperty)).trim();
    const axis = /^translate([XY])\(/.exec(from);
    if (axis && (look.distance || look.direction)) {
      set(fromProperty, translation(look.direction, look.distance, from, false));
    } else if (effect) set(fromProperty, effect === "pop" && look.scaleFrom ? "scale(" + look.scaleFrom + ")" : from);
    if (effect === "pop" && look.bounce) {
      set("--lg-pop-peak", "scale(" + (1 + look.bounce) + ")");
      el.setAttribute("data-lg-pop", "");
    }
  }
  if (effect) set(opacityProperty, effect === "none" ? "1" : "0");
  if (look.durationMs !== undefined) set(durationProperty, look.durationMs + "ms");
  if (look.curve) set(easeProperty, look.curve);
  if (look.staggerMs !== undefined && el.hasAttribute("data-l2-motion")) set(ANSWER_GAP, look.staggerMs + "ms");
  return () => {
    if (effect === "pop" && look.bounce) el.removeAttribute("data-lg-pop");
    for (const [key, value] of prior) {
      if (value) el.style.setProperty(key, value);
      else el.style.removeProperty(key);
    }
  };
}

function arm(el: HTMLElement, part: Part, start = part.dyn?.motion?.start): void {
  el.setAttribute(stateAttribute, "pending");
  // A scroll entrance must keep a box for IntersectionObserver even in a centred section.
  el.setAttribute("data-lg-motion-armed", start === "scroll" ? "scroll" : "");
}

function armSectionParts(section: LgDynSection, root: HTMLElement): Part[] {
  const parts = sectionParts(section);
  // The engine sets grids aside on boot. Reveal each group before the questions inside it.
  for (const grid of section.lgGrids ?? []) {
    const firstChild = grid.children?.[0];
    const index = firstChild ? parts.indexOf(firstChild) : -1;
    if (index >= 0) {
      parts.splice(parts.indexOf(grid), 1);
      parts.splice(index, 0, grid);
    }
  }
  return parts.filter(part => {
    const el = partHost(part, root);
    if (!el) return false;
    arm(el, part);
    return true;
  });
}

// Button turns and child reveals have their own triggers. Neither schedules
// an entrance on its host, even alongside an inactive picture choice.
function entryMotion(part: Part) {
  const motion = part.dyn?.motion;
  if (motion?.turns || motion?.picture_motion || motion?.hidden_question_appears) {
    const zooms = part.type === "ImageBlock" && motion.picture_motion === "slow_zoom";
    if (Object.keys(motion).every(key => key === "turns" || key === "hidden_question_appears" ||
      (key === "picture_motion" && !zooms))) return;
  }
  return motion;
}

function passesLimit(child: Element): boolean {
  if (child.hasAttribute("hidden")) return false;
  // L3's previous cap can still mask computed display until its next frame.
  if (child.hasAttribute("data-lg-dyn-over")) return (child as HTMLElement).style.display !== "none";
  return getComputedStyle(child).display !== "none";
}

function timing(part: Part, index: number, enterMs: number, sectionEnter?: "theme" | "none", look?: EntryLook) {
  const motion = entryMotion(part);
  const enter = look?.enter ?? motion?.enter;
  const input: SchedulePart = {
    id: part.dyn_id ?? part.question_id ?? `p${index}`,
    enter: enter && enter !== "theme" ? enter : sectionEnter ?? (motion || look ? "theme" : "none"),
    start: look?.start ?? motion?.start ?? "show",
    delay: look?.delayMs !== undefined ? look.delayMs / 1000 : look?.start === "show" ? 0 : motion?.delay_s ?? 0,
  };
  const durationMs = input.enter === "none" ? 0 : look?.durationMs ?? enterMs;
  const countUp = part.dyn?.count_up;
  if (countUp) input.countUp = countUp.seconds ?? 1.5;
  const limit = part.dyn?.limit;
  const el = hosts.get(part);
  const stagger = look?.staggerMs;
  let items: Element[] | undefined;
  if (el && (limit?.reveal === "one_by_one" || stagger !== undefined)) {
    const visible = Array.from(el.children).filter(passesLimit);
    let count = Math.min(visible.length, limit?.max ?? visible.length);
    if (stagger !== undefined && limit?.reveal !== "one_by_one") {
      // A nested part with its own entrance already belongs to the scheduler.
      items = visible.slice(0, count).filter(item => !item.hasAttribute(stateAttribute));
      count = items.length;
    }
    const gap = stagger !== undefined ? stagger / 1000 : limit?.gap_s ?? 0.4;
    input.reveal = count > 0 ? (count - 1) * gap + durationMs / 1000 : 0;
  }
  return { ...input, durationMs, look, items };
}

function leave(index: number): void {
  visits.get(index)?.();
  visits.delete(index);
}

function installPictureZoomStyle(): void {
  if (document.getElementById("lg-dyn-picture-zoom")) return;
  const style = document.createElement("style");
  style.setAttribute("id", "lg-dyn-picture-zoom");
  // The entry scheduler sets "done" after the entrance and restores "pending" on leave.
  const box = `[data-lg-picture-zoom][${stateAttribute}="done"]`;
  style.textContent = `@keyframes lg-dyn-picture-zoom{from{transform:scale(1)}to{transform:scale(1.08)}}
@media (prefers-reduced-motion: no-preference){
  ${box}{overflow:clip}
  ${box} :is(img,video){animation:lg-dyn-picture-zoom 12s linear forwards}
}`;
  document.head.appendChild(style);
}

// The looks' own loops. Each moves by a property no stored nudge uses (css-v2/placement.ts writes translate). Marquee takes the element
// through its own box: the cut follows the move, and the page (or its pop-up) keeps the part outside the box from widening it.
// For visitors who ask for less motion theme-motion.ts switches every [data-lg-loop] off.
// A pinned bar first slides in (l3/client/stick.ts), then loops. :where keeps these rules as light as its arrival and lighter than its exit.
function installLoopStyle(): void {
  if (document.getElementById("lg-dyn-look-loops")) return;
  const style = document.createElement("style");
  style.setAttribute("id", "lg-dyn-look-loops");
  const on = `[${loopAttribute}`, timed = `[${loopTimeAttribute}]`, there = ":where(:not([data-lg-stick-arriving]))";
  style.textContent = `@keyframes lg-dyn-zoom{50%{scale:1.08}}
@keyframes lg-look-glow{50%{box-shadow:0 0 16px 3px var(--lg-dyn-role-brand_primary,currentColor)}}
${on}=glow]${there}{animation:lg-look-glow 2s ease-in-out infinite}
@keyframes lg-dyn-wiggle{0%,60%,100%{rotate:0deg}10%,30%,50%{rotate:-3deg}20%,40%{rotate:3deg}}
@keyframes lg-dyn-marquee{from{transform:translateX(100%);clip-path:inset(0 100% 0 0)}50%{transform:none;clip-path:inset(0)}to{transform:translateX(-100%);clip-path:inset(0 0 0 100%)}}
${on}=zoom]${there}{animation:lg-dyn-zoom 4s ease-in-out infinite}
${on}=wiggle]${there}{animation:lg-dyn-wiggle 2s ease-in-out infinite}
${on}=marquee]${there}{animation:lg-dyn-marquee 12s linear infinite}
:root:has(${on}=marquee]),:root:has(${on}=marquee]) body,.lg-dyn-popup-host :has(>${on}=marquee]){overflow-x:clip}
${on}]${timed}:not(${on}=shine],[data-lg-stick-motion],[data-lg-stick-arriving]),${on}=shine]${timed}::after{animation-duration:var(--lg-loop-ms),var(--lg-dyn-motion-ms,300ms)!important}`;
  document.head.appendChild(style);
}

/** Starts the look's loop on the element; the result takes everything of it away again. */
function startLoop(el: HTMLElement, look: EntryLook): () => void {
  installLoopStyle();
  if (look.loopMs) {
    el.setAttribute(loopTimeAttribute, "");
    el.style.setProperty("--lg-loop-ms", look.loopMs + "ms");
  }
  const touched = () => {
    el.removeAttribute(loopAttribute);
    release();
  };
  const release = () => {
    for (const type of ["pointerdown", "keydown"]) el.removeEventListener(type, touched);
    el.removeAttribute(loopTimeAttribute);
    el.style.removeProperty("--lg-loop-ms");
  };
  if (look.untilTouch) for (const type of ["pointerdown", "keydown"]) el.addEventListener(type, touched);
  return release;
}

function loopItems(el: HTMLElement, effect: string, look: EntryLook): () => void {
  const items = Array.from(el.children).filter(item => passesLimit(item) &&
    !item.hasAttribute("data-lg-dyn-over") && !item.hasAttribute(loopAttribute)) as HTMLElement[];
  let index = 0, timer: ReturnType<typeof setTimeout>;
  let release: (() => void) | undefined;
  const stop = () => {
    clearTimeout(timer);
    release?.();
    for (const type of ["pointerdown", "keydown"]) el.removeEventListener(type, stop);
  };
  const next = () => {
    release?.();
    if (!items.length || (look.once && index === items.length)) return stop();
    const item = items[index++ % items.length]!;
    item.setAttribute(loopAttribute, effect);
    const loopMs = look.loopMs || 2000;
    const clear = startLoop(item, { loopMs });
    release = () => {
      item.removeAttribute(loopAttribute);
      clear();
      release = undefined;
    };
    timer = setTimeout(next, loopMs);
  };
  if (look.untilTouch) for (const type of ["pointerdown", "keydown"]) el.addEventListener(type, stop);
  next();
  return stop;
}

function installTurnStyle(): void {
  if (document.getElementById("lg-dyn-turn-on")) return;
  const style = document.createElement("style");
  style.setAttribute("id", "lg-dyn-turn-on");
  style.textContent = `@keyframes lg-dyn-turn-glow{50%{box-shadow:0 0 16px 3px var(--lg-dyn-role-brand_primary)}}
@media (prefers-reduced-motion: no-preference){
  button[data-lg-continue][${turnAttribute}=""]{animation:none}
  button[data-lg-continue][${turnAttribute}="pulse_once"]{animation:var(${turnBaseProperty},none),lg-dyn-pulse var(--lg-dyn-motion-ms) ease-in-out}
  button[data-lg-continue][${turnAttribute}="glow"]{animation:var(${turnBaseProperty},none),lg-dyn-turn-glow var(--lg-dyn-motion-ms) ease-in-out}
}`;
  document.head.appendChild(style);
}

function watchTurnOn(el: HTMLElement, turns: TurnOn): () => void {
  const animationName = turns === "pulse_once" ? "lg-dyn-pulse" : "lg-dyn-turn-glow";
  const reduced = matchMedia("(prefers-reduced-motion: reduce)");
  const clear = () => {
    el.removeAttribute(turnAttribute);
    el.style.removeProperty(turnBaseProperty);
  };
  const ended = (event: AnimationEvent) => {
    if (event.target === el && event.animationName === animationName) clear();
  };
  // L4 timing.ts:31–44 removes aria-disabled only after the last wait token.
  const observer = new MutationObserver(changes => {
    if (el.hasAttribute("aria-disabled")) {
      clear();
      return;
    }
    if (reduced.matches || !changes.some(change => change.oldValue === "true")) return;
    installTurnStyle();
    // Read the underlying animation after clearing any previous turn-on effect.
    // L3's reveal (l3/client/limit.ts:92) stays on the item after it finishes.
    clear();
    const base = getComputedStyle(el);
    if (base.animationName === animationName) {
      // A Pulse loop shares the keyframes. Restart them for one iteration.
      el.setAttribute(turnAttribute, "");
      void getComputedStyle(el).animationName;
    } else if (base.animationName !== "none") {
      el.style.setProperty(turnBaseProperty, base.animation);
    }
    el.setAttribute(turnAttribute, turns);
  });
  observer.observe(el, { attributes: true, attributeFilter: ["aria-disabled"], attributeOldValue: true });
  el.addEventListener("animationend", ended);
  reduced.addEventListener("change", clear);
  return () => {
    observer.disconnect();
    el.removeEventListener("animationend", ended);
    reduced.removeEventListener("change", clear);
    clear();
  };
}

function applyRootEnter(el: HTMLElement): () => void {
  // An explicit effect on an enclosing part overrides these inherited properties.
  const theme = getComputedStyle(document.documentElement);
  el.style.setProperty(fromProperty, theme.getPropertyValue(fromProperty));
  el.style.setProperty(opacityProperty, theme.getPropertyValue(opacityProperty));
  return () => {
    el.style.removeProperty(fromProperty);
    el.style.removeProperty(opacityProperty);
  };
}

function onQuestionVisibility(host: LgDynSectionHost, changed: (visible: boolean) => void): () => void {
  const previous = host.lgShow;
  if (!previous && host.hasAttribute("data-lg-question")) {
    // An inherited rule can target the bare control. Leave toggleHidden's boxed field and caption handling in charge.
    let hidden = host.hidden;
    const observer = new MutationObserver(() => {
      if (hidden === host.hidden) return;
      hidden = host.hidden;
      changed(!hidden);
    });
    observer.observe(host, { attributes: true, attributeFilter: ["hidden"] });
    return () => observer.disconnect();
  }
  let watching = true;
  const show = (visible: boolean) => {
    const wasHidden = host.hidden;
    previous?.call(host, visible);
    if (!watching || wasHidden !== visible) return;
    // toggleHidden calls us before removing hidden. Reveal the block before measuring it.
    if (visible) host.hidden = false;
    changed(visible);
  };
  host.lgShow = show;
  return () => {
    watching = false;
    if (host.lgShow === show) {
      if (previous) host.lgShow = previous;
      else delete host.lgShow;
    }
  };
}

function watchQuestionReveal(host: LgDynSectionHost, look: QuestionReveal, duration: number, easing: string): () => void {
  const block = host.closest<HTMLElement>(".lg-qgrid-q") ?? host;
  const reduced = matchMedia("(prefers-reduced-motion: reduce)");
  let animation: Animation | undefined;
  const cancel = () => {
    animation?.cancel();
    animation = undefined;
  };
  const release = onQuestionVisibility(host, visible => {
    cancel();
    if (!visible || reduced.matches) return;
    const frames = look === "fade" ? [{ opacity: 0 }, { opacity: 1 }] : [
      { height: "0px", opacity: 0, overflow: "hidden" },
      { height: block.scrollHeight + "px", opacity: 1, overflow: "hidden" },
    ];
    animation = block.animate(frames, { duration, easing });
  });
  reduced.addEventListener("change", cancel);
  return () => {
    release();
    reduced.removeEventListener("change", cancel);
    cancel();
  };
}

function drawDivider(el: HTMLElement, direction: "left" | "centre", duration: number, theme: CSSStyleDeclaration) {
  const line = el.classList.contains("lg-spacer-line") && el.querySelector("span");
  if (!line || !line.animate) return;
  const reduced = matchMedia("(prefers-reduced-motion: reduce)");
  if (reduced.matches) return;
  const transformOrigin = direction === "left" ? "left center" : "center";
  const animation = line.animate([
    { transform: "scaleX(0)", transformOrigin },
    { transform: "scaleX(1)", transformOrigin },
  ], { duration, easing: theme.getPropertyValue("--lg-dyn-motion-ease").trim() || "ease-out" });
  const cancel = () => animation.cancel();
  reduced.addEventListener("change", cancel, { once: true });
  return () => {
    reduced.removeEventListener("change", cancel);
    cancel();
  };
}

function enterScreen(sectionIndex: number, section: MotionSection, root: HTMLElement): void {
  // A page can show multiple sections at the same engine anchor.
  const anchor = currentPage?.() ?? sectionIndex;
  initialPage ??= { anchor, firstSection: sectionIndex, active: true };
  if (initialPage.anchor !== undefined && anchor !== initialPage.anchor) initialPage.active = false;
  const enteredAt = performance.now();
  leave(sectionIndex);

  const style = getComputedStyle(document.documentElement);
  const duration = parseFloat(style.getPropertyValue(durationProperty));
  const enterMs = duration >= 0 ? duration : 400;
  const reveal = section.dyn?.reveal;
  const gap = reveal?.reveal === "one_by_one" ? reveal.gap_s ?? 0.4 : undefined;
  const parts = gap === undefined ? sectionParts(section) : armSectionParts(section, root);
  exiting.get(root)?.();
  const afterEntry = new Map<Part, () => Animation[]>();
  const outgoing: Array<() => Animation[]> = [];
  let active = true;
  const timers = new Set<ReturnType<typeof setTimeout>>();
  const cleanup: (() => void)[] = [];
  const afterDone: Array<(() => void) | undefined> = [];
  const looks = new Map<Part, EntryLook>();
  for (const part of parts) {
    const el = partHost(part, root);
    if (!el) continue;
    const readOut = (key: string) => getComputedStyle(el).getPropertyValue("--lg-look-motion-out-" + key).trim()
      || getComputedStyle(el).getPropertyValue("--lg-look-play-out-" + key).trim();
    const exitType = readOut("type");
    if (exitType && exitType !== "none" && !el.hasAttribute("data-lg-stick-motion")) {
      const playExit = () => {
        const gap = parseFloat(readOut("stagger_ms")) || 0;
        const children = gap ? Array.from(el.children).filter(passesLimit) : [];
        const from = enterFrom[exitType === "scale" ? "pop" : exitType === "slide" ? "fade_up" : exitType as keyof typeof enterFrom] || "none";
        const transform = from.startsWith("translate") ? translation(readOut("direction"), readOut("distance"), from, true)
          : from.startsWith("scale") && readOut("scale_from") ? "scale(" + readOut("scale_from") + ")" : from;
        const bounce = from.startsWith("scale") && Number(readOut("bounce"));
        const duration = readOut("duration_ms");
        return (children.length ? children : [el]).map((item, i) => item.animate(
          [{ opacity: 1, transform: "none" }, ...(bounce ? [{ transform: "scale(" + (1 + bounce) + ")" }] : []), { opacity: 0, transform }],
          { duration: duration ? parseFloat(duration) : enterMs, delay: (parseFloat(readOut("delay_ms")) || 0) + i * gap,
            easing: readOut("curve") || "ease", fill: "both" }));
      };
      if (readOut("start") === "after") afterEntry.set(part, playExit);
      else outgoing.push(playExit);
    }
    const look = entryLook(el, part) ?? (afterEntry.has(part) ? { enter: "none" as const } : undefined);
    if (!look) continue;
    looks.set(part, look);
    if (gap === undefined && !entryMotion(part)) {
      arm(el, part, look.start);
      cleanup.push(() => {
        el.removeAttribute(stateAttribute);
        el.removeAttribute("data-lg-motion-armed");
        el.removeAttribute(loopAttribute);
      });
    } else if (look.start) {
      arm(el, part, look.start);
      cleanup.push(() => arm(el, part));
    }
  }
  const reduced = (gap !== undefined || looks.size > 0) && typeof matchMedia === "function"
    ? matchMedia("(prefers-reduced-motion: reduce)") : undefined;
  const reduceLooks = reduced?.matches && style.getPropertyValue("--lg-dyn-motion-reduce").trim() !== "0";
  const scheduled = (part: Part) => gap !== undefined || looks.has(part) || !!entryMotion(part);

  function later(ms: number, callback: () => void): void {
    if (!active) return;
    const timer = setTimeout(() => {
      timers.delete(timer);
      if (active) callback();
    }, ms);
    timers.add(timer);
  }

  visits.set(sectionIndex, () => {
    // The visibility hook runs just before hidden is set. Keep the outgoing
    // section painted in place, outside layout and inert, until its last item.
    if (outgoing.length && !root.hidden && !matchMedia("(prefers-reduced-motion: reduce)").matches) {
      const rect = root.getBoundingClientRect();
      const prior = root.style.cssText, inert = root.inert;
      const animations = outgoing.flatMap(play => play());
      root.inert = true;
      root.style.cssText += ";display:" + getComputedStyle(root).display + "!important;position:fixed;pointer-events:none;z-index:2;top:" +
        rect.top + "px;left:" + rect.left + "px;width:" + rect.width + "px;margin:0";
      const finish = () => {
        if (exiting.get(root) !== finish) return;
        exiting.delete(root);
        for (const animation of animations) animation.cancel();
        root.style.cssText = prior;
        root.inert = inert;
      };
      exiting.set(root, finish);
      void Promise.allSettled(animations.map(a => a.finished)).then(finish);
    }
    active = false;
    for (const timer of timers) clearTimeout(timer);
    for (const release of cleanup) release();
    root.removeAttribute(screenAttribute);
    for (const part of parts) {
      if (gap === undefined && !entryMotion(part)) continue;
      const host = hosts.get(part);
      host?.removeAttribute(loopAttribute);
      host?.setAttribute(stateAttribute, "pending");
    }
  });

  if (!initialPage.active) {
    const screenMs = parseFloat(style.getPropertyValue("--lg-dyn-motion-screen-ms"));
    root.setAttribute(screenAttribute, "");
    later((screenMs >= 0 ? screenMs : enterMs) + 50, () => root.removeAttribute(screenAttribute));
  }

  for (const part of parts) {
    const motion = part.dyn?.motion;
    if (!motion) continue;
    const el = hosts.get(part);
    if (!el) continue;
    const turns = motion.turns;
    if (part.type === "ContinueButton" && (turns === "pulse_once" || turns === "glow")) {
      cleanup.push(watchTurnOn(el, turns));
    }
    const reveal = motion.hidden_question_appears;
    if (part.type === "QuestionGrid" && (reveal === "slide_down" || reveal === "fade")) {
      // Let the engine finish this visit's initial conditional visibility pass before listening.
      queueMicrotask(() => {
        if (!active) return;
        const easing = style.getPropertyValue("--lg-dyn-motion-ease").trim() || "ease-out";
        for (const child of part.children ?? []) {
          if (!child.conditional) continue;
          const id = CSS.escape(child.question_id);
          // Use the same first match as applyComponentVisibility (runtime/render.ts:105).
          const host = el.querySelector<LgDynSectionHost>(`[data-lg-node="${id}"],[data-lg-question="${id}"]`);
          if (host && typeof host.animate === "function") cleanup.push(watchQuestionReveal(host, reveal, enterMs, easing));
        }
      });
    }
  }
  // The theme, button turns and child reveals can run without a scheduled part entrance.
  if (!parts.some(scheduled)) return;
  if (gap !== undefined && reduced?.matches) {
    for (const part of parts) {
      if (!active) return;
      const el = hosts.get(part)!;
      el.setAttribute(stateAttribute, "done");
      el.dispatchEvent(new CustomEvent(EVENT_PART_ENTER));
    }
    return;
  }

  function schedule(): void {
    if (!active) return;
    let sectionEnter: "theme" | "none" | undefined;
    if (gap !== undefined) sectionEnter = style.getPropertyValue(opacityProperty).trim() === "1" ? "none" : "theme";
    const customTimes = Array.from(looks.values()).some(look =>
      look.delayMs !== undefined || look.durationMs !== undefined || look.staggerMs !== undefined);
    const inputs = parts.map((part, index) => {
      const input = timing(part, index, enterMs, sectionEnter, looks.get(part));
      if (input.look && reduceLooks) {
        input.enter = "none";
        input.start = "show";
        input.delay = input.durationMs = 0;
        if (input.look.staggerMs !== undefined) input.reveal = 0;
      }
      if (customTimes) {
        // scheduleParts has one shared entrance duration. Use its per-part
        // reveal span instead so the longer of entry, list and count-up wins.
        input.reveal = Math.max(input.durationMs / 1000, input.reveal ?? 0);
        if (input.start === "show" && gap === undefined) input.start = "delay";
        else if (input.start === "show" && gap !== undefined && index > 0 && input.delay > 0) {
          input.start = "after_prev";
          input.delay += gap;
        }
      }
      return input;
    });
    function timeline(steps: typeof inputs) {
      if (!customTimes) return scheduleParts(steps, enterMs, gap);
      const rows = scheduleParts(steps, 0, gap);
      if (gap !== undefined) return rows;
      // Only section mode preserves milliseconds. Use its unrounded starts
      // for stored times and their dependants, leaving unrelated chains alone.
      const precise = scheduleParts(steps, 0, 0);
      let exact = false;
      steps.forEach(({ look, start }, i) => {
        exact = look?.delayMs !== undefined || look?.durationMs !== undefined || look?.staggerMs !== undefined ||
          (exact && start === "after_prev");
        if (exact) rows[i]!.start = precise[i]!.start;
      });
      return rows;
    }
    timeline(inputs).forEach((row, index) => {
      const part = parts[index]!;
      const motion = entryMotion(part);
      const el = hosts.get(part);
      if (!el || !scheduled(part)) return;
      const input = inputs[index]!;
    if (input.enter === "slide" || input.look?.direction || input.look?.distance === "screen") {
      const old = root.style.overflowX;
      root.style.overflowX = "clip";
      cleanup.unshift(() => { root.style.overflowX = old; });
    }
      const look = input.look;
      const predecessor = parts[index - 1];
      const followsPrevious = input.start === "after_prev" || row.after !== undefined;
      const previous = followsPrevious && predecessor && scheduled(predecessor)
        ? hosts.get(predecessor) : undefined;

      // firstScreenMotionCss keeps a None entrance visible before hydration. Once
      // this section owns its timing, keep that part hidden until its turn too.
      let releaseOpacity: (() => void) | undefined;
      if (sectionIndex === 0 && part.dyn?.motion &&
          ((gap !== undefined && input.enter === "none") || (look && !reduceLooks && input.enter !== "none"))) {
        const opacity = el.style.opacity;
        el.style.opacity = "0";
        releaseOpacity = function show() {
          el.style.opacity = opacity;
          reduced?.removeEventListener("change", show);
          releaseOpacity = undefined;
        };
        reduced?.addEventListener("change", releaseOpacity);
        cleanup.push(() => releaseOpacity?.());
      }

      let releaseItems: (() => void) | undefined;
      let running = false;
      const replayCleanup: Array<() => void> = [];
      const reset = () => {
        while (replayCleanup.length) replayCleanup.pop()!();
      };
      cleanup.push(reset);
      const finish = () => {
        running = false;
        releaseItems?.();
        el.setAttribute(stateAttribute, "done");
        const loop = reduceLooks && look?.loop ? undefined : look?.loop ?? motion?.loop;
        const exit = afterEntry.get(part);
        if (exit && !reduceLooks) {
          for (const animation of exit()) replayCleanup.push(() => animation.cancel());
        } else if (loop && loop !== "none") {
          if (look?.inTurn) replayCleanup.push(loopItems(el, loop, look));
          else {
            el.setAttribute(loopAttribute, loop);
            if (look) replayCleanup.push(startLoop(el, look));
          }
        }
        if (loop === "pulse" && motion?.pulse_s) {
          const prior = el.style.animationDuration;
          el.style.animationDuration = motion.pulse_s + "s";
          replayCleanup.push(() => { el.style.animationDuration = prior; });
        }
        afterDone[index]?.();
      };
      const start = () => {
        running = true;
        releaseOpacity?.();
        const releaseTheme = input.enter === "theme" && el.parentElement?.closest("[data-lg-motion-armed]")
          ? applyRootEnter(el) : undefined;
        if (look && !reduceLooks) replayCleanup.push(applyEntryLook(el, look, style));
        if (releaseTheme) replayCleanup.push(releaseTheme);
        const stagger = look?.staggerMs;
        if (stagger && input.durationMs && input.items && input.items.length > 1) {
          // Without a reveal queue, play the same entrance on the items instead of the whole box.
          const name = el.style.animationName;
          el.style.animationName = "none";
          const restore = input.items.map((item, i) => {
            const child = item as HTMLElement;
            const delay = child.style.animationDelay;
            child.style.animationDelay = i * stagger + "ms";
            child.setAttribute(stateAttribute, "in");
            return () => {
              child.removeAttribute(stateAttribute);
              child.style.animationDelay = delay;
            };
          });
          releaseItems = () => {
            el.style.animationName = name;
            for (const reset of restore) reset();
            releaseItems = undefined;
          };
          replayCleanup.push(() => releaseItems?.());
        }
        el.setAttribute(stateAttribute, "in");
        if (motion?.line_draws === "left" || motion?.line_draws === "centre") {
          const cancel = drawDivider(el, motion.line_draws, look?.durationMs ?? enterMs, look ? getComputedStyle(el) : style);
          if (cancel) replayCleanup.push(cancel);
        }
        const instant = input.enter === "none" || look?.durationMs === 0;
        if (!instant) later(stagger && input.reveal ? Math.round(input.reveal * 1000) : input.durationMs, finish);
        el.dispatchEvent(new CustomEvent(EVENT_PART_ENTER));
        if (instant && active) finish();
      };
      const scheduleEntry = (delayMs: number) => {
        later(delayMs, () => {
          // At a shared boundary the start timer may run before the previous
          // enter effect's completion timer, especially after a busy browser turn.
          if (previous && previous.getAttribute(stateAttribute) !== "done") afterDone[index - 1] = start;
          else start();
        });
      };

      if (look?.onChange && !reduceLooks) {
        releaseOpacity?.();
        el.setAttribute(stateAttribute, "done");
        const change = () => {
          if (running) return;
          running = true;
          reset();
          el.removeAttribute(loopAttribute);
          scheduleEntry(look.delayMs ?? 0);
        };
        el.addEventListener("change", change);
        const observer = typeof MutationObserver === "function" ? new MutationObserver(change) : undefined;
        observer?.observe(el, { childList: true, characterData: true, subtree: true });
        cleanup.push(() => {
          el.removeEventListener("change", change);
          observer?.disconnect?.();
        });
      } else if (row.after !== undefined) {
        if (!previous) return;
        // Anchor the predecessor at its actual enter event. The scheduler includes
        // its count-up and reveal when calculating the dependent part's start.
        const relative = timeline([{ ...inputs[index - 1]!, start: "show", delay: 0 }, input]);
        const onEnter = () => {
          previous.removeEventListener(EVENT_PART_ENTER, onEnter);
          scheduleEntry(Math.round(relative[1]!.start! * 1000));
        };
        previous.addEventListener(EVENT_PART_ENTER, onEnter);
        cleanup.push(() => previous.removeEventListener(EVENT_PART_ENTER, onEnter));
      } else if (row.start !== null) {
        scheduleEntry(Math.max(0, Math.round(enteredAt + row.start * 1000 - performance.now())));
      } else {
        let waiting = true;
        const observer = new IntersectionObserver(entries => {
          if (!active || !waiting || !entries.some(entry =>
            entry.target === el && entry.isIntersecting && entry.intersectionRatio >= threshold,
          )) return;
          waiting = false;
          observer.disconnect();
          scheduleEntry(look?.delayMs ?? input.delay * 1000);
        }, { threshold });
        observer.observe(el);
        cleanup.push(() => observer.disconnect());
      }
    });
  }

  // The engine applies conditional visibility immediately after the screenEnter hook.
  if (parts.some(part => part.dyn?.limit?.reveal === "one_by_one")) queueMicrotask(schedule);
  else schedule();
}

export const motionHooks: Partial<LgDynHooks> = {
  boot(engine) {
    for (const index of visits.keys()) leave(index);
    hosts = new WeakMap();
    currentPage = engine.current.bind(engine);
    // The engine can replace the SSR section with a restored or normalized
    // page in the same turn. Capture the first page after that visibility pass.
    const opening: InitialPage = { active: true };
    initialPage = opening;
    queueMicrotask(() => {
      if (initialPage !== opening) return;
      const first = visits.keys().next();
      initialPage = first.done ? undefined : { anchor: engine.current(), firstSection: first.value, active: true };
    });
  },
  decorateComponent(part: Part, el) {
    hosts.set(part, el);
    const motion = entryMotion(part);
    if (!motion) return;
    arm(el, part);
    if (part.type === "ImageBlock" && motion.picture_motion === "slow_zoom") {
      installPictureZoomStyle();
      el.setAttribute("data-lg-picture-zoom", "");
    }
    if (motion.enter && motion.enter !== "theme") {
      el.style.setProperty(fromProperty, enterFrom[motion.enter]);
      el.style.setProperty(opacityProperty, motion.enter === "none" ? "1" : "0");
    }
  },
  screenEnter: enterScreen,
  screenLeave(index) {
    if (initialPage?.firstSection === index) initialPage.active = false;
    leave(index);
  },
};
