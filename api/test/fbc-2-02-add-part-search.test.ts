import { runInNewContext } from "node:vm";
import { afterAll, describe, expect, it, vi } from "vitest";
import { dynLibraryTiles } from "../src/admin/leadgen/dynamic/slots";
import { CATALOGUE } from "../src/admin/leadgen/inspector/catalogue.generated";
import { entryForNode } from "../src/admin/leadgen/inspector/engine";
import { TYPE_MAPS } from "../src/admin/leadgen/inspector/spec";
import { module as addPart, ADD_PART_TYPES, searchParts } from "../src/admin/leadgen/studio/add-part";
import { renderSectionStudio, renderStudioLibrary, SECTION_STUDIO_SCRIPT, seededNewSectionContent, STUDIO_LIBRARY_GROUPS } from "../src/admin/leadgen/ui-section-studio";
import { validateSectionContent } from "../src/public/leadgen/components/content-schema";
import { renderSectionComponents } from "../src/public/leadgen/components/presets";
import { COMPONENT_CATALOG } from "../src/public/leadgen/components/registry";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { ALL_KEYS } from "../src/public/leadgen/dynamic/keys";
import { __resetDynamicRegistryForTests, dynComponents } from "../src/public/leadgen/dynamic/registry";
import { miniDocument, type MiniNode } from "./helpers/mini-dom";

vi.stubGlobal("__LG_DYN_LANES_OFF__", false);
ensureDynamicRegistered();
afterAll(() => {
  __resetDynamicRegistryForTests();
  vi.unstubAllGlobals();
});

const parts = CATALOGUE.filter(entry => entry.kind === "part" && !entry.inside && !entry.readOnly);
const tiles = [
  ...new Set(STUDIO_LIBRARY_GROUPS.flatMap(group => group.tiles)),
  ...dynLibraryTiles(),
];
const registered = new Set([...Object.keys(COMPONENT_CATALOG), ...dynComponents().map(part => part.type)]);
const ctx = { sectionPublicId: null, quoteId: null, live: false };

describe("the Parts tab follows the catalogue", () => {
  it("renders and searches each addable entry once, in catalogue and group order", () => {
    const document = miniDocument(addPart.html(ctx));
    expect(document.querySelector('input[type="search"]')?.getAttribute("aria-label")).toBe("Search parts");
    const groups = [...new Set(parts.map(entry => entry.group))];
    const panels = document.querySelectorAll("[data-part-group]");
    expect(panels.map(el => el.getAttribute("data-part-group"))).toEqual(groups);
    for (const [index, group] of groups.entries()) {
      const panel = panels[index]!;
      expect(panel.hasAttribute("open")).toBe(true);
      expect(panel.querySelector("summary")?.textContent).toBe(group.replace(/^Parts · /, ""));
      expect(panel.querySelectorAll("button").map(button => button.textContent))
        .toEqual(parts.filter(entry => entry.group === group).map(entry => entry.name));
    }
    expect(searchParts("  ")).toEqual(parts.map(({ id, name, group }) => ({ entryId: id, name, group })));
    expect(Object.keys(ADD_PART_TYPES).every(id => parts.some(entry => entry.id === id))).toBe(true);
    expect(ADD_PART_TYPES).not.toHaveProperty("part-defaults");
    expect(searchParts("part-defaults")).toEqual([]);
    expect(searchParts("unobtainium")).toEqual([]);
  });

  it.each(parts)("$name is first by its plain name and reachable by all its find words", entry => {
    expect(searchParts(entry.name.toUpperCase())[0]).toEqual({ entryId: entry.id, name: entry.name, group: entry.group });
    for (const word of entry.find.split(/\s+/).filter(Boolean)) {
      const ids = searchParts(word).map(result => result.entryId);
      expect(ids, word).toContain(entry.id);
      expect(ids).not.toContain("part-defaults");
    }
  });

  // Most contract names are exactly the catalogue name. These are the short
  // forms, older words and ambiguous terms whose *first* result matters.
  it.each([
    ["yes/no", "part-yes-no"], ["name", "part-name"], ["ZIP", "part-zip"],
    ["highlight", "part-highlight"], ["before/after", "part-beforeafter"], ["divider", "part-divider"],
    ["group", "part-group"], ["slides", "part-slides"], ["fold-out", "part-foldout"],
    ["spacer", "part-divider"], ["kicker", "part-text"], ["helper", "part-text"],
    ["legal text", "part-legal"], ["legal", "part-legal"], ["disclosure", "part-legal"],
    ["carousel", "part-slides"], ["faq", "part-foldout"], ["cta", "part-button"],
    ["sticky", "part-sticky"], ["countdown", "part-timer"], ["paywall", "part-checkout"],
    ["consent", "part-tick-box"], ["  CÁROUSEL  ", "part-slides"], ["le\u0301gal", "part-legal"],
  ])("%s finds %s first", (query, id) => {
    expect(searchParts(query)[0]?.entryId).toBe(id);
  });

  it.each(["chart", "charts"])("%s finds both chart kinds first, in catalogue order", query => {
    expect(searchParts(query).slice(0, 2).map(result => result.entryId)).toEqual(["part-line-chart", "part-bars-chart"]);
  });

  it("ranks matching names ahead of related words for a partial query", () => {
    expect(searchParts("pict").map(result => result.entryId)).toEqual(["part-picture-answers", "part-picture", "part-beforeafter"]);
    expect(searchParts("picture")[0]?.entryId).toBe("part-picture");
  });
});

describe("the existing Studio palette", () => {
  it.each(tiles)("$label is found by its tile label and search words", tile => {
    const top = searchParts(tile.label)[0]!;
    expect(searchParts(tile.dataName)[0]?.entryId).toBe(top.entryId);
    const seed = ADD_PART_TYPES[top.entryId]!;
    if (tile.defaultType === "IconCardAnswerGrid") {
      // The catalogue puts the old Buttons and Cards looks under Choice.
      expect(top.entryId).toBe("part-choice");
    } else {
      expect(seed.type).toBe(tile.defaultType);
    }
    if (tile.defaultProps) expect(seed.defaultProps).toEqual(tile.defaultProps);
    if ("childTypes" in tile && tile.childTypes) expect(seed.childTypes).toEqual(tile.childTypes);
  });

  it("uses the LegalNote component for Legal line and the existing Text tile for Text", () => {
    expect(ADD_PART_TYPES["part-legal"]?.type).toBe("LegalNote");
    expect(ADD_PART_TYPES["part-text"]?.type).toBe(tiles.find(tile => tile.label === "Text")?.defaultType);
  });

  it("includes the stored component types in the builder key ledger, including pending registrations", () => {
    const types = new Set(Object.values(ADD_PART_TYPES).map(seed => seed.type));
    for (const record of new Set(ALL_KEYS.map(key => key.record))) {
      if (record.startsWith("part-type:")) expect(types).toContain(record.slice("part-type:".length));
    }
  });
});

describe("stored part types resolve back to their catalogue entries", () => {
  // L3-01/L4-04 filled their maps; rows go strict as maps fill (L2-INT2-1)
  const mapped = new Set(TYPE_MAPS.flatMap(m => Object.values(m)));
  for (const [id, seed] of Object.entries(ADD_PART_TYPES)) {
    const reason = !registered.has(seed.type) ? "type not registered at HEAD"
      : !mapped.has(id) ? "entry not in any spec typeMap at HEAD" : "";
    it.skipIf(!!reason)(`${id} (${seed.type})${reason ? " — " + reason : ""}`, () => {
      // A seed with child types is stored with those children (the Contact tile's three boxes); P04 H4 routes a saved
      // Contact by its children, so the stored node carries them (a bare Stack is a Group).
      const children = seed.childTypes?.map(type => ({ type }));
      const node = { type: seed.type, props: seed.defaultProps, ...(children && { children }) };
      expect(entryForNode(node)).toBe(id);
    });
  }
});

function mountParts(quoteId: number | null = null) {
  const document = miniDocument(addPart.html({ ...ctx, quoteId }) + renderStudioLibrary(getFunnelDesign(null), { components: [] }));
  const root = document.querySelector(".studio-parts")!;
  const studio = {
    selected: vi.fn(() => null as { question_id: string } | null),
    insert: vi.fn((_type: string, _target: { where: string; ref?: string }, _children?: string[], _props?: Record<string, unknown>) => ({ question_id: "added" })),
    select: vi.fn(),
    openMediaPicker: vi.fn<(target: { input: MiniNode; onpick(): void }) => void>(),
  };
  const module = (key: string, impl: { mount(root: MiniNode, studioApi: typeof studio): void }) => {
    expect(key).toBe("add-part");
    impl.mount(root, studio);
  };
  runInNewContext(addPart.script, { window: { __LG_INSPECTOR__: { module } }, document });
  const input = root.querySelector("[data-part-search]")!;
  const results = root.querySelector("[data-part-results]")!;
  function search(query: string) {
    input.value = query;
    input.fire("input");
    return results.querySelectorAll("[data-part-id]");
  }
  return { document, root, studio, input, search, results };
}

describe("the rendered Parts tab", () => {
  it("offers the two alternate tile insertions without a search", () => {
    const { root, studio } = mountParts();
    for (const [id, type] of [["part-icon-cards", "IconCardAnswerGrid"], ["part-spacer", "Spacer"]]) {
      const tile = root.querySelector('[data-part-id="' + id + '"]')!;
      expect(tile.getAttribute("draggable")).toBe("true");
      tile.click();
      expect(studio.insert.mock.calls.at(-1)?.[0]).toBe(type);
    }
  });

  it("mounts in the left Studio module when Inspector V2 is enabled", () => {
    const view = {
      public_id: null, section_name: "New section", status: "draft", activity: "", vertical: "",
      headline_text: "", subheadline_text: null, continue_mode: "button", address_validation_enabled: false,
      content: seededNewSectionContent(),
    };
    const summary = { status: "ok" as const, publishable: true, required_missing_total: 0, required_mapped_total: 0, required_fields_total: 0 };
    const classic = renderSectionStudio(view, summary, "", false, 0);
    expect(classic).not.toContain("data-part-search");
    const v2 = renderSectionStudio(view, summary, "", false, 0, false, [], ctx);
    expect(v2).toContain(`data-studio-module-region="left" data-studio-module="add-part">${addPart.html(ctx)}</div>`);
  });

  it("Enter preserves each current tile's concrete insertion, props, children and starter", () => {
    const { document, input, search, studio } = mountParts();
    for (const tile of tiles) {
      studio.insert.mockClear();
      const starter = "starter" in tile && tile.starter
        ? document.querySelector(`[data-add-starter="${tile.starter}"]`) : null;
      const activate = vi.fn();
      starter?.addEventListener("click", activate);
      search(tile.label);
      input.fire("keydown", { key: "Enter" });
      if (starter) {
        expect(activate, tile.label).toHaveBeenCalledOnce();
        expect(studio.insert).not.toHaveBeenCalled();
      } else {
        expect(studio.insert, tile.label).toHaveBeenCalledOnce();
        const [type, , children, props] = studio.insert.mock.calls[0]!;
        expect(type, tile.label).toBe(tile.defaultType);
        expect(children).toEqual("childTypes" in tile ? tile.childTypes : undefined);
        if (tile.defaultProps || type === "Spacer") expect(props).toEqual(tile.defaultProps);
      }
    }
  });

  it("uses the CMS picture picker before inserting a comparison with the chosen right picture", () => {
    const { input, search, studio } = mountParts();
    search("before/after");
    input.fire("keydown", { key: "Enter" });
    expect(studio.insert).not.toHaveBeenCalled();
    const [picker] = studio.openMediaPicker.mock.calls[0]!;
    picker.input.value = "pictures/right.webp";
    picker.onpick();
    expect(studio.insert).toHaveBeenCalledWith("ImageBlock", { where: "end" }, undefined, { dyn: { compare: { right: "pictures/right.webp" } } });
  });

  it("finds the pop-up and exit-offer editors in the current quote", () => {
    const { search, studio } = mountParts(17);
    // R1: Pop-up inside a section is a palette button that opens the open pop-up section's view.
    const [popupTile] = search(parts.find(entry => entry.id === "part-popup")!.name);
    expect(popupTile?.getAttribute("data-part-id")).toBe("part-popup");
    expect(popupTile?.hasAttribute("href")).toBe(false);
    expect(popupTile?.hasAttribute("data-part-popup")).toBe(true);
    for (const id of ["part-exit-offer"]) {
      const [top] = search(parts.find(entry => entry.id === id)!.name);
      expect(top?.getAttribute("href")).toBe("/admin/leadgen/quotes/17/edit#tab=dyn-popups");
      top!.click();
      expect(studio.insert).not.toHaveBeenCalled();
    }
  });

  it("shows the exported search order and supports moving to and adding a result", () => {
    const { input, search, studio } = mountParts();
    const [line, bars] = search("ChÁrTs");
    input.fire("keydown", { key: "ArrowDown" });
    expect(line?.focused).toBe(true);
    line!.fire("keydown", { key: "ArrowDown" });
    expect(bars?.focused).toBe(true);
    bars!.click();
    expect(studio.insert).toHaveBeenLastCalledWith("Visual", { where: "end" }, undefined, ADD_PART_TYPES["part-bars-chart"]!.defaultProps);
    studio.selected.mockReturnValue({ question_id: "original" });
    input.fire("keydown", { key: "Enter" });
    expect(studio.insert).toHaveBeenLastCalledWith("Visual", { where: "after", ref: "original" }, undefined, ADD_PART_TYPES["part-line-chart"]!.defaultProps);
    expect(studio.select).toHaveBeenCalledWith("added");
    for (const query of ["pict", "cta", "PaYwAlL", "disclosure", "cóunTdówn"]) {
      expect(search(query).map(button => button.getAttribute("data-part-id"))).toEqual(searchParts(query).map(result => result.entryId));
    }
  });

  it("keeps entries findable while their types await registration and restores groups on clear", () => {
    const { root, input, search, studio, results } = mountParts();
    for (const [id] of Object.entries(ADD_PART_TYPES).filter(([, seed]) => !registered.has(seed.type))) {
      const [top] = search(parts.find(entry => entry.id === id)!.name);
      expect(top?.getAttribute("data-part-id")).toBe(id);
      input.fire("keydown", { key: "Enter" });
      expect(root.querySelector("[data-part-count]")?.textContent).toContain("unavailable");
    }
    expect(search("no matching part")).toHaveLength(0);
    expect(input.fire("keydown", { key: "Enter" }).defaultPrevented).toBe(true);
    expect(studio.insert).not.toHaveBeenCalled();
    expect(root.querySelector("[data-part-count]")?.textContent).toBe("No parts found");
    search("");
    expect(results.hidden).toBe(true);
    expect(root.querySelector("[data-part-groups]")?.hidden).toBe(false);
  });
});

// X109 PARTS START EMPTY: every part of the picker through the Studio's own insert, left untouched, drawn on the page.
describe("a new part starts empty", () => {
  const html = renderSectionStudio({
    public_id: "section_new", section_name: "New", status: "active", activity: "Insurance", vertical: "Car",
    headline_text: "Question", subheadline_text: null, continue_mode: "button", address_validation_enabled: false,
    content: { components: [] },
  }, { status: "ok", publishable: true, required_missing_total: 0, required_mapped_total: 0, required_fields_total: 0 }, "", false, 0, false, [], ctx);
  const page = html + SECTION_STUDIO_SCRIPT;
  const cut = (start: string, end: string) => {
    const from = page.indexOf(start), to = page.indexOf(end, from);
    if (from < 0 || to < 0) throw new Error("Missing Studio script: " + start);
    return page.slice(from, to);
  };
  const add = (id: string, extra?: string) => {
    const mark = "  inspectorApi.startEmpty = ";
    const seeds = JSON.parse(/id="lg-component-seeds"[^>]*>([\s\S]*?)<\/script>/.exec(page)![1]!);
    const spec = JSON.parse(JSON.stringify(ADD_PART_TYPES[id]));
    if (extra) spec.type = extra;
    const make = (type: string) => ({ ...structuredClone(seeds[type] ?? {}), type, question_id: "q_new" });
    return JSON.parse(runInNewContext(`(function () { var inspectorApi = {};
      ${page.includes(mark) ? cut(mark, "  inspectorApi.studio = {") : ""}
      ${cut("  function addComponentAt(", "  function insertRelative(")}
      return JSON.stringify(addComponentAt(spec.type, null, null, spec.childTypes, spec.defaultProps)); }())`, {
      spec, state: { content: { components: [] } }, makeNode: make, makeInspectorNode: make, bindForType: () => null,
      isContainerType: () => false, typeMeta: () => ({}), MAX_DEPTH: 4, afterModelChange: () => undefined,
    }));
  };
  const draw = (node: object) => renderSectionComponents([node] as never, getFunnelDesign());
  const nothing = draw({ type: "TextBlock", question_id: "q_new", props: { role: "body", text: "x", dyn: { hidden: true } } });
  const empty = ["part-highlight", "part-picture", "part-iconlist", "part-loading-steps", "part-ring-loader", "part-line-chart",
    "part-bars-chart", "part-cycle", "part-scale", "part-rating", "part-reviews", "part-in-page-progress", "part-plan-stages", "part-story"];
  const examples = /Review text|Reviewer name|Private community|Walks proven|>You|>Low<|>High<|150|>Image<|First stage|Step one|First slide|<svg[^>]*chart/;

  it.each(Object.keys(ADD_PART_TYPES))("%s: no example on the page, and it can be saved", id => {
    const node = add(id);
    if (empty.includes(id)) {
      expect(draw(node)).toBe(nothing);
      const issues = validateSectionContent({ components: [node] }).errors ?? [];
      expect(issues.filter(issue => /starts_empty|props\.(dyn\.icon_list|reviews|stages|steps|slides|number|bars|cycle|start|end|stars)/.test(issue.path))).toEqual([]);
    } else if (id !== "part-beforeafter") expect(draw(node)).not.toMatch(examples);
  });

  it("draws exactly the own contents, and nothing again once they are emptied", () => {
    const reviews = add("part-reviews");
    reviews.props.reviews = [{ stars: 4, text: "Mine", name: "Me" }];
    expect(draw(reviews)).toContain("Mine");
    expect(draw(reviews)).not.toMatch(examples);
    reviews.props.reviews = [{ stars: 5, text: "", name: "" }];
    expect(draw(reviews)).toBe(nothing);
    expect(validateSectionContent({ components: [reviews] }).errors.filter(issue => /reviews/.test(issue.path))).toEqual([]);
    reviews.props.reviews = [];
    expect(draw(reviews)).toBe(nothing);
    const moving = add("part-picture");
    moving.props = { ...moving.props, source: "media", logoMediaId: "__pending__", dyn: { ...moving.props?.dyn, media: { kind: "moving" } } };
    expect(draw(moving)).toBe(nothing);
    moving.props.logoMediaId = "media/own.gif";
    expect(draw(moving)).toContain("own.gif");
    const list = add("part-iconlist");
    list.props.dyn.icon_list.items = [{ title: "Mine" }];
    expect(draw(list)).toContain("Mine");
    expect(draw(list)).not.toMatch(examples);
    const scale = add("part-scale");
    scale.props.start = { num: 70 };
    expect(draw(scale)).not.toBe(nothing);
    expect(draw(scale)).not.toMatch(/>Low<|>High</);
    const number = add("part-highlight");
    number.props.number = { num: 7 };
    expect(draw(number)).toContain("7");
    delete number.props.number;
    expect(draw(number)).toBe(nothing);
  });

  it("adds list rows without example words", () => {
    const script = SECTION_STUDIO_SCRIPT;
    expect(script).toContain("data-r6-reviews-add");
    expect(script).not.toMatch(/push\([^\n]*(Review text|Reviewer name|'Slide '|'Stage ')/);
  });

  it("draws a stored older part with its examples, as before", () => {
    expect(draw({ type: "ImageBlock", question_id: "q_old", props: { source: "media", logoMediaId: "" } })).toContain(">Image</div>");
    const tile = dynLibraryTiles().find(entry => entry.defaultType === "Reviews")!;
    expect(draw({ type: "Reviews", question_id: "q_old", props: tile.defaultProps })).toContain("Reviewer name");
  });
});
