import { ticket } from "../ticket";
import { ownColourHex, ownColourInk } from "../../../designs/colour";
import { isDarkPage } from "../../../designs/theme";
import type { LgComponentConfig } from "../../../runtime/state";
import type { LgDynEngineApi, LgDynHooks, LgDynRuntime } from "../../client/hooks";
import { ACTION_APPLY_PRICE_LIST, ACTION_OPEN_POPUP, EVENT_VISUAL_FINISHED } from "../../shared/actions";

declare const window: Window & { __LG_DYN__: LgDynRuntime };
// Same shape as ScratchOptions in ../options.ts (kept local: browser code only).
type ScratchOptions = {
  cover: string; cover_pattern?: "stripes" | "plain" | "sparkles" | "ticket";
  text?: string; popup?: string; hint?: true; confetti?: true;
  how_opens?: "tap_flip" | "tap_open"; gift_appears?: "pops" | "fades";
  on_reveal?: RevealAction[];
  reveal_at_percent?: number; saved_as?: string;
  under_cover?: "text" | "picture"; size?: "small" | "medium";
};
type RevealAction =
  | { do: "continue" } | { do: "price_list"; list: string; then_screen?: string } | { do: "go_to"; screen: string };
type ScratchComponent = LgComponentConfig & { dyn_id?: string; dyn?: { scratch?: ScratchOptions } };

interface Card {
  host: HTMLElement;
  part: string;
  questionId: string;
  options: ScratchOptions;
  caption?: () => string;
  canvas: HTMLCanvasElement;
  image?: HTMLImageElement;
  cells: boolean[];
  cols: number;
  count: number;
  width: number;
  height: number;
  last?: [number, number];
  done?: boolean;
  turning?: boolean;
  hint?: HTMLElement;
}

// T5 G11: Show as "Scratch to reveal". A canvas cover in a theme colour (or
// the container's first own picture) sits over the container's parts. The
// visitor scratches it away; at half scratched the cover fades out and the
// picked pop-up opens once the fade has finished, stacked over a pop-up that
// holds the card. Optional: a hand hint until the first touch, confetti on reveal.
const cell = 12;
const revealAt = 0.5;
const cards: Card[] = [];
// L6a-26 K6a-37: Small and Medium shares of the content width (Full width = today).
const sizes = { small: "60%", medium: "80%" };
// L6a-26 K6a-34: the text parts (L3_TEXT_TYPES in ../options.ts).
const textTypes = ["TextBlock", "QuestionHeadline", "Subheadline"];
// L6a-24: "Turn on Continue" marks the card while it is still covered.
const CONTINUE_MARK = "data-lg-scratch-continue";
let engine: LgDynEngineApi | undefined;
const reduced = "(prefers-reduced-motion: reduce)";
// Hand hint and confetti take only theme colours.
const css = "@keyframes lg-scratch-hint{0%,100%{transform:translateX(-70%) rotate(-12deg)}50%{transform:translateX(70%) rotate(8deg)}}"
  + "[data-lg-scratch-hint]{position:absolute;left:50%;top:58%;z-index:3;width:3rem;height:3rem;margin:-1.5rem;pointer-events:none;"
  + "color:var(--lg-dyn-role-button_primary_text);filter:drop-shadow(0 1px 3px var(--lg-dyn-role-text_primary));"
  + "animation:lg-scratch-hint 1.6s ease-in-out infinite}"
  + "@keyframes lg-scratch-bit{to{transform:translate(var(--x),var(--y)) rotate(540deg);opacity:0}}"
  + "[data-lg-confetti]>i{position:absolute;width:8px;height:12px;border-radius:2px;animation:lg-scratch-bit 1.2s cubic-bezier(.2,.7,.4,1) forwards}"
  + "@media " + reduced + "{[data-lg-scratch-hint]{animation:none}}";
const hand = '<svg viewBox="0 0 24 24" width="100%" height="100%" fill="currentColor"><path d="M9 2.5a1.5 1.5 0 0 1 3 0V10l.5-.1V8.5a1.5 1.5 0 0 1 3 0v1.6a1.5 1.5 0 0 1 3 .4v1.1a1.5 1.5 0 0 1 3 .4V16c0 3.9-2.6 6.5-6.5 6.5h-1.3c-2 0-3.5-.9-4.6-2.4L4.6 15a1.6 1.6 0 0 1 2.5-2L9 15z"/></svg>';
const confettiRoles = ["brand_primary", "accent", "success", "brand_secondary"];
let styled = false;
// L6a-23: CSS for "Tap to flip / Tap to open" and "Gift appears", added only
// when a card uses them (cards without them get exactly today's style sheet).
const moreCss = {
  tap: "@keyframes lg-scratch-tap{0%,100%{transform:scale(1)}50%{transform:scale(.8)}}"
    + "[data-lg-scratch-hint=tap]{animation:lg-scratch-tap 1.2s ease-in-out infinite}"
    + "@media " + reduced + "{[data-lg-scratch-hint=tap]{animation:none}}",
  pops: "@keyframes lg-scratch-pop{0%{opacity:0;transform:scale(.6)}70%{opacity:1;transform:scale(1.06)}100%{opacity:1;transform:none}}",
  fades: "@keyframes lg-scratch-fade{from{opacity:0}to{opacity:1}}",
};
const moreStyled: Partial<Record<keyof typeof moreCss, true>> = {};

function style(): void {
  if (styled) return;
  styled = true;
  const el = document.createElement("style");
  el.textContent = css;
  document.head.appendChild(el);
}

function addStyle(key: keyof typeof moreCss): void {
  if (moreStyled[key]) return;
  moreStyled[key] = true;
  const el = document.createElement("style");
  el.textContent = moreCss[key];
  document.head.appendChild(el);
}

function reducedMotion(): boolean {
  return !!window.matchMedia?.(reduced).matches;
}

function dropHint(card: Card): void {
  card.hint?.parentNode?.removeChild(card.hint);
  card.hint = undefined;
}

function confetti(card: Card): void {
  if (window.matchMedia?.(reduced).matches) return;
  style();
  const box = card.host.getBoundingClientRect();
  const layer = document.createElement("div");
  layer.setAttribute("data-lg-confetti", "");
  layer.setAttribute("aria-hidden", "true");
  layer.style.cssText = `position:fixed;left:${Math.round(box.left + box.width / 2)}px;top:${Math.round(box.top + box.height / 2)}px;z-index:101;pointer-events:none`;
  for (let i = 0; i < 24; i++) {
    const bit = document.createElement("i");
    const angle = (i / 24) * 2 * Math.PI;
    const distance = 80 + Math.random() * 90;
    bit.style.cssText = `background:var(--lg-dyn-role-${confettiRoles[i % 4]});--x:${Math.round(Math.cos(angle) * distance)}px;`
      + `--y:${Math.round(Math.sin(angle) * distance)}px;animation-delay:${(i % 3) * 40}ms`;
    layer.appendChild(bit);
  }
  document.body.appendChild(layer);
  setTimeout(() => layer.parentNode?.removeChild(layer), 1400);
}

function roleColour(host: HTMLElement, role: string): string {
  const custom = ownColourHex(role);
  if (custom) return custom;
  const probe = document.createElement("i");
  probe.style.color = `var(--lg-dyn-role-${role},var(--lg-text))`;
  host.appendChild(probe);
  const colour = getComputedStyle(probe).color;
  host.removeChild(probe);
  return colour;
}

function context(card: Card): CanvasRenderingContext2D | null {
  return card.canvas.getContext("2d");
}

function lines(ctx: CanvasRenderingContext2D, text: string, max: number): string[] {
  const out: string[] = [];
  let line = "";
  for (const word of text.split(/\s+/)) {
    const next = line ? line + " " + word : word;
    if (line && ctx.measureText(next).width > max) {
      out.push(line);
      line = word;
    } else line = next;
  }
  if (line) out.push(line);
  return out;
}

function paintPattern(
  ctx: CanvasRenderingContext2D, pattern: "stripes" | "sparkles", colour: string, width: number, height: number,
): void {
  ctx.save();
  ctx.beginPath();
  if (pattern === "stripes") {
    ctx.strokeStyle = colour;
    ctx.lineWidth = 7;
    for (let x = -height; x < width; x += 24) {
      ctx.moveTo(x, height);
      ctx.lineTo(x + height, 0);
    }
    ctx.stroke();
  } else {
    ctx.fillStyle = colour;
    for (let y = Math.min(12, height / 2), row = 0; y < height; y += 24, row++) {
      const firstX = Math.min(8 + (row % 2) * 14, width / 2);
      for (let x = firstX; x < width; x += 28) {
        ctx.moveTo(x, y - 6);
        ctx.quadraticCurveTo(x, y, x + 5, y);
        ctx.quadraticCurveTo(x, y, x, y + 6);
        ctx.quadraticCurveTo(x, y, x - 5, y);
        ctx.quadraticCurveTo(x, y, x, y - 6);
        ctx.closePath();
      }
    }
    ctx.fill();
  }
  ctx.restore();
}

function paint(card: Card): void {
  if (card.done) return;
  const { width, height } = card.host.getBoundingClientRect();
  const caption = card.caption?.();
  // Freeze the drawn cover once scratching starts. Repainting a partly
  // cleared canvas would replace the visitor's strokes.
  if (caption !== undefined && caption !== card.options.text && !card.count) {
    card.options = { ...card.options, text: caption };
    card.canvas.setAttribute("aria-label", caption || "Scratch to reveal");
    card.width = 0;
  }
  if (!width || !height || (width === card.width && height === card.height)) return;
  const ctx = context(card);
  if (!ctx) return;
  const ratio = window.devicePixelRatio || 1;
  card.canvas.width = Math.round(width * ratio);
  card.canvas.height = Math.round(height * ratio);
  card.width = width;
  card.height = height;
  card.cols = Math.ceil(width / cell);
  card.cells = new Array<boolean>(card.cols * Math.ceil(height / cell)).fill(false);
  card.count = 0;
  card.last = undefined;
  ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
  ctx.globalCompositeOperation = "source-over";
  const { image, options, host } = card;
  const coverRole = image ? "surface_wash" : options.cover;
  const coverColour = roleColour(host, coverRole);
  ctx.fillStyle = coverColour;
  ctx.fillRect(0, 0, width, height);
  if (image) {
    if (image.complete && image.naturalWidth) {
      // Fill the cover like object-fit: cover.
      const scale = Math.max(width / image.naturalWidth, height / image.naturalHeight);
      const w = image.naturalWidth * scale;
      const h = image.naturalHeight * scale;
      ctx.drawImage(image, (width - w) / 2, (height - h) / 2, w, h);
    } else {
      image.addEventListener("load", () => {
        if (card.count) return;
        card.width = 0;
        paint(card);
      }, { once: true });
    }
  }
  if (options.cover_pattern === "stripes" || options.cover_pattern === "sparkles") {
    const theme = getComputedStyle(host);
    // theme-dyn.ts supplies a contrasting palette ink for each role on saved themes and dark pages.
    const ink = ownColourInk(coverRole) || theme.getPropertyValue("--lg-dyn-ink-on-" + coverRole).trim()
      || roleColour(host, isDarkPage(theme.getPropertyValue("--lg-dyn-role-" + coverRole)) ? "page_background" : "text_primary");
    const shade = `color-mix(in srgb, ${coverColour} 68%, ${ink})`;
    paintPattern(ctx, options.cover_pattern, shade, width, height);
  }
  if (options.cover_pattern === "ticket") ticket(ctx, width, height);
  if (options.text) {
    const style = getComputedStyle(host);
    const size = Math.round((parseFloat(style.fontSize) || 16) * 1.25);
    ctx.font = `700 ${size}px ${style.fontFamily || "sans-serif"}`;
    ctx.fillStyle = roleColour(host, "button_primary_text");
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    const rows = lines(ctx, options.text, width * 0.8);
    rows.forEach((row, i) => ctx.fillText(row, width / 2, height * (options.cover_pattern === "ticket" ? .375 : .5) + (i - (rows.length - 1) / 2) * size * 1.25));
  }
}

function mark(card: Card, x: number, y: number, r: number): void {
  const rows = card.cells.length / card.cols;
  for (let row = Math.max(0, Math.floor((y - r) / cell)); row < Math.min(rows, Math.ceil((y + r) / cell)); row++) {
    for (let col = Math.max(0, Math.floor((x - r) / cell)); col < Math.min(card.cols, Math.ceil((x + r) / cell)); col++) {
      const dx = (col + 0.5) * cell - x;
      const dy = (row + 0.5) * cell - y;
      const at = row * card.cols + col;
      if (dx * dx + dy * dy <= r * r && !card.cells[at]) {
        card.cells[at] = true;
        card.count++;
      }
    }
  }
}

function scratch(card: Card, x: number, y: number): void {
  const ctx = context(card);
  if (card.done || !ctx || !card.width) return;
  const r = Math.max(18, Math.min(card.width, card.height) * 0.09);
  const [fromX, fromY] = card.last ?? [x, y];
  ctx.globalCompositeOperation = "destination-out";
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  ctx.lineWidth = r * 2;
  ctx.beginPath();
  ctx.moveTo(fromX, fromY);
  ctx.lineTo(x + 0.01, y);
  ctx.stroke();
  const steps = Math.max(1, Math.ceil(Math.hypot(x - fromX, y - fromY) / (r / 2)));
  for (let step = 0; step <= steps; step++) {
    mark(card, fromX + ((x - fromX) * step) / steps, fromY + ((y - fromY) * step) / steps, r);
  }
  card.last = [x, y];
  // L6a-25 K6a-38: "Opens fully when scratched" (absent = half).
  const at = card.options.reveal_at_percent;
  if (card.count >= card.cells.length * (at === undefined ? revealAt : at / 100)) reveal(card);
}

// L6a-23 K6a-39: the container's own revealed parts pop or fade in once,
// over the same time as the cover leaves. Reduced motion: a plain show.
function giftAppears(card: Card): void {
  const appears = card.options.gift_appears;
  if ((appears !== "pops" && appears !== "fades") || reducedMotion()) return;
  addStyle(appears);
  const part = "[data-component-type],[data-lg-dyn]";
  const name = appears === "pops" ? "lg-scratch-pop" : "lg-scratch-fade";
  for (const el of Array.from(card.host.querySelectorAll<HTMLElement>(part))) {
    if (el.parentElement?.closest(part) !== card.host || el.hidden) continue;
    el.style.animation = `${name} var(--lg-dyn-motion-ms,400ms) ease-out both`;
  }
}

function reveal(card: Card): void {
  if (card.done) return;
  card.done = true;
  dropHint(card);
  const { canvas, options } = card;
  canvas.setAttribute("data-lg-scratch-revealed", "");
  canvas.setAttribute("aria-hidden", "true");
  canvas.tabIndex = -1;
  Object.assign(canvas.style, {
    transition: "opacity var(--lg-dyn-motion-ms,400ms) ease-out", opacity: "0", pointerEvents: "none",
  });
  if (options.gift_appears) giftAppears(card);
  if (options.saved_as) engine?.recordAnswer?.(options.saved_as, true, card.questionId, card.host);
  if (options.confetti) confetti(card);
  // L6a-25 K6a-40: the one moment (shared/moments.ts), once: reveal() runs once per card.
  if (options.saved_as) window.__LG_DYN__.emit("scratch_revealed", { part: card.part, saved_as: options.saved_as });
  const popup = options.popup;
  if (!popup && !options.on_reveal) return;
  // CSSOM serializes the resolved transition duration in seconds.
  const seconds = parseFloat(getComputedStyle(canvas).transitionDuration);
  setTimeout(() => afterReveal(card), Number.isFinite(seconds) ? seconds * 1000 : 400);
}

// After the fade, in this order: Turn on Continue, apply the price list, open
// the pop-up (today's), go to the screen last. reveal() runs once per card.
function afterReveal(card: Card): void {
  const { popup, on_reveal: actions = [] } = card.options;
  const runtime = window.__LG_DYN__;
  let screen: string | undefined;
  for (const action of actions) {
    if (action.do === "continue") {
      // Today's "When a visual finishes → Turn on Continue" (l4/client/timing.ts finished()).
      card.host.removeAttribute(CONTINUE_MARK);
      card.host.dispatchEvent(new CustomEvent(EVENT_VISUAL_FINISHED, { bubbles: true, detail: {} }));
    } else if (action.do === "price_list") {
      // The button's call (l4/client/nav.ts:170).
      runtime.actions[ACTION_APPLY_PRICE_LIST]?.({ list: action.list });
      screen = action.then_screen;
    } else screen = action.screen;
  }
  if (popup) runtime.actions[ACTION_OPEN_POPUP]?.({ section: popup, via: "scratch", stack: true });
  if (screen) goToScreen(screen);
}

// The button's screen rule (l4/client/nav.ts:99-104): a pop-up section is never a
// destination; a visitor already on that screen stays.
function goToScreen(screen: string): void {
  if (!engine) return;
  const to = engine.config.sections.findIndex(section =>
    section.section_public_id === screen && (section as { display_mode?: string }).display_mode !== "popup");
  if (to >= 0 && to !== engine.current()) engine.goTo(to);
}

// L6a-23 K6a-35 "Tap to flip": the cover is the front, the container's parts
// the back. The card turns edge-on, the cover goes, the card turns back on the
// parts and today's reveal() runs (pop-up, confetti). Reduced motion: an instant swap.
function flip(card: Card): void {
  if (card.done || card.turning) return;
  card.turning = true;
  dropHint(card);
  const { host, canvas } = card;
  if (reducedMotion()) {
    canvas.style.visibility = "hidden";
    reveal(card);
    return;
  }
  const [transition, transform] = [host.style.transition, host.style.transform];
  const turn = (ease: string, angle: number) => {
    host.style.transition = `transform calc(var(--lg-dyn-motion-ms,400ms) / 2) ${ease}`;
    host.style.transform = `perspective(60rem) rotateY(${angle}deg)`;
  };
  turn("ease-in", 90);
  const seconds = parseFloat(getComputedStyle(host).transitionDuration);
  const half = Number.isFinite(seconds) ? seconds * 1000 : 200;
  setTimeout(() => {
    canvas.style.visibility = "hidden";
    reveal(card);
    host.style.transition = "none";
    host.style.transform = "perspective(60rem) rotateY(-90deg)";
    host.getBoundingClientRect();
    turn("ease-out", 0);
    setTimeout(() => {
      host.style.transition = transition;
      host.style.transform = transform;
    }, half);
  }, half);
}

function open(card: Card): void {
  if (card.options.how_opens === "tap_flip") flip(card);
  else reveal(card);
}

function onCover(card: Card, event: MouseEvent) {
  if (card.options.cover_pattern !== "ticket") return true;
  const box = card.canvas.getBoundingClientRect();
  return ticket(context(card)!, box.width, box.height, event.clientX - box.left, event.clientY - box.top);
}

function point(card: Card, event: PointerEvent): void {
  const box = card.canvas.getBoundingClientRect();
  scratch(card, event.clientX - box.left, event.clientY - box.top);
}

export const scratchHooks: Partial<LgDynHooks> = {
  boot(api) {
    engine = api;
  },
  decorateComponent(comp: ScratchComponent, host) {
    const options = comp.dyn?.scratch;
    if (!options || cards.some(card => card.host === host)) return;
    const canvas = document.createElement("canvas");
    const part = "[data-component-type],[data-lg-dyn]";
    // A part as the page shows it: inside its layout wrapper when it has one.
    const box = (el: HTMLElement) => (el.parentElement?.classList.contains("lg-el") ? el.parentElement : el);
    const questionId = comp.question_id || host.getAttribute("data-lg-dyn-id") || "";
    const card: Card = {
      host, part: comp.dyn_id || comp.question_id, questionId, options, canvas, cells: [], cols: 0, count: 0, width: 0, height: 0,
    };
    if (options.text?.includes("{{")) {
      card.caption = () => window.__LG_DYN__.c("formatText", options.text!, comp) ?? options.text!;
    }
    let coverPicture: HTMLElement | undefined;
    if (options.cover === "picture") {
      const picture = Array.from(host.querySelectorAll<HTMLElement>('[data-component-type="ImageBlock"]'))
        .find(el => el.parentElement?.closest(part) === host);
      const image = picture?.querySelector("img");
      if (!picture || !image) return;
      image.loading = "eager";
      card.image = image;
      box(picture).hidden = true;
      coverPicture = picture;
    }
    // L6a-26 K6a-34: only the chosen own parts are under the cover; the others are
    // hidden on the page while this card is shown (the stored section keeps them).
    const under = options.under_cover;
    if (under === "text" || under === "picture") {
      for (const el of Array.from(host.querySelectorAll<HTMLElement>(part))) {
        if (el.parentElement?.closest(part) !== host || el === coverPicture) continue;
        const type = el.getAttribute("data-component-type") ?? "";
        if (under === "text" ? !textTypes.includes(type) : type !== "ImageBlock") box(el).hidden = true;
      }
    }
    // L6a-26 K6a-37: a smaller card, centred; the cover always fills the card box.
    const size = options.size && sizes[options.size];
    if (size) Object.assign(host.style, { width: size, marginLeft: "auto", marginRight: "auto" });
    cards.push(card);
    if (options.on_reveal?.some(action => action.do === "continue")) host.setAttribute(CONTINUE_MARK, "");
    if (getComputedStyle(host).position === "static") host.style.position = "relative";
    canvas.setAttribute("data-lg-scratch-cover", "");
    canvas.setAttribute("role", "button");
    // L6a-23 K6a-35: Tap to flip / Tap to open open on one tap; no scratch drawing.
    const tap = options.how_opens === "tap_flip" || options.how_opens === "tap_open";
    canvas.setAttribute("aria-label", options.text || (tap ? "Tap to reveal" : "Scratch to reveal"));
    canvas.tabIndex = 0;
    canvas.style.cssText = "position:absolute;inset:0;z-index:2;width:100%;height:100%;touch-action:"
      + (tap ? "manipulation" : "none") + ";cursor:pointer;border-radius:inherit";
    if (tap) canvas.addEventListener("click", e => { if (!e.detail || onCover(card, e)) open(card); });
    let active = false;
    if (!tap) canvas.addEventListener("pointerdown", event => {
      if (!onCover(card, event)) return;
      active = true;
      card.last = undefined;
      dropHint(card);
      canvas.setPointerCapture?.(event.pointerId);
      point(card, event);
    });
    if (!tap) canvas.addEventListener("pointermove", event => {
      if (active && onCover(card, event)) point(card, event);
      else card.last = undefined;
    });
    if (!tap) for (const type of ["pointerup", "pointercancel"]) {
      canvas.addEventListener(type, () => {
        active = false;
        card.last = undefined;
      });
    }
    canvas.addEventListener("keydown", event => {
      if (event.key !== "Enter" && event.key !== " ") return;
      event.preventDefault();
      if (tap) open(card);
      else reveal(card);
    });
    host.appendChild(canvas);
    if (options.hint) {
      style();
      const hint = card.hint = document.createElement("span");
      hint.setAttribute("data-lg-scratch-hint", tap ? "tap" : "");
      if (tap) addStyle("tap");
      hint.setAttribute("aria-hidden", "true");
      hint.innerHTML = hand;
      host.appendChild(hint);
    }
    if (typeof ResizeObserver === "function") new ResizeObserver(() => paint(card)).observe(host);
    paint(card);
  },
  answer() {
    for (const card of cards) if (card.caption) paint(card);
  },
  screenEnter(_index, _section, el) {
    for (const card of cards) if (el.contains(card.host)) paint(card);
  },
};
