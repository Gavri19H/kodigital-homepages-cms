import { conditionMet } from "../../../runtime/dependencies";
import type { LgComponentConfig } from "../../../runtime/state";
import type { LgDynEngineApi, LgDynRuntime } from "../../client/hooks";
import { markRuleHost } from "../../shared/part-rule";
import { applyReviewStyles } from "./css";

declare const window: Window & { __LG_DYN__: LgDynRuntime };
type ReviewsPart = LgComponentConfig & { dyn?: { show_as?: unknown } };
type Rule = Parameters<typeof conditionMet>[0];
const runtime = window.__LG_DYN__;
const defaultSlides = { mode: "slides", peek: true };
const shuffledHosts = new WeakSet<HTMLElement>();
// R6-P11: hosts whose cards follow a review's own rule (K7a-23) or the Show at most limit (KR6-P11-01).
const picked = new Map<HTMLElement, ReviewsPart>();
let engine: LgDynEngineApi | undefined;

function shuffleCards(host: HTMLElement, layout: unknown): void {
  if (shuffledHosts.has(host)) return;
  const parent = layout === "grid" ? host.querySelector(".lg-grid-container") : host;
  if (!parent) return;
  const cards = Array.from(parent.children).filter((card): card is HTMLElement => card.hasAttribute("data-lg-review-card"));
  if (cards.length < 2) return;

  // Only a stack has an inline margin between cards. Keep that gap with its position.
  const stackGap = cards[1]!.style.marginBlockStart;
  for (let i = cards.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [cards[i], cards[j]] = [cards[j]!, cards[i]!];
  }
  cards.forEach((card, i) => {
    if (stackGap) card.style.marginBlockStart = i === 0 ? "" : stackGap;
    parent.appendChild(card);
  });
  shuffledHosts.add(host);
}

// A review with a rule shows only while it is met; then at most Show at most cards show, in the (shuffled) order.
// A deck is built once from its cards, so a carousel drops the cards it does not show before the deck mounts.
function pickCards(comp: ReviewsPart, host: HTMLElement): void {
  const reviews = Array.isArray(comp.props.reviews) ? comp.props.reviews as { conditional?: Rule }[] : [];
  const most = typeof comp.props.show_at_most === "number" ? comp.props.show_at_most : Infinity;
  const answers = engine?.answers() ?? {};
  let shown = 0;
  host.querySelectorAll<HTMLElement>("[data-lg-review-card]").forEach(card => {
    const index = card.getAttribute("data-lg-review-rule");
    const rule = index === null ? undefined : reviews[Number(index)]?.conditional;
    const show = (!rule || conditionMet(rule, answers)) && shown < most;
    if (show) shown++;
    if (comp.props.layout === "carousel" && !show) card.remove();
    else {
      // Inline grid layout overrides the browser's hidden rule. Restore
      // the layout when a changed answer or shuffle brings this card back.
      card.hidden = !show;
      card.style.display = show ? "grid" : "none";
    }
  });
}

// KR6-P11-02: a More / Less button under each review text that is cut.
function moreButtons(host: HTMLElement): void {
  host.querySelectorAll<HTMLElement>("[data-lg-review-clamp]").forEach(text => {
    if (text.nextElementSibling?.hasAttribute("data-lg-review-more") || text.scrollHeight <= text.clientHeight + 1) return;
    const button = document.createElement("button");
    button.type = "button";
    button.setAttribute("data-lg-review-more", "");
    button.setAttribute("aria-expanded", "false");
    button.style.cssText = "justify-self:start;padding:0;border:0;background:none;color:inherit;font:inherit;font-weight:600;" +
      "text-decoration:underline;cursor:pointer";
    button.textContent = "More";
    button.addEventListener("click", () => {
      const open = button.getAttribute("aria-expanded") !== "true";
      text.style.webkitLineClamp = open ? "unset" : "4";
      text.style.overflow = open ? "visible" : "hidden";
      button.setAttribute("aria-expanded", String(open));
      button.textContent = open ? "Less" : "More";
    });
    text.after(button);
  });
}

// KR6-P11-04: on phones a touch swipe no longer moves the deck. Its own pointer handlers (l3/client/slides.ts) see a
// cancelled touch, so dots, arrows, auto-play and Pause while touched keep working.
function stopPhoneSwipe(host: HTMLElement): void {
  host.setAttribute("data-lg-review-no-swipe", "");
  host.addEventListener("pointerup", event => {
    if (event.pointerType !== "touch") return;
    host.dispatchEvent(new PointerEvent("pointercancel", { pointerId: event.pointerId, pointerType: "touch", bubbles: false }));
  }, true);
  if (!document.getElementById("lg-dyn-review-no-swipe")) {
    const style = document.createElement("style");
    style.id = "lg-dyn-review-no-swipe";
    style.textContent = "@media (pointer:coarse){[data-lg-review-no-swipe] [data-lg-slide-track]{touch-action:pan-y pinch-zoom;" +
      "overflow-x:hidden!important}}";
    document.head.append(style);
  }
}

function renderComponent(comp: ReviewsPart, host: HTMLElement): boolean {
  if (comp.type !== "Reviews") return false;
  markRuleHost(comp, host);
  if (comp.props.order === "shuffled") shuffleCards(host, comp.props.layout);
  if (comp.props.show_at_most !== undefined || host.querySelector("[data-lg-review-rule]")) {
    pickCards(comp, host);
    if (comp.props.layout !== "carousel") picked.set(host, comp);
  }
  applyReviewStyles(host, comp.props);
  if (comp.props.long_text === "more") requestAnimationFrame(() => moreButtons(host));
  if (comp.props.layout === "carousel" && comp.props.phone_swipe === false) stopPhoneSwipe(host);
  // A later Slides registration replays boot against this same public part.
  if (comp.props.layout === "carousel" && !comp.dyn?.show_as) {
    comp.dyn = { ...comp.dyn, show_as: defaultSlides };
  }
  return true;
}

if (typeof document !== "undefined") {
  const cards = document.querySelectorAll<HTMLElement>('[data-lg-dyn="Reviews"] [data-lg-review-slides]');
  const url = cards[0]?.dataset.lgReviewSlides;
  // Use the hashed local asset rule from l10/client/pack.ts:45 for this pack.
  if (url && /^\/lg\/runtime\/dyn\/l3-containers\.[0-9a-f]{8}\.js$/.test(url)) {
    if (document.querySelector(`script[src="${url}"]`)) {
      // A preceding Slides part may have registered first. Mount these decks
      // before its screenEnter collects the visible decks (l3/client/slides.ts).
      cards.forEach(card => {
        const host = card.parentElement;
        if (host?.dataset.lgDyn !== "Reviews") return;
        const props = card.hasAttribute("data-lg-review-shuffle") ? { order: "shuffled" } : {};
        const part = { type: "Reviews", question_id: host.dataset.lgDynId!, props, dyn: { show_as: defaultSlides } };
        if (props.order === "shuffled") renderComponent(part, host);
        runtime.c("decorateComponent", part, host);
      });
    } else {
      runtime.loadPack(url).catch(error => console.warn("l3-containers", error));
    }
  }
}

runtime.register("reviews", {
  boot(api) { engine = api; },
  renderComponent,
  // A stack or grid follows later answers on the same screen.
  answer() { picked.forEach((comp, host) => { if (host.isConnected) pickCards(comp, host); else picked.delete(host); }); },
  screenEnter() { picked.forEach((comp, host) => { if (host.isConnected) pickCards(comp, host); }); },
});
