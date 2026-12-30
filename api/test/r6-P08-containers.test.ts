// The saved WF P2 scratch gift and Walk 41 stack, retaining their children and other settings through editor saves.
import { studioEvents } from "./helpers/mini-dom";
import { existsSync, readFileSync } from "node:fs";
import { Script } from "node:vm";
import { buildSync } from "esbuild";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { inspectorClientScript, renderInspectorV2 } from "../src/admin/leadgen/inspector/engine";
import { renderComponent } from "../src/public/leadgen/components/presets";
import { validateSectionContent, type LeadgenComponentNode } from "../src/public/leadgen/components/content-schema";
import { toPublicComponent } from "../src/public/leadgen/config-dto";
import { defaultFunnelDesign } from "../src/public/leadgen/designs/default-funnel/tokens";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { dynOptionGroups } from "../src/public/leadgen/dynamic/registry";
import { miniDocument, type MiniNode } from "./helpers/mini-dom";

type Fields = Record<string, any>;
type Node = LeadgenComponentNode & { props: { dyn: Fields }; children: LeadgenComponentNode[] };
type Api = { select(node: Node): void; collect(node: Node): { changed: boolean; record: Node }; changes(): { path: string }[] };
const snapshot = new URL("./fixtures/prod-config-fixture/leadgen_sections.json", import.meta.url);
const popup = "lgs_01M9AXS6A8W666PJ4N1W8SGTT9";
const fallback: Record<string, Fields> = {
  q_mxeqsg5r_ldx: { type: "CardPanel", question_id: "q_mxeqsg5r_ldx", children: [
    { type: "TextBlock", question_id: "q_mxeqsgzd_13ds", props: { role: "heading", text: "69 %" }, layout: { align: "center" } },
    { type: "TextBlock", question_id: "q_mxeqsj8m_hhrz", props: { role: "body", text: "discount on your Military Walking Plan" }, layout: { align: "center" } },
  ], props: { dyn: { scratch: { cover: "success", popup, hint: true, confetti: true } } } },
  q_mxeg15lv_dp0a: { type: "Stack", question_id: "q_mxeg15lv_dp0a", children: [
    { type: "ImageBlock", question_id: "q_mxdxtsb8_2mld", props: { logoMediaId: "2026/12/08/30f73def-12e6-4d55-9072-1b4db7f430d4.png", alt: "Karen before and after her first month" } },
    { type: "TextBlock", question_id: "q_mxeg16lt_2tu6", props: { role: "body", text: "Karen, -15lbs (~7kg) in 1 month*", dyn: { highlight: { words: ["-15lbs (~7kg)"], colours: { "-15lbs (~7kg)": "error" } } } } },
  ], props: { dyn: { over_picture: { picture: "first", place: "bottom", backing: "card" } } } },
};
const storedRows: { id: number; content_json: string }[] = existsSync(snapshot) ? JSON.parse(readFileSync(snapshot, "utf8")) : [];
function saved(sectionId: number, id: string): Node {
  if (!storedRows.length) return structuredClone(fallback[id]) as Node;
  const row = storedRows.find(item => item.id === sectionId)!;
  const walk = (nodes: Node[]): Node[] => nodes.flatMap(node => [node, ...walk((node.children ?? []) as Node[])]);
  return walk(JSON.parse(row.content_json).components).find(node => node.question_id === id)!;
}
function scratch(entry: string): Node {
  const gift = saved(125, "q_mxeqsg5r_ldx");
  if (entry !== "part-group") return gift;
  const group = saved(101, "q_mxeg15lv_dp0a");
  delete group.props.dyn.over_picture;
  group.props.dyn.scratch = structuredClone(gift.props.dyn.scratch);
  return group;
}
vi.hoisted(() => { vi.stubGlobal("__LG_DYN_LANES_OFF__", false); });
afterAll(() => vi.unstubAllGlobals());
let script: Script;
let panels: string;
beforeAll(() => {
  ensureDynamicRegistered();
  panels = renderInspectorV2({ live: true, quoteId: null, sectionPublicId: null }, { entries: ["part-scratch", "part-card", "part-group"] });
  script = new Script(inspectorClientScript() + "\nwindow.__LG_INSPECTOR__");
});
function check(node: Node) { return validateSectionContent({ components: [node] }).errors; }
function open(entry: string, node: Node, preview?: ReturnType<typeof miniDocument>) {
  expect(check(node)).toEqual([]);
  const document = miniDocument((preview ? '<iframe id="lg-studio-canvas-frame"></iframe>' : "") + panels);
  if (preview) {
    const frame = document.getElementById("lg-studio-canvas-frame")!;
    Object.assign(frame, { contentDocument: preview });
  }
  for (const panel of document.querySelectorAll("[data-insp-entry]")) {
    Object.assign(panel, { insertBefore(child: MiniNode, before: MiniNode | null) {
      if (!before) return panel.appendChild(child);
      child.parentNode?.removeChild(child);
      panel.childNodes.splice(panel.childNodes.indexOf(before), 0, child);
      child.parentNode = panel;
      return child;
    } });
  }
  const api: Api = script.runInNewContext({ document, window: { addEventListener() {} }, selectedNode: () => node,
    fetch: async () => ({ ok: true, json: async () => ({}) }), URL, URLSearchParams, Event });
  if (preview) Object.assign(api, { studio: { ...studioEvents, state: () => ({ content: { components: [node] } }) } });
  const original = JSON.stringify(node);
  api.select(node);
  const panel = document.querySelector('[data-insp-entry="' + entry + '"]')!;
  if (panel.hidden) {
    const jump = document.querySelector('[data-insp-entry="part-scratch"] [data-insp-view="' + entry + '"]');
    expect(jump, "open underlying container settings on the real scratch shape").toBeTruthy();
    jump!.click();
  }
  expect(panel.hidden).toBe(false);
  expect(api.changes()).toEqual([]);
  expect(api.collect(node)).toEqual({ changed: false, record: node });
  expect(JSON.stringify(node)).toBe(original);
  return {
    paths: () => api.changes().map(item => item.path),
    field(suffix: string) {
      const field = panel.querySelector('[data-insp-control="' + entry + "/" + suffix + '"]')!;
      const tabName = field.closest('[data-insp-tab]')!.getAttribute('data-insp-tab');
      panel.querySelector('[data-insp-tab-btn="' + tabName + '"]')!.click();
      expect(field.hidden, suffix).toBe(false);
      expect(field.hasAttribute("data-insp-pending"), suffix).toBe(false);
      return field;
    },
    expectUnchanged() {
      expect(api.collect(node)).toEqual({ changed: false, record: node });
      expect(api.changes()).toEqual([]);
    },
    expectEdit(mutate: (copy: Node) => void) {
      const expected = structuredClone(node);
      mutate(expected);
      const result = api.collect(node);
      expect(result).toEqual({ changed: true, record: expected });
      expect(check(result.record)).toEqual([]);
      expect(JSON.stringify(node)).toBe(original);
      return result.record;
    },
  };
}
const settings = "content/settings-for-the-chosen-way/scratch-";
function chip(field: MiniNode, label: string) {
  const button = field.querySelectorAll("button").find(button => button.textContent === label);
  expect(button, label).toBeTruthy();
  return button!;
}
for (const entry of ["part-card", "part-group"]) {
  it(entry + " starts the catalogue gap with a first reveal and preserves explicit and inherited legacy gaps", () => {
    const plain = scratch(entry);
    delete plain.props.dyn.scratch;
    const editor = open(entry, plain);
    const gap = entry === "part-card" ? 0.3 : 0.2;
    chip(editor.field("animation/parts-inside-appear"), "One by one").click();
    expect(editor.field("animation/gap-between-them").querySelector("input")!.value).toBe(String(gap));
    editor.expectEdit(copy => { copy.props.dyn.limit = { reveal: "one_by_one", gap_s: gap }; });
    expect(editor.paths()).toEqual(["props.dyn.limit"]);
    for (const explicit of [true, false]) {
      const legacy = structuredClone(plain);
      legacy.props.dyn.limit = { reveal: "one_by_one", ...(explicit ? { gap_s: 0.4 } : {}) };
      const existing = open(entry, legacy);
      const value = existing.field("animation/gap-between-them").querySelector("input")!;
      expect(value.value).toBe("0.4");
      value.fire("input");
      existing.expectUnchanged();
    }
  });
  it(entry + " restores absent or explicit Off markers when an author reverses a scratch toggle", () => {
    for (const explicit of [true, false]) {
      const node = scratch(entry);
      for (const [suffix, key] of [["hand-hint-until-the-first-touch","hint"], ["confetti-on-reveal","confetti"]]) {
        if (explicit) node.props.dyn.scratch[key!] = false; else delete node.props.dyn.scratch[key!];
        const editor = open(entry, node);
        const input = editor.field(settings + suffix).querySelector("input")!;
        expect(input.checked).toBe(false);
        input.checked = true; input.fire("change");
        input.checked = false; input.fire("change");
        editor.expectUnchanged();
      }
    }
  });
  describe(entry, () => {
    it("edits just the reveal gap on a one-by-one container", () => {
      const node = scratch(entry);
      delete node.props.dyn.scratch;
      node.props.dyn.limit = { reveal: "one_by_one", gap_s: 0.7, max: 3 };
      const ui = open(entry, node);
      const input = ui.field("animation/gap-between-them").querySelector("input")!;
      expect(input.value).toBe("0.7");
      input.value = "1.1"; input.fire("input");
      ui.expectEdit(copy => { copy.props.dyn.limit.gap_s = 1.1; });
      node.props.dyn.limit.gap_s = 5.1;
      expect(check(node).some(error => error.path.endsWith(".gap_s"))).toBe(true);
    });
    it("edits just the scratch cover text", () => {
      const node = scratch(entry);
      node.props.dyn.scratch.text = "Hello";
      const ui = open(entry, node);
      const input = ui.field(settings + "text-on-the-cover").querySelector("input")!;
      expect(input.value).toBe("Hello");
      input.value = "Your gift"; input.fire("input");
      ui.expectEdit(copy => { copy.props.dyn.scratch.text = "Your gift"; });
      node.props.dyn.scratch.text = "x".repeat(81);
      expect(check(node).some(error => error.path.endsWith(".text"))).toBe(true);
    });
    it.each([["hand-hint-until-the-first-touch", "hint"], ["confetti-on-reveal", "confetti"]])("edits just %s", (suffix, key) => {
      const node = scratch(entry);
      const ui = open(entry, node);
      const input = ui.field(settings + suffix).querySelector("input")!;
      expect(input.checked).toBe(true);
      input.checked = false; input.fire("change");
      ui.expectEdit(copy => { copy.props.dyn.scratch[key] = false; });
      node.props.dyn.scratch[key] = "yes";
      expect(check(node).some(error => error.path.endsWith("." + key))).toBe(true);
    });
    it("preserves the saved theme role and switches only the cover to the first image", () => {
      const node = scratch(entry);
      if (entry === "part-card") node.children.push(saved(101, "q_mxeg15lv_dp0a").children[0]!);
      const ui = open(entry, node);
      const field = ui.field(settings + "cover");
      expect(chip(field, "A theme colour").getAttribute("aria-pressed")).toBe("true");
      expect(field.querySelector("select")!.value).toBe("success");
      chip(field, "The first picture inside").click();
      ui.expectEdit(copy => { copy.props.dyn.scratch.cover = "picture"; });
      node.props.dyn.scratch.cover = "no-such-role";
      expect(check(node).some(error => error.path.endsWith(".cover"))).toBe(true);
    });
    it("keeps a saved popup while loading and allows clearing only the popup", () => {
      const node = scratch(entry);
      const ui = open(entry, node);
      const select = ui.field(settings + "when-revealed-open").querySelector("select")!;
      expect(select.value).toBe(popup);
      select.value = ""; select.fire("change");
      ui.expectEdit(copy => { delete copy.props.dyn.scratch.popup; });
      node.props.dyn.scratch.popup = "bad popup";
      expect(check(node).some(error => error.path.endsWith(".popup"))).toBe(true);
    });
  });
}

it("renders every card border on the visitor and removes the override for Card colour", () => {
  const node = scratch("part-card");
  delete node.props.dyn.scratch;
  expect(node.props.dyn).not.toHaveProperty("card_border");
  for (const [label, stored, css] of [
    ["None", "none", "border:0"], ["Neutral", "neutral", "--lg-dyn-role-border"],
    ["Brand", "brand", "--lg-dyn-role-brand_primary"], ["Accent", "accent", "--lg-dyn-role-accent"],
  ]) {
    const ui = open("part-card", node);
    const field = ui.field("style/border");
    expect(chip(field, "Card colour").getAttribute("aria-pressed")).toBe("true");
    chip(field, label!).click();
    const edited = ui.expectEdit(copy => { copy.props.dyn.card_border = stored; });
    expect(renderComponent(edited, defaultFunnelDesign)).toContain(css);
    const changed = open("part-card", edited);
    chip(changed.field("style/border"), "Card colour").click();
    changed.expectEdit(copy => { delete copy.props.dyn.card_border; });
  }
  node.props.dyn.card_border = "green";
  expect(check(node).some(error => error.path.endsWith(".card_border"))).toBe(true);
});
it("offers stars alongside the saved confetti flag, validates the new value, loads its pack on demand", () => {
  const node = scratch("part-scratch");
  expect(node.props.dyn).not.toHaveProperty("scratch_stars");
  const ui = open("part-scratch", node);
  const field = ui.field("animation/celebrate-on-reveal");
  expect(chip(field, "Confetti").getAttribute("aria-pressed")).toBe("true");
  chip(field, "Stars").click();
  const edited = ui.expectEdit(copy => { delete copy.props.dyn.scratch.confetti; copy.props.dyn.scratch_stars = true; });
  expect(toPublicComponent(edited).dyn).toMatchObject({ scratch_stars: true });
  const group = dynOptionGroups().find(g => g.key === "scratch_stars")!;
  expect(group.packs).toContain("r6-p08");
  node.props.dyn.scratch_stars = "sparkles";
  expect(check(node).some(error => error.path.endsWith(".scratch_stars"))).toBe(true);
});
it.each(["when-revealed", "price-list", "pop-up"])("edits only the selected scratch action or destination from %s", suffix => {
  const node = scratch("part-scratch");
  const list = { do: "price_list", list: "exit_discount", then_screen: "old-screen" };
  node.props.dyn.scratch.on_reveal = [list, { do: "continue" }];
  const ui = open("part-scratch", node);
  const field = ui.field("action/" + suffix);
  if (suffix === "when-revealed") {
    expect(chip(field, "Turn on the Continue button").getAttribute("aria-pressed")).toBe("true");
    chip(field, "Turn on the Continue button").click();
    ui.expectEdit(copy => { copy.props.dyn.scratch.on_reveal = [list]; });
  } else {
    const select = field.querySelector("select")!;
    expect(select.value).toBe(suffix === "price-list" ? "exit_discount" : popup);
    const listOption = select.querySelector('option[value="exit_discount"]');
    select.value = ""; select.fire("change");
    ui.expectEdit(copy => {
      if (suffix === "price-list") copy.props.dyn.scratch.on_reveal = [
        { do: "go_to", screen: "old-screen" }, { do: "continue" },
      ];
      else delete copy.props.dyn.scratch.popup;
    });
    if (suffix === "price-list") {
      expect(chip(ui.field("action/when-revealed"), "Go to a chosen screen").getAttribute("aria-pressed")).toBe("true");
      select.appendChild(listOption!);
      select.value = "exit_discount"; select.fire("change");
      ui.expectUnchanged();
    }
  }
  node.props.dyn.scratch.on_reveal = { do: "price_list", list: "bad key" };
  expect(check(node).some(error => error.path.includes(".on_reveal"))).toBe(true);
});

for (const entry of ["part-card", "part-group"]) {
  it(entry + " shows scratch fields only in scratch mode and preserves a saved non-default cover on re-pick", () => {
    const plain = scratch(entry);
    delete plain.props.dyn.scratch;
    const layout = open(entry, plain);
    const mode = layout.field("content/show-the-parts-as");
    const panel = mode.closest("[data-insp-entry]")!;
    const scratchRows = panel.querySelectorAll("[data-insp-control]").filter(row => row.getAttribute("data-insp-control")?.includes("/scratch-"));
    expect(scratchRows).toHaveLength(5);
    expect(scratchRows.every(row => row.hidden)).toBe(true);
    chip(mode, "Scratch to reveal").click();
    expect(scratchRows.every(row => !row.hidden)).toBe(true);
    const picture = plain.children?.some(child => child.type === "ImageBlock");
    expect(layout.field(settings + "text-on-the-cover").querySelector("input")!.value).toBe("Scratch to reveal");
    expect(layout.field(settings + "hand-hint-until-the-first-touch").querySelector("input")!.checked).toBe(true);
    expect(chip(layout.field(settings + "cover"), picture ? "The first picture inside" : "A theme colour")
      .getAttribute("aria-pressed")).toBe("true");
    layout.expectEdit(copy => { copy.props.dyn.scratch = {
      cover: picture ? "picture" : "brand_primary", text: "Scratch to reveal", hint: true,
    }; });
    expect(layout.paths()).toEqual(["props.dyn.scratch"]);

    const existing = scratch(entry);
    const layoutView = open(entry, existing);
    const scratchMode = layoutView.field("content/show-the-parts-as");
    expect(chip(scratchMode, "Scratch to reveal").getAttribute("aria-pressed")).toBe("true");
    chip(scratchMode, "Scratch to reveal").click();
    layoutView.expectUnchanged();
  });
  it(entry + " turns off the reveal gap and keeps any other limit", () => {
    for (const hasMax of [true, false]) {
      const node = scratch(entry);
      delete node.props.dyn.scratch;
      node.props.dyn.limit = { reveal: "one_by_one", gap_s: 0.9, ...(hasMax ? { max: 3 } : {}) };
      const ui = open(entry, node);
      chip(ui.field("animation/parts-inside-appear"), "All at once").click();
      ui.expectEdit(copy => {
        if (hasMax) copy.props.dyn.limit = { max: 3 };
        else delete copy.props.dyn.limit;
      });
    }
  });
}

it("draws the saved cover, text and hand in the Studio canvas without changing the part", () => {
  const node = scratch("part-scratch");
  node.props.dyn.scratch.text = "<Your gift>";
  const preview = miniDocument(renderComponent(node, defaultFunnelDesign));
  open("part-scratch", node, preview);
  const cover = preview.querySelector("[data-lg-scratch-preview]");
  expect(cover).toBeTruthy();
  expect(cover!.textContent).toContain("<Your gift>");
  expect(cover!.style.cssText).toContain("--lg-dyn-role-success");
  expect(cover!.querySelector("[data-lg-scratch-hint]")).toBeTruthy();
  expect(cover!.querySelector("your")).toBeNull();
});
it("previews the exact chosen gap between successive saved container children", () => {
  const node = scratch("part-card");
  delete node.props.dyn.scratch;
  node.props.dyn.limit = { reveal: "one_by_one", gap_s: 1.1 };
  const preview = miniDocument(renderComponent(node, defaultFunnelDesign));
  const delays: number[] = [];
  for (const child of preview.querySelectorAll("[data-question-id]")) {
    Object.assign(child, { animate: (_frames: unknown[], options: { delay: number }) => { delays.push(options.delay); } });
  }
  open("part-card", node, preview);
  expect(delays).toEqual([0, 1100]);
});
it("runs the Stars visitor pack on this card's reveal only, including keyboard opens and reduced motion", () => {
  const bundle = buildSync({ entryPoints: ["src/public/leadgen/dynamic/r6-p08/client/pack.ts"], bundle: true, write: false, format: "iife" }).outputFiles[0]!.text;
  for (const reduced of [false, true]) {
    const node = scratch("part-scratch");
    node.props.dyn.scratch_stars = true;
    delete node.props.dyn.scratch.confetti;
    const document = miniDocument(renderComponent(node, defaultFunnelDesign));
    const host = document.querySelector('[data-question-id="' + node.question_id + '"]')!;
    const cover = document.createElement("canvas");
    cover.setAttribute("data-lg-scratch-cover", "");
    host.appendChild(cover);
    let observe: ((records: { target: MiniNode }[]) => void) | undefined;
    let decorate: ((comp: unknown, el: MiniNode) => void) | undefined;
    const window = { matchMedia: () => ({ matches: reduced }), setTimeout: vi.fn(), __LG_DYN__: {
      register: (_lane: string, hooks: { decorateComponent: typeof decorate }) => { decorate = hooks.decorateComponent; },
    } };
    new Script(bundle).runInNewContext({ window, document, MutationObserver: class {
      constructor(callback: typeof observe) { observe = callback; }
      observe() {} disconnect() {}
    } });
    decorate!(toPublicComponent(node), host);
    observe!([{ target: cover }]);
    expect(host.querySelector("[data-lg-scratch-stars]")).toBeNull();
    cover.setAttribute("data-lg-scratch-revealed", "");
    observe!([{ target: cover }]);
    expect(host.querySelector("[data-lg-scratch-stars]") !== null).toBe(!reduced);
  }
});
