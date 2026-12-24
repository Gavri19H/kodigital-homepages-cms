// In-page progress in a funnel without progress sections: the panel says whether the steps are shown, and what they are.
import { Script } from "node:vm";
import { afterAll, expect, it, vi } from "vitest";
import { inspectorClientScript, renderInspectorV2 } from "../src/admin/leadgen/inspector/engine";
import { miniDocument } from "./helpers/mini-dom";

vi.hoisted(() => vi.stubGlobal("__LG_DYN_LANES_OFF__", false));
afterAll(() => vi.unstubAllGlobals());
const ENTRY = "part-in-page-progress", script = new Script(inspectorClientScript() + "\nwindow.__LG_INSPECTOR__");
const settle = async () => { for (let i = 0; i < 4; i++) await new Promise(r => setImmediate(r)); };
async function open(props: object, maps: Record<string, object[]>) {
  const part = { type: "InPageProgress", question_id: "q", props }, names = Object.keys(maps);
  const document = miniDocument('<main data-section-public-id="lgs_a">' + renderInspectorV2({ live: false, sectionPublicId: "lgs_a", quoteId: null }, { entries: [ENTRY] }) + "</main>");
  const fetch = async (url: string) => Response.json(url.endsWith("/usage") ? { usage: { variants: names.map(n => ({ quote_public_id: n, quote_name: n })), rules: [] } }
    : url.includes("l6/progress") ? { screens: [{ section_public_id: "lgs_a", name: "One" }], settings: { sections: { segments: maps[names.find(n => url.endsWith(n))!] } } } : { groups: [] });
  const api = script.runInNewContext({ document, window: { location: { search: "", pathname: "/admin/leadgen/sections/lgs_a/edit" } }, Event, URLSearchParams, fetch, selectedNode: () => part });
  api.select(part);
  await settle();
  const field = (name: string) => document.querySelector(`[data-insp-control="${ENTRY}/${name}"]`)!;
  const says = () => ["content/current-step", "animation/steps-down-the-page-appear"].map(n => field(n).querySelector("[data-p12-steps-note]")?.textContent);
  const press = async (option: string) => { field("animation/steps-down-the-page-appear").querySelector(`[data-insp-option="${option}"]`)!.click(); await settle(); };
  return { says, press, part, api };
}
const NONE = "Not shown: this funnel has no progress sections.", SCREENS = "Its steps are the screens: this funnel has no progress sections.";
const both = (text: string | undefined) => [text, text], MAP = [{ label: "Start", screens: ["lgs_a"] }];

it("says Not shown while nothing makes the steps visible, and follows the press: One by one draws the screens, All at once takes them away", async () => {
  const ui = await open({ look: "down_page" }, { Walk: [] });
  expect(ui.says()).toEqual(both(NONE));
  await ui.press("One by one");
  expect(ui.says()).toEqual(both(SCREENS));
  await ui.press("All at once");
  expect(ui.says()).toEqual(both(NONE));
  expect(ui.api.collect(ui.part).changed, "a note stores nothing").toBe(false);
});
it("says nothing where the funnel has progress sections or the part has names of its own", async () => {
  expect((await open({}, { Walk: MAP })).says()).toEqual(both(undefined));
  expect((await open({ step_names: ["A", "B"] }, { Walk: [] })).says()).toEqual(both(undefined));
});
it("a section in several funnels names those without progress sections", async () => {
  expect((await open({}, { Walk: MAP, Fit: [] })).says()).toEqual(both("Not shown in Fit: it has no progress sections."));
  expect((await open({}, { Walk: [], Fit: [] })).says()).toEqual(both("Not shown in Walk and Fit: they have no progress sections."));
  expect((await open({ size: "small" }, { Walk: [], Fit: [], Run: [] })).says()).toEqual(both("Its steps are the screens in Walk, Fit and Run: they have no progress sections."));
});
