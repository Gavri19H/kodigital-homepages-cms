import type { LgDynRuntime } from "../../client/hooks";
import { answerStyleCss } from "../answer-style-css";

declare const window: Window & { __LG_DYN__: LgDynRuntime };

// Loaded only when a part stores props.dyn.answer_style (answer-style.ts valuePacks).
export function filterPictureAnswers(grid: Element, query: string): void {
  const term = query.trim().toLocaleLowerCase();
  grid.querySelectorAll<HTMLElement>("button[data-lg-choice]").forEach(card => {
    const title = card.querySelector(".lg-card-title")?.textContent ?? card.textContent ?? "";
    if (term && !title.toLocaleLowerCase().includes(term)) card.setAttribute("data-r6-filtered", "");
    else card.removeAttribute("data-r6-filtered");
  });
}

const style = document.createElement("style");
style.id = "lg-r6-p01-answer-style";
style.textContent = answerStyleCss;
document.head.append(style);

// The filter input has no data-lg-input: searching never changes the visitor's answer.
document.addEventListener("input", event => {
  const input = event.target;
  if (!(input instanceof HTMLInputElement) || !input.hasAttribute("data-r6-picture-filter")) return;
  const grid = input.closest("[data-r6-search]");
  if (grid) filterPictureAnswers(grid, input.value);
});

window.__LG_DYN__.register("r6-p01", {
  decorateComponent(comp, el) {
    // The public component carries its projected option groups in dyn (config-dto.ts).
    const part = comp as unknown as { dyn?: Record<string, unknown>; choices?: unknown };
    const style = part.dyn?.answer_style as Record<string, unknown> | undefined;
    if (!style) return;
    const root = el.matches("[data-r6-search],[data-r6-answer-picked]") ? el : el.querySelector("[data-r6-search],[data-r6-answer-picked]");
    if (!root) return;
    if (style.search === true && !root.querySelector(":scope > .lg-r6-picture-search")) {
      const label = document.createElement("label");
      label.className = "lg-r6-picture-search";
      const input = document.createElement("input");
      input.className = "lg-input";
      input.type = "search";
      input.setAttribute("data-r6-picture-filter", "");
      input.setAttribute("aria-label", "Search the answers");
      input.placeholder = "Search";
      label.append(input);
      root.prepend(label);
    }
    if (style.picked === "outline" && Array.isArray(part.choices)) {
      for (const choice of part.choices as { value?: unknown; style?: { selected_marker?: unknown } }[]) {
        if (choice?.style?.selected_marker === undefined) continue;
        root.querySelectorAll("button[data-lg-choice]").forEach(button => {
          if (button.getAttribute("data-lg-choice") === String(choice.value)) button.setAttribute("data-r6-own-marker", "");
        });
      }
    }
  },
});
