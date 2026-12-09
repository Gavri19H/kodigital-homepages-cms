import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { dynLibraryTiles } from "../src/admin/leadgen/dynamic/slots";
import { validateSectionContent } from "../src/public/leadgen/components/content-schema";
import { renderSectionComponents } from "../src/public/leadgen/components/presets";
import { parseSectionComponents, projectSectionComponents, type LeadgenPublicConfig } from "../src/public/leadgen/config-dto";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { SLIDE_TIMES } from "../src/public/leadgen/dynamic/l3/options";
import { __resetDynamicRegistryForTests, dynComponents, packsFor, usesDynamic } from "../src/public/leadgen/dynamic/registry";
import { EVENT_SLIDES_FINISHED } from "../src/public/leadgen/dynamic/shared/actions";
import { miniDocument, MiniNode } from "./helpers/mini-dom";

const slides = [
  { text: "First <frame> & caption", picture: "photos/first.png", time: 0.6 },
  { text: "Hello {{v:who}}", time: 1.6 },
  { text: "Last frame", time: 0.4 },
];
const vars = { spans: { who: { var: "answer:nickname", fallback: "visitor" } } };
const question = {
  type: "FreeTextQuestion", question_id: "name", question_key: "nickname", internal_field: "visitor_name",
  answer_type: "string", required: false, props: { label: "Name" },
};
const story = (props: Record<string, unknown>) => ({ type: "Story", question_id: "story_one", props });
const errors = (props: Record<string, unknown>) => validateSectionContent({ components: [story(props)] }).errors;

function publish(parts: object[]) {
  const stored = JSON.stringify({ components: parts });
  const nodes = parseSectionComponents(stored);
  const components = projectSectionComponents(nodes);
  const markup = renderSectionComponents(nodes, getFunnelDesign());
  const config = { sections: [{ section_public_id: "test_screen", components }] } as LeadgenPublicConfig;
  return { components, config, markup };
}

beforeEach(() => {
  vi.stubGlobal("__LG_DYN_LANES_OFF__", false);
  __resetDynamicRegistryForTests();
  ensureDynamicRegistered();
});
afterEach(() => {
  __resetDynamicRegistryForTests();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it("adds a searchable Story slides tile that seeds two usable three-second slides", () => {
  const tile = dynLibraryTiles().find(item => item.defaultType === "Story");
  expect(tile).toMatchObject({
    lane: "story", label: "Story slides", dataName: "slides auto advancing journey story slideshow photos captions",
    defaultProps: { slides: [{ text: expect.any(String), time: 3 }, { text: expect.any(String), time: 3 }] },
  });
  expect(errors(tile!.defaultProps!)).toEqual([]);
  expect(publish([story(tile!.defaultProps!)]).components[0]?.dyn).toEqual({ show_as: { mode: "slides", times: [3, 3] } });
  expect(dynComponents().find(part => part.type === "Story")?.packs).toEqual(["l1", "story", "l3-containers"]);
});

it("validates, projects and serves the stored rows in order as direct children in the theme's text colour", () => {
  const props = { slides, dyn: { vars } };
  expect(errors(props)).toEqual([]);
  const { components, config, markup } = publish([story(props)]);
  expect(components[0]).toMatchObject({ type: "Story", dyn_id: "story_one", dyn: { vars } });
  expect(components[0]?.props).toEqual({ slides });
  const host = miniDocument(markup).querySelector('[data-lg-dyn="Story"]')!;
  expect(host.children).toHaveLength(3);
  expect(host.children[0]?.querySelector("img")?.getAttribute("src")).toBe("/media/photos/first.png");
  expect(host.children[0]?.textContent).toBe(slides[0]!.text);
  expect(host.children[0]?.querySelector("frame")).toBeNull();
  expect(host.children[1]?.querySelector("img")).toBeNull();
  expect(host.children[2]?.textContent).toBe(slides[2]!.text);
  expect(markup).toContain("--lg-dyn-role-text_primary");
  expect(markup).toContain("text-align:center");
  expect(usesDynamic(config)).toBe(true);
  expect(packsFor(config).first).toEqual(expect.arrayContaining(["l1", "story", "l3-containers"]));
});

it("accepts the deck's full time list, 1–50 rows, and up to 500 characters per caption", () => {
  const row = { text: "🌿".repeat(500), time: 3 };
  expect(errors({ slides: [row] })).toEqual([]);
  expect(errors({ slides: SLIDE_TIMES.map(time => ({ time, text: "Slide" })) })).toEqual([]);
  expect(errors({ slides: Array(50).fill(row) })).toEqual([]);
  for (const value of [undefined, {}, [], Array(51).fill(row)]) {
    expect(errors({ slides: value })).toContainEqual(expect.objectContaining({
      path: "components[0].props.slides", message: expect.stringMatching(/50/),
    }));
  }
});

it.each([
  ["text", { text: " \n " }], ["text", { text: "a".repeat(501) }], ["time", { time: 1.7 }],
  ["time", { time: "3" }], ["time", { time: 0 }], ["picture", { picture: null }],
  ["seconds", { seconds: 3 }], ["unexpected", { unexpected: true }],
] as const)("names slide 2 and its invalid %s field", (key, fields) => {
  const result = errors({ slides: [slides[0], { text: "Slide", time: 3, ...fields }] });
  expect(result).toContainEqual(expect.objectContaining({
    path: `components[0].props.slides[1].${key}`, message: expect.stringMatching(/slide 2/i),
  }));
});

it("rejects incomplete rows and reserves later Story settings for their own tasks", () => {
  const problems = errors({ slides: [null, {}], unknown: true });
  for (const [path, row] of [["slides[0]", 1], ["slides[1].text", 2], ["slides[1].time", 2]] as const) {
    expect(problems).toContainEqual(expect.objectContaining({
      path: "components[0].props." + path, message: expect.stringMatching(new RegExp("slide " + row, "i")),
    }));
  }
  for (const key of ["unknown", "look", "logo_photo_slides", "story_bars", "text_comes", "photo_motion", "visitor_can"]) {
    expect(errors({ slides, [key]: "unexpected" }).some(issue => issue.path === "components[0].props." + key)).toBe(true);
  }
});

it("uses the media-picker storage-key rule for every optional picture", () => {
  for (const picture of ["", "__pending__", "https://example.com/a", "/media/a", "folder//a", "folder/../a",
    "a/./b", "a\\b", "a?b", "a#b", " a.png", "a".repeat(301)]) {
    const props = { slides: [{ text: "Picture", time: 3, picture }] };
    expect(errors(props)).toContainEqual(expect.objectContaining({
      path: "components[0].props.slides[0].picture", message: expect.stringMatching(/slide 1/i),
    }));
    expect(miniDocument(publish([story(props)]).markup).querySelector("img")).toBeNull();
  }
});

it("keeps ordinary section validation, projected config and served HTML byte-identical", () => {
  const parts = [{ type: "TextBlock", question_id: "plain", props: { role: "body", text: "Plain text" } }];
  const enabled = publish(parts);
  const validation = validateSectionContent({ components: parts });
  expect(validation.ok).toBe(true);
  expect(usesDynamic(enabled.config)).toBe(false);
  expect(packsFor(enabled.config)).toEqual({ first: [], later: [] });
  __resetDynamicRegistryForTests();
  vi.stubGlobal("__LG_DYN_LANES_OFF__", true);
  expect(validateSectionContent({ components: parts })).toEqual(validation);
  const classic = publish(parts);
  expect(JSON.stringify(classic.components)).toBe(JSON.stringify(enabled.components));
  expect(classic.markup).toBe(enabled.markup);
});

// Add the browser primitives the production registry and slides deck use to the parsed served HTML.
function visitorDocument(markup: string) {
  const doc = miniDocument(`<html><head></head><body><section data-lg-section>${markup}</section></body></html>`);
  function equip(el: MiniNode) {
    const attr = (key: string) => "data-" + key.replace(/[A-Z]/g, letter => "-" + letter.toLowerCase());
    Object.defineProperties(el, {
      id: { get: () => el.getAttribute("id"), set: value => el.setAttribute("id", value) },
      parentElement: { get: () => el.parentNode?.nodeType === 1 ? el.parentNode : null },
      dataset: { value: new Proxy({}, {
        get: (_, name: string) => el.getAttribute(attr(name)) ?? undefined,
        set: (_, name: string, value: string) => { el.setAttribute(attr(name), value); return true; },
      }) },
    });
    return Object.assign(el, {
      toggleAttribute(name: string, on: boolean) {
        if (on) el.setAttribute(name, "");
        else el.removeAttribute(name);
        return on;
      },
      dispatchEvent(event: CustomEvent) {
        const detail = { type: event.type, detail: event.detail };
        return !el.fire(event.type, detail).defaultPrevented;
      },
    });
  }
  doc.root.all().forEach(equip);
  doc.createElement = tag => equip(new MiniNode(tag));
  return doc;
}

describe("the served Story on the real pack registry and L3 deck", () => {
  it.each(["Story first", "an earlier slides container"] as const)("plays the row times once with %s", async order => {
    const stack = {
      type: "Stack", question_id: "other_deck", props: { dyn: { show_as: { mode: "slides" } } },
      children: [{ type: "TextBlock", question_id: "other_text", props: { text: "Other slide" } }],
    };
    const parts = [question, ...(order === "Story first" ? [] : [stack]), story({ slides, dyn: { vars } })];
    expect(validateSectionContent({ components: parts }).errors).toEqual([]);
    const { config, markup } = publish(parts);
    const doc = visitorDocument(markup);
    const screen = doc.querySelector("section")!;
    const host = screen.querySelector('[data-lg-dyn="Story"]')!;
    const finished = vi.fn();
    host.addEventListener(EVENT_SLIDES_FINISHED, finished);
    vi.useFakeTimers();
    const events = new EventTarget();
    const browser = {
      setTimeout, clearTimeout,
      addEventListener: events.addEventListener.bind(events), dispatchEvent: events.dispatchEvent.bind(events),
      getComputedStyle: () => ({ direction: "ltr", getPropertyValue: () => "" }), matchMedia: () => ({ matches: false }),
    };
    vi.stubGlobal("window", browser);
    vi.stubGlobal("document", doc);
    vi.stubGlobal("CSS", { escape: (id: string) => id });
    vi.stubGlobal("Element", MiniNode);
    vi.stubGlobal("Node", { TEXT_NODE: 3 });
    vi.stubGlobal("MutationObserver", class { observe() {} disconnect() {} });
    vi.resetModules();
    await vi.importActual("../src/public/leadgen/dynamic/client/registry");
    for (const pack of packsFor(config).first) {
      if (pack === "l1") await vi.importActual("../src/public/leadgen/dynamic/l1/client/pack");
      if (pack === "story") await vi.importActual("../src/public/leadgen/dynamic/story/client/pack");
      if (pack === "l3-containers") await vi.importActual("../src/public/leadgen/dynamic/l3/client/pack-containers");
    }
    const runtime = (browser as typeof browser & { __LG_DYN__: { c(key: string, ...args: unknown[]): void } }).__LG_DYN__;
    const answers = { visitor_name: "Ari & Lee" };
    runtime.c("boot", { config, current: () => 0, answers: () => answers, sectionEl: () => screen });
    const active = () => host.querySelector("[data-lg-slide-active]")?.textContent;
    vi.advanceTimersByTime(599);
    expect(active()).toBe(slides[0]!.text);
    vi.advanceTimersByTime(1);
    expect(active()).toBe("Hello Ari & Lee");
    answers.visitor_name = "<Jo>";
    runtime.c("answer", "visitor_name", answers.visitor_name);
    expect(active()).toBe("Hello <Jo>");
    expect(host.querySelector("jo")).toBeNull();
    vi.advanceTimersByTime(1599);
    expect(active()).toBe("Hello <Jo>");
    vi.advanceTimersByTime(1);
    expect(active()).toBe(slides[2]!.text);
    vi.advanceTimersByTime(399);
    expect(finished).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(finished).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ detail: { part: "story_one" } }));
    expect(host.querySelectorAll("[data-lg-slide-track]")).toHaveLength(1);
    runtime.c("screenLeave", 0, config.sections[0]);
    vi.advanceTimersByTime(30_000);
    expect(finished).toHaveBeenCalledTimes(1);
  });
});
