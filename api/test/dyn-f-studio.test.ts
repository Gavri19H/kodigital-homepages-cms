import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { registerDynInspectorGroup, registerDynLibraryTile, type DynInspectorGroup, type DynLibraryTile } from "../src/admin/leadgen/dynamic/slots";
import { SECTION_STUDIO_SCRIPT } from "../src/admin/leadgen/ui-section-studio";
import { __resetDynamicRegistryForTests, registerDynamicLanes, registerDynComponent, registerDynSectionField } from "../src/public/leadgen/dynamic/registry";
import admin from "../src/admin/router";
import { miniDocument, type MiniNode } from "./helpers/mini-dom";
import { call, createDb, env, page, type SqliteDb } from "./helpers/x06-a2-sqlite";

const newPage = "/admin/leadgen/sections/new?inspector=1";
const golden = readFileSync(new URL("./fixtures/dyn-f-studio-golden.html", import.meta.url), "utf8");
let db: SqliteDb;
beforeEach(() => {
  __resetDynamicRegistryForTests();
  registerDynamicLanes([]);
  db = createDb("0084");
});
afterEach(() => {
  db.close();
  __resetDynamicRegistryForTests();
});

const visual: DynLibraryTile = {
  lane: "f", dataName: "visual animation", label: "Visual", defaultType: "Visual", svg: '<svg aria-hidden="true"></svg>',
  defaultProps: { paused: false, duration: 0 },
};
const motion: DynInspectorGroup = {
  lane: "f", key: "reveal", target: { kind: "component", forTypes: ["TextBlock", "ImageBlock"] },
  tab: "motion", title: "Reveal", html: () => '<label>Delay<input name="delay"></label>',
  script: `window.__LG_STUDIO_DYN__.group('reveal', {
    populate(node, root) { root.querySelector('input').value = node.props?.dyn?.reveal?.delay ?? ''; },
    collect(node, root) {
      const delay = root.querySelector('input').value;
      if (delay === '') { if (node.props?.dyn) delete node.props.dyn.reveal; }
      else { node.props ??= {}; node.props.dyn ??= {}; node.props.dyn.reveal = { delay: Number(delay) }; }
    }
  });`,
};
const section: DynInspectorGroup = {
  lane: "f", key: "popup", target: { kind: "section" }, tab: "content", title: "Pop-up settings",
  html: () => '<label>Show as a pop-up<input name="popup" type="checkbox"></label>',
  script: `window.__LG_STUDIO_DYN__.group('popup', {
    populate(section, root) { root.querySelector('input').checked = section.display_mode === 'popup'; },
    collect(section, root) {
      if (root.querySelector('input').checked) {
        section.dyn ??= {}; section.dyn.popup = { enabled: true };
        section.display_mode = 'popup'; section.continue_timing = { delay_ms: 0 };
      } else {
        if (section.dyn) delete section.dyn.popup;
        delete section.display_mode; delete section.continue_timing;
      }
    }
  });`,
};

function islandFunction(script: string, name: string): string {
  const start = script.indexOf("  function " + name + "(");
  const firstLine = script.slice(start, script.indexOf("\n", start));
  if (start >= 0 && firstLine.endsWith("}")) return firstLine;
  const end = script.indexOf("\n  }", start);
  if (start < 0 || end < 0) throw new Error("Missing Studio function " + name);
  return script.slice(start, end + "\n  }".length);
}

type Node = { type: string; question_id: string; props?: Record<string, unknown> };
type Payload = { content_json: string; dyn?: Record<string, unknown>; display_mode?: string; continue_timing?: unknown };

// Exercise the served island's registration, tab switch and save functions
// against its SSR controls. The canvas and the browser's first paint are separate lanes.
function studio(html: string) {
  const document = miniDocument(html);
  const script = document.querySelectorAll("script").at(-1)!.textContent;
  const start = script.indexOf("  var dataEl = document.getElementById('lg-section-data')");
  const end = script.indexOf("  var componentSeeds = {};", start);
  if (start < 0 || end < 0) throw new Error("Missing Studio bootstrap");
  let selected: Node | null = null;
  const error = vi.fn();
  const fetch = vi.fn((path: string) => admin.request(path, {}, env(db)));
  const types = JSON.parse(document.getElementById("lg-studio-meta")!.textContent).types;
  const functions = ["availableTabsFor", "setInspectorTab", "collectSection", "cleanupEmpty", "cloneJson"]
    .map(name => islandFunction(script, name)).join("\n");
  const controls = runInNewContext(`(function () {
    ${script.slice(start, end)}
    ${functions}
    return { state, availableTabsFor, setInspectorTab, collectSection };
  }())`, {
    document, window: {}, console: { error }, fetch, showRefusal: vi.fn(), selectedNode: () => selected,
    scopeState: "section", currentInspectorTab: "content", typeMeta: (type: string) => types[type] ?? {},
    RULES_EXCLUDED_TEXT_TYPES: { TextBlock: 1 }, FRAME_SCOPE_STUDIO_TYPES: {}, markDirty: vi.fn(),
    afterModelChange: vi.fn(), trimStr: (value: string) => value.trim(),
  }) as {
    state: { content: { components: Node[] } }; availableTabsFor(node: Node | null): string[];
    setInspectorTab(key: string): void; collectSection(): Payload;
  };
  return {
    ...controls, document, script, fetch, error,
    select(node: Node | null, tab: string) { selected = node; controls.setInspectorTab(tab); },
  };
}

it("serves the pre-edit Studio page and serializes the original payload byte for byte with empty slots", async () => {
  const html = await page(db, newPage);
  (await import("node:fs")).writeFileSync("/private/tmp/guyRelAFix/83.dump", html);
  expect(Buffer.from(html).equals(Buffer.from(golden))).toBe(true);
  expect(JSON.stringify(studio(html).collectSection())).toBe(JSON.stringify(studio(golden).collectSection()));
});

it("appends a collapsed Dynamic group using the existing tile markup and insert data", async () => {
  registerDynLibraryTile(visual);
  const tileOnly = await page(db, newPage);
  expect(tileOnly).not.toContain('data-studio-inspector-tab="motion"');
  expect(tileOnly).not.toContain("window.__LG_STUDIO_DYN__");
  registerDynInspectorGroup(motion);
  registerDynInspectorGroup(section);
  const doc = miniDocument(await page(db, newPage));
  const group = doc.querySelectorAll("[data-library-group]").at(-1)!;
  expect(group.getAttribute("data-library-group")).toBe("dynamic");
  expect(group.querySelector("[data-library-group-toggle]")!.getAttribute("aria-expanded")).toBe("false");
  expect(group.textContent).toContain("Dynamic");
  expect(group.textContent).toContain("Animations, visuals, checkout and more — styled by the theme");
  expect(group.querySelector("[data-library-items]")!.hidden).toBe(true);
  const tile = group.querySelector("[data-tile]")!;
  expect(tile.getAttribute("data-name")).toBe("visual animation");
  expect(tile.getAttribute("data-add-component")).toBe("Visual");
  expect(tile.getAttribute("aria-label")).toBe("Add Visual");
  expect(tile.getAttribute("draggable")).toBe("true");
  expect(JSON.parse(tile.getAttribute("data-add-props")!)).toEqual({ paused: false, duration: 0 });
});

it("recognizes a registered tile's type and maps its rendered mount back to the authored node", async () => {
  registerDynLibraryTile(visual);
  registerDynComponent({
    lane: "f", type: "Visual", catalog: { category: "content", scope: "unit", produces: "", tokenSlots: [] },
    validate: () => [], project: node => node, packs: [], renderServer: () => "<span>Visual</span>",
  });
  const node = { type: "Visual", id: "v_mount", question_id: "q_visual", props: visual.defaultProps };
  const content = { components: [node] };
  const created = await call(db, "POST", "/api/admin/leadgen/sections", {
    section_name: "Visual", headline_text: "Visual", activity: "quote_funnel", vertical: "life",
    content_json: JSON.stringify(content),
  });
  expect(created.status, JSON.stringify(created.json)).toBe(201);
  const doc = miniDocument(await page(db, "/admin/leadgen/sections/" + created.json.public_id + "/edit"));
  expect(JSON.parse(doc.getElementById("lg-studio-meta")!.textContent).types.Visual)
    .toMatchObject({ label: "Visual", scope: "unit" });
  const canvas = miniDocument(doc.getElementById("lg-studio-canvas-frame")!.getAttribute("srcdoc")!);
  const script = doc.querySelectorAll("script").at(-1)!.textContent;
  expect(islandFunction(script, "applyCanvasDecoration")).toContain("bindDynCanvasTargets(region)");
  runInNewContext(islandFunction(script, "bindDynCanvasTargets") + "\nbindDynCanvasTargets(region);", {
    region: canvas, state: { content }, walkTree: (nodes: Node[], _depth: number, visit: (n: Node) => void) => nodes.forEach(visit),
  });
  const mount = canvas.querySelector('[data-lg-dyn-id="v_mount"]')!;
  expect([mount.getAttribute("data-component-type"), mount.getAttribute("data-question-id")]).toEqual(["Visual", "q_visual"]);
});

it("puts each registered block in its tab and gates Motion by the selected type", async () => {
  registerDynInspectorGroup(section);
  registerDynInspectorGroup({ ...motion, key: "appearance", tab: "style", target: { kind: "component", forTypes: "*" }, script: "" });
  expect(await page(db, newPage)).not.toContain('data-studio-inspector-tab="motion"');
  registerDynInspectorGroup(motion);
  const html = await page(db, newPage);
  expect(html.includes(SECTION_STUDIO_SCRIPT)).toBe(true);
  const ui = studio(html);
  const tab = ui.document.querySelector('.studio-tabs [role="tab"][data-studio-inspector-tab="motion"]')!;
  expect(tab.textContent).toBe("Motion");
  for (const [key, panel, target, types] of [
    ["reveal", "motion", "component", "TextBlock,ImageBlock"], ["appearance", "style", "component", "*"],
    ["popup", "content", "section", "*"],
  ]) {
    const root = ui.document.querySelector(`[data-studio-panel="${panel}"] .lg-dyn-group[data-dyn-group="${key}"]`)!;
    expect([root.getAttribute("data-dyn-tab"), root.getAttribute("data-dyn-target"), root.getAttribute("data-dyn-types"), root.hidden])
      .toEqual([panel, target, types, true]);
  }
  expect(islandFunction(ui.script, "availableTabsFor")).toContain("tabs.push('motion')");
  expect(islandFunction(ui.script, "populateInspector")).toContain("setInspectorTab(currentInspectorTab)");
  expect(islandFunction(ui.script, "setInspectorTab")).toContain("populateDynGroups(");
  expect(islandFunction(ui.script, "collectSection")).toContain("collectDynGroups(");
  expect(ui.script).toContain("impl.populate(node, rootEl)");
  expect(ui.script).toContain("impl.collect(node, rootEl)");
  for (const group of [motion, section]) {
    expect(ui.script).toContain(group.script);
    expect(ui.script.indexOf("window.__LG_STUDIO_DYN__ =")).toBeLessThan(ui.script.indexOf(group.script));
  }
  expect(ui.availableTabsFor({ type: "TextBlock", question_id: "a" })).toContain("motion");
  expect(ui.availableTabsFor({ type: "ContinueButton", question_id: "b" })).not.toContain("motion");
  expect(ui.availableTabsFor(null)).toEqual(["content"]);
  __resetDynamicRegistryForTests();
  registerDynamicLanes([]);
  expect((await page(db, newPage)) === golden).toBe(true);
});

it("binds a shared group to the right component across tab and selection changes", async () => {
  registerDynInspectorGroup(motion);
  registerDynInspectorGroup(section);
  const ui = studio(await page(db, newPage));
  const first = { type: "TextBlock", question_id: "first", props: { text: "First" } };
  const second = { type: "TextBlock", question_id: "second", props: { dyn: { reveal: { delay: 8 } } } };
  ui.state.content.components = [first, second];
  const root = ui.document.querySelector('[data-dyn-group="reveal"]')!;
  const input = root.querySelector("input")!;
  ui.select(first, "motion");
  expect(root.hidden).toBe(false);
  expect(input.value).toBe("");
  input.value = "0";
  ui.select(second, "content");
  expect(root.hidden).toBe(true);
  ui.select(second, "motion");
  expect(input.value).toBe("8");
  input.value = "";
  const saved = ui.collectSection();
  expect(JSON.parse(saved.content_json).components).toEqual([
    { ...first, props: { text: "First", dyn: { reveal: { delay: 0 } } } },
    { type: "TextBlock", question_id: "second" },
  ]);
  for (const key of ["dyn", "display_mode", "continue_timing"]) expect(saved).not.toHaveProperty(key);
  expect(ui.fetch).not.toHaveBeenCalled();
});

it("commits a focused edit to the outgoing question before rebuilding the shared inspector", async () => {
  registerDynInspectorGroup({
    lane: "f", key: "media", target: { kind: "component", forTypes: ["FreeTextQuestion"] },
    tab: "content", title: "Media", html: () => '<input name="kind"><div data-caption></div>',
    script: `window.__LG_STUDIO_DYN__.group('media', {
      populate: function (node, root) {
        var media = node.props.dyn.media;
        root.querySelector('[name="kind"]').value = media.kind;
        var row = root.querySelector('[data-caption]');
        if (row.firstChild) { row.removeChild(row.firstChild); }
        var input = document.createElement('input');
        input.value = media.caption;
        row.appendChild(input);
      },
      collect: function (node, root) {
        node.props.dyn.media = {
          kind: root.querySelector('[name="kind"]').value,
          caption: root.querySelector('[data-caption]').querySelector('input').value
        };
      }
    });`,
  });
  const ui = studio(await page(db, newPage));
  const first = { type: "FreeTextQuestion", question_id: "first", props: { dyn: { media: { kind: "image", caption: "First" } } } };
  const secondMedia = { kind: "video", caption: "Second" };
  const second = { type: "FreeTextQuestion", question_id: "second", props: { dyn: { media: secondMedia } } };
  ui.state.content.components = [first, second];
  ui.select(first, "content");
  const root = ui.document.querySelector('[data-dyn-group="media"]')!;
  const row = root.querySelector("[data-caption]")!;
  const input = row.querySelector("input")!;

  // Supply the browser's pending change on either explicit blur or removal of the focused input.
  const doc = Object.assign(ui.document, { activeElement: input as MiniNode | null });
  Object.assign(root, { contains: (node: MiniNode) => root.all().includes(node) });
  const blur = () => { doc.activeElement = null; input.fire("change"); };
  Object.assign(input, { blur });
  const removeChild = row.removeChild.bind(row);
  row.removeChild = child => {
    if (doc.activeElement === child) blur();
    return removeChild(child);
  };
  const committed = vi.fn(() => first.props.dyn.media);
  root.addEventListener("change", committed);
  input.value = "Edited";
  ui.select(second, "content");

  expect(committed).toHaveReturnedWith({ kind: "image", caption: "Edited" });
  expect(first.props.dyn.media).toEqual({ kind: "image", caption: "Edited" });
  expect(second.props.dyn.media).toBe(secondMedia);
  expect(row.querySelector("input")!.value).toBe("Second");
  expect(ui.error).not.toHaveBeenCalled();
});

it("exposes section-only Motion separately from a wildcard component group", async () => {
  registerDynInspectorGroup({ ...section, tab: "motion" });
  const node = { type: "Spacer", question_id: "q_space" };
  const sectionOnly = studio(await page(db, newPage));
  expect(sectionOnly.availableTabsFor(null)).toEqual(["motion"]);
  expect(sectionOnly.availableTabsFor(node)).not.toContain("motion");
  registerDynInspectorGroup({ ...motion, target: { kind: "component", forTypes: "*" } });
  const ui = studio(await page(db, newPage));
  expect(ui.availableTabsFor(node)).toContain("motion");
  const popup = ui.document.querySelector('[data-dyn-group="popup"]')!;
  const reveal = ui.document.querySelector('[data-dyn-group="reveal"]')!;
  ui.select(null, "motion");
  expect([popup.hidden, reveal.hidden]).toEqual([false, true]);
  ui.select(node, "motion");
  expect([popup.hidden, reveal.hidden]).toEqual([true, false]);
});

it("creates, reopens and clears section settings through the section API", async () => {
  registerDynSectionField({ lane: "f", key: "popup", validate: () => [], project: value => value, packs: [] });
  registerDynInspectorGroup(section);
  const ui = studio(await page(db, newPage));
  ui.select(null, "content");
  const check = (view: typeof ui) => view.document.querySelector('[data-dyn-group="popup"] input')!;
  check(ui).checked = true;
  const payload = ui.collectSection();
  const fields = { dyn: { popup: { enabled: true } }, display_mode: "popup", continue_timing: { delay_ms: 0 } };
  expect(payload).toMatchObject(fields);
  const api = "/api/admin/leadgen/sections";
  const created = await call(db, "POST", api, {
    ...payload, section_name: "Pop-up", activity: "quote_funnel", vertical: "life", headline_text: "Ready?",
  });
  expect(created.status, JSON.stringify(created.json)).toBe(201);
  expect(created.json).toMatchObject(fields);
  const id = String(created.json.public_id);
  const reopened = studio(await page(db, "/admin/leadgen/sections/" + id + "/edit?inspector=1"));
  reopened.select(null, "content");
  await vi.waitFor(() => expect(check(reopened).checked).toBe(true));
  expect(reopened.fetch.mock.calls.map(([path]) => path)).toEqual([api + "/" + id]);
  check(reopened).checked = false;
  const cleared = await call(db, "PATCH", api + "/" + id, { ...reopened.collectSection(), activity: "quote_funnel", vertical: "life" });
  expect(cleared.status, JSON.stringify(cleared.json)).toBe(200);
  for (const key of Object.keys(fields)) expect(cleared.json).not.toHaveProperty(key);
});

it("logs a failing group and still collects the other settings", async () => {
  registerDynInspectorGroup({
    ...section, key: "broken", script: `window.__LG_STUDIO_DYN__.group('broken', {
      populate() {}, collect(node) { node.dyn = { invalid: true }; throw new Error('broken group'); }
    });`,
  });
  registerDynInspectorGroup({
    ...section, key: "bad-populate", script: `window.__LG_STUDIO_DYN__.group('bad-populate', {
      populate() { throw new Error('could not populate'); }, collect() {}
    });`,
  });
  registerDynInspectorGroup(section);
  const ui = studio(await page(db, newPage));
  ui.select(null, "content");
  ui.document.querySelector('[data-dyn-group="popup"] input')!.checked = true;
  const saved = ui.collectSection();
  expect(saved.display_mode).toBe("popup");
  expect(saved.dyn).toEqual({ popup: { enabled: true } });
  expect(ui.error).toHaveBeenCalledWith("Studio group", "broken", "collect", expect.objectContaining({ message: "broken group" }));
  expect(ui.error).toHaveBeenCalledWith("Studio group", "bad-populate", "populate", expect.objectContaining({ message: "could not populate" }));
});
