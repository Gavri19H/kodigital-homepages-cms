import { runInNewContext } from "node:vm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { LeadgenComponentConditional } from "../src/public/leadgen/components/content-schema";
import { renderContinueButton } from "../src/public/leadgen/components/presets";
import { projectSectionComponents } from "../src/public/leadgen/config-dto";
import { defaultFunnelDesign } from "../src/public/leadgen/designs/default-funnel/tokens";
import { resolveCopyText } from "../src/public/leadgen/dynamic/l4/shared/copy-text";
import { devicePlatform, pickLink } from "../src/public/leadgen/dynamic/l4/shared/device";
import { L4_KEYS, type ButtonAction, type SpanMap } from "../src/public/leadgen/dynamic/l4/shared/types";
import { LG_DYN_PACKS } from "../src/public/leadgen/dynamic/packs.generated";
import { miniDocument, MiniNode, type MiniDocument } from "./helpers/mini-dom";

// Public Playwright v1.59.1 device descriptors: iPhone 13, Desktop Safari, Pixel 5 and Desktop Chrome.
const iPhoneUA = "Mozilla/5.0 (iPhone; CPU iPhone OS 15_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.4 Mobile/15E148 Safari/604.1";
const macUA = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.4 Safari/605.1.15";
const androidUA = "Mozilla/5.0 (Linux; Android 11; Pixel 5) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/147.0.7727.15 Mobile Safari/537.36";
const desktopUA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/147.0.7727.15 Safari/537.36";
const links = { ios: "https://apps.apple.com/app/example", android: "https://play.google.com/store/apps/example", other: "/download" };

describe("device link selection", () => {
  it.each([
    ["iPhone", iPhoneUA, "iPhone", 5, "ios"],
    ["iPadOS in desktop mode", macUA, "MacIntel", 5, "ios"],
    ["Mac below the iPad touch threshold", macUA, "MacIntel", 1, "other"],
    ["Android", androidUA, "Linux armv8l", 5, "android"],
    ["desktop Chrome", desktopUA, "Win32", 0, "other"],
    ["empty user agent", "", "", 0, "other"],
  ] as const)("recognizes %s", (_name, ua, platform, touches, expected) => {
    expect(devicePlatform(ua, platform, touches)).toBe(expected);
  });

  it.each(["ios", "android", "other"] as const)("selects the %s link or the web fallback", platform => {
    expect(pickLink(links, platform)).toBe(links[platform]);
    expect(pickLink({ other: links.other }, platform)).toBe(links.other);
  });
});

const passwordRef = "answer:password";
const passwordCopy: ButtonAction = { do: "copy", copy: { text: "{{v:s1}}", spans: { s1: { var: passwordRef } } } };

it("resolves secret and ordinary spans, preserves literal text and skips unknown keys", () => {
  const spans = { s1: { var: passwordRef }, s2: { var: "answer:email" } };
  const resolve = vi.fn((_key: string, span: { var: string }) => span.var === passwordRef ? "pw-123" : "user@example.org");
  const result = resolveCopyText("{{v:s2}} / {{v:s1}} / {{v:missing}}{{v:constructor}} / {{v:s2}}", spans, resolve);
  expect(result).toBe("user@example.org / pw-123 /  / user@example.org");
  expect(resolve.mock.calls).toEqual([["s2", spans.s2], ["s1", spans.s1], ["s2", spans.s2]]);
});

interface PackHooks {
  boot(engine: unknown): void;
  decorateSection(section: unknown, el: MiniNode): void;
  decorateComponent(comp: unknown, el: MiniNode): void;
  screenEnter(index: number, section: unknown, el: MiniNode): void;
  answer(key: string, value: unknown): void;
}
type SecretRequest = { ref: string; use(value: string | undefined): void };

function isHidden(element: MiniNode): boolean {
  for (let node: MiniNode | null = element; node; node = node.parentNode) {
    if (node.hidden || node.style.display === "none" || node.style.visibility === "hidden") return true;
  }
  return false;
}

function mount(action: ButtonAction, label: string, options: {
  textOnly?: boolean; ua?: string; platform?: string; conditional?: LeadgenComponentConditional; labelSpans?: SpanMap;
} = {}) {
  const dyn = { [L4_KEYS.action]: action, ...(options.labelSpans && { vars: { spans: options.labelSpans } }) };
  const node = {
    type: "ContinueButton" as const, question_id: "download-button", conditional: options.conditional,
    props: { label, dyn },
  };
  const component = projectSectionComponents([node])[0]!;
  const document = miniDocument(`<head></head><body><section></section><section>${renderContinueButton(node, defaultFunnelDesign)}</section><section></section></body>`);
  const sections = [
    { section_public_id: "intro", components: projectSectionComponents([
      { type: "FreeTextQuestion", question_id: "name", question_key: "name", internal_field: "name", props: { label: "Name" } },
    ]) },
    { section_public_id: "app-download", components: [component] },
    { section_public_id: "next", components: [] },
  ];
  const elements = document.querySelectorAll("section");
  const button = document.querySelector("button")!;
  if (options.textOnly) button.textContent = label;
  Object.assign(button, { replaceChild(next: MiniNode, current: MiniNode) {
    if (current.parentNode !== button) throw new Error("Cannot replace a node outside this button");
    if (current === next) return current;
    next.parentNode?.removeChild(next);
    button.childNodes[button.childNodes.indexOf(current)] = next;
    next.parentNode = button;
    current.parentNode = null;
    return current;
  } });
  const bubbledClick = vi.fn();
  document.addEventListener("click", bubbledClick);

  const register = vi.fn<(lane: string, hooks: PackHooks) => void>();
  const actions: Record<string, (request: SecretRequest) => void> = {};
  const emit = vi.fn();
  const format = vi.fn<(...args: unknown[]) => unknown>();
  const vars = vi.fn<(ref: string) => unknown>();
  const runtime = { register, actions, emit, c: format, vars };
  const assign = vi.fn(), open = vi.fn();
  const writeText = vi.fn<(value: string) => Promise<void>>().mockResolvedValue(undefined);
  const navigator = {
    userAgent: options.ua ?? iPhoneUA, platform: options.platform ?? "iPhone", maxTouchPoints: 5,
    clipboard: { writeText } as { writeText: typeof writeText } | undefined,
  };
  const window = Object.assign(new EventTarget(), {
    __LG_DYN__: runtime, document, navigator, open, location: { assign }, setTimeout, clearTimeout, queueMicrotask,
  });
  const browser = { ...window, window, CustomEvent, Element: MiniNode, Node: { TEXT_NODE: 3 } };
  const answers: Record<string, unknown> = {};
  const engine = { config: { sections }, answers: () => answers, current: () => 0, sectionEl: (i: number) => elements[i] };
  let variableHooks: PackHooks | undefined;
  if (options.labelSpans) {
    runInNewContext(LG_DYN_PACKS.l1!.js, browser);
    variableHooks = register.mock.lastCall![1];
    variableHooks.boot(engine);
    variableHooks.decorateComponent(component, button);
  }
  runInNewContext(LG_DYN_PACKS.l4!.js, browser);
  const hooks = register.mock.lastCall![1];
  hooks.boot(engine);
  sections.forEach((section, i) => {
    hooks.decorateSection(section, elements[i]!);
    if (i === 1) hooks.decorateComponent(component, button);
  });

  function visibleLabel() {
    const labels = button.querySelectorAll(".lg-btn-label");
    if (!labels.length) return button;
    const visible = labels.filter(el => !isHidden(el));
    expect(visible).toHaveLength(1);
    return visible[0]!;
  }
  function tap() {
    expect(visibleLabel().click().defaultPrevented).toBe(true);
    expect(bubbledClick).not.toHaveBeenCalled();
  }
  function enter() {
    variableHooks?.screenEnter(1, sections[1], elements[1]!);
    hooks.screenEnter(1, sections[1], elements[1]!);
  }
  function answer(key: string, value: unknown) {
    answers[key] = value;
    variableHooks?.answer(key, value);
    hooks.answer(key, value);
  }
  return { actions, answer, assign, button, component, document, emit, enter, format, hooks, navigator, open, tap, vars, visibleLabel, writeText };
}

function legacyClipboard(document: MiniDocument, success: boolean) {
  let selected: MiniNode | undefined;
  const create = document.createElement;
  document.createElement = tag => {
    const el = create(tag);
    if (tag === "textarea") Object.assign(el, {
      select: () => { selected = el; },
      remove: () => el.parentNode?.removeChild(el),
    });
    return el;
  };
  Object.assign(document.body!, { append: (el: MiniNode) => document.body!.appendChild(el) });
  const write = vi.fn<(command: string, text: string) => boolean>().mockReturnValue(success);
  Object.assign(document, { execCommand(command: string) {
    if (!selected?.parentNode) throw new Error("Select the attached textarea before copying");
    expect(Array.from(selected.attrs.values())).not.toContain(selected.value);
    return write(command, selected.value);
  } });
  return write;
}

describe("generated L4 link and copy buttons", () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });

  it("emits both moments for the owning section before opening the iPhone link", () => {
    const view = mount({ do: "link", links }, "App Store");
    view.tap();
    expect(view.emit.mock.calls).toEqual([
      ["app_link_opened", { platform: "ios", url: links.ios }],
      ["button_tapped", { section: "app-download", part: "download-button", action: "link", label: "App Store" }],
    ]);
    expect(view.assign).toHaveBeenCalledExactlyOnceWith(links.ios);
    expect(view.emit.mock.invocationCallOrder[1]!).toBeLessThan(view.assign.mock.invocationCallOrder[0]!);
    expect(view.open).not.toHaveBeenCalled();
  });

  it("opens the fallback in an isolated new tab for an Android visitor", () => {
    const view = mount({ do: "link", links: { other: links.other }, new_tab: true }, "Download", { ua: androidUA, platform: "Linux armv8l" });
    view.tap();
    expect(view.emit).toHaveBeenCalledWith("app_link_opened", { platform: "android", url: links.other });
    expect(view.open).toHaveBeenCalledExactlyOnceWith(links.other, "_blank", "noopener");
    expect(view.assign).not.toHaveBeenCalled();
  });

  it("copies a same-page password, emits only the button label, and restores it after two seconds", async () => {
    const view = mount(passwordCopy, "Copy password");
    view.actions["l2.secret"] = ({ ref, use }) => use(ref === passwordRef ? "pw-123" : undefined);
    view.format.mockClear();
    view.vars.mockClear();
    view.enter();
    expect(view.button.hidden).toBe(false);
    view.tap();
    await vi.advanceTimersByTimeAsync(0);
    expect(view.writeText).toHaveBeenCalledExactlyOnceWith("pw-123");
    expect(view.format).not.toHaveBeenCalled();
    expect(view.vars).not.toHaveBeenCalled();
    expect(view.emit.mock.calls).toEqual([["button_tapped", {
      section: "app-download", part: "download-button", action: "copy", label: "Copy password",
    }]]);
    expect(JSON.stringify(view.emit.mock.calls)).not.toContain("pw-123");
    expect(view.document.root.innerHTML).not.toContain("pw-123");
    expect(view.visibleLabel().textContent).toBe("Copied");
    await vi.advanceTimersByTimeAsync(1999);
    expect(view.visibleLabel().textContent).toBe("Copied");
    await vi.advanceTimersByTimeAsync(1);
    expect(view.visibleLabel().textContent).toBe("Copy password");
  });

  it("keeps Copied visible during an L1 refill and restores the latest formatted label", async () => {
    const label = "Copy password for {{v:name}}";
    const view = mount(passwordCopy, label, { labelSpans: { name: { var: "answer:name" } } });
    view.actions["l2.secret"] = ({ ref, use }) => use(ref === passwordRef ? "pw-123" : undefined);
    view.answer("name", "Alex");
    view.enter();
    expect(view.visibleLabel().textContent).toBe("Copy password for Alex");
    view.tap();
    await vi.advanceTimersByTimeAsync(1000);
    expect(view.button.querySelectorAll(".lg-btn-label")).toHaveLength(1);
    expect(view.visibleLabel().textContent).toBe("Copied");
    view.answer("name", "Sam");
    await vi.advanceTimersByTimeAsync(999);
    expect(view.visibleLabel().textContent).toBe("Copied");
    await vi.advanceTimersByTimeAsync(1);
    expect(view.visibleLabel().textContent).toBe("Copy password for Sam");
    expect(view.writeText).toHaveBeenCalledExactlyOnceWith("pw-123");
    expect(view.emit.mock.calls).toEqual([["button_tapped", {
      section: "app-download", part: "download-button", action: "copy", label,
    }]]);
    expect(view.document.root.innerHTML).not.toContain("pw-123");
  });

  it("restarts custom feedback on a second tap of a text-only button", async () => {
    const view = mount({ do: "copy", copy: { text: "example" }, copied_label: "Done" }, "Copy code", { textOnly: true });
    view.tap();
    await vi.advanceTimersByTimeAsync(1000);
    expect(view.button.textContent).toBe("Done");
    view.tap();
    await vi.advanceTimersByTimeAsync(1999);
    expect(view.button.textContent).toBe("Done");
    await vi.advanceTimersByTimeAsync(1);
    expect(view.button.textContent).toBe("Copy code");
    expect(view.writeText).toHaveBeenCalledTimes(2);
  });

  it("provides each non-secret span and its format to L1, and preserves zero through the raw fallback", async () => {
    const spans = { s1: { var: "ready:date", format: "date" }, s2: { var: "calc:count" } };
    const view = mount({ do: "copy", copy: { text: "{{v:s1}} / {{v:s2}}", spans }, hide_when_empty: false }, "Copy details");
    const secret = vi.fn(({ use }: SecretRequest) => use(undefined));
    view.actions["l2.secret"] = secret;
    view.format.mockImplementation((_hook, token) => token === "{{v:s1}}" ? "Apr 23" : 7);
    view.vars.mockReturnValue(0);
    view.tap();
    await vi.advanceTimersByTimeAsync(0);
    expect(secret.mock.calls).toEqual([
      [{ ref: spans.s1.var, use: expect.any(Function) }], [{ ref: spans.s2.var, use: expect.any(Function) }],
    ]);
    expect(view.format.mock.calls).toEqual(Object.entries(spans).map(([key, span]) => [
      "formatText", `{{v:${key}}}`, { ...view.component, dyn: { vars: { spans: { [key]: span } } } },
    ]));
    expect(view.vars).toHaveBeenCalledExactlyOnceWith(spans.s2.var);
    expect(view.writeText).toHaveBeenCalledExactlyOnceWith("Apr 23 / 0");
  });

  it("hides an empty copy on entry and rechecks after each answer", () => {
    const view = mount(passwordCopy, "Copy password");
    view.vars.mockReturnValue("");
    view.enter();
    expect(view.button.hidden).toBe(true);
    view.vars.mockReturnValue("available");
    view.hooks.answer("changed-field", true);
    expect(view.button.hidden).toBe(false);
    view.vars.mockReturnValue("");
    view.hooks.answer("changed-field", false);
    expect(view.button.hidden).toBe(true);
    expect(view.writeText).not.toHaveBeenCalled();
    expect(view.emit).not.toHaveBeenCalled();
  });

  it("combines an authored Show-if with the current copy value when the engine reapplies visibility", async () => {
    const conditional = { when: "has_account", op: "eq" as const, value: true };
    const view = mount(passwordCopy, "Copy password", { conditional });
    expect(view.component.conditional).toEqual(conditional);
    // The engine writes the rule result on the button after each pack hook.
    view.vars.mockReturnValue("");
    view.enter();
    view.button.hidden = false;
    await vi.advanceTimersByTimeAsync(0);
    expect(view.button.hidden).toBe(true);

    view.vars.mockReturnValue("available");
    view.hooks.answer("has_account", false);
    view.button.hidden = true;
    await vi.advanceTimersByTimeAsync(0);
    expect(view.button.hidden).toBe(true);

    view.hooks.answer("has_account", true);
    view.button.hidden = false;
    await vi.advanceTimersByTimeAsync(0);
    expect(view.button.hidden).toBe(false);
  });

  it("stays hidden on a later engine repaint and rechecks an available value at tap time", async () => {
    const conditional = { when: "has_account", op: "eq" as const, value: true };
    const view = mount(passwordCopy, "Copy password", { conditional });
    view.vars.mockReturnValue("");
    view.enter();
    view.button.hidden = false;
    await vi.advanceTimersByTimeAsync(0);
    expect(isHidden(view.button)).toBe(true);

    // The restored engine state can repaint an already visible section without another screenEnter.
    view.button.hidden = false;
    await vi.advanceTimersByTimeAsync(0);
    expect(isHidden(view.button)).toBe(true);
    view.vars.mockReturnValue("available");
    view.answer("has_account", false);
    view.button.hidden = true;
    await vi.advanceTimersByTimeAsync(0);
    expect(isHidden(view.button)).toBe(true);
    view.answer("has_account", true);
    view.button.hidden = false;
    await vi.advanceTimersByTimeAsync(0);
    expect(isHidden(view.button)).toBe(false);

    // The value disappears between the last notification and the visitor's tap.
    view.vars.mockReturnValue("");
    view.tap();
    await vi.advanceTimersByTimeAsync(0);
    expect(view.writeText).not.toHaveBeenCalled();
    expect(isHidden(view.button)).toBe(true);
  });

  it("keeps an empty button visible when the author opts out", () => {
    const view = mount({ ...passwordCopy, hide_when_empty: false }, "Copy password");
    view.enter();
    view.hooks.answer("changed-field", "");
    expect(view.button.hidden).toBe(false);
  });

  it.each(["unavailable", "rejected", "both failed"] as const)("cleans up the textarea when clipboard writes are %s", async mode => {
    const view = mount(passwordCopy, "Copy password");
    view.actions["l2.secret"] = ({ use }) => use("pw-123");
    if (mode === "unavailable") view.navigator.clipboard = undefined;
    else view.writeText.mockRejectedValue(new Error("Clipboard unavailable"));
    const legacy = legacyClipboard(view.document, mode !== "both failed");
    view.enter();
    view.tap();
    await vi.advanceTimersByTimeAsync(0);
    expect(legacy).toHaveBeenCalledExactlyOnceWith("copy", "pw-123");
    expect(view.document.querySelector("textarea")).toBeNull();
    expect(view.visibleLabel().textContent).toBe(mode === "both failed" ? "Copy failed. Try again." : "Copied");
    expect(JSON.stringify(view.emit.mock.calls)).not.toContain("pw-123");
  });

  it("announces a failed copy, restores the label, and allows a successful fallback retry", async () => {
    const view = mount(passwordCopy, "Copy password");
    view.actions["l2.secret"] = ({ use }) => use("pw-123");
    view.writeText.mockRejectedValue(new Error("Clipboard denied"));
    const legacy = legacyClipboard(view.document, false);
    view.tap();
    await vi.advanceTimersByTimeAsync(0);
    expect(view.visibleLabel().textContent).toBe("Copy failed. Try again.");
    expect(view.visibleLabel().getAttribute("aria-live")).toBe("polite");
    await vi.advanceTimersByTimeAsync(2000);
    expect(view.visibleLabel().textContent).toBe("Copy password");

    legacy.mockReturnValue(true);
    view.tap();
    await vi.advanceTimersByTimeAsync(0);
    expect(view.visibleLabel().textContent).toBe("Copied");
    expect(legacy).toHaveBeenCalledTimes(2);
    expect(view.document.root.innerHTML).not.toContain("pw-123");
    expect(JSON.stringify(view.emit.mock.calls)).not.toContain("pw-123");
    await vi.advanceTimersByTimeAsync(2000);
    expect(view.visibleLabel().textContent).toBe("Copy password");
  });

  it.each(["denied", "successful"] as const)("keeps the newest tap's feedback and timer when an older write is %s late", async outcome => {
    const view = mount(passwordCopy, "Copy password");
    view.actions["l2.secret"] = ({ use }) => use("pw-123");
    let denyFirst!: (reason: Error) => void;
    let resolveFirst!: () => void;
    view.writeText.mockImplementationOnce(() => new Promise<void>((resolve, reject) => { resolveFirst = resolve; denyFirst = reject; }));
    view.writeText.mockRejectedValueOnce(new Error("Clipboard denied"));
    legacyClipboard(view.document, false);
    view.tap();
    view.tap();
    await vi.advanceTimersByTimeAsync(1000);
    expect(view.visibleLabel().textContent).toBe("Copy failed. Try again.");
    if (outcome === "denied") denyFirst(new Error("Clipboard denied"));
    else resolveFirst();
    await vi.advanceTimersByTimeAsync(999);
    expect(view.visibleLabel().textContent).toBe("Copy failed. Try again.");
    await vi.advanceTimersByTimeAsync(1);
    expect(view.visibleLabel().textContent).toBe("Copy password");
    expect(JSON.stringify(view.emit.mock.calls)).not.toContain("pw-123");
  });

  it("does not fall back with stale text after a newer copy succeeds", async () => {
    const view = mount(passwordCopy, "Copy password");
    let value = "old secret";
    view.actions["l2.secret"] = ({ use }) => use(value);
    let denyFirst!: (reason: Error) => void;
    view.writeText.mockImplementationOnce(() => new Promise<void>((_resolve, reject) => { denyFirst = reject; }));
    const legacy = legacyClipboard(view.document, true);
    view.tap();
    value = "new secret";
    view.tap();
    await vi.advanceTimersByTimeAsync(0);
    expect(view.writeText.mock.calls).toEqual([["old secret"], ["new secret"]]);
    expect(view.visibleLabel().textContent).toBe("Copied");
    denyFirst(new Error("Clipboard denied"));
    await vi.advanceTimersByTimeAsync(0);
    expect(legacy).not.toHaveBeenCalled();
    expect(view.visibleLabel().textContent).toBe("Copied");
    expect(JSON.stringify(view.emit.mock.calls)).not.toContain("secret");
  });
});
