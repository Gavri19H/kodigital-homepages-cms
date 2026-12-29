// As in fbc-5b-09-address-layout, only the Places SDK is a stand-in.
// Install before the page registers its change listener, including child frames.
import type { Frame, Page } from "playwright";
import type { Setting } from "./dyn-t387-settings";

export function places() {
  const w = globalThis as any;
  class Autocomplete {
    constructor(readonly input: any) {}
    addListener(event: string, select: () => void) {
      if (event === "place_changed") this.input.__selectPlace = select;
    }
    getPlace() {
      return { address_components: [
        { types: ["street_number"], long_name: "123" }, { types: ["route"], long_name: "Main St" },
        { types: ["locality"], long_name: "Springfield" },
        { types: ["administrative_area_level_1"], short_name: "IL", long_name: "Illinois" },
        { types: ["postal_code"], long_name: "62701" },
      ] };
    }
  }
  w.google = { maps: { places: { Autocomplete } } };
}

// T313's two surfaces. Read the real fields and effects, never a look attribute.
export async function draw(page: Page | Frame, q: string, row: Setting) {
  return page.evaluate(async ({ id, part, key }) => {
    const w = globalThis as any, d = w.document;
    await d.fonts.ready;
    const root = d.querySelector('[data-question-id="' + id + '"],[data-lg-dyn-id="' + id + '"]');
    if (!root) throw Error("missing question " + id);
    const host = root.closest(".lg-field-boxed,.lg-currency,.lg-name-group,.lg-address") || root;
    const rect = (e: any) => e.getBoundingClientRect();
    const css = (e: any) => w.getComputedStyle(e);
    const visible = (e: any) => e && rect(e).width > 1 && rect(e).height > 1 &&
      css(e).visibility === "visible" && Number(css(e).opacity) > 0;
    const inputs: any[] = (host.matches("input") ? [host] : [...host.querySelectorAll("input")]).filter(visible);
    const count = part === "part-name" ? 2 : part === "part-address" ? 4 : 1;
    if (inputs.length !== count) throw Error("visible inputs=" + inputs.length + " expected " + count);
    const paint = () => new Promise<void>(done => w.requestAnimationFrame(() => w.requestAnimationFrame(() => done())));
    if (key === "layout") {
      const a = rect(inputs[0]), b = rect(inputs[1]);
      if (b.left >= a.right - 1 && Math.abs(b.top - a.top) < 2) return "side_by_side";
      if (b.top >= a.bottom - 1 && Math.abs(b.left - a.left) < 2) return "stacked";
      return "offset " + [b.left - a.left, b.top - a.top].join(",");
    }
    if (key === "field") {
      const kinds = inputs.map(input => {
        const label = input.closest(".lg-field,.lg-field-boxed,.lg-address-field-wrap")
          ?.querySelector(".lg-label,.lg-address-field-label");
        const s = css(input), b = rect(input);
        if (!parseFloat(s.borderBottomWidth)) return "missing bottom border";
        if (![s.borderLeftWidth, s.borderTopWidth, s.borderRightWidth].some(x => parseFloat(x))) return "underline";
        if (!visible(label)) return "box";
        const a = rect(label);
        if (a.bottom <= b.top + 1) return "above";
        if (a.top >= b.top - 1 && a.bottom <= b.bottom + 1 && a.left >= b.left - 1 && a.right <= b.right + 1) return "inside";
        return "label overlaps edge";
      });
      return [...new Set(kinds)].join(",");
    }
    if (key === "tick") {
      // fbc-5a-09. Empty -> valid (both names required) -> empty again.
      const ticks = () => [...host.querySelectorAll("[data-l2-valid-tick]")].filter(visible).length;
      const edit = (input: any, value: string) => {
        input.value = value;
        input.dispatchEvent(new w.Event("input", { bubbles: true }));
        input.dispatchEvent(new w.Event("change", { bubbles: true }));
      };
      for (const input of inputs) edit(input, "");
      await paint();
      if (ticks()) return "tick on empty";
      const good = part === "part-phone" ? "4155551234" : part === "part-zip" ? "02139" :
        part === "part-amount" ? "10" : "Ada";
      edit(inputs[0], good);
      if (count === 2) {
        await paint();
        if (ticks()) return "tick on incomplete name";
        edit(inputs[1], "Lovelace");
      }
      await paint();
      if (inputs.some(e => !e.value || e.getAttribute("aria-invalid") === "true")) return "valid edit rejected";
      const n = ticks();
      for (const input of inputs) edit(input, "");
      await paint();
      return ticks() ? "tick after clearing" : n === count ? "tick_appears" : n ? n + " ticks" : "none";
    }
    const prior = new Set(d.getAnimations());
    if (key === "fill") {
      const lookup = inputs.find(input => input.__selectPlace);
      if (!lookup) return "no Places listener";
      lookup.__selectPlace();
      const values = inputs.map(input => input.value);
      if (values.join("|") !== "123 Main St|Springfield|IL|62701") return "filled " + values.join("|");
      const effects = inputs.map(input => input.getAnimations().filter((a: any) => !prior.has(a)).map((a: any) => a.effect)
        .filter((e: any) => {
          const frames = e.getKeyframes();
          return Number(frames[0]?.opacity) === 0 && Number(frames.at(-1)?.opacity) === 1;
        }).map((e: any) => e.getTiming().delay + "/" + e.getTiming().duration).join(","));
      if (effects.every(e => !e)) return "none";
      if (effects.every(e => e === "0/200")) return "fade";
      return effects.every((e, i) => e === i * 120 + "/120") ? "one_by_one" : "timings " + effects.join("|");
    }
    // Observe short WAAPI translations while the failed Continue is on screen.
    const next = d.querySelector("[data-lg-continue]");
    if (!next) return "missing Continue";
    for (const input of inputs) {
      input.value = "";
      input.dispatchEvent(new w.Event("input", { bubbles: true }));
    }
    next.click();
    const shakes = new Set<number>();
    for (let i = 0; i < 5; i++) {
      await paint();
      for (const a of d.getAnimations()) {
        const el = a.effect?.target;
        if (prior.has(a) || !el || !(host.contains(el) || el.contains(host))) continue;
        const xs = a.effect.getKeyframes().map((f: any) => parseFloat(f.translate));
        if (Math.min(...xs) < 0 && Math.max(...xs) > 0) shakes.add(a.effect.getTiming().duration);
      }
    }
    if (!shakes.size) {
      const error = ".lg-error,[aria-invalid=true]";
      return host.matches(error) || host.closest(error) || host.querySelector(error) ||
        [...d.querySelectorAll("[data-lg-error-for]")].some(e => visible(e) && e.textContent.trim()) ? "none" : "no validation";
    }
    return shakes.size === 1 && shakes.has(300) ? "shake" : "shake ms " + [...shakes].join(",");
  }, { id: q, part: row.part, key: row.measure });
}
