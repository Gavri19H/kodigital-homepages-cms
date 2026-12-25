import { runInNewContext } from "node:vm";
import { describe, expect, it, vi } from "vitest";
import { validateSectionContent } from "../src/public/leadgen/components/content-schema";
import { leadgenIconSvg } from "../src/public/leadgen/components/icons.generated";
import { renderContinueButton } from "../src/public/leadgen/components/presets";
import { parseSectionComponents, projectSectionComponents } from "../src/public/leadgen/config-dto";
import { defaultFunnelDesign } from "../src/public/leadgen/designs/default-funnel/tokens";
import { group } from "../src/public/leadgen/dynamic/l4/button-action";
import { BUTTON_DOS, L4_KEYS, type ButtonAction, type ButtonDo } from "../src/public/leadgen/dynamic/l4/shared/types";
import { LG_DYN_PACKS } from "../src/public/leadgen/dynamic/packs.generated";
import { ACTION_APPLY_PRICE_LIST, ACTION_CLOSE_POPUP, ACTION_OPEN_POPUP } from "../src/public/leadgen/dynamic/shared/actions";
import { miniDocument, parseHtml, type MiniNode } from "./helpers/mini-dom";

const valid: Record<ButtonDo, ButtonAction> = {
  continue: { do: "continue" },
  go_to: { do: "go_to", screen: "screen-D_4" },
  skip: { do: "skip" },
  link: {
    do: "link", links: { other: "/welcome", ios: "https://example.com/ios", android: "/android" }, new_tab: true,
  },
  copy: {
    do: "copy", copy: { text: "Email {{v:a}}", spans: { a: { var: "answer:email" } } },
    copied_label: "Copied", hide_when_empty: false,
  },
  popup_open: { do: "popup_open", popup: "exit-sheet" },
  popup_close: { do: "popup_close" },
  price_list: { do: "price_list", list: "winter_exit", close_popup: false },
  scroll: { do: "scroll", part: "q_plans" },
};

function buttonNode(action: unknown, label = "Continue") {
  return { type: "ContinueButton" as const, question_id: "button1", props: { label, dyn: { [L4_KEYS.action]: action } } };
}

describe("button action validation and publication", () => {
  it.each(BUTTON_DOS)("accepts %s and publishes it only when needed", name => {
    const action = valid[name];
    expect(group.validate(action, {})).toEqual([]);
    expect(group.project(action, {})).toEqual(name === "continue" ? undefined : action);
  });

  const invalid: [string, unknown, string][] = [
    ["a missing action", null, ""],
    ["an unknown action", { do: "redirect" }, "do"],
    ["a missing screen", { do: "go_to" }, "screen"],
    ["an invalid screen id", { do: "go_to", screen: "screen/a" }, "screen"],
    ["a missing pop-up", { do: "popup_open" }, "popup"],
    ["a long pop-up id", { do: "popup_open", popup: "a".repeat(65) }, "popup"],
    ["a missing price list", { do: "price_list" }, "list"],
    ["a list with spaces", { do: "price_list", list: "sale price" }, "list"],
    ["missing links.other", { do: "link", links: { ios: "/app" } }, "links.other"],
    ["a javascript URL", { do: "link", links: { other: "javascript:void(0)" } }, "links.other"],
    ["a protocol-relative iOS URL", { do: "link", links: { other: "/", ios: "//host" } }, "links.ios"],
    ["an HTTP Android URL", { do: "link", links: { other: "/", android: "http://example.com/" } }, "links.android"],
    ["a backslash in a site path", { do: "link", links: { other: "/\\host" } }, "links.other"],
    ["an HTTPS URL without a host", { do: "link", links: { other: "https://" } }, "links.other"],
    ["a non-boolean new tab choice", { ...valid.link, new_tab: "true" }, "new_tab"],
    ["empty copy text", { do: "copy", copy: { text: "" } }, "copy.text"],
    ["long copy text", { do: "copy", copy: { text: "a".repeat(501) } }, "copy.text"],
    ["a missing second span", {
      do: "copy", copy: { text: "{{v:a}} {{v:b}}", spans: { a: { var: "ready:name" } } },
    }, "copy.spans.b"],
    ["a span with an unqualified name", {
      do: "copy", copy: { text: "{{v:a}}", spans: { a: { var: "email" } } },
    }, "copy.spans.a.var"],
    ["an inherited span", { do: "copy", copy: { text: "{{v:constructor}}" } }, "copy.spans.constructor"],
    ["a long copied label", { ...valid.copy, copied_label: "a".repeat(41) }, "copied_label"],
    ["a non-boolean hide choice", { ...valid.copy, hide_when_empty: 0 }, "hide_when_empty"],
    ["a non-boolean close choice", { ...valid.price_list, close_popup: null }, "close_popup"],
    ["an unknown icon", { do: "skip", icon: { name: "missing", place: "right" } }, "icon.name"],
    ["the none sentinel", { do: "skip", icon: { name: "none", place: "left" } }, "icon.name"],
    ["an inherited icon name", { do: "skip", icon: { name: "constructor", place: "left" } }, "icon.name"],
    ["an invalid icon side", { do: "skip", icon: { name: "copy", place: "top" } }, "icon.place"],
    ["another action's field", { do: "skip", list: "exit" }, "list"],
    ["a stray device link", { do: "link", links: { other: "/", desktop: "/" } }, "links.desktop"],
    ["authored SVG markup", { do: "skip", icon_svg: "<svg/>" }, "icon_svg"],
  ];
  it.each(invalid)("rejects %s and omits it from the public config", (_name, value, path) => {
    expect(group.validate(value, {})).toContainEqual(expect.objectContaining({ path, message: expect.any(String) }));
    expect(group.project(value, {})).toBeUndefined();
  });

  it("accepts the maximum id, copy text and copied label lengths", () => {
    expect(group.validate({ do: "go_to", screen: "a".repeat(64) }, {})).toEqual([]);
    expect(group.validate({ do: "copy", copy: { text: "a".repeat(500) }, copied_label: "a".repeat(40) }, {})).toEqual([]);
  });

  it.each(["apple", "google-play", "copy"])("resolves %s as a 20 px, single-path icon in the button color", name => {
    const value = { do: "skip", icon: { name, place: "right" } };
    expect(group.validate(value, {})).toEqual([]);
    const projected = group.project(value, {}) as { icon_svg: string };
    expect(projected).toEqual({ do: "skip", icon_place: "right", icon_svg: expect.stringContaining("<svg") });
    const svg = parseHtml(projected.icon_svg).querySelector("svg")!;
    expect([svg.getAttribute("width"), svg.getAttribute("height"), svg.getAttribute("viewBox"), svg.getAttribute("fill")])
      .toEqual(["20", "20", "0 0 24 24", "currentColor"]);
    expect(svg.children.map(child => child.tagName)).toEqual(["PATH"]);
  });

  it("round-trips the registered option through section validation and public projection", () => {
    const action = { do: "continue", icon: { name: "check", place: "left" } };
    const node = buttonNode(action, "Next screen");
    const components = parseSectionComponents(JSON.stringify({ components: [node] }));
    expect(validateSectionContent({ components }).errors).toEqual([]);
    const svg = leadgenIconSvg("check", 20);
    expect(svg).toContain("<svg");
    expect(projectSectionComponents(components)).toStrictEqual([{
      type: node.type, question_id: node.question_id, props: { label: "Next screen" },
      dyn: { button_action: { do: "continue", icon_svg: svg, icon_place: "left" } },
    }]);
    expect(components[0]?.props).toEqual(node.props);

    const plain = [buttonNode(valid.continue)];
    expect(projectSectionComponents(plain)[0]).not.toHaveProperty("dyn");
    const broken = [buttonNode({ do: "popup_open" })];
    expect(validateSectionContent({ components: broken }).errors).toMatchObject([{
      path: "components[0].props.dyn.button_action.popup",
    }]);
    expect(projectSectionComponents(broken)[0]).not.toHaveProperty("dyn");
  });
});

interface PackHooks {
  boot(engine: unknown): void;
  decorateSection(section: unknown, el: MiniNode): void;
  decorateComponent(comp: unknown, el: MiniNode): void;
  beforeNext(index: number): false | void;
}

function mount(action: ButtonAction, options: {
  owner?: number; current?: number; label?: string; textOnly?: boolean; withoutActions?: boolean;
  samePage?: number[]; extraInput?: string; hiddenTarget?: number;
} = {}) {
  const sections = [
    { section_public_id: "date" }, { section_public_id: "exit-sheet", display_mode: "popup" },
    { section_public_id: "hidden-by-rule" }, { section_public_id: "screen-D_4" },
  ];
  const owner = options.owner ?? 0;
  let current = options.current ?? 0;
  const label = options.label ?? "Continue";
  const node = buttonNode(action, label);
  const markup = sections.map((_, i) => {
    const button = i === owner ? renderContinueButton(node, defaultFunnelDesign) : "";
    const hidden = i === current || options.samePage?.includes(i) ? "" : " hidden";
    return `<section${hidden}><input type="date" data-lg-input value="2031-04-23"><input data-lg-input value="typed">${i === owner ? options.extraInput ?? "" : ""}${button}</section>`;
  }).join("");
  const document = miniDocument(`<head></head><main>${markup}</main>`);
  const els = document.querySelectorAll("section");
  for (const el of els) Object.assign(el, { ownerDocument: document });
  const button = document.querySelector("button")!;
  if (options.textOnly) button.textContent = label;
  const labelEl = button.querySelector(".lg-btn-label");
  const insertIcon = vi.fn();
  Object.assign(labelEl ?? button, { insertAdjacentHTML: insertIcon });
  const inputEvents: [string, boolean, string][] = [];
  for (const input of document.querySelectorAll("[data-lg-input]")) {
    Object.assign(input, { type: input.getAttribute("type") ?? "text", dispatchEvent(event: Event) {
      inputEvents.push([event.type, event.bubbles, input.value]);
      if (event.bubbles) input.fire(event.type);
      return true;
    } });
  }
  const rootClick = vi.fn();
  document.addEventListener("click", rootClick);

  const engine = {
    config: { sections }, answers: () => ({}), current: () => current, sectionEl: (i: number) => els[i],
    goTo: vi.fn((i: number) => { if (sections[i] && i !== 2 && i !== options.hiddenTarget) current = i; }),
    next: vi.fn(() => { if (hooks.beforeNext(current) !== false) current++; }),
  };
  const actions = { [ACTION_OPEN_POPUP]: vi.fn(), [ACTION_CLOSE_POPUP]: vi.fn(), [ACTION_APPLY_PRICE_LIST]: vi.fn() };
  const emit = vi.fn();
  const register = vi.fn<(lane: string, hooks: PackHooks) => void>();
  const runtime = { register, emit, actions: options.withoutActions ? {} : actions };
  runInNewContext(LG_DYN_PACKS.l4!.js, { window: { __LG_DYN__: runtime }, document, Event });
  expect(register).toHaveBeenCalledExactlyOnceWith("l4", expect.any(Object));
  const hooks = register.mock.calls[0]![1];
  hooks.boot(engine);
  const comp = projectSectionComponents([node])[0]!;
  sections.forEach((section, i) => {
    hooks.decorateSection(section, els[i]!);
    if (i === owner && comp.dyn) hooks.decorateComponent(comp, button);
  });

  function tap() {
    expect(button.hasAttribute("data-lg-continue")).toBe(false);
    expect(button.getAttribute("type")).toBe("button");
    const before = emit.mock.calls.length;
    expect((labelEl ?? button).click().defaultPrevented).toBe(true);
    expect(rootClick).not.toHaveBeenCalled();
    expect(emit.mock.calls.slice(before)).toEqual([["button_tapped", {
      section: sections[owner]!.section_public_id, part: node.question_id, action: action.do, label,
    }]]);
  }
  return { actions, button, els, engine, inputEvents, insertIcon, rootClick, tap };
}

describe("generated L4 button pack", () => {
  it("jumps to the selected screen", () => {
    const { engine, tap } = mount(valid.go_to);
    tap();
    expect(engine.goTo).toHaveBeenCalledExactlyOnceWith(3);
    expect(engine.current()).toBe(3);
    expect(engine.next).toHaveBeenCalledTimes(1);
  });

  it.each(["hidden-by-rule", "date", "exit-sheet", "removed"])("shows that %s is unavailable and stays on the current screen", screen => {
    const { els, engine, tap } = mount({ do: "go_to", screen });
    tap();
    expect(engine.current()).toBe(0);
    expect(els[0]!.querySelector('[role="alert"]')?.textContent).toBe("That screen is unavailable.");
  });

  it("clears the current screen's inputs and skips past a pop-up and a rule-hidden screen", () => {
    const { els, engine, inputEvents, tap } = mount(valid.skip, { label: "Skip this question" });
    tap();
    expect(inputEvents).toEqual([["input", true, ""], ["change", true, ""], ["input", true, ""], ["change", true, ""]]);
    expect(els[0]!.querySelectorAll("input").map(input => input.value)).toEqual(["", ""]);
    expect(els[3]!.querySelector("input")!.value).toBe("2031-04-23");
    expect(engine.goTo.mock.calls).toEqual([[2], [3]]);
    expect(engine.current()).toBe(3);
    expect(engine.next).not.toHaveBeenCalled();
  });

  it("restores the final screen's answers when next marks a field invalid", () => {
    const { els, engine, inputEvents, tap } = mount(valid.skip, { current: 3, owner: 3 });
    engine.next.mockImplementationOnce(() => {
      els[3]!.querySelector("input")!.setAttribute("aria-invalid", "true");
    });
    tap();
    expect(engine.goTo).not.toHaveBeenCalled();
    expect(engine.next).toHaveBeenCalledExactlyOnceWith();
    expect(inputEvents.map(event => event[2])).toEqual(["", "", "", "", "2031-04-23", "2031-04-23", "typed", "typed"]);
    expect(els[3]!.querySelectorAll("input").map(input => input.value)).toEqual(["2031-04-23", "typed"]);
    expect(els[3]!.querySelector('[role="alert"]')?.textContent).toBe("There isn't another screen to skip to.");
  });

  // Skip (c72a68f55): with no later screen Skip finishes as Continue does.
  it("finishes as Continue does when every remaining section is a pop-up or unavailable by rule", () => {
    const { els, engine, inputEvents, tap } = mount(valid.skip, { hiddenTarget: 3 });
    tap();
    expect(engine.current()).toBe(1); // where this engine's next() goes
    expect(els[0]!.querySelectorAll("input").map(input => input.value)).toEqual(["", ""]);
    expect(inputEvents.map(event => event[2])).toEqual(["", "", "", ""]);
    expect(engine.next).toHaveBeenCalledExactlyOnceWith();
  });

  it("skips past the current page's shown sibling without recording a range midpoint", () => {
    const { els, engine, inputEvents, tap } = mount(valid.skip, {
      samePage: [2], extraInput: '<input type="range" data-lg-input value="20">',
    });
    const slider = els[0]!.querySelector('[type="range"]')!;
    let sliderValue = slider.value;
    Object.defineProperty(slider, "value", {
      get: () => sliderValue,
      set: (value: string) => { sliderValue = value === "" ? "50" : value; },
    });
    tap();
    expect(engine.goTo.mock.calls).toEqual([[3]]);
    expect(engine.current()).toBe(3);
    expect(slider.value).toBe("20");
    expect(inputEvents.map(event => event[2])).toEqual(Array(8).fill(""));
    expect(els[2]!.querySelector("input")!.value).toBe("");
  });

  it("opens the chosen pop-up and emits one moment on each tap", () => {
    const { actions, tap } = mount(valid.popup_open);
    tap();
    tap();
    expect(actions[ACTION_OPEN_POPUP].mock.calls).toEqual(Array(2).fill([{ section: "exit-sheet", via: "button" }]));
  });

  it("closes the open pop-up from the button inside it", () => {
    const { actions, tap } = mount(valid.popup_close, { owner: 1, label: "No thanks" });
    tap();
    expect(actions[ACTION_CLOSE_POPUP]).toHaveBeenCalledExactlyOnceWith({});
  });

  it("applies the exit price list before closing the sheet", () => {
    const { actions, tap } = mount({ do: "price_list", list: "winter_exit" }, { owner: 1, label: "Claim my discount" });
    tap();
    expect(actions[ACTION_APPLY_PRICE_LIST]).toHaveBeenCalledExactlyOnceWith({ list: "winter_exit" });
    expect(actions[ACTION_CLOSE_POPUP]).toHaveBeenCalledExactlyOnceWith({});
    expect(actions[ACTION_APPLY_PRICE_LIST]).toHaveBeenCalledBefore(actions[ACTION_CLOSE_POPUP]);
  });

  it("keeps the sheet open when closing is disabled", () => {
    const { actions, tap } = mount(valid.price_list, { owner: 1 });
    tap();
    expect(actions[ACTION_APPLY_PRICE_LIST]).toHaveBeenCalledExactlyOnceWith({ list: "winter_exit" });
    expect(actions[ACTION_CLOSE_POPUP]).not.toHaveBeenCalled();
  });

  it.each(["popup_open", "popup_close", "price_list"] as const)("handles %s when its partner pack is absent", name => {
    mount(valid[name], { withoutActions: true }).tap();
  });

  it.each([
    ["left", false, "beforebegin"], ["right", false, "afterend"],
    ["left", true, "afterbegin"], ["right", true, "beforeend"],
  ] as const)("places a %s icon with a text-only label of %s and preserves Continue", (place, textOnly, position) => {
    const { button, insertIcon, rootClick } = mount({ do: "continue", icon: { name: "check", place } }, { textOnly });
    expect(insertIcon).toHaveBeenCalledExactlyOnceWith(position,
      `<span class="lg-l4-icon" aria-hidden="true">${leadgenIconSvg("check", 20)}</span>`);
    expect(button.hasAttribute("data-lg-continue")).toBe(true);
    expect(button.getAttribute("type")).toBe("submit");
    expect(button.click().defaultPrevented).toBe(false);
    expect(rootClick).toHaveBeenCalledTimes(1);
  });

  it.each(["link", "copy"] as const)("releases %s from the engine's Continue handling", name => {
    const { button } = mount(valid[name]);
    expect(button.hasAttribute("data-lg-continue")).toBe(false);
    expect(button.getAttribute("type")).toBe("button");
  });
});
