import { existsSync, readFileSync } from "node:fs";
import { Script } from "node:vm";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { renderInspectorV2, inspectorClientScript } from "../src/admin/leadgen/inspector/engine";
import { bindings, pendingReasons } from "../src/admin/leadgen/inspector/spec/content/part-picture";
import { validateSectionContent, type LeadgenComponentNode } from "../src/public/leadgen/components/content-schema";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { miniDocument, type MiniNode } from "./helpers/mini-dom";

vi.hoisted(() => { vi.stubGlobal("__LG_DYN_LANES_OFF__", false); });
afterAll(() => vi.unstubAllGlobals());
const entry = "part-picture";
const qid = "q_mxehnlv2_hnsd";
const section = "lgs_01M99E0ZY56BKHT7B44JAP2DJN";
const snapshot = new URL("./fixtures/prod-config-fixture/leadgen_sections.json", import.meta.url);
function saved(): LeadgenComponentNode {
  if (existsSync(snapshot)) {
    const rows = JSON.parse(readFileSync(snapshot, "utf8")) as { public_id: string; content_json: string }[];
    const content = JSON.parse(rows.find(row => row.public_id === section)!.content_json);
    const flatten = (nodes: LeadgenComponentNode[]): LeadgenComponentNode[] => nodes.flatMap(node => [node, ...flatten(node.children || [])]);
    return flatten(content.components).find(node => node.question_id === qid)!;
  }
  return { type: "ImageBlock", question_id: qid, props: { logoMediaId: "2026/12/07/6cfd8786-2445-4d26-bd98-12d1fc7d8fe1.png", alt: "Your body now" } };
}
interface Inspector {
  select(node: LeadgenComponentNode): void;
  collect(node: LeadgenComponentNode): { record: LeadgenComponentNode; changed: boolean };
  changes(): { path: string }[];
}
let script: Script;
let html: string;
beforeAll(() => {
  ensureDynamicRegistered();
  html = renderInspectorV2({ quoteId: 16, sectionPublicId: section, live: true }, { entries: [entry] });
  script = new Script(inspectorClientScript() + "\nwindow.__LG_INSPECTOR__");
});
function open(path: string, node: LeadgenComponentNode, sectionFetch?: (url: string) => Promise<Response>) {
  const id = entry + "/" + path;
  expect(bindings[id], id).toBeDefined();
  expect(pendingReasons[id]).toBeUndefined();
  const document = miniDocument(sectionFetch
    ? '<div data-section-public-id="' + section + '"></div>' + renderInspectorV2({ quoteId: null, sectionPublicId: section, live: true }, { entries: [entry] })
    : html);
  const fetch = async (input: string) => {
    if (sectionFetch) return sectionFetch(input);
    if (input.includes("condition-choices")) return Response.json({ choices: { "answer:pace": [{ label: "Slow", value: "slow" }, { label: "Fast", value: "fast" }] } });
    if (input.includes("variables")) return Response.json({ groups: [{ group: "Answers", items: [{ label: "Pace", id: "answer:pace" }] }] });
    if (input.includes("popups")) return Response.json({ items: [{ name: "Offer", section_public_id: "offer" }] });
    throw new Error(input);
  };
  const api: Inspector = script.runInNewContext({ document, window: { addEventListener() {} }, Event, URL, fetch, selectedNode: () => node });
  Object.assign(api, { studio: { selected: () => node, state: () => ({ public_id: section, content: { components: [node] } }), on() {} } });
  api.select(node);
  expect(api.collect(node)).toMatchObject({ changed: false, record: node });
  expect(JSON.stringify(api.collect(node).record)).toBe(JSON.stringify(node));
  const field = document.querySelector(`[data-insp-control="${id}"]`)!;
  const button = (label: string) => field.querySelectorAll("button").find(item => item.textContent === label)!;
  const input = (selector: string) => field.querySelector(selector)!;
  function finish(expected: LeadgenComponentNode) {
    const result = api.collect(node);
    expect(result.changed).toBe(true);
    expect(result.record).toEqual(expected);
    expect(validateSectionContent({ components: [result.record] }).errors).toEqual([]);
  }
  return { api, field, button, input, finish };
}

it("loads scoped pop-ups from every using quote on the Sections-list route", async () => {
  const walk = "lgq_01M99DB8M0K7Y53H7NS2S9TE17", fit = "lgq_01M9AX1KXYHGXDQWSVBRFYKE31";
  const first = { name: "Walk P1 paywall exit offer", section_public_id: "lgs_01M99FK1ZPBHVYB5G1D8M3V4PQ" };
  const second = { name: "WF P1 checkout_sheet", section_public_id: "lgs_01M9AXR9R4EM6F1T7H2ZR5D0WQ" };
  const fetched: string[] = [];
  const fetchScope = async (url: string) => {
    fetched.push(url);
    if (url.endsWith("/usage")) return Response.json({ usage: { variants: [{ quote_public_id: walk }], rules: [{ link: "/admin/leadgen/quotes/" + fit + "/edit" }] } });
    if (url.includes("condition-choices")) return Response.json({ choices: {} });
    if (url.includes("variables")) return Response.json({ groups: [] });
    if (url.endsWith("popups?quote=" + walk)) return Response.json({ items: [first] });
    if (url.endsWith("popups?quote=" + fit)) return Response.json({ items: [first, second] });
    throw new Error(url);
  };
  const ui = open("action/on-tap", withDyn({ button_action: { do: "popup_open", popup: first.section_public_id } }), fetchScope);
  const pick = ui.input('select[aria-label="Pop-up"]');
  await vi.waitFor(() => expect(pick.textContent).toContain(second.name));
  expect(pick.querySelectorAll("option").map(item => item.textContent)).toEqual(["Choose a pop-up", first.name, second.name]);
  expect(pick.value).toBe(first.section_public_id);
  expect(fetched.filter(path => path.includes("/popups"))).toEqual([walk, fit].map(quote => "/api/admin/leadgen/dyn/l7/popups?quote=" + quote));
  pick.value = second.section_public_id; pick.fire("change");
  ui.finish(withDyn({ button_action: { do: "popup_open", popup: second.section_public_id } }));
});
function withDyn(dyn: Record<string, unknown>): LeadgenComponentNode {
  const node = saved();
  return { ...node, props: { ...node.props, dyn } };
}
function change(input: MiniNode, value: string) { input.value = value; input.fire("input"); }
function validBad(part: LeadgenComponentNode) { expect(validateSectionContent({ components: [part] }).errors.length).toBeGreaterThan(0); }

it.each([
  ["make", "A set", "One picture", "set", "one"], ["shape", "4:3", "Tall 3:4", "4_3", "tall_3_4"],
])("shows and edits only the stored AI %s preference on Walk 38", (key, initial, selected, stored, changed) => {
  const settings = { count: 7, [key]: stored };
  const ui = open("content/create-with-ai/" + key, withDyn({ picture_ai: settings }));
  expect(ui.button(initial).getAttribute("aria-pressed")).toBe("true");
  ui.button(selected).click();
  ui.finish(withDyn({ picture_ai: { ...settings, [key]: changed } }));
  validBad(withDyn({ picture_ai: { [key]: 999 } }));
});
it("changes only the stored set count, with an absent setting on the saved part", () => {
  expect(saved().props?.dyn).toBeUndefined();
  const ui = open("content/create-with-ai/pictures-in-the-set", withDyn({ picture_ai: { shape: "square", count: 6 } }));
  const input = ui.input('input[type="number"]');
  expect(input.value).toBe("6");
  change(input, "3");
  ui.finish(withDyn({ picture_ai: { shape: "square", count: 3 } }));
  validBad(withDyn({ picture_ai: { count: 9 } }));
});
it("edits just the focus position inside a saved crop rectangle", () => {
  const box = { x: 0, y: 0.1, w: 0.5, h: 0.8 };
  const ui = open("content/crop", withDyn({ picture: { shadow: "soft", crop: { ...box, focus: { x: 0.1, y: 0.7 } } } }));
  ui.button("Crop and focus point").click();
  const input = ui.input('[data-p05-crop="focusX"]');
  expect(input.value).toBe("10");
  change(input, "60");
  ui.finish(withDyn({ picture: { shadow: "soft", crop: { ...box, focus: { x: 0.6, y: 0.7 } } } }));
  validBad(withDyn({ picture: { crop: { ...box, h: 4 } } }));
});
const perAnswer = [{ answer: "answer:pace", value: "fast", media: "walk.png", alt: "A quick walk" }];
it("reads the answer switch and removes its dependent table when switched off", () => {
  const ui = open("content/picture-changes-with-an-answer", withDyn({ picture: { shadow: "soft", picture_changes: true, per_answer: perAnswer } }));
  const input = ui.input('input[type="checkbox"]');
  expect(input.checked).toBe(true);
  input.checked = false; input.fire("change");
  ui.finish(withDyn({ picture: { shadow: "soft" } }));
  validBad(withDyn({ picture: { picture_changes: "on" } }));
});
it("reads typed answer media rows and changes one description without replacing the rest of the part", async () => {
  const ui = open("content/picture-for-each-answer", withDyn({ picture: { picture_changes: true, per_answer: perAnswer } }));
  const alt = ui.input('[data-p05-row-alt]');
  expect(alt.value).toBe("A quick walk");
  await vi.waitFor(() => expect(ui.field.textContent).toContain("Fast"));
  change(alt, "Brisk walk");
  ui.finish(withDyn({ picture: { picture_changes: true, per_answer: [{ ...perAnswer[0], alt: "Brisk walk" }] } }));
  validBad(withDyn({ picture: { picture_changes: true, per_answer: [{ ...perAnswer[0], media: "__pending__" }] } }));
});
it("draws manual playback as off and re-enables sound-off autoplay", () => {
  const media = { kind: "video", video: "clip.webm", loop: false };
  const ui = open("content/video-and-moving-picture/sound-off-plays-by-itself", withDyn({ media, picture_playback: false }));
  const input = ui.input('input[type="checkbox"]');
  expect(input.checked).toBe(false);
  input.checked = true; input.fire("change");
  ui.finish(withDyn({ media }));
  validBad(withDyn({ picture_playback: "mute" }));
});
it("reads a soft picture shadow and removes just shadow for None", () => {
  const ui = open("style/shadow", withDyn({ picture: { shadow: "soft", edge_to_edge: true } }));
  expect(ui.button("Soft").getAttribute("aria-pressed")).toBe("true");
  ui.button("None").click();
  ui.finish(withDyn({ picture: { edge_to_edge: true } }));
  validBad(withDyn({ picture: { shadow: "hard" } }));
});
it("shows a saved tap destination and edits only links.other, retaining per-device settings", () => {
  const action = { do: "link", links: { other: "/first", ios: "/ios" }, new_tab: true };
  const ui = open("action/on-tap", withDyn({ button_action: action }));
  expect(ui.button("Open a link").getAttribute("aria-pressed")).toBe("true");
  const input = ui.input('[data-p05-link]');
  expect(input.value).toBe("/first");
  change(input, "/second");
  ui.finish(withDyn({ button_action: { ...action, links: { ...action.links, other: "/second" } } }));
  validBad(withDyn({ button_action: { do: "link", links: { other: "javascript:bad" } } }));
});
it("switches media kind to the site logo, clearing video and retaining the original picture", () => {
  const ui = open("content/show", withDyn({ media: { kind: "video", video: "walk.mp4", loop: false }, picture: { shadow: "soft" } }));
  expect(ui.button("Video").getAttribute("aria-pressed")).toBe("true");
  ui.button("Site logo").click();
  const expected = withDyn({ picture: { shadow: "soft" } });
  expected.props!.source = "auto_logo";
  ui.finish(expected);
  validBad(withDyn({ media: { kind: "video", video: "walk.png" } }));
});
it("reads a measured picture height and preserves unrelated dimensions when switching to Auto", () => {
  const node = { ...saved(), design_overrides: { size: { width: "m" as const, height: { custom_px: 252 } } } };
  const ui = open("style/height", node);
  expect(ui.button("Custom (drag the edge)").getAttribute("aria-pressed")).toBe("true");
  ui.button("Auto").click();
  ui.finish({ ...node, design_overrides: { size: { width: "m" } } });
  validBad({ ...node, design_overrides: { size: { height: { custom_px: 9999 } } } });
});

// Integration brief step 29 (C-15: one control per catalogue row).
it("draws Height once: Style › Height covers More placement › Height on the same field", () => {
  expect(bindings[entry + "/style/height"]).toMatchObject({
    kind: "widget", widget: "r6-m04", covers: [entry + "/style/height", entry + "/style/more-placement/height"],
  });
  expect(bindings[entry + "/style/more-placement/height"]).toBeUndefined();
});
it("Show is the one media choice: the media widget's own kind radios are hidden and follow Show; Show has no Video file box", async () => {
  // The real Studio page: the l3 media group script beside the inspector (as r6-FG-finish), and the browser's
  // dispatchEvent on the mini DOM (it bubbles with fire()).
  const { dynInspectorGroups } = await import("../src/admin/leadgen/dynamic/slots");
  const groups = dynInspectorGroups().filter(group => group.key === "media");
  const withGroups = new Script(`${groups.map(group => `(function () { ${group.script} }());`).join("\n")}
${inspectorClientScript()}\nwindow.__LG_INSPECTOR__`);
  const proto = (miniDocument("<p></p>").querySelector("p")!.constructor as { prototype: any }).prototype;
  if (!proto.dispatchEvent) proto.dispatchEvent = function (this: MiniNode, ev: Event) { return this.fire(ev.type); };
  const node = withDyn({ media: { kind: "video", video: "walk.mp4", loop: false } });
  const document = miniDocument(html);
  const registered: Record<string, unknown> = {};
  const api: Inspector = withGroups.runInNewContext({ document, Event, URL, selectedNode: () => node, openMediaPicker() {},
    window: { addEventListener() {}, __LG_STUDIO_DYN__: { _groups: registered, group: (key: string, editor: unknown) => { registered[key] = editor; } } } });
  Object.assign(api, { studio: { selected: () => node, state: () => ({ public_id: section, content: { components: [node] } }), on() {} } });
  api.select(node);
  expect(api.collect(node)).toMatchObject({ changed: false, record: node });
  const panel = document.querySelector('[data-insp-entry="part-picture"]')!;
  const show = panel.querySelector('[data-insp-control="part-picture/content/show"]')!;
  expect(show.querySelector("[data-p05-video]")).toBeNull();
  const group = panel.querySelector('[data-insp-widget-slot="media"] [data-insp-media-group]')!;
  expect(group.querySelector('[role="radiogroup"]')!.hidden).toBe(true);
  show.querySelectorAll("button").find(button => button.textContent === "Moving picture")!.click();
  expect(group.querySelectorAll('input[type="radio"]').filter(radio => radio.checked).map(radio => radio.value)).toEqual(["moving"]);
  const result = api.collect(node);
  expect(result.changed).toBe(true);
  expect((result.record.props as any).dyn.media.kind).toBe("moving");
  expect(validateSectionContent({ components: [result.record] }).errors).toEqual([]);
});
it("a video with no size set fills the picture slot (SSR visitor / canvas / Play markup)", async () => {
  const { renderAuthoredPicture } = await import("../src/public/leadgen/dynamic/r6-p05/picture-display");
  const node = withDyn({ media: { kind: "video", video: "walk.mp4" } });
  const html = renderAuthoredPicture(node, '<div class="lg-image-block" data-component-type="ImageBlock"><img class="lg-image-block-img" src="/p.png"></div>');
  expect(html).toMatch(/<video class="lg-image-block-img" data-lg-media="video" style="display:block;width:100%"/);
});
