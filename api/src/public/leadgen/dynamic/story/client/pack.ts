import { contrastRatioAA, FUNNEL_TOKEN_ROLES, type FunnelTokenRole, parseHexColor, relativeLuminance } from "../../../designs/theme";
import type { LgComponentConfig } from "../../../runtime/state";
import type { LgDynRuntime } from "../../client/hooks";
import type { ScopedVars } from "../../l1/client/fill";
import { pausesWhileTouched, swipeDirection } from "../../l3/client/slides-core";
import { EVENT_DYN_VARS } from "../../shared/actions";
import { markRuleHost } from "../../shared/part-rule";
import { roleColour, storyLookCss } from "./css";

type VisitorAction = "tap_skip" | "swipe";
type StoryPart = LgComponentConfig & {
  props: {
    slides?: { text: string }[];
    story_bars?: boolean | "below";
    logo_photo_slides?: "shown" | "hidden";
    text_comes?: "slide" | "fades_up_after" | "fades_up_during";
    photo_motion?: "still" | "slow_zoom";
    visitor_can?: VisitorAction[];
  };
  dyn?: { show_as?: { pause_while_touched?: boolean } };
};
type Caption = { text: string; part: StoryPart };
declare const window: Window & { __LG_DYN__: LgDynRuntime };
const runtime = window.__LG_DYN__;
const captions = new Map<HTMLElement, Caption>();
const mountedBars = new WeakSet<HTMLElement>();
const mountedGestures = new WeakSet<HTMLElement>();
const mountedTextMotion = new WeakSet<HTMLElement>();

function setPhotoColours(host: HTMLElement): void {
  const palette = window.getComputedStyle(host);
  const colour = (role: FunnelTokenRole) => palette.getPropertyValue("--lg-dyn-role-" + role).trim()
    || palette.getPropertyValue("--lg-role-" + role).trim();
  // Prefer the theme's reading pair. A low-contrast pair can borrow a clearer ink and shade from the same palette.
  const roles = contrastRatioAA(colour("text_primary"), colour("page_background"))?.passes
    ? ["text_primary", "page_background"] as const : FUNNEL_TOKEN_ROLES;
  const swatches = roles.flatMap(role => {
    const rgb = parseHexColor(colour(role));
    return rgb ? [{ role, luminance: relativeLuminance(rgb) }] : [];
  }).sort((a, b) => a.luminance - b.luminance);
  host.style.setProperty("--lg-story-photo-shade", roleColour(swatches[0]?.role ?? "text_primary"));
  host.style.setProperty("--lg-story-photo-ink", roleColour(swatches[swatches.length - 1]?.role ?? "page_background"));
}

function applyLook(host: HTMLElement, look: unknown): void {
  if (look !== "full_screen_photo" && look !== "card") return;
  const slides = Array.from(host.querySelectorAll<HTMLElement>("[data-lg-story-slide]"))
    .filter(slide => look === "card" || slide.querySelector("img"));
  if (!slides.length) return;
  if (!document.getElementById("lg-story-look-style")) {
    const style = document.createElement("style");
    style.setAttribute("id", "lg-story-look-style");
    style.textContent = storyLookCss;
    document.head.appendChild(style);
  }
  if (look === "full_screen_photo") setPhotoColours(host);
  for (const slide of slides) slide.setAttribute("data-lg-story-look", look);
}

function zoomPhotos(host: HTMLElement): void {
  const photos = Array.from(host.querySelectorAll("[data-lg-story-slide]")).filter(slide => slide.querySelector("img"));
  if (!photos.length) return;
  for (const slide of photos) slide.setAttribute("data-lg-story-zoom", "");
  if (document.getElementById("lg-story-photo-zoom")) return;
  const style = document.createElement("style");
  style.id = "lg-story-photo-zoom";
  const active = "[data-lg-story-zoom][data-lg-slide-active]";
  // Picture's keyframes, timing and motion preference (l5/client/motion.ts:98–101).
  // Slides' active marker removes the animation on exit and starts it again on re-entry.
  style.textContent = `@keyframes lg-dyn-picture-zoom{from{transform:scale(1)}to{transform:scale(1.08)}}
@media (prefers-reduced-motion: no-preference){
  ${active}{overflow:clip}
  ${active}:not([hidden] *,[inert] *) > img:not([data-lg-story-logo]){animation:lg-dyn-picture-zoom 12s linear forwards}
}`;
  document.head.appendChild(style);
}

function bindGestures(host: HTMLElement, choices: VisitorAction[]): void {
  const tap = choices.includes("tap_skip");
  const swipe = choices.includes("swipe");
  if ((!tap && swipe) || mountedGestures.has(host)) return;
  mountedGestures.add(host);
  let down: PointerEvent | undefined;
  host.addEventListener("pointerdown", event => {
    const target = event.target as Element;
    if (event.button !== 0 || event.isPrimary === false || target.closest('[data-lg-show-as="slides"]') !== host ||
      target.closest('[data-lg-slide-nav], input, [role="slider"]')) return;
    down = event;
  });
  host.addEventListener("pointercancel", () => { down = undefined; });
  host.addEventListener("pointerup", event => {
    const start = down;
    if (!start || start.pointerId !== event.pointerId) return;
    down = undefined;
    const dx = event.clientX - start.clientX;
    const dy = event.clientY - start.clientY;
    if (swipeDirection(dx, dy)) {
      // Disarm only a disabled swipe via Slides' pointercancel handler (slides.ts:349).
      // The physical pointerdown and pointerup still reach the deck.
      if (!swipe) host.dispatchEvent(new PointerEvent("pointercancel", {
        pointerId: event.pointerId, pointerType: event.pointerType, isPrimary: event.isPrimary,
      }));
      return;
    }
    if (!tap || Math.hypot(dx, dy) > 10 || event.timeStamp - start.timeStamp > 500) return;
    const slide = (start.target as Element).closest("[data-lg-story-slide][data-lg-slide-active]");
    if (!slide || (event.target as Element).closest("[data-lg-story-slide]") !== slide) return;
    // The next dot calls move(i) as a visitor (l3/client/slides.ts:310).
    const current = host.querySelector('[data-lg-slide-dot][aria-current="true"]');
    if (current) (current.nextElementSibling as HTMLButtonElement | null)?.click();
    else {
      // A dots-off Story still exposes tap-to-skip through the deck's directional navigation.
      const rtl = window.getComputedStyle(host).direction === "rtl";
      host.dispatchEvent(new KeyboardEvent("keydown", { key: rtl ? "ArrowLeft" : "ArrowRight" }));
    }
  }, true);
}

const barCss = `
[data-lg-story-bars]{display:flex;gap:min(4px,1%);width:100%;margin-block-end:var(--lg-space-xs,.25rem)}
[data-lg-story-bar]{flex:1 1 0;min-width:0;height:3px;border-radius:2px;overflow:hidden;background:var(--lg-dyn-role-border,var(--lg-border))}
[data-lg-story-bar]>span{display:block;height:100%;width:0;background:var(--lg-dyn-role-text_primary,var(--lg-text,currentColor))}
[data-lg-story-bar=full]>span,[data-lg-story-bar=current]>span{width:100%}
[data-lg-story-bar=current]>span{animation:lg-story-fill var(--lg-story-time) linear both}
@keyframes lg-story-fill{from{width:0}to{width:100%}}
[hidden] [data-lg-story-bar=current]>span,[inert] [data-lg-story-bar=current]>span{animation:none}
@media (prefers-reduced-motion:reduce){[data-lg-story-bar=current]>span{animation:none}}`;

function bindBarPause(host: HTMLElement, bars: NodeListOf<HTMLElement>): void {
  const fills = Array.from(bars, bar => bar.querySelector("span")!);
  const held = { pointer: false, focus: false };
  function setHeld(source: keyof typeof held, on: boolean): void {
    const wasPaused = held.pointer || held.focus;
    held[source] = on;
    const paused = held.pointer || held.focus;
    if (paused === wasPaused) return;
    fills.forEach((fill, index) => {
      if (!paused && bars[index]!.dataset.lgStoryBar === "current") {
        // End the old CSS animation before the stylesheet starts a fresh full dwell.
        fill.style.animationName = "none";
        void window.getComputedStyle(fill).animationName;
        fill.style.animationName = "";
      }
      // A visitor can select a different slide while keyboard focus holds the deck.
      fill.style.animationPlayState = paused ? "paused" : "";
    });
  }
  // Match the shared deck's hold and release events (l3/client/slides.ts:384–405).
  host.addEventListener("pointerdown", () => setHeld("pointer", true));
  for (const type of ["pointerup", "pointercancel"]) host.addEventListener(type, () => setHeld("pointer", false));
  host.addEventListener("focusin", event => {
    try {
      if ((event.target as Element).matches?.(":focus-visible") === false) return;
    } catch { /* Slides treats focus as keyboard focus when the selector is unsupported. */ }
    setHeld("focus", true);
  });
  host.addEventListener("focusout", event => {
    if (!host.contains(event.relatedTarget as Node | null)) setHeld("focus", false);
  });
}

function followDeck(host: HTMLElement, pauseWhileTouched: boolean, below: boolean): void {
  const row = host.querySelector<HTMLElement>("[data-lg-story-bars]");
  if (!row || mountedBars.has(row)) return;
  mountedBars.add(row);
  if (!document.getElementById("lg-story-bars-style")) {
    const style = document.createElement("style");
    style.id = "lg-story-bars-style";
    style.textContent = barCss;
    document.head.appendChild(style);
  }
  const slides = Array.from(host.querySelectorAll<HTMLElement>("[data-lg-story-slide]"));
  const bars = row.querySelectorAll<HTMLElement>("[data-lg-story-bar]");
  if (pauseWhileTouched) bindBarPause(host, bars);
  const sync = () => {
    const track = slides[0]?.parentElement;
    if (!track?.hasAttribute("data-lg-slide-track")) return;
    if (row.parentElement !== host) host.insertBefore(row, below ? null : host.firstChild);
    const active = slides.findIndex(slide => slide.hasAttribute("data-lg-slide-active"));
    bars.forEach((bar, index) => {
      bar.dataset.lgStoryBar = index === active ? "current" : index < active ? "full" : "empty";
    });
  };
  // L3's paint() marks the active item on autoplay, a swipe, a dot tap and screen entry.
  new MutationObserver(sync).observe(host, { subtree: true, attributes: true, attributeFilter: ["data-lg-slide-active"] });
  sync();
}

function fadeCaptions(host: HTMLElement, during: boolean): void {
  if (mountedTextMotion.has(host)) return;
  mountedTextMotion.add(host);
  if (!document.getElementById("lg-story-text-motion")) {
    const style = document.createElement("style");
    style.id = "lg-story-text-motion";
    // The theme's fade_up distance, speed and easing (l5/theme-motion.ts:20–22,60–62).
    style.textContent = `@keyframes lg-story-rise{from{opacity:0;transform:translateY(32px)}to{opacity:1;transform:none}}
@keyframes lg-story-fade{from{opacity:0}to{opacity:1}}
@keyframes lg-story-text-enter{from{opacity:0;transform:translateY(16px)}to{opacity:1;transform:none}}
@media (prefers-reduced-motion: no-preference){
  [data-lg-slide-active]:has(> [data-lg-story-text="during"]){animation:lg-story-fade var(--lg-slide-d,.4s) both;transition-delay:0s}
  [data-lg-slide-active] > [data-lg-story-text="during"]{animation:lg-story-rise var(--lg-slide-d,.4s) ease-out both}
  [data-lg-story-text="waiting"]{opacity:0}
  [data-lg-slide-active] > [data-lg-story-text="in"]{animation:lg-story-text-enter var(--lg-dyn-motion-ms,400ms) var(--lg-dyn-motion-ease,cubic-bezier(.22,1,.36,1)) backwards}
}`;
    document.head.appendChild(style);
  }
  let active: HTMLElement | null = null;
  let visit = 0;
  const sync = async () => {
    const slide = host.closest("[hidden], [inert]") ? null :
      host.querySelector<HTMLElement>("[data-lg-story-slide][data-lg-slide-active]");
    if (active === slide) return;
    active = slide;
    const thisVisit = ++visit;
    const caption = slide?.querySelector<HTMLElement>("[data-lg-story-text]");
    if (!slide || !caption) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      caption.setAttribute("data-lg-story-text", "");
      return;
    }
    if (during) {
      caption.setAttribute("data-lg-story-text", "during");
      return;
    }
    caption.setAttribute("data-lg-story-text", "waiting");
    // The deck marks the incoming slide in paint() (l3/client/slides.ts:153).
    // Its own effects include Fade's delayed opacity transition (:54–56), but exclude the photo's zoom.
    const changes = slide.getAnimations?.() ?? [];
    await Promise.all(changes.map(change => change.finished.catch(() => undefined)));
    if (visit === thisVisit) caption.setAttribute("data-lg-story-text", "in");
  };
  const observer = new MutationObserver(sync);
  observer.observe(host, { subtree: true, attributes: true, attributeFilter: ["data-lg-slide-active", "hidden", "inert"] });
  for (let parent = host.parentElement; parent; parent = parent.parentElement) {
    observer.observe(parent, { attributes: true, attributeFilter: ["hidden", "inert"] });
  }
  void sync();
}

function copyPhotoLogos(host: HTMLElement): void {
  const image = host.closest("#lg-funnel-root")?.querySelector(".lg-frame-header header.lg-header img.lg-logo-img");
  if (!image) return;
  // The frame can use different image sources at the mobile breakpoint.
  const source = image.closest("picture") ?? image;
  host.querySelectorAll<HTMLElement>("[data-lg-story-photo-logo]").forEach(slide => {
    if (slide.querySelector("[data-lg-story-logo]")) return;
    const logo = source.cloneNode(true) as HTMLElement;
    logo.setAttribute("data-lg-story-logo", "");
    logo.setAttribute("aria-hidden", "true");
    slide.style.position = "relative";
    Object.assign(logo.style, { position: "absolute", insetBlockStart: "0", justifySelf: "center",
      maxWidth: "100%", pointerEvents: "none", zIndex: "1" });
    slide.insertBefore(logo, slide.firstChild);
  });
}

function fillCaption({ text, part }: Caption, el: HTMLElement): void {
  const vars = runtime.vars as ScopedVars;
  const previous = vars.at;
  vars.at = el;
  try {
    const filled = runtime.c("formatText", text, part);
    if (filled !== undefined && filled !== el.textContent) el.textContent = filled;
  } finally {
    vars.at = previous;
  }
}
const fillCaptions = () => captions.forEach(fillCaption);

// A preceding container can load L3 first. Give that already registered deck its options before
// its initial screenEnter collects the section's decks (l3/client/slides.ts:434–455).
for (const first of Array.from(document.querySelectorAll<HTMLElement>("[data-lg-story-deck]"))) {
  const host = first.parentElement;
  if (host?.dataset.lgDyn !== "Story") continue;
  const part = { type: "Story", question_id: host.dataset.lgDynId!, props: {},
    dyn: { show_as: JSON.parse(first.dataset.lgStoryDeck!) } };
  runtime.c("decorateComponent", part, host);
}

window.addEventListener(EVENT_DYN_VARS, fillCaptions);
runtime.register("story", {
  boot() { captions.clear(); },
  renderComponent(part: StoryPart, host) {
    if (part.type !== "Story") return false;
    markRuleHost(part, host);
    const options = host.querySelector<HTMLElement>("[data-lg-story-deck]")?.dataset.lgStoryDeck;
    if (options) part.dyn = { ...part.dyn, show_as: JSON.parse(options) };
    host = host.querySelector<HTMLElement>("[data-lg-story-loop-deck]") ?? host;
    applyLook(host, part.props.look);
    if (part.props.text_comes === "fades_up_after" || part.props.text_comes === "fades_up_during") {
      fadeCaptions(host, part.props.text_comes === "fades_up_during");
    }
    if (part.props.photo_motion === "slow_zoom") zoomPhotos(host);
    if (part.props.visitor_can) bindGestures(host, part.props.visitor_can);
    if (part.props.story_bars) followDeck(host, pausesWhileTouched(part.dyn?.show_as), part.props.story_bars === "below");
    if (part.props.logo_photo_slides === "shown") copyPhotoLogos(host);
    const elements = host.querySelectorAll<HTMLElement>("[data-lg-story-text]");
    part.props.slides?.forEach(({ text }, i) => {
      const el = elements[i];
      if (el && text.includes("{{")) {
        const caption = { text, part };
        captions.set(el, caption);
        fillCaption(caption, el);
      }
    });
    return true;
  },
  screenEnter: fillCaptions,
});
