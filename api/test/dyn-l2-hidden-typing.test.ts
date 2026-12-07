import { runInNewContext } from "node:vm";
import { describe, expect, it, vi } from "vitest";
import { validateSectionContent, type LeadgenComponentNode } from "../src/public/leadgen/components/content-schema";
import { renderSectionComponents } from "../src/public/leadgen/components/presets";
import { projectSectionComponents, type PublicSectionComponent } from "../src/public/leadgen/config-dto";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import {
  ACTION_SECRET, checkSecret, DEFAULT_MISMATCH_TEXT, defaultShortText, resolveSecretRef,
} from "../src/public/leadgen/dynamic/l2/shared/secret-rules";
import { L2_KEYS, type HiddenTyping } from "../src/public/leadgen/dynamic/l2/shared/types";
import { LG_DYN_PACKS } from "../src/public/leadgen/dynamic/packs.generated";
import { dynOptionGroups } from "../src/public/leadgen/dynamic/registry";
import { miniDocument, MiniNode } from "./helpers/mini-dom";

describe("password rules", () => {
  it("checks the minimum first and counts characters without trimming or changing the value", () => {
    expect(checkSecret({ value: "", minLength: 1 })).toBe("short");
    expect(checkSecret({ value: "abcdefg", minLength: 8, matchValue: "different" })).toBe("short");
    expect(checkSecret({ value: " abcdef ", minLength: 8, matchValue: " abcdef " })).toBeNull();
    expect(checkSecret({ value: "\u{1F512}", minLength: 2 })).toBe("short");
  });

  it("requires an exact match, including against an empty field, and skips an absent target", () => {
    expect(checkSecret({ value: "abcdefgh", minLength: 8, matchValue: "" })).toBe("mismatch");
    expect(checkSecret({ value: "abcdefgh", minLength: 8, matchValue: "Abcdefgh" })).toBe("mismatch");
    expect(checkSecret({ value: "abcdefgh", minLength: 8, matchValue: "abcdefgh" })).toBeNull();
    expect(checkSecret({ value: "abcdefgh", minLength: 8 })).toBeNull();
  });

  it("supplies validation messages without including the typed value", () => {
    expect(defaultShortText(12)).toBe("Use at least 12 characters.");
    expect(DEFAULT_MISMATCH_TEXT).toBe("The passwords don't match.");
  });

  it("resolves answer references by exact key then field, including an empty secret", () => {
    const byKey = new Map([["pass.word", "first"], ["blank", ""]]);
    const byField = new Map([["saved_password", "second"], ["pass.word", "shadowed"]]);
    expect(resolveSecretRef("answer:pass.word", byKey, byField)).toBe("first");
    expect(resolveSecretRef("answer:saved_password", byKey, byField)).toBe("second");
    expect(resolveSecretRef("answer:blank", byKey, byField)).toBe("");
    for (const ref of ["pass.word", "calc:pass.word", "ready:saved_password", "answer:", "answer:missing", null]) {
      expect(resolveSecretRef(ref, byKey, byField)).toBeUndefined();
    }
  });
});

function textQuestion(key: string, dyn?: Record<string, unknown>): LeadgenComponentNode {
  return {
    type: "FreeTextQuestion", question_id: `q_${key}`, question_key: key, internal_field: `field_${key}`,
    answer_type: "string", props: { label: key, ...(dyn && { dyn }) },
  };
}

function passwordQuestion(key: string, config: HiddenTyping): LeadgenComponentNode {
  return textQuestion(key, { [L2_KEYS.hidden]: config, secret: true });
}

ensureDynamicRegistered();
const hiddenGroup = dynOptionGroups().find(group => group.key === L2_KEYS.hidden)!;
const secretGroup = dynOptionGroups().find(group => group.key === "secret")!;
const password = passwordQuestion("password", {});

describe("hidden-typing save validation and public config", () => {
  it.each([
    {},
    { min_length: 1 },
    { show_hide: true, min_length: 64, must_match: "a._-" + "a".repeat(60),
      short_text: "s".repeat(120), mismatch_text: "m".repeat(120) },
  ] satisfies HiddenTyping[])("retains both markers and the minimum for %j in the public DTO", config => {
    const node = passwordQuestion("password", config);
    expect(validateSectionContent({ components: [node] }).errors).toEqual([]);
    expect(projectSectionComponents([node])[0]?.dyn).toEqual({
      hidden_typing: { min_length: 1, ...config }, secret: true,
    });
  });

  it.each([
    ["a null config", null],
    ["an array config", []],
    ["a disabled reveal flag", { show_hide: false }],
    ["a string reveal flag", { show_hide: "true" }],
    ["a zero minimum", { min_length: 0 }],
    ["a large minimum", { min_length: 65 }],
    ["a fractional minimum", { min_length: 1.5 }],
    ["a nonnumeric minimum", { min_length: "8" }],
    ["an empty match key", { must_match: "" }],
    ["a nonstring match key", { must_match: 8 }],
    ["a match key containing a space", { must_match: "my question" }],
    ["a long match key", { must_match: "a".repeat(65) }],
    ["a self match", { must_match: "password" }],
    ["a long short message", { short_text: "x".repeat(121) }],
    ["a nonstring short message", { short_text: 8 }],
    ["a long mismatch message", { mismatch_text: "x".repeat(121) }],
    ["a nonstring mismatch message", { mismatch_text: false }],
  ] as const)("rejects %s", (_description, option) => {
    expect(hiddenGroup.validate(option, password).length).toBeGreaterThan(0);
  });

  it("refuses the engine's Required flag on a hidden field at save time", () => {
    const node = { ...password, required: true };
    expect(validateSectionContent({ components: [node] }).errors.map(issue => issue.message)).toContain(
      "Hidden typing checks its own answer. Turn off Required for this question.",
    );
  });

  it("refuses an active conditional Required rule on a hidden field", () => {
    const node = { ...password, props: { ...password.props, requiredWhen: { when: "field_name", op: "eq", value: "Rowan" } } };
    const errors = validateSectionContent({ components: [textQuestion("name"), node] }).errors;
    expect(errors.map(issue => issue.message)).toContain(
      "Hidden typing checks its own answer. Remove the conditional Required rule for this question.",
    );
    expect(hiddenGroup.validate({}, { ...password, props: { ...password.props, requiredWhen: {} } })).toEqual([]);
  });

  it("requires the native maximum to allow the password minimum, including its default of one", () => {
    for (const [config, min] of [[{}, 1], [{ min_length: 8 }, 8]] as const) {
      const saved = passwordQuestion("password", config);
      const errors = (maxLen: number) => validateSectionContent({ components: [
        { ...saved, props: { ...saved.props, maxLen } },
      ] }).errors;
      expect(errors(min - 1).map(issue => issue.message)).toContain(
        `The maximum length must allow at least ${min} characters for hidden typing.`,
      );
      expect(errors(min)).toEqual([]);
      expect(errors(min + 1)).toEqual([]);
    }
    expect(hiddenGroup.validate({ min_length: 8 }, { ...password, props: { ...password.props, maxLen: 4.5 } }).length)
      .toBeGreaterThan(0);
  });

  it("requires both sides of the secret marker and leaves an ordinary question outside both groups", () => {
    for (const value of [undefined, false, 1, "true", {}]) {
      const dyn = value === undefined ? { hidden_typing: {} } : { hidden_typing: {}, secret: value };
      const node = textQuestion("password", dyn);
      expect(hiddenGroup.validate({}, node).length).toBeGreaterThan(0);
      expect(secretGroup.validate(value, node).length).toBeGreaterThan(0);
    }
    const markerOnly = textQuestion("password", { secret: true });
    expect(validateSectionContent({ components: [markerOnly] }).errors.map(issue => issue.message))
      .toContain("Only a hidden-typing question can be secret.");
    expect(projectSectionComponents([textQuestion("name")])[0]).not.toHaveProperty("dyn");
  });

  it("keeps the password decorator in the DTO for an incomplete stored configuration", () => {
    const stored = textQuestion("password", { hidden_typing: { private: true } });
    expect(projectSectionComponents([stored])[0]?.dyn).toEqual({ hidden_typing: { min_length: 1 } });
  });
});

type Section = { components: PublicSectionComponent[]; section_index: number; section_public_id: string };
interface VisitorHooks {
  boot?(api: object): void;
  decorateComponent(component: PublicSectionComponent, element: MiniNode): void;
  screenEnter?(index: number, section: Section, element: MiniNode): void;
  screenLeave(index: number, section: Section): void;
  beforeNext(index: number): false | undefined;
}

const mismatch = "<b>Enter the same password twice.</b>";

function mountPasswords(layout: "single" | "split" | "duplicate" = "single", initialSection = 0) {
  const confirmation = passwordQuestion("repeat", { min_length: 8, must_match: "password", mismatch_text: mismatch });
  const first = passwordQuestion("password", { show_hide: true, min_length: 8 });
  const pages = [
    [textQuestion("name"), first, ...(layout === "split" ? [] : [confirmation])],
    layout === "single" ? [passwordQuestion("pin", { min_length: 2, must_match: "removed", short_text: "Enter two characters." })]
      : layout === "split" ? [confirmation] : [{ ...first }, { ...confirmation }],
    [textQuestion("survey")],
  ];
  const design = getFunnelDesign("default");
  const sections = pages.map((nodes, index) => ({
    section_index: index, section_public_id: `s${index}`, components: projectSectionComponents(nodes),
  }));
  const html = pages.map((nodes, i) => {
    const body = renderSectionComponents(nodes, design, {
      headline_text: "", subheadline_text: null, continue_placement: "below_unit",
    });
    return `<section data-lg-section data-lg-section-id="s${i}" data-lg-index="${i}"${i === initialSection ? "" : " hidden"}>${body}</section>`;
  }).join("");
  const document = miniDocument(`<html><head></head><body><main id="lg-root">${html}</main></body></html>`);
  const screens = document.querySelectorAll("[data-lg-section]");
  const scope = (index?: number) => index === undefined ? document : screens[index]!;
  const input = (key: string, index?: number) => scope(index).querySelector(`input[data-lg-field="field_${key}"]`)!;
  const slot = (key: string, index?: number) => scope(index).querySelector(`[data-lg-error-for="field_${key}"]`)!;
  // Exercise both supported hosts. The first is the real preset input; the
  // second keeps its question id on the enclosing field box.
  const repeat = input("repeat");
  repeat.parentNode!.setAttribute("data-question-id", "q_repeat");
  repeat.removeAttribute("data-question-id");
  for (const element of document.querySelectorAll("[data-lg-input]")) {
    Object.assign(element, { after(sibling: MiniNode) {
      const parent = element.parentNode!;
      parent.childNodes.splice(parent.childNodes.indexOf(element) + 1, 0, sibling);
      sibling.parentNode = parent;
    } });
  }
  const released: Array<{ type: string | null; engineInput: boolean; input: boolean; change: boolean }> = [];
  for (const guard of document.querySelectorAll("[data-l2-secret-pending]")) {
    // MiniNode keeps CSS properties separate from its HTML attribute map.
    // Observe the exact moment that removing visibility exposes the input.
    Object.assign(guard.style, { removeProperty(name: string) {
      if (name === "visibility") {
        const field = guard.tagName === "INPUT" ? guard : guard.querySelector("input")!;
        released.push({ type: field.getAttribute("type"), engineInput: !!field.closest("[data-lg-input]"),
          input: field.listeners.has("input"), change: field.listeners.has("change") });
        const style = (guard.getAttribute("style") ?? "").split(";").filter(declaration =>
          !/^\s*visibility\s*:/i.test(declaration));
        guard.setAttribute("style", style.join(";"));
      }
    } });
  }
  document.createElement = tag => {
    const node = new MiniNode(tag);
    Object.defineProperty(node, "id", { set: (value: string) => node.setAttribute("id", value) });
    Object.assign(node, { append: (...children: MiniNode[]) => children.forEach(child => node.appendChild(child)) });
    return node;
  };
  Object.assign(document.head!, { append: (node: MiniNode) => document.head!.appendChild(node) });

  const storageAccess = vi.fn();
  const storage = new Proxy({ setItem: storageAccess, getItem: storageAccess, removeItem: storageAccess }, {
    set() { storageAccess(); return true; },
  });
  const cookieWrite = vi.fn();
  Object.defineProperty(document, "cookie", { set: cookieWrite, get: () => "" });
  const emit = vi.fn(), vars = vi.fn(), outbound = vi.fn(), log = vi.fn();
  const browser = {
    localStorage: storage, sessionStorage: storage, fetch: outbound, navigator: { sendBeacon: outbound },
    console: { log, warn: log, error: log, info: log, debug: log },
  };
  const register = vi.fn<(lane: string, hooks: VisitorHooks) => void>();
  const actions: Record<string, (arg: { ref: string; use(value: string | undefined): void }) => void> = {};
  const window = { ...browser, document, __LG_DYN__: { register, actions, emit, vars } };
  runInNewContext(LG_DYN_PACKS["l2-secret"]!.js, {
    ...browser, window, document, Element: MiniNode, CSS: { escape: (key: string) => key }, queueMicrotask,
  });
  const hooks = register.mock.calls[0]![1];
  let current = initialSection;
  hooks.boot?.({ config: { sections }, current: () => current, sectionEl: (index: number) => screens[index], answers: () => ({}) });
  sections.forEach((section, i) => {
    for (const component of section.components) {
      if (component.dyn) {
        const host = screens[i]!.querySelector(`[data-question-id="${component.question_id}"]`)!;
        hooks.decorateComponent(component, host);
      }
    }
    if (!screens[i]!.hidden) hooks.screenEnter?.(i, section, screens[i]!);
  });

  const bubbled = vi.fn(), capturedAnswer = vi.fn();
  document.addEventListener("input", bubbled);
  document.addEventListener("change", bubbled);
  function type(key: string, value: string, event: "input" | "change" = "input", index?: number) {
    const el = input(key, index);
    el.value = value;
    // The engine's change listener checks the selector in capture, before
    // the target can stop propagation. MiniNode.fire supplies bubbling.
    if (event === "change" && el.closest("[data-lg-input]")) capturedAnswer(el.value);
    el.fire(event);
  }
  function read(ref: string) {
    const use = vi.fn<(value: string | undefined) => void>();
    actions[ACTION_SECRET]!({ ref, use });
    expect(use).toHaveBeenCalledTimes(1);
    return use.mock.calls[0]![0];
  }
  async function show(index: number) {
    hooks.screenEnter?.(index, sections[index]!, screens[index]!);
    screens[index]!.hidden = false;
    await Promise.resolve();
  }
  async function go(index: number) {
    hooks.screenLeave(current, sections[current]!);
    screens[current]!.hidden = true;
    current = index;
    await show(index);
  }
  const next = (index: number) => screens[index]!.querySelector("[data-lg-continue]")!;
  return { document, next, screens, input, slot, hooks, go, show, read, type, released, bubbled, capturedAnswer,
    emit, vars, storageAccess, cookieWrite, outbound, log };
}

describe("visitor passwords in the built l2-secret pack", () => {
  it("reports a missing password pack, isolates the pending input and holds only its visible page", () => {
    const nodes = [textQuestion("name"), passwordQuestion("password", { min_length: 8 })];
    const html = renderSectionComponents(nodes, getFunnelDesign("default"));
    const document = miniDocument(`<html><head></head><body><section>${html}</section></body></html>`);
    document.createElement = tag => {
      const el = new MiniNode(tag);
      Object.defineProperty(el, "id", { set: (value: string) => el.setAttribute("id", value) });
      return el;
    };
    Object.assign(document.head!, { append: (el: MiniNode) => document.head!.appendChild(el) });
    const section = document.querySelector("section")!;
    const host = section.querySelector("[data-l2-secret-pending]")!;
    Object.assign(host, { after(el: MiniNode) {
      const parent = host.parentNode!;
      parent.childNodes.splice(parent.childNodes.indexOf(host) + 1, 0, el);
      el.parentNode = parent;
    } });
    const register = vi.fn<(lane: string, hooks: VisitorHooks) => void>();
    runInNewContext(LG_DYN_PACKS["l2-secret-guard"]!.js, { window: { __LG_DYN__: { register } }, document });
    const guard = register.mock.calls[0]![1];
    const [ordinary, secret] = projectSectionComponents(nodes);
    const plain = section.querySelector('[data-question-id="q_name"]')!;
    guard.decorateComponent({ ...ordinary!, type: "QuestionGrid" }, section);
    guard.decorateComponent(ordinary!, plain);
    guard.decorateComponent(secret!, host);
    guard.decorateComponent(secret!, host);
    expect(plain.hasAttribute("data-lg-input")).toBe(true);
    expect(host.hasAttribute("data-lg-input")).toBe(false);
    expect(host.hasAttribute("inert")).toBe(true);
    expect(host.getAttribute("style")).toContain("visibility:hidden");
    expect(section.querySelectorAll("[data-l2-secret-help]")).toHaveLength(1);
    expect(section.querySelector("[data-l2-secret-help]")!.textContent).toBe("The password field could not load. Reload this page to continue.");
    expect(guard.beforeNext(0)).toBe(false);
    section.hidden = true;
    expect(guard.beforeNext(1)).toBeUndefined();
    section.hidden = false;
    host.hidden = true;
    expect(guard.beforeNext(0)).toBeUndefined();
    host.hidden = false;
    host.removeAttribute("data-l2-secret-pending");
    expect(guard.beforeNext(0)).toBeUndefined();
  });

  it("conceals password fields in the server HTML and exposes them after masking and listener installation", () => {
    const ordinary = textQuestion("name");
    const raw = miniDocument(renderSectionComponents([ordinary, password], getFunnelDesign("default")));
    const waiting = raw.querySelector('input[data-question-id="q_password"]')!.closest("[data-l2-secret-pending]");
    const hiddenStyle = /(?:^|;)\s*visibility\s*:\s*hidden\b/i;
    expect(waiting?.getAttribute("style")).toMatch(hiddenStyle);
    const plain = raw.querySelector('input[data-question-id="q_name"]')!;
    expect(plain.closest("[data-l2-secret-pending]")).toBeNull();
    expect(plain.getAttribute("style") ?? "").not.toMatch(hiddenStyle);
    expect(plain.hasAttribute("data-lg-input")).toBe(true);

    const { document, input, released } = mountPasswords();
    expect(released).toHaveLength(3);
    for (const state of released) {
      expect(state).toEqual({ type: "password", engineInput: false, input: true, change: true });
    }
    expect(document.querySelector("[data-l2-secret-pending]")).toBeNull();
    for (const key of ["password", "repeat", "pin"]) {
      expect(input(key).getAttribute("style") ?? "").not.toMatch(hiddenStyle);
    }
  });

  it("isolates both field shapes, reveals on request, and holds Continue until the eight-character pair matches", async () => {
    const page = mountPasswords();
    const { document, input, slot, hooks, next, read, type } = page;
    expect(ACTION_SECRET).toBe("l2.secret");
    expect(input("name").getAttribute("type")).toBe("text");
    type("name", "Rowan", "change");
    expect(page.capturedAnswer).toHaveBeenCalledWith("Rowan");
    expect(page.bubbled).toHaveBeenCalledTimes(1);
    page.bubbled.mockClear();
    page.capturedAnswer.mockClear();
    for (const key of ["password", "repeat", "pin"]) {
      const el = input(key);
      expect(el.closest("[data-lg-input]")).toBeNull();
      expect(el.closest("[data-question-id]")?.getAttribute("data-question-id")).toBe(`q_${key}`);
      expect(["type", "autocomplete", "autocapitalize", "spellcheck"].map(attr => el.getAttribute(attr)))
        .toEqual(["password", "new-password", "off", "false"]);
    }
    const reveals = document.querySelectorAll("button[data-l2-reveal]");
    expect(reveals).toHaveLength(1);
    const eye = reveals[0]!;
    expect(eye.querySelector("svg")).not.toBeNull();
    expect(eye.getAttribute("aria-label")).toBe("Show password");
    eye.click();
    expect(input("password").getAttribute("type")).toBe("text");
    expect(eye.getAttribute("aria-label")).toBe("Hide password");
    type("password", "abc");
    expect(read("answer:password")).toBe("abc");
    expect(read("answer:field_password")).toBe("abc");
    expect(read("ready:password")).toBeUndefined();
    eye.click();
    expect(input("password").getAttribute("type")).toBe("password");
    expect(eye.getAttribute("aria-label")).toBe("Show password");

    const wait = () => (next(0).getAttribute("data-l2-wait") ?? "").split(/\s+/).filter(Boolean);
    expect(wait()).toContain("secret");
    expect(next(0).getAttribute("aria-disabled")).toBe("true");
    expect(next(0).disabled).toBe(false); // A tap can still explain the failure.
    expect(hooks.beforeNext(0)).toBe(false);
    expect(slot("password").hidden).toBe(false);
    expect(slot("password").textContent).toBe("Use at least 8 characters.");

    const value = "P1234567";
    next(0).setAttribute("data-l2-wait", "tick secret");
    type("password", value, "change");
    type("repeat", "P1234568");
    expect(hooks.beforeNext(0)).toBe(false);
    expect(slot("password").hidden).toBe(true);
    expect(slot("repeat").hidden).toBe(false);
    expect(slot("repeat").textContent).toBe(mismatch);
    expect(slot("repeat").children).toHaveLength(0);
    type("repeat", value, "change");
    expect(wait()).toEqual(["tick"]);
    expect(next(0).getAttribute("aria-disabled")).toBe("true");
    expect(hooks.beforeNext(0)).toBeUndefined();
    expect(slot("repeat").hidden).toBe(true);
    expect(slot("repeat").textContent).toBe("");
    expect(read("answer:repeat")).toBe(value);
    type("password", "P8765432");
    expect(wait()).toContain("secret");
    expect(hooks.beforeNext(0)).toBe(false);
    expect(slot("repeat").textContent).toBe(mismatch);
    type("password", value);
    expect(wait()).toEqual(["tick"]);
    expect(page.screens[0]!.innerHTML).not.toContain(value);

    eye.click();
    await page.go(1);
    expect(input("password").getAttribute("type")).toBe("password");
    expect(read("answer:field_password")).toBe(value);
    expect(page.bubbled).not.toHaveBeenCalled();
    expect(page.capturedAnswer).not.toHaveBeenCalled();
    for (const spy of [page.emit, page.vars, page.storageAccess, page.cookieWrite, page.outbound, page.log]) {
      expect(spy).not.toHaveBeenCalled();
    }
  });

  it("holds only visible questions and keeps the minimum when the match target is missing", async () => {
    const { go, next, slot, read, type, hooks } = mountPasswords();
    await go(1);
    expect(read("answer:password")).toBeUndefined();
    expect(hooks.beforeNext(1)).toBe(false);
    expect(slot("pin").hidden).toBe(false);
    expect(slot("pin").textContent).toBe("Enter two characters.");
    expect(slot("password").hidden).toBe(true);
    type("pin", "12");
    expect(next(1).getAttribute("data-l2-wait")).toBeNull();
    expect(next(1).getAttribute("aria-disabled")).not.toBe("true");
    expect(hooks.beforeNext(1)).toBeUndefined();
    expect(slot("pin").hidden).toBe(true);
    expect(read("answer:field_pin")).toBe("12");
  });

  it("updates the sibling section's Continue on a same-screen page and ignores a hidden field", async () => {
    const { screens, next, type, hooks, show } = mountPasswords();
    next(0).hidden = true;
    screens[0]!.querySelector('[data-question-id="q_repeat"]')!.hidden = true;
    await show(2); // This visible section owns the only Continue and has no password.
    type("password", "abc");
    expect(next(2).getAttribute("data-l2-wait")?.split(/\s+/)).toContain("secret");
    expect(next(2).getAttribute("aria-disabled")).toBe("true");
    expect(hooks.beforeNext(0)).toBe(false);
    type("password", "12345678");
    expect(next(2).getAttribute("data-l2-wait")).toBeNull();
    expect(next(2).getAttribute("aria-disabled")).not.toBe("true");
    expect(hooks.beforeNext(0)).toBeUndefined();
  });

  it("matches a password and confirmation in adjacent visible sections of the same page", async () => {
    const { next, type, slot, hooks, show } = mountPasswords("split");
    next(0).hidden = true;
    await show(1);
    type("password", "12345678");
    type("repeat", "12345679");
    expect(hooks.beforeNext(0)).toBe(false);
    expect(slot("repeat").textContent).toBe(mismatch);
    expect(next(1).getAttribute("aria-disabled")).toBe("true");
    type("repeat", "12345678");
    expect(hooks.beforeNext(0)).toBeUndefined();
    expect(next(1).getAttribute("aria-disabled")).not.toBe("true");
  });

  it("skips an untouched hidden match target and checks it after a visitor has entered a value", async () => {
    const { go, type, slot, hooks } = mountPasswords("split", 1);
    expect(hooks.beforeNext(1)).toBe(false);
    expect(slot("repeat").textContent).toBe("Use at least 8 characters.");
    type("repeat", "12345678");
    expect(hooks.beforeNext(1)).toBeUndefined();

    await go(0);
    type("password", "87654321");
    await go(1);
    expect(hooks.beforeNext(1)).toBe(false);
    expect(slot("repeat").textContent).toBe(mismatch);
    type("repeat", "87654321");
    expect(hooks.beforeNext(1)).toBeUndefined();
  });

  it("keeps same-key copies local for matching and gives consumers the most recently entered copy", async () => {
    const { type, read, slot, hooks, go, show } = mountPasswords("duplicate");
    type("password", "first123");
    type("repeat", "first123");
    expect(hooks.beforeNext(0)).toBeUndefined();
    await go(2);
    for (const ref of ["answer:password", "answer:field_password"]) expect(read(ref)).toBe("first123");

    await go(1);
    expect(hooks.beforeNext(1)).toBe(false);
    expect(read("answer:password")).toBe("first123");
    type("password", "other456", "change", 1);
    type("repeat", "other456", "input", 1);
    expect(hooks.beforeNext(1)).toBeUndefined();
    for (const ref of ["answer:password", "answer:field_password"]) expect(read(ref)).toBe("other456");

    await show(0);
    expect(hooks.beforeNext(1)).toBeUndefined();
    type("repeat", "other456", "input", 0);
    expect(hooks.beforeNext(1)).toBe(false);
    expect(slot("repeat", 0).textContent).toBe(mismatch);
    expect(slot("repeat", 1).hidden).toBe(true);
  });
});
