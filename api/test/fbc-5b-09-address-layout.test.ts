import { fileURLToPath } from "node:url";
import { runInNewContext } from "node:vm";
import { afterAll, afterEach, beforeAll, expect, it, vi } from "vitest";
import { buildDynamicPacks } from "../scripts/build-leadgen-runtime";
import { toFunnelId, toFunnelVariantId, toQuoteId } from "../src/leadgen/funnel";
import { validateSectionContent, type LeadgenComponentNode } from "../src/public/leadgen/components/content-schema";
import { renderSectionComponents } from "../src/public/leadgen/components/presets";
import { projectSectionComponents, type LeadgenPublicConfig, type PublicSectionComponent } from "../src/public/leadgen/config-dto";
import { defaultFunnelDesign } from "../src/public/leadgen/designs/default-funnel/tokens";
import * as l1 from "../src/public/leadgen/dynamic/l1";
import * as l2 from "../src/public/leadgen/dynamic/l2";
import { __resetDynamicRegistryForTests, dynOptionGroups, packsFor, registerDynamicLanes, usesDynamic } from "../src/public/leadgen/dynamic/registry";
import { visiblePage } from "./helpers/leadgen-visible-paint";
import { miniDocument, MiniNode } from "./helpers/mini-dom";

// The property address in the Home insurance · Allstate catalogue example.
const fields = ["street", "city", "state", "zip"].map(field => ({
  field, mode: "autofill", required: true, ...(field === "zip" && { validation: "zip5" }),
}));
const maps = {
  enabled: true, jobs: { autocomplete: true, validate: true, auction: true },
  fills: { street: "property_street", city: "town", state: "region", zip: "postal" },
};
function address(dyn?: Record<string, unknown>, props?: Record<string, unknown>): LeadgenComponentNode {
  return {
    type: "AddressAutocompleteQuestion", question_id: "q_property", question_key: "property_address",
    internal_field: "property_address", answer_type: "object", required: true,
    props: { label: "Street address", fields, maps, ...props, ...(dyn && { dyn }) },
  };
}

const render = (node: LeadgenComponentNode) => renderSectionComponents([node], defaultFunnelDesign);
const project = (node: LeadgenComponentNode) => projectSectionComponents([node])[0]!;
function config(...components: PublicSectionComponent[]): LeadgenPublicConfig {
  const id = "00000000000000000000000001";
  return {
    quote_id: toQuoteId("lgq_" + id), funnel_id: toFunnelId("lgf_" + id), funnel_variant_id: toFunnelVariantId("lgn_" + id),
    funnel_name: "Home insurance", content_version: 1, funnel_design_id: "default", design_tokens: {}, section_order_hash: "test",
    ga4_measurement_id: null, funnel_ab_test_id: "", funnel_ab_test_revision: 0, variant_label: "A",
    traffic_allocation_bp: 10000, assignment_reason: "single_control",
    sections: [{ section_index: 0, section_public_id: "property", headline: "", continue_mode: "button",
      address_validation_enabled: false, section_mapping_version: 1, answer_mapping_version: "0", components }],
  };
}
function inputLook() {
  const group = dynOptionGroups().find(group => group.key === "input_look");
  expect(group, "registered input_look").toBeDefined();
  return group!;
}

type Client = {
  hooks: { decorateComponent(component: PublicSectionComponent, el: MiniNode): void };
  css: string;
};
const client = () => vi.importActual<Client>("../src/public/leadgen/dynamic/l1/client/inputs");
let classicHtml: string;
beforeAll(() => {
  __resetDynamicRegistryForTests();
  classicHtml = render(address());
  registerDynamicLanes([l1, l2]);
});
afterAll(__resetDynamicRegistryForTests);
afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); });

it("keeps the original address bytes and classic engine when neither setting is stored", () => {
  expect(render(address())).toBe(classicHtml);
  const plain = project(address());
  expect(plain).not.toHaveProperty("dyn");
  expect(usesDynamic(config(plain))).toBe(false);
  expect(packsFor(config(plain))).toEqual({ first: [], later: [] });
});

it("registers the typed parts and omits an untouched layout from projection and markup", () => {
  const group = inputLook();
  expect(group.lane).toBe("l1");
  // contract L5b-INT4-1 (pack split), L5b-INT4-1: input looks pick their pack by value; Name looks use l1-text.
  expect(group.packs).toEqual([]);
  expect(group.valuePacks!({ layout_boxes: "one_box_only" })).toEqual(["l1-inputs"]);
  expect(group.valuePacks!({ name_full: true })).toEqual(["l1-text"]);
  expect(new Set(group.forTypes)).toEqual(new Set(["DropdownQuestion", "SearchableDropdownQuestion", "NumberInputQuestion",
    "DateQuestion", "EmailInputQuestion", "PhoneInputQuestion", "NameFieldsGroup", "AddressAutocompleteQuestion",
    "ZIPInputQuestion", "FreeTextQuestion", "CurrencyInputQuestion"]));
  for (const absent of [undefined, {}]) {
    expect(group.validate(absent, address())).toEqual([]);
    expect(group.project(absent, address())).toBeUndefined();
    expect(group.serverAttrs!(absent, address())).toEqual({});
  }
  expect(render(address({ input_look: {} }))).toBe(classicHtml);
  expect(packsFor(config(project(address({ input_look: {} })))).first).not.toContain("l1-inputs");
});

it.each(["street_then_city_state", "one_under_another", "one_box_only"])("saves and renders %s without changing the answer keys", layout_boxes => {
  const single = layout_boxes === "one_box_only" ? { fields: [{ field: "full_address" }] } : undefined;
  const look = { layout_boxes };
  const node = address({ input_look: look }, single);
  expect(validateSectionContent({ components: [node] }).errors).toEqual([]);
  expect(inputLook().project(look, node)).toEqual(look);
  expect(inputLook().serverAttrs!(look, node)).toHaveProperty("data-l1-layout-boxes", layout_boxes);
  const part = project(node);
  expect(part.dyn).toEqual({ input_look: look });
  expect(packsFor(config(part)).first).toContain("l1-inputs");
  const doc = miniDocument(render(node));
  expect(doc.querySelector("[data-lg-question]")!.getAttribute("data-l1-layout-boxes")).toBe(layout_boxes);
  const keys = (html: string) => miniDocument(html).querySelectorAll("input").map(input => input.closest("[data-lg-field]")!.getAttribute("data-lg-field"));
  expect(keys(render(node))).toEqual(keys(render(address(undefined, single))));
  expect(doc.querySelectorAll("[data-lg-input]")).toHaveLength(single ? 1 : 4);
});

it("rejects One box only for authored and default composites without hiding or merging boxes", () => {
  const look = { layout_boxes: "one_box_only" };
  for (const props of [{ fields }, { fields: undefined }, { fields: [{ field: "bogus" }] }]) {
    const node = address({ input_look: look }, props);
    expect(validateSectionContent({ components: [node] }).errors).toContainEqual(expect.objectContaining({
      path: "components[0].props.dyn.input_look.layout_boxes",
      message: "One box only needs a single address box. Use Plain text address, or pick another layout.",
    }));
    expect(project(node).dyn).toBeUndefined();
    expect(render(node)).toBe(render(address(undefined, props)));
  }
});

it("rejects unknown fields, invalid layouts and address settings on other typed parts", () => {
  for (const [raw, type, path] of [
    [{ layout_box: "one_under_another" }, "AddressAutocompleteQuestion", "layout_box"],
    [{ layout_boxes: "columns" }, "AddressAutocompleteQuestion", "layout_boxes"],
    [{ layout_boxes: "one_under_another" }, "EmailInputQuestion", "layout_boxes"],
    ["street_then_city_state", "AddressAutocompleteQuestion", ""],
  ] as const) {
    const node = { ...address({ input_look: raw }), type };
    expect(inputLook().validate(raw, node)).toMatchObject([{ path }]);
    expect(project(node).dyn).toBeUndefined();
    expect(inputLook().serverAttrs!(raw, node)).toEqual({});
  }
});

it("puts street on its own row and lets city, state and ZIP share the next row under their mapped names", async () => {
  const { css, hooks } = await client();
  const look = { layout_boxes: "street_then_city_state" };
  const node = address({ input_look: look }, { fields: [...fields].reverse() });
  const doc = miniDocument(render(node));
  hooks.decorateComponent(project(node), doc.querySelector("[data-lg-question]")!);
  for (const viewport of ["mobile", "desktop"] as const) {
    const painted = visiblePage(css, doc.root.innerHTML, viewport).visible;
    const row = painted.find(el => el.el.classes.has("lg-address-fields"))!.style;
    expect(row.get("flex-direction")?.value).toBe("row");
    expect(row.get("flex-wrap")?.value).toBe("wrap");
    const boxes = painted.filter(el => el.el.classes.has("lg-address-field-wrap"))
      .sort((a, b) => Number(a.style.get("order")?.value) - Number(b.style.get("order")?.value));
    expect(boxes.map(el => el.el.attrs.get("data-lg-field"))).toEqual(["property_street", "town", "region", "postal"]);
    expect(boxes[0]!.style.get("flex-basis")?.value).toBe("100%");
    expect(boxes.every(box => box.style.get("min-width")?.value === "0")).toBe(true);
    expect(boxes.slice(1).every(box => box.style.get("flex-basis")?.value !== "100%")).toBe(true);
    expect(visiblePage(css, classicHtml, viewport).visible.find(el => el.el.classes.has("lg-address-fields"))!.style
      .get("flex-direction")?.value).toBe("column");
  }
});

// Ticket #12 A8: Street 2 sits directly under Street, full width, ahead of City.
it("puts Street 2 directly under street on its own row, and still falls back for an unknown kind", async () => {
  const { css, hooks } = await client();
  const look = { layout_boxes: "street_then_city_state" };
  const withStreet2 = [fields[0]!, { field: "street2", mode: "manual" }, ...fields.slice(1)];
  const node = address({ input_look: look }, { fields: withStreet2 });
  expect(validateSectionContent({ components: [node] }).errors).toEqual([]);
  const doc = miniDocument(render(node));
  hooks.decorateComponent(project(node), doc.querySelector("[data-lg-question]")!);
  const tags = (d: ReturnType<typeof miniDocument>) => d.querySelectorAll(".lg-address-field-wrap").map(box => box.getAttribute("data-l1-box"));
  expect(tags(doc)).toEqual(["street", "street2", "city", "state", "zip"]);
  for (const viewport of ["mobile", "desktop"] as const) {
    const boxes = visiblePage(css, doc.root.innerHTML, viewport).visible.filter(el => el.el.classes.has("lg-address-field-wrap"))
      .sort((a, b) => Number(a.style.get("order")?.value) - Number(b.style.get("order")?.value));
    expect(boxes.map(el => el.el.attrs.get("data-lg-field"))).toEqual(["property_street", "property_address_street2", "town", "region", "postal"]);
    expect(boxes.slice(0, 2).map(box => box.style.get("flex-basis")?.value)).toEqual(["100%", "100%"]);
    expect(boxes.slice(2).every(box => box.style.get("flex-basis")?.value !== "100%")).toBe(true);
  }

  // Three boxes on the page, but the stored list names an unknown kind: the default tags, as today.
  const threeBoxes = miniDocument(render(address({ input_look: look }, { fields: [fields[0]!, fields[1]!, fields[3]!] })));
  const bogus = project(address({ input_look: look }, { fields: [fields[0]!, { field: "bogus" }, fields[3]!] }));
  hooks.decorateComponent(bogus, threeBoxes.querySelector("[data-lg-question]")!);
  expect(tags(threeBoxes)).toEqual(["street", "city", "state"]);
});

// The real engine wires Places, handles the bubbling changes and exposes the
// recorded answers. Only the SDK and browser surfaces are stand-ins.
async function openLookup(motion?: string, props?: Record<string, unknown>, reduced = false) {
  const node = address(motion ? { answer_motion: { lookup_fills_boxes: motion } } : undefined, props);
  const doc = miniDocument('<main><section data-lg-section data-lg-section-id="property" data-lg-index="0">' + render(node) + "</section></main>");
  const host = doc.querySelector("[data-lg-question]")!;
  const inputs = host.querySelectorAll("input");
  const animations: Array<{ input: MiniNode; frames: Array<{ opacity?: number }>; delay: number }> = [];
  const changes: Array<[string | null, string]> = [];
  for (const input of inputs) Object.assign(input, {
    dispatchEvent(event: Event) {
      expect(event.bubbles).toBe(true);
      const init = { type: event.type, isTrusted: event.isTrusted };
      input.fire(event.type, init);
    },
    animate(frames: Array<{ opacity?: number }>, timing: { delay?: number }) {
      animations.push({ input, frames, delay: timing.delay ?? 0 });
      return { cancel() {} };
    },
  });
  doc.addEventListener("change", ({ target }) => changes.push([target.closest("[data-lg-field]")!.getAttribute("data-lg-field"), target.value]));
  let selectPlace: (() => void) | undefined;
  let wired = 0;
  class Autocomplete {
    addListener(event: string, fn: () => void) {
      expect(event).toBe("place_changed");
      selectPlace = fn;
      wired++;
    }
    getPlace() {
      return { address_components: [
        { types: ["street_number"], long_name: "123" }, { types: ["route"], long_name: "Main St" },
        { types: ["locality"], long_name: "Springfield" }, { types: ["administrative_area_level_1"], short_name: "IL" },
        { types: ["postal_code"], long_name: "62701" },
      ] };
    }
  }
  const matchMedia = (query: string) => ({ matches: reduced && query === "(prefers-reduced-motion: reduce)" });
  const win = { google: { maps: { places: { Autocomplete } } }, matchMedia,
    __LG_ENGINE__: undefined as { getAnswers(): Record<string, unknown> } | undefined };
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  vi.stubGlobal("window", win);
  vi.stubGlobal("document", doc);
  vi.stubGlobal("location", { href: "https://preview.invalid/", search: "" });
  vi.stubGlobal("Element", MiniNode);
  vi.stubGlobal("HTMLElement", MiniNode);
  vi.stubGlobal("HTMLInputElement", MiniNode);
  vi.stubGlobal("matchMedia", matchMedia);
  const { hooks } = await client();
  // On a base without 5a's answer_motion validator, supply its stored value
  // across that one boundary. Once registered, exercise its real projection.
  const part = project(node);
  if (motion && !dynOptionGroups().some(group => group.key === "answer_motion")) {
    part.dyn = { answer_motion: { lookup_fills_boxes: motion } };
  }
  hooks.decorateComponent(part, host);
  hooks.decorateComponent(part, host);
  const { LgEngine } = await vi.importActual<{
    LgEngine: new (root: MiniNode, config: LeadgenPublicConfig, preview: boolean) => { init(): Promise<void> };
  }>("../src/public/leadgen/runtime/engine");
  await new LgEngine(doc.querySelector("main")!, config(part), true).init();
  return { inputs, animations, changes, wired, selectPlace, answers: () => win.__LG_ENGINE__!.getAnswers() };
}

const filled = [["property_street", "123 Main St"], ["town", "Springfield"], ["region", "IL"], ["postal", "62701"]];
it.each(["one_by_one", "fade"])("reveals the actual Places fills with %s and records each answer immediately", async motion => {
  const { selectPlace, wired, animations, changes, inputs, answers } = await openLookup(motion);
  expect(wired).toBe(1);
  selectPlace!();
  expect(changes).toEqual(filled);
  expect(answers()).toEqual(Object.fromEntries(filled));
  expect(inputs.map(input => input.value)).toEqual(filled.map(([, value]) => value));
  expect(animations.map(a => a.input)).toEqual(inputs);
  expect(animations.every(a => a.frames[0]?.opacity === 0 && a.frames[a.frames.length - 1]?.opacity === 1)).toBe(true);
  const delays = animations.map(a => a.delay);
  expect(delays[0]).toBe(0);
  if (motion === "fade") expect(new Set(delays).size).toBe(1);
  else expect(delays.slice(1).every((delay, i) => delay > delays[i]!)).toBe(true);
  animations.length = 0;
  selectPlace!();
  expect(animations.map(a => a.delay)).toEqual(delays);
  expect(changes).toEqual([...filled, ...filled]);
});

it.each([[undefined, false], ["none", false], ["fade", true], ["one_by_one", true]] as const)(
  "keeps every filled value with setting %s and reduced motion %s", async (motion, reduced) => {
    const { selectPlace, changes, animations, answers } = await openLookup(motion, {}, reduced);
    selectPlace!();
    expect(changes).toEqual(filled);
    expect(answers()).toEqual(Object.fromEntries(filled));
    expect(animations).toEqual([]);
  },
);

it("leaves typed and unmapped boxes alone, including an entirely manual address", async () => {
  const manual = await openLookup("fade", { fields: fields.map(field => ({ ...field, mode: "manual" })) });
  expect(manual.wired).toBe(0);
  manual.inputs[0]!.value = "Visitor address";
  manual.inputs[0]!.fire("change");
  expect(manual.animations).toEqual([]);

  const mixed = await openLookup("one_by_one", { fields: fields.map(field => field.field === "zip" ? { ...field, mode: "manual" } : field) });
  const typedChange = { type: "change", isTrusted: true };
  mixed.inputs[0]!.value = "Typed street";
  mixed.inputs[0]!.fire("change", typedChange);
  mixed.inputs[3]!.value = "01234";
  mixed.inputs[3]!.fire("change");
  expect(mixed.animations).toEqual([]);
  mixed.selectPlace!();
  expect(mixed.animations.map(a => a.input)).toEqual(mixed.inputs.slice(0, 3));
  expect(mixed.inputs[3]!.value).toBe("01234");
});

it("fades the lone full-address input on selection and leaves a disabled lookup idle", async () => {
  const single = await openLookup("fade", { fields: [{ field: "full_address" }], maps: { enabled: true, jobs: { autocomplete: true } } });
  single.inputs[0]!.value = "123 Main St, Springfield, IL";
  single.selectPlace!();
  expect(single.changes).toEqual([["property_address", "123 Main St, Springfield, IL"]]);
  expect(single.animations.map(a => a.input)).toEqual(single.inputs);

  const disabled = await openLookup("fade", { maps: { ...maps, enabled: false } });
  expect(disabled.wired).toBe(0);
  disabled.inputs[0]!.fire("change");
  expect(disabled.animations).toEqual([]);
});

it("auto-discovers the new pack and injects its stylesheet just once", async () => {
  const root = fileURLToPath(new URL("../src/public/leadgen/dynamic", import.meta.url));
  const pack = (await buildDynamicPacks(root))["l1-inputs"];
  expect(pack, "built l1-inputs pack").toBeDefined();
  const doc = miniDocument("<html><head></head><body></body></html>");
  const register = vi.fn();
  const globals = { document: doc, window: { __LG_DYN__: { register } } };
  runInNewContext(pack!.js, globals);
  runInNewContext(pack!.js, globals);
  expect(register).toHaveBeenCalledWith("l1-inputs", expect.objectContaining({ decorateComponent: expect.any(Function) }));
  expect(doc.querySelectorAll("style").map(style => style.textContent)).toEqual([(await client()).css]);
});
