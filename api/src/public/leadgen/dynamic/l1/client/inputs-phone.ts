// l1-phone pack: the phone country picker. Split from l1-inputs (L5b-INT4-1)
// so only funnels that store phone_country download this code.
import { takeLookMark } from "../../shared/look-mark";
import type { LgDynEngineApi, LgDynHooks, LgDynRuntime } from "../../client/hooks";
import { EVENT_DYN_VARS } from "../../shared/actions";
import { addPackStyles } from "./input-styles";
import type { InputPart, PhoneCountry } from "./inputs";

declare const window: Window & { __LG_DYN__: LgDynRuntime };

const addInputStyles = (marker: string, rules: string) => addPackStyles("lg-dyn-l1-phone", marker, rules);
let inputEngine: LgDynEngineApi;

const phoneCountryCss = `
.l1-phone-country{display:flex;align-items:stretch;min-width:0;max-width:100%}
.l1-phone-country:has(input[hidden]){display:none}
.l1-phone-country>select.lg-input{width:auto;max-width:48%;padding-inline:var(--lg-space-sm);border-start-end-radius:0;border-end-end-radius:0;cursor:pointer}
.l1-phone-country>input,.l1-phone-country>.lg-field-box{flex:1;min-width:0}
.l1-phone-country input.lg-input{border-start-start-radius:0;border-end-start-radius:0}
`;

function mountPhoneCountry(part: InputPart, input: HTMLInputElement, country: PhoneCountry): void {
  const offers = country.countries_offered;
  if (!offers.length || input.closest(".l1-phone-country")) return;
  addInputStyles("data-l1-phone-country-styles", phoneCountryCss);
  const box = input.closest<HTMLElement>(".lg-field-box") ?? input;
  const wrap = document.createElement("span");
  wrap.className = "l1-phone-country";
  for (const prop of ["width", "marginLeft", "marginRight"] as const) {
    if (box.style[prop]) { wrap.style[prop] = box.style[prop]; box.style[prop] = ""; }
  }
  const focused = document.activeElement === input;
  box.before(wrap);
  const select = wrap.appendChild(document.createElement("select"));
  select.className = "lg-input";
  takeLookMark(input, select);
  // The field's width and corners are for the pair: the picker keeps its own width and its straight joined edge.
  if (select.hasAttribute("data-lg-look")) {
    for (const [name, value] of [["width", "auto"], ["max-width", "48%"], ["border-start-end-radius", "0"], ["border-end-end-radius", "0"]] as const) {
      select.style.setProperty(name, value, "important");
    }
  }
  select.setAttribute("aria-label", "Country");
  wrap.appendChild(box);
  if (focused) input.focus({ preventScroll: true });

  // The resolver can arrive after the visitor starts typing. Until then the
  // prompt leaves the original phone contract and scaffold in place.
  const prompt = select.appendChild(document.createElement("option"));
  prompt.value = "";
  prompt.textContent = "Country";
  prompt.hidden = prompt.disabled = true;
  for (const { iso, pattern } of offers) {
    const flag = Array.from(iso, ch => String.fromCodePoint(0x1f1e6 + ch.charCodeAt(0) - 65)).join("");
    const dial = pattern === "nanp" ? "+1" : pattern === "il" ? "+972" : "";
    const option = select.appendChild(document.createElement("option"));
    option.value = iso;
    option.textContent = flag + " " + (dial || iso);
    option.setAttribute("aria-label", dial ? iso + " " + dial : iso);
  }
  select.value = "";
  // Keep the visitor's original text across picker-only mask changes. A
  // subsequent edit belongs to the new pattern and supersedes that text.
  let lastFill: { source: string; display: string } | undefined;
  const forgetFill = () => { lastFill = undefined; };
  input.addEventListener("input", forgetFill);
  input.addEventListener("change", forgetFill);
  function choose(offer: PhoneCountry["countries_offered"][number]) {
    select.value = offer.iso;
    const cv = part.client_validation ??= {};
    cv.phone = offer.contract;
    const { scaffold, digit_count } = offer.contract;
    const remembered = lastFill && lastFill.display === input.value ? lastFill.source : undefined;
    let source = remembered ?? input.value;
    const digits = source.replace(/\D/g, "");
    // Remove only a mask that actually fit. An overlong international number
    // kept its original text and still needs its visitor-typed plus sign.
    const oldCount = input.getAttribute("data-lg-mask-digits");
    if (remembered === undefined && oldCount !== null && digits.length <= Number(oldCount)) source = digits;
    input.value = source;
    if (scaffold && digit_count !== undefined) {
      input.setAttribute("data-lg-mask-scaffold", scaffold);
      input.setAttribute("data-lg-mask-digits", String(digit_count));
    } else {
      input.removeAttribute("data-lg-mask-scaffold");
      input.removeAttribute("data-lg-mask-digits");
    }
    if (typeof part.props.placeholder !== "string") {
      if (scaffold) input.setAttribute("placeholder", scaffold);
      else input.removeAttribute("placeholder");
    }
    // X09 can already have recorded national digits that fit the new mask.
    // Otherwise leave an overlong answer intact for validation. Sending it
    // through applyPhoneMask on selection would truncate it (engine.ts:1603).
    if (digit_count !== undefined && digits.length > digit_count) {
      const stored = part.internal_field && inputEngine.answers()[part.internal_field];
      if (typeof stored !== "string" || !stored || stored.length > digit_count || !digits.endsWith(stored)) {
        lastFill = undefined;
        return;
      }
      input.value = stored;
    }
    // engine.ts:1872–1892 owns capture and normalization for this edit.
    if (input.value) input.dispatchEvent(new Event("input", { bubbles: true }));
    lastFill = input.value === source ? undefined : { source, display: input.value };
  }
  const ref = "ready:visitor_country";
  function startInVisitorCountry(event?: Event) {
    const ids = (event as CustomEvent<{ ids: string[] }> | undefined)?.detail?.ids;
    if (ids?.length && !ids.includes(ref)) return;
    const value = window.__LG_DYN__.vars(ref);
    if (value === undefined) return;
    window.removeEventListener(EVENT_DYN_VARS, startInVisitorCountry);
    const iso = typeof value === "string" ? value.toUpperCase() : undefined;
    choose(offers.find(offer => offer.iso === iso) ?? offers[0]!);
  }
  select.addEventListener("change", () => {
    const offer = offers.find(item => item.iso === select.value);
    if (!offer) return;
    window.removeEventListener(EVENT_DYN_VARS, startInVisitorCountry);
    choose(offer);
  });
  if (country.starts_in === "united_states") choose(offers.find(offer => offer.iso === "US") ?? offers[0]!);
  else {
    window.addEventListener(EVENT_DYN_VARS, startInVisitorCountry);
    startInVisitorCountry();
  }
}

export const hooks: Partial<LgDynHooks> = {
  boot(api) { inputEngine = api; },
  decorateComponent(part: InputPart, el) {
    if (part.type === "PhoneInputQuestion" && part.dyn?.phone_country?.country?.picker === "flag_and_code") {
      const input = el.tagName === "INPUT" ? el as HTMLInputElement : el.querySelector<HTMLInputElement>('input[type="tel"]');
      if (input) mountPhoneCountry(part, input, part.dyn.phone_country.country);
    }
  },
};
