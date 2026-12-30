import { runInNewContext, Script } from "node:vm";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { inspectorClientScript, renderInspectorV2 } from "../src/admin/leadgen/inspector/engine";
import { renderSectionStudio, SECTION_STUDIO_SCRIPT } from "../src/admin/leadgen/ui-section-studio";
import { validateSectionContent, type LeadgenComponentNode as Part } from "../src/public/leadgen/components/content-schema";
import { renderComponent } from "../src/public/leadgen/components/presets";
import { toPublicComponent } from "../src/public/leadgen/config-dto";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import * as l3 from "../src/public/leadgen/dynamic/l3";
import { __resetDynamicRegistryForTests, registerDynamicLanes } from "../src/public/leadgen/dynamic/registry";
import { miniDocument, type MiniNode } from "./helpers/mini-dom";

const { collapsibleHooks, pickTitleIndex } = await vi.importActual<{
  collapsibleHooks: { decorateComponent(part: object, element: MiniNode): void };
  pickTitleIndex(types: string[]): number;
}>("../src/public/leadgen/dynamic/l3/client/collapsible");

const view = {
  public_id: null, section_name: "Questions", status: "draft", activity: "", vertical: "",
  headline_text: "Section title", subheadline_text: null, continue_mode: "button", address_validation_enabled: false,
};
let studioPage: ReturnType<typeof miniDocument>;
let island: Script;
beforeAll(() => {
  registerDynamicLanes([l3]);
  studioPage = miniDocument(renderSectionStudio({ ...view, content: { components: [] } }, {
    status: "ok", publishable: true, required_missing_total: 0, required_mapped_total: 0, required_fields_total: 0,
  }, "", false, 0));
  // Run the served V1 island through its first selection. Stop before its network loaders.
  const loaders = SECTION_STUDIO_SCRIPT.lastIndexOf("\n  loadComponentPresets();");
  expect(loaders).toBeGreaterThan(0);
  island = new Script(SECTION_STUDIO_SCRIPT.slice(0, loaders) + `
    if (wrapInsert) addComponentAt = wrapInsert(addComponentAt);
    return { content: state.content, select: selectComponent, collect: collectDynGroups, saveBody: collectSection };
  }());`);
});
afterAll(__resetDynamicRegistryForTests);

type Insert = (type: string, parent: string, index: number | null, children: string[]) => Part | null;
function studio(components: Part[], wrapInsert?: (real: Insert) => Insert) {
  const data = JSON.stringify({ ...view, content: { components } }).replace(/</g, "\\u003c");
  const document = miniDocument(`<html><body><script type="application/json" id="lg-section-data">${data}</script>
    <div id="lg-studio-inspector"></div><input id="lg-section-headline" value="Section title"></body></html>`);
  const root = studioPage.querySelector('[data-dyn-group="show_as"][data-dyn-target="component"]')!.cloneNode(true);
  document.getElementById("lg-studio-inspector")!.appendChild(root);
  for (const id of ["lg-component-seeds", "lg-studio-meta"]) {
    document.body!.appendChild(studioPage.getElementById(id)!.cloneNode(true));
  }
  const confirm = vi.fn((_message: string) => true);
  const client = island.runInNewContext({
    document, window: { document, location: {}, confirm, addEventListener() {} }, URLSearchParams, wrapInsert,
    setTimeout() {}, clearTimeout() {}, console: { error: (...args: unknown[]) => { throw new Error(args.join(" ")); } },
  }) as { content: { components: Part[] }; select(qid: string | null): void; collect(node: Part): void; saveBody(): { content_json: string } };
  const node = client.content.components[0]!;
  client.select(node.question_id);
  const draft = root.querySelector("#lg-l3-fold-pairs")!;
  const submit = root.querySelector("[data-fold-paste]")!;
  return {
    ...client, node, root, draft, submit, confirm, rows: () => root.querySelector("[data-fold-rows]")!.children,
    paste(text: string) { draft.value = text; draft.fire("input"); submit.click(); },
    pick(mode: string) {
      const radios = root.querySelectorAll('input[type="radio"]');
      for (const radio of radios) radio.checked = radio.value === mode;
      radios.find(radio => radio.checked)!.fire("change");
    },
  };
}

function text(id: string, words: string, role = "body"): Part {
  return { type: "TextBlock", question_id: id, props: { text: words, role } };
}
function item(id: string): Part {
  return { type: "Stack", question_id: id, children: [text(id + "_q", "When?", "heading"), text(id + "_a", "Tomorrow.")] };
}
function fold(children: Part[], dyn: Record<string, unknown> = { show_as: { mode: "collapsible" } }): Part {
  return { type: "CardPanel", question_id: "faq", props: { dyn }, children };
}

it("pastes five pairs into an empty Card through V1 and opens each rendered answer with the visitor fold", () => {
  const ui = studio([{ type: "CardPanel", question_id: "faq" }]);
  ui.pick("collapsible");
  expect(ui.node.props).toBeUndefined();
  expect(ui.root.querySelector("[data-fold-note]")!.hidden).toBe(false);
  expect(ui.draft.closest("[hidden]")).toBeNull();
  expect(ui.root.querySelector("caption")!.textContent).toBe("Items");
  expect(ui.root.querySelectorAll("th").slice(0, 2).map(th => th.textContent)).toEqual(["Title", "Opens to"]);
  const pairs = [
    ["When?", "Tomorrow."], ["How far?", "5 km"], ["Who?", "A & B"], ["Where?", "<Central Park>"], ["What else?", "Bring water.\nWear a hat."],
  ];
  ui.paste("When?\tTomorrow.\r\nHow far? | 5 km\r\nWho?\tA & B\r\nWhere? | <Central Park>\r\n\r\nWhat else?\r\nBring water.\r\nWear a hat.");
  expect(ui.rows()).toHaveLength(5);
  expect(ui.draft.value).toBe("");
  expect(ui.root.querySelector("[data-fold-note]")!.hidden).toBe(true);
  expect(ui.node.props?.dyn).toEqual({ show_as: { mode: "collapsible" } });
  expect(validateSectionContent(ui.content).errors).toEqual([]);
  expect(ui.saveBody().content_json).toBe(JSON.stringify(ui.content));
  const ids = [ui.node.question_id];
  for (const [i, child] of ui.node.children!.entries()) {
    expect(child.type).toBe("Stack");
    const parts = child.children!;
    expect(parts.map(part => [part.type, part.props?.role])).toEqual([["TextBlock", "heading"], ["TextBlock", "body"]]);
    expect(parts.map(part => part.props?.text)).toEqual(pairs[i]);
    ids.push(child.question_id, ...parts.map(part => part.question_id));
  }
  expect(ids.slice(1).every(id => /^q_\w+$/.test(id))).toBe(true);
  expect(new Set(ids).size).toBe(16);

  const document = miniDocument("<html><head></head><body>" + renderComponent(ui.node, getFunnelDesign(null)) + "</body></html>");
  Object.assign(document, { createElementNS: (_ns: string, tag: string) => document.createElement(tag) });
  vi.stubGlobal("document", document);
  vi.stubGlobal("window", { __LG_DYN__: { emit() {} }, matchMedia: () => ({ matches: false }) });
  try {
    const card = document.querySelector('[data-question-id="faq"]')!;
    expect(card.children).toHaveLength(5);
    for (const [i, row] of card.children.entries()) {
      const parts = row.querySelectorAll("[data-component-type]");
      const title = pickTitleIndex(parts.map(part => part.getAttribute("data-component-type")!));
      expect(parts[title]?.textContent).toBe(pairs[i]![0]);
    }
    collapsibleHooks.decorateComponent(toPublicComponent(ui.node), card);
    for (const [i, row] of card.children.entries()) {
      const button = row.querySelector("[data-lg-fold-toggle]")!;
      const body = row.querySelector("[data-lg-fold-body]")!;
      expect(body.hidden).toBe(true);
      button.click();
      expect(button.getAttribute("aria-expanded")).toBe("true");
      expect(body.hidden).toBe(false);
      expect(body.textContent).toContain(pairs[i]![1]!.split("\n")[0]);
    }
  } finally {
    vi.unstubAllGlobals();
  }
});

it("changes only the edited text and appends after rich items without rebuilding any stored row", () => {
  const rich = item("rich");
  rich.children!.splice(1, 0, { type: "ImageBlock", question_id: "map", props: { logoMediaId: "map.jpg" } });
  const original = fold([rich, item("editable")], { show_as: { first_open: false, mode: "collapsible", open_sign: "plus" } });
  const ui = studio([original]);
  const [richRow, plainRow] = ui.rows();
  expect(richRow!.children.slice(0, 2).map(cell => cell.textContent)).toEqual(["When?", "(2 parts)"]);
  expect(richRow!.querySelector("textarea")).toBeNull();
  const expected = structuredClone(original);
  const [title, answer] = plainRow!.querySelectorAll("textarea") as [MiniNode, MiniNode];
  expect(title.getAttribute("aria-label")).toBe("Title 2");
  expect(answer.getAttribute("aria-label")).toBe("Opens to 2");
  title.value = "Which day?";
  title.fire("input");
  expect(ui.node.children![1]!.children![0]!.props?.text).toBe("Which day?");
  expected.children![1]!.children![0]!.props!.text = "Which day?";
  answer.value = "Monday.\nTuesday works too.";
  answer.fire("change");
  expected.children![1]!.children![1]!.props!.text = answer.value;
  ui.collect(ui.node);
  expect(JSON.stringify(ui.node)).toBe(JSON.stringify(expected));
  const existing = [...ui.node.children!];
  ui.paste("First?\nFirst answer\n\nSecond?\nSecond answer");
  expect(ui.rows()).toHaveLength(4);
  existing.forEach((child, i) => expect(ui.node.children![i]).toBe(child));
  expect(JSON.stringify(ui.node.children!.slice(0, 2))).toBe(JSON.stringify(expected.children));
});

it("reads a nested title and a section-bound title without writing either", () => {
  const nested: Part = { type: "Stack", question_id: "nest", children: [
    { type: "Stack", question_id: "wrap", children: [{ type: "Subheadline", question_id: "sub", props: { text: "Inside" } }] },
    text("detail", "Detail"),
  ] };
  const bound: Part = { type: "Stack", question_id: "bound", children: [
    { type: "QuestionHeadline", question_id: "headline", bind: "section_headline" }, text("body", "An answer"),
  ] };
  const original = fold([nested, bound]);
  const ui = studio([original]);
  expect(ui.rows()[0]!.children[0]!.textContent).toBe("Inside");
  expect(ui.rows()[0]!.querySelector("textarea")).toBeNull();
  const boundTitle = ui.rows()[1]!.children[0]!;
  expect(boundTitle.textContent).toBe("Section title");
  expect(boundTitle.querySelector("textarea")).toBeNull();
  ui.collect(ui.node);
  expect(JSON.stringify(ui.node)).toBe(JSON.stringify(original));
});

it("adds a single item and removes only the confirmed row", () => {
  const original = fold([item("existing")]);
  const ui = studio([original]);
  ui.root.querySelector("[data-fold-add]")!.click();
  expect(ui.rows()).toHaveLength(2);
  expect(ui.node.children![1]!.children!.map(part => part.props?.text)).toEqual(["Question", "Answer"]);
  const remove = ui.rows()[1]!.querySelector("button")!;
  ui.confirm.mockReturnValueOnce(false);
  const before = JSON.stringify(ui.node);
  remove.click();
  expect(ui.confirm).toHaveBeenCalledTimes(1);
  expect(JSON.stringify(ui.node)).toBe(before);
  remove.click();
  expect(ui.confirm).toHaveBeenCalledTimes(2);
  expect(JSON.stringify(ui.node)).toBe(JSON.stringify(original));
  expect(ui.rows()).toHaveLength(1);
});

it("leaves the stored container byte-identical when the island refuses an item at its nesting limit", () => {
  const parent: Part = { type: "Stack", question_id: "deepest" };
  const outer = [3, 2, 1].reduce<Part>((child, level) => ({
    type: "Stack", question_id: "level_" + level, children: [child],
  }), parent);
  const ui = studio([outer]);
  ui.select("deepest");
  ui.pick("collapsible");
  ui.paste("Too deep? | Yes");
  expect(ui.draft.value).toBe("Too deep? | Yes");
  expect(ui.rows()).toHaveLength(0);
  expect(ui.saveBody().content_json).toBe(JSON.stringify({ components: [outer] }));
});

it("rejects a malformed batch before inserting and keeps only uninserted pairs available on retry", () => {
  const initial = fold([item("stored")]);
  const ui = studio([initial], real => {
    let attempts = 0;
    return (...args) => ++attempts === 2 ? null : real(...args);
  });
  ui.paste("Valid?\tYes\nMissing an answer");
  expect(JSON.stringify(ui.node)).toBe(JSON.stringify(initial));
  expect(ui.root.querySelector("[data-fold-status]")!.textContent).toContain("each item");
  ui.paste("One? | A\nTwo? | B\nThree? | C");
  expect(ui.rows()).toHaveLength(2);
  expect(ui.draft.value).toBe("Two? | B\n\nThree? | C");
  ui.submit.click();
  expect(ui.node.children!.map(child => child.children![0]!.props!.text)).toEqual(["When?", "One?", "Two?", "Three?"]);
  expect(JSON.stringify(ui.node.children![0])).toBe(JSON.stringify(initial.children![0]));
});

it("preserves stored settings byte for byte on open, collect, and switching owners", () => {
  const original = fold([item("stored")], {
    pull_up: { step: "sm", kept: 1 }, show_as: { opening: "smooth", mode: "collapsible", single_open: false, open_title: "" },
    over_picture: { picture: "first", place: "top", extra: ["kept"] },
  });
  const second = { ...fold([item("other")]), question_id: "other_card" };
  const ui = studio([original, second]);
  ui.collect(ui.node);
  ui.select(second.question_id);
  ui.select(original.question_id);
  expect(JSON.stringify(ui.content.components)).toBe(JSON.stringify([original, second]));
  expect(ui.saveBody().content_json).toBe(JSON.stringify({ components: [original, second] }));
  const backing = ui.root.querySelector("#lg-l3-picture_backing")!;
  backing.value = "card";
  backing.fire("change");
  const expected = structuredClone(original);
  (expected.props!.dyn as { over_picture: Record<string, unknown> }).over_picture.backing = "card";
  expect(JSON.stringify(ui.node)).toBe(JSON.stringify(expected));
  const place = ui.root.querySelector("#lg-l3-picture_place")!;
  place.value = "bottom";
  place.fire("change");
  place.value = "top";
  place.fire("change");
  expect(JSON.stringify(ui.node)).toBe(JSON.stringify(expected));
  ui.pick("list");
  expect(ui.node.props?.dyn).toEqual({ pull_up: { step: "sm", kept: 1 } });
});

it.each([
  ["steps", { colour: "border", extra: "kept" }, "steps_colour", "success", { colour: "success", extra: "kept" }],
  ["scratch", { cover: "brand_primary", hint: false, extra: 23 }, "scratch_text", "Reveal", { cover: "brand_primary", hint: false, extra: 23, text: "Reveal" }],
  ["pull_up", { step: "sm", extra: true }, "pull", "lg", { step: "lg", extra: true }],
  ["corner", { at: "top_left", extra: 5 }, "corner", "bottom_right", { at: "bottom_right", extra: 5 }],
  ["show_as", { mode: "collapsible", open_title: "", opening: "smooth" }, "open_title", "Close", { mode: "collapsible", open_title: "Close", opening: "smooth" }],
] as const)("preserves unedited %s fields when its control changes", (key, saved, control, value, result) => {
  const original = fold([item("row")], { [key]: saved });
  const ui = studio([original]);
  ui.collect(ui.node);
  expect(JSON.stringify(ui.node)).toBe(JSON.stringify(original));
  const field = ui.root.querySelector("#lg-l3-" + control)!;
  field.value = value;
  field.fire("change");
  expect(JSON.stringify(ui.node)).toBe(JSON.stringify(fold(original.children!, { [key]: result })));
});

it("keeps slide times outside the displayed rows when editing one visible time", () => {
  const children = [item("one"), item("two")];
  const original = fold(children, { show_as: { mode: "slides", times: [1.6, 1.8, 1.6, 0] } });
  const ui = studio([original]);
  const times = ui.root.querySelector("[data-slide-times]")!.querySelectorAll("select");
  expect(times).toHaveLength(2);
  times[1]!.value = "1.6";
  times[1]!.fire("change");
  const expected = fold(children, { show_as: { mode: "slides", times: [1.6, 1.6, 1.6, 0] } });
  expect(ui.saveBody().content_json).toBe(JSON.stringify({ components: [expected] }));
  expect(validateSectionContent(ui.content).errors).toEqual([]);
});

it("picks each Grid phone picture through the real binder and changes only columnsMobile", () => {
  const document = miniDocument(renderInspectorV2({ sectionPublicId: null, quoteId: null, live: true }, { entries: ["part-grid"] }));
  const inspector = runInNewContext(inspectorClientScript() + "\nwindow.__LG_INSPECTOR__", { document, window: { addEventListener() {} } }) as {
    select(node: Part): void; collect(node: Part): { record: Part; changed: boolean };
  };
  const panel = document.querySelector('[data-insp-entry="part-grid"]')!;
  const control = panel.querySelector('[data-insp-control="part-grid/style/columns-on-phones"]')!;
  const selected = () => control.querySelector('[aria-pressed="true"]')!.getAttribute("data-insp-option");
  const grid: Part = { type: "GridContainer", question_id: "grid", props: { columnsDesktop: 4 }, children: [item("tile")] };
  const original = structuredClone(grid);
  function open(node: Part, shown: string) {
    const bytes = JSON.stringify(node);
    inspector.select(node);
    expect(panel.hidden).toBe(false);
    panel.querySelector('[data-insp-tab-btn="Style"]')!.click();
    expect(selected()).toBe(shown);
    const saved = inspector.collect(node);
    expect(saved.changed).toBe(false);
    expect(JSON.stringify(saved.record)).toBe(bytes);
  }
  open({ ...grid, props: { ...grid.props, columnsMobile: 1 } }, "1");
  let node = grid;
  open(node, "1");
  for (const [value, art] of [[2, "m-g2"], [3, "m-g3"], [1, "m-col"]] as const) {
    const button = control.querySelector(`button[data-insp-option="${value}"]`)!;
    const drawing = button.querySelector("[data-insp-drawing]")!.querySelector("." + art)!;
    expect(drawing.querySelectorAll("span").length).toBeGreaterThan(0);
    button.click();
    const result = inspector.collect(node);
    expect(result.changed).toBe(true);
    expect(JSON.stringify(result.record), `picking ${value} phone columns`).toBe(JSON.stringify({
      ...original, props: { ...original.props, ...(value === 1 ? {} : { columnsMobile: value }) },
    }));
    expect(validateSectionContent({ components: [result.record] }).errors).toEqual([]);
    expect(renderComponent(result.record, getFunnelDesign(null))).toContain(`--lg-gc-cols-m:${value}`);
    node = result.record;
    open(node, String(value));
  }
});
