import type { LgAnswerEntry, LgComponentConfig, LgSectionConfig } from "../../../runtime/state";
import { showRuntimeNotice } from "../../../runtime/render";
import { groupSubfields } from "../../../runtime/validation";
import type { LgDynEngineApi, LgDynHooks, LgDynRuntime } from "../../client/hooks";
import { ACTION_APPLY_PRICE_LIST, ACTION_CLOSE_POPUP, ACTION_OPEN_POPUP } from "../../shared/actions";
import { L4_KEYS, type ButtonAction } from "../shared/types";

type PublishedAction = Omit<ButtonAction, "icon"> & { icon_svg?: string; icon_place?: "left" | "right" };
type ButtonComponent = LgComponentConfig & { dyn?: { [L4_KEYS.action]?: PublishedAction } };
type Section = LgSectionConfig & { display_mode?: string };

declare const window: Window & { __LG_DYN__: LgDynRuntime };
const runtime = window.__LG_DYN__;
const hosts = new Map<LgSectionConfig, HTMLElement>();
let engine: LgDynEngineApi;
let sectionId: string;
let jump: { from: number; to: number } | undefined;

function pageSections() {
  return engine.config.sections.flatMap((section: Section, index) => {
    const el = hosts.get(section);
    return section.display_mode !== "popup" && el && !el.hidden ? [{ index, el }] : [];
  });
}

function pageHasErrors(): boolean {
  return pageSections().some(({ el }) => el.querySelector('[aria-invalid="true"]') ||
    Array.from(el.querySelectorAll<HTMLElement>("[data-lg-error-for]")).some(slot => !slot.hidden));
}

function notice(message: string): void {
  const el = engine.sectionEl(engine.current());
  if (el) showRuntimeNotice(el, message);
}

function writeValue(input: HTMLInputElement, value: string): void {
  input.value = value;
  input.dispatchEvent(new Event("input", { bubbles: true }));
  input.dispatchEvent(new Event("change", { bubbles: true }));
}

function inputField(input: HTMLInputElement, section: LgSectionConfig): string | undefined {
  const field = input.closest("[data-lg-field]")?.getAttribute("data-lg-field");
  if (field) return field;
  const question = input.closest("[data-lg-question]")?.getAttribute("data-lg-question");
  if (!question) return;
  const component = section.components.find(part => part.question_id === question);
  const slot = input.getAttribute("data-name-field");
  if (!component?.internal_field && component?.type === "NameFieldsGroup" && (slot === "first" || slot === "last")) {
    return groupSubfields(component)?.[slot === "first" ? 0 : 1] ?? slot;
  }
  return component?.internal_field;
}

type Cleared = {
  typed: Map<HTMLInputElement, { draft: string; recorded?: string }>;
  picks: HTMLElement[];
  taken?: Record<string, LgAnswerEntry>;
};

// Choices, lists, ticks and sliders. A list's options answer through the list.
function isPick(el: HTMLInputElement): boolean {
  if (el.hasAttribute("data-lg-choice")) return el.localName !== "option";
  return el.localName === "select" || el.type === "range" || !!el.closest(".lg-range");
}

// Without the live list Make, Year and Model are plain boxes. What hangs on a
// skipped Make or Year goes, and comes back, with it, as with the list. One
// the visitor emptied is stored as "" and counts as skipped too, but what was
// given after that stays: an earlier Skip leaves the same "".
function hangingOn(page: ReturnType<typeof pageSections>): HTMLInputElement[] {
  if (engine.config.vehicle) return [];
  const answers = engine.answers();
  const skipped = page.flatMap(({ el }) => Array.from(el.querySelectorAll("[data-lg-vehicle]")))
    .map(question => question.getAttribute("data-lg-field")).filter(field => field && field in answers);
  return Array.from(document.querySelectorAll<HTMLInputElement>("[data-lg-vehicle] [data-lg-input]")).filter(input => {
    const question = input.closest("[data-lg-vehicle]")!;
    const field = question.getAttribute("data-lg-field");
    const given = engine.entry?.(field ?? "")?.answered_at ?? 0;
    return ["data-lg-vmake", "data-lg-vyear"].some(name => {
      const on = question.getAttribute(name);
      return on && on !== field && skipped.includes(on) && (!!answers[on] || given <= (engine.entry?.(on)?.answered_at ?? given));
    });
  });
}

// Skipped values go before the tap is reported: no call may carry them.
function clearPage(): Cleared {
  const page = pageSections();
  const picks = page.flatMap(({ el }) =>
    Array.from(el.querySelectorAll<HTMLInputElement>("[data-lg-choice],[data-lg-input]")).filter(isPick)).concat(hangingOn(page));
  // Picks go first: clearing a typed value is reported to the packs.
  // They leave the store silently, as writing a value into them would send one.
  const cleared: Cleared = { typed: new Map(), picks, taken: engine.takeBack?.(picks) };
  const answers = engine.answers();
  for (const { el, index } of page) el.querySelectorAll<HTMLInputElement>("[data-lg-input]").forEach(input => {
    // A checkbox records its checked bit, not a value.
    if (picks.includes(input) || input.type === "checkbox" || input.type === "radio") return;
    const field = inputField(input, engine.config.sections[index]!);
    const answer = field ? answers[field] : input.value;
    const recorded = typeof answer === "string" || typeof answer === "number" ? String(answer) : undefined;
    if (!input.value && !recorded) return;
    cleared.typed.set(input, { draft: input.value, recorded });
    if (recorded !== undefined) writeValue(input, "");
    else input.value = "";
  });
  return cleared;
}

function skipQuestion(cleared: Cleared): void {
  const page = pageSections();
  const from = engine.current();
  const after = page[page.length - 1]?.index ?? from;
  const order = engine.order?.(); // Set once an answer led to another funnel.
  const candidates = order ? order.slice(order.indexOf(after) + 1) : engine.config.sections.flatMap((section: Section, i) => i > after && section.display_mode !== "popup" ? [i] : []);
  for (const to of candidates) {
    engine.goTo(to);
    if (engine.current() !== from) return;
  }
  // No later screen, or every one is hidden by its rule: finish as Continue does.
  engine.next();
  // An accepted Continue can stay on this page while it waits for the server.
  if (!pageHasErrors()) return;
  engine.takeBack?.(cleared.picks, cleared.taken);
  for (const [input, { draft, recorded }] of cleared.typed) {
    if (recorded !== undefined) writeValue(input, recorded);
    // Restored visits can have a stored answer and a still-blank control.
    if (input.value !== draft) input.value = draft;
  }
  notice("There isn't another screen to skip to.");
}

// "Then go to" (after an action that stays on the page) leaves a visitor who is
// already on that screen where they are.
function goToScreen(screen?: string, then?: boolean): void {
  const from = engine.current();
  const to = engine.config.sections.findIndex((section: Section) =>
    section.section_public_id === screen && section.display_mode !== "popup");
  if (then && to === from) return;
  if (to < 0 || to === from) return notice("That screen is unavailable.");
  jump = { from, to };
  engine.next();
  // A valid tap while the attempt is being bound will be replayed by the
  // engine. A failed tap must never redirect a later ordinary Continue.
  if (jump && pageHasErrors()) jump = undefined;
}

// "Scroll to a part on this screen": the part's top lands below any bar pinned
// to the top (L3 Stick > Top), which stays on screen while the page scrolls.
// The Studio picks a part by its question id. A catalog part carries it as
// data-question-id; a dynamic part (Checkout, Visual, ...) renders its part id
// as data-lg-dyn-id, published as dyn_id beside the question id.
function partIds(part: string): Set<string> {
  const ids = new Set([part]);
  const walk = (list: unknown): void => {
    if (!Array.isArray(list)) return;
    for (const node of list as Array<LgComponentConfig & { dyn_id?: unknown; children?: unknown }>) {
      if (node?.question_id === part && typeof node.dyn_id === "string") ids.add(node.dyn_id);
      walk(node?.children);
    }
  };
  for (const section of engine.config.sections) walk(section.components);
  return ids;
}

function scrollToPart(part: string | undefined, from: HTMLElement): void {
  if (!part) return;
  const ids = partIds(part);
  const find = (root: ParentNode) => Array.from(root.querySelectorAll<HTMLElement>("[data-question-id],[data-lg-dyn-id]"))
    .find(node => (node.getAttribute("data-question-id") === part || ids.has(node.getAttribute("data-lg-dyn-id") ?? "")) &&
      !node.closest("[hidden]"));
  const target = find(from.closest("[data-lg-section]") ?? document) ?? find(document);
  if (!target) return;
  const own = target.closest("[data-lg-stick-active=top]");
  let offset = 0;
  document.querySelectorAll<HTMLElement>("[data-lg-stick-active=top]").forEach(bar => {
    if (bar !== own && !bar.closest("[hidden]")) offset = Math.max(offset, bar.getBoundingClientRect().height);
  });
  target.style.scrollMarginTop = offset + "px";
  const still = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
  target.scrollIntoView({ block: "start", behavior: still ? "auto" : "smooth" });
}

function perform(action: PublishedAction, el: HTMLElement, cleared?: Cleared): void {
  switch (action.do) {
    case "continue":
      // The engine's next() calls handleContinue, including validation and moments.
      engine.next();
      break;
    case "scroll":
      scrollToPart(action.part, el);
      break;
    case "go_to":
      goToScreen(action.screen);
      break;
    case "skip":
      skipQuestion(cleared!);
      break;
    case "popup_open":
      runtime.actions[ACTION_OPEN_POPUP]?.({ section: action.popup, via: "button" });
      break;
    case "popup_close":
      runtime.actions[ACTION_CLOSE_POPUP]?.({});
      break;
    case "price_list":
      runtime.actions[ACTION_APPLY_PRICE_LIST]?.({ list: action.list });
      if (action.close_popup !== false) runtime.actions[ACTION_CLOSE_POPUP]?.({});
      if (action.then_popup) runtime.actions[ACTION_OPEN_POPUP]?.({ section: action.then_popup, via: "button" });
      break;
  }
  if (action.then_screen) goToScreen(action.then_screen, true);
}

// A placeholder has no tap target. A rendered picture supplies its accessible
// text, including the site name when the renderer draws the logo as text.
export function tapLabel(comp: ButtonComponent, el: HTMLElement, label: Element | null): string | undefined {
  if (comp.type === "ContinueButton") {
    return typeof comp.props?.label === "string" ? comp.props.label : (label ?? el).textContent ?? "";
  }
  if (el.getAttribute("data-placeholder") === "true") return undefined;
  if (comp.type === "Rating") {
    const action = comp.dyn?.[L4_KEYS.action]?.do;
    if (action !== "link" && action !== "popup_open") return undefined;
    const rating = el.querySelector(".lg-dyn-rating") ?? el;
    // Stars carry their own accessible name. The avatar alone is decorative.
    return rating.getAttribute("aria-label") || (action === "link" ? "Open a link" : "Open a pop-up");
  }
  return el.querySelector("img")?.getAttribute("alt") ?? el.textContent ?? "";
}

export const hooks: Partial<LgDynHooks> = {
  boot(api) {
    engine = api;
    jump = undefined;
    hosts.clear();
  },
  decorateSection(section, el) {
    sectionId = section.section_public_id;
    hosts.set(section, el);
    el.addEventListener("click", event => {
      if (jump && (event.target as Element | null)?.closest?.("[data-lg-continue]")) jump = undefined;
    });
  },
  beforeNext(index) {
    const requested = jump;
    if (!requested) return;
    jump = undefined;
    if (requested.from !== index) return;
    // handleContinue has checked every visible section and painted its field
    // errors before this hook. Consume this one destination instead of advance.
    if (engine.sectionEl(requested.to)?.hidden) engine.goTo(requested.to);
    if (engine.current() === index) notice("That screen is unavailable.");
    return false;
  },
  answer() {
    // A deferred Continue can discover an unanswered sibling when the page
    // plan arrives. Editing that error starts a fresh navigation intent.
    if (jump && pageHasErrors()) jump = undefined;
  },
  screenLeave(index) {
    if (jump?.from === index) jump = undefined;
  },
  back() {
    jump = undefined;
  },
  decorateComponent(comp: ButtonComponent, el) {
    if (comp.type === "GetApp") return;
    const action = comp.dyn?.[L4_KEYS.action];
    if (!action) return;
    const label = el.querySelector(".lg-btn-label");
    if (action.icon_svg && !el.querySelector(".lg-l4-icon")) {
      // The worker resolves every glyph from its icon catalog.
      const icon = `<span class="lg-l4-icon" aria-hidden="true">${action.icon_svg}</span>`;
      const right = action.icon_place === "right";
      if (label) label.insertAdjacentHTML(right ? "afterend" : "beforebegin", icon);
      else el.insertAdjacentHTML(right ? "beforeend" : "afterbegin", icon);
    }
    if (action.do === "continue" && comp.type === "ContinueButton") return;
    const authoredLabel = tapLabel(comp, el, label);
    if (authoredLabel === undefined) return;
    if (comp.type === "ContinueButton") {
      el.removeAttribute("data-lg-continue");
      el.setAttribute("type", "button");
    } else {
      el.setAttribute("role", "button");
      el.setAttribute("tabindex", "0");
      if (comp.type === "Rating") el.setAttribute("aria-label", authoredLabel);
      el.style.cursor = "pointer";
      el.addEventListener("keydown", event => {
        if (event.target !== el || (event.key !== "Enter" && event.key !== " ")) return;
        event.preventDefault();
        if (!event.repeat) el.click();
      });
    }
    // A plain "Close the pop-up" button dismisses it: L7 does not count it as a conversion.
    if (action.do === "popup_close") el.setAttribute("data-lg-dyn-close", "");
    if (action.do === "link" || action.do === "copy") {
      // link-copy.ts handles the tap itself. Go on after its handler has run.
      if (action.then_screen) el.addEventListener("click", () => setTimeout(goToScreen, 0, action.then_screen, true));
      return;
    }

    // A pop-up button belongs to the decorated section even while the engine
    // has a different screen selected behind the pop-up.
    const section = sectionId;
    // Keep the field focused: leaving it would report a typed email before the tap can clear it.
    if (action.do === "skip") el.addEventListener("mousedown", event => event.preventDefault());
    el.addEventListener("click", event => {
      event.preventDefault();
      event.stopPropagation();
      jump = undefined;
      const cleared = action.do === "skip" ? clearPage() : undefined;
      runtime.emit("button_tapped", {
        section, part: comp.question_id, action: action.do, label: authoredLabel,
      });
      perform(action, el, cleared);
    });
  },
};
export const css = "";
