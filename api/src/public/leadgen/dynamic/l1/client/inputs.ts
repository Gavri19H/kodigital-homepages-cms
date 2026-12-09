import { parseMapsConfig } from "../../../runtime/maps";
import type { LgComponentConfig } from "../../../runtime/state";
import type { LgDynHooks } from "../../client/hooks";

type LookupMotion = "none" | "one_by_one" | "fade";
type InputPart = LgComponentConfig & {
  dyn?: {
    input_look?: { layout_boxes?: string };
    answer_motion?: { lookup_fills_boxes?: LookupMotion };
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

export const hooks: Partial<LgDynHooks> = {
  decorateComponent(part: InputPart, el) {
    if (part.type !== "AddressAutocompleteQuestion") return;
    decorateLayout(part, el);
    decorateLookup(el, part.dyn?.answer_motion?.lookup_fills_boxes);
  },
};
