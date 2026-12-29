import { webcrypto } from "node:crypto";
import { setImmediate as settle } from "node:timers/promises";
import { runInNewContext } from "node:vm";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { buildDynamicRuntime } from "../scripts/build-leadgen-runtime";
import { validateSectionContent, type LeadgenComponentNode } from "../src/public/leadgen/components/content-schema";
import { buildPublicConfig, projectSectionComponents } from "../src/public/leadgen/config-dto";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { __resetDynamicRegistryForTests, dynOptionGroups } from "../src/public/leadgen/dynamic/registry";
import { validateValue } from "../src/public/leadgen/runtime/validation";
import { renderVariantSectionsHtml } from "../src/public/leadgen/serve";
import { makeResolved } from "./helpers/leadgen-analytics-harness";
import { MiniNode, miniDocument } from "./helpers/mini-dom";

const email: LeadgenComponentNode = {
  type: "EmailInputQuestion", question_id: "q_email", question_key: "email", internal_field: "contact_email",
};
const weight: LeadgenComponentNode = {
  type: "NumberInputQuestion", question_id: "q_weight", internal_field: "weight", props: { min: 10, max: 200 },
};
const yesNo: LeadgenComponentNode = { type: "TwoButtonYesNo", question_id: "q_consent", internal_field: "agreed" };
const tickBox = { ...yesNo, props: { dyn: { tick_box: { must_tick: false } } } };
const choice: LeadgenComponentNode = {
  type: "ButtonAnswerGroup", question_id: "q_choice", internal_field: "choice",
  choices: [{ value: "walk", label: "Walk", analytics_id: "walk" }, { value: "run", label: "Run", analytics_id: "run" }],
};
const message = { text: "Email: {{v:contact}}", spans: { contact: { var: "answer:email" } } };
const goTo = { then: "go_to", go_to: { "*": "destination" } };

function withAction(node: LeadgenComponentNode, action: unknown): LeadgenComponentNode {
  return { ...node, props: { ...node.props, dyn: { ...(node.props?.dyn as object), after_answer: action } } };
}

let assets: Awaited<ReturnType<typeof buildDynamicRuntime>>;
beforeAll(async () => {
  vi.stubGlobal("__LG_DYN_LANES_OFF__", false);
  ensureDynamicRegistered();
  assets = await buildDynamicRuntime();
});
afterAll(() => { __resetDynamicRegistryForTests(); vi.unstubAllGlobals(); });
afterEach(() => vi.useRealTimers());

describe("message_valid in the after_answer store", () => {
  const group = () => dynOptionGroups().find(def => def.key === "after_answer")!;

  it.each([email, weight, tickBox])("saves and projects the picked spans on $type with either action", part => {
    for (const action of [{ message_valid: message }, { ...goTo, message_valid: message }]) {
      const node = withAction(part, action);
      expect(validateSectionContent({ components: [node] }).errors).toEqual([]);
      expect(group().validate(action, node)).toEqual([]);
      expect(group().project(action, node)).toEqual(action);
      expect(projectSectionComponents([node])[0]!.dyn?.after_answer).toEqual(action);
    }
  });

  it.each([choice, yesNo])("directs $type to its per-answer messages", part => {
    for (const action of [{ message_valid: message }, { ...goTo, message_valid: message }]) {
      const node = withAction(part, action);
      const issues = group().validate(action, node);
      expect(issues).toMatchObject([{ path: "message_valid", message: expect.stringMatching(/per answer|each answer/i) }]);
      expect(validateSectionContent({ components: [node] }).errors).toContainEqual({
        ...issues[0], path: "components[0].props.dyn.after_answer.message_valid",
      });
      expect(group().project(action, node)).toBeUndefined();
    }
  });

  it.each([
    [{ text: " " }, "message_valid.text"],
    [{ text: "{{v:contact}}" }, "message_valid.spans.contact"],
    [{ text: "{{v:contact}}", spans: { contact: { var: "first name" } } }, "message_valid.spans.contact.var"],
  ] as const)("uses the existing message checks for %j", (raw, path) => {
    const action = { message_valid: raw };
    expect(group().validate(action, email)).toMatchObject([{ path }]);
    expect(group().project(action, email)).toBeUndefined();
  });

  it("keeps the existing tick-box actions when the valid message is absent", () => {
    const legacy = { then: "message_stay", messages: { true: { text: "Agreed." } } };
    expect(group().project(legacy, tickBox)).toEqual(legacy);
    expect(group().validate({}, tickBox)).toMatchObject([{ path: "then" }]);
    expect(group().validate({ ...legacy, message_valid: message }, tickBox)).toMatchObject([{ path: "then" }]);
    expect(projectSectionComponents([withAction(email, {})])).toEqual(projectSectionComponents([email]));
  });
});

// The same mini DOM as dyn-l2-after-answer, with the insertion methods used by the toast and tick box.
class VisitorNode extends MiniNode {
  override get id() { return super.id; }
  override set id(value: string) { this.setAttribute("id", value); }
  get dataset() { return { lgDyn: this.getAttribute("data-lg-dyn") }; }
  get parentElement() { return this.parentNode; }
  get type() { return this.getAttribute("type"); }
  override contains(child: MiniNode): boolean { return this === child || this.all().includes(child); }
  append(...children: MiniNode[]) { children.forEach(child => this.appendChild(child)); }
  before(node: MiniNode) { this.insertSibling(node, 0); }
  after(node: MiniNode) { this.insertSibling(node, 1); }
  private insertSibling(node: MiniNode, offset: number) {
    node.parentNode?.removeChild(node);
    const parent = this.parentNode!;
    parent.childNodes.splice(parent.childNodes.indexOf(this) + offset, 0, node);
    node.parentNode = parent;
  }
}

async function visit(...parts: LeadgenComponentNode[]) {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  const resolved = makeResolved(["question", "ordinary", "destination"].map(public_id => ({ public_id, content_version: 1 })));
  resolved.quote.public_id = "lgq_01JF100000000000000000000Q";
  resolved.funnel.public_id = "lgf_01JF100000000000000000000F";
  resolved.variant.public_id = "lgn_01JF100000000000000000000V";
  const next: LeadgenComponentNode = { type: "ContinueButton", question_id: "proceed" };
  resolved.sections.forEach(({ section }, i) => Object.assign(section, {
    content_json: JSON.stringify({ components: i ? [next] : [...parts, next] }), continue_mode: "button",
  }));
  const design = getFunnelDesign();
  const config = buildPublicConfig(resolved, design);
  const html = renderVariantSectionsHtml(resolved.sections, design, null);
  const document = miniDocument(`<html><head></head><body><main id="lg-funnel-root" data-lg-preview="1">${html}</main>
    <script type="application/json" id="lg-config">${JSON.stringify(config)}</script></body></html>`);
  for (const el of document.root.all()) Object.setPrototypeOf(el, VisitorNode.prototype);
  document.createElement = tag => new VisitorNode(tag);
  document.readyState = "loading";
  const location = new URL("https://example.test/lg/questions");
  const window = Object.assign(new EventTarget(), { crypto: webcrypto, location, history: { replaceState() {}, pushState() {} } });
  const warn = vi.fn();
  runInNewContext([assets.engine.js, assets.packs.l1!.js, assets.packs.l2!.js].join("\n"), {
    window, document, location, crypto: webcrypto, history: window.history, navigator: { language: "en", userAgent: "test" },
    URL, URLSearchParams, TextEncoder, Event, CustomEvent, CSS: { escape: String }, console: { ...console, warn },
    Element: MiniNode, HTMLElement: MiniNode, HTMLInputElement: MiniNode, Node: { TEXT_NODE: 3 },
    addEventListener: window.addEventListener.bind(window), dispatchEvent: window.dispatchEvent.bind(window),
    performance: { now: () => 0 }, requestAnimationFrame: () => 0, queueMicrotask, setTimeout, clearTimeout,
    getComputedStyle: () => ({ direction: "ltr", getPropertyValue: (key: string) => key === "--lg-dyn-toast-place" ? "inline" : "" }),
  });
  document.root.fire("DOMContentLoaded");
  await settle();
  expect(warn.mock.calls).toEqual([]);
  expect(document.getElementById("lg-funnel-root")!.getAttribute("data-lg-ready")).toBe("1");
  const screen = (index: number) => document.querySelector(`[data-lg-index="${index}"]`)!;
  const host = (id: string) => screen(0).querySelector(`[data-question-id="${id}"]`)!;
  async function edit(id: string, value: string, selector = "[data-lg-input]") {
    const part = host(id);
    const target = part.closest(selector) ?? part.querySelector(selector)!;
    const input = target.hasAttribute("data-lg-input") ? target : target.querySelector("[data-lg-input]")!;
    input.value = value;
    input.fire("input");
    await settle();
    expect(warn.mock.calls).toEqual([]);
  }
  const visitor = window as typeof window & { __LG_ENGINE__: { getAnswers(): Record<string, unknown> } };
  return { edit, host, screen, answers: () => visitor.__LG_ENGINE__.getAnswers(), toast: () => document.querySelector("[data-l2-toast]") };
}

describe("valid messages in the built visitor pack", () => {
  it("fills a picked email once per valid interval and keeps the original toast deadline", async () => {
    const page = await visit(withAction(email, { message_valid: message }));
    const comp = projectSectionComponents([email])[0]!;
    const bad = "me@home";
    const good = "me@home.net";
    expect(validateValue(comp, bad, true)).toMatchObject([{ code: "email_format" }]);
    expect(validateValue(comp, good, true)).toEqual([]);
    await page.edit(email.question_id, bad);
    expect(page.toast()).toBeNull();
    await page.edit(email.question_id, good);
    const toast = page.toast();
    expect(toast?.textContent).toBe("Email: me@home.net");
    expect(toast?.getAttribute("role")).toBe("status");
    expect(toast?.getAttribute("data-l2-toast")).toBe("inline");
    vi.advanceTimersByTime(1500);
    await page.edit(email.question_id, good + "s");
    expect(page.toast()).toBe(toast);
    expect(toast!.textContent).toBe("Email: me@home.net");
    vi.advanceTimersByTime(1499);
    expect(page.toast()).toBe(toast);
    vi.advanceTimersByTime(1);
    expect(page.toast()).toBeNull();
    await page.edit(email.question_id, good);
    expect(page.toast()).toBeNull();
    await page.edit(email.question_id, bad);
    await page.edit(email.question_id, good);
    expect(page.toast()?.textContent).toBe("Email: me@home.net");
    await page.edit(email.question_id, "");
    expect(page.toast()).toBeNull();
    expect(page.screen(0).hidden).toBe(false);
  });

  it("shows a valid number without delaying or triggering its saved Continue destination", async () => {
    const page = await visit(withAction(weight, { ...goTo, message_valid: { text: "Weight recorded." } }));
    await page.edit(weight.question_id, "9");
    expect(page.toast()).toBeNull();
    await page.edit(weight.question_id, "10");
    expect(page.toast()?.textContent).toBe("Weight recorded.");
    expect(page.screen(0).hidden).toBe(false);
    page.screen(0).querySelector("[data-lg-continue]")!.click();
    expect(page.screen(2).hidden).toBe(false);
    expect(page.toast()).toBeNull();
  });

  it.each([
    { type: "NumberRangeQuestion", props: { min: 1, max: 10 }, invalid: "0", valid: "4" },
    { type: "DateQuestion", props: { min: "2025-01-01" }, invalid: "2024-12-31", valid: "2025-01-01" },
    { type: "PhoneInputQuestion", props: {}, invalid: "41555", valid: "4155551234" },
    { type: "ZIPInputQuestion", props: {}, invalid: "1234", valid: "12345" },
    { type: "FreeTextQuestion", props: { minLength: 3 }, invalid: "ab", valid: "abc" },
    { type: "CurrencyInputQuestion", props: { min: 20 }, invalid: "19", valid: "20" },
  ] as const)("uses the compiled $type rules for the message", async ({ type, props, invalid, valid }) => {
    const part = withAction({ type, props, question_id: "q_input", internal_field: "response" }, { message_valid: { text: "Recorded." } });
    const page = await visit(part);
    await page.edit(part.question_id, invalid);
    expect(page.toast()).toBeNull();
    await page.edit(part.question_id, valid);
    expect(page.toast()?.textContent).toBe("Recorded.");
    await page.edit(part.question_id, invalid);
    expect(page.toast()).toBeNull();
  });

  it("uses the recorded name fields and the picked first-name span", async () => {
    const name: LeadgenComponentNode = {
      type: "NameFieldsGroup", question_id: "q_name", required: true, props: { fields: ["first_name", "last_name"] },
    };
    const page = await visit(withAction(name, { message_valid: {
      text: "Nice, {{v:name}}!", spans: { name: { var: "answer:first_name" } },
    } }));
    await page.edit(name.question_id, "Rowan", '[data-name-field="first"]');
    expect(page.toast()).toBeNull();
    await page.edit(name.question_id, "Lee", '[data-name-field="last"]');
    expect(page.toast()?.textContent).toBe("Nice, Rowan!");
    await page.edit(name.question_id, "", '[data-name-field="first"]');
    expect(page.toast()).toBeNull();
  });

  it("shows the tick-box message only for a checked box", async () => {
    const page = await visit(withAction(tickBox, { message_valid: { text: "Agreed." } }));
    const input = page.host(tickBox.question_id).querySelector("[data-l2-tick]")!;
    const toggle = async (on: boolean) => { input.checked = on; input.fire("change"); await settle(); };
    await toggle(false);
    expect(page.toast()).toBeNull();
    await toggle(true);
    expect(page.toast()?.textContent).toBe("Agreed.");
    await toggle(false);
    expect(page.toast()).toBeNull();
    page.screen(0).querySelector("[data-lg-continue]")!.click();
    expect(page.screen(1).hidden).toBe(false);
  });

  it("applies the address's required and ZIP checks to its mapped subfields", async () => {
    const address: LeadgenComponentNode = {
      type: "AddressAutocompleteQuestion", question_id: "q_address", question_key: "home", internal_field: "property",
      props: { fields: [
        { field: "street", mode: "manual", required: true },
        { field: "zip", mode: "manual", required: true, validation: "zip5" },
      ], maps: { fills: { zip: "home_zip" } } },
    };
    const page = await visit(withAction(address, { message_valid: { text: "Address complete." } }));
    await page.edit(address.question_id, "1 Main St", '[data-lg-field="property_street"]');
    expect(page.toast()).toBeNull();
    await page.edit(address.question_id, "1234", '[data-lg-field="home_zip"]');
    expect(page.toast()).toBeNull();
    await page.edit(address.question_id, "12345", '[data-lg-field="home_zip"]');
    expect(page.answers()).toMatchObject({ property_street: "1 Main St", home_zip: "12345" });
    expect(page.toast()?.textContent).toBe("Address complete.");
  });

  it("keeps an unconfigured input silent while another part uses the pack", async () => {
    const page = await visit(email, withAction(weight, goTo));
    await page.edit(email.question_id, "me@home.net");
    expect(page.toast()).toBeNull();
    expect(page.screen(0).hidden).toBe(false);
  });

  it("preserves a tick box's existing per-answer Go to destination", async () => {
    const page = await visit(withAction(tickBox, {
      then: "go_to", go_to: { true: "destination" }, message_valid: { text: "Agreed." },
    }));
    const input = page.host(tickBox.question_id).querySelector("[data-l2-tick]")!;
    input.checked = true;
    input.fire("change");
    expect(page.toast()?.textContent).toBe("Agreed.");
    vi.advanceTimersByTime(0);
    expect(page.screen(2).hidden).toBe(false);
    expect(page.toast()).toBeNull();
  });

  it.each([false, true])("keeps the choice delay while the typed answer changes (choice has a message: %s)", async withChoiceMessage => {
    const delayed = withChoiceMessage
      ? { then: "message_move", delay_ms: 700, messages: { walk: { text: "Walking." } } }
      : { then: "move_after", delay_ms: 700 };
    const page = await visit(withAction(email, { message_valid: message }), withAction(choice, delayed));
    await page.edit(email.question_id, "me@home.net");
    page.host(choice.question_id).querySelector('[data-lg-choice="walk"]')!.click();
    await page.edit(email.question_id, "me@");
    expect(page.toast()?.textContent).toBe(withChoiceMessage ? "Walking." : undefined);
    await page.edit(email.question_id, "me@work.net");
    expect(page.toast()?.textContent).toBe(withChoiceMessage ? "Walking." : "Email: me@work.net");
    vi.advanceTimersByTime(699);
    expect(page.screen(0).hidden).toBe(false);
    vi.advanceTimersByTime(1);
    expect(page.screen(1).hidden).toBe(false);
    expect(page.toast()).toBeNull();
  });

  it("tracks the grid's visible child questions when an answer reveals or hides a sibling", async () => {
    const grid: LeadgenComponentNode = {
      type: "QuestionGrid", question_id: "q_grid", children: [
        { ...weight, required: true },
        { ...email, required: true, conditional: { when: "weight", op: "gte", value: 50 } },
      ],
    };
    const page = await visit(withAction(grid, { message_valid: { text: "Group complete." } }));
    await page.edit(weight.question_id, "9");
    expect(page.toast()).toBeNull();
    await page.edit(weight.question_id, "20");
    expect(page.toast()?.textContent).toBe("Group complete.");
    await page.edit(weight.question_id, "50");
    expect(page.toast()).toBeNull();
    await page.edit(email.question_id, "me@home");
    expect(page.toast()).toBeNull();
    await page.edit(email.question_id, "me@home.net");
    expect(page.toast()?.textContent).toBe("Group complete.");
    await page.edit(email.question_id, "");
    expect(page.toast()).toBeNull();
    await page.edit(weight.question_id, "20");
    expect(page.toast()?.textContent).toBe("Group complete.");
  });
});
