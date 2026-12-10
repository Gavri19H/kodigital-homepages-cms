import { readFileSync } from "node:fs";
import { setImmediate as tick } from "node:timers/promises";
import { createContext, runInContext } from "node:vm";
import { afterAll, beforeAll, expect, it, onTestFinished, vi } from "vitest";
import { buildDynamicRuntime } from "../scripts/build-leadgen-runtime";
import { validateSectionContent, type LeadgenComponentNode } from "../src/public/leadgen/components/content-schema";
import { renderSectionComponents } from "../src/public/leadgen/components/presets";
import { toPublicComponent, type LeadgenPublicConfig } from "../src/public/leadgen/config-dto";
import { defaultFunnelDesign } from "../src/public/leadgen/designs/default-funnel/tokens";
import type { LgDynRuntime } from "../src/public/leadgen/dynamic/client/hooks";
import * as l1 from "../src/public/leadgen/dynamic/l1";
import { __resetDynamicRegistryForTests, packsFor, registerDynamicLanes, usesDynamic } from "../src/public/leadgen/dynamic/registry";
import { LEADGEN_RUNTIME_JS } from "../src/public/leadgen/runtime/engine-bundle.generated";
import type { LgComponentConfig } from "../src/public/leadgen/runtime/state";
import { validateValue } from "../src/public/leadgen/runtime/validation";
import { miniDocument, MiniNode } from "./helpers/mini-dom";

const { config: legacy } = JSON.parse(readFileSync(new URL("./fixtures/leadgen-legacy-pin/legacy-variant-preview.json", import.meta.url), "utf8")) as { config: LeadgenPublicConfig };
const offered = [{ iso: "IL", pattern: "il" }, { iso: "US", pattern: "nanp" }, { iso: "GB", pattern: "e164_intl" }];
const country = { picker: "flag_and_code", starts_in: "visitors_country", countries_offered: offered };
const custom = { mask: { pattern: "2-3-4", message: "Enter all nine digits." } };

function phone(setting?: unknown, format?: unknown, props: Record<string, unknown> = {}): LeadgenComponentNode {
  return {
    type: "PhoneInputQuestion", question_id: "q_phone", question_key: "callback", internal_field: "phone", required: true,
    props: { ...(format !== undefined && { phone_format: format }),
      ...(setting !== undefined && { dyn: { phone_country: { country: setting } } }), ...props },
  };
}
function configFor(parts: LeadgenComponentNode[]): LeadgenPublicConfig {
  return { ...legacy, sections: [{ ...legacy.sections[0]!, components: parts.map(node => toPublicComponent(node)) }] };
}
const render = (parts: LeadgenComponentNode[]) => renderSectionComponents(parts, defaultFunnelDesign);
const contract = (format: unknown) => toPublicComponent(phone(undefined, format)).client_validation?.phone;

let assets: Awaited<ReturnType<typeof buildDynamicRuntime>>;
beforeAll(async () => {
  __resetDynamicRegistryForTests();
  registerDynamicLanes([l1]);
  assets = await buildDynamicRuntime();
});
afterAll(__resetDynamicRegistryForTests);

async function visit(parts: LeadgenComponentNode[], latePack?: string) {
  const config = configFor(parts);
  const document = miniDocument('<html><head></head><body><main id="lg-funnel-root" data-lg-preview="1">' +
    '<section data-lg-section data-lg-index="0">' + render(parts) + '</section></main><script id="lg-config" type="application/json">' +
    JSON.stringify(config) + "</script></body></html>");
  document.readyState = "loading";
  function wire(el: MiniNode) {
    return Object.assign(el, {
      dataset: {}, ownerDocument: document, type: el.getAttribute("type"),
      contains: (node: MiniNode) => el === node || el.all().includes(node),
      before(node: MiniNode) {
        const parent = el.parentNode!;
        node.parentNode?.removeChild(node);
        parent.childNodes.splice(parent.childNodes.indexOf(el), 0, node);
        node.parentNode = parent;
      },
      dispatchEvent: (event: Event) => !el.fire(event.type).defaultPrevented,
      setSelectionRange: vi.fn(),
    });
  }
  document.root.all().forEach(wire);
  document.createElement = tag => wire(new MiniNode(tag));
  const window = Object.assign(new EventTarget(), {
    __LG_DYN__: undefined as LgDynRuntime | undefined,
    __LG_ENGINE__: undefined as { getAnswers(): Record<string, unknown> } | undefined,
  });
  const warn = vi.fn();
  onTestFinished(() => expect(warn.mock.calls).toEqual([]));
  let resolveVisitor!: (result: Response) => void;
  const fetch = vi.fn(() => new Promise<Response>(resolve => { resolveVisitor = resolve; }));
  const vm = createContext({
    window, document, location: new URL("https://preview.invalid/"), crypto, navigator: { language: "en-US" },
    Event, CustomEvent, URLSearchParams, CSS: { escape: String }, Node: { TEXT_NODE: 3 },
    Element: MiniNode, HTMLElement: MiniNode, HTMLInputElement: MiniNode, fetch,
    addEventListener: vi.fn(), dispatchEvent: vi.fn(), setTimeout: vi.fn(), clearTimeout: vi.fn(), console: { warn },
  });
  runInContext(usesDynamic(config) ? assets.engine.js : LEADGEN_RUNTIME_JS, vm);
  const load = (name: string) => runInContext(assets.packs[name]!.js, vm);
  for (const name of packsFor(config).first) if (name !== latePack) load(name);
  document.root.fire("DOMContentLoaded");
  await tick();
  expect(document.getElementById("lg-funnel-root")!.getAttribute("data-lg-ready")).toBe("1");
  let active = config.sections[0]!.components as LgComponentConfig[];
  window.__LG_DYN__?.register("observe-phone-config", { boot(api) { active = api.config.sections[0]!.components; } });
  const answers = () => window.__LG_ENGINE__!.getAnswers();
  const input = (index = 0) => document.querySelectorAll('input[type="tel"]')[index]!;
  const picker = (index = 0) => document.querySelectorAll('select[aria-label="Country"]')[index];
  return {
    document, fetch, input, picker, answers, active,
    type(value: string, index = 0) { input(index).value = value; input(index).fire("input"); },
    pick(iso: string, index = 0) {
      const select = picker(index);
      expect(select, "country control on the phone input").toBeDefined();
      select!.value = iso;
      select!.fire("change");
    },
    check(index = 0) {
      const part = active[index]!;
      return validateValue(part, answers()[part.internal_field!], true);
    },
    async visitor(iso: string | null) {
      expect(fetch).toHaveBeenCalledExactlyOnceWith("/lg/dyn/l1/visitor", { cache: "no-store", credentials: "same-origin" });
      resolveVisitor(Response.json({ country: iso, region: null }));
      await tick();
    },
    async loadLatePack() { expect(packsFor(config).first).toContain(latePack); load(latePack!); await tick(); },
  };
}

it("compiles each offered pattern with the ordinary phone compiler and loads the visitor resolver only for visitor starts", () => {
  const node = phone({ ...country, countries_offered: [...offered, { iso: "CA", pattern: "seven_digits" }, { iso: "FR", pattern: "custom" }] }, custom);
  expect(validateSectionContent({ components: [node] }).errors).toEqual([]);
  const part = toPublicComponent(node);
  expect(part.client_validation?.phone).toEqual(contract(custom));
  expect(part.dyn?.phone_country).toMatchObject({ country: {
    countries_offered: ["il", "nanp", "e164_intl", { mask: { pattern: "3-4" } }, custom].map(format => ({ contract: contract(format) })),
  } });
  // contract L5b-INT4-1 (pack split), L5b-INT4-1: the picker draws in l1-phone.
  expect(packsFor(configFor([node])).first).toEqual(["l1", "l1-phone"]);
  expect(packsFor(configFor([phone({ ...country, starts_in: "united_states" })])).first).toEqual(["l1-phone"]);
});

it("rejects unusable country lists and unknown checks on save and drops them from the public DTO", () => {
  for (const invalid of [
    { ...country, picker: "text" }, { ...country, starts_in: "GB" }, { ...country, countries_offered: [] },
    { ...country, countries_offered: [offered[0], offered[0]] },
    { ...country, countries_offered: [{ iso: "USA", pattern: "nanp" }] },
    { ...country, countries_offered: [{ iso: "IL", pattern: "new_rule" }] },
    { ...country, countries_offered: [{ iso: "IL", pattern: "il", regex: ".*" }] },
    { ...country, countries_offered: [{ iso: "FR", pattern: "custom" }] },
  ]) {
    const node = phone(invalid);
    expect(validateSectionContent({ components: [node] }).errors.length).toBeGreaterThan(0);
    expect(toPublicComponent(node)).toEqual(toPublicComponent(phone()));
  }
  const wrongPart: LeadgenComponentNode = { ...phone(country), type: "FreeTextQuestion" };
  expect(validateSectionContent({ components: [wrongPart] }).errors.length).toBeGreaterThan(0);
  expect(toPublicComponent(wrongPart).dyn).toBeUndefined();
});

it("shows flags and the pattern's dial code, validates each selection, and records only the phone answer", async () => {
  const node = phone({ ...country, starts_in: "united_states" }, "il", { label: "Call me", icon: "phone" });
  const page = await visit([node]);
  expect(page.picker()?.value).toBe("US");
  expect(page.input().closest(".lg-field-box")?.querySelector(".lg-field-icon")).toBeTruthy();
  expect(page.fetch).not.toHaveBeenCalled();
  const options = page.picker()!.querySelectorAll("option").filter(option => option.value);
  expect(options.map(option => option.value)).toEqual(["IL", "US", "GB"]);
  expect(options.map(option => option.textContent)).toEqual([
    expect.stringContaining("🇮🇱 +972"), expect.stringContaining("🇺🇸 +1"), expect.stringContaining("🇬🇧"),
  ]);
  expect(options[2]!.textContent).not.toMatch(/\+\d/);
  expect(page.answers()).toEqual({});
  page.type("(415) 555-1234");
  expect(page.answers()).toEqual({ phone: "4155551234" });
  expect(page.check()).toEqual([]);
  page.pick("IL");
  expect(page.check()).toEqual([{ code: "phone_format", message: "Enter a valid Israeli phone number." }]);
  page.type("0523456789");
  expect(page.answers()).toEqual({ phone: "0523456789" });
  expect(page.check()).toEqual([]);
  page.pick("GB");
  expect(page.check()[0]?.message).toBe((contract("e164_intl") as { message: string }).message);
  page.type("+442071234567");
  expect(page.answers()).toEqual({ phone: "+442071234567" });
  expect(page.check()).toEqual([]);
});

it("retains the part's custom mask and its incomplete message as long as the visitor country is pending", async () => {
  const page = await visit([phone(country, custom)]);
  expect(page.picker()?.value).toBe("");
  expect(page.input().getAttribute("data-lg-mask-scaffold")).toBe("__-___-____");
  page.type("12345");
  expect(page.input().value).toBe("12-345-____");
  expect(page.answers()).toEqual({ phone: "12345" });
  expect(page.check()).toEqual([{ code: "phone_format", message: "Enter all nine digits." }]);
  page.type("123456789");
  expect(page.check()).toEqual([]);
});

it.each([["US", "US"], ["FR", "IL"], [null, "IL"]] as const)(
  "starts from the resolved country %s or the first offer and retires the original mask", async (iso, expected) => {
    const page = await visit([phone(country, custom)]);
    page.type("0523");
    await page.visitor(iso);
    expect(page.picker()?.value).toBe(expected);
    expect(page.active[0]!.client_validation?.phone).toEqual(contract(expected === "IL" ? "il" : "nanp"));
    expect(page.input().getAttribute("data-lg-mask-digits")).toBeNull();
    expect(page.input().getAttribute("placeholder")).toBeNull();
    expect(page.input().value).toBe("0523");
    expect(page.answers()).toEqual({ phone: "0523" });
  },
);

it("keeps a manual choice across a late visitor reply and reuses native US storage for an already typed number", async () => {
  const page = await visit([phone(country, "e164_intl")], "l1");
  await page.loadLatePack();
  page.type("+1 (415) 555-1234");
  expect(page.answers()).toEqual({ phone: "+14155551234" });
  page.pick("US");
  expect(page.answers()).toEqual({ phone: "4155551234" });
  await page.visitor("IL");
  expect(page.picker()?.value).toBe("US");
  expect(page.check()).toEqual([]);
});

it("swaps seven-digit and custom scaffolds without losing existing digits on a switch to a shorter mask", async () => {
  const rows = [{ iso: "CA", pattern: "seven_digits" }, { iso: "FR", pattern: "custom" }, { iso: "GB", pattern: "e164_intl" }];
  const page = await visit([phone({ ...country, starts_in: "united_states", countries_offered: rows }, custom, { placeholder: "Your number" })]);
  expect(page.picker()?.value).toBe("CA");
  expect(page.input().getAttribute("data-lg-mask-scaffold")).toBe("___-____");
  page.type("5551234");
  expect(page.input().value).toBe("555-1234");
  expect(page.check()).toEqual([]);
  page.pick("FR");
  expect(page.input().value).toBe("55-512-34__");
  expect(page.check()[0]?.message).toBe("Enter all nine digits.");
  page.type("052345678");
  expect(page.answers()).toEqual({ phone: "052345678" });
  page.pick("CA");
  expect(page.answers()).toEqual({ phone: "052345678" });
  expect(page.input().value).toContain("052345678");
  expect(page.check()[0]?.code).toBe("phone_format");
  expect(page.input().getAttribute("placeholder")).toBe("Your number");
  page.pick("GB");
  page.type("+442071234567");
  page.pick("CA");
  page.pick("GB");
  expect(page.input().value).toBe("+442071234567");
  expect(page.answers()).toEqual({ phone: "+442071234567" });
  expect(page.check()).toEqual([]);
  page.type("+354555010");
  page.pick("FR");
  expect(page.answers()).toEqual({ phone: "354555010" });
  page.pick("GB");
  expect(page.answers()).toEqual({ phone: "+354555010" });
  page.pick("FR");
  page.type("987654321");
  page.pick("GB");
  expect(page.answers()).toEqual({ phone: "987654321" });
  const national = await visit([phone({ ...country, starts_in: "united_states",
    countries_offered: [...offered, { iso: "CA", pattern: "custom" }] }, { mask: { pattern: "(3) 3-4" } })]);
  national.type("+1 (415) 555-1234");
  national.pick("CA");
  expect(national.input().value).toBe("(415) 555-1234");
  expect(national.answers()).toEqual({ phone: "4155551234" });
});

it("keeps choices independent across two phones and derives the code from the pattern assigned to the ISO flag", async () => {
  const node = phone({ ...country, starts_in: "united_states", countries_offered: [{ iso: "CA", pattern: "nanp" }, ...offered] });
  const other = { ...phone(country), question_id: "q_other", question_key: "other", internal_field: "alternate" };
  const page = await visit([node, other]);
  await page.visitor("IL");
  page.pick("CA");
  expect(page.picker()!.querySelector('option[value="CA"]')!.textContent).toContain("🇨🇦 +1");
  expect(page.picker(1)?.value).toBe("IL");
  page.type("(415) 555-1234");
  page.type("0523456789", 1);
  expect(page.answers()).toEqual({ phone: "4155551234", alternate: "0523456789" });
  expect([page.check(), page.check(1)]).toEqual([[], []]);
});

it("serves the classic component, markup, check and storage for an absent or hidden picker", async () => {
  const plain = phone();
  for (const node of [plain, phone({ ...country, picker: "hidden" }), phone({ picker: "hidden" })]) {
    expect(validateSectionContent({ components: [node] }).errors).toEqual([]);
    expect(JSON.stringify(toPublicComponent(node))).toBe(JSON.stringify(toPublicComponent(plain)));
    expect(render([node])).toBe(render([plain]));
    expect(usesDynamic(configFor([node]))).toBe(false);
    expect(packsFor(configFor([node]))).toEqual({ first: [], later: [] });
    const page = await visit([node]);
    expect(page.picker()).toBeUndefined();
    expect(page.document.getElementById("lg-dyn-l1-inputs")).toBeNull();
    page.type("(415) 555-1234");
    expect(page.answers()).toEqual({ phone: "4155551234" });
    expect(page.check()).toEqual([]);
    page.type("0523456789");
    expect(page.check()[0]?.message).toBe("Enter a valid US phone number.");
  }
  // Another setting can already load l1-inputs on the same phone.
  const look = { input_look: { text_box: "centre" } };
  const existing = phone(undefined, custom, { dyn: look });
  const hidden = phone(undefined, custom, { dyn: { ...look, phone_country: { country: { ...country, picker: "hidden" } } } });
  const previous = await visit([existing]);
  const page = await visit([hidden]);
  expect(page.document.head!.innerHTML).toBe(previous.document.head!.innerHTML);
  expect(page.document.querySelector("section")!.innerHTML).toBe(previous.document.querySelector("section")!.innerHTML);
  expect(page.picker()).toBeUndefined();
  page.type("123456789");
  expect(page.answers()).toEqual({ phone: "123456789" });
  expect(page.check()).toEqual([]);
});
