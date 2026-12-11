import { afterAll, afterEach, beforeAll, expect, it, vi } from "vitest";
import type { LeadgenComponentNode } from "../src/public/leadgen/components/content-schema";
import { renderSectionComponents } from "../src/public/leadgen/components/presets";
import { projectSectionComponents, type LeadgenPublicConfig, type PublicSectionComponent } from "../src/public/leadgen/config-dto";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import * as l2 from "../src/public/leadgen/dynamic/l2";
import { __resetDynamicRegistryForTests, dynOptionGroups, packsFor, registerDynamicLanes, usesDynamic } from "../src/public/leadgen/dynamic/registry";
import { MiniNode, miniDocument } from "./helpers/mini-dom";

const wrongTypes = [
  "ButtonAnswerGroup", "IconCardAnswerGrid", "ImageCardAnswerGrid", "MultiChoiceCardGroup",
  "DropdownQuestion", "SearchableDropdownQuestion", "NumberInputQuestion", "DateQuestion",
  "EmailInputQuestion", "PhoneInputQuestion", "NameFieldsGroup", "AddressAutocompleteQuestion",
  "ZIPInputQuestion", "FreeTextQuestion", "CurrencyInputQuestion", "QuestionGrid", "TwoButtonYesNo",
] as const;
const dropdowns = ["DropdownQuestion", "SearchableDropdownQuestion"] as const;
const shake = { wrong: "shake" };
const choices = [{ label: "Garden", value: "garden", analytics_id: "garden_choice" }];
const group = () => dynOptionGroups().find(g => g.key === "answer_motion")!;
const render = (nodes: LeadgenComponentNode[]) => renderSectionComponents(nodes, getFunnelDesign());
type Type = LeadgenComponentNode["type"];

function question(type: Type, motion?: object, field: string = type): LeadgenComponentNode {
  const dyn = {
    ...(type === "TwoButtonYesNo" && { tick_box: { must_tick: true } }),
    ...(motion && { answer_motion: motion }),
  };
  return {
    type, question_id: "q_" + field, question_key: "key_" + field,
    ...(type !== "NameFieldsGroup" && type !== "QuestionGrid" && { internal_field: field }),
    ...(type === "QuestionGrid" && { children: [question("EmailInputQuestion", undefined, "child")] }),
    ...((type === "DropdownQuestion" || type === "SearchableDropdownQuestion") && { choices }),
    props: Object.keys(dyn).length ? { dyn } : {},
  };
}

type Decorate = (part: PublicSectionComponent, host: MiniNode) => void;
const { hooks, css } = await vi.importActual<{ hooks: { decorateComponent: Decorate }; css: string }>(
  "../src/public/leadgen/dynamic/l2/client/choice-look",
);
const { applyComponentVisibility, clearFieldErrors, setFieldError } = await vi.importActual<{
  applyComponentVisibility(section: MiniNode, visibility: { question_id: string; visible: boolean }[]): void;
  clearFieldErrors(section: MiniNode): void;
  setFieldError(section: MiniNode, field: string, message: string | null): void;
}>("../src/public/leadgen/runtime/render");

beforeAll(() => registerDynamicLanes([l2]));
afterEach(() => vi.unstubAllGlobals());
afterAll(__resetDynamicRegistryForTests);

it.each(wrongTypes)("accepts exactly None and Shake for a wrong answer on %s", type => {
  expect(group().forTypes).toContain(type);
  for (const wrong of ["none", "shake"]) {
    const value = { wrong };
    const node = question(type, value);
    expect(group().validate(value, node)).toEqual([]);
    expect(group().project(value, node)).toStrictEqual(value);
    expect(group().serverAttrs!(value, node)).toEqual(wrong === "shake" ? { "data-l2-wrong": wrong } : {});
    expect(projectSectionComponents([node])[0]?.dyn?.answer_motion).toStrictEqual(value);
  }
  refuse(question(type), { wrong: "fade" }, "wrong");
  if (!dropdowns.some(t => t === type)) {
    for (const list_opens of ["none", "slide_down", "fade"]) refuse(question(type), { list_opens }, "list_opens");
  }
});

function refuse(node: LeadgenComponentNode, value: object, path: string) {
  expect(group().validate(value, node)).toEqual([{ path, code: "invalid_answer_motion", message: expect.stringMatching(/\S/) }]);
  expect(group().project(value, node)).toBeUndefined();
  expect(group().serverAttrs!(value, node)).toEqual({});
}

it("refuses both new settings on the slider, plain Yes/No and unrelated parts", () => {
  for (const type of ["NumberRangeQuestion", "TwoButtonYesNo", "TextBlock", "Stack"] as const) {
    const node = { ...question(type), props: {} };
    // M07 H1 (integration brief step 10): a Stack is Contact's stored form, so it takes the wrong-answer shake.
    if (type === "Stack") for (const wrong of ["none", "shake"] as const) expect(group().validate({ wrong }, node)).toEqual([]);
    else for (const wrong of ["none", "shake"]) refuse(node, { wrong }, "wrong");
    for (const list_opens of ["none", "slide_down", "fade"]) refuse(node, { list_opens }, "list_opens");
  }
  expect(group().forTypes).not.toContain("NumberRangeQuestion");
});

it("keeps the existing groups and projected bytes when both keys are absent", () => {
  const plain = question("EmailInputQuestion");
  const config = { sections: [{ components: projectSectionComponents([plain]) }] } as LeadgenPublicConfig;
  expect(usesDynamic(config)).toBe(false);
  expect(packsFor(config)).toEqual({ first: [], later: [] });
  const view = visit([plain]);
  expect(view.doc.body!.innerHTML).toBe(view.beforeDecoration);
  expect(view.doc.head!.textContent).toBe("");
  expect(view.doc.querySelector("[data-l2-wrong],[data-l2-list-opens]")).toBeNull();
  expect(css).not.toMatch(/data-l2-wrong|data-l2-list-opens/);
  expect(group().packs).toEqual(["l2-choice"]);
  const car = question("ImageCardAnswerGrid");
  car.props = { choice_source: "vehicle", vehicle_asks: "make" };
  const existing = { picked: "glow" };
  expect(group().validate(existing, car)).toEqual([]);
  expect(JSON.stringify(group().project(existing, car))).toBe('{"picked":"glow"}');
  expect(JSON.stringify(group().serverAttrs!(existing, car))).toBe('{"data-l2-picked":"glow"}');
  expect(group().project({ ...existing, ...shake }, car)).toStrictEqual({ ...existing, ...shake });
});

// mini-dom supplies the renderer's elements and events. Deliver its mutations in
// batches and record Web Animations calls at the painted element.
function visit(nodes: LeadgenComponentNode[], reduced = false) {
  const doc = miniDocument(`<head></head><body><section data-lg-section>${render(nodes)}</section></body>`);
  const section = doc.querySelector("[data-lg-section]")!;
  type Change = { target: MiniNode; attributeName: string | null; oldValue: string | null; addedNodes: MiniNode[] };
  type Options = { subtree?: boolean; attributes?: boolean; attributeOldValue?: boolean; attributeFilter?: string[]; childList?: boolean };
  const subscriptions: { root: MiniNode; options: Options; changed: (change: Change) => void }[] = [];
  class Observer {
    private pending: Change[] = [];
    constructor(private deliver: (changes: Change[]) => void) {}
    observe(root: MiniNode, options: Options) {
      subscriptions.push({ root, options, changed: change => {
        if (!this.pending.length) queueMicrotask(() => this.deliver(this.pending.splice(0)));
        this.pending.push(change);
      } });
    }
  }
  function notify(target: MiniNode, attr: string | null, old: string | null, addedNodes: MiniNode[] = []) {
    for (const { root, options, changed } of subscriptions) {
      if (root !== target && !(options.subtree && root.all().includes(target))) continue;
      if (attr === null ? !options.childList : !options.attributes || (options.attributeFilter && !options.attributeFilter.includes(attr))) continue;
      changed({ target, attributeName: attr, oldValue: options.attributeOldValue ? old : null, addedNodes });
    }
  }
  const play = vi.fn((_target: MiniNode, _frames: unknown, _timing: { duration: number }) => ({ cancel: vi.fn() }));
  class VisitorNode extends MiniNode {
    override get textContent(): string { return super.textContent; }
    override set textContent(value: string) {
      const hadChildren = this.childNodes.length > 0;
      super.textContent = value;
      if (hadChildren || this.childNodes.length) notify(this, null, null, [...this.childNodes]);
    }
    override setAttribute(attr: string, value: string) {
      const old = this.getAttribute(attr);
      super.setAttribute(attr, value);
      notify(this, attr, old);
    }
    override removeAttribute(attr: string) {
      const old = this.getAttribute(attr);
      super.removeAttribute(attr);
      if (old !== null) notify(this, attr, old);
    }
    animate(frames: unknown, timing: { duration: number }) { return play(this, frames, timing); }
    append(...children: MiniNode[]) { children.forEach(child => this.appendChild(child)); }
    before(node: MiniNode) {
      const parent = this.parentNode!;
      parent.childNodes.splice(parent.childNodes.indexOf(this), 0, node);
      node.parentNode = parent;
    }
  }
  for (const el of [doc.root, ...doc.root.all()]) Object.setPrototypeOf(el, VisitorNode.prototype);
  doc.createElement = tag => new VisitorNode(tag);
  // mini-dom supports simple selectors. clearFieldErrors also uses this exclusion.
  const selectAll = section.querySelectorAll.bind(section);
  section.querySelectorAll = selector => selector === ".lg-error:not([data-lg-error-for])"
    ? selectAll(".lg-error").filter(el => !el.hasAttribute("data-lg-error-for")) : selectAll(selector);
  const media = Object.assign(new EventTarget(), { matches: !reduced });
  const matchMedia = (query: string) => query.includes("no-preference") ? media : { matches: reduced };
  const tokens: Record<string, string> = { "--lg-transition-step": "300ms" };
  vi.stubGlobal("document", doc);
  vi.stubGlobal("window", Object.assign(new EventTarget(), { matchMedia }));
  vi.stubGlobal("matchMedia", matchMedia);
  vi.stubGlobal("getComputedStyle", () => ({ getPropertyValue: (key: string) => tokens[key] ?? "" }));
  vi.stubGlobal("Element", MiniNode);
  vi.stubGlobal("HTMLElement", MiniNode);
  vi.stubGlobal("MutationObserver", Observer);
  vi.stubGlobal("CSS", { escape: String });
  vi.stubGlobal("__LG_DYN__", true);
  const host = (id: string) => section.querySelector(`[data-question-id="${id}"]`)!;
  const beforeDecoration = doc.body!.innerHTML;
  const parts = projectSectionComponents(nodes);
  for (const part of [...parts, ...parts.flatMap(p => p.children ?? [])]) hooks.decorateComponent(part, host(part.question_id));
  return { doc, section, host, parts, beforeDecoration, play, tokens, media };
}

it.each(dropdowns)("preserves the native %s and animates only its open picker", type => {
  for (const list_opens of ["none", "slide_down", "fade"]) {
    const value = { wrong: "shake", list_opens };
    const node = question(type, value);
    expect(group().validate(value, node)).toEqual([]);
    expect(group().project(value, node)).toStrictEqual(value);
    expect(group().serverAttrs!(value, node)).toEqual({ "data-l2-wrong": "shake", "data-l2-list-opens": list_opens });
    const view = visit([node]);
    const part = view.parts[0]!;
    expect(part.dyn?.answer_motion).toStrictEqual(value);
    expect(packsFor({ sections: [{ components: [part] }] } as LeadgenPublicConfig).first).toContain("l2-choice");
    // Drive the client on the equivalent unmarked renderer output too.
    const bare = miniDocument(render([question(type)])).querySelector("[data-question-id]")!;
    hooks.decorateComponent(part, bare);
    expect(bare.getAttribute("data-l2-list-opens")).toBe(list_opens);
    expect(bare.getAttribute("data-l2-wrong")).toBe("shake");
    expect(view.doc.body!.innerHTML).toBe(view.beforeDecoration);
    expect(view.host(node.question_id).getAttribute("data-l2-list-opens")).toBe(list_opens);
    const select = view.doc.querySelector("select.lg-dropdown")!;
    expect(select.querySelector("[data-lg-choice]")!.getAttribute("data-analytics-id")).toBe("garden_choice");
    expect(view.doc.querySelectorAll("[data-lg-dropdown-search]")).toHaveLength(type === "SearchableDropdownQuestion" ? 1 : 0);
    const sheet = view.doc.head!.textContent;
    if (list_opens === "none") {
      expect(sheet).not.toContain("::picker(select)");
    } else {
      expect(sheet).toMatch(/@supports[^{}]*selector\([^{}]*::picker\(select\)/);
      expect(sheet).toMatch(/@media\s*\(prefers-reduced-motion:\s*no-preference\)/);
      expect(sheet).toMatch(/appearance:\s*base-select/);
      expect(sheet).toMatch(/::picker\(select\):popover-open\s*\{\s*animation:/);
      expect(sheet).toContain("var(--lg-dyn-motion-ms,var(--lg-transition-step))");
      const motion = list_opens === "fade" ? "fade" : "slide";
      expect(sheet).toMatch(new RegExp(`\\[data-l2-list-opens="${list_opens}"\\][^{}]*::picker\\(select\\):popover-open\\s*\\{[^}]*animation:[^}]*${motion}`));
      expect(sheet).toMatch(motion === "fade" ? /@keyframes [\w-]*fade\s*\{\s*from\s*\{\s*opacity:\s*0/ : /@keyframes [\w-]*slide\s*\{\s*from\s*\{\s*(?:translate:0\s+-|transform:translateY\(-)/);
    }
    refuse(node, { list_opens: "shake" }, "list_opens");
  }
});

it("replays once per failed Continue, including two attempts before the previous shake finishes", async () => {
  const email = question("EmailInputQuestion", shake, "email");
  const plain = question("PhoneInputQuestion", undefined, "phone");
  const view = visit([email, plain, { type: "ContinueButton", question_id: "next" }]);
  const field = view.host(email.question_id);
  const slot = view.section.querySelector('[data-lg-error-for="email"]')!;
  const button = view.section.querySelector("[data-lg-continue]")!;
  button.addEventListener("click", () => {
    clearFieldErrors(view.section);
    setFieldError(view.section, "email", "Enter a valid email.");
    setFieldError(view.section, "phone", "Enter a phone number.");
  });
  field.addEventListener("input", () => setFieldError(view.section, "email", null));
  expect(view.play).not.toHaveBeenCalled();
  button.click();
  await Promise.resolve();
  expect(view.play.mock.calls.map(([target,, timing]) => [target === field, timing.duration])).toEqual([[true, 300]]);
  expect(slot.hidden).toBe(false);
  expect(slot.textContent).toBe("Enter a valid email.");
  expect(field.getAttribute("aria-invalid")).toBe("true");
  expect(field.classList.contains("lg-error")).toBe(true);
  view.tokens["--lg-dyn-motion-ms"] = "180ms";
  button.click();
  await Promise.resolve();
  expect(view.play).toHaveBeenCalledTimes(2);
  expect(view.play.mock.calls[1]![0]).toBe(field);
  expect(view.play.mock.calls[1]![2].duration).toBe(180);
  expect(view.play.mock.results[0]!.value.cancel).toHaveBeenCalledOnce();
  field.value = "still typing";
  field.fire("input");
  await Promise.resolve();
  expect(view.play).toHaveBeenCalledTimes(2);
  expect(slot.hidden).toBe(true);
  expect(slot.textContent).toBe("");
  expect(field.hasAttribute("aria-invalid")).toBe(false);
});

it("honours reduced motion while validation still reports the error", async () => {
  const view = visit([question("EmailInputQuestion", shake, "email")], true);
  clearFieldErrors(view.section);
  setFieldError(view.section, "email", "Required");
  await Promise.resolve();
  expect(view.play).not.toHaveBeenCalled();
  expect(view.host("q_email").getAttribute("aria-invalid")).toBe("true");
  expect(view.section.querySelector('[data-lg-error-for="email"]')!.textContent).toBe("Required");
});

it("ignores a conditional error message becoming visible during an edit", async () => {
  const message: LeadgenComponentNode = {
    type: "ValidationError", question_id: "hint", internal_field: "email", props: { text: "Check the email." },
    conditional: { when: "other", op: "eq", value: "show" },
  };
  const view = visit([question("EmailInputQuestion", shake, "email"), message]);
  const visibility = (visible: boolean) => applyComponentVisibility(view.section, [{ question_id: "hint", visible }]);
  const edit = view.host("q_email");
  edit.addEventListener("input", () => visibility(true));
  visibility(false);
  await Promise.resolve();
  edit.fire("input");
  await Promise.resolve();
  expect(view.play).not.toHaveBeenCalled();
  clearFieldErrors(view.section);
  setFieldError(view.section, "email", "Invalid email.");
  await Promise.resolve();
  expect(view.play).toHaveBeenCalledOnce();
  visibility(false);
  await Promise.resolve();
  edit.fire("input");
  await Promise.resolve();
  expect(view.play).toHaveBeenCalledOnce();
});

it("handles batched Continue attempts on the answer parts in a Contact stack", async () => {
  const contact: LeadgenComponentNode = { type: "Stack", question_id: "contact", children: [
    question("NameFieldsGroup", shake, "name"), question("EmailInputQuestion", shake, "email"),
    question("PhoneInputQuestion", shake, "phone"),
  ] };
  const view = visit([contact]);
  for (let i = 0; i < 2; i++) {
    clearFieldErrors(view.section);
    setFieldError(view.section, "q_name", "Required");
    setFieldError(view.section, "email", "Invalid email.");
    setFieldError(view.section, "phone", "Invalid phone.");
  }
  await Promise.resolve();
  const targets = view.play.mock.calls.map(([target]) => target.getAttribute("data-lg-question"));
  expect(targets.sort()).toEqual(["q_email", "q_email", "q_name", "q_name", "q_phone", "q_phone"]);
  view.media.matches = false;
  view.media.dispatchEvent(new Event("change"));
  for (const target of ["q_email", "q_name", "q_phone"]) {
    const last = view.play.mock.calls.map(([el]) => el.getAttribute("data-lg-question")).lastIndexOf(target);
    expect(view.play.mock.results[last]!.value.cancel).toHaveBeenCalledOnce();
  }
});

it("plays once on each failing grid child and address subfield, including a name group with an authored external error slot", async () => {
  const grid = question("QuestionGrid", shake);
  grid.children = [
    question("EmailInputQuestion", shake, "email"), question("FreeTextQuestion", { wrong: "none" }, "quiet"),
    question("NameFieldsGroup", undefined, "name"), question("AddressAutocompleteQuestion", undefined, "home"),
  ];
  const view = visit([grid, { type: "ValidationError", question_id: "name_error", internal_field: "q_name" }]);
  const name = view.host("q_name");
  expect(name.hasAttribute("data-lg-field")).toBe(false);
  const fields = ["email", "q_name", "home_street", "home_zip", "quiet"];
  for (let attempt = 1; attempt <= 2; attempt++) {
    clearFieldErrors(view.section);
    for (const key of fields) setFieldError(view.section, key, "Required");
    await Promise.resolve();
    const targets = view.play.mock.calls.map(([target]) => target.getAttribute("data-lg-field") ?? target.getAttribute("data-lg-question"));
    expect(targets.sort()).toEqual(Array.from({ length: attempt }, () => fields.slice(0, 4)).flat().sort());
  }
});

it("replays the must-tick report without shaking on the tick box's ordinary refresh", async () => {
  const view = visit([question("TwoButtonYesNo", shake, "agree")]);
  const { hooks: tick } = await vi.importActual<{ hooks: {
    boot(api: object): void; decorateComponent: Decorate; beforeNext(): false | void; answer(): void;
  } }>("../src/public/leadgen/dynamic/l2/client/tick-box");
  tick.boot({ answers: () => ({}), current: () => 0 });
  tick.decorateComponent(view.parts[0]!, view.host("q_agree"));
  await Promise.resolve();
  const box = view.section.querySelector("[data-l2-tick]")!;
  for (let attempt = 1; attempt <= 2; attempt++) {
    clearFieldErrors(view.section);
    expect(tick.beforeNext()).toBe(false);
    await Promise.resolve();
    expect(box.getAttribute("aria-invalid")).toBe("true");
    expect(view.play).toHaveBeenCalledTimes(attempt);
    expect(view.play.mock.calls[attempt - 1]![0]).toBe(box);
    tick.answer();
    await Promise.resolve();
    await Promise.resolve();
    expect(view.play).toHaveBeenCalledTimes(attempt);
  }
});
