import type { LgComponentConfig } from "../../../runtime/state";
import type { LgDynHooks, LgDynRuntime } from "../../client/hooks";

declare const window: Window & { __LG_DYN__: LgDynRuntime };

type FoldOptions = {
  mode: string;
  first_open?: boolean;
  single_open?: boolean;
  open_title?: string;
  open_sign?: "arrow" | "plus_minus";
  opening?: "instant" | "smooth";
  fold_look?: "lines" | "cards" | "plain";
};
type FoldComponent = LgComponentConfig & { dyn_id?: string; dyn?: { show_as?: FoldOptions } };
type SetExpanded = (expanded: boolean, animate: boolean) => void;

const textTypes = ["TextBlock", "QuestionHeadline", "Subheadline"];
const resets = new WeakMap<HTMLElement, () => void>();
let nextBodyId = 0;

export function pickTitleIndex(childTypes: string[]): number {
  return childTypes.findIndex(type => textTypes.includes(type));
}

export function nextOpenSet(open: number[], clicked: number, single: boolean): number[] {
  if (open.includes(clicked)) return single ? [] : open.filter(index => index !== clicked);
  return single ? [clicked] : [...open, clicked];
}

const foldStyle = `
[data-lg-fold-toggle]{display:flex;align-items:center;justify-content:space-between;gap:var(--lg-space-sm, .75em);width:100%;padding:var(--lg-space-md, .75em) 0;border:0;background:transparent;color:var(--lg-dyn-ink-on-card_background,inherit);font:inherit;text-align:start;cursor:pointer}
[data-lg-show-as="collapsible"]>*+*>[data-lg-fold-toggle]{border-block-start:1px solid var(--lg-dyn-ink-on-page_background,var(--lg-dyn-role-border, #d8dde6))}
[data-lg-fold-toggle]>svg{flex:none;width:1.25em;height:1.25em}
[data-lg-fold-toggle][aria-expanded="true"]>svg{transform:rotate(180deg)}
[data-lg-fold-body]:not([hidden]){display:grid;grid-template-rows:0fr}
[data-lg-fold-toggle][aria-expanded="true"]+[data-lg-fold-body]{grid-template-rows:1fr}
[data-lg-fold-body]>div{min-height:0;overflow:hidden}
[data-lg-fold-motion="true"]>*>[data-lg-fold-toggle]>svg{transition:transform var(--lg-dyn-motion-ms, 300ms) var(--lg-dyn-motion-ease, ease)}
[data-lg-fold-motion="true"]>*>[data-lg-fold-body]{transition:grid-template-rows var(--lg-dyn-motion-ms, 300ms) var(--lg-dyn-motion-ease, ease)}`;

const lookStyle = `
[data-lg-fold-look="cards"]{gap:var(--lg-space-sm, .75em)!important}
.lg-card-panel[data-lg-fold-look="cards"]:not([hidden]){display:grid}
[data-lg-fold-look]>[data-lg-fold-item]>[data-lg-fold-toggle]{border-block-start:0}
[data-lg-fold-look="cards"]>[data-lg-fold-item]{box-sizing:border-box;background:var(--lg-dyn-role-card_background,var(--lg-card))!important;border:1px solid var(--lg-dyn-role-border,var(--lg-border))!important;border-radius:var(--lg-radius-md, .5em);padding-inline:var(--lg-space-md, .75em)}
[data-lg-fold-look="plain"]>[data-lg-fold-item]{background:none!important;border:0!important;box-shadow:none!important}`;

function installStyle(id: string, css: string): void {
  if (document.getElementById(id)) return;
  const style = document.createElement("style");
  style.setAttribute("id", id);
  style.textContent = css;
  document.head.appendChild(style);
}

// A title may sit inside wrappers. Whitespace alongside that path alone
// doesn't make an answer, and an element such as an image needs no text.
function hasBody(item: Element, title: Element): boolean {
  let child: Node = title;
  while (child !== item && child.parentNode) {
    const siblings = Array.from(child.parentNode.childNodes);
    const hasContent = siblings.some(node => node !== child &&
      (node.nodeType === 1 || (node.nodeType === 3 && node.textContent?.trim())));
    if (hasContent) return true;
    child = child.parentNode;
  }
  return false;
}

function buildFold(item: Element, title: HTMLElement, onToggle: () => void, options: FoldOptions): SetExpanded {
  const id = "lg-l3-fold-" + ++nextBodyId;
  const toggle = document.createElement("button");
  toggle.setAttribute("type", "button");
  toggle.setAttribute("data-lg-fold-toggle", "");
  toggle.setAttribute("id", id + "-toggle");
  toggle.setAttribute("aria-controls", id);
  toggle.appendChild(title);
  // R3 N-7a: the second title replaces the title while the item is open.
  // It takes the title's tag, class and style, so the theme look stays.
  let alternate: HTMLElement | undefined;
  if (options.open_title) {
    alternate = document.createElement(title.tagName);
    alternate.className = title.className;
    alternate.setAttribute("style", title.getAttribute("style") || "");
    alternate.setAttribute("data-lg-fold-open-title", "");
    alternate.textContent = options.open_title;
    toggle.appendChild(alternate);
  }

  const svgNS = "http://www.w3.org/2000/svg";
  const sign = document.createElementNS(svgNS, "svg");
  sign.setAttribute("aria-hidden", "true");
  sign.setAttribute("focusable", "false");
  sign.setAttribute("viewBox", "0 0 24 24");
  sign.setAttribute("fill", "none");
  sign.setAttribute("stroke", "currentColor");
  sign.setAttribute("stroke-width", "2");
  const path = document.createElementNS(svgNS, "path");
  const plusMinus = options.open_sign === "plus_minus";
  if (plusMinus) sign.setAttribute("style", "transform:none");
  else path.setAttribute("d", "m6 9 6 6 6-6");
  sign.appendChild(path);
  toggle.appendChild(sign);

  const body = document.createElement("div");
  body.setAttribute("data-lg-fold-body", "");
  body.setAttribute("id", id);
  body.setAttribute("role", "region");
  body.setAttribute("aria-labelledby", toggle.id);
  // One clipped grid child lets any number of original nodes fold together.
  const content = document.createElement("div");
  while (item.firstChild) content.appendChild(item.firstChild);
  body.appendChild(content);
  item.appendChild(toggle);
  item.appendChild(body);
  toggle.addEventListener("click", onToggle);

  let revision = 0;
  return (expanded, animate) => {
    const change = ++revision;
    if (expanded && body.hidden) {
      body.hidden = false;
      // Commit the collapsed row before starting its opening transition.
      if (animate) body.getBoundingClientRect();
    }
    toggle.setAttribute("aria-expanded", String(expanded));
    if (plusMinus) path.setAttribute("d", expanded ? "M5 12h14" : "M5 12h14M12 5v14");
    if (alternate) {
      alternate.style.display = expanded ? "" : "none";
      title.style.display = expanded ? "none" : "";
    }
    body.inert = !expanded;
    if (expanded) return;

    const transition = animate ? body.getAnimations?.().find(animation =>
      "transitionProperty" in animation && animation.transitionProperty === "grid-template-rows") : undefined;
    if (transition) {
      // Hiding a section can cancel the transition. Reopening the item while
      // it closes supersedes it, so only the current close may hide the body.
      const hide = () => { if (change === revision) body.hidden = true; };
      void transition.finished.then(hide, hide);
    } else body.hidden = true;
  };
}

export const collapsibleHooks: Partial<LgDynHooks> = {
  decorateComponent(comp: FoldComponent, el) {
    const options = comp.dyn?.show_as;
    if (options?.mode !== "collapsible" || resets.has(el)) return;
    installStyle("lg-l3-fold", foldStyle);
    el.setAttribute("data-lg-show-as", "collapsible");
    const { fold_look, opening } = options;
    const customLook = fold_look === "cards" || fold_look === "plain";
    if (customLook) {
      installStyle("lg-l3-fold-looks", lookStyle);
      el.setAttribute("data-lg-fold-look", fold_look);
    }
    const part = comp.dyn_id || comp.question_id;
    const folds = new Map<number, SetExpanded>();
    let open: number[] = [];

    function show(next: number[], visitor: boolean): void {
      // An explicit Smooth respects reduced motion. Legacy folds use the theme's motion policy.
      const animate = visitor && opening !== "instant" && !(window.matchMedia("(prefers-reduced-motion: reduce)").matches &&
        (opening === "smooth" || window.getComputedStyle(el).getPropertyValue("--lg-dyn-motion-reduce").trim() !== "0"));
      el.setAttribute("data-lg-fold-motion", String(animate));
      folds.forEach((setExpanded, index) => {
        const expanded = next.includes(index);
        if (!visitor || expanded !== open.includes(index)) setExpanded(expanded, animate);
      });
      open = next;
    }

    // A part whose own children are the title and the answer (no item
    // wrappers) folds as one item: wrap them so the item shape stays the same.
    const directParts = Array.from(el.children).filter(child => child.hasAttribute("data-component-type"));
    const hasItemTitle = Array.from(el.children).some(child => pickTitleIndex(
      Array.from(child.querySelectorAll("[data-component-type]")).map(node => node.getAttribute("data-component-type")!)) >= 0);
    // The review stacks share the leading title. Their initials belong in the body.
    const partType = (node: Element) => node.getAttribute("data-component-type") ?? node.getAttribute("data-lg-dyn");
    const reviewParts = Array.from(el.children).filter(child => partType(child) !== null);
    const groupedReviews = comp.type === "Stack" && options.open_title?.trim() &&
      reviewParts.length > 1 && partType(reviewParts[0]!) === "TextBlock" &&
      reviewParts.slice(1).every(stack => {
        if (partType(stack) !== "Stack") return false;
        const types = Array.from(stack.querySelectorAll("[data-component-type], [data-lg-dyn]"), partType);
        const rating = types.indexOf("Rating");
        return rating >= 0 && types.slice(rating + 1).includes("TextBlock");
      });
    if ((!hasItemTitle || groupedReviews) && directParts.length > 1 &&
      pickTitleIndex(directParts.map(node => node.getAttribute("data-component-type")!)) >= 0) {
      const wrapper = document.createElement("div");
      while (el.firstChild) wrapper.appendChild(el.firstChild);
      el.appendChild(wrapper);
    }

    Array.from(el.children).forEach((item, index) => {
      const parts = Array.from(item.querySelectorAll("[data-component-type]"));
      const title = parts[pickTitleIndex(parts.map(node => node.getAttribute("data-component-type")!))] as HTMLElement | undefined;
      if (!title || !hasBody(item, title)) return;
      if (customLook) item.setAttribute("data-lg-fold-item", "");
      folds.set(index, buildFold(item, title, () => {
        show(nextOpenSet(open, index, options.single_open === true), true);
        if (open.includes(index)) {
          window.__LG_DYN__.emit("collapsible_opened", { part, index, text: (title.textContent ?? "").trim().slice(0, 100) });
        }
      }, options));
    });

    const reset = () => show(options.first_open && folds.has(0) ? [0] : [], false);
    resets.set(el, reset);
    reset();
  },
  screenEnter(_index, _section, el) {
    el.querySelectorAll<HTMLElement>('[data-lg-show-as="collapsible"]').forEach(root => resets.get(root)?.());
  },
};
