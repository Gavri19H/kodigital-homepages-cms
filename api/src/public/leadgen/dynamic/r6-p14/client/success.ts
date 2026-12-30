import type { LgDynEngineApi, LgDynRuntime } from "../../client/hooks";
import { answerRefNames } from "../../l1/answer-key";
import { EVENT_PASSWORD_REFUSED } from "../../l11/shared/password-refused";
import type { ProjectedCell, PublicConnectorsPlan } from "../../l11/shared/project";
import type { AccountPart } from "../form";

type Engine = LgDynEngineApi & { pageValid(): boolean };

// Intercept only the specific registration submit when its author chose a destination.
// The ordinary Continue handler owns invalid-field feedback. For a valid page we run
// the same pack vetoes once, and let the existing account connector publish success.
export function onRegistrationSuccess(engine: Engine, runtime: LgDynRuntime, root: HTMLElement,
  submit: AccountPart, source: string, destination: string) {
  const target = engine.config.sections.findIndex(section => section.section_public_id === destination);
  if (target < 0 || destination === source) return () => {};
  const button = Array.from(root.querySelectorAll<HTMLElement>("[data-lg-continue]"))
    .find(el => el.getAttribute("data-question-id") === submit.question_id);
  if (!button) return () => {};
  const config = engine.config as typeof engine.config & { dyn?: { quote?: { connectors?: PublicConnectorsPlan } } };
  const moments = config.dyn?.quote?.connectors?.m;
  function matches(cell: ProjectedCell) {
    if (cell.op !== "set_password" || (cell.r?.screens?.length && !cell.r.screens.includes(source)) ||
      (cell.r?.parts?.length && !cell.r.parts.includes(submit.question_id))) return false;
    if (cell.r?.screens?.length || cell.r?.parts?.length) return true;
    const value = cell.f?.find(field => field.n === "password")?.s;
    if (!value || !("template" in value)) return false;
    const refs = Object.values(value.spans).map(span => span.var);
    const section = engine.config.sections.find(s => s.section_public_id === source);
    return section?.components.some(part => answerRefNames(part).some(name => refs.includes("answer:" + name)));
  }
  const tapped = moments?.button_tapped?.find(matches);
  // Older Walk rows placed the password operation in Account made. Dispatch only that
  // existing operation on submission. The connector itself announces Account made after
  // success, which keeps all success-only reports and profile actions at their real moment.
  const connector = tapped ?? moments?.account_made?.find(matches);
  let pending = false, visited = true, press: object | undefined, timer: ReturnType<typeof setTimeout> | undefined;
  const status = root.ownerDocument.createElement("output");
  status.setAttribute("role", "status");
  button.after(status);
  const spinner = button.querySelector<HTMLElement>(".lg-btn-spinner");
  // The space above the button is the screen's own space between two parts.
  function space() {
    const top = button!.getBoundingClientRect().top;
    for (let el: Element | null = button!; el && el !== root; el = el.parentElement) {
      for (let above = el.previousElementSibling; above; above = above.previousElementSibling) {
        const box = above.getBoundingClientRect();
        if (box.height) return Math.min(64, Math.max(8, top - box.bottom));
      }
    }
    return 8;
  }
  function say(text: string, colour = "") {
    status.textContent = text;
    // Only this sentence is styled: the page's own style sheet stays as it is.
    status.setAttribute("style", text && colour + "display:block;overflow-wrap:anywhere;margin-top:" +
      Math.max(0, space() - (parseFloat(getComputedStyle(button!.parentElement!).rowGap) || 0)) + "px");
  }
  // The ring every Continue button carries. Without movement it breathes, as the waiting screen's ring does.
  function busy() {
    button!.setAttribute("aria-busy", "true");
    button!.setAttribute("data-loading", "true");
    if (!spinner || !window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;
    spinner.style.borderColor = getComputedStyle(spinner).borderRightColor;
    spinner.style.animation = "lg-pulse 1.6s ease-in-out infinite";
  }
  const clear = () => {
    clearTimeout(timer); pending = false; press = undefined;
    button.removeAttribute("aria-busy");
    button.setAttribute("data-loading", "false");
    spinner?.removeAttribute("style");
  };
  const success = () => {
    if (!visited || !pending || root.hidden) return;
    clear();
    say("");
    // Give other account_made listeners the originating reporting screen first.
    queueMicrotask(() => { if (visited && !root.hidden) engine.goTo(target); });
  };
  // Only the press that still runs is ended: a late answer to an earlier one says nothing.
  const refused = (event: Event) => {
    const detail = (event as CustomEvent<{ press?: object; message: string }>).detail;
    if (!press || detail.press !== press) return;
    clear();
    // The colour the password's own refusals have here, a look's too (a shown password is no longer type=password).
    // Their class would also set size and space, and a new check strips it.
    const slot = root.querySelector('input[autocomplete="new-password"]')?.closest(".lg-field-boxed")
      ?.querySelector("[data-lg-error-for]") ?? root.querySelector("[data-lg-error-for]");
    say(detail.message, `color:${slot ? getComputedStyle(slot).color : "var(--lg-error)"};`);
  };
  function click(event: Event) {
    if (!button || button.closest("[hidden]") || !engine.pageValid()) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    if (pending || runtime.c("beforeNext", engine.current()) === false) return;
    if (!connector) { say("The account connection is unavailable."); return; }
    pending = true;
    say("");
    busy();
    timer = setTimeout(() => {
      clear(); say("This is taking longer than usual. Please try again.");
    }, (connector.wait_s ?? 15) * 1000);
    const previous = moments!.button_tapped;
    if (!tapped) moments!.button_tapped = [...previous ?? [], connector];
    try {
      // The existing moment dispatcher captures its cell list synchronously before awaiting
      // any connection. Restore the projection immediately so another button keeps its plan.
      const tap = { section: source, part: submit.question_id, action: "continue",
        label: (button.querySelector(".lg-btn-label") ?? button).textContent ?? "" };
      press = tap;
      runtime.emit("button_tapped", tap);
    } finally {
      if (!tapped) {
        if (previous === undefined) delete moments!.button_tapped;
        else moments!.button_tapped = previous;
      }
    }
  }
  button.addEventListener("click", click, true);
  window.addEventListener("account_made", success);
  window.addEventListener(EVENT_PASSWORD_REFUSED, refused);
  return () => {
    visited = false; clear();
    button.removeEventListener("click", click, true);
    window.removeEventListener("account_made", success);
    window.removeEventListener(EVENT_PASSWORD_REFUSED, refused);
    status.remove();
  };
}
