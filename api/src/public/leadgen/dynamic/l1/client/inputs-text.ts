// l1-text pack: the Name part's single full-name box and its side-by-side or
// stacked layout. Split from l1-inputs (L5b-INT4-1) so only funnels that store
// input_look name_full or name_layout download this code.
import { groupSubfields } from "../../../runtime/validation";
import type { LgDynEngineApi, LgDynHooks } from "../../client/hooks";
import { addPackStyles } from "./input-styles";
import type { InputPart } from "./inputs";

const inputRefresh = new WeakMap<InputPart, () => void>();
let inputEngine: LgDynEngineApi;

const nameLayoutCss = `
.lg-name-group[data-l1-name-layout]:not([hidden]){display:grid;min-width:0;column-gap:var(--lg-space-sm);overflow-wrap:anywhere}
.lg-name-group[data-l1-name-layout="side_by_side"]{grid-template-columns:repeat(2,minmax(0,1fr))}
.lg-name-group[data-l1-name-layout="stacked"]{grid-template-columns:minmax(0,1fr)}
.lg-name-group[data-l1-name-layout]>.lg-field,.lg-name-group[data-l1-name-layout] .lg-input{min-width:0;max-width:100%}
.lg-name-group[data-l1-name-layout]>[data-lg-error-for]{grid-column:1/-1}
`;

function mountFullName(part: InputPart, el: HTMLElement): void {
  const first = el.querySelector<HTMLInputElement>('input[data-name-field="first"]');
  const last = el.querySelector<HTMLInputElement>('input[data-name-field="last"]');
  const firstLabel = first?.closest<HTMLElement>("label.lg-field");
  const lastLabel = last?.closest<HTMLElement>("label.lg-field");
  const [firstKey, lastKey] = groupSubfields(part) ?? [];
  if (!first || !last || !firstLabel || !lastLabel || !firstKey || !lastKey) return;

  const label = document.createElement("label");
  label.className = firstLabel.className;
  const caption = label.appendChild(document.createElement("span"));
  caption.className = "lg-label";
  caption.textContent = "Full name";
  const full = label.appendChild(document.createElement("input"));
  full.className = first.className;
  full.setAttribute("type", "text");
  full.setAttribute("autocomplete", "name");
  full.setAttribute("data-lg-input", ""); // First focus target. Only the originals have answer slots.
  if (first.hasAttribute("required")) full.required = true;
  if (label.classList.contains("l1-contact-inside")) full.placeholder = " ";
  const focused = document.activeElement === first || document.activeElement === last;
  el.insertBefore(label, firstLabel);
  firstLabel.hidden = lastLabel.hidden = true;

  const joined = () => [first.value, last.value].filter(Boolean).join(" ");
  let editing = false;
  const show = () => { if (!editing) full.value = joined(); };
  for (const input of [first, last]) {
    input.addEventListener("input", show);
    input.addEventListener("change", show);
  }
  // maps.ts:142–145 fills the original control and bubbles the edit to the engine.
  function write(input: HTMLInputElement, value: string, stored: unknown, eventType: string) {
    if (input.value === value && (stored ?? "") === value) return;
    input.value = value;
    input.dispatchEvent(new Event(eventType, { bubbles: true }));
  }
  const edit = (event: Event) => {
    event.stopPropagation();
    let given = first.value, family = last.value;
    if (full.value !== joined()) {
      const words = full.value.trim().split(/\s+/);
      given = words.shift() ?? "";
      family = words.join(" ");
    }
    // The browser can prefill either original before the engine receives its first event.
    const answers = inputEngine.answers();
    editing = true;
    write(first, given, answers[firstKey], event.type);
    write(last, family, answers[lastKey], event.type);
    editing = false;
  };
  full.addEventListener("input", edit);
  full.addEventListener("change", edit);

  // A deferred pack may find an existing draft or autofill. Refilling never records an edit.
  const firstDraft = first.value, lastDraft = last.value;
  const restore = () => {
    const answers = inputEngine?.answers() ?? {};
    const given = answers[firstKey], family = answers[lastKey];
    first.value = typeof given === "string" ? given : firstDraft;
    last.value = typeof family === "string" ? family : lastDraft;
    show();
  };
  inputRefresh.set(part, restore);
  restore();
  if (focused) full.focus({ preventScroll: true });
}

export const hooks: Partial<LgDynHooks> = {
  boot(api) { inputEngine = api; },
  screenEnter(_index, section) {
    for (const part of section.components) inputRefresh.get(part)?.();
  },
  decorateComponent(part: InputPart, el) {
    if (part.type !== "NameFieldsGroup") return;
    const look = part.dyn?.input_look;
    if (look?.name_full) {
      if (!inputRefresh.has(part)) mountFullName(part, el);
    } else if (look?.name_layout) {
      addPackStyles("lg-dyn-l1-text", "data-l1-name-layout-styles", nameLayoutCss);
    }
  },
};
