import { runInNewContext } from "node:vm";
import { describe, expect, it, vi } from "vitest";
import { group } from "../src/public/leadgen/dynamic/l4/button-action";
import { L4_KEYS } from "../src/public/leadgen/dynamic/l4/shared/types";
import { LG_DYN_PACKS } from "../src/public/leadgen/dynamic/packs.generated";
import { miniDocument, type MiniNode } from "./helpers/mini-dom";

const links = { ios: "https://example.test/ios", android: "/android", other: "/download" };
const openLink = { do: "link", links, new_tab: true };

function storedNode(type: "GetApp" | "ContinueButton", action?: unknown) {
  return { type, question_id: type, props: action === undefined ? {} : { dyn: { [L4_KEYS.action]: action } } };
}

describe("Get the app uses the Button link action", () => {
  it("registers the option on GetApp", () => {
    expect(group.forTypes).toContain("GetApp");
  });

  it.each([
    ["all three links in a new tab", openLink],
    ["the fallback in the same tab", { do: "link", links: { other: "/download" }, new_tab: false }],
    ["an omitted tab choice", { do: "link", links: { other: "/download" } }],
  ] as const)("publishes %s exactly as authored", (_name, action) => {
    const getApp = storedNode("GetApp", action);
    const button = storedNode("ContinueButton", action);
    expect(group.validate(action, getApp)).toEqual([]);
    expect(group.validate(action, button)).toEqual([]);
    expect(group.project(action, getApp)).toStrictEqual(action);
    expect(group.project(action, getApp)).toStrictEqual(group.project(action, button));
  });

  it.each([
    ["missing links", { do: "link" }, "links.other", "Enter the link to open on other devices."],
    ["missing fallback", { do: "link", links: { ios: links.ios } }, "links.other",
      "Enter an HTTPS address or a site path starting with a single slash."],
    ["HTTP link", { ...openLink, links: { ...links, android: "http://example.test/app" } }, "links.android",
      "Enter an HTTPS address or a site path starting with a single slash."],
    ["invalid tab choice", { ...openLink, new_tab: "true" }, "new_tab", "Choose whether to turn this option on or off."],
  ] as const)("reports the Button's error for %s", (_name, action, path, message) => {
    const getApp = storedNode("GetApp", action);
    const issues = group.validate(action, getApp);
    expect(issues).toStrictEqual([{ path, code: "invalid_button_action", message }]);
    expect(issues).toStrictEqual(group.validate(action, storedNode("ContinueButton", action)));
    expect(group.project(action, getApp)).toBeUndefined();
  });

  it.each([
    ["copy", { do: "copy", copy: { text: "Example" } }, "do"],
    ["go to a screen", { do: "go_to", screen: "next" }, "do"],
    ["then go to a screen", { ...openLink, then_screen: "next" }, "then_screen"],
    ["a button icon", { ...openLink, icon: { name: "apple", place: "left" } }, "icon"],
  ] as const)("keeps %s exclusive to the Button", (_name, action, path) => {
    const getApp = storedNode("GetApp", action);
    const button = storedNode("ContinueButton", action);
    const message = path === "do"
      ? "The Get the app part can only open a link."
      : "This setting does not apply to this button action.";
    expect(group.validate(action, getApp)).toStrictEqual([{ path, code: "invalid_button_action", message }]);
    expect(group.project(action, getApp)).toBeUndefined();
    expect(group.validate(action, button)).toEqual([]);
    expect(group.project(action, button)).toStrictEqual(group.project(action, {}));
  });

  it("preserves the existing result for a ContinueButton with no action", () => {
    const button = storedNode("ContinueButton");
    expect(group.validate(undefined, button)).toStrictEqual(group.validate(undefined, {}));
    expect(group.project(undefined, button)).toStrictEqual(group.project(undefined, {}));
  });
});

it("leaves the store link tap to GetApp and handles the adjacent ContinueButton once", () => {
  const document = miniDocument(`<section>
    <div data-lg-dyn-id="GetApp" data-lg-continue><a href="/download">App Store</a></div>
    <button data-question-id="ContinueButton" data-lg-continue>Download</button>
  </section>`);
  const section = document.querySelector("section")!;
  const store = section.querySelector("[data-lg-dyn-id]")!;
  const button = section.querySelector("button")!;
  const storeAttrs = new Map(store.attrs);
  const sectionConfig = { section_public_id: "download" };
  const register = vi.fn<(lane: string, hooks: {
    decorateSection(section: typeof sectionConfig, host: MiniNode): void;
    decorateComponent(component: unknown, host: MiniNode): void;
  }) => void>();
  const emit = vi.fn();
  const open = vi.fn();
  runInNewContext(LG_DYN_PACKS.l4!.js, {
    document, navigator: { userAgent: "iPhone", platform: "iPhone", maxTouchPoints: 5 },
    window: { __LG_DYN__: { register, emit }, open },
  });
  const hooks = register.mock.calls[0]![1];
  hooks.decorateSection(sectionConfig, section);
  for (const [type, host] of [["GetApp", store], ["ContinueButton", button]] as const) {
    const node = storedNode(type, openLink);
    const action = group.project(openLink, node);
    hooks.decorateComponent({ type, question_id: node.question_id, props: {}, dyn: { [L4_KEYS.action]: action } }, host);
  }

  expect(store.attrs).toEqual(storeAttrs);
  expect(store.listeners.size).toBe(0);
  expect(store.querySelector("a")!.click().defaultPrevented).toBe(false);
  expect(emit).not.toHaveBeenCalled();
  expect(open).not.toHaveBeenCalled();

  expect(button.click().defaultPrevented).toBe(true);
  expect(emit.mock.calls).toEqual([
    ["app_link_opened", { platform: "ios", url: links.ios }],
    ["button_tapped", { section: "download", part: "ContinueButton", action: "link", label: "Download" }],
  ]);
  expect(open).toHaveBeenCalledExactlyOnceWith(links.ios, "_blank", "noopener");
});
