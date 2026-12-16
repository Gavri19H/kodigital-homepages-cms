// #14 "Show earlier answers in later boxes": served only when the funnel's setting is on (registry.ts packsFor).
import type { LgDynEngineApi, LgDynHooks, LgDynRuntime } from "../../client/hooks";
import { parseMapsConfig } from "../../../runtime/maps";
import { zipTown } from "./zip-town";

declare const window: Window & { __LG_DYN__: LgDynRuntime };

let engine: LgDynEngineApi;

// The one check both paths use: a box that can show this value as an answer. A dropdown only takes a value it lists, so
// "CA" never blanks a full-name State dropdown.
function canShow(box: HTMLInputElement | HTMLSelectElement, value: string): boolean {
  if (/^(tel|range|checkbox|radio|hidden)$/.test(box.getAttribute("type") ?? "") || box.hasAttribute("data-lg-other-panel")) return false;
  return box.tagName !== "SELECT" || Array.from(box.querySelectorAll("option")).some(option => option.value === value);
}

// The ZIP part's "Also fill these questions", on any screen. Street is not filled: the lookup has none.
function wireZipFills(): void {
  document.querySelectorAll<HTMLInputElement>('input[data-component-type="ZIPInputQuestion"][data-lg-maps]').forEach(input => {
    const fills = parseMapsConfig(input.getAttribute("data-lg-maps"))?.fills;
    if (!fills?.city && !fills?.state && !fills?.zip) return;
    input.addEventListener("change", async () => {
      const zip = input.value.trim();
      const town = await zipTown(zip);
      if (!town || input.value.trim() !== zip) return;
      for (const [key, value] of [[fills.city, town.city], [fills.state, town.state], [fills.zip, zip]]) {
        if (!key) continue;
        let box: Element | null = null;
        try {
          box = document.querySelector(`[data-lg-field="${key}"] [data-lg-input], [data-lg-input][data-lg-field="${key}"]`);
        } catch {
          continue; // a fill name that is not a valid selector fills nothing
        }
        if (!(box instanceof HTMLInputElement || box instanceof HTMLSelectElement)) continue;
        // A town never goes into a slider, number or date box; a box that already shows it records nothing (two ZIP parts
        // that fill each other stop here).
        if (!canShow(box, value!) || /^(number|date)$/.test(box.getAttribute("type") ?? "") || box.value === value) continue;
        // The same "answer = what the box shows" path as runtime/maps.ts fillVisibleInput: the engine records it.
        box.value = value!;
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
        if (canShow(box, value) && box.value !== value) box.value = value;
      });
    } catch {
      // best effort: the screen stays as the engine drew it
    }
  },
};

window.__LG_DYN__.register("l1-prior", hooks);
