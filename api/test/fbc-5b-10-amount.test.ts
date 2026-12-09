import { afterAll, afterEach, beforeAll, expect, it, vi } from "vitest";
import { toFunnelId, toFunnelVariantId, toQuoteId } from "../src/leadgen/funnel";
import { validateSectionContent, type LeadgenComponentNode } from "../src/public/leadgen/components/content-schema";
import { renderSectionComponents } from "../src/public/leadgen/components/presets";
import { projectSectionComponents, type LeadgenPublicConfig, type PublicSectionComponent } from "../src/public/leadgen/config-dto";
import { funnelChromeCss } from "../src/public/leadgen/designs/default-funnel/styles";
import { defaultFunnelDesign } from "../src/public/leadgen/designs/default-funnel/tokens";
import * as l1 from "../src/public/leadgen/dynamic/l1";
import { formatValue } from "../src/public/leadgen/dynamic/l1/formats";
import * as l2 from "../src/public/leadgen/dynamic/l2";
import { __resetDynamicRegistryForTests, packsFor, registerDynamicLanes, usesDynamic } from "../src/public/leadgen/dynamic/registry";
import { validateValue } from "../src/public/leadgen/runtime/validation";
import { computedStyle, parseDom, rulesFor } from "./helpers/leadgen-visible-paint";
import { miniDocument, MiniNode } from "./helpers/mini-dom";

const thousands = { input_look: { format: "thousands" } };
const big = { number_look: { look: "big" } };
function question(dyn?: Record<string, unknown>, type: LeadgenComponentNode["type"] = "CurrencyInputQuestion"): LeadgenComponentNode {
  return {
    type, question_id: "q_budget", question_key: "budget", internal_field: "estimated_cost", required: true,
    props: { label: "Project budget", placeholder: "Enter an amount", currency: "£", min: 1, max: 10_000_000, ...(dyn && { dyn }) },
  };
}
const render = (node: LeadgenComponentNode) => renderSectionComponents([node], defaultFunnelDesign);
const project = (node: LeadgenComponentNode) => projectSectionComponents([node])[0]!;
function config(part: PublicSectionComponent): LeadgenPublicConfig {
  const id = "00000000000000000000000001";
  return {
    quote_id: toQuoteId("lgq_" + id), funnel_id: toFunnelId("lgf_" + id), funnel_variant_id: toFunnelVariantId("lgn_" + id),
    funnel_name: "Budget", content_version: 1, funnel_design_id: "default", design_tokens: {}, section_order_hash: "test",
    ga4_measurement_id: null, funnel_ab_test_id: "", funnel_ab_test_revision: 0, variant_label: "A",
    traffic_allocation_bp: 10000, assignment_reason: "single_control",
    sections: [{ section_index: 0, section_public_id: "cost", headline: "", continue_mode: "button",
      address_validation_enabled: false, section_mapping_version: 1, answer_mapping_version: "0", components: [part] }],
  };
}

let classicAmount: string;
let classicNumber: string;
beforeAll(() => {
  __resetDynamicRegistryForTests();
  classicAmount = render(question());
  classicNumber = render(question(big, "NumberInputQuestion"));
  registerDynamicLanes([l1, l2]);
});
afterAll(__resetDynamicRegistryForTests);
afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); });

type Hooks = {
  boot(api: { answers(): Record<string, unknown> }): void;
  decorateComponent(part: PublicSectionComponent, host: MiniNode): void;
  screenEnter(index: number, section: { components: PublicSectionComponent[] }, el: MiniNode): void;
};
const client = () => vi.importActual<{ hooks: Hooks }>("../src/public/leadgen/dynamic/l1/client/inputs");

it("keeps the classic Amount bytes, input and pack selection with no format", async () => {
  for (const dyn of [undefined, { input_look: {} }]) {
    const node = question(dyn);
    expect(render(node)).toBe(classicAmount);
    const part = project(node);
    expect(part.dyn).toBeUndefined();
    expect(usesDynamic(config(part))).toBe(false);
    expect(packsFor(config(part))).toEqual({ first: [], later: [] });
    const doc = miniDocument(render(node));
    const original = doc.root.innerHTML;
    (await client()).hooks.decorateComponent(part, doc.querySelector(".lg-currency")!);
    expect(doc.root.innerHTML).toBe(original);
  }
});

it("accepts the thousands format on Amount alone and omits rejected values from the public config", () => {
  const amount = question(thousands);
  expect(validateSectionContent({ components: [amount] }).errors).toEqual([]);
  expect(project(amount).dyn).toEqual(thousands);
  expect(packsFor(config(project(amount))).first).toEqual(["l1-inputs"]);
  for (const node of [question({ input_look: { format: "unknown" } }), question({ input_look: { format: "compact" } }),
    question(thousands, "NumberInputQuestion")]) {
    expect(validateSectionContent({ components: [node] }).errors).toContainEqual(expect.objectContaining({
      path: "components[0].props.dyn.input_look.format", message: expect.stringMatching(/thousands separators/i),
    }));
    expect(project(node).dyn).toBeUndefined();
  }
});

it("applies the existing big look to the Amount wrapper only when the stored look is valid", async () => {
  const node = question(big);
  expect(validateSectionContent({ components: [node] }).errors).toEqual([]);
  expect(project(node).dyn).toEqual(big);
  expect(packsFor(config(project(node))).first).toEqual(["l2-units"]);
  const doc = miniDocument(render(node));
  expect(doc.querySelector(".lg-currency")!.getAttribute("data-l2-look")).toBe("big");
  expect(doc.querySelector('[data-l2-look="big"] .lg-currency-input')).toBe(doc.querySelector("[data-lg-input]"));
  const { css } = await vi.importActual<{ css: string }>("../src/public/leadgen/dynamic/l2/client/units");
  const chrome = funnelChromeCss(defaultFunnelDesign);
  // The paint helper accepts quoted attribute selectors and one stylesheet at a time.
  const pack = css.replace(/(\[[\w-]+=)([\w-]+)\]/g, '$1"$2"]');
  const page = parseDom('<main data-funnel-design="default-funnel">' + render(node) + "</main>");
  const field = page.find(el => el.classes.has("lg-currency-input"))!;
  for (const viewport of ["mobile", "desktop"] as const) {
    const rules = [...rulesFor(chrome, viewport), ...rulesFor(pack, viewport)];
    const style = computedStyle(rules, field, page);
    expect(style.get("font-size")?.value).toBe("var(--lg-dyn-number-size,var(--lg-space-xxl))");
    expect(style.get("text-align")?.value).toBe("center");
    expect(computedStyle(rules, page[0]!, page).get("--lg-space-xxl")?.value).toBe(defaultFunnelDesign.spacing.xxl);
  }
  for (const look of [{ look: "unknown" }, { look: "big", extra: true }]) {
    expect(render(question({ number_look: look }))).toBe(classicAmount);
  }
});

it("keeps Number's existing big-look markup byte-identical and still projects its look", () => {
  const node = question(big, "NumberInputQuestion");
  expect(render(node)).toBe(classicNumber);
  expect(project(node).dyn).toEqual(big);
  expect(packsFor(config(project(node))).first).toEqual(["l2-units"]);
});

async function visit(locale = "en-US", dyn: Record<string, unknown> = thousands) {
  const node = question(dyn);
  const part = project(node);
  const doc = miniDocument('<main><section data-lg-section data-lg-section-id="cost" data-lg-index="0">' + render(node) + "</section></main>");
  Object.assign(doc.documentElement, { lang: locale });
  const host = doc.querySelector('[data-question-id="q_budget"]')!;
  const input = host.querySelector("[data-lg-input]")!;
  Object.assign(input, {
    after(sibling: MiniNode) {
      host.childNodes.splice(host.childNodes.indexOf(input) + 1, 0, sibling);
      sibling.parentNode = host;
    },
    dispatchEvent(event: Event) { expect(event.bubbles).toBe(true); input.fire(event.type); return true; },
  });
  const win = { __LG_ENGINE__: undefined as { getAnswers(): Record<string, unknown> } | undefined };
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  vi.stubGlobal("document", doc);
  vi.stubGlobal("window", win);
  vi.stubGlobal("location", { href: "https://preview.invalid/", search: "" });
  for (const name of ["Element", "HTMLElement", "HTMLInputElement"]) vi.stubGlobal(name, MiniNode);
  const { LgEngine } = await vi.importActual<{
    LgEngine: new (root: MiniNode, cfg: LeadgenPublicConfig, preview: boolean) => { init(): Promise<void> };
  }>("../src/public/leadgen/runtime/engine");
  await new LgEngine(doc.querySelector("main")!, config(part), true).init();
  const answers = () => win.__LG_ENGINE__!.getAnswers();
  const { hooks } = await client();
  hooks.boot({ answers });
  hooks.decorateComponent(part, host);
  hooks.decorateComponent(part, host);
  expect(host.querySelectorAll("[data-lg-input]")).toEqual([input]);
  const boxes = host.querySelectorAll("input").filter(box => box !== input);
  expect(boxes, "one visible Amount proxy").toHaveLength(1);
  const proxy = Object.assign(boxes[0]!, {
    selectionStart: 0, selectionEnd: 0,
    setSelectionRange(start: number, end: number) { this.selectionStart = start; this.selectionEnd = end; },
  });
  function edit(text: string, caret = text.length, inputType = "insertText") {
    proxy.value = text;
    proxy.setSelectionRange(caret, caret);
    const event = { type: "input", inputType };
    proxy.fire("input", event);
  }
  return { host, part, input, proxy, edit, answers, reenter: () => hooks.screenEnter(0, { components: [part] }, host) };
}

it("groups each keystroke and records only the digits through the real engine", async () => {
  const { host, input, proxy, edit, answers } = await visit("en-US", { ...thousands, ...big });
  expect(answers()).toEqual({});
  expect(input.getAttribute("aria-hidden")).toBe("true");
  expect(proxy.closest('[data-l2-look="big"]')).toBe(host);
  expect(proxy.classList.contains("lg-currency-input")).toBe(true);
  expect(proxy.getAttribute("inputmode")).toBe("numeric");
  expect(proxy.getAttribute("aria-label")).toBe("Project budget");
  expect(proxy.getAttribute("placeholder")).toBe("Enter an amount");
  expect(host.querySelectorAll(".lg-currency-prefix").map(sign => sign.textContent)).toEqual(["£"]);
  let raw = "";
  for (const digit of "12345") {
    raw += digit;
    edit(proxy.value + digit);
    expect(proxy.value).toBe(formatValue(raw, "thousands", { locale: "en-US" }));
    expect(input.value).toBe(raw);
    expect(answers()).toEqual({ estimated_cost: raw });
  }
  expect(proxy.value).toBe("12,345");
  proxy.fire("change");
  expect(answers().estimated_cost).toBe("12345");
});

it("accepts pasted commas and spaces and lets the visitor delete back to empty", async () => {
  const { proxy, input, part, edit, answers } = await visit();
  for (const text of ["12,345", "12 345"]) {
    edit(text, text.length, "insertFromPaste");
    expect(proxy.value).toBe("12,345");
    expect(answers().estimated_cost).toBe("12345");
  }
  for (const digits of ["0012345", "99999999999999999"]) {
    edit(digits);
    expect(proxy.value.replace(/,/g, "")).toBe(digits);
    edit(proxy.value + "6");
    expect(answers().estimated_cost).toBe(digits + "6");
  }
  edit("", 0, "deleteContentBackward");
  expect([input.value, proxy.value, answers().estimated_cost]).toEqual(["", "", ""]);
  expect(validateValue(part, input.value, true).map(issue => issue.code)).toEqual(["required"]);
});

it("keeps a mid-string edit at the same digit and lets Delete move past a separator", async () => {
  const { proxy, edit, answers } = await visit();
  edit("12345");
  edit("12,9345", 4);
  expect([proxy.value, proxy.selectionStart, proxy.selectionEnd]).toEqual(["129,345", 3, 3]);
  expect(answers().estimated_cost).toBe("129345");
  edit("129345", 3, "deleteContentForward");
  expect([proxy.value, proxy.selectionStart]).toEqual(["129,345", 4]);
  edit("129,45", 4, "deleteContentForward");
  expect(proxy.value).toBe("12,945");
  expect(answers().estimated_cost).toBe("12945");
});

it("passes the authored bounds to existing validation and restores the display without recording an edit", async () => {
  const { input, proxy, part, edit, answers, reenter } = await visit();
  expect([input.getAttribute("data-min"), input.getAttribute("data-max")]).toEqual(["1", "10000000"]);
  for (const [digits, display, issues] of [
    ["0", "0", ["min"]], ["10000000", "10,000,000", []], ["10000001", "10,000,001", ["max"]],
  ] as const) {
    edit(digits);
    expect([answers().estimated_cost, proxy.value]).toEqual([digits, display]);
    expect(validateValue(part, input.value, true).map(issue => issue.code)).toEqual(issues);
  }
  input.value = "";
  const record = vi.fn();
  input.addEventListener("input", record);
  reenter();
  expect([input.value, proxy.value]).toEqual(["10000001", "10,000,001"]);
  expect(record).not.toHaveBeenCalled();
  input.value = "42";
  input.fire("input");
  expect(proxy.value).toBe("42");
});

it.each(["fr-FR", "ar-EG"])("uses the Funnel Values locale %s on consecutive edits", async locale => {
  const { proxy, edit, answers } = await visit(locale);
  edit("12345");
  expect(proxy.value).toBe(formatValue(12345, "thousands", { locale }));
  edit(proxy.value + "6");
  expect(proxy.value).toBe(formatValue(123456, "thousands", { locale }));
  expect(answers().estimated_cost).toBe("123456");
});
