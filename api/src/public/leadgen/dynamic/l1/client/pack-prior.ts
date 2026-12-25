// #14 "Show earlier answers in later boxes": served only when the funnel's setting is on (registry.ts packsFor).
import type { LgDynEngineApi, LgDynHooks, LgDynRuntime } from "../../client/hooks";
import { parseMapsConfig } from "../../../runtime/maps";
import { zipTown } from "./zip-town";

declare const window: Window & { __LG_DYN__: LgDynRuntime };

let engine: LgDynEngineApi;

// Boxes neither path ever writes to.
function skipBox(box: HTMLInputElement | HTMLSelectElement): boolean {
  return /^(tel|range|checkbox|radio|hidden)$/.test(box.getAttribute("type") ?? "") || box.hasAttribute("data-lg-other-panel");
}

// The town lookup gives the state code only ("CA"); a dropdown may list full names. ZIP lookups are US-only.
const STATE_NAMES: Record<string, string> = {
  AL: "Alabama", AK: "Alaska", AZ: "Arizona", AR: "Arkansas", CA: "California", CO: "Colorado", CT: "Connecticut",
  DE: "Delaware", DC: "District of Columbia", FL: "Florida", GA: "Georgia", HI: "Hawaii", ID: "Idaho", IL: "Illinois",
  IN: "Indiana", IA: "Iowa", KS: "Kansas", KY: "Kentucky", LA: "Louisiana", ME: "Maine", MD: "Maryland",
  MA: "Massachusetts", MI: "Michigan", MN: "Minnesota", MS: "Mississippi", MO: "Missouri", MT: "Montana", NE: "Nebraska",
  NV: "Nevada", NH: "New Hampshire", NJ: "New Jersey", NM: "New Mexico", NY: "New York", NC: "North Carolina",
  ND: "North Dakota", OH: "Ohio", OK: "Oklahoma", OR: "Oregon", PA: "Pennsylvania", RI: "Rhode Island",
  SC: "South Carolina", SD: "South Dakota", TN: "Tennessee", TX: "Texas", UT: "Utah", VT: "Vermont", VA: "Virginia",
  WA: "Washington", WV: "West Virginia", WI: "Wisconsin", WY: "Wyoming", PR: "Puerto Rico", GU: "Guam",
  VI: "U.S. Virgin Islands", AS: "American Samoa", MP: "Northern Mariana Islands",
};

// The dropdown option whose value or shown text is any of these forms, ignoring case; null when none is.
function optionFor(box: HTMLSelectElement, forms: (string | undefined)[]): string | null {
  const want = forms.filter((form): form is string => !!form?.trim()).map(form => form.trim().toLowerCase());
  const hit = Array.from(box.querySelectorAll("option")).find(option =>
    want.includes(option.value.trim().toLowerCase()) || want.includes((option.textContent ?? "").trim().toLowerCase()));
  return hit && hit.value !== "" ? hit.value : null;
}

// The ZIP part's "Also fill these questions", on any screen. Street is not filled: the lookup has none.
function wireZipFills(): void {
  document.querySelectorAll<HTMLInputElement>('input[data-component-type="ZIPInputQuestion"][data-lg-maps]').forEach(input => {
    const fills = parseMapsConfig(input.getAttribute("data-lg-maps"))?.fills;
    if (!fills?.city && !fills?.state && !fills?.zip) return;
    input.addEventListener("change", async event => {
      const zip = input.value.trim();
      const town = await zipTown(zip);
      if (!town || input.value.trim() !== zip) return;
      const fillsList: [string | undefined, string, string?][] =
        [[fills.city, town.city], [fills.state, town.state, STATE_NAMES[town.state.toUpperCase()]], [fills.zip, zip]];
      for (const [key, value, longName] of fillsList) {
        if (!key) continue;
        let box: Element | null = null;
        try {
          box = document.querySelector(`[data-lg-field="${key}"] [data-lg-input], [data-lg-input][data-lg-field="${key}"]`);
        } catch {
          continue; // a fill name that is not a valid selector fills nothing
        }
        if (!(box instanceof HTMLInputElement || box instanceof HTMLSelectElement)) continue;
        // Typed by hand before the script ran, together with this ZIP (runtime/engine.ts init): it stays.
        if ((event as CustomEvent<[Element, string][] | undefined>).detail?.some(([field]) => field === box)) continue;
        // A town never goes into a slider, number or date box. A dropdown takes the option that lists the code or the full
        // name; with neither it keeps the visitor's answer. A box that already shows it records nothing (two ZIP parts
        // that fill each other stop here).
        if (skipBox(box) || /^(number|date)$/.test(box.getAttribute("type") ?? "")) continue;
        const write = box.tagName === "SELECT" ? optionFor(box as HTMLSelectElement, [value, longName]) : value;
        if (!write || box.value === write) continue;
        // The same "answer = what the box shows" path as runtime/maps.ts fillVisibleInput: the engine records it.
        box.value = write;
        box.dispatchEvent(new Event("change", { bubbles: true }));
      }
    });
  });
}

const hooks: Partial<LgDynHooks> = {
  boot(api) {
    engine = api;
    (window.__LG_DYN__ as LgDynRuntime & { zipTowns?: Map<string, unknown> }).zipTowns = new Map();
    wireZipFills();
  },
  screenEnter(_index, _section, el) {
    // #14: shows the saved answer; never records (no event, no record, no beacon).
    try {
      const answers = engine.answers();
      el.querySelectorAll<HTMLInputElement | HTMLSelectElement>("[data-lg-input]").forEach(box => {
        if (box === document.activeElement) return;
        const key = box.closest("[data-lg-field]")?.getAttribute("data-lg-field");
        if (!key) return;
        const saved = answers[key];
        if (typeof saved !== "string" && !(typeof saved === "number" && isFinite(saved))) return;
        const value = String(saved);
        if (skipBox(box) || (box.tagName === "SELECT" && !Array.from(box.querySelectorAll("option")).some(option => option.value === value))) return;
        if (box.value !== value) box.value = value;
      });
    } catch {
      // best effort: the screen stays as the engine drew it
    }
  },
};

window.__LG_DYN__.register("l1-prior", hooks);
