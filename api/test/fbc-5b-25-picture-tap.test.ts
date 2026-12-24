import { readFileSync } from "node:fs";
import { setImmediate as tick } from "node:timers/promises";
import { createContext, runInContext } from "node:vm";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { buildDynamicRuntime } from "../scripts/build-leadgen-runtime";
import { validateSectionContent, type LeadgenComponentNode } from "../src/public/leadgen/components/content-schema";
import { renderSectionComponents } from "../src/public/leadgen/components/presets";
import { projectSectionComponents, type LeadgenPublicConfig } from "../src/public/leadgen/config-dto";
import { defaultFunnelDesign } from "../src/public/leadgen/designs/default-funnel/tokens";
import * as l4 from "../src/public/leadgen/dynamic/l4";
import type { ButtonAction } from "../src/public/leadgen/dynamic/l4/shared/types";
import * as l7 from "../src/public/leadgen/dynamic/l7";
import { __resetDynamicRegistryForTests, packsFor, registerDynamicLanes, usesDynamic } from "../src/public/leadgen/dynamic/registry";
import { LEADGEN_RUNTIME_JS } from "../src/public/leadgen/runtime/engine-bundle.generated";
import { miniDocument, MiniNode } from "./helpers/mini-dom";

const alt = 'Map of "Oak & Pine"';
const links = { ios: "/ios-map", android: "/android-map", other: "/map" };
const link: ButtonAction = { do: "link", links, new_tab: true };
const popup: ButtonAction = { do: "popup_open", popup: "details" };
const next: ButtonAction = { do: "continue" };
const fixture = new URL("./fixtures/leadgen-legacy-pin/legacy-variant-preview.json", import.meta.url);
const { config: legacy } = JSON.parse(readFileSync(fixture, "utf8")) as { config: LeadgenPublicConfig };
let assets: Awaited<ReturnType<typeof buildDynamicRuntime>>;

beforeAll(async () => {
  __resetDynamicRegistryForTests();
  registerDynamicLanes([l4, l7]);
  assets = await buildDynamicRuntime(); // Exercise the edited pack sources in memory.
});
afterAll(__resetDynamicRegistryForTests);

function picture(action?: ButtonAction, hasMedia = true): LeadgenComponentNode {
  return { type: "ImageBlock", question_id: "map", props: {
    alt, ...(hasMedia && { logoMediaId: "pictures/map.jpg" }), ...(action && { dyn: { button_action: action } }),
  } };
}

function configFor(parts: LeadgenComponentNode[], withPopup = false): LeadgenPublicConfig {
  const ids = withPopup ? ["gallery", "next", "details"] : ["gallery", "next"];
  return { ...legacy, sections: ids.map((id, index) => ({
    ...legacy.sections[0]!, section_public_id: id, section_index: index,
    components: index === 0 ? projectSectionComponents(parts) : [],
    ...(id === "details" && { display_mode: "popup" }),
  })) };
}

// Boot the same preview engine the Studio uses. Only the browser APIs at the
// edge (location, tabs and emitted events) are observed by the test.
async function visit(parts: LeadgenComponentNode[], userAgent = "desktop", withPopup = false) {
  const config = configFor(parts, withPopup);
  const markup = config.sections.map(({ section_index: i, section_public_id: id }) =>
    `<section data-lg-section data-lg-index="${i}" data-lg-section-id="${id}"${i ? " hidden" : ""}>` +
    renderSectionComponents(i ? [] : parts, defaultFunnelDesign) + "</section>").join("");
  const document = Object.assign(miniDocument(`<html><head></head><body><main id="lg-funnel-root" data-lg-preview="1">${markup}</main>
    <script id="lg-config" type="application/json">${JSON.stringify(config)}</script></body></html>`), {
    createComment: () => new MiniNode("#comment", 8),
  });
  document.readyState = "loading";
  for (const el of document.root.all()) Object.assign(el, { ownerDocument: document, dataset: {}, type: el.getAttribute("type") });
  // L7 moves the real section to the dialog and leaves a comment in its place.
  const root = document.getElementById("lg-funnel-root")!;
  Object.assign(root, { replaceChild(child: MiniNode, old: MiniNode) {
    const index = root.childNodes.indexOf(old);
    root.removeChild(old);
    root.childNodes.splice(index, 0, child);
    child.parentNode = root;
    return old;
  } });
  const open = vi.fn(), assign = vi.fn();
  const window = { open, __LG_ENGINE__: undefined as { getState(): { section_index: number; back_stack: number[] } } | undefined };
  const dispatchEvent = vi.fn<(event: CustomEvent) => void>();
  const beacon = vi.fn<(event: { event_type: string }) => void>();
  const warn = vi.fn();
  const sandbox = createContext({
    window, document, location: Object.assign(new URL("https://preview.test/"), { assign }),
    navigator: { userAgent, platform: "", maxTouchPoints: 0 }, getComputedStyle: () => ({ getPropertyValue: () => "" }),
    Element: MiniNode, HTMLElement: MiniNode, HTMLInputElement: MiniNode, CSS: { escape: String },
    Event, CustomEvent, URLSearchParams, addEventListener: vi.fn(), dispatchEvent, __lgOnEvent: beacon,
    setTimeout: vi.fn(), clearTimeout: vi.fn(), console: { ...console, warn },
  });
  const packs = packsFor(config);
  runInContext(usesDynamic(config) ? assets.engine.js : LEADGEN_RUNTIME_JS, sandbox);
  for (const name of [...packs.first, ...packs.later]) runInContext(assets.packs[name]!.js, sandbox);
  document.root.fire("DOMContentLoaded");
  await tick();
  expect(root.getAttribute("data-lg-ready")).toBe("1");
  expect(warn).not.toHaveBeenCalled();
  return {
    find: (selector: string) => document.querySelector(selector)!, open, assign,
    moments: () => dispatchEvent.mock.calls.map(([event]) => [event.type, event.detail]),
    beacons: () => beacon.mock.calls.map(([event]) => event.event_type),
    state: () => window.__LG_ENGINE__!.getState(),
  };
}

const tapped = (action: ButtonAction["do"]) => ["button_tapped", { section: "gallery", part: "map", action, label: alt }];

it.each([link, popup, next])("validates and projects the Button's $do action on a Picture and selects l4", action => {
  const node = picture(action);
  expect(validateSectionContent({ components: [node] }).errors).toEqual([]);
  const config = configFor([node]);
  expect(config.sections[0]!.components[0]!.dyn).toEqual({ button_action: action });
  expect(packsFor(config)).toEqual({ first: ["l4"], later: [] });
});

it("refuses all other Button actions on a Picture at the do field", () => {
  const buttonOnly: ButtonAction[] = [
    { do: "go_to", screen: "next" }, { do: "skip" }, { do: "copy", copy: { text: "Map" } },
    { do: "popup_close" }, { do: "price_list", list: "plans" }, { do: "scroll", part: "map" },
  ];
  for (const action of buttonOnly) {
    const node = picture(action);
    expect(validateSectionContent({ components: [node] }).errors).toContainEqual(expect.objectContaining({
      path: "components[0].props.dyn.button_action.do", code: "invalid_button_action",
    }));
    expect(projectSectionComponents([node])[0]!.dyn).toBeUndefined();
  }
});

it.each([
  ["iPhone", true, "ios", links.ios], ["Android", false, "android", links.android], ["desktop", false, "other", links.other],
] as const)("opens the %s link in the chosen tab and emits both Button moments once", async (ua, new_tab, platform, url) => {
  const node = picture({ ...link, new_tab });
  const page = await visit([node], ua);
  const host = page.find('[data-question-id="map"]');
  const original = miniDocument(renderSectionComponents([picture()], defaultFunnelDesign)).querySelector(".lg-image-block")!;
  expect(host.innerHTML).toBe(original.innerHTML);
  expect(host.querySelector("img")!.getAttribute("alt")).toBe(alt);
  expect(host.getAttribute("role")).toBe("button");
  expect(host.getAttribute("tabindex")).toBe("0");
  expect(host.style.cursor).toBe("pointer");
  const image = host.querySelector("img")!;
  if (ua !== "desktop") {
    image.fire("touchstart");
    image.fire("touchend");
  }
  image.click(); // The browser's activation click also follows a touch tap.
  expect(page.moments()).toEqual([["app_link_opened", { platform, url }], tapped("link")]);
  expect(page.open.mock.calls).toEqual(new_tab ? [[url, "_blank", "noopener"]] : []);
  expect(page.assign.mock.calls).toEqual(new_tab ? [] : [[url]]);
  expect(page.state().section_index).toBe(0);
});

it.each(["Enter", " "])("opens the picked pop-up through L7 with key %j", async key => {
  const page = await visit([picture(popup)], "desktop", true);
  const host = page.find(".lg-image-block"), details = page.find('[data-lg-section-id="details"]');
  expect(details.hidden).toBe(true);
  expect(host.fire("keydown", { key: "ArrowRight" }).defaultPrevented).toBe(false);
  expect(page.moments()).toEqual([]);
  expect(host.fire("keydown", { key }).defaultPrevented).toBe(true);
  host.fire("keyup", { key });
  expect(details.parentNode).toBe(page.find('[role="dialog"][data-lg-dyn-popup-open]'));
  expect(details.hidden).toBe(false);
  expect(page.moments()).toEqual([tapped("popup_open"), ["popup_shown", { popup: "details", source: "button", rule: undefined }]]);
});

it("sends the Picture through engine Continue, including validation and the normal navigation events", async () => {
  const question: LeadgenComponentNode = { type: "FreeTextQuestion", question_id: "name", internal_field: "first_name", required: true, props: {} };
  const page = await visit([question, picture(next)]);
  const host = page.find(".lg-image-block"), input = page.find("input[data-lg-field]");
  host.querySelector("img")!.click();
  expect(page.state()).toMatchObject({ section_index: 0, back_stack: [] });
  expect(page.find('[data-lg-error-for="first_name"]').textContent).toBe("This field is required.");
  expect(input.getAttribute("aria-invalid")).toBe("true");
  expect(page.moments()).toEqual([tapped("continue")]);
  input.value = "Ada";
  input.fire("input");
  host.fire("keydown", { key: "Enter" });
  host.fire("keyup", { key: "Enter" });
  expect(page.state()).toMatchObject({ section_index: 1, back_stack: [0] });
  expect(page.moments()).toEqual([tapped("continue"), tapped("continue")]);
  expect(page.beacons().filter(name => ["continue_click", "validation_error", "section_continue"].includes(name)))
    .toEqual(["continue_click", "validation_error", "continue_click", "section_continue"]);
});

it("keeps Nothing on the classic runtime and leaves unconfigured Pictures and a neighbouring Continue untouched; an empty Picture isn't on the page", async () => {
  const plain = picture();
  const button: LeadgenComponentNode = { type: "ContinueButton", question_id: "next-button", props: { label: "Continue", dyn: { button_action: next } } };
  const config = configFor([plain, button]);
  expect(config.sections[0]!.components.every(part => part.dyn === undefined)).toBe(true);
  expect(usesDynamic(config)).toBe(false);
  expect(packsFor(config)).toEqual({ first: [], later: [] });
  const parts = [plain, button];
  const initial = miniDocument(renderSectionComponents(parts, defaultFunnelDesign));
  // O28: a visitor sees nothing where no picture is chosen, so there is nothing to tap either.
  const empty = { ...picture(link, false), question_id: "empty" };
  expect(renderSectionComponents([plain, empty, button], defaultFunnelDesign)).toBe(renderSectionComponents(parts, defaultFunnelDesign));
  const page = await visit([plain, empty, button]);
  for (const part of parts) {
    const selector = `[data-question-id="${part.question_id}"]`;
    const host = page.find(selector), original = initial.querySelector(selector)!;
    expect(host.attrs).toEqual(original.attrs);
    expect(host.innerHTML).toBe(original.innerHTML);
    expect(host.style.cursor).toBeUndefined();
    expect(host.listeners.size).toBe(0);
    if (part !== button) {
      host.click();
      host.fire("keydown", { key: " " });
    }
  }
  expect(page.moments()).toEqual([]);
  expect(page.open).not.toHaveBeenCalled();
  expect(page.state().section_index).toBe(0);
  page.find(".lg-btn-label").click();
  expect(page.state()).toMatchObject({ section_index: 1, back_stack: [0] });
  expect(page.moments()).toEqual([]);
});
