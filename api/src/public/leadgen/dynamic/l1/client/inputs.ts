import { parseMapsConfig } from "../../../runtime/maps";
import type { LgComponentConfig } from "../../../runtime/state";
import { REQUIRED_MSG, type LgValidationCode } from "../../../runtime/validation";
import type { LgDynHooks, LgDynSection } from "../../client/hooks";

type LookupMotion = "none" | "one_by_one" | "fade";
type InputPart = LgComponentConfig & {
  dyn?: {
    input_look?: { layout_boxes?: string; clear_button_box?: boolean };
    answer_motion?: { lookup_fills_boxes?: LookupMotion };
    messages?: { if_not_answered?: string };
  };
};

const row = '[data-l1-layout-boxes="street_then_city_state"] > .lg-address-fields';
const box = row + " > .lg-address-field-wrap";
export const css = `
${row}{flex-direction:row!important;flex-wrap:wrap}
${box}{min-width:0;max-width:100%;flex-grow:1;flex-shrink:1;flex-basis:4rem;overflow-wrap:anywhere}
${box}[data-l1-box="street"],${box}:first-child:not([data-l1-box]){order:0;flex-basis:100%}
${box}[data-l1-box="city"]{order:1;flex-grow:2;flex-basis:8rem}
${box}[data-l1-box="state"]{order:2}
${box}[data-l1-box="zip"]{order:3}
.l1-date-box{position:relative;display:block}
.l1-date-box:has(>input[hidden]){display:none}
.l1-date-box>input.lg-input{padding-inline-end:2.75rem}
.l1-date-box>button{position:absolute;inset-block:1px;inset-inline-end:1px;width:2.5rem;padding:0;border:0;background:transparent;color:inherit;font:inherit;font-size:1.25em;line-height:1;cursor:pointer}
.l1-date-box>button[hidden],.l1-date-box>input[hidden]+button{display:none}
`;

// The renderer keeps authored order and uses these four fields for an absent or
// malformed list (presets.ts:3978,4034). Answer keys and labels can be renamed.
const defaultFields = ["street", "city", "state", "zip"];
function decorateLayout(part: InputPart, el: HTMLElement): void {
  const layout = part.dyn?.input_look?.layout_boxes;
  if (!layout) return;
  el.setAttribute("data-l1-layout-boxes", layout);
  if (layout !== "street_then_city_state") return;
  const boxes = el.querySelectorAll(".lg-address-field-wrap");
  const fields = part.props.fields;
  const kinds = Array.isArray(fields) && fields.length === boxes.length && fields.every(spec => defaultFields.includes(spec?.field))
    ? fields.map(spec => spec.field as string) : defaultFields;
  boxes.forEach((box, index) => {
    const kind = kinds[index];
    if (kind) box.setAttribute("data-l1-box", kind);
  });
}

const wired = new WeakMap<HTMLElement, LookupMotion | undefined>();
function decorateLookup(el: HTMLElement, motion: LookupMotion | undefined): void {
  if (wired.has(el)) {
    wired.set(el, motion);
    return;
  }
  if (motion !== "one_by_one" && motion !== "fade") return;
  const anchor = el.querySelector<HTMLInputElement>("[data-address-autocomplete]");
  if (!anchor) return;
  const maps = parseMapsConfig(anchor.closest("[data-lg-maps]")?.getAttribute("data-lg-maps") ?? null);
  if (!maps?.autocomplete) return;
  const targets = new Set(Object.values(maps.fills));
  wired.set(el, motion);
  const animations = new WeakMap<HTMLInputElement, Animation>();
  let nextBox: number | undefined;
  let edited: EventTarget | null = null;
  el.addEventListener("input", event => {
    if (event.target instanceof HTMLInputElement) animations.get(event.target)?.cancel();
    // Skip/restore (l4/client/nav.ts:36–41) sends input then change. Places
    // sends only change. A visitor's next edit should always show immediately.
    if (!event.isTrusted) {
      edited = event.target;
      queueMicrotask(() => { edited = null; });
    }
  });
  el.addEventListener("change", event => {
    const mode = wired.get(el);
    const input = event.target;
    if ((mode !== "one_by_one" && mode !== "fade") || event.isTrusted ||
        !(input instanceof HTMLInputElement) || input === edited) return;

    // maps.ts:253–268 dispatches the anchor followed by its mapped boxes in
    // one synchronous callback. Keep each original value and event intact.
    if (input === anchor) {
      nextBox = 0;
      queueMicrotask(() => { nextBox = undefined; });
    } else if (nextBox === undefined || !targets.has(input.closest("[data-lg-field]")?.getAttribute("data-lg-field") ?? "")) {
      return;
    }
    animations.get(input)?.cancel();
    if (!input.value || typeof input.animate !== "function" ||
        (typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches)) return;
    const stagger = mode === "one_by_one";
    const animation = input.animate([{ opacity: 0 }, { opacity: 1 }], {
      duration: stagger ? 120 : 200, delay: stagger ? nextBox * 120 : 0, easing: "ease-out", fill: "backwards",
    });
    animations.set(input, animation);
    nextBox++;
  });
}

const gridMessages = new WeakMap<LgComponentConfig, string>();

function requiredMessage(part: InputPart): string | undefined {
  return part.dyn?.messages?.if_not_answered ?? gridMessages.get(part);
}

function bindRangeError(part: InputPart, sectionEl: HTMLElement): void {
  if (part.type !== "NumberRangeQuestion" || !requiredMessage(part)) return;
  const base = part.internal_field;
  const type = part.props?.slider_type;
  if (!base || (type !== "from_to" && type !== "dual_range")) return;
  // validateSection reports a missing handle on _min. The renderer gives
  // the pair one slot on the base field unless the author placed their own.
  const slot = (field: string) => sectionEl.querySelector(`[data-lg-error-for="${CSS.escape(field)}"]`);
  const minField = base + "_min";
  if (!slot(minField)) slot(base)?.setAttribute("data-lg-error-for", minField);
}

function decorateDate(el: HTMLElement): void {
  const input = el.tagName === "INPUT" ? el as HTMLInputElement : el.querySelector<HTMLInputElement>('input[type="date"]');
  if (!input?.parentNode || input.closest(".l1-date-box")) return;
  const wrap = document.createElement("span");
  wrap.className = "l1-date-box";
  // The box carries the authored width and alignment. The native input fills
  // it, with its leading icon, date segments and picker kept in place.
  for (const prop of ["width", "marginLeft", "marginRight"] as const) {
    if (input.style[prop]) {
      wrap.style[prop] = input.style[prop];
      input.style[prop] = "";
    }
  }
  const button = document.createElement("button");
  button.setAttribute("type", "button");
  button.setAttribute("aria-label", "Clear");
  button.textContent = "×";
  const sync = () => { button.hidden = !input.value; };
  sync();
  input.addEventListener("input", sync);
  input.addEventListener("change", sync);
  button.addEventListener("click", () => {
    if (!input.value || input.hidden) return;
    input.value = "";
    input.focus();
    input.dispatchEvent(new Event("input", { bubbles: true }));
    input.dispatchEvent(new Event("change", { bubbles: true }));
  });
  input.parentNode.replaceChild(wrap, input);
  wrap.appendChild(input);
  wrap.appendChild(button);
}

export const hooks: Partial<LgDynHooks> = {
  decorateSection(section: LgDynSection, el) {
    // Flattening retains these child objects, including children with no dyn.
    for (const grid of section.lgGrids ?? []) {
      const message = requiredMessage(grid);
      if (message) grid.children?.forEach(child => gridMessages.set(child, message));
    }
    for (const part of section.components) bindRangeError(part, el);
  },
  formatText(text, part: InputPart, code?: LgValidationCode) {
    if (text === REQUIRED_MSG && (code === undefined || code === "required")) return requiredMessage(part);
  },
  decorateComponent(part: InputPart, el) {
    if (part.type === "AddressAutocompleteQuestion") {
      decorateLayout(part, el);
      decorateLookup(el, part.dyn?.answer_motion?.lookup_fills_boxes);
    } else if (part.type === "DateQuestion" && part.dyn?.input_look?.clear_button_box === true) {
      decorateDate(el);
    }
  },
};
