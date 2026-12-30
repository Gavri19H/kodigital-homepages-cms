// W2-F (conductor ruling C-7): storage, save gate, server drawing and editor binding for
// part-text Size / Weight / Alignment, part-legal Size / Alignment and part-highlight Panel colour.
// Nodes are the walk funnel's stored shapes (live /lg/walk screen 06 body and heading TextBlocks, a
// legal TextBlock line, a Solid panel stat). Absent settings keep today's bytes; untouched save writes nothing.
import { escapeHtml } from "../src/editor/sanitize";
import { runInNewContext } from "node:vm";
import { afterAll, describe, expect, it, vi } from "vitest";
import { dynInspectorGroups } from "../src/admin/leadgen/dynamic/slots";
import { collect, load, touch } from "../src/admin/leadgen/inspector/binder";
import { entryForNode, inspectorClientScript, renderInspectorV2 } from "../src/admin/leadgen/inspector/engine";
import { spec } from "../src/admin/leadgen/inspector/spec/parts-content";
import { PENDING_CONTROLS } from "../src/admin/leadgen/inspector/spec/pending";
import { validateSectionContent, type LeadgenComponentNode } from "../src/public/leadgen/components/content-schema";
import { renderComponent } from "../src/public/leadgen/components/presets";
import { toPublicComponent } from "../src/public/leadgen/config-dto";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { miniDocument, type MiniNode } from "./helpers/mini-dom";

vi.hoisted(() => { vi.stubGlobal("__LG_DYN_LANES_OFF__", false); });
afterAll(() => vi.unstubAllGlobals());
ensureDynamicRegistered();

const design = getFunnelDesign();
type Part = { type: string; question_id: string; props: Record<string, unknown>; design_overrides?: Record<string, unknown> };
type Fields = Record<string, unknown>;

// Live /lg/walk screen 06: <p class="lg-text-body" ... style="color:#7A90AB">fewer calories burned per day after 35</p>
const body = (textLook?: Fields): Part => ({
  type: "TextBlock", question_id: "q_mxdxmkon_klqt",
  props: { role: "body", text: "fewer calories burned per day after 35", ...(textLook && { dyn: { text_look: textLook } }) },
  design_overrides: { featureColor: "#7A90AB" },
});
const heading = (textLook?: Fields): Part => ({
  type: "TextBlock", question_id: "q_mxdxmj5d_jf17",
  props: { role: "heading", text: "150–300", ...(textLook && { dyn: { text_look: textLook } }) },
  design_overrides: { featureColor: "#0F1F3D" },
});
const legalLine = (textLook?: Fields): Part => ({
  type: "TextBlock", question_id: "q_legal",
  props: { role: "legal", text: "By continuing you agree to our Terms of Use and Privacy Policy.",
    ...(textLook && { dyn: { text_look: textLook } }) },
});
const legalNote = (textLook?: Fields): Part => ({
  type: "LegalNote", question_id: "q_note",
  props: { html: "Terms · Privacy", ...(textLook && { dyn: { text_look: textLook } }) },
});
const stat = (extra?: Fields): Part => ({
  type: "BigNumber", question_id: "q_stat",
  props: { number: { num: 500 }, after: "K+", label: "community members", look: "solid_panel", ...extra },
});

const node = (part: Part) => part as unknown as LeadgenComponentNode;
const errors = (part: Part) => validateSectionContent({ components: [node(part)] }).errors.map(e => e.path.replace("components[0].props.", ""));
const html = (part: Part) => renderComponent(node(part), design);
function rootStyle(part: Part): string {
  const tag = html(part).match(/<[a-z0-9]+[^>]*data-component-type="[^"]+"[^>]*>/)?.[0] ?? "";
  return tag.match(/style="([^"]*)"/)?.[1] ?? "";
}

describe("Text part Size, Weight and Alignment on the text itself", () => {
  it.each([["small", "0.875rem"], ["medium", "1rem"], ["large", "1.25rem"]])("Size %s draws font-size %s", (size, css) => {
    expect(errors(body({ size }))).toEqual([]);
    expect(rootStyle(body({ size }))).toBe(`color:#7A90AB;font-size:${css}`);
    expect(toPublicComponent(node(body({ size }))).dyn).toEqual({ text_look: { size } });
  });

  it.each([["regular", "400"], ["bold", "700"]])("Weight %s draws font-weight %s on a heading TextBlock", (weight, css) => {
    expect(errors(heading({ weight }))).toEqual([]);
    expect(rootStyle(heading({ weight }))).toContain(`font-weight:${css}`);
  });

  it.each(["left", "center", "right"])("Alignment %s draws text-align on the text itself", align => {
    expect(errors(body({ align }))).toEqual([]);
    expect(rootStyle(body({ align }))).toBe(`color:#7A90AB;text-align:${align}`);
    expect(rootStyle(heading({ align, size: "large", weight: "bold" })))
      .toBe(`font-family:${escapeHtml(design.headline.fontFamily)};color:#0F1F3D;font-weight:700;font-size:max(1.25rem,1.5em);text-align:${align}`);
  });

  it("absent, Role and an empty look keep today's bytes and publish nothing", () => {
    for (const make of [body, heading]) {
      for (const look of [undefined, {}, { size: "role" }, { weight: "role" }, { size: "role", weight: "role" }]) {
        expect(errors(make(look))).toEqual([]);
        expect(html(make(look))).toBe(html(make()));
        expect(toPublicComponent(node(make(look))).dyn).toBeUndefined();
      }
    }
  });

  it("refuses values the catalogue does not offer, on the saved field", () => {
    expect(errors(body({ size: "huge" }))).toEqual(["dyn.text_look.size"]);
    expect(errors(body({ size: "extra_small" }))).toEqual(["dyn.text_look.size"]);
    expect(errors(body({ weight: "extra_bold" }))).toEqual([]);
    expect(rootStyle(body({ weight: "extra_bold" }))).toBe("color:#7A90AB;font-weight:800");
    expect(errors(body({ weight: "bolder" }))).toEqual(["dyn.text_look.weight"]);
    expect(errors(body({ align: "justify" }))).toEqual(["dyn.text_look.align"]);
    expect(html(body({ size: "huge", align: "justify" }))).toBe(html(body()));
    const sub = { type: "Subheadline", question_id: "q_bound_subheadline", props: { text: "x", dyn: { text_look: { size: "small", align: "center" } } } };
    expect(errors(sub)).toEqual(["dyn.text_look.size", "dyn.text_look.align"]);
  });
});

describe("Legal line Size and Alignment", () => {
  it.each([["legal TextBlock", legalLine], ["LegalNote", legalNote]] as const)("%s: draws Small and Centre, keeps Extra small as today's 0.75rem", (_name, make) => {
    expect(errors(make({ size: "small", align: "center" }))).toEqual([]);
    expect(rootStyle(make({ size: "small", align: "center" }))).toMatch(/font-size:0\.875rem;text-align:center$/);
    expect(rootStyle(make({ size: "extra_small" }))).toMatch(/font-size:0\.75rem$/);
    expect(html(make({}))).toBe(html(make()));
    expect(errors(make({ size: "medium" }))).toEqual(["dyn.text_look.size"]);
    expect(errors(make({ align: "right" }))).toEqual(["dyn.text_look.align"]);
  });
});

describe("Highlight Panel colour", () => {
  it("fills the Solid panel with the picked theme colour and pairs its text", () => {
    const navy = stat({ panel_colour: "text_primary" });
    expect(errors(navy)).toEqual([]);
    expect(html(navy)).toContain(";background-color:var(--lg-dyn-role-text_primary);color:var(--lg-dyn-role-button_primary_text)\"");
    expect(html(navy)).not.toContain("brand_primary");
    expect(html(stat({ panel_colour: "surface_wash" }))).toContain("background-color:var(--lg-dyn-role-surface_wash);color:var(--lg-dyn-role-text_primary)\"");
    expect(toPublicComponent(node(navy)).props).toMatchObject({ panel_colour: "text_primary" });
  });

  it("absent keeps today's Brand panel bytes; other looks ignore it; a non-theme colour is refused", () => {
    expect(html(stat())).toContain("background-color:var(--lg-dyn-role-brand_primary,var(--lg-primary))\"");
    expect(toPublicComponent(node(stat())).props).not.toHaveProperty("panel_colour");
    expect(html(stat({ look: "card", panel_colour: "text_primary" }))).toBe(html(stat({ look: "card" })));
    expect(errors(stat({ panel_colour: "#0F1F3D" }))).toEqual(["components[0].panel_colour"]);
    expect(html(stat({ panel_colour: "#0F1F3D" }))).toBe(html(stat()));
  });
});

// ---- editor --------------------------------------------------------------------------------------
function unexpected(id: string): never {
  throw new Error("Unexpected read of " + id);
}

function edit(part: Part, id: string, label: string) {
  const state = load(part, { live: true });
  touch(state, id);
  return collect(state, spec.bindings, control => control === id ? label : unexpected(control), unexpected);
}

type Group = { populate(node: Part, root: MiniNode): void; collect(node: Part, root: MiniNode): void };
interface Inspector {
  select(node: Part): void;
  collect(node: Part): { changed: boolean; record: Part };
  changes(): { path: string }[];
}
function open(entry: string, part: Part) {
  const page = renderInspectorV2({ live: true, sectionPublicId: null, quoteId: null }, { entries: [entry] });
  const document = miniDocument(`<html><head></head><body><aside id="lg-studio-inspector" hidden></aside>${page}</body></html>`);
  function insertAdjacentElement(this: MiniNode, _position: string, sibling: MiniNode) {
    const parent = this.parentNode!;
    parent.childNodes.splice(parent.childNodes.indexOf(this) + 1, 0, sibling);
    sibling.parentNode = parent;
  }
  for (const input of document.querySelectorAll("input, textarea")) Object.assign(input, { insertAdjacentElement });
  const create = document.createElement;
  document.createElement = tag => Object.assign(create(tag), { insertAdjacentElement });
  const groups: Record<string, Group> = {};
  const window = { addEventListener() {}, __LG_STUDIO_DYN__: { _groups: groups, group: (key: string, group: Group) => { groups[key] = group; } } };
  const scope = { document, window, selectedNode: () => part, Event, URL, MutationObserver: class { observe() {} } };
  for (const key of ["count_up", "clamp", "highlight", "linked_words", "vars"]) {
    const definition = dynInspectorGroups().find(group => group.key === key)!;
    runInNewContext("(function () {" + definition.script + "}());", scope);
  }
  const client: Inspector = runInNewContext(inspectorClientScript() + "\nwindow.__LG_INSPECTOR__", scope);
  Object.assign(client, { studio: { selected: () => part, state: () => ({}), on() {} } });
  client.select(part);
  runInNewContext(document.querySelector("script[data-insp-display]")!.textContent, scope);
  const panel = document.querySelector(`[data-insp-entry="${entry}"]`)!;
  expect(panel.hidden).toBe(false);
  const field = (name: string) => panel.querySelector(`[data-insp-control="${entry}/${name}"]`)!;
  return { client, field };
}
function pick(field: MiniNode, label: string) {
  const button = field.querySelectorAll("[data-insp-option]").find(item => item.getAttribute("data-insp-option") === label);
  expect(button, label).toBeDefined();
  button!.click();
}

describe("Inspector binding", () => {
  const bound = ["part-text/style/size", "part-text/style/weight", "part-text/style/alignment",
    "part-legal/style/size", "part-legal/style/alignment", "part-highlight/style/panel-colour"];

  it("binds the six controls and no longer lists them as pending", () => {
    for (const id of bound) {
      expect(spec.bindings[id], id).toBeDefined();
      expect(spec.pending, id).not.toContain(id);
      expect(Object.keys(PENDING_CONTROLS), id).not.toContain(id);
    }
  });

  it.each([
    ["part-text/style/size", "Large", body(), { size: "large" }],
    ["part-text/style/weight", "Bold", body(), { weight: "bold" }],
    ["part-text/style/alignment", "Centre", body(), { align: "center" }],
    ["part-text/style/alignment", "Right", body(), { align: "right" }],
    ["part-legal/style/size", "Small", legalLine(), { size: "small" }],
    ["part-legal/style/alignment", "Centre", legalNote(), { align: "center" }],
  ] as const)("%s picks %s and writes only props.dyn.text_look.<field>", (id, label, part, look) => {
    const result = edit(part, id, label);
    expect(result.paths).toEqual(["props.dyn.text_look." + Object.keys(look)[0]]);
    expect(result.record).toEqual({ ...part, props: { ...part.props, dyn: { text_look: look } } });
    expect(validateSectionContent({ components: [node(result.record as Part)] }).errors).toEqual([]);
  });

  it("Inherit clears only Text alignment and prunes the look only when empty", () => {
    const id = "part-text/style/alignment";
    expect(spec.bindings[id]).toMatchObject({ owner: "part", path: "props.dyn.text_look.align", absentOption: "Inherit" });
    expect(edit(body({ size: "large", align: "right" }), id, "Inherit")).toEqual({
      changed: true, paths: ["props.dyn.text_look.align"], record: body({ size: "large" }),
    });
    expect(edit(body({ align: "center" }), id, "Inherit")).toEqual({
      changed: true, paths: ["props.dyn", "props.dyn.text_look", "props.dyn.text_look.align"], record: body(),
    });
    expect(edit(body(), id, "Inherit")).toEqual({ changed: false, paths: [], record: body() });
  });

  it("the absent option removes the stored value (Role, Extra small, Theme: Brand)", () => {
    expect(edit(body({ size: "large" }), "part-text/style/size", "Role").paths).toEqual(["props.dyn.text_look.size"]);
    expect(edit(body({ size: "large" }), "part-text/style/size", "Role").record).not.toHaveProperty("props.dyn.text_look.size");
    expect(edit(legalLine({ size: "small" }), "part-legal/style/size", "Extra small").record)
      .not.toHaveProperty("props.dyn.text_look.size");
    const panel = edit(stat({ panel_colour: "text_primary" }), "part-highlight/style/panel-colour", "Theme: Brand");
    expect(panel.record).toEqual(stat());
  });

  it("panel colour stores a theme role", () => {
    const result = edit(stat(), "part-highlight/style/panel-colour", "text_primary");
    expect(result.paths).toEqual(["props.panel_colour"]);
    expect(result.record).toEqual(stat({ panel_colour: "text_primary" }));
    expect(validateSectionContent({ components: [node(result.record as Part)] }).errors).toEqual([]);
  });

  it.each([["part-text", body()], ["part-legal", legalLine()], ["part-highlight", stat()]] as const)(
    "%s: an untouched save of the walk shape writes nothing; a chip pick writes one path", (entry, part) => {
      const original = JSON.stringify(part);
      expect(entryForNode(part)).toBe(entry);
      const { client, field } = open(entry, part);
      expect(client.changes()).toEqual([]);
      const saved = client.collect(part);
      expect(saved.changed).toBe(false);
      expect(JSON.stringify(saved.record)).toBe(original);
      if (entry === "part-highlight") return;
      pick(field("style/alignment"), "Centre");
      expect(client.changes().map(change => change.path)).toEqual(["props.dyn.text_look.align"]);
      expect(client.collect(part).record.props.dyn).toEqual({ text_look: { align: "center" } });
      expect(JSON.stringify(part)).toBe(original);
    },
  );
});
