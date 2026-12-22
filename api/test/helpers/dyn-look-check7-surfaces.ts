import type { Page } from "playwright";
import type { LeadgenChoice } from "../../src/public/leadgen/components/content-schema";
import { ACTION_OPEN_POPUP, EVENT_VISUAL_FINISHED } from "../../src/public/leadgen/dynamic/shared/actions";
import { roleSelectors } from "../../src/public/leadgen/look/roles";
import { MEDIA_PENDING_REF } from "../../src/public/view-models/media-url";
import { makePart } from "./dyn-look-check7-inputs";

type Obj = Record<string, unknown>;
const props = (node: Obj): Obj => (node.props ??= {}) as Obj;
const dyn = (node: Obj): Obj => (props(node).dyn ??= {}) as Obj;

// Scope child ids to the parent, independent of the catalogue's serial numbers.
function textChild(parent: Obj, role: "heading" | "body", text: string): Obj {
  const child = makePart("part-text", 0);
  child.question_id = `${parent.question_id}_${role}`;
  Object.assign(props(child), { role, text });
  return child;
}

function withCopy(node: Obj): void {
  node.children = [textChild(node, "heading", "Overview"), textChild(node, "body", "More details")];
}

function withAnswerToast(node: Obj): void {
  const choice = makePart("part-choice", 0);
  choice.question_id = `${node.question_id}_toast`;
  choice.internal_field = `field_${choice.question_id}`;
  dyn(choice).after_answer = {
    then: "message_stay",
    messages: Object.fromEntries((choice.choices as LeadgenChoice[]).map(({ value, label }) =>
      [String(value), { text: label }])),
  };
  node.children = [textChild(node, "heading", "Choose an option"), choice];
}

function withPlans(node: Obj): void {
  const addon = props(node).mode === "one_tap";
  const first = addon ? "extra_a" : "plan_a";
  const second = addon ? "extra_b" : "plan_b";
  Object.assign(props(node), {
    source: { offer: "lgpo_" + "0".repeat(26) },
    products: [first, second],
    picked_first: second,
    items: { [first]: { name: "Option A" }, [second]: { name: "Option B", badge: "Featured" } },
  });
}

export const parts: Readonly<Record<string, (node: Obj) => void>> = {
  "part-picture": node => { props(node).logoMediaId = MEDIA_PENDING_REF; },
  "part-beforeafter": node => {
    props(node).logoMediaId = "check7/left.webp";
    // An authored height enables Studio's custom slider, including the drag handle.
    dyn(node).compare = {
      right: "check7/right.webp", height_px: 240,
      left_label: "Before", left_caption: "First view", right_label: "After", right_caption: "Second view",
    };
  },
  "part-divider": () => {}, // Studio seeds the line variant.
  "part-card": node => {
    withCopy(node);
    for (const child of node.children as Obj[]) child.layout = { row: "pair" };
  },
  "part-group": withAnswerToast,
  "part-columns": withCopy,
  "part-grid": withCopy,
  "part-slides": withCopy,
  // Start closed so the visitor's click, including the expanded state, is observable.
  "part-foldout": withCopy,
  "part-sticky": withCopy,
  "part-reviews": node => {
    // Start each card with its quote so the previous card can supply the gap.
    props(node).stars_shown = false;
    props(node).reviews = [
      { stars: 5, name: "Reviewer A", text: "The steps were clear." },
      { stars: 4, name: "Reviewer B", text: "The examples helped." },
    ];
  },
  "part-scratch": withCopy,
  "part-plan-cards": withPlans,
  "part-checkout": withPlans,
  "part-addon-offer": withPlans,
  "part-get-app": node => { Object.assign(props(node), { app_store_rating: "4.5", google_play_rating: "4.5" }); },
};

// Like check7.ts's showScreenInPage, switch only sibling screens. For hover, use
// the same centre hit test as pointInPage before committing to a later screen.
async function showStateTarget(page: Page, selector: string, hover = true): Promise<void> {
  await page.evaluate(`(() => {
    const targets = [...document.querySelectorAll(${JSON.stringify(selector)})];
    function reachable(el) {
      if (!el.getClientRects().length) return false;
      if (!${hover}) return true;
      el.scrollIntoView({ block: "center", inline: "center" });
      const r = el.getBoundingClientRect();
      return el.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2));
    }
    if (targets.some(reachable)) return;
    for (const screen of document.querySelectorAll("[data-lg-section][hidden]")) {
      const candidates = targets.filter(el => el.closest("[data-lg-section]") === screen);
      if (!candidates.length) continue;
      const siblings = [...screen.parentElement.children].filter(el => el.matches("[data-lg-section]"));
      const before = siblings.map(el => el.hidden);
      for (const el of siblings) el.hidden = el !== screen;
      if (candidates.some(reachable)) return;
      siblings.forEach((el, i) => el.hidden = before[i]);
    }
  })()`);
}

/** Called on each fresh drawing, before check 7 takes its measurements. */
export async function prepareSurface(page: Page, role: string, hidden = false): Promise<void> {
  if (role === "back_button") {
    return page.evaluate<void>(`(() => {
      if (!document.getElementById("lg-config")) return;
      let engine;
      window.__LG_DYN__?.register("check7", { boot(api) { engine = api; } });
      if (!engine?.sectionEl(1)) throw new Error("Missing check 7 second screen for Back");
      engine.goTo(1);
      if (engine.current() !== 1 || !document.querySelector(".lg-frame-back [data-lg-back]:not([hidden])")) {
        throw new Error("Back unavailable on the second check 7 screen");
      }
    })()`);
  }
  if (role === "chart_drawing" || role === "fade" || role === "inpage") {
    // Enter the paired screen through the visitor client. Its fills use animation
    // frames, which document.getAnimations() doesn't wait for. Studio has already
    // painted its script-free frames before serialising them.
    const selector = role === "fade" ? "[data-lg-pin-fade]" : role === "inpage" ? "[data-lg-inpage-progress]" : ".lg-dyn-visual--bars";
    return page.evaluate<void>(`(async () => {
      if (!window.__LG_DYN__) return;
      const screen = document.querySelector(${JSON.stringify(selector)})?.closest("[data-lg-section]");
      const done = Promise.all(Array.from((screen || document).querySelectorAll('[data-lg-dyn="Visual"]'),
        host => new Promise(resolve => host.addEventListener("${EVENT_VISUAL_FINISHED}", resolve, { once: true }))));
      if (screen?.hidden) {
        let engine;
        window.__LG_DYN__.register("check7", { boot(api) { engine = api; } });
        engine.goTo(Number(screen.dataset.lgIndex));
      }
      await Promise.race([done, new Promise(resolve => setTimeout(resolve, 3000))]);
    })()`);
  }
  if (role === "backdrop") {
    // Open the delivered popup via the same action as Studio Play. A toast has no backdrop.
    return page.evaluate<void>(`(() => {
      const config = document.getElementById("lg-config");
      const popup = config && JSON.parse(config.textContent).sections.find(section => section.display_mode === "popup");
      const open = window.__LG_DYN__?.actions?.["${ACTION_OPEN_POPUP}"];
      if (!popup || !open) throw new Error("Missing check 7 popup section or open action");
      open({ section: popup.section_public_id, via: "preview" });
    })()`);
  }
  if (role === "slot") return showStateTarget(page, ".lg-card-panel .lg-el", false);
  if (role === "slide_control") return showStateTarget(page, "[data-lg-slide-nav] > button", false);
  if (role === "answer_picture") return showStateTarget(page, roleSelectors(role).join(","), false);
  if (role === "button") return showStateTarget(page, ".lg-btn.lg-continue, .lg-btn[data-l9-add], .lg-get-app-badge");
  if (role === "button_text") return showStateTarget(page, ".lg-btn-label");
  if (role === "chip") {
    // A Text category can be the gap target on a screen with no plan. Stay on that screen.
    const standalone = await page.evaluate<boolean>(`[...document.querySelectorAll(".lg-category")].some(el =>
      el.getClientRects().length && !(el.closest("[data-lg-section]") || document)
        .querySelector('[data-lg-dyn="Checkout"], [data-l9-mode="one_tap"]'))`);
    if (standalone) return;
    // The picked plan stays reachable even on a redraw that hides its badge.
    const plan = '[data-l9-mode="one_tap"] [data-l9-plan][aria-checked="true"]';
    const badge = page.locator(plan + " .l9-ribbons > [data-l9-badge]").filter({ hasText: /\S/ });
    await badge.waitFor({ state: "attached", timeout: 3000 });
    await showStateTarget(page, plan, false);
    return page.locator(plan).waitFor({ state: "visible", timeout: 3000 });
  }
  if (role !== "popup" && role !== "error_text") return;

  const popup = role === "popup";
  const selector = popup ? '[data-lg-question$="_toast"] button[data-lg-choice]'
    : 'input[type="email"][data-lg-field][required]';
  // Continue validates the engine's current page. Enter the question's screen
  // through the client so its index and visibility agree before the interaction.
  const result = await page.evaluate<string>(`(() => {
    const target = document.querySelector(${JSON.stringify(selector)});
    if (!target) throw new Error("Missing check 7 ${role} trigger");
    const message = ${popup} ? "[data-l2-toast]"
      : 'p.lg-error[data-lg-error-for="' + CSS.escape(target.dataset.lgField) + '"]:not([hidden])';
    // Canvas and Preview have the simulated error in the reply. Page and Play supply #lg-config.
    if (!${popup} && !document.getElementById("lg-config")) return message;
    let engine;
    window.__LG_DYN__?.register("check7", { boot(api) { engine = api; } });
    if (!engine) throw new Error("Missing check 7 ${role} client");
    const screen = target.closest("[data-lg-section]");
    if (screen?.hidden) engine.goTo(Number(screen.dataset.lgIndex));
    if (!${popup}) engine.next();
    return message;
  })()`);
  if (popup) await page.locator(selector).first().click({ timeout: 3000 });
  // A saved hide must still produce the populated message for the display measurement.
  await page.locator(result).filter({ hasText: /\S/ }).first().waitFor({ state: hidden ? "attached" : "visible", timeout: 3000 });
}
