import { existsSync, readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { afterAll, expect, it, vi } from "vitest";
import { dynInspectorGroups } from "../src/admin/leadgen/dynamic/slots";
import {
  flattenComponents, validateSectionContent, type LeadgenComponentNode, type LeadgenSectionContent,
} from "../src/public/leadgen/components/content-schema";
import { renderComponent } from "../src/public/leadgen/components/presets";
import { projectSectionComponents, type LeadgenPublicConfig, type PublicSectionComponent } from "../src/public/leadgen/config-dto";
import { defaultFunnelDesign } from "../src/public/leadgen/designs/default-funnel/tokens";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { answerMediaPreviewCss } from "../src/public/leadgen/dynamic/l2/media";
import { __resetDynamicRegistryForTests, dynOptionGroups, packsFor, usesDynamic } from "../src/public/leadgen/dynamic/registry";
import { visiblePage } from "./helpers/leadgen-visible-paint";
import { miniDocument, type MiniNode } from "./helpers/mini-dom";

vi.stubGlobal("__LG_DYN_LANES_OFF__", false);
ensureDynamicRegistered();
afterAll(() => { __resetDynamicRegistryForTests(); vi.unstubAllGlobals(); });
const group = dynOptionGroups().find(def => def.key === "choice_look")!;
const { hooks, css } = await vi.importActual<{
  hooks: { decorateComponent(component: PublicSectionComponent, root: MiniNode): void };
  css: string;
}>("../src/public/leadgen/dynamic/l2/client/choice-look");
const { applySelectionClasses } = await vi.importActual<{
  applySelectionClasses(root: MiniNode, value: unknown): void;
}>("../src/public/leadgen/runtime/render");

const single = ["list_circles", "picture_right", "pills"] as const;
const looks = {
  ButtonAnswerGroup: single,
  IconCardAnswerGrid: single,
  ImageCardAnswerGrid: single,
  MultiChoiceCardGroup: ["list_ticks", ...single],
  TwoButtonYesNo: ["side_by_side", "stacked", "big_cards", "pills"],
} as const;
type Part = keyof typeof looks;
const parts = Object.keys(looks) as Part[];
const cases = parts.flatMap(type => looks[type].map(look => ({ type, look })));

function question(type: Part, settings?: Record<string, unknown>): LeadgenComponentNode {
  const identity = { type, question_id: "q_activity", question_key: "activity", internal_field: "activity" };
  const props = { label: "Do you walk?", ...(settings && { dyn: { choice_look: settings } }) };
  if (type === "TwoButtonYesNo") return { ...identity, props, answer_type: "boolean" };
  return {
    ...identity, props, answer_type: type === "MultiChoiceCardGroup" ? "array" : "enum",
    choices: [
      { label: "Every day", value: "daily", analytics_id: "daily_walk" },
      { label: "Sometimes", value: 0, analytics_id: "some_days" },
    ].map(choice => ({
      ...choice,
      ...(type === "IconCardAnswerGrid" && { icon: "shield" }),
      ...(type === "ImageCardAnswerGrid" && { imageMediaId: "2026/12/trail.png", image_alt: "Woodland trail" }),
    })),
  };
}

const render = (node: LeadgenComponentNode) => renderComponent(node, defaultFunnelDesign);

function studioLayout() {
  const definition = dynInspectorGroups().find(item => item.key === group.key)!;
  const document = miniDocument(`<div id="layout">${definition.html()}</div>`);
  const root = document.getElementById("layout")!;
  type Editor = Record<"populate" | "collect", (node: LeadgenComponentNode, root: MiniNode) => void>;
  const register = vi.fn<(key: string, editor: Editor) => void>();
  runInNewContext(definition.script, { document, window: { __LG_STUDIO_DYN__: { group: register } } });
  const editor = register.mock.calls[0]![1];
  return {
    populate: (node: LeadgenComponentNode) => editor.populate(node, root),
    collect: (node: LeadgenComponentNode) => editor.collect(node, root),
    control: (name: string) => root.querySelector(`[data-l2="look-${name}"]`)!,
  };
}

it.each([
  { name: "right-hand picture", type: "ButtonAnswerGroup", settings: { look: "picture_right" } },
  { name: "tick list with phone columns", type: "MultiChoiceCardGroup", settings: { phone_cols: 2, look: "list_ticks" } },
  { name: "car circle list", type: "ButtonAnswerGroup", settings: { car_look: "list_circles" } },
] as const)("keeps the saved $name byte for byte on an untouched Studio save", ({ type, settings }) => {
  const node = question(type, settings);
  if ("car_look" in settings) Object.assign(node.props!, { choice_source: "vehicle", vehicle_asks: "make" });
  const original = JSON.stringify(node);
  const studio = studioLayout();
  studio.populate(node);
  studio.collect(node);
  expect(JSON.stringify(node)).toBe(original);
  expect((node.props!.dyn as { choice_look: unknown }).choice_look).toBe(settings);
});

it("edits and clears only the chosen fields, preserving saved key order through a repeated collect", () => {
  const studio = studioLayout();
  const settings = { subtitles: true, look: "list_circles", phone_cols: 1, label: "hidden" };
  const node = question("ButtonAnswerGroup", { ...settings });
  studio.populate(node);
  const before = JSON.stringify(node);
  studio.collect(node);
  expect(JSON.stringify(node)).toBe(before);
  studio.control("phone-cols").value = "2";
  for (const draft of [node, question("ButtonAnswerGroup", { ...settings })]) {
    studio.collect(draft);
    expect(JSON.stringify(draft.props!.dyn)).toBe(JSON.stringify({ choice_look: { ...settings, phone_cols: 2 } }));
  }
  const updatedElsewhere = question("ButtonAnswerGroup", { look: "picture_right", phone_cols: 1 });
  studio.collect(updatedElsewhere);
  expect(updatedElsewhere.props!.dyn).toEqual({ choice_look: { look: "picture_right", phone_cols: 2 } });
  studio.control("subtitles").checked = false;
  studio.control("label").value = "";
  studio.collect(node);
  expect(JSON.stringify(node.props!.dyn)).toBe('{"choice_look":{"look":"list_circles","phone_cols":2}}');
  studio.control("phone-cols").value = "";
  studio.collect(node);
  expect(node.props!.dyn).toEqual({ choice_look: { look: "list_circles" } });

  const columnsOnly = question("ButtonAnswerGroup", { phone_cols: 2 });
  studio.populate(columnsOnly);
  studio.control("phone-cols").value = "";
  studio.collect(columnsOnly);
  expect(columnsOnly.props!.dyn).not.toHaveProperty("choice_look");
});

it("keeps unlisted phone columns until a replacement is picked and leaves hidden fields untouched", () => {
  const studio = studioLayout();
  const node = question("ButtonAnswerGroup", { phone_cols: "2", look: "picture_right" });
  studio.populate(node);
  const cols = studio.control("phone-cols");
  expect(cols.querySelectorAll("option").find(option => option.value === cols.value)?.textContent).toBe("Custom (kept)");
  studio.control("label").value = "hidden";
  studio.collect(node);
  expect(node.props!.dyn).toEqual({ choice_look: { phone_cols: "2", look: "picture_right", label: "hidden" } });
  cols.value = "1";
  studio.collect(node);
  expect(node.props!.dyn).toEqual({ choice_look: { phone_cols: 1, look: "picture_right", label: "hidden" } });

  const yesNo = question("TwoButtonYesNo", { look: "stacked", phone_cols: 3 });
  studio.populate(yesNo);
  expect(studio.control("phone-cols-field").hidden).toBe(true);
  expect(cols.textContent).not.toContain("Custom (kept)");
  studio.control("label").value = "hidden";
  studio.collect(yesNo);
  expect(yesNo.props!.dyn).toEqual({ choice_look: { look: "stacked", phone_cols: 3, label: "hidden" } });
});

it("round-trips every live-copy section byte for byte through the Studio layout collector", () => {
  const liveCopy = new URL("../../../kodigital-homepages-cms-builder-evidence/W0/live-copy/sections.json", import.meta.url);
  const fixture = new URL("./fixtures/fbc-8a-live-sections.json", import.meta.url);
  const rows: { public_id: string; content_json: string }[] = JSON.parse(readFileSync(existsSync(liveCopy) ? liveCopy : fixture, "utf8"));
  const studio = studioLayout();
  let visited = 0;
  for (const row of rows) {
    const content: LeadgenSectionContent = JSON.parse(row.content_json);
    for (const node of flattenComponents(content.components)) {
      if (group.forTypes !== "*" && !group.forTypes.includes(node.type)) continue;
      studio.populate(node);
      studio.collect(node);
      visited++;
    }
    expect(JSON.stringify(content), row.public_id).toBe(row.content_json);
  }
  expect(visited).toBeGreaterThan(0);
});

it.each(cases)("saves $look on $type and decorates the original answer buttons identically in preview and on the page", ({ type, look }) => {
  const value = { look };
  const node = question(type, value);
  const saved = JSON.stringify(node);
  const studio = studioLayout();
  studio.populate(node);
  studio.collect(node);
  expect(JSON.stringify(node)).toBe(saved);
  expect(group.validate(value, node)).toEqual([]);
  expect(validateSectionContent({ components: [node] }).errors).toEqual([]);
  expect(group.project(value, node)).toEqual(value);
  const component = projectSectionComponents([node])[0]!;
  expect(component.dyn).toEqual({ choice_look: value });
  expect(packsFor({ sections: [{ components: [component] }] } as LeadgenPublicConfig).first).toContain("l2-choice");

  // CR-S8-3 (CONTRACT §8 B4): an explicit side_by_side is marked; pills stay unmarked.
  const attr = look === "pills" ? null : look;
  expect(group.serverAttrs!(value, node)).toEqual(attr ? { "data-l2-look": attr } : {});
  const html = render(node);
  const original = render(question(type));
  expect(attr ? html.replace(` data-l2-look="${attr}"`, "") : html).toBe(original);
  const preview = miniDocument(html);
  expect(preview.querySelector("[data-question-id]")!.getAttribute("data-l2-look")).toBe(attr);
  if (attr) expect(answerMediaPreviewCss([node])).toBe(css);

  // Start the hook on the unmarked real markup so a missing client write cannot pass on the server attribute.
  const page = miniDocument(original);
  const root = page.querySelector("[data-question-id]")!;
  hooks.decorateComponent(component, root);
  expect(page.root.innerHTML).toBe(preview.root.innerHTML);
  const buttons = root.querySelectorAll("button[data-lg-choice]");
  const yesNo = type === "TwoButtonYesNo";
  const multi = type === "MultiChoiceCardGroup";
  expect(buttons.map(button => [button.getAttribute("role"), button.getAttribute("data-lg-choice")]))
    .toEqual((yesNo ? ["true", "false"] : ["daily", "0"]).map(v => [multi ? "checkbox" : "radio", v]));
  applySelectionClasses(root, multi ? ["daily", 0] : yesNo ? false : 0);
  expect(buttons.map(button => button.getAttribute("aria-checked"))).toEqual([multi ? "true" : "false", "true"]);
});

it.each(parts)("refuses all other picture choices on %s without losing a valid sibling setting", type => {
  const allowed: readonly string[] = looks[type];
  const otherLooks = new Set(cases.map(testCase => testCase.look).filter(look => !allowed.includes(look)));
  for (const look of [...otherLooks, "buttons", "tall_cards", "logo_tiles", "radio_list", "", null, false, 3]) {
    const value = { look, label: "hidden" };
    const node = question(type, value);
    expect(group.validate(value, node), String(look)).toEqual([{
      path: "look", code: "invalid_choice_look", message: "Pick a look from the pictures for this part.",
    }]);
    expect(group.project(value, node)).toEqual({ label: "hidden" });
    expect(group.serverAttrs!(value, node)).toEqual({ "data-l2-label": "hidden" });
  }
});

it("refuses the picker on other question types and drops an invalid look-only group", () => {
  const node = { type: "FreeTextQuestion", props: {} };
  const value = { look: "pills" };
  expect(group.validate(value, node)).toMatchObject([{ path: "look", message: "Pick a look from the pictures for this part." }]);
  expect(group.project(value, node)).toBeUndefined();
  expect(group.serverAttrs!(value, node)).toEqual({});
});

it.each(["ButtonAnswerGroup", "IconCardAnswerGrid", "ImageCardAnswerGrid", "DropdownQuestion"] as const)(
  "keeps vehicle-sourced %s on the car picker", type => {
    const node = { type, props: { choice_source: "vehicle", vehicle_asks: "make" } };
    const value = { look: "picture_right", car_look: "list_circles" };
    expect(group.validate(value, node)).toEqual([{
      path: "look", code: "invalid_choice_look", message: "Car-database questions use the car look.",
    }]);
    expect(group.project(value, node)).toEqual({ car_look: "list_circles" });
    expect(group.serverAttrs!(value, node)).toEqual({ "data-l2-look": "list_circles" });
  },
);

it.each(parts)("leaves %s without the setting on its existing render and runtime paths", type => {
  const node = question(type);
  expect(validateSectionContent({ components: [node] }).errors).toEqual([]);
  expect(group.project(undefined, node)).toBeUndefined();
  expect(group.serverAttrs!(undefined, node)).toEqual({});
  const html = render(node);
  expect(html).not.toContain("data-l2-look");
  expect(answerMediaPreviewCss([node])).toBe("");
  const components = projectSectionComponents([node]);
  const config = { sections: [{ components }] } as LeadgenPublicConfig;
  expect(usesDynamic(config)).toBe(false);
  expect(packsFor(config)).toEqual({ first: [], later: [] });
  const page = miniDocument(html);
  const original = page.root.innerHTML;
  hooks.decorateComponent(components[0]!, page.querySelector("[data-question-id]")!);
  expect(page.root.innerHTML).toBe(original);
  // A neighbouring question may have loaded the pack on this same page.
  for (const viewport of ["mobile", "desktop"] as const) {
    expect(visiblePage(css, html, viewport).fingerprint).toBe(visiblePage("", html, viewport).fingerprint);
  }
});

it("keeps the serialized validation, projection and attributes of older layout settings", () => {
  const old = { label: "hidden", phone_cols: 2, subtitles: true };
  const node = question("ButtonAnswerGroup", old);
  expect(JSON.stringify(group.validate(old, node))).toBe("[]");
  expect(JSON.stringify(group.project(old, node))).toBe(JSON.stringify(old));
  expect(JSON.stringify(group.serverAttrs!(old, node))).toBe(JSON.stringify({
    "data-l2-label": "hidden", "data-l2-phone-cols": "2", "data-l2-subtitles": "",
  }));
});

it.each(["list_circles", "list_ticks"])("paints each %s marker from the real multi-select checked state", look => {
  const node = question("MultiChoiceCardGroup", { look });
  const page = miniDocument(render(node));
  const root = page.querySelector("[data-question-id]")!;
  root.setAttribute("style", "--lg-dyn-role-brand_primary:#81b8ef");
  function markers() {
    return visiblePage(answerMediaPreviewCss([node]), page.root.innerHTML).visible
      .filter(el => el.el.attrs.has("data-lg-choice")).map(el => el.pseudos.get("::before"));
  }
  for (const marker of markers()) {
    expect(marker?.get("content")?.value).toBe('""');
    expect(marker?.get("border-radius")?.value).toBe(look === "list_circles" ? "50%" : "0");
  }
  applySelectionClasses(root, ["daily", 0]);
  expect(markers().map(marker => marker?.get("background-color")?.value)).toEqual(["#81b8ef", "#81b8ef"]);
  applySelectionClasses(root, [0]);
  expect(markers().map(marker => marker?.get("background-color")?.value)).toEqual([undefined, "#81b8ef"]);
});
