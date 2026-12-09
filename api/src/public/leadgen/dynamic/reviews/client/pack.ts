import type { LgComponentConfig } from "../../../runtime/state";
import type { LgDynRuntime } from "../../client/hooks";
import { markRuleHost } from "../../shared/part-rule";
import { applyReviewStyles } from "./css";

declare const window: Window & { __LG_DYN__: LgDynRuntime };
type ReviewsPart = LgComponentConfig & { dyn?: { show_as?: unknown } };
const runtime = window.__LG_DYN__;
const defaultSlides = { mode: "slides", peek: true };
const shuffledHosts = new WeakSet<HTMLElement>();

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

function renderComponent(comp: ReviewsPart, host: HTMLElement): boolean {
  if (comp.type !== "Reviews") return false;
  markRuleHost(comp, host);
  if (comp.props.order === "shuffled") shuffleCards(host, comp.props.layout);
  applyReviewStyles(host, comp.props);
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

runtime.register("reviews", { renderComponent });
