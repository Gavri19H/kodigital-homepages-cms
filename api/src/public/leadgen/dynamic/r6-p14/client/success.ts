import type { LgDynEngineApi, LgDynRuntime } from "../../client/hooks";
import { answerRefNames } from "../../l1/answer-key";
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
  let pending = false, visited = true, timer: ReturnType<typeof setTimeout> | undefined;
  const status = root.ownerDocument.createElement("output");
  status.setAttribute("role", "status");
  button.after(status);
  const clear = () => {
    clearTimeout(timer); pending = false; button.removeAttribute("aria-busy");
  };
  const success = () => {
    if (!visited || !pending || root.hidden) return;
    clear();
    status.textContent = "";
    // Give other account_made listeners the originating reporting screen first.
    queueMicrotask(() => { if (visited && !root.hidden) engine.goTo(target); });
  };
  function click(event: Event) {
    if (!button || button.closest("[hidden]") || !engine.pageValid()) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    if (pending || runtime.c("beforeNext", engine.current()) === false) return;
    if (!connector) { status.textContent = "The account connection is unavailable."; return; }
    pending = true;
    button.setAttribute("aria-busy", "true");
    status.textContent = "Saving your password…";
    timer = setTimeout(() => {
      clear(); status.textContent = "This is taking longer than usual. Please try again.";
    }, (connector.wait_s ?? 15) * 1000);
    const previous = moments!.button_tapped;
    if (!tapped) moments!.button_tapped = [...previous ?? [], connector];
    try {
      // The existing moment dispatcher captures its cell list synchronously before awaiting
      // any connection. Restore the projection immediately so another button keeps its plan.
      runtime.emit("button_tapped", { section: source, part: submit.question_id, action: "continue",
        label: (button.querySelector(".lg-btn-label") ?? button).textContent ?? "" });
    } finally {
      if (!tapped) {
        if (previous === undefined) delete moments!.button_tapped;
        else moments!.button_tapped = previous;
      }
    }
  }
  button.addEventListener("click", click, true);
  window.addEventListener("account_made", success);
  return () => {
    visited = false; clear();
    button.removeEventListener("click", click, true);
    window.removeEventListener("account_made", success);
    status.remove();
  };
}
