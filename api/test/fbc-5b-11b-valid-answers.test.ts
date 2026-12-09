import { setImmediate as settle } from "node:timers/promises";
import { createContext, runInContext } from "node:vm";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { buildDynamicRuntime } from "../scripts/build-leadgen-runtime";
import type { LeadgenComponentNode } from "../src/public/leadgen/components/content-schema";
import { buildPublicConfig } from "../src/public/leadgen/config-dto";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import * as l1 from "../src/public/leadgen/dynamic/l1";
import * as l4 from "../src/public/leadgen/dynamic/l4";
import { __resetDynamicRegistryForTests, dynSectionFields, packsFor, registerDynamicLanes, usesDynamic } from "../src/public/leadgen/dynamic/registry";
import { LEADGEN_RUNTIME_JS } from "../src/public/leadgen/runtime/engine-bundle.generated";
import { renderVariantSectionsHtml } from "../src/public/leadgen/serve";
import { makeResolved } from "./helpers/leadgen-analytics-harness";
import { miniDocument, MiniNode, type MiniDocument } from "./helpers/mini-dom";

const validAnswers = { mode: "valid_answers" };
const next: LeadgenComponentNode = { type: "ContinueButton", question_id: "next", props: { label: "Continue" } };
const email: LeadgenComponentNode = { type: "EmailInputQuestion", question_id: "email", internal_field: "email", required: true };
const zip: LeadgenComponentNode = { type: "ZIPInputQuestion", question_id: "zip", internal_field: "zip", required: true };
const california = { when: "__state", op: "eq", value: "CA" } as const;
type Section = { parts: LeadgenComponentNode[]; timing?: object; directTiming?: object; page?: string; winner?: boolean };

let assets: Awaited<ReturnType<typeof buildDynamicRuntime>>;
beforeAll(async () => {
  __resetDynamicRegistryForTests();
  registerDynamicLanes([l1, l4]);
  assets = await buildDynamicRuntime();
});
afterAll(__resetDynamicRegistryForTests);

function render(sections: Section[]) {
  const resolved = makeResolved(sections.map((_, i) => ({ public_id: "section" + i, content_version: 1 })));
  resolved.quote.public_id = "lgq_01JF100000000000000000000Q";
  resolved.funnel.public_id = "lgf_01JF100000000000000000000F";
  resolved.variant.public_id = "lgn_01JF100000000000000000000V";
  sections.forEach(({ parts, timing, directTiming }, i) => Object.assign(resolved.sections[i]!.section, {
    content_json: JSON.stringify({ components: parts }), continue_mode: "button",
    dyn_json: timing && JSON.stringify({ continue_timing: timing }),
    continue_timing_json: directTiming && JSON.stringify(directTiming),
  }));
  const design = getFunnelDesign();
  return { config: buildPublicConfig(resolved, design), html: renderVariantSectionsHtml(resolved.sections, design, null) };
}

// Deliver the actual attribute writes made by the engine and packs as mini-DOM mutation batches.
function wireDom(document: MiniDocument) {
  type Watch = { root: MiniNode; subtree?: boolean; attributeFilter?: string[]; notify(): void };
  const watches = new Set<Watch>();
  const pending = new Set<Watch>();
  function attribute(target: MiniNode, name: string) {
    for (const watch of watches) {
      if (watch.attributeFilter && !watch.attributeFilter.includes(name)) continue;
      if (watch.root !== target && !(watch.subtree && watch.root.all().includes(target))) continue;
      if (pending.has(watch)) continue;
      pending.add(watch);
      queueMicrotask(() => { pending.delete(watch); if (watches.has(watch)) watch.notify(); });
    }
  }
  function wire(el: MiniNode) {
    return Object.assign(el, {
      ownerDocument: document, dataset: {}, type: el.getAttribute("type"),
      setAttribute(name: string, value: string) { MiniNode.prototype.setAttribute.call(el, name, value); attribute(el, name); },
      removeAttribute(name: string) {
        if (el.hasAttribute(name)) { MiniNode.prototype.removeAttribute.call(el, name); attribute(el, name); }
      },
      dispatchEvent(event: Event) { el.fire(event.type); return true; },
      replaceChild(child: MiniNode, prior: MiniNode) {
        el.childNodes.splice(el.childNodes.indexOf(prior), 1, child);
        prior.parentNode = null;
        child.parentNode = el;
        return prior;
      },
    });
  }
  document.root.all().forEach(wire);
  document.createElement = tag => wire(new MiniNode(tag));
  return class {
    constructor(private readonly notify: () => void) {}
    observe(root: MiniNode | MiniDocument, options: { attributes?: boolean; attributeFilter?: string[]; subtree?: boolean }) {
      if (options.attributes) watches.add({ ...options, root: "root" in root ? root.root : root, notify: this.notify });
    }
    disconnect() { for (const watch of watches) if (watch.notify === this.notify) watches.delete(watch); }
  };
}

type BootApi = {
  sectionValid?(index: number): boolean;
  pageValid?(): boolean;
  onRecheck?(cb: () => void): void;
};
async function visit(sections: Section[], options: { state?: string; oldApi?: boolean } = {}) {
  const { config, html } = render(sections);
  const document = miniDocument('<html><head></head><body><main id="lg-funnel-root">' + html +
    '</main><script id="lg-config" type="application/json">' + JSON.stringify(config) + '</script></body></html>');
  document.readyState = "loading";
  const MutationObserver = wireDom(document);
  const window = Object.assign(new EventTarget(), {
    __LG_ATTEMPT_P__: { vid: config.funnel_variant_id, p: settle().then(() => ({
      funnel_attempt_id: "visit", ctx: { state: options.state },
      page_plan: sections.flatMap((s, i) => s.winner === false ? [] : [{
        page_id: s.page ?? "page" + i, slot_id: i, section_public_id: "section" + i, assignment_reason: "fixed",
      }]),
    })) },
    __LG_ENGINE__: undefined as { getAnswers(): Record<string, unknown>; getState(): { section_index: number; funnel_attempt_id: string }; getBeaconStats(): unknown } | undefined,
    __LG_DYN__: undefined as { register(name: string, hooks: { boot(api: BootApi): void }): void; c(name: "beforeNext", index: number): boolean | undefined } | undefined,
  });
  const schedule = vi.fn<(...args: [() => void, number]) => void>();
  const warn = vi.fn();
  const sandbox = createContext({
    document, window, MutationObserver, Element: MiniNode, HTMLElement: MiniNode, HTMLInputElement: MiniNode,
    location: new URL("https://funnel.example/"), Event, CustomEvent, CSS: { escape: String }, crypto, URLSearchParams,
    addEventListener: vi.fn(), dispatchEvent: vi.fn(), setTimeout: schedule, clearTimeout: vi.fn(), console: { ...console, warn },
  });
  let api: BootApi = {};
  runInContext(usesDynamic(config) ? assets.engine.js : LEADGEN_RUNTIME_JS, sandbox);
  window.__LG_DYN__?.register("capture", { boot(value) {
    api = value;
    if (options.oldApi) {
      delete api.sectionValid;
      delete api.pageValid;
      delete api.onRecheck;
    }
  } });
  const packs = packsFor(config);
  for (const name of [...packs.first, ...packs.later]) runInContext(assets.packs[name]!.js, sandbox);
  document.root.fire("DOMContentLoaded");
  const heldBeforeAttempt = document.querySelector("[data-lg-continue]")?.hasAttribute("aria-disabled");
  await settle();
  expect(warn.mock.calls).toEqual([]);
  const engine = window.__LG_ENGINE__!;
  expect(engine.getState().funnel_attempt_id).toBe("visit");
  const find = (selector: string) => document.querySelector(selector)!;
  return {
    api, engine, find, schedule, document, heldBeforeAttempt,
    button: (i = 0) => find(`[data-lg-index="${i}"]`).querySelector("[data-lg-continue]")!,
    beforeNext: () => window.__LG_DYN__?.c("beforeNext", engine.getState().section_index),
    answer(field: string, value: string) {
      const input = find(`[data-lg-input][data-lg-field="${field}"]`);
      input.value = value;
      input.fire("input");
    },
  };
}

it("registers and projects only the bare valid_answers mode at the stored section field", () => {
  const field = dynSectionFields().find(def => def.key === "continue_timing")!;
  expect(field.validate(validAnswers)).toEqual([]);
  expect(field.project(validAnswers)).toEqual(validAnswers);
  for (const extra of [{ fill: false }, { after: "unlock" }, { seconds: 1 }, { [Symbol("extra")]: true }]) {
    const value = { ...validAnswers, ...extra };
    expect(field.validate(value)).toEqual([{ path: "mode", code: "invalid_continue_timing", message: "Use only the settings for the selected timing mode." }]);
    expect(field.project(value)).toBeUndefined();
  }
  expect(field.validate({ mode: "unknown" })[0]?.message).toBe("Choose when this screen moves on.");
  const { config, html } = render([{ parts: [email, next], timing: validAnswers }]);
  const classic = render([{ parts: [email, next] }]);
  expect(config.sections[0]?.dyn?.continue_timing).toEqual(validAnswers);
  expect(packsFor(config)).toEqual({ first: ["l4-timing"], later: [] });
  expect(html).toBe(classic.html);
  expect(usesDynamic(classic.config)).toBe(false);
});

it("rechecks email, ZIP and the shown question's bounds with each recorded edit and keeps errors quiet", async () => {
  const amount: LeadgenComponentNode = { type: "NumberInputQuestion", question_id: "amount", internal_field: "amount", required: true,
    conditional: { when: "zip", op: "eq", value: "02110" }, props: { min: 2, max: 5 } };
  const page = await visit([{ parts: [email, zip, amount, next], timing: validAnswers }, { parts: [next] }]);
  const button = page.button();
  const held = () => button.getAttribute("aria-disabled") === "true";
  expect(held()).toBe(true);
  expect(page.beforeNext()).toBe(false);
  page.answer("zip", "10001");
  page.answer("email", "invalid");
  expect(held()).toBe(true);
  page.answer("email", "reader@example.test");
  expect(held()).toBe(false);
  page.answer("zip", "1234");
  expect(held()).toBe(true);
  page.answer("zip", "02110");
  expect(page.find('[data-lg-question="amount"]').hidden).toBe(false);
  expect(held()).toBe(true);
  for (const [value, blocked] of [["1", true], ["2", false], ["6", true], ["5", false], ["", true]] as const) {
    page.answer("amount", value);
    expect(held(), "amount " + value).toBe(blocked);
  }
  page.answer("zip", "10001");
  expect(page.find('[data-lg-question="amount"]').hidden).toBe(true);
  expect(held()).toBe(false);
  page.answer("email", "");
  expect(held()).toBe(true);
  expect(page.document.querySelectorAll("[data-lg-error-for]").every(slot => slot.hidden)).toBe(true);
  expect(button.disabled).toBe(true);
  const beacons = page.engine.getBeaconStats();
  button.click();
  expect(page.engine.getBeaconStats()).toEqual(beacons);
  expect(page.engine.getState().section_index).toBe(0);
  page.answer("email", "reader@example.test");
  expect(button.disabled).toBe(false);
  button.click();
  expect(page.engine.getState().section_index).toBe(1);
});

it.each(["CA", "NY"])("uses the real attempt's %s context for a shown, conditionally required field", async state => {
  const name: LeadgenComponentNode = { type: "FreeTextQuestion", question_id: "name", internal_field: "name", props: { requiredWhen: california } };
  const page = await visit([{ parts: [name, next], directTiming: validAnswers }, { parts: [next] }], { state });
  expect(page.engine.getAnswers()).toEqual({});
  expect(page.find('[data-lg-question="name"]').hidden).toBe(false);
  expect(page.button().hasAttribute("aria-disabled")).toBe(state === "CA");
  const beacons = page.engine.getBeaconStats();
  expect(page.api.sectionValid?.(0)).toBe(state === "NY");
  expect(page.api.sectionValid?.(99)).toBe(false);
  expect(page.engine.getBeaconStats()).toEqual(beacons);
  expect(page.find('[data-lg-error-for="name"]').hidden).toBe(true);
});

it.each(["CA", "NY"])("rechecks an already visible single-section page when the %s attempt arrives", async state => {
  const name: LeadgenComponentNode = { type: "FreeTextQuestion", question_id: "name", internal_field: "name", props: { requiredWhen: california } };
  const page = await visit([{ parts: [name, next], timing: validAnswers }], { state });
  expect(page.heldBeforeAttempt).toBe(false);
  expect(page.api.sectionValid?.(0)).toBe(state === "NY");
  expect(page.button().hasAttribute("aria-disabled")).toBe(state === "CA");
});

it("shares the real Date waiver with Continue and holds again when No specific date is unchecked", async () => {
  const date: LeadgenComponentNode = { type: "DateQuestion", question_id: "day", internal_field: "day", required: true,
    props: { dyn: { date_look: { add_no_specific: true } } } };
  const page = await visit([{ parts: [date, next], directTiming: validAnswers }, { parts: [next] }]);
  const box = page.find('input[type="checkbox"]');
  expect(box).toBeTruthy();
  expect(page.button().hasAttribute("aria-disabled")).toBe(true);
  for (const checked of [true, false, true]) {
    box.checked = checked;
    box.fire("change");
    await settle();
    expect(page.button().hasAttribute("aria-disabled")).toBe(!checked);
    expect(page.find('[data-lg-error-for="day"]').hidden).toBe(true);
  }
  expect(page.engine.getAnswers()).toEqual({ day: "" });
  page.button().click();
  expect(page.engine.getState().section_index).toBe(1);
});

it.each([0, 1])("guards the shared page with timing on section %i, preserving a tick-box hold", async owner => {
  const page = await visit([
    { page: "contact", parts: [email, next], timing: owner === 0 ? validAnswers : undefined },
    { page: "contact", parts: [next], timing: owner === 1 ? validAnswers : undefined },
    { parts: [zip, next] },
  ]);
  const button = page.button(1);
  expect(button.hidden).toBe(false);
  expect(page.button(0).hidden).toBe(true);
  expect(button.getAttribute("aria-disabled")).toBe("true");
  expect(page.beforeNext()).toBe(false);
  const token = button.getAttribute("data-l2-wait")!;
  expect(token).toMatch(/^\S+$/);
  expect(["tick", "visual"]).not.toContain(token);
  button.setAttribute("data-l2-wait", "tick " + token);
  page.answer("email", "reader@example.test");
  expect(button.getAttribute("data-l2-wait")).toBe("tick");
  expect(button.getAttribute("aria-disabled")).toBe("true");
  expect(page.beforeNext()).toBeUndefined();
  page.answer("email", "");
  expect(page.beforeNext()).toBe(false);
  expect(button.getAttribute("data-l2-wait")?.split(" ").sort()).toEqual(["tick", token].sort());
});

it.each([true, false])("tracks a newly eligible sibling according to the real page plan (winner=%s)", async winner => {
  const detail: LeadgenComponentNode = { type: "FreeTextQuestion", question_id: "detail", internal_field: "detail", required: true,
    conditional: { when: "email", op: "eq", value: "reader@example.test" } };
  const page = await visit([
    { page: "contact", parts: [email, next], timing: validAnswers },
    { page: "contact", parts: [detail], winner },
    { page: "contact", parts: [next] },
    { parts: [next] },
  ]);
  expect(page.find('[data-lg-index="1"]').hidden).toBe(true);
  page.answer("email", "reader@example.test");
  await settle();
  expect(page.api.sectionValid?.(1)).toBe(false);
  const button = page.button(2);
  expect(button.closest("[hidden]")).toBeNull();
  const held = button.hasAttribute("aria-disabled");
  button.click();
  expect(page.engine.getState().section_index).toBe(winner ? 0 : 3);
  expect(held).toBe(winner);
});

it("leaves a question-free page open and does not carry its gate to the next page", async () => {
  const page = await visit([{ parts: [next], timing: validAnswers }, { parts: [email, next] }]);
  expect(page.button().hasAttribute("aria-disabled")).toBe(false);
  page.button().click();
  expect(page.engine.getState().section_index).toBe(1);
  expect(page.button(1).hasAttribute("data-l2-wait")).toBe(false);
  page.button(1).click();
  expect(page.find('[data-lg-error-for="email"]').hidden).toBe(false);
});

it("leaves Continue available with an older boot API and keeps the timer's original deadline", async () => {
  const legacy = await visit([{ parts: [email, next], directTiming: validAnswers }], { oldApi: true });
  expect(legacy.button().hasAttribute("aria-disabled")).toBe(false);
  expect(legacy.beforeNext()).toBeUndefined();
  const page = await visit([{ parts: [next], directTiming: { mode: "timer", seconds: 1.7, fill: false } }, { parts: [next] }]);
  expect(page.button().hasAttribute("data-l2-wait")).toBe(false);
  const timers = page.schedule.mock.calls.filter(([, ms]) => ms === 1700);
  expect(timers).toHaveLength(1);
  timers[0]![0]();
  expect(page.engine.getState().section_index).toBe(1);
});
